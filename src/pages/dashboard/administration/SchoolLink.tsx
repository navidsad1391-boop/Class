import { useState } from 'react';
import { apiFetch, buildAppUrl } from '../../../utils/api';
import { schoolEntryPath } from '../../../utils/schoolInvite';
import { RoomFormField } from '../../../components/RoomFormField';
import type { School } from '../../../types';

export function SchoolLink({ school, onUpdated }: { school: School; onUpdated: (school: School) => void }) {
  const [password, setPassword] = useState('');
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const link = buildAppUrl(schoolEntryPath(school));
  return <div className="space-y-2 text-sm">
    {school.invite_code ? <>
      <a className="text-cyan-600 underline" href={link}>لینک مدرسه</a>
      <button type="button" className="mr-3 text-cyan-600" onClick={async () => {
        try { await navigator.clipboard.writeText(link); setCopied(true); }
        catch { setOpen(true); }
      }}>{copied ? 'لینک مدرسه کپی شد' : 'کپی لینک مدرسه'}</button>
      {open && <RoomFormField label="لینک قابل کپی مدرسه" readOnly value={link} onFocus={(event) => event.target.select()} />}
    </> : !open ? <button type="button" className="text-cyan-600 underline" onClick={() => setOpen(true)}>آماده‌سازی لینک مدرسه</button> : <form className="space-y-2" aria-label="آماده‌سازی لینک مدرسه" onSubmit={async (event) => {
      event.preventDefault();
      if (busy) return;
      setBusy(true); setError('');
      try {
        const response = await apiFetch<{ school: School }>(`/api/schools/${school.id}/invite`, { method: 'POST', body: JSON.stringify({ manager_password: password }) });
        onUpdated(response.school); setPassword(''); setOpen(false);
      } catch (err) { setError((err as Error).message); }
      finally { setBusy(false); }
    }}>
      <p>برای مدرسه‌های نسخهٔ قبلی، با رمز فعلی مدیر لینک مدرسه بسازید. نیازی به ساخت دوبارهٔ مدرسه نیست.</p>
      <RoomFormField label="رمز فعلی مدیر مدرسه" required type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
      {error && <p role="alert" className="text-rose-500">{error}</p>}
      <button type="submit" disabled={busy} className="px-3 py-2 rounded-lg bg-cyan-600 text-white disabled:opacity-50">{busy ? 'در حال آماده‌سازی…' : 'دریافت لینک مدرسه'}</button>
    </form>}
  </div>;
}
