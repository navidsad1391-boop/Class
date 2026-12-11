import { hasPermission } from '../../utils/permissions';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Video,
  Users,
  Disc,
  ClipboardCheck,
  GraduationCap,
  KanbanSquare,
  LifeBuoy,
  Radio,
  ArrowLeft,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch } from '../../utils/api';
import { formatDateFa, formatDuration, roleLabel, toFaDigits } from '../../utils/format';
import { useAuth } from '../../context/AuthContext';
import type { OrgSettings } from '../../types';

interface OverviewResponse {
  settings: OrgSettings;
  live: { totalOnline: number; activeRoomsCount: number };
  counts: {
    rooms: number;
    recordings: number;
    exams: number;
    courses: number;
    tasksOpen: number;
    ticketsOpen: number;
    users: number;
  };
  recentAttendance: Array<{
    id: number;
    display_name: string;
    room_role: string;
    room_title: string;
    room_slug: string;
    joined_at: string;
    duration_seconds: number;
  }>;
}

export function OverviewTab() {
  const { user } = useAuth();
  const [data, setData] = useState<OverviewResponse | null>(null);

  useEffect(() => {
    if (!hasPermission(user, 'monitor')) return;
    apiFetch<OverviewResponse>('/api/overview').then(setData).catch(() => {});
  }, [user]);

  if (!hasPermission(user, 'monitor')) return <div className="space-y-4"><h1 className="text-xl font-bold">پنل {user?.name}</h1><p>آمار سراسری فقط با مجوز مشاهده آمار نمایش داده می‌شود.</p><Link to="/dashboard/support" className="text-cyan-600 underline">پشتیبانی و پیام‌های من</Link></div>;
  if (!data) {
    return <div className="py-16 text-center text-sm text-slate-400">در حال دریافت آمار زنده...</div>;
  }

  const { settings, live, counts } = data;
  const usedHours = (settings.recording_used_seconds || 0) / 3600;
  const recPct = Math.min(100, Math.round((usedHours / Math.max(1, settings.recording_quota_hours)) * 100));
  const onlinePct = Math.min(100, Math.round((live.totalOnline / Math.max(1, settings.max_concurrent_users)) * 100));

  const cards = [
    { label: 'کاربران آنلاین همزمان', val: `${toFaDigits(live.totalOnline)} / ${toFaDigits(settings.max_concurrent_users)}`, sub: 'در کل اتاق‌های فعال', icon: Radio, color: 'text-emerald-400 bg-emerald-500/15', to: '/dashboard/rooms' },
    { label: 'اتاق‌های ساخته‌شده', val: `${toFaDigits(counts.rooms)} / ${toFaDigits(settings.max_rooms)}`, sub: `${toFaDigits(live.activeRoomsCount)} اتاق زنده`, icon: Video, color: 'text-cyan-400 bg-cyan-500/15', to: '/dashboard/rooms' },
    { label: 'جلسات ضبط‌شده (720p)', val: toFaDigits(counts.recordings), sub: `${toFaDigits(usedHours.toFixed(1))} از ${toFaDigits(settings.recording_quota_hours)} ساعت`, icon: Disc, color: 'text-rose-400 bg-rose-500/15', to: '/dashboard/recordings' },
    { label: 'آزمون‌های آنلاین', val: toFaDigits(counts.exams), sub: 'تستی، صحیح/غلط و تشریحی', icon: ClipboardCheck, color: 'text-violet-400 bg-violet-500/15', to: '/dashboard/exams' },
    { label: 'دوره‌های آموزشی (LMS)', val: toFaDigits(counts.courses), sub: 'همراه تکلیف و تصحیح', icon: GraduationCap, color: 'text-amber-400 bg-amber-500/15', to: '/dashboard/courses' },
    { label: 'تسک‌های باز تیم', val: toFaDigits(counts.tasksOpen), sub: 'برد کانبان', icon: KanbanSquare, color: 'text-sky-400 bg-sky-500/15', to: '/dashboard/tasks' },
    { label: 'تیکت‌های باز پشتیبانی', val: toFaDigits(counts.ticketsOpen), sub: 'پاسخگویی سریع', icon: LifeBuoy, color: 'text-pink-400 bg-pink-500/15', to: '/dashboard/support' },
    { label: 'کاربران ثبت‌نام‌شده', val: toFaDigits(counts.users), sub: 'بدون کسر از ظرفیت آنلاین', icon: Users, color: 'text-teal-400 bg-teal-500/15', to: '/dashboard/community' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black">سلام {user?.name} 👋</h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            نمای کلی وضعیت سرویس، اتاق‌های آنلاین، ضبط ابری و فعالیت‌های اخیر شما
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/dashboard/rooms"
            className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white text-xs font-bold transition"
          >
            + ساخت اتاق جدید
          </Link>
          <Link
            to="/dashboard/billing"
            className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-bold hover:border-cyan-500 transition"
          >
            ارتقای پلن و فاکتور
          </Link>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <Link
              key={c.label}
              to={c.to}
              className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 hover:border-cyan-500/40 transition flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">{c.label}</span>
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${c.color}`}>
                  <Icon className="w-4.5 h-4.5" />
                </div>
              </div>
              <div>
                <div className="text-2xl font-black">{c.val}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{c.sub}</div>
              </div>
            </Link>
          );
        })}
      </div>

      {/* Resource Gauges & Addons */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 p-6 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="font-extrabold text-sm">مصرف منابع اشتراک فعال</h2>
            <span className="text-xs font-bold text-cyan-500">{settings.plan_name}</span>
          </div>

          <div className="space-y-4 text-xs">
            <div>
              <div className="flex justify-between mb-1.5">
                <span>ظرفیت کاربران آنلاین همزمان</span>
                <span className="font-bold">{toFaDigits(live.totalOnline)} از {toFaDigits(settings.max_concurrent_users)} نفر ({toFaDigits(onlinePct)}٪)</span>
              </div>
              <div className="h-2.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.max(2, onlinePct)}%` }} />
              </div>
            </div>

            <div>
              <div className="flex justify-between mb-1.5">
                <span>فضای ضبط ابری 720p</span>
                <span className="font-bold">{toFaDigits(usedHours.toFixed(1))} از {toFaDigits(settings.recording_quota_hours)} ساعت ({toFaDigits(recPct)}٪)</span>
              </div>
              <div className="h-2.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                <div className="h-full rounded-full bg-cyan-500 transition-all" style={{ width: `${Math.max(3, recPct)}%` }} />
              </div>
            </div>

            <div>
              <div className="flex justify-between mb-1.5">
                <span>تعداد اتاق‌های مجازی ساخته‌شده</span>
                <span className="font-bold">{toFaDigits(counts.rooms)} از {toFaDigits(settings.max_rooms)} اتاق</span>
              </div>
              <div className="h-2.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                <div className="h-full rounded-full bg-violet-500" style={{ width: `${Math.max(2, (counts.rooms / settings.max_rooms) * 100)}%` }} />
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 p-6 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 flex flex-col justify-between space-y-4">
          <div>
            <h2 className="font-extrabold text-sm mb-3">بسته‌های جانبی و سازمانی فعال</h2>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              {[
                { label: 'یکپارچه‌سازی iFrame', on: Boolean(settings.addon_iframe) },
                { label: 'دامنه اختصاصی + SSL', on: Boolean(settings.addon_custom_domain) },
                { label: 'برندینگ White-Label', on: Boolean(settings.addon_whitelabel) },
                { label: 'سرویس آزمون آنلاین', on: Boolean(settings.addon_exam) },
              ].map((a) => (
                <div
                  key={a.label}
                  className={`p-3 rounded-xl border flex items-center gap-2 ${
                    a.on
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-white/10 text-slate-400'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span className="font-semibold text-[11px]">{a.label}</span>
                </div>
              ))}
            </div>
          </div>
          <Link
            to="/dashboard/enterprise"
            className="text-xs font-bold text-cyan-500 hover:underline inline-flex items-center gap-1"
          >
            مدیریت برند، دامنه، iFrame و کلید API <ArrowLeft className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Recent Attendance */}
      <div className="p-6 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90">
        <h2 className="font-extrabold text-sm mb-4">آخرین ورود و حضور در اتاق‌ها</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead>
              <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                <th className="py-2.5 px-3">کاربر</th>
                <th className="py-2.5 px-3">نقش</th>
                <th className="py-2.5 px-3">اتاق</th>
                <th className="py-2.5 px-3">زمان ورود</th>
                <th className="py-2.5 px-3">مدت حضور</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {data.recentAttendance.map((a) => (
                <tr key={a.id}>
                  <td className="py-2.5 px-3 font-bold">{a.display_name}</td>
                  <td className="py-2.5 px-3 text-slate-500">{roleLabel(a.room_role)}</td>
                  <td className="py-2.5 px-3">
                    <Link to={`/room/${a.room_slug}`} className="text-cyan-500 hover:underline font-medium">
                      {a.room_title}
                    </Link>
                  </td>
                  <td className="py-2.5 px-3 text-slate-500">{formatDateFa(a.joined_at)}</td>
                  <td className="py-2.5 px-3 font-mono">{formatDuration(a.duration_seconds)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
