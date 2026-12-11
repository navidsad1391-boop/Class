import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { apiFetch, buildAppUrl } from '../../utils/api';
import { ADMIN_PERMISSIONS, cleanPermissions, hasPermission, type AdminPermission } from '../../utils/permissions';
import type { School, User } from '../../types';

const style = 'w-full rounded-xl p-2 border border-slate-300 dark:border-white/20 bg-transparent';
const card = 'rounded-2xl border border-slate-200 dark:border-white/15 p-4 space-y-3';
function AdminEditor({ admin, onSaved }: { admin?: User; onSaved: () => void }) {
  const [name, setName] = useState(admin?.name || '');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [permissions, setPermissions] = useState<AdminPermission[]>(admin?.permissions || []);
  const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  return <form aria-label={admin ? `دسترسی‌های ${admin.name}` : 'ساخت ادمین برنامه'} className={card} onSubmit={async (e) => {
    e.preventDefault(); if (busy) return; setBusy(true); setMessage('');
    try {
      await apiFetch(`/api/platform/admins${admin ? `/${admin.id}` : ''}`, { method: admin ? 'PUT' : 'POST', body: JSON.stringify({ name, login, password, permissions }) });
      setPassword(''); if (!admin) { setName(''); setLogin(''); setPermissions([]); } setMessage('ذخیره شد.'); onSaved();
    } catch (error) { setMessage((error as Error).message); } finally { setBusy(false); }
  }}>
    <h2 className="font-bold">{admin ? `ادمین: ${admin.name}` : 'ساخت ادمین برنامه'}</h2>
    <label className="block">نام و نام خانوادگی<input className={style} required value={name} onChange={(e) => setName(e.target.value)} /></label>
    {!admin && <label className="block">نام کاربری ادمین<input className={style} dir="ltr" autoComplete="off" required minLength={3} value={login} onChange={(e) => setLogin(e.target.value)} /></label>}
    <label className="block">{admin ? 'رمز جدید (اختیاری)' : 'رمز ادمین'}<input className={style} autoComplete="new-password" required={!admin} minLength={8} type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
    <fieldset disabled={busy} className="space-y-2"><legend className="font-bold">مجوزها — فقط موارد انتخاب‌شده</legend>{Object.entries(ADMIN_PERMISSIONS).map(([key, label]) => <label key={key} className="flex gap-2 items-center"><input type="checkbox" checked={permissions.includes(key as AdminPermission)} onChange={(e) => setPermissions(cleanPermissions(e.target.checked ? [...permissions, key] : permissions.filter((p) => p !== key)))} />{label}</label>)}</fieldset>
    <p className="text-xs text-slate-500">ورود پشتیبانی به حساب، علاوه بر مجوز ورود، به مجوز مشاهده پشتیبانی هم نیاز دارد. ادمین نمی‌تواند سازنده یا ادمین دیگری بسازد.</p>
    {message && <p role="status">{message}</p>}
    <button disabled={busy} className="rounded-xl bg-cyan-600 text-white px-4 py-2">{busy ? 'در حال ذخیره…' : admin ? 'ذخیره دسترسی‌ها' : 'ساخت ادمین'}</button>
    {admin && <button type="button" disabled={busy} className="mr-3 text-rose-500" onClick={async () => {
      if (!confirm('این ادمین غیرفعال شود؟')) return;
      try { await apiFetch(`/api/platform/admins/${admin.id}`, { method: 'DELETE' }); onSaved(); } catch (e) { setMessage((e as Error).message); }
    }}>غیرفعال‌کردن ادمین</button>}
  </form>;
}
interface MonitorRoom { id: number; slug: string; title: string; school_id?: number; school_name?: string; max_students?: number; online_students: number | null; share_code?: string }
export function PlatformTab() {
  const { user } = useAuth(); const [admins, setAdmins] = useState<User[]>([]); const [rooms, setRooms] = useState<MonitorRoom[]>([]);
  const [schools, setSchools] = useState<School[]>([]);
  const [mode, setMode] = useState(''); const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      if (user?.role === 'creator') setAdmins((await apiFetch<{ admins: User[] }>('/api/platform/admins')).admins);
      if (hasPermission(user, 'monitor')) { const data = await apiFetch<{ mode: string; rooms: MonitorRoom[]; schools: School[] }>('/api/platform/monitor'); setRooms(data.rooms); setSchools(data.schools); setMode(data.mode); }
    } catch (e) { setError((e as Error).message); }
  }, [user]);
  useEffect(() => { load(); const timer = setInterval(load, 15000); return () => clearInterval(timer); }, [load]);
  if (user?.role !== 'creator' && !hasPermission(user, 'monitor')) return <p>مجوز مشاهده این بخش را ندارید.</p>;
  return <div className="space-y-5"><h1 className="text-xl font-bold">مدیریت برنامه</h1>{error && <p role="alert">{error}</p>}
    {user?.role === 'creator' && <><AdminEditor onSaved={load} />{admins.map((admin) => <AdminEditor key={admin.id} admin={admin} onSaved={load} />)}</>}
    {hasPermission(user, 'monitor') && <section className={card} aria-label="آمار مدارس و کلاس‌ها"><h2 className="font-bold">آمار مدارس و کلاس‌ها</h2><button type="button" onClick={load}>به‌روزرسانی آمار</button>
      {mode === 'local' && <p className="text-amber-600 text-sm">حالت بدون سرور: فقط آمار شناخته‌شدهٔ این مرورگر نمایش داده می‌شود؛ خط تیره یعنی آمار آنلاین در دسترس نیست، نه کلاس خالی. آمار سراسری به اتصال سرور نیاز دارد.</p>}
      {schools.map((school) => <article key={school.id} className="rounded-xl border p-3"><b>مدرسه: {school.name}</b><p>تعداد اتاق‌های ثبت‌شده: {rooms.filter((room) => room.school_id === school.id).length} · سقف کلاس: {school.max_classes_override ?? 'طبق تنظیم مدرسه'} · ظرفیت کل دانش‌آموزان: {school.max_students_override ?? 'طبق تنظیم مدرسه'}</p></article>)}
      {rooms.map((room) => <article key={room.id} className="rounded-xl bg-slate-100 dark:bg-white/5 p-3 space-y-2"><h3>{room.school_name || 'کلاس تکی'} / {room.title}</h3><p>دانش‌آموزان آنلاین: {room.online_students ?? '—'} از ظرفیت {room.max_students ?? 'تعیین‌نشده'}</p>
        {hasPermission(user, 'classroom_enter') && <Link className="text-cyan-600 underline" to={`/c/${encodeURIComponent(room.slug)}${room.share_code ? `?c=${encodeURIComponent(room.share_code)}` : ''}`} state={{ autoTeacher: true }}>ورود ادمین برنامه (حتی با ظرفیت پُر)</Link>}
      </article>)}{!rooms.length && <p>کلاسی ثبت نشده است.</p>}
    </section>}
  </div>;
}
