import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Menu, X, Sun, Moon, LayoutDashboard, LogIn, Radio } from 'lucide-react';
import { Logo } from './Logo';
import { useBranding } from '../context/BrandingContext';
import { useAuth } from '../context/AuthContext';

export function Navbar() {
  const [open, setOpen] = useState(false);
  const { darkMode, toggleDarkMode, settings } = useBranding();
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const navItems = [
    { label: 'خانه', to: '/' },
    { label: 'خدمات و قابلیت‌ها', to: '/services' },
    { label: 'تعرفه‌ها', to: '/#pricing' },
    { label: 'سؤالات متداول', to: '/#faq' },
    { label: 'تماس و مشاوره', to: '/contact' },
  ];

  const handleNavClick = (to: string) => {
    setOpen(false);
    if (to.startsWith('/#')) {
      const id = to.slice(2);
      if (location.pathname === '/') {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
      } else {
        navigate('/');
        setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 150);
      }
      return;
    }
    navigate(to);
  };

  return (
    <header className="no-print fixed top-0 inset-x-0 z-50 border-b border-slate-200/70 dark:border-white/10 bg-white/80 dark:bg-[#050a14]/80 backdrop-blur-xl">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <Link to="/" className="shrink-0">
          <Logo size="md" showSub />
        </Link>

        <nav className="hidden lg:flex items-center gap-1">
          {navItems.map((item) => {
            const active = location.pathname === item.to;
            return (
              <button
                key={item.to}
                onClick={() => handleNavClick(item.to)}
                className={`px-3.5 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'text-cyan-600 dark:text-cyan-400 bg-cyan-500/10'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/5'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="hidden md:flex items-center gap-2.5">
          <Link
            to="/room/cyber-security"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/20 transition"
          >
            <Radio className="w-3.5 h-3.5 animate-pulse" />
            ورود به کلاس زنده
          </Link>

          <button
            onClick={toggleDarkMode}
            title={darkMode ? 'حالت روشن' : 'حالت تیره'}
            className="p-2 rounded-xl border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {user ? (
            <Link
              to="/dashboard"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-white shadow-lg transition hover:opacity-95"
              style={{
                background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})`,
              }}
            >
              <LayoutDashboard className="w-4 h-4" />
              پنل کاربری
            </Link>
          ) : (
            <Link
              to="/auth"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-white shadow-lg transition hover:opacity-95"
              style={{
                background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})`,
              }}
            >
              <LogIn className="w-4 h-4" />
              ورود / ثبت‌نام
            </Link>
          )}
        </div>

        <div className="flex lg:hidden items-center gap-2">
          <button
            onClick={toggleDarkMode}
            className="md:hidden p-2 rounded-xl border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setOpen((o) => !o)}
            className="p-2 rounded-xl border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200"
          >
            {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="lg:hidden border-t border-slate-200 dark:border-white/10 bg-white dark:bg-[#070d1b] px-4 py-4 space-y-2">
          {navItems.map((item) => (
            <button
              key={item.to}
              onClick={() => handleNavClick(item.to)}
              className="block w-full text-right px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5"
            >
              {item.label}
            </button>
          ))}
          <div className="pt-2 border-t border-slate-200 dark:border-white/10 flex flex-col gap-2">
            <Link
              to="/room/cyber-security"
              onClick={() => setOpen(false)}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30"
            >
              <Radio className="w-4 h-4" />
              ورود سریع به کلاس زنده
            </Link>
            <Link
              to={user ? '/dashboard' : '/auth'}
              onClick={() => setOpen(false)}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold text-white"
              style={{
                background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})`,
              }}
            >
              {user ? 'ورود به پنل کاربری' : 'ورود / ثبت‌نام'}
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
