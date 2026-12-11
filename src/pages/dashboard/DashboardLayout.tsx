import { useState } from 'react';
import { NavLink, Outlet, Navigate, Link, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Video,
  Disc,
  ClipboardCheck,
  GraduationCap,
  FolderOpen,
  Users,
  KanbanSquare,
  CreditCard,
  Building2,
  LifeBuoy,
  ShieldCheck,
  Wallet,
  LogOut,
  Menu,
  X,
  Sun,
  Moon,
  Home,
} from 'lucide-react';
import { Logo } from '../../components/Logo';
import { useAuth } from '../../context/AuthContext';
import { useBranding } from '../../context/BrandingContext';
import { roleLabel, toFaDigits } from '../../utils/format';
import { SchoolsTab } from './SchoolsTab';
import { AdminTab } from './AdminTab';

const MENU = [
  { to: '/dashboard', label: 'نمای کلی', icon: LayoutDashboard, end: true },
  { to: '/dashboard/rooms', label: 'اتاق‌های کلاس و وبینار', icon: Video },
  { to: '/dashboard/recordings', label: 'ضبط ابری (720p)', icon: Disc },
  { to: '/dashboard/exams', label: 'سرویس آزمون آنلاین', icon: ClipboardCheck },
  { to: '/dashboard/courses', label: 'دوره‌های آموزشی (LMS)', icon: GraduationCap },
  { to: '/dashboard/files', label: 'مرکز آپلود و فایل‌ها', icon: FolderOpen },
  { to: '/dashboard/community', label: 'شبکه اجتماعی و گروه‌ها', icon: Users },
  { to: '/dashboard/tasks', label: 'تسک منیجمنت (Kanban)', icon: KanbanSquare },
  { to: '/dashboard/billing', label: 'امور مالی، فاکتور و تخفیف', icon: CreditCard },
  { to: '/dashboard/enterprise', label: 'تنظیمات سازمانی و برند', icon: Building2 },
  { to: '/dashboard/support', label: 'پشتیبانی و تیکت‌ها', icon: LifeBuoy },
  { to: '/dashboard/schools', label: 'مدارس و کلاس‌ها', icon: Building2, roles: ['creator', 'admin'] },
  { to: '/dashboard/admin', label: 'پنل مدیر', icon: ShieldCheck, roles: ['admin'] },
  { to: '/dashboard/manager', label: 'پنل مدیریت مدرسة', icon: Wallet, roles: ['school_manager'] },
];

export function DashboardLayout() {
  const { user, loading, logout } = useAuth();
  const { settings, darkMode, toggleDarkMode } = useBranding();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const navigate = useNavigate();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#050a14] text-slate-300 flex items-center justify-center text-sm">
        در حال بارگذاری پنل کاربری...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/auth" replace />;
  }

  const SidebarContent = (
    <div className="h-full flex flex-col bg-white dark:bg-[#081020] border-l border-slate-200 dark:border-white/10">
      <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-white/10">
        <Link to="/" onClick={() => setSidebarOpen(false)}>
          <Logo size="sm" showSub />
        </Link>
        <button onClick={() => setSidebarOpen(false)} className="lg:hidden p-1.5 rounded-lg hover:bg-white/10">
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Active Subscription mini card */}
      <div className="mx-3 mt-3 p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/25 text-[11px]">
        <div className="text-cyan-600 dark:text-cyan-300 font-bold truncate">{settings.plan_name}</div>
        <div className="text-slate-600 dark:text-slate-400 mt-0.5">
          ظرفیت: {toFaDigits(settings.max_concurrent_users)} کاربر همزمان • {toFaDigits(settings.max_rooms)} اتاق
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto p-3 space-y-1">
        {MENU.filter((m) => !m.roles || m.roles.includes(user.role)).map((m) => {
          const Icon = m.icon;
          return (
            <NavLink
              key={m.to}
              to={m.to}
              end={m.end}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition ${
                  isActive
                    ? 'text-white shadow-md'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
                }`
              }
              style={({ isActive }) =>
                isActive
                  ? { background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})` }
                  : undefined
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{m.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-200 dark:border-white/10 space-y-2">
        <div className="flex items-center gap-2.5 px-2 py-1.5">
          <div
            className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-black shrink-0"
            style={{ backgroundColor: user.avatar_color || '#06b6d4' }}
          >
            {user.name.slice(0, 1)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold truncate text-slate-900 dark:text-white">{user.name}</div>
            <div className="text-[10px] text-slate-500">{roleLabel(user.role)}</div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
          <Link
            to="/"
            className="py-1.5 rounded-lg border border-slate-200 dark:border-white/10 flex items-center justify-center gap-1 hover:bg-slate-100 dark:hover:bg-white/5"
          >
            <Home className="w-3.5 h-3.5" /> سایت
          </Link>
          <button
            onClick={() => {
              logout();
              navigate('/');
            }}
            className="py-1.5 rounded-lg border border-rose-500/30 text-rose-500 hover:bg-rose-500/10 flex items-center justify-center gap-1 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" /> خروج
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#050a14] text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:block w-64 shrink-0 sticky top-0 h-screen">{SidebarContent}</aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 h-full shadow-2xl">{SidebarContent}</div>
          <div className="flex-1 bg-black/60 backdrop-blur-xs" onClick={() => setSidebarOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="no-print h-16 sticky top-0 z-30 border-b border-slate-200 dark:border-white/10 bg-white/85 dark:bg-[#050a14]/85 backdrop-blur-xl px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-slate-200 dark:border-white/10"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2">
              <span className="text-sm font-extrabold">پنل جامع مدیریت {settings.brand_name}</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-600 text-white">نسخه ۲.۱.۴</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/room/cyber-security"
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 transition"
            >
              ورود سریع به کلاس زنده
            </Link>
            <button
              onClick={toggleDarkMode}
              className="p-2 rounded-xl border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
