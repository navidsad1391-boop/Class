import { useCallback, useEffect, useState } from 'react';
import { apiFetch, buildAppUrl } from '../../utils/api';
import { SchoolLink } from './administration/SchoolLink';
import { useAuth } from '../../context/AuthContext';
import { canCreateSchools } from '../../utils/schoolPermissions';
import { toFaDigits } from '../../utils/format';
import type { School, SchoolClass } from '../../types';
import { AccountCreateForm, SchoolClassCredentials, SchoolClassForm, SchoolCreateForm, StandaloneClassForm, type PackageRow, type Teacher } from './administration/Forms';

const card = 'min-w-0 p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222] space-y-4';

/** One workspace for schools. Creator and manager routes no longer duplicate forms. */
export function SchoolsTab() {
  const { user } = useAuth();
  const platformOwner = canCreateSchools(user?.role);
  const manager = user?.role === 'school_manager';
  const allowed = platformOwner || manager;
  const [schools, setSchools] = useState<School[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [accounts, setAccounts] = useState<Teacher[]>([]);
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [buying, setBuying] = useState(false);
  const [packageId, setPackageId] = useState('');
  const school = schools.find((item) => item.id === selectedId) ?? schools[0] ?? null;
  const teachers = accounts.filter((item) => item.role === 'operator');

  const load = useCallback(async () => {
    const [schoolData, packageData, userData] = await Promise.all([
      apiFetch<{ schools: School[] }>('/api/schools'),
      apiFetch<{ packages: PackageRow[] }>('/api/packages'),
      apiFetch<{ users: Teacher[] }>('/api/users'),
    ]);
    setSchools(manager ? schoolData.schools.filter((item) => item.owner_id === user?.id) : schoolData.schools);
    setPackages(packageData.packages); setAccounts(userData.users);
  }, [manager, user?.id]);
  const reload = () => { load().catch((err) => setError(err.message)); };
  useEffect(() => { if (allowed) load().catch((err) => setError(err.message)); }, [allowed, load]);
  const schoolId = school?.id;
  useEffect(() => {
    let current = true;
    setClasses([]);
    if (schoolId) apiFetch<{ classes: SchoolClass[] }>(`/api/school-classes?school_id=${schoolId}`).then((data) => {
      if (current) setClasses(data.classes);
    }).catch((err) => { if (current) setError(err.message); });
    return () => { current = false; };
  }, [schoolId]);

  if (!allowed) return <p>دسترسی به این بخش برای حساب شما مجاز نیست.</p>;
  return (
    <div className="space-y-6">
      {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
      {message && <p role="status" className="text-sm text-emerald-600 dark:text-emerald-400">{message}</p>}
      {platformOwner && <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section aria-label="ایجاد مدرسه" className={card}><SchoolCreateForm onSaved={(item) => { setSchools((items) => [...items, item]); setSelectedId(item.id); setMessage('مدرسه ساخته شد.'); reload(); }} /></section>
        <section aria-label="ایجاد کلاس تکی" className={card}><StandaloneClassForm teachers={teachers} onSaved={() => setMessage('کلاس تکی ساخته شد.')} /></section>
      </div>}
      <section className={card} aria-label="مدارس">
        <h2 className="font-bold">{manager ? 'مدرسه من' : 'مدارس ساخته‌شده'}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {schools.map((item) => <article key={item.id} className={`rounded-xl border p-3 space-y-2 ${item.id === schoolId ? 'border-cyan-500' : 'border-slate-200 dark:border-white/10'}`}>
            <button type="button" aria-pressed={item.id === schoolId} onClick={() => { setSelectedId(item.id); setBuying(false); }} className="text-right w-full font-bold">{item.name}</button>
            <p className="text-xs text-slate-500 break-all" dir="ltr">{item.slug}</p>
            <SchoolLink school={item} onUpdated={(updated) => setSchools((items) => items.map((entry) => entry.id === updated.id ? updated : entry))} />
            <p className="text-xs">ظرفیت دستی: {toFaDigits(item.max_classes_override ?? 0)} کلاس · {toFaDigits(item.max_students_override ?? 0)} دانش‌آموز</p>
            {!manager && <button type="button" className="text-xs text-rose-500" onClick={async () => {
              if (!window.confirm('مدرسه و کلاس‌های آن حذف شوند؟')) return;
              try { await apiFetch(`/api/schools/${item.id}`, { method: 'DELETE' }); setSchools((items) => items.filter((entry) => entry.id !== item.id)); }
              catch (err) { setError((err as Error).message); }
            }}>حذف مدرسه</button>}
          </article>)}
        </div>
        {!schools.length && <p className="text-sm text-slate-500">مدرسه‌ای ثبت نشده است.</p>}
      </section>
      {school && <section className={card} aria-label="کلاس‌های مدرسه">
        <h2 className="font-bold">کلاس‌های {school.name}</h2>
        {manager && <SchoolClassForm key={school.id} school={school} onSaved={(item) => { setClasses((items) => [...items, item]); setMessage('اتاق کلاس مدرسه ساخته شد.'); }} />}
        {platformOwner && <p className="text-sm text-slate-500">لینک مدرسه را به مدیر بدهید؛ مدیر پس از ورود، اتاق‌های مدرسه را می‌سازد.</p>}
        <div className="space-y-2">{classes.map((item) => <article key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-100 dark:bg-white/5 p-3 text-sm">
          <div><b>{item.title}</b><p>{item.teacher_username ? `نام کاربری معلم: ${item.teacher_username} · ` : ''}{toFaDigits(item.student_count)} دانش‌آموز · {item.status === 'active' ? 'فعال' : 'غیرفعال'}</p></div>
          {manager && <div className="w-full">{!item.teacher_username && <p className="mb-2 text-xs text-amber-600">اتاق این کلاس قدیمی آماده شد؛ ابتدا نام کاربری و رمز معلم را تعیین کنید.</p>}<SchoolClassCredentials item={item} onSaved={(updated) => setClasses((items) => items.map((entry) => entry.id === updated.id ? updated : entry))} /></div>}
          <a href={buildAppUrl(`/c/${encodeURIComponent(item.slug)}${item.share_code ? `?c=${encodeURIComponent(item.share_code)}` : ''}`)} className="text-cyan-600 underline">لینک کلاس</a>
          <button type="button" className="text-rose-500" onClick={async () => {
            if (!window.confirm('این کلاس حذف شود؟')) return;
            try { await apiFetch(`/api/school-classes/${item.id}`, { method: 'DELETE' }); setClasses((items) => items.filter((entry) => entry.id !== item.id)); }
            catch (err) { setError((err as Error).message); }
          }}>حذف کلاس</button>
        </article>)}</div>
        {!classes.length && <p className="text-sm text-slate-500">هنوز کلاسی در این مدرسه ثبت نشده است.</p>}
      </section>}
      {manager && school && <section className={card} aria-label="اشتراک مدرسه">
        <h2 className="font-bold">اشتراک مدرسه</h2>
        <p className="text-sm">{packages.find((item) => item.id === school.package_id)?.name ?? 'بدون پکیج'}{school.package_expires_at ? ` · اعتبار تا ${school.package_expires_at}` : ''}</p>
        {!buying ? <button type="button" onClick={() => setBuying(true)} className="px-4 py-2 rounded-xl bg-violet-600 text-white">خرید / تمدید بسته</button> : <form className="space-y-3" onSubmit={async (event) => {
          event.preventDefault();
          try { await apiFetch(`/api/admin/schools/${school.id}/package`, { method: 'PUT', body: JSON.stringify({ package_id: Number(packageId) }) }); setBuying(false); setMessage('بسته مدرسه ثبت شد.'); reload(); }
          catch (err) { setError((err as Error).message); }
        }}>
          <label className="block text-sm">بسته<select required value={packageId} onChange={(event) => setPackageId(event.target.value)} className="block w-full p-2 rounded-xl bg-slate-100 dark:bg-slate-900"><option value="">انتخاب بسته</option>{packages.filter((item) => item.active).map((item) => <option key={item.id} value={item.id}>{item.name} — {toFaDigits(item.price_toman)} تومان</option>)}</select></label>
          <button className="px-4 py-2 rounded-xl bg-emerald-600 text-white" type="submit">تأیید بسته</button>
          <button className="px-4 py-2" type="button" onClick={() => setBuying(false)}>لغو</button>
        </form>}
      </section>}
      <section className={card} aria-label="حساب معلم"><AccountCreateForm role="operator" onSaved={() => { setMessage('حساب معلم ساخته شد.'); reload(); }} /></section>
      {platformOwner && <section className={card} aria-label="حساب مدیر"><AccountCreateForm role="school_manager" onSaved={() => { setMessage('حساب مدیر ساخته شد.'); reload(); }} /></section>}
      <section className={card} aria-label="حساب‌های موجود">
        <h2 className="font-bold">معلمان{platformOwner ? ' و مدیران' : ''}</h2>
        {accounts.filter((item) => item.role === 'operator' || (platformOwner && item.role === 'school_manager')).map((item) => <div key={item.id} className="text-sm"><b>{item.name}</b><p dir="ltr" className="break-all text-slate-500">{item.email}</p></div>)}
      </section>
    </div>
  );
}
