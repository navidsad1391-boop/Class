# بسته‌بندی رابط NOVARA داخل APK (از نسخهٔ 2.1.3)

رابط برنامه از فایل‌های داخل APK با `WebViewAssetLoader` اجرا می‌شود؛ صفحهٔ آغاز،
جاوااسکریپت، CSS، فونت‌ها و تصاویر از GitHub Pages دانلود نمی‌شوند. نشانی HTTPS
قبلی حفظ شده تا داده‌های ذخیره‌شده، لینک‌های دعوت عمومی و APIهای رسانه‌ای امن
همچنان کار کنند. داده‌های برنامه پاک نمی‌شوند. ارتباط زنده و سرور اختصاصی همچنان
اینترنت نیاز دارند؛ این تغییر به معنی آفلاین شدن کلاس نیست.

از ریشهٔ مخزن:

```bash
npm ci
npm run typecheck
npm run build:android:web
cd android-app
gradle assembleCreatorDebug assembleManagerDebug assembleTeacherDebug assembleStudentDebug
cd ..
python3 scripts/verify-apk-web.py
```

فایل‌های تولیدشده در `app/build/generated/novaraWebAssets` هستند و وارد Git نمی‌شوند.
Gradle بدون فایل ورودی محلی خطا می‌دهد. CI در هر ساخت، رابط را از سورس همان کامیت
می‌سازد و هش تک‌تک فایل‌های جاسازی‌شده را در هر چهار APK بررسی می‌کند. تغییرات
`src/` نیز ساخت APK را فعال می‌کنند. برای تغییر رابط داخل برنامه باید APK تازه نصب شود؛
رفرش سایت دیگر رابط داخل APK را عوض نمی‌کند.

---

# اپلیکیشن اندروید NavidClass — سه نسخه مجزا (سازنده + مدرس + دانش‌آموز)

این پروژه Gradle دارای سه **Product Flavor** مجزا است که می‌توانند **هم‌زمان کنار هم** روی یک گوشی اندرویدی نصب شوند (اندروید ۸ تا ۱۵ — سامسونگ One UI و شیائومی HyperOS/MIUI):

| نسخه | فایل APK | شناسه بسته | نام روی گوشی | دسترسی‌ها |
|---|---|---|---|---|
| **۱. سازنده / مدیر** | `NavidClass-Creator.apk` | `ir.navidclass.creator` | `NavidClass سازنده` | داشبورد کامل، ساخت کلاس، صدور نام کاربری/رمز مدرس، تاریخ انقضای اشتراک، مسدودسازی فوری، اشتراک صفحه `MediaProjection` |
| **۲. مدرس (فقط کلاس)** | `NavidClass-Teacher.apk` | `ir.navidclass.teacher` | `NavidClass مدرس` | فقط محیط کلاس اختصاصی — بدون ساخت کلاس، ثبت‌نام یا استفاده رایگان. ورود فقط با رمز اختصاصی سازنده + `MediaProjection` |
| **۳. دانش‌آموز (با اجازه معلم)** | `NavidClass-Student.apk` | `ir.navidclass.student` | `NavidClass دانش‌آموز` | فقط شرکت در کلاس با لینک/کد معلم — بدون ساخت کلاس و بدون ورود مدرس. صدا، تصویر، تخته و **اشتراک زنده صفحه گوشی (`MediaProjection`)** فقط در صورت اجازه معلم فعال می‌شوند و با لغو دسترسی فوراً قطع می‌شوند |

*(دانش‌آموزان همچنان می‌توانند بدون نصب برنامه از طریق مرورگر هم وارد شوند؛ نصب نسخه دانش‌آموز برای زمان‌هایی است که معلم اجازه اشتراک صفحه گوشی بدهد.)*

## ساخت دستی با Gradle / Android Studio
```bash
cd android-app
gradle assembleCreatorDebug assembleTeacherDebug assembleStudentDebug
```
خروجی‌ها:
- `app/build/outputs/apk/creator/debug/app-creator-debug.apk` ← **نسخه سازنده**
- `app/build/outputs/apk/teacher/debug/app-teacher-debug.apk` ← **نسخه مدرس**
- `app/build/outputs/apk/student/debug/app-student-debug.apk` ← **نسخه دانش‌آموز**
