import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogIn, UserPlus } from 'lucide-react';
import { Logo } from '../components/Logo';
import { assetUrl } from '../utils/api';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import { useToast } from '../context/ToastContext';

export function AuthPage() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'student' | 'operator'>('student');
  const [busy, setBusy] = useState(false);

  const { login, register } = useAuth();
  const { settings } = useBranding();
  const { toast } = useToast();
  const navigate = useNavigate();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === 'login') {
        const u = await login(email, password);
        toast(`خوش آمدید ${u.name}!`, 'success');
      } else {
        const u = await register({ name, email, phone, password, role });
        toast(`حساب کاربری ${u.name} با موفقیت ساخته شد!`, 'success');
      }
      navigate('/dashboard');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#050a14] text-white grid grid-cols-1 lg:grid-cols-12">
      <div className="lg:col-span-5 relative hidden lg:flex flex-col justify-between p-12 overflow-hidden border-l border-white/10">
        <img src={assetUrl('images/hero-network.jpg')} alt="" className="absolute inset-0 w-full h-full object-cover opacity-50" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#050a14] via-[#050a14]/70 to-[#050a14]/60" />
        <div className="relative z-10">
          <Link to="/"><Logo size="lg" showSub /></Link>
        </div>
        <div className="relative z-10 space-y-4">
          <h2 className="text-3xl font-black leading-snug">یک پنل یکپارچه برای تمام کلاس‌ها، وبینارها و جلسات شما</h2>
          <p className="text-sm text-slate-300 leading-7">
            ساخت تا ۵۰۰ اتاق مجزا، وایت‌برد جادویی همگام، ضبط ابری 720p با دانلود جداگانه صدا و تصویر، آزمون آنلاین، دوره‌ها، شبکه اجتماعی، تسک‌بورد و تنظیمات White-Label.
          </p>
        </div>
        <div className="relative z-10 text-xs text-slate-400">
          پشتیبانی: <span dir="ltr">{settings.support_phone_1}</span> • {settings.support_hours}
        </div>
      </div>

      <div className="lg:col-span-7 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-6">
          <div className="flex items-center justify-between lg:hidden">
            <Link to="/"><Logo size="md" showSub /></Link>
            <Link to="/" className="text-xs text-cyan-400">بازگشت به خانه</Link>
          </div>

          <div>
            <h1 className="text-2xl font-black">{mode === 'login' ? 'ورود به پنل کاربری' : 'ساخت حساب کاربری جدید'}</h1>
            <p className="text-xs text-slate-400 mt-1">
              {mode === 'login' ? 'نام کاربری و رمز اختصاصی خود را وارد کنید' : 'در چند ثانیه عضو پلتفرم شوید'}
            </p>
          </div>

          <div className="grid grid-cols-2 p-1 rounded-xl bg-white/5 border border-white/10 text-xs font-bold">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`py-2 rounded-lg transition cursor-pointer ${mode === 'login' ? 'bg-cyan-500 text-white' : 'text-slate-400'}`}
            >
              ورود
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={`py-2 rounded-lg transition cursor-pointer ${mode === 'register' ? 'bg-cyan-500 text-white' : 'text-slate-400'}`}
            >
              ثبت‌نام
            </button>
          </div>

          <form onSubmit={submit} className="space-y-4 text-sm">
            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">نام و نام خانوادگی</label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="مثلاً: رضا محمدی"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 outline-none focus:border-cyan-500"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">شماره موبایل</label>
                    <input
                      dir="ltr"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="0912..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">نقش کاربری</label>
                    <select
                      value={role}
                      onChange={(e) => setRole(e.target.value as 'student' | 'operator')}
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-white/10 outline-none focus:border-cyan-500"
                    >
                      <option value="student">دانش‌آموز / کاربر</option>
                      <option value="operator">مدرس / اپراتور</option>
                    </select>
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                {mode === 'login' ? 'نام کاربری یا ایمیل' : 'ایمیل'}
              </label>
              <input
                required
                type={mode === 'login' ? 'text' : 'email'}
                dir="ltr"
                placeholder={mode === 'login' ? 'نام کاربری یا ایمیل' : 'name@example.com'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 outline-none focus:border-cyan-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">رمز عبور</label>
              <input
                required
                type="password"
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 outline-none focus:border-cyan-500"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 rounded-xl font-bold text-white flex items-center justify-center gap-2 shadow-xl transition hover:opacity-95 cursor-pointer"
              style={{ background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})` }}
            >
              {mode === 'login' ? <LogIn className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
              {busy ? 'لطفاً صبر کنید...' : mode === 'login' ? 'ورود به حساب' : 'ایجاد حساب کاربری'}
            </button>
          </form>


        </div>
      </div>
    </div>
  );
}
