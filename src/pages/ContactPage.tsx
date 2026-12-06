import { useState } from 'react';
import { Phone, Mail, Clock, MapPin, Send, CheckCircle2 } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { SupportWidget } from '../components/SupportWidget';
import { useBranding } from '../context/BrandingContext';
import { apiFetch } from '../utils/api';
import { useToast } from '../context/ToastContext';

export function ContactPage() {
  const { settings } = useBranding();
  const { toast } = useToast();
  const [form, setForm] = useState({ name: '', organization: '', phone: '', email: '', estimated_users: '100-500', message: '' });
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    try {
      await apiFetch('/api/support/contact', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setSent(true);
      toast('درخواست مشاوره شما با موفقیت ثبت شد!', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#050a14] text-slate-900 dark:text-slate-100">
      <Navbar />
      <main className="pt-28 pb-20 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <span className="text-xs font-bold text-cyan-500">تماس و مشاوره سازمانی</span>
          <h1 className="text-3xl sm:text-4xl font-black mt-2">با تیم {settings.brand_name} در ارتباط باشید</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-3">
            برای دریافت مشاوره انتخاب سرویس، استقرار سرور اختصاصی، برندینگ White-Label یا هماهنگی رویدادهای بالای ۱۰۰۰ نفر فرم زیر را تکمیل کنید.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5 space-y-4">
            {[
              { icon: Phone, title: 'پشتیبانی تلفنی', val: settings.support_phone_1, ltr: true },
              { icon: Phone, title: 'روابط عمومی و فروش', val: settings.support_phone_2, ltr: true },
              { icon: Clock, title: 'ساعات پاسخگویی', val: settings.support_hours, ltr: false },
              { icon: Mail, title: 'ایمیل سازمانی', val: settings.support_email, ltr: true },
              { icon: MapPin, title: 'نشانی دفتر', val: settings.company_address, ltr: false },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="p-4 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/85 flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-cyan-500/15 text-cyan-500 flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">{item.title}</div>
                    <div className="font-bold text-sm mt-0.5" dir={item.ltr ? 'ltr' : 'rtl'}>{item.val}</div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="lg:col-span-7 p-6 sm:p-8 rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/85">
            {sent ? (
              <div className="py-12 text-center space-y-3">
                <CheckCircle2 className="w-14 h-14 text-emerald-500 mx-auto" />
                <h3 className="text-xl font-black">درخواست شما با موفقیت ثبت شد</h3>
                <p className="text-sm text-slate-500 max-w-md mx-auto">
                  پیام شما در پنل مدیریت بخش «پشتیبانی و درخواست‌ها» ذخیره شد. کارشناسان ما در اسرع وقت با شما تماس می‌گیرند.
                </p>
                <button
                  onClick={() => {
                    setSent(false);
                    setForm({ name: '', organization: '', phone: '', email: '', estimated_users: '100-500', message: '' });
                  }}
                  className="mt-3 px-5 py-2 rounded-xl bg-cyan-500 text-white text-xs font-bold cursor-pointer"
                >
                  ارسال پیام جدید
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4 text-sm">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">نام و نام خانوادگی *</label>
                    <input
                      required
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">نام سازمان / آموزشگاه</label>
                    <input
                      value={form.organization}
                      onChange={(e) => setForm({ ...form, organization: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">شماره تماس *</label>
                    <input
                      required
                      dir="ltr"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="0912..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">ایمیل</label>
                    <input
                      type="email"
                      dir="ltr"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      placeholder="you@company.ir"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">برآورد کاربران آنلاین همزمان</label>
                  <select
                    value={form.estimated_users}
                    onChange={(e) => setForm({ ...form, estimated_users: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500"
                  >
                    <option value="5-50">۵ تا ۵۰ کاربر</option>
                    <option value="50-100">۵۰ تا ۱۰۰ کاربر</option>
                    <option value="100-500">۱۰۰ تا ۵۰۰ کاربر</option>
                    <option value="500-2000">۵۰۰ تا ۲,۰۰۰ کاربر</option>
                    <option value="2000+">بیش از ۲,۰۰۰ کاربر (رویداد ویژه / سرور اختصاصی)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">شرح درخواست *</label>
                  <textarea
                    required
                    rows={4}
                    value={form.message}
                    onChange={(e) => setForm({ ...form, message: e.target.value })}
                    placeholder="نیازهای آموزشی یا سازمانی خود را بنویسید..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={sending}
                  className="w-full py-3 rounded-xl text-white font-bold flex items-center justify-center gap-2 shadow-lg cursor-pointer"
                  style={{ background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})` }}
                >
                  <Send className="w-4 h-4" />
                  {sending ? 'در حال ارسال...' : 'ارسال درخواست مشاوره'}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>
      <Footer />
      <SupportWidget />
    </div>
  );
}
