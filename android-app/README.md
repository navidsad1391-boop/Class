# اپلیکیشن اندروید NavidClass — دو نسخه مجزا (سازنده + مدرس)

این پروژه Gradle دارای دو **Product Flavor** مجزا است که می‌توانند **هم‌زمان کنار هم** روی یک گوشی اندرویدی نصب شوند (اندروید ۸ تا ۱۵ — سامسونگ One UI و شیائومی HyperOS/MIUI):

| نسخه | فایل APK | شناسه بسته | نام روی گوشی | دسترسی‌ها |
|---|---|---|---|---|
| **۱. سازنده / مدیر** | `NavidClass-Creator.apk` | `ir.navidclass.creator` | `NavidClass سازنده` | داشبورد کامل، ساخت کلاس، صدور نام کاربری/رمز اختصاصی مدرس، تعیین تاریخ انقضای اشتراک، فعال/مسدود کردن کلاس، اشتراک صفحه `MediaProjection` |
| **۲. مدرس (فقط کلاس)** | `NavidClass-Teacher.apk` | `ir.navidclass.teacher` | `NavidClass مدرس` | **فقط محیط کلاس اختصاصی** — بدون امکان ساخت کلاس، ثبت‌نام، داشبورد یا استفاده رایگان. فقط با لینک/کد و نام کاربری و رمز صادرشده توسط سازنده (تا قبل از تاریخ انقضا) باز می‌شود + اشتراک صفحه کامل `MediaProjection` مثل AnyDesk |

*(دانش‌آموزان و مهمان‌ها نیازی به نصب هیچ برنامه‌ای ندارند و با لینک سایت وارد می‌شوند.)*

## ساخت دستی با Gradle / Android Studio
```bash
cd android-app
gradle assembleCreatorDebug assembleTeacherDebug
```
خروجی‌ها:
- `app/build/outputs/apk/creator/debug/app-creator-debug.apk` ← **نسخه سازنده**
- `app/build/outputs/apk/teacher/debug/app-teacher-debug.apk` ← **نسخه مدرس**

## ساخت خودکار در GitHub Actions
ورک‌فلو `.github/workflows/build-android-apk.yml` با هر تغییر در `android-app/` هر دو APK را می‌سازد و در GitHub Release (`android-latest`) منتشر می‌کند.
