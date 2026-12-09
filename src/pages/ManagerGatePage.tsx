import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, ShieldCheck, ArrowLeft, Clock, Trash2, Smartphone, KeyRound } from 'lucide-react';
import { getAndroidAppVersion, isManagerOnlyAndroidApp } from '../utils/screenCapture';

const RECENT_STORAGE_KEY = 'nc_manager_recent_rooms_v1';
const DEMO_SLUGS = new Set(['cyber-security', 'web-webinar', 'tech-meeting', 'calligraphy-live']);

interface RecentRoom {
  slug: string;
  route: string;
  openedAt: string;
}

export function parseManagerRoomInput(
  rawInput: string,
  enforceNoDemo = false
): { ok: true; slug: string; route: string } | { ok: false; error: string } {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'لطفاً لینک کامل مدرسه یا کد اختصاصی مدرسه را وارد کنید.' };
  }

  let candidate = trimmed;

  if (/^navidclass(?:-(?:manager|teacher|creator|student))?:\/\//i.test(candidate)) {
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
          error: 'این لینک مربوط به صفحه یک مدرسه/کلاس نیست. فقط لینک اختصاصی مجاز است.',
        };
      }
      prefix = m[1] === 'room' ? 'room' : 'c';
      slug = m[2].toLowerCase();
      query = qPart || (parsed.search ? parsed.search.replace(/^\?/, '') : '');
    } catch {
      return { ok: false, error: 'لینک واردشده معتبر نیست.' };
    }
  } else {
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
        error: 'کد یا لینک مدرسه معتبر نیست. نمونه: math-grade-3 یا لینک کامل ارائه‌شده توسط سازنده.',
      };
    }
  }

  if (enforceNoDemo && DEMO_SLUGS.has(slug)) {
    return {
      ok: false,
      error: 'استفاده از کلاس‌های نمونه در نسخه مدیریت Escuela مجاز نیست. لطفاً لینک و کد Escuela خود را از سازنده دریافت کنید.',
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
  } catch {}
}

/**
 * Locked entry screen for the School Manager Android APK (`NavidClass-Manager.apk` / `ir.navidclass.manager`).
 * Manager can ONLY enter their own assigned school classroom (created & licensed by platform Creator).
 * No school creation, no signup, zero free usage.
 */
export function ManagerGatePage() {
  const navigate = useNavigate();
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [recent, setRecent] = useState<RecentRoom[]>([]);
  const managerApp = isManagerOnlyAndroidApp();
  const appVer = getAndroidAppVersion();

  useEffect(() => {
    setRecent(loadRecentRooms());
  }, []);

  const openRoom = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const res = parseManagerRoomInput(input, true);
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
      <div className="w-full max-w-md rounded-3xl border border-cyan-500/35 bg-[#0b1222] shadow-2xl p-6 sm:p-7 space-y-5">
        {/* Header badge */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-cyan-600 to-emerald-500 flex items-center justify-center shadow-lg">
              <Smartphone className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-black text-white leading-tight">NavidClass مدیریت Escuela</h1>
              <p className="text-[11px] text-cyan-300 font-semibold">
                نسخه اختصاصی مدیریت Escuela{appVer ? ` • v${appVer}` : ''}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 text-[10px] font-extrabold">
            <Lock className="w-3 h-3" />
            Escuela مجاز
          </span>
        </div>

        {/* License notice */}
        <div className="p-3.5 rounded-2xl bg-slate-900/90 border border-white/10 text-xs text-slate-300 leading-6 space-y-1.5">
          <div className="font-extrabold text-cyan-300 flex items-center gap-1.5 text-[11.5px]">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            اشتراک اختصاصی Escuela صادرشده توسط سازنده (مدیر پلتفرم)
          </div>
          <p className="text-[11px] text-slate-300 leading-5">
            در <b>نسخه مدیریت Escuela</b> امکان ساخت Escuela جدید، ثبت‌نام یا استفاده رایگان وجود ندارد.
            برای ورود به Escuela خود، <b>لینک یا کد Escuela</b> و سپس <b>نام کاربری و رمز اختصاصی</b>
            دریافتی از سازنده را وارد کنید. هم‌اکنون می‌توانید بسته اشتراک را خریداری کنید و کلاس بسازید.
          </p>
        </div>

        {/* Room link / code entry form */}
        <form onSubmit={openRoom} className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-slate-200 mb-1.5">
              لینک یا کد Escuela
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
              placeholder="مثال: math-grade-3 یا https://.../Class/#/c/math-grade-3"
              className="w-full px-3.5 py-3 rounded-xl bg-white/5 border border-white/15 focus:border-cyan-400 outline-none text-sm text-white placeholder:text-slate-500"
            />
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-[11.5px] leading-5 font-semibold">
              {error}
            </div>
          )}

          <button
            type="submit"
            className="w-full py-3 rounded-xl bg-gradient-to-l from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 text-white text-sm font-black shadow-xl inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            <span>وارد Escuela خود شوید</span>
            <ArrowLeft className="w-4 h-4" />
          </button>
        </form>

        {/* Recent authorized rooms */}
        {recent.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-white/10">
            <div className="text-[11px] font-bold text-slate-400 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              Escuela‌های اخیر شما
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
                    className="flex-1 text-right flex items-center justify-between gap-2 cursor-pointer hover:text-cyan-300 transition"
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
          {managerApp ? (
            <span className="text-cyan-300 font-bold">
              ✅ مجوز ضبط نمایشگر اندروید (MediaProjection) آماده است.
            </span>
          ) : (
            <span>
              هنوز Escuela اختصاصی ندارید؟ برای دریافت اشتراک و لینک Escuela با سازنده (مدیر پلتفرم) تماس بگیرید.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export default ManagerGatePage;
