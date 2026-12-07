import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  Plus,
  Video,
  Users,
  Copy,
  QrCode,
  Code2,
  Trash2,
  Lock,
  Disc,
  ClipboardList,
  UserPlus,
  X,
  ExternalLink,
  Settings,
  Smartphone,
  Download,
  Crown,
  ShieldOff,
  ShieldCheck,
  Send,
  Calendar,
  GraduationCap,
} from 'lucide-react';
import { apiFetch, buildAppUrl, buildRoomShareUrl } from '../../utils/api';
import {
  ANDROID_APP_SOURCE_URL,
  ANDROID_CREATOR_APK_DOWNLOAD_URL,
  ANDROID_STUDENT_APK_DOWNLOAD_URL,
  ANDROID_TEACHER_APK_DOWNLOAD_URL,
  isRoomLicenseExpired,
  openCurrentRoomInAndroidApp,
} from '../../utils/screenCapture';

function addDaysIso(days: number): string {
  const d = new Date(Date.now() + days * 86400 * 1000);
  return d.toISOString().slice(0, 10);
}
import type { Room } from '../../types';
import { useToast } from '../../context/ToastContext';
import { formatDateFa, formatDuration, roleLabel, roomTypeLabel, toFaDigits } from '../../utils/format';

interface LiveSummary {
  totalOnline: number;
  maxConcurrentUsers: number;
  maxRooms: number;
  roomsUsed: number;
  planName: string;
}

interface Member {
  id: number;
  display_name: string;
  email: string;
  room_role: string;
}

interface Attendance {
  id: number;
  display_name: string;
  room_role: string;
  joined_at: string;
  left_at: string | null;
  duration_seconds: number;
}

export function RoomsTab() {
  const { toast } = useToast();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [summary, setSummary] = useState<LiveSummary | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Room | null>(null);
  const [form, setForm] = useState({
    title: '',
    slug: '',
    description: '',
    room_type: 'class' as Room['room_type'],
    password: '',
    school_name: '',
    teacher_name: '',
    teacher_username: '',
    teacher_password: '',
    status: 'active',
    expires_at: '',
    allow_guest: true,
    recording_enabled: true,
    max_cameras: 4,
    scheduled_at: 'آماده برگزاری',
    welcome_message: 'به کلاس آنلاین خوش آمدید!',
  });

  const [membersRoom, setMembersRoom] = useState<Room | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [newMember, setNewMember] = useState({ display_name: '', email: '', room_role: 'participant' });

  const [attRoom, setAttRoom] = useState<Room | null>(null);
  const [attendance, setAttendance] = useState<Attendance[]>([]);

  const [qrRoom, setQrRoom] = useState<{ room: Room; dataUrl: string; url: string } | null>(null);
  const [clearPassword, setClearPassword] = useState(false);

  const load = async () => {
    try {
      const d = await apiFetch<{ rooms: Room[]; liveSummary: LiveSummary }>('/api/rooms');
      setRooms(d.rooms);
      setSummary(d.liveSummary);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({
      title: '',
      slug: '',
      description: '',
      room_type: 'class',
      password: '',
      school_name: '',
      teacher_name: '',
      teacher_username: '',
      teacher_password: '',
      status: 'active',
      expires_at: '',
      allow_guest: true,
      recording_enabled: true,
      max_cameras: 4,
      scheduled_at: 'آماده برگزاری',
      welcome_message: 'به کلاس آنلاین خوش آمدید!',
    });
    setModalOpen(true);
  };

  const openEdit = (r: Room) => {
    setEditing(r);
    setClearPassword(false);
    setForm({
      title: r.title,
      slug: r.slug,
      description: r.description,
      room_type: r.room_type,
      password: '',
      school_name: r.school_name || '',
      teacher_name: r.teacher_name || '',
      teacher_username: r.teacher_username || '',
      teacher_password: '',
      status: r.status === 'archived' ? 'archived' : 'active',
      expires_at: r.expires_at || '',
      allow_guest: Boolean(r.allow_guest),
      recording_enabled: Boolean(r.recording_enabled),
      max_cameras: r.max_cameras,
      scheduled_at: r.scheduled_at,
      welcome_message: r.welcome_message,
    });
    setModalOpen(true);
  };

  const saveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        const body: Record<string, unknown> = { ...form };
        if (clearPassword) {
          body.password = '';
        } else if (!form.password) {
          delete body.password;
        }
        if (!form.teacher_password) delete body.teacher_password;
        await apiFetch(`/api/rooms/${editing.id}`, { method: 'PUT', body: JSON.stringify(body) });
        toast('تنظیمات اتاق به‌روزرسانی شد.', 'success');
        setModalOpen(false);
      } else {
        const res = await apiFetch<{ room: Room }>('/api/rooms', { method: 'POST', body: JSON.stringify(form) });
        toast('اتاق جدید ساخته شد! لینک اختصاصی آماده ارسال به مدرسه است.', 'success');
        setModalOpen(false);
        await openQr(res.room);
      }
      load();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const toggleRoomAccess = async (r: Room) => {
    const nextStatus = r.status === 'archived' ? 'active' : 'archived';
    try {
      await apiFetch(`/api/rooms/${r.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: nextStatus }),
      });
      toast(
        nextStatus === 'archived'
          ? 'کلاس مسدود شد — مدرس تا زمان فعال‌سازی مجدد نمی‌تواند وارد شود.'
          : 'دسترسی کلاس مجدداً فعال شد.',
        nextStatus === 'archived' ? 'info' : 'success'
      );
      load();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const copyTeacherInvitePack = async (r: Room, shareUrl: string) => {
    const lines = [
      `🎓 دعوت‌نامه اختصاصی مدرس — ${r.title}`,
      r.school_name ? `🏫 آموزشگاه: ${r.school_name}` : '',
      `🔗 لینک کلاس: ${shareUrl}`,
      `🔑 کد کلاس: ${r.slug}`,
      r.teacher_username ? `👤 نام کاربری مدرس: ${r.teacher_username}` : '⚠️ (ابتدا از دکمه تنظیمات، نام کاربری و رمز مدرس را تعیین کنید)',
      r.expires_at ? `📅 اعتبار اشتراک تا: ${r.expires_at}` : '📅 اعتبار اشتراک: فعال',
      '',
      `📱 دانلود برنامه اندروید مدرس (فقط کلاس، با اشتراک صفحه):`,
      ANDROID_TEACHER_APK_DOWNLOAD_URL,
      '',
      `🎒 برنامه اختیاری اندروید دانش‌آموز (اشتراک صفحه فقط با اجازه شما):`,
      ANDROID_STUDENT_APK_DOWNLOAD_URL,
      '*(دانش‌آموزان بدون نصب برنامه هم می‌توانند مستقیم با لینک بالا وارد شوند.)*',
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast('بسته دعوت مدرس (لینک + کد + نام کاربری + دانلود نسخه مدرس و دانش‌آموز) کپی شد!', 'success');
    } catch {
      toast('کپی انجام نشد؛ لطفاً دستی کپی کنید.', 'error');
    }
  };

  const copyStudentInvitePack = async (r: Room, shareUrl: string) => {
    const lines = [
      `🎒 دعوت‌نامه شرکت در کلاس — ${r.title}`,
      r.school_name ? `🏫 آموزشگاه: ${r.school_name}` : '',
      `🔗 لینک ورود مستقیم (مرورگر): ${shareUrl}`,
      `🔑 کد کلاس: ${r.slug}`,
      '',
      `📱 برنامه اختیاری اندروید دانش‌آموز (برای اشتراک صفحه گوشی هنگام اجازه معلم):`,
      ANDROID_STUDENT_APK_DOWNLOAD_URL,
      '*(میکروفون، دوربین و اشتراک صفحه فقط با اجازه معلم فعال می‌شوند.)*',
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast('دعوت‌نامه دانش‌آموز (لینک کلاس + دانلود اختیاری APK دانش‌آموز) کپی شد!', 'success');
    } catch {
      toast('کپی انجام نشد؛ لطفاً دستی کپی کنید.', 'error');
    }
  };

  const toggleRecording = async (r: Room) => {
    try {
      await apiFetch(`/api/rooms/${r.id}`, {
        method: 'PUT',
        body: JSON.stringify({ recording_enabled: !r.recording_enabled }),
      });
      toast(`ضبط ابری برای «${r.title}» ${!r.recording_enabled ? 'فعال' : 'غیرفعال'} شد.`, 'success');
      load();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const deleteRoom = async (id: number) => {
    if (!confirm('آیا از حذف این اتاق مطمئن هستید؟')) return;
    await apiFetch(`/api/rooms/${id}`, { method: 'DELETE' });
    toast('اتاق حذف شد.', 'info');
    load();
  };

  const openMembers = async (r: Room) => {
    setMembersRoom(r);
    const d = await apiFetch<{ members: Member[] }>(`/api/rooms/${r.id}/members`);
    setMembers(d.members);
  };

  const addMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!membersRoom) return;
    try {
      const d = await apiFetch<{ members: Member[] }>(`/api/rooms/${membersRoom.id}/members`, {
        method: 'POST',
        body: JSON.stringify(newMember),
      });
      setMembers(d.members);
      setNewMember({ display_name: '', email: '', room_role: 'participant' });
      toast('کاربر به فهرست اتاق اضافه شد (بدون کسر از ظرفیت تا زمان آنلاین شدن).', 'success');
      load();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const openAttendance = async (r: Room) => {
    setAttRoom(r);
    const d = await apiFetch<{ attendance: Attendance[] }>(`/api/rooms/${r.id}/attendance`);
    setAttendance(d.attendance);
  };

  const copyText = (text: string, msg: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => toast(msg, 'success'))
        .catch(() => toast(text, 'info'));
    } else {
      const inp = document.createElement('input');
      inp.value = text;
      document.body.appendChild(inp);
      inp.select();
      document.execCommand('copy');
      inp.remove();
      toast(msg, 'success');
    }
  };

  const openQr = async (r: Room) => {
    const url = buildRoomShareUrl(r.slug, r.share_code);
    const dataUrl = await QRCode.toDataURL(url, { width: 220, margin: 1, color: { dark: '#0f172a', light: '#ffffff' } }).catch(() => '');
    setQrRoom({ room: r, dataUrl, url });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black">مدیریت اتاق‌های آنلاین</h1>
          {summary && (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              اتاق‌های ساخته‌شده: <b>{toFaDigits(summary.roomsUsed)}</b> از <b>{toFaDigits(summary.maxRooms)}</b> • کاربران آنلاین همزمان: <b className="text-emerald-500">{toFaDigits(summary.totalOnline)} / {toFaDigits(summary.maxConcurrentUsers)}</b>
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={ANDROID_CREATOR_APK_DOWNLOAD_URL}
            target="_blank"
            rel="noopener noreferrer"
            title="نسخه ۱: برنامه اندروید سازنده / مدیر — برای ساخت کلاس، رمز مدرس و مدیریت اشتراک"
            className="px-3 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-200 border border-amber-400/45 text-xs font-bold flex items-center gap-1.5 transition"
          >
            <Crown className="w-4 h-4" /> APK سازنده
          </a>
          <a
            href={ANDROID_TEACHER_APK_DOWNLOAD_URL}
            target="_blank"
            rel="noopener noreferrer"
            title="نسخه ۲: برنامه اندروید مدرس — فقط ورود به کلاس اختصاصی (بدون امکان ساخت کلاس یا استفاده رایگان)"
            className="px-3 py-2.5 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 text-violet-600 dark:text-violet-200 border border-violet-400/40 text-xs font-bold flex items-center gap-1.5 transition"
          >
            <Download className="w-4 h-4" /> APK مدرس
          </a>
          <a
            href={ANDROID_STUDENT_APK_DOWNLOAD_URL}
            target="_blank"
            rel="noopener noreferrer"
            title="نسخه ۳: برنامه اندروید دانش‌آموز — ورود به کلاس و اشتراک صفحه فقط با اجازه معلم"
            className="px-3 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-200 border border-emerald-400/40 text-xs font-bold flex items-center gap-1.5 transition"
          >
            <GraduationCap className="w-4 h-4" /> APK دانش‌آموز
          </a>
          <button
            onClick={openCreate}
            className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg cursor-pointer"
          >
            <Plus className="w-4 h-4" /> ساخت اتاق جدید
          </button>
        </div>
      </div>

      {/* 3-Edition Android APK Control Panel (Creator + Locked Teacher + Permission-Gated Student) */}
      <div className="p-4 rounded-2xl border border-violet-400/30 bg-gradient-to-l from-violet-500/8 via-emerald-500/5 to-amber-500/8 space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-black text-slate-800 dark:text-white flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-violet-400 shrink-0" />
            سه نسخه مجزای برنامه اندروید (قابل نصب هم‌زمان روی گوشی)
          </div>
          <a
            href={ANDROID_APP_SOURCE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] font-bold text-violet-500 dark:text-violet-300 hover:underline shrink-0"
          >
            پروژه و راهنمای ساخت APK ←
          </a>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 text-[11px]">
          <div className="p-3 rounded-xl bg-amber-500/8 border border-amber-400/30 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-extrabold text-amber-700 dark:text-amber-200 flex items-center gap-1">
                <Crown className="w-3.5 h-3.5 shrink-0" /> ۱. نسخه سازنده (مدیر)
              </div>
              <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-4">
                ساخت کلاس، تعریف رمز مدرس، تاریخ انقضا، مسدودسازی و اشتراک صفحه.
              </p>
            </div>
            <a
              href={ANDROID_CREATOR_APK_DOWNLOAD_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[10.5px] shrink-0"
            >
              دانلود
            </a>
          </div>
          <div className="p-3 rounded-xl bg-violet-500/8 border border-violet-400/30 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-extrabold text-violet-700 dark:text-violet-200 flex items-center gap-1">
                <Lock className="w-3.5 h-3.5 shrink-0" /> ۲. نسخه مدرس (اشتراکی)
              </div>
              <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-4">
                قفل‌شده روی ورود با کد کلاس و رمز اختصاصی؛ بدون امکان ساخت کلاس.
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(ANDROID_TEACHER_APK_DOWNLOAD_URL);
                  toast('لینک دانلود نسخه مدرس کپی شد!', 'success');
                }}
                title="کپی لینک دانلود نسخه مدرس برای ارسال به استاد"
                className="px-2 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-violet-400/35 text-violet-700 dark:text-violet-200 font-bold text-[10.5px] cursor-pointer"
              >
                کپی
              </button>
              <a
                href={ANDROID_TEACHER_APK_DOWNLOAD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-black text-[10.5px]"
              >
                دانلود
              </a>
            </div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-500/8 border border-emerald-400/30 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-extrabold text-emerald-700 dark:text-emerald-200 flex items-center gap-1">
                <GraduationCap className="w-3.5 h-3.5 shrink-0" /> ۳. نسخه دانش‌آموز (با اجازه معلم)
              </div>
              <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-4">
                اختیاری — صدا، تصویر و اشتراک زنده صفحه گوشی فقط وقتی معلم اجازه دهد.
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(ANDROID_STUDENT_APK_DOWNLOAD_URL);
                  toast('لینک دانلود نسخه دانش‌آموز کپی شد!', 'success');
                }}
                title="کپی لینک دانلود نسخه دانش‌آموز"
                className="px-2 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-emerald-400/35 text-emerald-700 dark:text-emerald-200 font-bold text-[10.5px] cursor-pointer"
              >
                کپی
              </button>
              <a
                href={ANDROID_STUDENT_APK_DOWNLOAD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[10.5px]"
              >
                دانلود
              </a>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {rooms.map((r) => {
          const shareUrl = buildRoomShareUrl(r.slug, r.share_code);
          const iframeCode = `<iframe src="${buildAppUrl(`/embed/${r.slug}`)}" width="100%" height="680" allow="camera; microphone; display-capture; fullscreen" frameborder="0"></iframe>`;
          return (
            <div
              key={r.id}
              className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${r.room_type === 'video_conference' ? 'bg-violet-500/15 text-violet-400' : r.room_type === 'webinar' ? 'bg-amber-500/15 text-amber-400' : 'bg-cyan-500/15 text-cyan-400'}`}>
                        {roomTypeLabel(r.room_type)}
                      </span>
                      {r.has_password && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-200 dark:bg-white/10 flex items-center gap-0.5">
                          <Lock className="w-2.5 h-2.5" /> رمزدار
                        </span>
                      )}
                      {r.is_recording && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 font-bold">
                          ● در حال ضبط
                        </span>
                      )}
                      {r.status === 'archived' ? (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/35 font-bold">
                          ⛔ مسدود
                        </span>
                      ) : isRoomLicenseExpired(r.expires_at) ? (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/35 font-bold">
                          منقضی ({r.expires_at})
                        </span>
                      ) : r.expires_at ? (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-semibold flex items-center gap-0.5">
                          <Calendar className="w-2.5 h-2.5" /> تا <span dir="ltr">{r.expires_at}</span>
                        </span>
                      ) : null}
                      {r.has_teacher_credentials ? (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-300 font-semibold">
                          ✓ رمز مدرس
                        </span>
                      ) : (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 font-semibold">
                          بدون رمز مدرس
                        </span>
                      )}
                    </div>
                    <h3 className="font-extrabold text-base">{r.title}</h3>
                  </div>
                  <span className={`text-[11px] font-bold px-2.5 py-1 rounded-xl shrink-0 ${(r.online_count || 0) > 0 ? 'bg-emerald-500/15 text-emerald-400' : 'bg-slate-100 dark:bg-white/5 text-slate-400'}`}>
                    {toFaDigits(r.online_count || 0)} آنلاین
                  </span>
                </div>
                {r.description && <p className="text-xs text-slate-500 dark:text-slate-400 leading-5">{r.description}</p>}

                <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-slate-500">
                  <span className="flex items-center gap-1"><Video className="w-3.5 h-3.5 text-cyan-500" /> سقف دوربین: {toFaDigits(r.max_cameras)}</span>
                  <span className="flex items-center gap-1"><Users className="w-3.5 h-3.5 text-emerald-500" /> ثبت‌نام‌شده: {toFaDigits(r.registered_count || 0)}</span>
                  <button
                    onClick={() => toggleRecording(r)}
                    className={`flex items-center gap-1 font-semibold cursor-pointer ${r.recording_enabled ? 'text-rose-400' : 'text-slate-400 line-through'}`}
                    title="کلیک برای فعال/غیرفعال کردن ضبط ابری این اتاق"
                  >
                    <Disc className="w-3.5 h-3.5" /> ضبط ابری {r.recording_enabled ? 'فعال' : 'خاموش'}
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Link
                    to={`/room/${r.slug}?auto=1`}
                    className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> ورود (سایت)
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      const res = openCurrentRoomInAndroidApp(shareUrl, 'teacher');
                      toast(res.message, res.ok ? 'success' : 'info');
                    }}
                    title="باز کردن مستقیم این اتاق در برنامه اندروید نسخه مدرس"
                    className="px-2.5 py-2 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/35 text-violet-600 dark:text-violet-200 text-xs font-bold inline-flex items-center gap-1 transition cursor-pointer"
                  >
                    <Smartphone className="w-3.5 h-3.5" /> برنامه مدرس
                  </button>
                  <button
                    type="button"
                    onClick={() => copyTeacherInvitePack(r, shareUrl)}
                    title="کپی متن کامل دعوت‌نامه مدرس (لینک + کد + نام کاربری + لینک دانلود APK مدرس)"
                    className="px-2.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-700 dark:text-emerald-200 text-xs font-bold inline-flex items-center gap-1 transition cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" /> ارسال به مدرس
                  </button>
                  <button
                    type="button"
                    onClick={() => copyStudentInvitePack(r, shareUrl)}
                    title="کپی دعوت‌نامه دانش‌آموز (لینک مستقیم مرورگر + لینک دانلود اختیاری APK دانش‌آموز)"
                    className="px-2.5 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-700 dark:text-sky-200 text-xs font-bold inline-flex items-center gap-1 transition cursor-pointer"
                  >
                    <GraduationCap className="w-3.5 h-3.5" /> ارسال به دانش‌آموز
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleRoomAccess(r)}
                    title={r.status === 'archived' ? 'فعال‌سازی مجدد دسترسی مدرس' : 'مسدود کردن دسترسی مدرس به این کلاس'}
                    className={`px-2 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1 transition cursor-pointer ${
                      r.status === 'archived'
                        ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-400 hover:bg-emerald-500/25'
                        : 'bg-rose-500/10 border-rose-400/30 text-rose-400 hover:bg-rose-500/20'
                    }`}
                  >
                    {r.status === 'archived' ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldOff className="w-3.5 h-3.5" />}
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    onClick={() => copyText(shareUrl, 'لینک واحد کلاس (ورود مهمان و مدرس) کپی شد!')}
                    title="کپی لینک واحد دعوت (مهمان و مدرس)"
                    className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 hover:text-cyan-400 cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => openQr(r)}
                    title="کد QR و لینک واحد ورود (مهمان / مدرس / گوشی)"
                    className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 hover:text-violet-400 cursor-pointer"
                  >
                    <QrCode className="w-4 h-4" />
                  </button>
                  <button onClick={() => copyText(iframeCode, 'کد iFrame کپی شد!')} title="کپی کد iFrame" className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 hover:text-cyan-400 cursor-pointer">
                    <Code2 className="w-4 h-4" />
                  </button>
                  <button onClick={() => openMembers(r)} title="اعضای ثبت‌نام‌شده و نقش‌ها" className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 hover:text-emerald-400 cursor-pointer">
                    <UserPlus className="w-4 h-4" />
                  </button>
                  <button onClick={() => openAttendance(r)} title="گزارش حضور و غیاب" className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 hover:text-amber-400 cursor-pointer">
                    <ClipboardList className="w-4 h-4" />
                  </button>
                  <button onClick={() => openEdit(r)} title="تنظیمات اتاق" className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 hover:text-white cursor-pointer">
                    <Settings className="w-4 h-4" />
                  </button>
                  <button onClick={() => deleteRoom(r.id)} title="حذف اتاق" className="p-2 rounded-lg hover:bg-rose-500/15 text-rose-400 cursor-pointer">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Create/Edit Room Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={saveRoom}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0b1222] border border-slate-200 dark:border-white/15 p-6 space-y-4 text-xs max-h-[88vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-3">
              <h3 className="font-extrabold text-base">{editing ? 'ویرایش اتاق' : 'ساخت اتاق جدید'}</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label className="block text-slate-500 mb-1">عنوان اتاق *</label>
              <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500" />
            </div>
            {!editing && (
              <div>
                <label className="block text-slate-500 mb-1">شناسه لینک (انگلیسی - اختیاری)</label>
                <input dir="ltr" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder="my-class-101" className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500" />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-500 mb-1">نوع اتاق</label>
                <select
                  value={form.room_type}
                  onChange={(e) => {
                    const rt = e.target.value as Room['room_type'];
                    setForm({ ...form, room_type: rt, max_cameras: rt === 'video_conference' ? 20 : 4 });
                  }}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-white/10 outline-none"
                >
                  <option value="class">کلاس آنلاین (تا ۴ دوربین)</option>
                  <option value="webinar">وبینار (تا ۴ دوربین)</option>
                  <option value="video_conference">ویدئو کنفرانس (۱۰ تا ۵۰ دوربین)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">سقف دوربین همزمان</label>
                {form.room_type === 'video_conference' ? (
                  <select value={form.max_cameras} onChange={(e) => setForm({ ...form, max_cameras: Number(e.target.value) })} className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-white/10 outline-none">
                    {[10, 20, 30, 50].map((n) => <option key={n} value={n}>{toFaDigits(n)} دوربین</option>)}
                  </select>
                ) : (
                  <input type="number" min={1} max={4} value={form.max_cameras} onChange={(e) => setForm({ ...form, max_cameras: Number(e.target.value) })} className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none" />
                )}
              </div>
            </div>
            <div>
              <label className="block text-slate-500 mb-1">توضیحات</label>
              <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none" />
            </div>
            <div className="p-3 rounded-xl bg-violet-500/10 border border-violet-500/25 space-y-2">
              <div className="font-bold text-violet-400">مشخصات مدرسه و ورود اختصاصی مدرس (اختیاری)</div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={form.school_name}
                  onChange={(e) => setForm({ ...form, school_name: e.target.value })}
                  placeholder="نام مدرسه / آموزشگاه"
                  className="px-3 py-2 rounded-xl bg-white dark:bg-black/30 border border-slate-200 dark:border-white/10 outline-none"
                />
                <input
                  value={form.teacher_name}
                  onChange={(e) => setForm({ ...form, teacher_name: e.target.value })}
                  placeholder="نام مدرس (مثلاً استاد رضایی)"
                  className="px-3 py-2 rounded-xl bg-white dark:bg-black/30 border border-slate-200 dark:border-white/10 outline-none"
                />
                <input
                  dir="ltr"
                  value={form.teacher_username}
                  onChange={(e) => setForm({ ...form, teacher_username: e.target.value })}
                  placeholder="نام کاربری مدرس"
                  className="px-3 py-2 rounded-xl bg-white dark:bg-black/30 border border-slate-200 dark:border-white/10 outline-none"
                />
                <input
                  dir="ltr"
                  type="password"
                  value={form.teacher_password}
                  onChange={(e) => setForm({ ...form, teacher_password: e.target.value })}
                  placeholder={editing?.has_teacher_credentials ? 'خالی = بدون تغییر رمز' : 'رمز مدرس (حداقل ۴ رقم)'}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-black/30 border border-slate-200 dark:border-white/10 outline-none"
                />
              </div>
              <div className="mt-2.5 pt-2.5 border-t border-violet-400/20 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                <div>
                  <label className="block text-slate-500 dark:text-slate-300 font-semibold mb-1">
                    تاریخ انقضای اشتراک مدرس (اختیاری)
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    value={form.expires_at}
                    onChange={(e) => setForm({ ...form, expires_at: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-xl bg-white dark:bg-black/30 border border-slate-200 dark:border-white/10 outline-none"
                  />
                  <div className="flex flex-wrap gap-1 mt-1">
                    {[
                      { label: '۷ روزه', days: 7 },
                      { label: '۳۰ روزه', days: 30 },
                      { label: '۹۰ روزه', days: 90 },
                    ].map((p) => (
                      <button
                        key={p.days}
                        type="button"
                        onClick={() => setForm({ ...form, expires_at: addDaysIso(p.days) })}
                        className="px-2 py-0.5 rounded bg-violet-500/15 hover:bg-violet-500/25 text-violet-600 dark:text-violet-200 font-bold text-[10px] cursor-pointer"
                      >
                        {p.label}
                      </button>
                    ))}
                    {form.expires_at && (
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, expires_at: '' })}
                        className="px-2 py-0.5 rounded bg-slate-500/15 text-slate-400 text-[10px] cursor-pointer"
                      >
                        نامحدود
                      </button>
                    )}
                  </div>
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-300 font-semibold mb-1">
                    وضعیت دسترسی مدرس
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-xl bg-white dark:bg-black/30 border border-slate-200 dark:border-white/10 outline-none"
                  >
                    <option value="active">✅ فعال (مجاز به ورود در نسخه مدرس)</option>
                    <option value="archived">⛔ مسدود / منقضی (قطع ورود مدرس)</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-500 mb-1">رمز عبور اتاق برای مهمان (اختیاری)</label>
                <input
                  dir="ltr"
                  disabled={clearPassword}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  placeholder={editing?.has_password ? 'خالی = بدون تغییر' : 'بدون رمز'}
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none disabled:opacity-40"
                />
                {editing?.has_password && (
                  <label className="mt-1.5 flex items-center gap-1.5 text-[11px] text-rose-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={clearPassword}
                      onChange={(e) => {
                        setClearPassword(e.target.checked);
                        if (e.target.checked) setForm({ ...form, password: '' });
                      }}
                      className="accent-rose-500"
                    />
                    حذف رمز عبور اتاق (باز شدن بدون رمز)
                  </label>
                )}
              </div>
              <div>
                <label className="block text-slate-500 mb-1">زمان برگزاری</label>
                <input value={form.scheduled_at} onChange={(e) => setForm({ ...form, scheduled_at: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none" />
              </div>
            </div>
            <div className="flex flex-wrap gap-5 pt-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={form.allow_guest} onChange={(e) => setForm({ ...form, allow_guest: e.target.checked })} className="accent-cyan-500" />
                اجازه ورود میهمان
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={form.recording_enabled} onChange={(e) => setForm({ ...form, recording_enabled: e.target.checked })} className="accent-cyan-500" />
                فعال‌سازی ضبط ابری (720p)
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/10">
              <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-white/10 cursor-pointer">انصراف</button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-cyan-500 text-white font-bold cursor-pointer">ذخیره اتاق</button>
            </div>
          </form>
        </div>
      )}

      {/* Room Members Modal */}
      {membersRoom && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0b1222] border border-slate-200 dark:border-white/15 p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-3">
              <div>
                <h3 className="font-extrabold text-sm">کاربران ثبت‌نام‌شده — {membersRoom.title}</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">ثبت نام کاربر در این لیست از ظرفیت آنلاین سرویس شما کسر نمی‌شود.</p>
              </div>
              <button onClick={() => setMembersRoom(null)} className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={addMember} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input required placeholder="نام کاربر" value={newMember.display_name} onChange={(e) => setNewMember({ ...newMember, display_name: e.target.value })} className="px-2.5 py-2 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none" />
              <input required type="email" dir="ltr" placeholder="email@domain.ir" value={newMember.email} onChange={(e) => setNewMember({ ...newMember, email: e.target.value })} className="px-2.5 py-2 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none" />
              <div className="flex gap-1.5">
                <select value={newMember.room_role} onChange={(e) => setNewMember({ ...newMember, room_role: e.target.value })} className="flex-1 px-2 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-white/10 outline-none">
                  <option value="participant">کاربر عادی</option>
                  <option value="presenter">ارائه‌دهنده</option>
                  <option value="operator">اپراتور (ضبط)</option>
                </select>
                <button type="submit" className="px-3 py-2 rounded-lg bg-cyan-500 text-white font-bold cursor-pointer">+</button>
              </div>
            </form>
            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-white/5">
              {members.map((m) => (
                <div key={m.id} className="py-2.5 flex items-center justify-between">
                  <div>
                    <div className="font-bold">{m.display_name}</div>
                    <div className="text-[10px] text-slate-500" dir="ltr">{m.email}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-400 text-[10px] font-bold">{roleLabel(m.room_role)}</span>
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/rooms/${membersRoom.id}/members/${m.id}`, { method: 'DELETE' });
                        setMembers(members.filter((x) => x.id !== m.id));
                        load();
                      }}
                      className="text-rose-400 hover:underline cursor-pointer"
                    >
                      حذف
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Attendance Modal */}
      {attRoom && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#0b1222] border border-slate-200 dark:border-white/15 p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-3">
              <h3 className="font-extrabold text-sm">گزارش حضور و غیاب — {attRoom.title}</h3>
              <button onClick={() => setAttRoom(null)} className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="max-h-80 overflow-y-auto">
              <table className="w-full text-right">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                    <th className="py-2">نام</th>
                    <th className="py-2">نقش</th>
                    <th className="py-2">ورود</th>
                    <th className="py-2">مدت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {attendance.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 font-bold">{a.display_name}</td>
                      <td className="py-2 text-slate-500">{roleLabel(a.room_role)}</td>
                      <td className="py-2 text-slate-500">{formatDateFa(a.joined_at)}</td>
                      <td className="py-2 font-mono">{a.left_at ? formatDuration(a.duration_seconds) : 'آنلاین'}</td>
                    </tr>
                  ))}
                  {attendance.length === 0 && (
                    <tr><td colSpan={4} className="py-8 text-center text-slate-500">هنوز ورودی ثبت نشده است.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Unified Link + QR Code Modal */}
      {qrRoom && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setQrRoom(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#0b1222] border border-slate-200 dark:border-white/15 p-5 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-white/10">
              <h3 className="font-extrabold text-sm truncate">لینک واحد و QR: {qrRoom.room.title}</h3>
              <button onClick={() => setQrRoom(null)} className="cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {qrRoom.dataUrl && (
              <div className="flex justify-center">
                <img src={qrRoom.dataUrl} alt="QR" className="w-48 h-48 rounded-xl bg-white p-2 border border-slate-200 shadow" />
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <input readOnly dir="ltr" value={qrRoom.url} className="flex-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 font-mono text-[11px]" />
              <button
                onClick={() => copyText(qrRoom.url, 'لینک واحد کلاس کپی شد!')}
                className="px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white font-bold cursor-pointer shrink-0"
              >
                کپی
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center leading-5">
              هم <b>مهمان</b> (فقط با نام) و هم <b>مدرس</b> (با نام کاربری و رمز عبور) از طریق همین یک لینک یا اسکن QR وارد کلاس می‌شوند.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
