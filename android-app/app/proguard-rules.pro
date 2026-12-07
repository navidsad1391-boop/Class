# Keep NavidClass WebView JavascriptInterface methods intact when R8/ProGuard is enabled
-keepclassmembers class ir.navidclass.app.MainActivity$NavidClassBridge {
    @android.webkit.JavascriptInterface <methods>;
}
