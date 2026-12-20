package ir.pawbase.rescue;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.CookieManager;
import androidx.webkit.WebViewAssetLoader;
import java.util.ArrayList;

/** Embedded, offline-capable UI. No TLS bypass, JS bridge, file access or stored media. */
public class MainActivity extends Activity {
 private WebView web;
 private PermissionRequest pending;
 @Override public void onCreate(Bundle state) {
  super.onCreate(state);
  web = new WebView(this);
  setContentView(web);
  web.setOnApplyWindowInsetsListener((view, insets) -> { view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom()); return insets; });
  web.getSettings().setJavaScriptEnabled(true);
  web.getSettings().setDomStorageEnabled(true);
  web.getSettings().setAllowFileAccess(false);
  web.getSettings().setAllowContentAccess(false);
  web.getSettings().setMediaPlaybackRequiresUserGesture(true);
  web.getSettings().setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
  CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
  WebViewAssetLoader loader = new WebViewAssetLoader.Builder().addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
  web.setWebViewClient(new WebViewClient() {
   @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) { return loader.shouldInterceptRequest(req.getUrl()); }
   @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) { return !req.getUrl().toString().startsWith("https://appassets.androidplatform.net/assets/"); }
  });
  web.setWebChromeClient(new WebChromeClient() {
   @Override public void onPermissionRequest(PermissionRequest request) {
    runOnUiThread(() -> {
     if (!"https".equals(request.getOrigin().getScheme()) || !"appassets.androidplatform.net".equals(request.getOrigin().getHost()) || (request.getOrigin().getPort() != -1 && request.getOrigin().getPort() != 443)) { request.deny(); return; }
     if (pending != null) { request.deny(); return; }
     ArrayList<String> ask = new ArrayList<>();
     for (String resource : request.getResources()) {
      String permission = resource.equals(PermissionRequest.RESOURCE_VIDEO_CAPTURE) ? Manifest.permission.CAMERA : resource.equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE) ? Manifest.permission.RECORD_AUDIO : null;
      if (permission == null) { request.deny(); return; }
      if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) ask.add(permission);
     }
     if (ask.isEmpty()) { request.grant(request.getResources()); return; }
     pending = request;
     requestPermissions(ask.toArray(new String[0]), 210);
    });
   }
   @Override public void onPermissionRequestCanceled(PermissionRequest request) { if (pending == request) pending = null; }
  });
  web.loadUrl("https://appassets.androidplatform.net/assets/index.html");
 }
 @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
  super.onRequestPermissionsResult(code, permissions, results);
  if (code == 210 && pending != null) {
   boolean granted = results.length > 0;
   for (int result : results) granted &= result == PackageManager.PERMISSION_GRANTED;
   if (granted) pending.grant(pending.getResources()); else pending.deny();
   pending = null;
  }
 }
 @Override protected void onPause() {
  super.onPause();
  web.evaluateJavascript("window.dispatchEvent(new Event('pagehide'));", null);
  web.onPause();
 }
 @Override protected void onResume() { super.onResume(); if(web != null) web.onResume(); }
 @Override protected void onDestroy() { if (pending != null) pending.deny(); if(web != null) { web.loadUrl("about:blank"); web.destroy(); } super.onDestroy(); }
}
