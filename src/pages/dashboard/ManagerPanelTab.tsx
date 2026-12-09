import { useEffect, useState } from 'react';
import { Plus, School as SchoolIcon, Users, Building2, Wallet, Lock, Package, RefreshCw } from 'lucide-react';
import { apiFetch } from '../../utils/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type { School as SchoolType, SchoolClass } from '../../types';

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
import { toFaDigits } from '../../utils/format';

export function ManagerPanelTab() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [school, setSchool] = useState<SchoolType | null>(null);
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [schoolClasses, setSchoolClasses] = useState<SchoolClass[]>([]);
  const [creatingClass, setCreatingClass] = useState(false);
  const [selectedPackage, setSelectedPackage] = useState<PackageRow | null>(null);
  const [buyingPackage, setBuyingPackage] = useState(false);

  const newClass = { title: '', slug: '', teacher_id: '', student_count: '', max_students: '' };

  const load = async () => {
    const [s, p] = await Promise.all([
      apiFetch<{ schools: SchoolType[] }>('/api/schools'),
      apiFetch<{ packages: PackageRow[] }>('/api/packages'),
    ]);
    // Manager sees only their own school
    const mySchool = s.schools.find((x) => x.owner_id === user?.id);
    setSchool(mySchool || null);
    setPackages(p.packages);
    if (mySchool) loadClasses(mySchool.id);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const loadClasses = async (sid: number) => {
    const data = await apiFetch<{ classes: SchoolClass[] }>(`/api/school-classes?school_id=${sid}`);
    setSchoolClasses(data.classes);
  };

  const createClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!school) return;
    try {
      const check = await apiFetch<{ ok: boolean; maxClasses: number; currentClasses: number; maxStudents: number; reason?: string }>('/api/creator/limit-check', {
        method: 'POST',
        body: JSON.stringify({ school_id: school.id }),
      });
      if (!check.ok) {
        toast(check.reason || 'سقف کلاس‌های مدرسه به اتمام رسید.', 'error');
        return;
      }
      await apiFetch<{ class: SchoolClass }>('/api/school-classes', {
        method: 'POST',
        body: JSON.stringify({
          school_id: school.id,
          title: newClass.title,
          slug: newClass.slug,
          teacher_id: newClass.teacher_id ? Number(newClass.teacher_id) : null,
          student_count: Number(newClass.student_count || 0),
          max_students: Number(newClass.max_students || check.maxStudents),
        }),
      });
      setCreatingClass(false);
      newClass.title = '';
      newClass.slug = '';
      newClass.teacher_id = '';
      newClass.student_count = '';
      newClass.max_students = '';
      toast('کلاس جدید ایجاد شد!', 'success');
      loadClasses(school.id);
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const assignPackageToSchool = async (pkgId: number) => {
    if (!school) return;
    try {
      await apiFetch(`/api/admin/schools/${school.id}/package`, {
        method: 'PUT',
        body: JSON.stringify({ package_id: pkgId }),
      });
      setBuyingPackage(false);
      setSelectedPackage(null);
      toast('بسته با موفقیت برای Schule تخصیص یافت!', 'success');
      load();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const pkgFor = (pid: number | null) => packages.find((p) => p.id === pid);

  if (!user || user.role !== 'school_manager') {
    return (
      <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-white/10 bg-slate-50 dark:bg-[#081020]/50 text-center text-slate-500">
        <Lock className="w-8 h-8 mx-auto mb-3 opacity-50" />
        <p className="font-bold">دسترسی به این بخش برای نقش «مدیر مدرسة» مجاز است.</p>
      </div>
    );
  }

  if (!school) {
    return (
      <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-white/10 bg-slate-50 dark:bg-[#081020]/50 text-center text-slate-500">
        <Building2 className="w-8 h-8 mx-auto mb-3 opacity-50" />
        <p className="font-bold">مدرسه‌ای برای شما ثبت نشده است.</p>
        <p className="text-[11px] mt-1 text-slate-400">لطفاً با سازنده پلتفرم تماس بگیرید تا مدرسه‌ی شما ایجاد شود.</p>
      </div>
    );
  }

  const pkg = pkgFor(school.package_id);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black">پنل مدیریت مدرسة</h1>
        <p className="text-xs text-slate-500 mt-1">
          مدیریت مدرسة خودتان، خرید بسته اشتراک و ایجاد کلاس‌ها تا سقف بسته فعال.
        </p>
      </div>

      {/* School info */}
      <div className="p-5 rounded-2xl border border-cyan-500/30 bg-cyan-500/5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-extrabold text-sm flex items-center gap-2"><SchoolIcon className="w-4 h-4 text-cyan-500" /> School: <span className="text-cyan-400 font-bold">{school.name}</span></h2>
            <p className="text-[11px] text-slate-500" dir="ltr">Slug: {school.slug}</p>
          </div>
        </div>

        {/* Subscription info */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-white/50">
            <div className="text-[10px] text-slate-500">بسته فعال</div>
            <div className="font-bold text-sm">{pkg ? pkg.name : 'بدون بسته'}</div>
          </div>
          <div className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-white/50">
            <div className="text-[10px] text-slate-500">تاریخ انقضا</div>
            <div className="font-bold text-sm">{school.package_expires_at || 'NA'}</div>
          </div>
          <div className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-white/50">
            <div className="text-[10px] text-slate-500">کلاس‌های فعال</div>
            <div className="font-bold text-sm">{toFaDigits(schoolClasses.filter((c) => c.status === 'active').length)}</div>
          </div>
        </div>

        {/* Buy package */}
        <div className="p-4 rounded-xl border border-cyan-500/30 bg-cyan-500/5 space-y-3">
          <h3 className="font-bold text-sm text-cyan-600 flex items-center gap-2"><Wallet className="w-3 h-3" /> خرید بسته اشتراک</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            {packages.map((p) => {
              const isActive = school.package_id === p.id;
              return (
                <div
                  key={p.id}
                  className={`p-3 rounded-xl border flex flex-col transition ${isActive
                    ? 'border-cyan-500 bg-cyan-500/10 ring-2 ring-cyan-500/20'
                    : 'border-slate-200 dark:border-white/10 hover:border-cyan-500/50 cursor-pointer'
                  }`}
                  onClick={!isActive ? () => setSelectedPackage(p) : undefined}
                >
                  <div className="font-mono font-bold text-sm text-cyan-400">{p.name}</div>
                  <div className="text-[11px] mt-1">{toFaDigits(p.price_toman)} تومان • {p.duration_months} ماهه</div>
                  <div className="text-[10px] text-slate-500 mt-1">{toFaDigits(p.max_classes)} کلاس • {toFaDigits(p.max_students_per_class)} دانش‌آموز/کلاس</div>
                  {!isActive && (
                    <button
                      onClick={() => setSelectedPackage(p)}
                      className="mt-3 px-4 py-2 rounded-xl bg-cyan-500 text-white font-bold text-xs cursor-pointer hover:bg-cyan-600 w-full"
                    >
                      خرید و فعال‌سازی
                    </button>
                  )}
                  {isActive && (
                    <button className="mt-3 px-4 py-2 rounded-xl bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-400 font-bold text-xs cursor-not-allowed w-full">
                      فعال است
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {selectedPackage && buyingPackage && (
            <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 space-y-2">
              <div className="font-bold text-sm text-emerald-600">تایید خرید {selectedPackage.name}</div>
              <div className="text-xs text-emerald-500">{toFaDigits(selectedPackage.price_toman)} تومان برای {selectedPackage.duration_months} ماه</div>
              <div className="flex gap-2">
                <button onClick={() => assignPackageToSchool(selectedPackage.id)} className="flex-1 px-3 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">تایید</button>
                <button onClick={() => setBuyingPackage(false)} className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-slate-600 font-bold cursor-pointer">لغو</button>
              </div>
            </div>
          )}
          {selectedPackage && !buyingPackage && (
            <button onClick={() => setBuyingPackage(true)} className="w-full px-4 py-2 rounded-xl bg-violet-600 text-white font-bold flex items-center justify-center gap-2 cursor-pointer">
              <Package className="w-3.5 h-3.5" /> خرید بسته {selectedPackage.name}
            </button>
          )}
        </div>
      </div>

      {/* Classes */}
      <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-extrabold text-sm flex items-center gap-2"><Users className="w-4 h-4 text-cyan-500" /> کلاس‌های مدرسة</h2>
            <p className="text-[11px] text-slate-500">
              ظرفیت: {toFaDigits(school.max_classes_override ?? pkg?.max_classes ?? 0)} کلاس • دانش‌آموز/کلاس: {toFaDigits(school.max_students_override ?? pkg?.max_students_per_class ?? 0)}
            </p>
          </div>
          <button onClick={() => setCreatingClass(true)} className="px-4 py-2 rounded-xl bg-cyan-500 text-white font-bold flex items-center gap-2 cursor-pointer">
            <Plus className="w-3.5 h-3.5" /> کلاس جدید
          </button>
        </div>

        {!creatingClass ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right">
              <thead>
                <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                  <th className="py-2.5 px-3">عنوان کلاس</th>
                  <th className="py-2.5 px-3">Slug</th>
                  <th className="py-2.5 px-3">دانش‌آموزان</th>
                  <th className="py-2.5 px-3">حداکثر ظرفیت</th>
                  <th className="py-2.5 px-3">وضعیت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                {schoolClasses.map((c: SchoolClass) => (
                  <tr key={c.id}>
                    <td className="py-3 px-3 font-bold">{c.title}</td>
                    <td className="py-3 px-3 font-mono text-slate-500" dir="ltr">{c.slug}</td>
                    <td className="py-3 px-3">{toFaDigits(c.student_count)}</td>
                    <td className="py-3 px-3">{toFaDigits(c.max_students)}</td>
                    <td className="py-3 px-3"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${c.status === 'active' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'}`}>{c.status}</span></td>
                  </tr>
                ))}
                {schoolClasses.length === 0 && (
                  <tr><td colSpan={5} className="py-4 text-center text-slate-500">هیچ کلاسی ثبت نشده است.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <form onSubmit={createClass} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <input required placeholder="عنوان کلاس" value={newClass.title} onChange={(e) => { newClass.title = e.target.value; }} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <input required dir="ltr" placeholder="شناسه کوتاه" value={newClass.slug} onChange={(e) => { newClass.slug = e.target.value; }} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10 font-mono" />
            <input type="number" min={0} placeholder="تعداد دانش‌آموز" value={newClass.student_count} onChange={(e) => { newClass.student_count = e.target.value; }} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <input type="number" min={1} placeholder="حداکثر ظرفیت" value={newClass.max_students} onChange={(e) => { newClass.max_students = e.target.value; }} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <div className="col-span-4 flex items-end gap-2">
              <button type="submit" className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">ساخت کلاس</button>
              <button type="button" onClick={() => setCreatingClass(false)} className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-600 font-bold cursor-pointer">لغو</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
