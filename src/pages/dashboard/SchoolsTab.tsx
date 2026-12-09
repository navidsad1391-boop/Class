import { useEffect, useState } from 'react';
import { Plus, School as SchoolIcon, Users, Building2, Lock, CreditCard, RefreshCw, Trash2, Edit2, ChevronRight, UserPlus, Wallet, Clock, Package, AlertTriangle, Monitor, Layout, X } from 'lucide-react';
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
  const [schoolModalOpen, setSchoolModalOpen] = useState(false);
  const [creatingClass, setCreatingClass] = useState(false);
  const [managers, setManagers] = useState<any[]>([]);
  const [creatingManager, setCreatingManager] = useState(false);
  const [buyingPackage, setBuyingPackage] = useState(false);
  const [selectedPackage, setSelectedPackage] = useState<PackageRow | null>(null);
  // Creator mode toggle: 'school' | 'single-class'
  const [creatorMode, setCreatorMode] = useState<'school' | 'single-class'>('school');

  const [newManager, setNewManager] = useState({ name: '', email: '', password: '' });
  const [newTeacher, setNewTeacher] = useState({ name: '', email: '', password: '' });

  const [newSchool, setNewSchool] = useState({ name: '', slug: '', max_classes: '0', max_students: '0', manager_name: '', manager_login: '', manager_password: '' });
  const [newClass, setNewClass] = useState({ title: '', slug: '', teacher_id: '', student_count: '0', max_students: '0' });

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
        setManagers(u.users.filter((x) => x.role === 'school_manager' || x.role === 'operator'));
      } catch {}
    }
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

  /* ---------- Creator: Create School ---------- */
  const createSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ school: SchoolType; manager: any }>('/api/schools', {
        method: 'POST',
        body: JSON.stringify({
          name: newSchool.name,
          slug: newSchool.slug,
          max_classes: Number(newSchool.max_classes || 0),
          max_students: Number(newSchool.max_students || 0),
          manager_name: newSchool.manager_name,
          manager_login: newSchool.manager_login,
          manager_password: newSchool.manager_password,
        }),
      });
      setSchoolModalOpen(false);
      setNewSchool({ name: '', slug: '', max_classes: '0', max_students: '0', manager_name: '', manager_login: '', manager_password: '' });
      toast('مدرسه با موفقیت ایجاد شد! لینک ورود به مدیر escola ارسال شود.', 'success');
      load();
      setActiveSchool(res.school);
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  /* ---------- Creator: Create Single Class ( standalone class, no school ) ---------- */
  const createSingleClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    try {
      const res = await apiFetch<{ room: any; sharePath: string }>('/api/rooms/quick-create', {
        method: 'POST',
        body: JSON.stringify({
          title: newClass.title,
          slug: newClass.slug,
          teacher_username: newClass.teacher_id ? String(newClass.teacher_id) : '',
          teacher_password: '123456',
          student_count: Number(newClass.student_count || 0),
          max_cameras: 4,
          room_type: 'class',
        }),
      });
      setCreatingClass(false);
      setNewClass({ title: '', slug: '', teacher_id: '', student_count: '', max_students: '' });
      toast('کلاس تکی با موفقیت ایجاد شد! لینک: ' + res.sharePath, 'success');
      load();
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
          password: newManager.password,
          role: 'school_manager',
        }),
      });
      setCreatingManager(false);
      setNewManager({ name: '', email: '', password: '' });
      toast('حساب مدیر مدرسه با موفقیت ایجاد شد!', 'success');
      try {
        const u = await apiFetch<{ users: any[] }>('/api/users');
        setManagers(u.users.filter((x) => x.role === 'school_manager' || x.role === 'operator'));
      } catch {}
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const createTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch<{ user: any }>('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          name: newTeacher.name,
          email: newTeacher.email,
          password: newTeacher.password,
          role: 'operator',
        }),
      });
      setNewTeacher({ name: '', email: '', password: '' });
      toast('حساب معلم با موفقیت ایجاد شد!', 'success');
      try {
        const u = await apiFetch<{ users: any[] }>('/api/users');
        setManagers(u.users.filter((x) => x.role === 'school_manager' || x.role === 'operator'));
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
      setNewClass({ title: '', slug: '', teacher_id: '', student_count: '', max_students: '' });
      toast('کلاس جدید ایجاد شد!', 'success');
      loadClasses(activeSchool.id);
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
          {isSchoolManager ? 'مدیریت مدرسه خودتان، ایجاد کلاس و تخصیص معلم' : 'ساخت و مدیریت مدارس، پکیج‌ها و کلاس‌ها'}
        </p>
      </div>

      {/* ========== CREATOR: MODE TOGGLE ========== */}
      {isCreator && (
        <div className="p-4 rounded-xl border border-cyan-500/30 bg-cyan-500/5 flex items-center gap-3">
          <Layout className="w-5 h-5 text-cyan-500" />
          <div className="flex gap-1">
            <button
              onClick={() => setCreatorMode('school')}
              className={`px-4 py-2 rounded-lg text-sm font-bold transition ${creatorMode === 'school' ? 'bg-cyan-600 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'}`}
            >
              ساخت مدرسه
            </button>
            <button
              onClick={() => setCreatorMode('single-class')}
              className={`px-4 py-2 rounded-lg text-sm font-bold transition ${creatorMode === 'single-class' ? 'bg-cyan-600 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'}`}
            >
              کلاس تکی
            </button>
          </div>
          <AlertTriangle className="w-5 h-5 text-amber-500" />
          <span className="text-xs text-amber-500 font-semibold">
            {creatorMode === 'school' ? 'احتیاط: تعداد کلاس و دانش‌آموز و credenzای مدیر escola را به درستی وارد کنید.' : 'احتیاط: کلاس تکی مستčnaر به معلم معتبر است.'}
          </span>
        </div>
      )}

      {/* ========== CREATOR: CREATE SCHOOL ========== */}
      {isCreator && creatorMode === 'school' && (
        <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-4">
          <h2 className="font-extrabold text-sm flex items-center gap-2"><SchoolIcon className="w-4 h-4 text-cyan-500" /> ساخت مدرسه جدید</h2>
          <p className="text-[11px] text-slate-500">
            سازنده Escola می‌سازد و credenzای ورود مدیر escola (نام کاربری و رمز) را تعیین می‌کند. مدیر escola بعداً کلاس بسازد.
          </p>
          <button onClick={() => setSchoolModalOpen(true)} className="px-4 py-2 rounded-xl bg-cyan-500 text-white font-bold flex items-center gap-2 cursor-pointer">
            <Plus className="w-3.5 h-3.5" /> افزودن مدرسه
          </button>
        </div>
      )}

      {/* ========== CREATOR: CREATE SINGLE CLASS ========== */}
      {isCreator && creatorMode === 'single-class' && (
        <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-4">
          <h2 className="font-extrabold text-sm flex items-center gap-2"><Monitor className="w-4 h-4 text-cyan-500" /> ساخت کلاس تکی (بدون مدرسه)</h2>
          <p className="text-[11px] text-slate-500">
            کلاس تکی مستčnaر به معلم است. معلم باید قبلاً از طریق بخش «ساخت حساب معلم» ثبت شده باشد.
          </p>
          {!creatingClass ? (
            <button onClick={() => setCreatingClass(true)} className="px-4 py-2 rounded-xl bg-cyan-500 text-white font-bold flex items-center gap-2 cursor-pointer">
              <Plus className="w-3.5 h-3.5" /> افزودن کلاس تکی
            </button>
          ) : (
            <form onSubmit={createSingleClass} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input required placeholder="عنوان کلاس" value={newClass.title} onChange={(e) => setNewClass((prev) => ({ ...prev, title: e.target.value }))} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
              <input required dir="ltr" placeholder="شناسه کوتاه" value={newClass.slug} onChange={(e) => setNewClass((prev) => ({ ...prev, slug: e.target.value }))} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10 font-mono" />
              <select required value={newClass.teacher_id} onChange={(e) => setNewClass((prev) => ({ ...prev, teacher_id: e.target.value }))} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10">
                <option value="">انتخاب معلم</option>
                {managers.filter((m) => m.role === 'operator').map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <input type="number" min={1} placeholder="تعداد دانش‌آموز" value={newClass.student_count} onChange={(e) => setNewClass((prev) => ({ ...prev, student_count: e.target.value }))} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
              <div className="col-span-4 flex items-end gap-2">
                <button type="submit" className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">ساخت کلاس تکی</button>
                <button type="button" onClick={() => setCreatingClass(false)} className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-600 font-bold cursor-pointer">لغو</button>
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
                <th className="py-2.5 px-3">کلاس مجاز</th>
                <th className="py-2.5 px-3">دانش‌آموز مجاز</th>
                <th className="py-2.5 px-3">کلاس‌های فعال</th>
                {isSchoolManager ? <th className="py-2.5 px-3 text-center">وضعیت</th> : <th className="py-2.5 px-3 text-center">عملیات</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {schools.map((s) => {
                const clsCount = schoolClasses.filter((c) => c.school_id === s.id && c.status === 'active').length;
                const totalStudents = schoolClasses.filter((c) => c.school_id === s.id && c.status === 'active').reduce((sum, c) => sum + Number(c.student_count || 0), 0);
                return (
                  <tr key={s.id}>
                    <td className="py-3 px-3 font-bold">{s.name}</td>
                    <td className="py-3 px-3 font-mono text-slate-500" dir="ltr">{s.slug}</td>
                    <td className="py-3 px-3">{toFaDigits(s.max_classes_override ?? 0)}</td>
                    <td className="py-3 px-3">{toFaDigits(s.max_students_override ?? 0)}</td>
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
                <tr><td colSpan={6} className="py-4 text-center text-slate-500">هنوز مدرسه‌ای ساخته نشده است.</td></tr>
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
                ظرفیت کلاس: {toFaDigits(activeSchool.max_classes_override ?? 0)} • کل دانش‌آموز: {toFaDigits(activeSchool.max_students_override ?? 0)} • فعال: {toFaDigits(schoolClasses.filter((c) => c.status === 'active').length)}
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
                    <th className="py-2.5 px-3">معلم</th>
                    <th className="py-2.5 px-3">دانش‌آموزان</th>
                    <th className="py-2.5 px-3">وضعیت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {schoolClasses.map((c: SchoolClass) => (
                    <tr key={c.id}>
                      <td className="py-3 px-3 font-bold">{c.title}</td>
                      <td className="py-3 px-3 font-mono text-slate-500" dir="ltr">{c.slug}</td>
                      <td className="py-3 px-3">{c.teacher_id ? 'معلم اختصاصی' : 'بدون معلم'}</td>
                      <td className="py-3 px-3">{toFaDigits(c.student_count)}</td>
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
              <input required placeholder="عنوان کلاس" value={newClass.title} onChange={(e) => setNewClass((prev) => ({ ...prev, title: e.target.value }))} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
              <input required dir="ltr" placeholder="شناسه کوتاه" value={newClass.slug} onChange={(e) => setNewClass((prev) => ({ ...prev, slug: e.target.value }))} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10 font-mono" />
              <select required value={newClass.teacher_id} onChange={(e) => setNewClass((prev) => ({ ...prev, teacher_id: e.target.value }))} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10">
                <option value="">انتخاب معلم</option>
                {managers.filter((m) => m.role === 'operator').map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <input type="number" min={0} placeholder="تعداد دانش‌آموز" value={newClass.student_count} onChange={(e) => setNewClass((prev) => ({ ...prev, student_count: e.target.value }))} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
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
              <input required placeholder="نام و نام خانوادگی" value={newManager.name} onChange={(e) => setNewManager((prev) => ({ ...prev, name: e.target.value }))} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
              <input required dir="ltr" type="email" placeholder="ایمیل / نام کاربری (مثلاً manager@school.ir)" value={newManager.email} onChange={(e) => setNewManager((prev) => ({ ...prev, email: e.target.value }))} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
              <input required type="password" placeholder="رمز عبور" value={newManager.password} onChange={(e) => setNewManager((prev) => ({ ...prev, password: e.target.value }))} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
              <div className="col-span-3 flex items-end gap-2">
                <button type="submit" className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">ساخت حساب مدیر</button>
                <button type="button" onClick={() => setCreatingManager(false)} className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-600 font-bold cursor-pointer">لغو</button>
              </div>
            </form>
          )}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white/30">
            <h3 className="font-bold text-sm mb-2">مدیران و معلمان موجود</h3>
            <div className="space-y-2">
              {managers.map((m) => (
                <div key={m.id} className="flex items-center justify-between p-2 rounded-lg bg-slate-50 dark:bg-white/5">
                  <div>
                    <div className="font-bold text-sm">{m.name}</div>
                    <div className="text-xs text-slate-500" dir="ltr">{m.email}</div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${m.role === 'school_manager' ? 'bg-violet-500/15 text-violet-400' : 'bg-cyan-500/15 text-cyan-400'}`}>{m.role === 'school_manager' ? 'مدیر مدرسه' : 'معلم'}</span>
                </div>
              ))}
              {managers.length === 0 && (
                <div className="text-xs text-slate-400 text-center py-2">هنوز کسی ثبت نشده است.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========== CREATE TEACHER ACCOUNT (Creator only) ========== */}
      {isCreator && (
        <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-4">
          <h2 className="font-extrabold text-sm flex items-center gap-2"><UserPlus className="w-4 h-4 text-cyan-500" /> ساخت حساب معلم</h2>
          <p className="text-[11px] text-slate-500">معلم برای کلاس تکی یا کلاس مدرسه ثبت شود.</p>
          <form onSubmit={createTeacher} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input required placeholder="نام معلم" value={newTeacher.name} onChange={(e) => setNewTeacher((prev) => ({ ...prev, name: e.target.value }))} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <input required dir="ltr" type="email" placeholder="ایمیل / نام کاربری معلم" value={newTeacher.email} onChange={(e) => setNewTeacher((prev) => ({ ...prev, email: e.target.value }))} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <input required type="password" placeholder="رمز عبور معلم" value={newTeacher.password} onChange={(e) => setNewTeacher((prev) => ({ ...prev, password: e.target.value }))} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <div className="col-span-3 flex items-end gap-2">
              <button type="submit" className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">ساخت حساب معلم</button>
            </div>
          </form>
        </div>
      )}

      {!canCreateSchool && !canCreateClass && (
        <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-white/10 bg-slate-50 dark:bg-[#081020]/50 text-center text-slate-500">
          <Lock className="w-8 h-8 mx-auto mb-3 opacity-50" />
          <p className="font-bold">دسترسی به این بخش برای نقش شما مجاز نیست.</p>
          <p className="text-[11px] mt-1">فقط نقش‌های «سازنده»، «مدیر» و «مدیر مدرسه» می‌توانند به این بخش دسترسی داشته باشند.</p>
        </div>
      )}

      {/* ========== SCHOOL CREATION MODAL (like RoomsTab) ========== */}
      {schoolModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={createSchool} className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0b1222] border border-slate-200 dark:border-white/15 p-6 space-y-4 text-xs max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-3">
              <h3 className="font-extrabold text-base">ساخت مدرسه جدید</h3>
              <button type="button" onClick={() => setSchoolModalOpen(false)} className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-slate-500 mb-1">نام مدرسه *</label>
                <input required value={newSchool.name} onChange={(e) => setNewSchool((prev) => ({ ...prev, name: e.target.value }))} className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10 outline-none focus:border-cyan-500" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">شناسه کوتاه (slug) *</label>
                <input required dir="ltr" value={newSchool.slug} onChange={(e) => setNewSchool((prev) => ({ ...prev, slug: e.target.value }))} className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10 outline-none focus:border-cyan-500 font-mono" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-500 mb-1">تعداد کلاس مجاز *</label>
                  <input type="number" min={1} required value={newSchool.max_classes} onChange={(e) => setNewSchool((prev) => ({ ...prev, max_classes: e.target.value }))} className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10 outline-none focus:border-cyan-500" />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">تعداد کل دانش‌آموز *</label>
                  <input type="number" min={1} required value={newSchool.max_students} onChange={(e) => setNewSchool((prev) => ({ ...prev, max_students: e.target.value }))} className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10 outline-none focus:border-cyan-500" />
                </div>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">نام مدیر مدرسه *</label>
                <input required value={newSchool.manager_name} onChange={(e) => setNewSchool((prev) => ({ ...prev, manager_name: e.target.value }))} className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10 outline-none focus:border-cyan-500" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">نام کاربری / ایمیل مدیر *</label>
                <input required dir="ltr" value={newSchool.manager_login} onChange={(e) => setNewSchool((prev) => ({ ...prev, manager_login: e.target.value }))} className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10 outline-none focus:border-cyan-500" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">رمز عبور مدیر *</label>
                <input required type="password" value={newSchool.manager_password} onChange={(e) => setNewSchool((prev) => ({ ...prev, manager_password: e.target.value }))} className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10 outline-none focus:border-cyan-500" />
              </div>
              <p className="text-[10px] text-amber-500 font-semibold">
                ⚠️ احتیاط: نام کاربری و رمز مدیر را به درستی وارد کنید. مدیر مدرسه بعداً با همین credenzا وارد پنل خود می‌شود.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/10">
              <button type="button" onClick={() => setSchoolModalOpen(false)} className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-white/10 cursor-pointer">لغو</button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">ساخت مدرسه</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default SchoolsTab;
