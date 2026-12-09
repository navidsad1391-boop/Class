import { useEffect, useState } from 'react';
import { Plus, School as SchoolIcon, Users, Building2, Lock, CreditCard, RefreshCw, Trash2, Edit2, ChevronRight, UserPlus, Wallet, Clock, Package } from 'lucide-react';
import { apiFetch } from '../../utils/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type { PackagePlan, School as SchoolType, SchoolClass } from '../../types';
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

export function SchoolsTab() {
  const { user } = useAuth();
  const { toast } = useToast();
  const isCreator = user?.role === 'creator';
  const isAdmin = user?.role === 'admin';
  const isSchoolManager = user?.role === 'school_manager';

  const [schools, setSchools] = useState<SchoolType[]>([]);
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [activeSchool, setActiveSchool] = useState<SchoolType | null>(null);
  const [schoolClasses, setSchoolClasses] = useState<SchoolClass[]>([]);
  const [creatingSchool, setCreatingSchool] = useState(false);
  const [creatingClass, setCreatingClass] = useState(false);
  const [managers, setManagers] = useState<any[]>([]);
  const [creatingManager, setCreatingManager] = useState(false);
  const [buyingPackage, setBuyingPackage] = useState(false);
  const [selectedPackage, setSelectedPackage] = useState<PackageRow | null>(null);

  const newManager = { name: '', email: '', school_id: '' };

  const newSchool = { name: '', slug: '', package_id: '' as string | number };
  const newClass = { title: '', slug: '', teacher_id: '', student_count: '', max_students: '' };

  const load = async () => {
    const [s, p] = await Promise.all([
      apiFetch<{ schools: SchoolType[] }>('/api/schools'),
      apiFetch<{ packages: PackageRow[] }>('/api/packages'),
    ]);
    setSchools(s.schools);
    setPackages(p.packages);
    if (isCreator || isAdmin) {
      try {
        const u = await apiFetch<{ users: any[] }>('/api/users');
        setManagers(u.users.filter((x) => x.role === 'school_manager'));
      } catch {}
    }
    // For school_manager, auto-select their school
    if (isSchoolManager && s.schools[0]) {
      setActiveSchool(s.schools[0]);
      loadClasses(s.schools[0].id);
    } else if (!isSchoolManager && s.schools[0] && !activeSchool) {
      setActiveSchool(s.schools[0]);
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const loadClasses = async (sid: number) => {
    const data = await apiFetch<{ classes: SchoolClass[] }>(`/api/school-classes?school_id=${sid}`);
    setSchoolClasses(data.classes);
  };

  const createSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ school: SchoolType }>('/api/schools', {
        method: 'POST',
        body: JSON.stringify({
          name: newSchool.name,
          slug: newSchool.slug,
          package_id: null, // Manager buys package themselves
        }),
      });
      setCreatingSchool(false);
      newSchool.name = '';
      newSchool.slug = '';
      newSchool.package_id = '';
      toast('مدرسه با موفقیت ایجاد شد! مدیر école می‌تواند بسته را خود بخرد.', 'success');
      load();
      setActiveSchool(res.school);
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const createClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool) return;
    try {
      const check = await apiFetch<{ ok: boolean; maxClasses: number; currentClasses: number; maxStudents: number; reason?: string }>('/api/creator/limit-check', {
        method: 'POST',
        body: JSON.stringify({ school_id: activeSchool.id }),
      });
      if (!check.ok) {
        toast(check.reason || 'سقف کلاس‌های مدرسه به اتمام رسید.', 'error');
        return;
      }
      const res = await apiFetch<{ class: SchoolClass }>('/api/school-classes', {
        method: 'POST',
        body: JSON.stringify({
          school_id: activeSchool.id,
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
      loadClasses(activeSchool.id);
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const deleteSchool = async (id: number) => {
    if (!confirm('آیا از حذف این مدرسه و تمام کلاس‌های آن اطمینان دارید؟')) return;
    try {
      await apiFetch(`/api/schools/${id}`, { method: 'DELETE' });
      toast('مدرسه حذف شد.', 'success');
      load();
      setActiveSchool(null);
      setSchoolClasses([]);
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const createManager = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch<{ user: any }>('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          name: newManager.name,
          email: newManager.email,
          role: 'school_manager',
        }),
      });
      setCreatingManager(false);
      newManager.name = '';
      newManager.email = '';
      newManager.school_id = '';
      toast('حساب مدیر مدرسه با موفقیت ایجاد شد!', 'success');
      try {
        const u = await apiFetch<{ users: any[] }>('/api/users');
        setManagers(u.users.filter((x) => x.role === 'school_manager'));
      } catch {}
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  /* --- Manager buys/assigns package to their own school --- */
  const assignPackageToSchool = async (pkgId: number) => {
    if (!activeSchool) return;
    try {
      await apiFetch(`/api/admin/schools/${activeSchool.id}/package`, {
        method: 'PUT',
        body: JSON.stringify({ package_id: pkgId }),
      });
      setBuyingPackage(false);
      setSelectedPackage(null);
      toast('بسته با موفقیت برای مدرسه تخصیص یافت!', 'success');
      load();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const pkgFor = (pid: number | null) => packages.find((p) => p.id === pid);

  const canCreateSchool = isCreator;
  const canCreateClass = isCreator || isAdmin || isSchoolManager;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black">مدیریت مدارس و کلاس‌ها</h1>
        <p className="text-xs text-slate-500 mt-1">
          {isSchoolManager ? 'مدیریت مدرسه خودتان، خرید بسته و ایجاد کلاس' : 'ساخت و مدیریت مدارس، پکیج‌ها و کلاس‌ها'}
        </p>
      </div>

      {/* ========== SCHOOL MANAGER: SUBSCRIPTION / PACKAGE ========== */}
      {isSchoolManager && activeSchool && (
        <div className="p-5 rounded-2xl border border-cyan-500/30 bg-cyan-500/5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-extrabold text-sm flex items-center gap-2"><Wallet className="w-4 h-4 text-cyan-500" /> اشتراک مدرسه: <span className="text-cyan-400 font-bold">{activeSchool.name}</span></h2>
              <p className="text-[11px] text-slate-500">
                {activeSchool.package_id ? `بسته فعال: ${pkgFor(activeSchool.package_id)?.name || 'NA'}` : 'بدون بسته فعال'} •
                تاریخ انقضا: {activeSchool.package_expires_at || 'NA'}
              </p>
            </div>
          </div>

          {/* Package selection cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            {packages.map((pkg) => {
              const isActive = activeSchool.package_id === pkg.id;
              const alreadyOwned = isActive;
              return (
                <div
                  key={pkg.id}
                  className={`p-4 rounded-xl border flex flex-col transition ${isActive
                    ? 'border-cyan-500 bg-cyan-500/10 ring-2 ring-cyan-500/20'
                    : 'border-slate-200 dark:border-white/10 hover:border-cyan-500/50 cursor-pointer'
                  }`}
                  onClick={!alreadyOwned ? () => setSelectedPackage(pkg) : undefined}
                >
                  <div className="flex justify-between items-start mb-2">
                    <div className="font-mono font-bold text-sm text-cyan-400">{pkg.name}</div>
                    {isActive && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-400">فعال</span>}
                  </div>
                  <div className="text-[11px] mt-1">{toFaDigits(pkg.price_toman)} تومان • {pkg.duration_months} ماهه</div>
                  <div className="text-[10px] text-slate-500 mt-1">{toFaDigits(pkg.max_classes)} کلاس • {toFaDigits(pkg.max_students_per_class)} دانش‌آموز/کلاس</div>
                  <ul className="text-[10px] text-emerald-400 mt-1 space-y-0.5 list-disc list-inside flex-1">
                    {pkg.features.slice(0, 3).map((f) => <li key={f}>{f}</li>)}
                  </ul>
                  {!alreadyOwned && (
                    <button
                      onClick={() => setSelectedPackage(pkg)}
                      className="mt-3 px-4 py-2 rounded-xl bg-cyan-500 text-white font-bold text-xs cursor-pointer hover:bg-cyan-600"
                    >
                      خرید و فعال‌سازی بسته
                    </button>
                  )}
                  {alreadyOwned && (
                    <button className="mt-3 px-4 py-2 rounded-xl bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-400 font-bold text-xs cursor-not-allowed">
                      فعال است
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Buy confirmation */}
          {selectedPackage && buyingPackage && (
            <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 space-y-3">
              <h3 className="font-bold text-sm text-emerald-600">تایید خرید بسته</h3>
              <p className="text-xs text-emerald-500">{selectedPackage.name} — {toFaDigits(selectedPackage.price_toman)} تومان برای {selectedPackage.duration_months} ماه</p>
              <div className="flex gap-2">
                <button onClick={() => assignPackageToSchool(selectedPackage.id)} className="flex-1 px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">تایید خرید</button>
                <button onClick={() => setBuyingPackage(false)} className="flex-1 px-4 py-2 rounded-xl border border-slate-300 text-slate-600 font-bold cursor-pointer">لغو</button>
              </div>
            </div>
          )}
          {selectedPackage && !buyingPackage && (
            <button onClick={() => setBuyingPackage(true)} className="px-4 py-2 rounded-xl bg-violet-600 text-white font-bold flex items-center justify-center gap-2 cursor-pointer">
              <Package className="w-3.5 h-3.5" /> خرید بسته {selectedPackage.name}
            </button>
          )}
        </div>
      )}

      {/* ========== CREATE SCHOOL (Creator only) ========== */}
      {(canCreateSchool && !isSchoolManager) && (
        <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-4">
          <h2 className="font-extrabold text-sm flex items-center gap-2"><SchoolIcon className="w-4 h-4 text-cyan-500" /> ساخت مدرسه جدید</h2>
          <p className="text-[11px] text-slate-500">مدیر مدرسه بعداً بسته اشتراک را خود برای مدرسه‌اش خRIرد.</p>
          {!creatingSchool ? (
            <button onClick={() => setCreatingSchool(true)} className="px-4 py-2 rounded-xl bg-cyan-500 text-white font-bold flex items-center gap-2 cursor-pointer">
              <Plus className="w-3.5 h-3.5" /> افزودن مدرسه
            </button>
          ) : (
            <form onSubmit={createSchool} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input required placeholder="نام مدرسه" value={newSchool.name} onChange={(e) => { newSchool.name = e.target.value; }} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
              <input required dir="ltr" placeholder="شناسه کوتاه (slug)" value={newSchool.slug} onChange={(e) => { newSchool.slug = e.target.value; }} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10 font-mono" />
              <div className="col-span-2 flex items-end gap-2">
                <button type="submit" className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">ساخت مدرسه</button>
                <button type="button" onClick={() => setCreatingSchool(false)} className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-600 font-bold cursor-pointer">لغو</button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* ========== SCHOOLS LIST ========== */}
      <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-4">
        <h2 className="font-extrabold text-sm flex items-center gap-2"><Building2 className="w-4 h-4 text-cyan-500" /> {isSchoolManager ? 'مدرسه من' : 'مدارس ساخته‌شده'}</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead>
              <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                <th className="py-2.5 px-3">نام مدرسه</th>
                <th className="py-2.5 px-3">Slug</th>
                <th className="py-2.5 px-3">بسته فعال</th>
                <th className="py-2.5 px-3">کلاس‌های فعال</th>
                {isSchoolManager ? <th className="py-2.5 px-3 text-center">وضعیت</th> : <th className="py-2.5 px-3 text-center">عملیات</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {schools.map((s) => {
                const pkg = pkgFor(s.package_id);
                const clsCount = schoolClasses.filter((c) => c.school_id === s.id && c.status === 'active').length;
                return (
                  <tr key={s.id}>
                    <td className="py-3 px-3 font-bold">{s.name}</td>
                    <td className="py-3 px-3 font-mono text-slate-500" dir="ltr">{s.slug}</td>
                    <td className="py-3 px-3">{pkg ? pkg.name : 'بدون بسته'}</td>
                    <td className="py-3 px-3">{toFaDigits(clsCount)}</td>
                    {isSchoolManager ? (
                      <td className="py-3 px-3 text-center"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${s.package_id ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'}`}>{s.package_id ? 'اشتراک فعال' : 'بدون اشتراک'}</span></td>
                    ) : (
                      <td className="py-3 px-3 text-center">
                        {activeSchool?.id === s.id ? (
                          <button onClick={() => setActiveSchool(null)} className="px-2.5 py-1 rounded-lg text-slate-500 hover:text-slate-700 cursor-pointer">بستن</button>
                        ) : (
                          <button onClick={() => { setActiveSchool(s); loadClasses(s.id); }} className="px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-500 font-bold cursor-pointer">بازکردن</button>
                        )}
                        {canCreateSchool && (
                          <button onClick={() => deleteSchool(s.id)} className="ml-2 p-1 text-rose-400 hover:bg-rose-500/15 rounded-lg cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
              {schools.length === 0 && (
                <tr><td colSpan={5} className="py-4 text-center text-slate-500">هنوز مدرسه‌ای ساخته نشده است.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ========== ACTIVE SCHOOL CLASSES ========== */}
      {activeSchool && (
        <div className="p-5 rounded-2xl border border-cyan-500/30 bg-cyan-500/5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-extrabold text-sm flex items-center gap-2"><Users className="w-4 h-4 text-cyan-500" /> کلاس‌های مدرسه: <span className="text-cyan-400 font-bold">{activeSchool.name}</span></h2>
              <p className="text-[11px] text-slate-500">
                {activeSchool.package_id ? `بسته: ${pkgFor(activeSchool.package_id)!.name}` : 'بدون بسته — ابتدا بسته را خریداری کنید'} •
                ظرفیت کلاس: {toFaDigits(activeSchool.max_classes_override ?? pkgFor(activeSchool.package_id)?.max_classes ?? 0)} • دانش‌آموز/کلاس: {toFaDigits(activeSchool.max_students_override ?? pkgFor(activeSchool.package_id)?.max_students_per_class ?? 0)}
              </p>
            </div>
            {canCreateClass && (
              <button onClick={() => setCreatingClass(true)} className="px-4 py-2 rounded-xl bg-cyan-500 text-white font-bold flex items-center gap-2 cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> کلاس جدید
              </button>
            )}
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
                    <tr><td colSpan={5} className="py-4 text-center text-slate-500">هیچ کلاسی در این مدرسه ثبت نشده است.</td></tr>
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
      )}

      {/* ========== CREATE MANAGER ACCOUNT (Creator only) ========== */}
      {isCreator && (
        <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-4">
          <h2 className="font-extrabold text-sm flex items-center gap-2"><UserPlus className="w-4 h-4 text-violet-500" /> ساخت حساب مدیر مدرسه</h2>
          {!creatingManager ? (
            <button onClick={() => setCreatingManager(true)} className="px-4 py-2 rounded-xl bg-violet-600 text-white font-bold flex items-center gap-2 cursor-pointer">
              <Plus className="w-3.5 h-3.5" /> افزودن مدیر مدرسه
            </button>
          ) : (
            <form onSubmit={createManager} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input required placeholder="نام و نام خانوادگی" value={newManager.name} onChange={(e) => { newManager.name = e.target.value; }} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
              <input required dir="ltr" type="email" placeholder="ایمیل (مثلاً manager@school.ir)" value={newManager.email} onChange={(e) => { newManager.email = e.target.value; }} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
              <div className="col-span-3 flex items-end gap-2">
                <button type="submit" className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">ساخت حساب مدیر</button>
                <button type="button" onClick={() => setCreatingManager(false)} className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-600 font-bold cursor-pointer">لغو</button>
              </div>
            </form>
          )}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white/30">
            <h3 className="font-bold text-sm mb-2">مدیران مدرسه موجود</h3>
            <div className="space-y-2">
              {managers.map((m) => (
                <div key={m.id} className="flex items-center justify-between p-2 rounded-lg bg-slate-50 dark:bg-white/5">
                  <div>
                    <div className="font-bold text-sm">{m.name}</div>
                    <div className="text-xs text-slate-500" dir="ltr">{m.email}</div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-500/15 text-violet-400">مدیر مدرسه</span>
                </div>
              ))}
              {managers.length === 0 && (
                <div className="text-xs text-slate-400 text-center py-2">هنوز مدیری ثبت نشده است.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {!canCreateSchool && !canCreateClass && (
        <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-white/10 bg-slate-50 dark:bg-[#081020]/50 text-center text-slate-500">
          <Lock className="w-8 h-8 mx-auto mb-3 opacity-50" />
          <p className="font-bold">دسترسی به این بخش برای نقش شما مجاز نیست.</p>
          <p className="text-[11px] mt-1">فقط نقش‌های «سازنده»، «مدیر» و «مدیر مدرسه» می‌توانند به این بخش دسترسی داشته باشند.</p>
        </div>
      )}
    </div>
  );
}
