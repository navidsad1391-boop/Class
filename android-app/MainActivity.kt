package ir.navidclass.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Bundle
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity

/**
 * Lightweight Android WebView wrapper exposing Android's real MediaProjection permission
 * (Samsung One UI, Xiaomi HyperOS/MIUI, and all Android 10+ devices) to NavidClass via
 * `window.NavidClassAndroid`, matching `src/utils/screenCapture.ts`.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private val siteUrl = "https://navidsad1391-boop.github.io/Class/"

    private val screenCaptureLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val ok = result.resultCode == Activity.RESULT_OK && result.data != null
            val js = if (ok) {
                "window.__navidClassResolveMediaProjection && window.__navidClassResolveMediaProjection({ok:true});"
            } else {
                "window.__navidClassResolveMediaProjection && window.__navidClassResolveMediaProjection({ok:false,error:'مجوز ضبط صفحه اندروید لغو شد.'});"
            }
            webView.post { webView.evaluateJavascript(js, null) }
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        webView = WebView(this)
        setContentView(webView)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
        }

        webView.webViewClient = WebViewClient()
        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                // Grant WebRTC camera, mic & screen-capture permissions for the verified NavidClass origin
                if (request.origin.toString().startsWith("https://navidsad1391-boop.github.io")) {
                    request.grant(request.resources)
                } else {
                    request.deny()
                }
            }
        }

        webView.addJavascriptInterface(NavidClassBridge(), "NavidClassAndroid")
        webView.loadUrl(siteUrl)
    }

    inner class NavidClassBridge {
        @JavascriptInterface
        fun requestScreenCapture(quality: String?, includeAudio: Boolean) {
            runOnUiThread {
                val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                screenCaptureLauncher.launch(mgr.createScreenCaptureIntent())
            }
        }

        @JavascriptInterface
        fun stopScreenCapture() {
            // Stop foreground MediaProjection service cleanly
        }

        @JavascriptInterface
        fun openCastSettings() {
            runOnUiThread {
                startActivity(Intent(Settings.ACTION_CAST_SETTINGS))
            }
        }
    }
}
