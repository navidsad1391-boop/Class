# NavidClass Android MediaProjection Wrapper (Samsung & Xiaomi)

Android browsers (`Chrome`, `Samsung Internet`, `Mi Browser`, `Firefox`) block regular websites from calling Android's OS-level `MediaProjection` screen-capture API.

The NavidClass website (`src/utils/screenCapture.ts`) already integrates `window.NavidClassAndroid`. When packaged inside an Android Studio project using the two files in this folder:

- `AndroidManifest.xml` — declares `FOREGROUND_SERVICE_MEDIA_PROJECTION`, `CAMERA`, `RECORD_AUDIO`, and `INTERNET`.
- `MainActivity.kt` — opens `https://navidsad1391-boop.github.io/Class/` in a hardware-accelerated `WebView`, exposes `window.NavidClassAndroid.requestScreenCapture(...)` to trigger Samsung One UI / Xiaomi HyperOS `MediaProjectionManager.createScreenCaptureIntent()`, and grants `WebChromeClient.onPermissionRequest` exclusively for the verified `navidsad1391-boop.github.io` origin.

> Note: On Android 10–15+, pair `MainActivity.kt` with a `ScreenCaptureService` foreground service (`foregroundServiceType="mediaProjection"`) started inside the `ActivityResult` callback before feeding the virtual display stream into WebRTC/WebView.
