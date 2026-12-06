import { Link } from 'react-router-dom';
import { Phone, Mail, Clock, MapPin, ShieldCheck } from 'lucide-react';
import { Logo } from './Logo';
import { useBranding } from '../context/BrandingContext';

export function Footer() {
  const { settings } = useBranding();

  return (
    <footer className="no-print border-t border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#040811] text-slate-600 dark:text-slate-400">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-10">
        <div className="space-y-4">
          <Logo size="lg" showSub />
          <p className="text-sm leading-7 text-slate-600 dark:text-slate-400">
            {settings.tagline}. تجربه‌ای پایدار، سریع و بدون نیاز به نصب نرم‌افزار جانبی روی زیرساخت بومی.
          </p>
          <div className="inline-flex items-center gap-2 text-xs font-medium px-3 py-1.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
            <ShieldCheck className="w-4 h-4" />
            سازگار با اینترنت ملی و فونت کاملاً بومی
          </div>
        </div>

        <div>
          <h4 className="font-bold text-slate-900 dark:text-white mb-4">دسترسی سریع</h4>
          <ul className="space-y-2.5 text-sm">
            <li><Link to="/" className="hover:text-cyan-400 transition">صفحه اصلی</Link></li>
            <li><Link to="/services" className="hover:text-cyan-400 transition">خدمات و قابلیت‌ها</Link></li>
            <li><Link to="/dashboard/rooms" className="hover:text-cyan-400 transition">مدیریت اتاق‌های آنلاین</Link></li>
            <li><Link to="/dashboard/courses" className="hover:text-cyan-400 transition">دوره‌های آموزشی (LMS)</Link></li>
            <li><Link to="/dashboard/exams" className="hover:text-cyan-400 transition">سرویس آزمون آنلاین</Link></li>
            <li><Link to="/contact" className="hover:text-cyan-400 transition">مشاوره سازمانی</Link></li>
          </ul>
        </div>

        <div>
          <h4 className="font-bold text-slate-900 dark:text-white mb-4">امکانات پلتفرم</h4>
          <ul className="space-y-2.5 text-sm">
            <li><Link to="/room/cyber-security" className="hover:text-cyan-400 transition">کلاس آنلاین تعاملی زنده</Link></li>
            <li><Link to="/dashboard/recordings" className="hover:text-cyan-400 transition">ضبط ابری ۷۲۰p و دانلود جداگانه</Link></li>
            <li><Link to="/dashboard/community" className="hover:text-cyan-400 transition">شبکه اجتماعی و گروه‌ها</Link></li>
            <li><Link to="/dashboard/tasks" className="hover:text-cyan-400 transition">تسک منیجمنت (Kanban)</Link></li>
            <li><Link to="/dashboard/enterprise" className="hover:text-cyan-400 transition">White-Label، دامنه و API</Link></li>
            <li><Link to="/dashboard/billing" className="hover:text-cyan-400 transition">امور مالی و فاکتور رسمی</Link></li>
          </ul>
        </div>

        <div className="space-y-3 text-sm">
          <h4 className="font-bold text-slate-900 dark:text-white mb-4">پشتیبانی و ارتباط</h4>
          <div className="flex items-center gap-2.5">
            <Phone className="w-4 h-4 text-cyan-400 shrink-0" />
            <span dir="ltr">{settings.support_phone_1}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Phone className="w-4 h-4 text-cyan-400 shrink-0" />
            <span dir="ltr">{settings.support_phone_2}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Clock className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>{settings.support_hours}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Mail className="w-4 h-4 text-cyan-400 shrink-0" />
            <span dir="ltr">{settings.support_email}</span>
          </div>
          <div className="flex items-start gap-2.5">
            <MapPin className="w-4 h-4 text-cyan-400 shrink-0 mt-1" />
            <span>{settings.company_address}</span>
          </div>
        </div>
      </div>

      <div className="border-t border-slate-200 dark:border-white/5 py-5 px-4 text-center text-xs text-slate-500">
        © ۱۴۰۵ {settings.company_name} ({settings.brand_en}) — تمامی حقوق محفوظ است.
      </div>
    </footer>
  );
}
