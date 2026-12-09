import { useEffect, useState } from 'react';
import { ShieldCheck, Users, CreditCard, Building, Plus } from 'lucide-react';
import { apiFetch } from '../../utils/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type { PackagePlan, School } from '../../types';
import { toFaDigits } from '../../utils/format';

interface PackageRow {
  id: number;
  name: string;
  slug: string;
  price_toman: number;
  max_classes: number;
  max_students_per_class: number;
  duration_months: number;
  features: string[];
  active: number;
}

export function AdminTab() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [schools, setSchools] = useState<School[]>([]);
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [creatingPackage, setCreatingPackage] = useState(false);
  const newPackage = { name: '', slug: '', price_toman: '0', max_classes: '1', max_students_per_class: '30', duration_months: '1', features: '' };

  const load = async () => {
    const [s, p] = await Promise.all([
      apiFetch<{ schools: School[] }>('/api/admin/schools'),
      apiFetch<{ packages: PackageRow[] }>('/api/packages'),
    ]);
    setSchools(s.schools);
    setPackages(p.packages);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const createPackage = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/packages', {
        method: 'POST',
        body: JSON.stringify({
          name: newPackage.name,
          slug: newPackage.slug,
          price_toman: Number(newPackage.price_toman),
          max_classes: Number(newPackage.max_classes),
          max_students_per_class: Number(newPackage.max_students_per_class),
          duration_months: Number(newPackage.duration_months),
          features: newPackage.features.split(',').map((f) => f.trim()).filter(Boolean),
        }),
      });
      setCreatingPackage(false);
      newPackage.name = '';
      newPackage.slug = '';
      newPackage.price_toman = '0';
      newPackage.max_classes = '1';
      newPackage.max_students_per_class = '30';
      newPackage.duration_months = '1';
      newPackage.features = '';
      toast('پکیج جدید با موفقیت ساخته شد!', 'success');
      load();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const assignPackage = async (schoolId: number, pkgId: number | null) => {
    try {
      await apiFetch(`/api/admin/schools/${schoolId}/package`, {
        method: 'PUT',
        body: JSON.stringify({ package_id: pkgId }),
      });
      toast('پکیج به مدرسه تخصیص یافت.', 'success');
      load();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const setLimitOverride = async (schoolId: number, maxClasses: string, maxStudents: string) => {
    try {
      await apiFetch(`/api/admin/schools/${schoolId}/limit`, {
        method: 'PUT',
        body: JSON.stringify({
          max_classes_override: maxClasses ? Number(maxClasses) : null,
          max_students_override: maxStudents ? Number(maxStudents) : null,
        }),
      });
      toast('محدودیت‌های دستی اعمال شد.', 'success');
      load();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const pkgFor = (pid: number | null) => packages.find((p) => p.id === pid);

  if (user?.role !== 'admin') {
    return (
      <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-white/10 bg-slate-50 dark:bg-[#081020]/50 text-center text-slate-500">
        <ShieldCheck className="w-8 h-8 mx-auto mb-3 opacity-50" />
        <p className="font-bold">دسترسی به پنل مدیر فقط برای نقش «مدیر» مجاز است.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black">پنل مدیر</h1>
        <p className="text-xs text-slate-500 mt-1">
          مدیریت پکیج‌های اشتراک، تخصیص ظرفیت کلاس و دانش‌آموز به هر مدرسه و نظارت بر میزان استفاده.
        </p>
      </div>

      <div className="p-5 rounded-2xl border border-violet-500/20 bg-violet-500/5 space-y-4">
        <h2 className="font-extrabold text-sm flex items-center gap-2"><CreditCard className="w-4 h-4 text-violet-500" /> ساخت پکیج اشتراک جدید</h2>
        {!creatingPackage ? (
          <button onClick={() => setCreatingPackage(true)} className="px-4 py-2 rounded-xl bg-violet-600 text-white font-bold flex items-center gap-2 cursor-pointer">
            <Plus className="w-3.5 h-3.5" /> افزودن پکیج
          </button>
        ) : (
          <form onSubmit={createPackage} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input required placeholder="نام پکیج" value={newPackage.name} onChange={(e) => { newPackage.name = e.target.value; }} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <input required dir="ltr" placeholder="slug (مثلاً starter-1-30)" value={newPackage.slug} onChange={(e) => { newPackage.slug = e.target.value; }} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10 font-mono" />
            <input required type="number" placeholder="قیمت (تومان)" value={newPackage.price_toman} onChange={(e) => { newPackage.price_toman = e.target.value; }} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <input required type="number" min={1} placeholder="تعداد کلاس" value={newPackage.max_classes} onChange={(e) => { newPackage.max_classes = e.target.value; }} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <div className="col-span-4 flex items-end gap-2">
              <input type="number" min={1} placeholder="دانش‌آموز در کلاس" value={newPackage.max_students_per_class} onChange={(e) => { newPackage.max_students_per_class = e.target.value; }} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
              <input type="number" min={1} placeholder="مدت (ماه)" value={newPackage.duration_months} onChange={(e) => { newPackage.duration_months = e.target.value; }} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
              <input placeholder="ویژهاً (با کاما جدا کنید)" value={newPackage.features} onChange={(e) => { newPackage.features = e.target.value; }} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
              <button type="submit" className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">ساخت پکیج</button>
              <button type="button" onClick={() => setCreatingPackage(false)} className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-600 font-bold cursor-pointer">لغو</button>
            </div>
          </form>
        )}
      </div>

      <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-4">
        <h2 className="font-extrabold text-sm flex items-center gap-2"><Users className="w-4 h-4 text-cyan-500" /> پکیج‌های موجود</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead>
              <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                <th className="py-2.5 px-3">نام پکیج</th>
                <th className="py-2.5 px-3">Slug</th>
                <th className="py-2.5 px-3">قیمت</th>
                <th className="py-2.5 px-3">کلاس</th>
                <th className="py-2.5 px-3">دانش‌آموز/کلاس</th>
                <th className="py-2.5 px-3">مدت (ماه)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {packages.map((pkg) => (
                <tr key={pkg.id}>
                  <td className="py-3 px-3 font-bold">{pkg.name}</td>
                  <td className="py-3 px-3 font-mono text-slate-500" dir="ltr">{pkg.slug}</td>
                  <td className="py-3 px-3">{toFaDigits(pkg.price_toman)}</td>
                  <td className="py-3 px-3">{toFaDigits(pkg.max_classes)}</td>
                  <td className="py-3 px-3">{toFaDigits(pkg.max_students_per_class)}</td>
                  <td className="py-3 px-3">{toFaDigits(pkg.duration_months)}</td>
                </tr>
              ))}
              {packages.length === 0 && (
                <tr><td colSpan={6} className="py-4 text-center text-slate-500">هیچ پکیجی تعریف نشده است.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-4">
        <h2 className="font-extrabold text-sm flex items-center gap-2"><Building className="w-4 h-4 text-cyan-500" /> تخصیص پکیج به مدارس</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead>
              <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                <th className="py-2.5 px-3">نام مدرسه</th>
                <th className="py-2.5 px-3">Slug</th>
                <th className="py-2.5 px-3">مالک (سازنده)</th>
                <th className="py-2.5 px-3">پکیج فعلی</th>
                <th className="py-2.5 px-3 text-center">تخصیص / محدودیت</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {schools.map((s) => {
                const pkg = pkgFor(s.package_id);
                return (
                  <tr key={s.id}>
                    <td className="py-3 px-3 font-bold">{s.name}</td>
                    <td className="py-3 px-3 font-mono text-slate-500" dir="ltr">{s.slug}</td>
                    <td className="py-3 px-3">{String(s.owner_id)}</td>
                    <td className="py-3 px-3">{pkg ? pkg.name : 'بدون پکیج'}</td>
                    <td className="py-3 px-3 text-center">
                      <select
                        value={String(s.package_id ?? '')}
                        onChange={(e) => assignPackage(s.id, e.target.value ? Number(e.target.value) : null)}
                        className="px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-white/5 border border-white/10 text-[11px]"
                      >
                        <option value="">انتخاب پکیج</option>
                        {packages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                      <br />
                      <button
                        onClick={() => {
                          const mc = prompt('حداکثر تعداد کلاس (خالی برای پیش‌فرض پکیج):', String(s.max_classes_override ?? ''));
                          const ms = prompt('حداکثر دانش‌آموز در کلاس (خالی برای پیش‌فرض پکیج):', String(s.max_students_override ?? ''));
                          if (mc !== null || ms !== null) setLimitOverride(s.id, mc ?? '', ms ?? '');
                        }}
                        className="mt-1 px-2 py-1 rounded-lg border border-cyan-500/30 text-cyan-500 text-[10px] font-bold hover:bg-cyan-500/10 cursor-pointer"
                      >
                        محدودیت دستی
                      </button>
                    </td>
                  </tr>
                );
              })}
              {schools.length === 0 && (
                <tr><td colSpan={5} className="py-4 text-center text-slate-500">هیچ مدرسه‌ای ثبت نشده است.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
