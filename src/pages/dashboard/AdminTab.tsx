import { hasPermission } from '../../utils/permissions';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../utils/api';
import { useAuth } from '../../context/AuthContext';
import { toFaDigits } from '../../utils/format';
import type { School } from '../../types';
import { CapacityForm, PackageCreateForm, type PackageRow } from './administration/Forms';

export function AdminTab() {
  const { user } = useAuth();
  const [schools, setSchools] = useState<School[]>([]);
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [message, setMessage] = useState('');
  const load = useCallback(async () => {
    const [schoolData, packageData] = await Promise.all([
      apiFetch<{ schools: School[] }>('/api/admin/schools'),
      apiFetch<{ packages: PackageRow[] }>('/api/packages'),
    ]);
    setSchools(schoolData.schools); setPackages(packageData.packages);
  }, []);
  useEffect(() => { if (hasPermission(user, 'schools_manage')) load().catch((err) => setMessage(err.message)); }, [load, user?.role]);
  const reload = () => { load().catch((err) => setMessage(err.message)); };
  if (!hasPermission(user, 'schools_manage')) return <p>دسترسی به این بخش برای حساب شما مجاز نیست.</p>;
  return (
    <div className="space-y-6">
      {message && <p role="status" className="text-sm text-rose-500">{message}</p>}
      <section className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]">
        <PackageCreateForm onSaved={() => { setMessage('پکیج ساخته شد.'); reload(); }} />
      </section>
      <section aria-label="پکیج‌های موجود" className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 space-y-3">
        <h2 className="font-bold">پکیج‌های موجود</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {packages.map((item) => <article key={item.id} className="p-4 rounded-xl bg-slate-100 dark:bg-white/5 text-sm space-y-2">
            <b>{item.name}</b><p dir="ltr" className="break-all">{item.slug}</p>
            <p>{toFaDigits(item.price_toman)} تومان · {toFaDigits(item.max_classes)} کلاس · {toFaDigits(item.max_students_per_class)} دانش‌آموز/کلاس · {toFaDigits(item.duration_months)} ماه</p>
          </article>)}
        </div>
        {!packages.length && <p>هیچ پکیجی تعریف نشده است.</p>}
      </section>
      <section aria-label="مدارس" className="space-y-4">
        {schools.map((school) => <article key={school.id} className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 space-y-4">
          <div><h2 className="font-bold">{school.name}</h2><p dir="ltr" className="text-sm text-slate-500">{school.slug}</p></div>
          <label className="block text-sm">پکیج مدرسه
            <select aria-label={`پکیج ${school.name}`} value={String(school.package_id ?? '')} className="block w-full mt-1 p-2 rounded-xl bg-slate-100 dark:bg-slate-900" onChange={async (event) => {
              const value = event.target.value;
              try { await apiFetch(`/api/admin/schools/${school.id}/package`, { method: 'PUT', body: JSON.stringify({ package_id: value ? Number(value) : null }) }); reload(); }
              catch (err) { setMessage((err as Error).message); }
            }}><option value="">بدون پکیج</option>{packages.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
          </label>
          <CapacityForm school={school} onSaved={() => { setMessage('ظرفیت ذخیره شد.'); reload(); }} />
        </article>)}
        {!schools.length && <p>هیچ مدرسه‌ای ثبت نشده است.</p>}
      </section>
    </div>
  );
}
