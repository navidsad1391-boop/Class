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
import android.webkit.WebResourceResponse
import androidx.webkit.WebViewAssetLoader
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

/**
 * NavidClass Android App — 3-Edition Architecture (Samsung One UI, Xiaomi HyperOS/MIUI, Android 8–15):
 *
 *  1. Creator Edition (`ir.navidclass.creator`, APP_EDITION == "creator"):
 *     Full owner/admin dashboard to create rooms, issue dedicated teacher username/password & expiry date,
 *     enable/block classes, share invite packs, AND join any classroom with live MediaProjection capture.
 *
 *  2. Teacher Edition (`ir.navidclass.teacher`, APP_EDITION == "teacher"):
 *     Classroom-only locked app for paid/assigned teachers (`#/teacher-gate`, `#/c/<slug>`, `#/room/<slug>`).
 *     No room creation, no registration, no free demo rooms, no guest tab.
 *
 *  3. Student Edition (`ir.navidclass.student`, APP_EDITION == "student"):
 *     Classroom-only locked app for students (`#/student-gate`, `#/c/<slug>`, `#/room/<slug>`).
 *     No room creation, no registration, no dashboard, no teacher login tab.
 *     Mic, camera, whiteboard, and AnyDesk-style `MediaProjection` screen capture work ONLY when the
 *     classroom teacher explicitly grants permission (and auto-stop immediately if revoked!).
 */
class MainActivity : AppCompatActivity() {

    companion object {
        private const val ALLOWED_ORIGIN = "https://navidsad1391-boop.github.io"
        private const val APP_VERSION = "2.1.10"
        private const val TEACHER_GATE_URL = "https://navidsad1391-boop.github.io/Class/#/teacher-gate"
        private const val STUDENT_GATE_URL = "https://navidsad1391-boop.github.io/Class/#/student-gate"
    }

    private val isTeacherOnlyEdition: Boolean
        get() = BuildConfig.APP_EDITION == "teacher"

    private val isStudentOnlyEdition: Boolean
        get() = BuildConfig.APP_EDITION == "student"

    private val isLockedClassroomEdition: Boolean
        get() = isTeacherOnlyEdition || isStudentOnlyEdition

    private val editionGateHash: String
        get() = if (isStudentOnlyEdition) "/student-gate" else "/teacher-gate"

    private val editionGateUrl: String
        get() = if (isStudentOnlyEdition) STUDENT_GATE_URL else TEACHER_GATE_URL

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
            cacheMode = android.webkit.WebSettings.LOAD_NO_CACHE
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = true
            userAgentString = "$userAgentString NavidClassAndroid/$APP_VERSION NavidClassEdition/${BuildConfig.APP_EDITION}"
        }

        // Serve the compiled UI from this APK under the existing HTTPS origin.
        // This preserves storage, secure-context media APIs and public invite links.
        val bundledAssets = WebViewAssetLoader.AssetsPathHandler(this)
        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain(Uri.parse(ALLOWED_ORIGIN).host!!)
            .addPathHandler("/Class/", WebViewAssetLoader.PathHandler { path ->
                bundledAssets.handle(if (path.isEmpty()) "index.html" else path)
            })
            .build()

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                val uri = request?.url ?: return null
                return assetLoader.shouldInterceptRequest(uri)
            }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return false
                val str = uri.toString()
                if (isOfficialUrl(str)) {
                    if (isLockedClassroomEdition && !isAllowedLockedUrl(str)) {
                        view?.loadUrl(editionGateUrl)
                        return true
                    }
                    return false
                }
                if (uri.scheme == "https" || uri.scheme == "http" || uri.scheme == "intent") {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                    } catch (_: Throwable) {
                    }
                    return true
                }
                return false
            }

            override fun doUpdateVisitedHistory(view: WebView?, url: String?, isReload: Boolean) {
                super.doUpdateVisitedHistory(view, url, isReload)
                if (isLockedClassroomEdition && url != null && isOfficialUrl(url)) {
                    if (!isAllowedLockedUrl(url)) {
                        val targetHash = "#$editionGateHash"
                        view?.post {
                            view.evaluateJavascript(
                                "if (location.hash !== '$targetHash') { location.replace('$targetHash'); }",
                                null
                            )
                        }
                    }
                }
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
                if (ScreenCaptureService.isCapturing) {
                    // Minimize instead of closing when actively sharing screen (like AnyDesk!)
                    moveTaskToBack(true)
                } else if (webView.canGoBack()) {
                    val cur = webView.url ?: ""
                    if (isLockedClassroomEdition && cur.contains("#$editionGateHash")) {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    } else {
                        webView.goBack()
                    }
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
        if (target != webView.url && (target != BuildConfig.START_URL || isLockedClassroomEdition)) {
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
        // CRITICAL: Keep WebView JS/WebRTC alive when switching to another app while mirroring screen!
        if (!ScreenCaptureService.isCapturing) {
            webView.onPause()
        }
    }

    /**
     * In locked Teacher (`ir.navidclass.teacher`) and Student (`ir.navidclass.student`) editions,
     * ONLY classroom pages and the edition's own lock gate are permitted.
     * Blocks landing, registration, free room creation, dashboard, billing, services, and contact pages.
     */
    private fun isAllowedLockedUrl(url: String): Boolean {
        if (!isOfficialUrl(url)) return false
        val parsed = try {
            Uri.parse(url)
        } catch (_: Throwable) {
            return false
        }
        val frag = (parsed.fragment ?: "").substringBefore("?").trim()
        if (frag.isNotEmpty()) {
            return frag == editionGateHash ||
                frag.startsWith("/c/") ||
                frag.startsWith("/room/") ||
                frag.startsWith("/embed/")
        }
        val path = (parsed.path ?: "").removePrefix("/Class")
        return path == editionGateHash ||
            path.startsWith("/c/") ||
            path.startsWith("/room/") ||
            path.startsWith("/embed/")
    }

    private fun isOfficialUrl(url: String): Boolean {
        val uri = Uri.parse(url)
        return uri.scheme == "https" && uri.host == Uri.parse(ALLOWED_ORIGIN).host &&
            uri.port == -1 && (uri.path == "/Class" || uri.path?.startsWith("/Class/") == true)
    }

    /** Strictly allow only official NavidClass HTTPS origin + edition-permitted routes. */
    private fun extractSafeTargetUrl(intent: Intent?): String {
        val data = intent?.data ?: return BuildConfig.START_URL
        val candidate = when (data.scheme) {
            "navidclass", "navidclass-creator", "navidclass-teacher", "navidclass-student",
            "novara-creator", "novara-manager", "novara-teacher", "novara-student" ->
                data.getQueryParameter("url") ?: BuildConfig.START_URL
            "https" -> data.toString()
            else -> BuildConfig.START_URL
        }
        if (!isOfficialUrl(candidate)) return BuildConfig.START_URL
        val parsed = Uri.parse(candidate)
        val route = (parsed.path ?: "").removePrefix("/Class").trimEnd('/')
        val bundledUrl = parsed.buildUpon().path("/Class/").apply {
            // Public non-hash links normally rely on Pages' 404 redirect. Do it
            // locally too, so opening a class link never downloads a site entry.
            if (parsed.fragment.isNullOrEmpty() && route.isNotEmpty() && route != "/index.html") {
                fragment(route)
            }
        }.build().toString()
        return if (isLockedClassroomEdition && !isAllowedLockedUrl(bundledUrl)) editionGateUrl else bundledUrl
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

        /** Returns "creator" (owner/admin), "teacher" (locked paid teacher), or "student" (locked student). */
        @JavascriptInterface
        fun getAppEdition(): String = BuildConfig.APP_EDITION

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
