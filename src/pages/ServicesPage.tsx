import { Link } from 'react-router-dom';
import { Shield, Disc, Wifi, Coins, Server, Globe2, ChevronLeft } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { SupportWidget } from '../components/SupportWidget';
import { useBranding } from '../context/BrandingContext';

const PILLARS = [
  {
    title: 'پلتفرم کاملاً بومی در بستر اینترنت ملی',
    desc: 'زیرساختی امن و پایدار بدون وابستگی به شبکه‌های خارجی برای مدرسان، دانشگاه‌ها و سازمان‌های سراسر کشور.',
    tags: ['کلاس آنلاین', 'اینترنت ملی', 'آموزش بومی', 'ارتباط پایدار'],
    icon: Shield,
  },
  {
    title: 'ضبط جلسات با کیفیت بالا (720p)',
    desc: 'ضبط کامل صوت و تصویر جلسات روی سرور ابری، همراه با امکان دانلود صدا و تصویر به صورت جداگانه و اشتراک‌گذاری با لینک.',
    tags: ['ضبط صوت و تصویر', 'خروجی 720p', 'آرشیو ابری'],
    icon: Disc,
  },
  {
    title: 'ارتباط پایدار و بدون قطعی',
    desc: 'تجربه‌ای روان و مطمئن از جلسات آنلاین با پروتکل WebRTC و سیگنالینگ بهینه برای تاخیر بسیار پایین.',
    tags: ['پایداری بالا', 'کیفیت صوت و تصویر', 'اتصال مطمئن'],
    icon: Wifi,
  },
  {
    title: 'قیمت مناسب و مقرون‌به‌صرفه',
    desc: 'پلن‌های متنوع ماهانه، روزانه و ویدئو کنفرانس با محاسبه منصفانه صرفاً بر اساس کاربران آنلاین همزمان.',
    tags: ['پلن‌های متنوع', 'تخفیف تا ۱۵٪', 'فاکتور رسمی'],
    icon: Coins,
  },
  {
    title: 'زیرساخت اختصاصی رویدادهای بزرگ',
    desc: 'قدرت و ظرفیت آماده برای برگزاری همایش‌ها، مجامع و وبینارها با هزاران شرکت‌کننده همزمان.',
    tags: ['هزاران کاربر', 'منابع اختصاصی', 'پشتیبانی رویداد'],
    icon: Server,
  },
  {
    title: 'پشتیبانی از اینترنت ملی و بین‌الملل',
    desc: 'دسترسی سریع کاربران داخل کشور از مسیر داخلی در کنار امکان اتصال میهمانان و اساتید خارج از کشور.',
    tags: ['مسیر داخلی', 'میهمان بین‌المللی', 'بدون نصب اپ'],
    icon: Globe2,
  },
];

const PROCESS = [
  { num: '01', title: 'کشف', desc: 'بررسی دقیق اهداف سازمان، ظرفیت کاربران همزمان، نیازهای ضبط ابری، آزمون و یکپارچه‌سازی.' },
  { num: '02', title: 'معماری', desc: 'طراحی زیرساخت مقیاس‌پذیر، دامنه اختصاصی، برندینگ White-Label و اتصال API/iFrame.' },
  { num: '03', title: 'ساخت و بهبود', desc: 'استقرار سریع، راه‌اندازی اتاق‌ها و دوره‌ها، تست صدا و تصویر و آموزش اپراتورها.' },
  { num: '04', title: 'استقرار و مقیاس', desc: 'بهره‌برداری ۲۴/۷، پایش لحظه‌ای رویدادهای بزرگ، تضمین SLA و ارتقای آنی ظرفیت.' },
];

export function ServicesPage() {
  const { settings } = useBranding();

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#050a14] text-slate-900 dark:text-slate-100">
      <Navbar />
      <main className="pt-28 pb-20">
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center mb-16">
          <div className="inline-flex items-center gap-1.5 text-xs text-slate-500 mb-3">
            <Link to="/" className="hover:text-cyan-500">خانه</Link>
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="text-cyan-500 font-semibold">خدمات</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-black">راه‌حل‌های فناوری سازمانی</h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 mt-4 max-w-2xl mx-auto leading-7">
            خدمات دیجیتال جامع {settings.brand_name} طراحی‌شده برای تسریع آموزش آنلاین، وبینارها و ارتباطات درون‌سازمانی.
          </p>
          <div className="flex flex-wrap justify-center gap-3 mt-7">
            <Link
              to="/contact"
              className="px-6 py-3 rounded-xl text-sm font-bold text-white shadow-lg"
              style={{ background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})` }}
            >
              رزرو مشاوره
            </Link>
            <Link
              to="/room/cyber-security"
              className="px-6 py-3 rounded-xl text-sm font-bold border border-slate-300 dark:border-white/15 hover:border-cyan-500 transition"
            >
              تست زنده کلاس آنلاین
            </Link>
          </div>
        </section>

        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-20">
          {PILLARS.map((p) => {
            const Icon = p.icon;
            return (
              <div key={p.title} className="p-6 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/85 flex flex-col justify-between">
                <div>
                  <div className="w-11 h-11 rounded-xl bg-cyan-500/15 text-cyan-500 flex items-center justify-center mb-4">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="font-extrabold text-base">{p.title}</h3>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-2 leading-7">{p.desc}</p>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-5 pt-4 border-t border-slate-100 dark:border-white/5">
                  {p.tags.map((t) => (
                    <span key={t} className="text-[11px] px-2.5 py-1 rounded-full bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300">
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </section>

        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <span className="text-xs font-bold text-cyan-500">نحوه کار ما</span>
            <h2 className="text-2xl sm:text-3xl font-black mt-1">فرآیند استقرار و همکاری</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {PROCESS.map((s) => (
              <div key={s.num} className="p-6 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/85">
                <div className="text-3xl font-black brand-text font-mono" dir="ltr">{s.num}</div>
                <h3 className="font-extrabold text-lg mt-2">{s.title}</h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-2 leading-6">{s.desc}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
      <Footer />
      <SupportWidget />
    </div>
  );
}
