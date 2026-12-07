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
