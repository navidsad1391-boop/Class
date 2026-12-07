# NavidClass Android App (پخش زنده صفحه سامسونگ و شیائومی مثل AnyDesk)

پنجرهٔ سیستمی **«آیا اجازه ضبط یا ارسال نمایشگر می‌دهید؟ / شروع اکنون»** در اپلیکیشن‌هایی مثل **AnyDesk**، **Zoom** و **Google Meet** از API بومی اندروید (`MediaProjectionManager` + `VirtualDisplay` + `foregroundServiceType="mediaProjection"`) استفاده می‌کند. مرورگرهای وب اندروید (`Chrome`, `Samsung Internet`, `Mi Browser`, `Firefox`) به هیچ وب‌سایتی اجازهٔ فراخوانی مستقیم این مجوز را نمی‌دهند.

این پوشه یک پروژهٔ **کامل و آمادهٔ بیلد Android Studio / Gradle** است که سایت `https://navidsad1391-boop.github.io/Class/` را باز می‌کند و با لمس دکمهٔ **«آینه صفحه»** دقیقاً همان پنجرهٔ AnyDesk را نمایش می‌دهد و کل صفحهٔ گوشی (حتی هنگام رفتن به تلگرام، شاد، واتساپ، گالری و PDF) را به‌صورت زنده در کلاس پخش می‌کند.

## ساخت فایل APK در Android Studio (یک‌مرحله‌ای)
1. پوشهٔ `android-app` را در **Android Studio** باز کنید (Android SDK 35 + Java 17).
2. از منوی بالا بزنید: **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
3. فایل خروجی در مسیر زیر ساخته می‌شود و روی همه گوشی‌های **سامسونگ، شیائومی و اندروید ۸ تا ۱۵** قابل نصب است:
   `android-app/app/build/outputs/apk/debug/app-debug.apk`

## ساختار
- `app/src/main/AndroidManifest.xml` — مجوزهای `FOREGROUND_SERVICE_MEDIA_PROJECTION`، دوربین، میکروفون، اعلان و اینترنت.
- `app/src/main/java/ir/navidclass/app/MainActivity.kt` — نمایش پنجرهٔ مجوز سیستمی `MediaProjection` و پل `window.NavidClassAndroid`.
- `app/src/main/java/ir/navidclass/app/ScreenCaptureService.kt` — سرویس پس‌زمینه واقعی (`VirtualDisplay` + `ImageReader`) با ارسال زنده فریم به سایت و دکمهٔ «توقف» در نوتیفیکیشن.
