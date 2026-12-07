package ir.navidclass.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import android.util.DisplayMetrics
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

/**
 * Full Dual-Mode Teacher Android App for NavidClass (Samsung One UI & Xiaomi HyperOS/MIUI).
 *
 * Features:
 *  - Opens the exact same live classroom website (`https://navidsad1391-boop.github.io/Class/`)
 *  - 1-tap deep linking from mobile browsers (`navidclass://open?url=...` and HTTPS room links)
 *  - Exact AnyDesk-style OS dialog (`MediaProjectionManager.createScreenCaptureIntent()`)
 *  - Keeps JS/WebRTC alive while teacher switches to Telegram, Shad, WhatsApp, PDF or Gallery
 *  - Full camera/mic runtime permission handling, PDF/Word/image file chooser, and download support
 */
class MainActivity : AppCompatActivity() {

    companion object {
        private const val ALLOWED_ORIGIN = "https://navidsad1391-boop.github.io"
        private const val DEFAULT_SITE_URL = "https://navidsad1391-boop.github.io/Class/"
        private const val APP_VERSION = "1.0.0"
    }

    private lateinit var webView: WebView
    private var pendingQuality: String = "balanced"
    private var pendingWebPermission: PermissionRequest? = null
    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null

    private val runtimePermsLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { _ ->
            pendingWebPermission?.let { req ->
                req.grant(req.resources)
                pendingWebPermission = null
            }
        }

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val cb = fileUploadCallback ?: return@registerForActivityResult
            fileUploadCallback = null
            if (result.resultCode != Activity.RESULT_OK || result.data == null) {
                cb.onReceiveValue(null)
                return@registerForActivityResult
            }
            val data = result.data!!
            val uris = mutableListOf<Uri>()
            data.clipData?.let { clip ->
                for (i in 0 until clip.itemCount) {
                    clip.getItemAt(i).uri?.let { uris.add(it) }
                }
            }
            if (uris.isEmpty()) {
                data.data?.let { uris.add(it) }
            }
            cb.onReceiveValue(if (uris.isNotEmpty()) uris.toTypedArray() else null)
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
                val maxRaw = maxOf(metrics.widthPixels.coerceAtLeast(360), metrics.heightPixels.coerceAtLeast(360))
                val scale = minOf(1f, maxEdge.toFloat() / maxRaw.toFloat())
                val w = (((metrics.widthPixels * scale).toInt() / 2) * 2).coerceAtLeast(160)
                val h = (((metrics.heightPixels * scale).toInt() / 2) * 2).coerceAtLeast(160)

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
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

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
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = true
            userAgentString = "$userAgentString NavidClassAndroid/$APP_VERSION"
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return false
                val str = uri.toString()
                if (str.startsWith("$ALLOWED_ORIGIN/Class")) return false
                // Open external links (e.g. GitHub, shared web links) safely in the system browser
                if (uri.scheme == "https" || uri.scheme == "http" || uri.scheme == "intent") {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                    } catch (_: Throwable) {
                    }
                    return true
                }
                return false
            }
        }

        webView.setDownloadListener { url, _, contentDisposition, mimeType, _ ->
            if (url.startsWith("https://")) {
                try {
                    val req = DownloadManager.Request(Uri.parse(url))
                        .setMimeType(mimeType)
                        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                        .setDestinationInExternalPublicDir(
                            Environment.DIRECTORY_DOWNLOADS,
                            URLUtil.guessFileName(url, contentDisposition, mimeType)
                        )
                    val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                    dm.enqueue(req)
                } catch (_: Throwable) {
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                if (!request.origin.toString().startsWith(ALLOWED_ORIGIN)) {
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

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                fileUploadCallback?.onReceiveValue(null)
                fileUploadCallback = filePathCallback
                return try {
                    val intent = fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                    }
                    if (fileChooserParams?.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    }
                    fileChooserLauncher.launch(intent)
                    true
                } catch (_: Throwable) {
                    fileUploadCallback = null
                    false
                }
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else if (ScreenCaptureService.isCapturing) {
                    // Minimize instead of closing when teacher is actively sharing screen (like AnyDesk!)
                    moveTaskToBack(true)
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })

        webView.addJavascriptInterface(NavidClassBridge(), "NavidClassAndroid")
        webView.loadUrl(extractSafeTargetUrl(intent))
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val target = extractSafeTargetUrl(intent)
        if (target != DEFAULT_SITE_URL && target != webView.url) {
            webView.loadUrl(target)
        }
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        webView.resumeTimers()
    }

    override fun onPause() {
        super.onPause()
        // CRITICAL: Keep WebView JS/WebRTC alive when teacher switches to Telegram/Shad/PDF while mirroring!
        if (!ScreenCaptureService.isCapturing) {
            webView.onPause()
        }
    }

    /** Strictly allow only official NavidClass HTTPS origin (blocks open redirects/phishing). */
    private fun extractSafeTargetUrl(intent: Intent?): String {
        val data = intent?.data ?: return DEFAULT_SITE_URL
        val candidate = when (data.scheme) {
            "navidclass" -> data.getQueryParameter("url") ?: DEFAULT_SITE_URL
            "https" -> data.toString()
            else -> DEFAULT_SITE_URL
        }
        return if (candidate.startsWith("$ALLOWED_ORIGIN/Class")) candidate else DEFAULT_SITE_URL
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
        fun getAppVersion(): String = APP_VERSION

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
