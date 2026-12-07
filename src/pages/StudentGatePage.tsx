import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { GraduationCap, ShieldCheck, ArrowLeft, Clock, Trash2, Monitor, Lock } from 'lucide-react';
import { getAndroidAppVersion, isStudentOnlyAndroidApp } from '../utils/screenCapture';
import { parseTeacherRoomInput } from './TeacherGatePage';

const STUDENT_RECENT_KEY = 'nc_student_recent_rooms_v1';

interface RecentRoom {
  slug: string;
  route: string;
  openedAt: string;
}

function loadRecent(): RecentRoom[] {
  try {
    const raw = localStorage.getItem(STUDENT_RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x.slug === 'string' && typeof x.route === 'string')
      .slice(0, 6);
  } catch {
    return [];
  }
}

function saveRecent(list: RecentRoom[]): void {
  try {
    localStorage.setItem(STUDENT_RECENT_KEY, JSON.stringify(list.slice(0, 6)));
  } catch {
    // ignore storage errors
  }
}

/**
 * Locked entry screen for the Student Android APK (`NavidClass-Student.apk` / `ir.navidclass.student`).
 * Zero room creation, zero signup, zero dashboard, zero teacher login: students enter ONLY their
 * teacher's classroom link/code. Mic, camera, whiteboard, and full Android `MediaProjection` screen
 * sharing activate ONLY when the teacher grants permission inside the live room (and stop immediately if revoked).
 */
export function StudentGatePage() {
  const navigate = useNavigate();
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [recent, setRecent] = useState<RecentRoom[]>([]);
  const studentApp = isStudentOnlyAndroidApp();
  const appVer = getAndroidAppVersion();

  useEffect(() => {
    setRecent(loadRecent());
  }, []);

  const openRoom = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const res = parseTeacherRoomInput(input, true);
    if (!res.ok) {
      setError(
        res.error.includes('نمونه')
          ? 'استفاده از کلاس‌های نمونه در نسخه دانش‌آموز مجاز نیست. لطفاً لینک یا کد کلاس را از معلم خود دریافت کنید.'
          : res.error
      );
      return;
    }
    const next: RecentRoom[] = [
      { slug: res.slug, route: res.route, openedAt: new Date().toLocaleDateString('fa-IR') },
      ...recent.filter((r) => r.slug !== res.slug),
    ].slice(0, 6);
    setRecent(next);
    saveRecent(next);
    navigate(res.route);
  };

  const removeRecent = (slug: string) => {
    const next = recent.filter((r) => r.slug !== slug);
    setRecent(next);
    saveRecent(next);
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[#050a14] text-slate-100 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-3xl border border-emerald-500/35 bg-[#0b1222] shadow-2xl p-6 sm:p-7 space-y-5">
        {/* Header badge */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-emerald-500 to-sky-500 flex items-center justify-center shadow-lg">
              <GraduationCap className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-black text-white leading-tight">NavidClass دانش‌آموز</h1>
              <p className="text-[11px] text-emerald-300 font-semibold">
                نسخه شرکت در کلاس{appVer ? ` • v${appVer}` : ''}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 text-[10px] font-extrabold">
            <Lock className="w-3 h-3" />
            با اجازه معلم
          </span>
        </div>

        {/* Permission explanation */}
        <div className="p-3.5 rounded-2xl bg-slate-900/90 border border-white/10 text-xs text-slate-300 leading-6 space-y-1.5">
          <div className="font-extrabold text-sky-300 flex items-center gap-1.5 text-[11.5px]">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            دسترسی‌ها تحت کنترل معلم کلاس است
          </div>
          <p className="text-[11px] text-slate-300 leading-5">
            با لینک یا کد کلاس دریافتی از معلم وارد شوید. میکروفون، دوربین، تخته و{' '}
            <b className="text-emerald-200">اشتراک زنده صفحه گوشی</b> فقط در صورتی که{' '}
            <b>معلم اجازه بدهد</b> فعال می‌شوند و با لغو دسترسی، فوراً متوقف خواهند شد.
          </p>
        </div>

        {/* Room link / code form */}
        <form onSubmit={openRoom} className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-slate-200 mb-1.5">
              لینک یا کد کلاس (از معلم دریافت کنید)
            </label>
            <input
              type="text"
              dir="ltr"
              required
              autoComplete="off"
              spellCheck={false}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (error) setError('');
              }}
              placeholder="مثال: k7m2p9 یا https://.../Class/#/c/k7m2p9"
              className="w-full px-3.5 py-3 rounded-xl bg-white/5 border border-white/15 focus:border-emerald-400 outline-none text-sm text-white placeholder:text-slate-500"
            />
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-[11.5px] leading-5 font-semibold">
              {error}
            </div>
          )}

          <button
            type="submit"
            className="w-full py-3 rounded-xl bg-gradient-to-l from-emerald-600 to-sky-600 hover:from-emerald-500 hover:to-sky-500 text-white text-sm font-black shadow-xl inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Monitor className="w-4 h-4" />
            <span>ورود به کلاس</span>
            <ArrowLeft className="w-4 h-4" />
          </button>
        </form>

        {/* Recent classrooms */}
        {recent.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-white/10">
            <div className="text-[11px] font-bold text-slate-400 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              کلاس‌های اخیر من
            </div>
            <div className="space-y-1.5">
              {recent.map((r) => (
                <div
                  key={r.slug}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10"
                >
                  <button
                    type="button"
                    onClick={() => navigate(r.route)}
                    className="flex-1 text-right flex items-center justify-between gap-2 cursor-pointer hover:text-emerald-300 transition"
                  >
                    <span dir="ltr" className="font-mono text-xs font-extrabold text-sky-300">
                      {r.slug}
                    </span>
                    <span className="text-[10px] text-slate-400">{r.openedAt}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeRecent(r.slug)}
                    title="حذف از فهرست"
                    className="p-1 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="text-center text-[10.5px] text-slate-400 leading-5 pt-1">
          {studentApp ? (
            <span className="text-emerald-300 font-bold">
              ✅ آماده اشتراک زنده صفحه گوشی (پس از تأیید اجازه توسط معلم).
            </span>
          ) : (
            <span>امکان ساخت کلاس در این نسخه وجود ندارد — مخصوص شرکت در کلاس‌های فعال.</span>
          )}
        </div>
      </div>
    </div>
  );
}
export default StudentGatePage;
