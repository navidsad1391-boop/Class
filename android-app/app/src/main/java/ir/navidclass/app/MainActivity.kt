package ir.navidclass.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.util.DisplayMetrics
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

/**
 * Full AnyDesk-style Android WebView host for NavidClass (Samsung One UI & Xiaomi HyperOS/MIUI).
 *
 * When the teacher taps «آینه صفحه» inside the website, `window.NavidClassAndroid.requestScreenCapture()`
 * launches Android's exact OS permission popup («اجازه ضبط یا ارسال نمایشگر می‌دهید؟ / شروع اکنون»),
 * starts `ScreenCaptureService` (MediaProjection + VirtualDisplay + ImageReader), and streams live
 * frames straight into `window.__navidClassOnAndroidScreenFrame(b64)` -> canvas.captureStream() -> WebRTC!
 */
class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private val siteUrl = "https://navidsad1391-boop.github.io/Class/"
    private var pendingQuality: String = "balanced"
    private var pendingWebPermission: PermissionRequest? = null

    private val runtimePermsLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { _ ->
            pendingWebPermission?.let { req ->
                req.grant(req.resources)
                pendingWebPermission = null
            }
        }

    private val screenCaptureLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val data = result.data
            if (result.resultCode == Activity.RESULT_OK && data != null) {
                val metrics = DisplayMetrics()
                @Suppress("DEPRECATION")
                windowManager.defaultDisplay.getRealMetrics(metrics)
                val maxEdge = when (pendingQuality) {
                    "hd" -> 960
                    "low" -> 480
                    else -> 640
                }
                val scale = minOf(
                    1f,
                    maxEdge.toFloat() / maxOf(metrics.widthPixels.coerceAtLeast(360), metrics.heightPixels.coerceAtLeast(640)).toFloat()
                )
                val w = ((metrics.widthPixels * scale).toInt() / 2) * 2
                val h = ((metrics.heightPixels * scale).toInt() / 2) * 2

                val svcIntent = Intent(this, ScreenCaptureService::class.java).apply {
                    action = ScreenCaptureService.ACTION_START
                    putExtra(ScreenCaptureService.EXTRA_RESULT_CODE, result.resultCode)
                    putExtra(ScreenCaptureService.EXTRA_RESULT_DATA, data)
                    putExtra(ScreenCaptureService.EXTRA_QUALITY, pendingQuality)
                }
                ContextCompat.startForegroundService(this, svcIntent)

                val js =
                    "window.__navidClassResolveMediaProjection && window.__navidClassResolveMediaProjection({ok:true,mode:'frames',width:$w,height:$h});"
                webView.post { webView.evaluateJavascript(js, null) }
            } else {
                val js =
                    "window.__navidClassResolveMediaProjection && window.__navidClassResolveMediaProjection({ok:false,error:'اجازه ضبط نمایشگر توسط کاربر لغو شد.'});"
                webView.post { webView.evaluateJavascript(js, null) }
            }
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        webView = WebView(this)
        setContentView(webView)

        requestInitialPermissions()

        ScreenCaptureService.onFrameReady = { b64 ->
            val js = "window.__navidClassOnAndroidScreenFrame && window.__navidClassOnAndroidScreenFrame('$b64');"
            webView.post { webView.evaluateJavascript(js, null) }
        }
        ScreenCaptureService.onCaptureStopped = {
            val js = "window.__navidClassOnAndroidScreenStopped && window.__navidClassOnAndroidScreenStopped();"
            webView.post { webView.evaluateJavascript(js, null) }
        }

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = true
        }

        webView.webViewClient = WebViewClient()
        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                if (!request.origin.toString().startsWith("https://navidsad1391-boop.github.io")) {
                    request.deny()
                    return
                }
                val needed = mutableListOf<String>()
                if (request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE) &&
                    ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED
                ) {
                    needed.add(Manifest.permission.CAMERA)
                }
                if (request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE) &&
                    ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED
                ) {
                    needed.add(Manifest.permission.RECORD_AUDIO)
                }
                if (needed.isNotEmpty()) {
                    pendingWebPermission = request
                    runtimePermsLauncher.launch(needed.toTypedArray())
                } else {
                    request.grant(request.resources)
                }
            }
        }

        webView.addJavascriptInterface(NavidClassBridge(), "NavidClassAndroid")
        webView.loadUrl(siteUrl)
    }

    private fun requestInitialPermissions() {
        val list = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            list.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (list.isNotEmpty()) {
            runtimePermsLauncher.launch(list.toTypedArray())
        }
    }

    override fun onDestroy() {
        ScreenCaptureService.onFrameReady = null
        ScreenCaptureService.onCaptureStopped = null
        super.onDestroy()
    }

    inner class NavidClassBridge {
        @JavascriptInterface
        fun requestScreenCapture(quality: String?, includeAudio: Boolean) {
            pendingQuality = quality ?: "balanced"
            runOnUiThread {
                val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                // Opens the EXACT AnyDesk / Zoom system dialog: "Start recording or casting?"
                screenCaptureLauncher.launch(mgr.createScreenCaptureIntent())
            }
        }

        @JavascriptInterface
        fun stopScreenCapture() {
            val stopIntent = Intent(this@MainActivity, ScreenCaptureService::class.java).apply {
                action = ScreenCaptureService.ACTION_STOP
            }
            startService(stopIntent)
        }

        @JavascriptInterface
        fun openCastSettings() {
            runOnUiThread {
                try {
                    startActivity(Intent(Settings.ACTION_CAST_SETTINGS))
                } catch (_: Throwable) {
                }
            }
        }
    }
}
