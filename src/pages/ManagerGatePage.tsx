import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RoomFormField } from '../components/RoomFormField';
import { useAuth } from '../context/AuthContext';
import { apiFetch, isStaticTransportActive } from '../utils/api';
import { ManagerPanelTab } from './dashboard/ManagerPanelTab';
import type { School } from '../types';
import { parseSchoolEntry } from '../utils/schoolInvite';

/** A school account gate, not a relabelled teacher/classroom gate. */
export function ManagerGatePage() {
  const [params] = useSearchParams();
  const { user, login, logout } = useAuth();
  const [form, setForm] = useState({ school: params.get('school') || '', login: '', password: '' });
  const [entered, setEntered] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const schoolCode = params.get('school') || '';
  const invitation = params.get('invite') || '';
  useEffect(() => {
    setForm({ school: schoolCode, login: '', password: '' });
    setEntered(false); setError('');
  }, [schoolCode, invitation]);
  if (entered && user?.role === 'school_manager') return <main dir="rtl" className="min-h-screen p-4 sm:p-8 bg-slate-50 dark:bg-[#050a14]">
    <div className="max-w-7xl mx-auto space-y-4"><button type="button" className="text-sm text-rose-500" onClick={() => { logout(); setEntered(false); }}>خروج</button><ManagerPanelTab /></div>
  </main>;
  return <main dir="rtl" className="min-h-screen flex items-center justify-center p-4 bg-slate-50 dark:bg-[#050a14]">
    <form aria-label="ورود مدیر مدرسه" className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222] p-6 space-y-4 text-sm" onSubmit={async (event) => {
      event.preventDefault();
      if (busy) return;
      setBusy(true); setError('');
      try {
        const entry = parseSchoolEntry(form.school);
        const code = entry.code;
        if (!code) throw new Error('شناسه مدرسه را وارد کنید.');
        const invite = entry.invite || (code === params.get('school') ? params.get('invite') : '');
        if (invite && isStaticTransportActive()) await apiFetch('/api/school-invites/import', { method: 'POST', body: JSON.stringify({ invite, login: form.login.trim(), password: form.password }) });
        const account = await login(form.login.trim(), form.password);
        if (account.role !== 'school_manager') { logout(); throw new Error('این حساب، مدیر مدرسه نیست.'); }
        const response = await apiFetch<{ schools: School[] }>('/api/schools');
        if (!response.schools.some((school) => school.owner_id === account.id && school.slug.toLowerCase() === code.toLowerCase())) {
          logout(); throw new Error('این مدرسه به حساب شما تعلق ندارد یا در این دستگاه/سرور در دسترس نیست.');
        }
        setEntered(true);
      } catch (err) { setError((err as Error).message); }
      finally { setBusy(false); }
    }}>
      <div className="font-black text-lg">NOVARA</div>
      <RoomFormField label="شناسه مدرسه" required dir="ltr" value={form.school} onChange={(e) => setForm({ ...form, school: e.target.value })} />
      <RoomFormField label="نام کاربری مدیر" required dir="ltr" autoComplete="username" value={form.login} onChange={(e) => setForm({ ...form, login: e.target.value })} />
      <RoomFormField label="رمز مدیر مدرسه" required type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
      {error && <p role="alert" className="text-rose-600 dark:text-rose-400">{error}</p>}
      <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-cyan-600 text-white font-bold disabled:opacity-50">{busy ? 'در حال ورود…' : 'ورود به مدرسه'}</button>
    </form>
  </main>;
}
