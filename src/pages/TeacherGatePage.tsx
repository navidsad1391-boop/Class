import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, ShieldCheck, ArrowLeft, Clock, Trash2, Smartphone, KeyRound } from 'lucide-react';
import { getAndroidAppVersion, isTeacherOnlyAndroidApp } from '../utils/screenCapture';

const RECENT_STORAGE_KEY = 'nc_teacher_recent_rooms_v1';
const DEMO_SLUGS = new Set(['cyber-security', 'web-webinar', 'tech-meeting', 'calligraphy-live']);

interface RecentRoom {
  slug: string;
  route: string;
  openedAt: string;
}

/**
 * Extract a safe internal classroom route (`/c/<slug>` or `/room/<slug>` + query params like `?p=...`)
 * from any room link, deep link (`navidclass-teacher://open?url=...`), or short room code typed by the teacher.
 */
export function parseTeacherRoomInput(
  rawInput: string,
  enforceNoDemo = false
): { ok: true; slug: string; route: string } | { ok: false; error: string } {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'لطفاً لینک کامل کلاس یا کد اختصاصی کلاس را وارد کنید.' };
  }

  let candidate = trimmed;

  // Unwrap deep-link query param (`navidclass-teacher://open?url=...` / `navidclass-student://open?url=...`)
  if (/^navidclass(?:-(?:teacher|creator|student))?:\/\//i.test(candidate)) {
    try {
      const u = new URL(candidate);
      const inner = u.searchParams.get('url');
      if (inner) candidate = decodeURIComponent(inner);
    } catch {
      return { ok: false, error: 'فرمت لینک برنامه نامعتبر است.' };
    }
  }

  let slug = '';
  let query = '';
  let prefix: 'c' | 'room' = 'c';

  if (/^https?:\/\//i.test(candidate)) {
    try {
      const parsed = new URL(candidate);
      const frag = parsed.hash ? parsed.hash.replace(/^#/, '') : '';
      const rawRoute = frag || parsed.pathname.replace(/^\/Class(?=\/|$)/i, '');
      const [pathPart, qPart] = rawRoute.split('?');
      const m = pathPart.match(/^\/(c|room)\/([a-zA-Z0-9_-]{2,80})\/?$/);
      if (!m) {
        return {
          ok: false,
          error: 'این لینک مربوط به صفحه یک کلاس نیست. فقط لینک اختصاصی کلاس (دارای ‎/c/‎ یا ‎/room/‎) مجاز است.',
        };
      }
      prefix = m[1] === 'room' ? 'room' : 'c';
      slug = m[2].toLowerCase();
      query = qPart || (parsed.search ? parsed.search.replace(/^\?/, '') : '');
    } catch {
      return { ok: false, error: 'لینک واردشده معتبر نیست.' };
    }
  } else {
    // Allow `/c/abc123`, `#/room/abc123`, or plain room code `abc123`
    const cleaned = candidate.replace(/^#/, '').trim();
    const [pathPart, qPart] = cleaned.split('?');
    const mRoute = pathPart.match(/^\/?(c|room)\/([a-zA-Z0-9_-]{2,80})\/?$/i);
    if (mRoute) {
      prefix = mRoute[1].toLowerCase() === 'room' ? 'room' : 'c';
      slug = mRoute[2].toLowerCase();
      query = qPart || '';
    } else if (/^[a-zA-Z0-9_-]{3,80}$/.test(pathPart)) {
      slug = pathPart.toLowerCase();
      query = qPart || '';
    } else {
      return {
        ok: false,
        error: 'کد یا لینک کلاس معتبر نیست. نمونه: k7m2p9 یا لینک کامل ارائه‌شده توسط سازنده.',
      };
    }
  }

  if (enforceNoDemo && DEMO_SLUGS.has(slug)) {
    return {
      ok: false,
      error: 'استفاده رایگان از کلاس‌های نمونه در نسخه مدرس مجاز نیست. لطفاً لینک و رمز اختصاصی کلاس خود را از سازنده (مدیر) دریافت کنید.',
    };
  }

  const route = `/${prefix}/${encodeURIComponent(slug)}${query ? `?${query}` : ''}`;
  return { ok: true, slug, route };
}

function loadRecentRooms(): RecentRoom[] {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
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

function saveRecentRooms(list: RecentRoom[]): void {
  try {
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(list.slice(0, 6)));
  } catch {
    // ignore storage errors
  }
}

/**
 * Locked entry screen for the Teacher Android APK (`NavidClass-Teacher.apk` / `ir.navidclass.teacher`).
 * Zero room creation, zero signup, zero dashboard, zero demo/free usage: teachers can ONLY enter
 * a specific classroom assigned & licensed by the platform Creator (using room link/code + dedicated credentials).
 */
export function TeacherGatePage() {
  const navigate = useNavigate();
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [recent, setRecent] = useState<RecentRoom[]>([]);
  const teacherApp = isTeacherOnlyAndroidApp();
  const appVer = getAndroidAppVersion();

  useEffect(() => {
    setRecent(loadRecentRooms());
  }, []);

  const openRoom = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const res = parseTeacherRoomInput(input, true);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    const next: RecentRoom[] = [
      { slug: res.slug, route: res.route, openedAt: new Date().toLocaleDateString('fa-IR') },
      ...recent.filter((r) => r.slug !== res.slug),
    ].slice(0, 6);
    setRecent(next);
    saveRecentRooms(next);
    navigate(res.route);
  };

  const removeRecent = (slug: string) => {
    const next = recent.filter((r) => r.slug !== slug);
    setRecent(next);
    saveRecentRooms(next);
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[#050a14] text-slate-100 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-3xl border border-violet-500/35 bg-[#0b1222] shadow-2xl p-6 sm:p-7 space-y-5">
        {/* Header badge */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-violet-600 to-emerald-500 flex items-center justify-center shadow-lg">
              <Smartphone className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-black text-white leading-tight">NavidClass مدرس</h1>
              <p className="text-[11px] text-violet-300 font-semibold">
                نسخه اختصاصی برگزاری کلاس{appVer ? ` • v${appVer}` : ''}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-violet-500/15 border border-violet-400/40 text-violet-200 text-[10px] font-extrabold">
            <Lock className="w-3 h-3" />
            فقط کلاس مجاز
          </span>
        </div>

        {/* Strict anti-free-use license notice */}
        <div className="p-3.5 rounded-2xl bg-slate-900/90 border border-white/10 text-xs text-slate-300 leading-6 space-y-1.5">
          <div className="font-extrabold text-emerald-300 flex items-center gap-1.5 text-[11.5px]">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            اشتراک اختصاصی صادرشده توسط سازنده (مدیر)
          </div>
          <p className="text-[11px] text-slate-300 leading-5">
            در <b>نسخه مدرس</b> امکان ساخت کلاس جدید، ثبت‌نام یا استفاده رایگان وجود ندارد. برای ورود و اشتراک زنده صفحه گوشی، <b>لینک یا کد کلاس</b> و سپس <b>نام کاربری و رمز اختصاصی</b> دریافتی از مدیر سامانه را وارد کنید.
          </p>
        </div>

        {/* Room link / code entry form */}
        <form onSubmit={openRoom} className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-slate-200 mb-1.5">
              لینک یا کد اختصاصی کلاس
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
              className="w-full px-3.5 py-3 rounded-xl bg-white/5 border border-white/15 focus:border-violet-400 outline-none text-sm text-white placeholder:text-slate-500"
            />
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-[11.5px] leading-5 font-semibold">
              {error}
            </div>
          )}

          <button
            type="submit"
            className="w-full py-3 rounded-xl bg-gradient-to-l from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white text-sm font-black shadow-xl inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            <span>ادامه به صفحه ورود مدرس</span>
            <ArrowLeft className="w-4 h-4" />
          </button>
        </form>

        {/* Recent authorized rooms */}
        {recent.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-white/10">
            <div className="text-[11px] font-bold text-slate-400 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              کلاس‌های اخیر شما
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
                    className="flex-1 text-right flex items-center justify-between gap-2 cursor-pointer hover:text-violet-300 transition"
                  >
                    <span dir="ltr" className="font-mono text-xs font-extrabold text-cyan-300">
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

        {/* Footer note */}
        <div className="text-center text-[10.5px] text-slate-400 leading-5 pt-1">
          {teacherApp ? (
            <span className="text-emerald-300 font-bold">
              ✅ مجوز ضبط نمایشگر اندروید (MediaProjection) آماده است.
            </span>
          ) : (
            <span>
              هنوز کلاس اختصاصی ندارید؟ برای دریافت اشتراک و لینک کلاس با مدیر (سازنده) تماس بگیرید.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
export default TeacherGatePage;
