package ir.navidclass.app

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.PowerManager
import android.util.Base64
import android.util.DisplayMetrics
import android.view.WindowManager
import androidx.core.app.NotificationCompat
import java.io.ByteArrayOutputStream
import java.util.concurrent.atomic.AtomicBoolean

/**
 * AnyDesk-style Android foreground service capturing the live phone display
 * (Samsung One UI, Xiaomi HyperOS/MIUI, and all Android 8–15 devices) via
 * MediaProjection + VirtualDisplay + ImageReader, even while the teacher switches to
 * Telegram, Shad, WhatsApp, Gallery, PDF reader, or the home screen!
 *
 * Includes:
 *  - Portrait <-> landscape rotation reconfiguration
 *  - Static-frame dedupe to save mobile data & battery
 *  - Partial WakeLock during active mirroring (released immediately on stop)
 *  - Persistent notification with «توقف» button
 */
class ScreenCaptureService : Service() {

    companion object {
        const val ACTION_START = "ir.navidclass.app.START_CAPTURE"
        const val ACTION_STOP = "ir.navidclass.app.STOP_CAPTURE"
        const val EXTRA_RESULT_CODE = "result_code"
        const val EXTRA_RESULT_DATA = "result_data"
        const val EXTRA_QUALITY = "quality"
        private const val CHANNEL_ID = "navidclass_screen_mirror"
        private const val NOTIF_ID = 4401

        @Volatile
        var isCapturing: Boolean = false
            private set

        @Volatile
        var onFrameReady: ((base64Jpeg: String) -> Unit)? = null

        @Volatile
        var onCaptureStopped: (() -> Unit)? = null
    }

    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var captureThread: HandlerThread? = null
    private var captureHandler: Handler? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var activeQuality: String = "balanced"
    private var activeCapW: Int = 0
    private var activeCapH: Int = 0
    private var lastFrameAtMs = 0L
    private var lastFrameHash = 0L
    private var lastSentAtMs = 0L
    private val stopping = AtomicBoolean(false)

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopCaptureAndSelf()
            return START_NOT_STICKY
        }

        val resultCode = intent?.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED)
            ?: Activity.RESULT_CANCELED
        val resultData: Intent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent?.getParcelableExtra(EXTRA_RESULT_DATA, Intent::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent?.getParcelableExtra(EXTRA_RESULT_DATA)
        }
        val quality = intent?.getStringExtra(EXTRA_QUALITY) ?: "balanced"

        if (resultCode != Activity.RESULT_OK || resultData == null) {
            stopSelf()
            return START_NOT_STICKY
        }

        createNotificationChannel()
        val notification = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIF_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            )
        } else {
            startForeground(NOTIF_ID, notification)
        }

        startProjection(resultCode, resultData, quality)
        return START_NOT_STICKY
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (!isCapturing || stopping.get() || mediaProjection == null) return
        val (newW, newH, density) = computeScaledDisplaySize(activeQuality)
        if (newW != activeCapW || newH != activeCapH) {
            captureHandler?.post {
                recreateVirtualDisplaySurface(newW, newH, density, activeQuality)
            }
        }
    }

    private fun computeScaledDisplaySize(quality: String): Triple<Int, Int, Int> {
        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val metrics = DisplayMetrics()
        @Suppress("DEPRECATION")
        wm.defaultDisplay.getRealMetrics(metrics)
        val rawW = metrics.widthPixels.coerceAtLeast(360)
        val rawH = metrics.heightPixels.coerceAtLeast(360)
        val density = metrics.densityDpi.coerceAtLeast(160)
        val maxEdge = when (quality) {
            "hd" -> 960
            "low" -> 480
            else -> 640
        }
        val scale = minOf(1f, maxEdge.toFloat() / maxOf(rawW, rawH).toFloat())
        val capW = (((rawW * scale).toInt() / 2) * 2).coerceAtLeast(160)
        val capH = (((rawH * scale).toInt() / 2) * 2).coerceAtLeast(160)
        return Triple(capW, capH, density)
    }

    private fun startProjection(resultCode: Int, data: Intent, quality: String) {
        releaseProjection()
        stopping.set(false)
        activeQuality = quality

        val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        val projection = mgr.getMediaProjection(resultCode, data) ?: run {
            stopCaptureAndSelf()
            return
        }
        mediaProjection = projection
        isCapturing = true
        acquireWakeLock()

        val thread = HandlerThread("NavidClassScreenCapture").also { it.start() }
        val handler = Handler(thread.looper)
        captureThread = thread
        captureHandler = handler

        projection.registerCallback(object : MediaProjection.Callback() {
            override fun onStop() {
                stopCaptureAndSelf()
            }
        }, handler)

        val (capW, capH, density) = computeScaledDisplaySize(quality)
        recreateVirtualDisplaySurface(capW, capH, density, quality)
    }

    private fun recreateVirtualDisplaySurface(capW: Int, capH: Int, density: Int, quality: String) {
        val projection = mediaProjection ?: return
        val handler = captureHandler ?: return
        if (stopping.get()) return

        val prevReader = imageReader
        imageReader = null

        activeCapW = capW
        activeCapH = capH
        lastFrameHash = 0L

        val jpegQuality = when (quality) {
            "hd" -> 68
            "low" -> 46
            else -> 58
        }
        val minIntervalMs = when (quality) {
            "hd" -> 66L   // ~15 fps
            "low" -> 125L // ~8 fps
            else -> 83L   // ~12 fps
        }

        val reader = ImageReader.newInstance(capW, capH, PixelFormat.RGBA_8888, 2)
        imageReader = reader
        val jpegOut = ByteArrayOutputStream(32 * 1024)

        reader.setOnImageAvailableListener({ r ->
            if (stopping.get()) return@setOnImageAvailableListener
            val img = try {
                r.acquireLatestImage()
            } catch (_: Throwable) {
                null
            } ?: return@setOnImageAvailableListener

            try {
                val now = System.currentTimeMillis()
                if (now - lastFrameAtMs < minIntervalMs) return@setOnImageAvailableListener
                lastFrameAtMs = now

                val plane = img.planes[0]
                val buffer = plane.buffer
                val pixelStride = plane.pixelStride
                val rowStride = plane.rowStride
                val rowPadding = rowStride - pixelStride * capW
                val paddedW = capW + rowPadding / pixelStride

                val padded = Bitmap.createBitmap(paddedW, capH, Bitmap.Config.ARGB_8888)
                padded.copyPixelsFromBuffer(buffer)
                val cropped = if (paddedW != capW) {
                    Bitmap.createBitmap(padded, 0, 0, capW, capH).also { padded.recycle() }
                } else {
                    padded
                }

                jpegOut.reset()
                cropped.compress(Bitmap.CompressFormat.JPEG, jpegQuality, jpegOut)
                cropped.recycle()

                val bytes = jpegOut.toByteArray()
                // Fast fingerprint skips redundant uploads on completely static screens (refreshes at least every 2s)
                var h = bytes.size.toLong()
                val step = maxOf(1, bytes.size / 32)
                var i = 0
                while (i < bytes.size) {
                    h = h * 31L + (bytes[i].toInt() and 0xFF)
                    i += step
                }
                if (h == lastFrameHash && now - lastSentAtMs < 2000L) return@setOnImageAvailableListener
                lastFrameHash = h
                lastSentAtMs = now

                val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
                onFrameReady?.invoke(b64)
            } catch (_: Throwable) {
                // ignore transient orientation/frame allocation glitch
            } finally {
                try { img.close() } catch (_: Throwable) {}
            }
        }, handler)

        val existingDisplay = virtualDisplay
        if (existingDisplay != null) {
            // Android 14/15 safe rotation: resize existing VirtualDisplay & swap Surface without re-calling createVirtualDisplay
            try {
                existingDisplay.resize(capW, capH, density)
                existingDisplay.surface = reader.surface
            } catch (_: Throwable) {
                try { existingDisplay.release() } catch (_: Throwable) {}
                virtualDisplay = projection.createVirtualDisplay(
                    "NavidClassLiveMirror",
                    capW,
                    capH,
                    density,
                    DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                    reader.surface,
                    null,
                    handler
                )
            }
        } else {
            virtualDisplay = projection.createVirtualDisplay(
                "NavidClassLiveMirror",
                capW,
                capH,
                density,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                reader.surface,
                null,
                handler
            )
        }
        try { prevReader?.close() } catch (_: Throwable) {}
    }

    private fun acquireWakeLock() {
        try {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            if (wakeLock == null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "NavidClass::ScreenMirrorLock")
                wakeLock?.setReferenceCounted(false)
            }
            if (wakeLock?.isHeld == false) {
                // Safety ceiling of 4 hours; always released immediately on stop
                wakeLock?.acquire(4L * 60L * 60L * 1000L)
            }
        } catch (_: Throwable) {
        }
    }

    private fun releaseWakeLock() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Throwable) {
        }
        wakeLock = null
    }

    private fun releaseProjection() {
        isCapturing = false
        releaseWakeLock()
        try { virtualDisplay?.release() } catch (_: Throwable) {}
        virtualDisplay = null
        try { imageReader?.close() } catch (_: Throwable) {}
        imageReader = null
        try { mediaProjection?.stop() } catch (_: Throwable) {}
        mediaProjection = null
        try { captureThread?.quitSafely() } catch (_: Throwable) {}
        captureThread = null
        captureHandler = null
        activeCapW = 0
        activeCapH = 0
    }

    private fun stopCaptureAndSelf() {
        if (!stopping.compareAndSet(false, true)) return
        releaseProjection()
        onCaptureStopped?.invoke()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        stopSelf()
    }

    override fun onDestroy() {
        releaseProjection()
        super.onDestroy()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(
                CHANNEL_ID,
                "اشتراک زنده صفحه کلاس",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "هنگام پخش زنده صفحه گوشی روی کلاس آنلاین نمایش داده می‌شود."
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(ch)
        }
    }

    private fun buildNotification(): Notification {
        val stopIntent = Intent(this, ScreenCaptureService::class.java).apply { action = ACTION_STOP }
        val stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val openIntent = Intent(this, MainActivity::class.java)
        val openPending = PendingIntent.getActivity(
            this,
            2,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.presence_video_online)
            .setContentTitle("NavidClass • صفحه گوشی در حال پخش است")
            .setContentText("برای بازگشت به کلاس یا توقف پخش لمس کنید.")
            .setOngoing(true)
            .setContentIntent(openPending)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "توقف پخش", stopPending)
            .build()
    }
}
