import { useEffect, useRef, useState } from 'react';
import { Plus, School as SchoolIcon, Users, Building2, Wallet, Lock, Package, RefreshCw, UserPlus, Clock } from 'lucide-react';
import { apiFetch } from '../../utils/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type { School as SchoolType, SchoolClass } from '../../types';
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

export function ManagerPanelTab() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [school, setSchool] = useState<SchoolType | null>(null);
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [schoolClasses, setSchoolClasses] = useState<SchoolClass[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [creatingClass, setCreatingClass] = useState(false);
  const [creatingTeacher, setCreatingTeacher] = useState(false);
  const [selectedPackage, setSelectedPackage] = useState<PackageRow | null>(null);
  const [buyingPackage, setBuyingPackage] = useState(false);

  // Uncontrolled refs for class creation — avoids React re-render on every keystroke
  // which causes input focus/value loss on Android WebView with any keyboard.
  const newClassTitleRef = useRef<HTMLInputElement>(null);
  const newClassSlugRef = useRef<HTMLInputElement>(null);
  const newClassTeacherRef = useRef<HTMLSelectElement>(null);
  const newClassStudentCountRef = useRef<HTMLInputElement>(null);
  const newClassMaxStudentsRef = useRef<HTMLInputElement>(null);

  // Uncontrolled refs for teacher creation
  const newTeacherNameRef = useRef<HTMLInputElement>(null);
  const newTeacherEmailRef = useRef<HTMLInputElement>(null);
  const newTeacherPasswordRef = useRef<HTMLInputElement>(null);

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
    try {
      const u = await apiFetch<{ users: any[] }>('/api/users');
      setTeachers(u.users.filter((x) => x.role === 'operator'));
    } catch {}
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
      const title = newClassTitleRef.current?.value.trim() || '';
      const slug = newClassSlugRef.current?.value.trim() || '';
      const teacherId = newClassTeacherRef.current?.value || '';
      const studentCount = Number(newClassStudentCountRef.current?.value || 0);
      const maxStudents = Number(newClassMaxStudentsRef.current?.value || check.maxStudents);

      if (!title || !slug) {
        toast('لطفاً عنوان و شناسه کلاس را وارد کنید.', 'error');
        return;
      }

      if (studentCount < 0) { toast('تعداد دانش‌آموز نمی‌تواند منفی باشد.', 'error'); return; }

      if (!title || !slug) {
        toast('لطفاً عنوان و شناسه کلاس را وارد کنید.', 'error');
        return;
      }

      await apiFetch<{ class: SchoolClass }>('/api/school-classes', {
        method: 'POST',
        body: JSON.stringify({
          school_id: school.id,
          title,
          slug,
          teacher_id: teacherId ? Number(teacherId) : null,
          student_count: studentCount,
          max_students: maxStudents,
        }),
      });
      setCreatingClass(false);
      // Clear refs
      newClassTitleRef.current!.value = '';
      newClassSlugRef.current!.value = '';
      newClassTeacherRef.current!.value = '';
      newClassStudentCountRef.current!.value = '';
      newClassMaxStudentsRef.current!.value = '';
      toast('کلاس جدید ایجاد شد! لینک کلاس را به معلم و دانش‌آموزان بدهید.', 'success');
      loadClasses(school.id);
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const createTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const name = newTeacherNameRef.current?.value.trim() || '';
      const email = newTeacherEmailRef.current?.value.trim() || '';
      const password = newTeacherPasswordRef.current?.value || '';

      if (!name || !email || !password) {
        toast('لطفاً تمام فیلدها را پر کنید.', 'error');
        return;
      }

      await apiFetch<{ user: any }>('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          password,
          role: 'operator',
        }),
      });
      setCreatingTeacher(false);
      // Clear refs
      newTeacherNameRef.current!.value = '';
      newTeacherEmailRef.current!.value = '';
      newTeacherPasswordRef.current!.value = '';
      toast('حساب معلم با موفقیت ایجاد شد!', 'success');
      try {
        const u = await apiFetch<{ users: any[] }>('/api/users');
        setTeachers(u.users.filter((x) => x.role === 'operator'));
      } catch {}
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
      toast('بسته با موفقیت برای مدرسه تخصیص یافت!', 'success');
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
        <p className="font-bold">دسترسی به این بخش برای نقش «مدير مدرسة» مجاز است.</p>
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
  const maxClasses = school.max_classes_override ?? pkg?.max_classes ?? 0;
  const maxStudents = school.max_students_override ?? pkg?.max_students_per_class ?? 0;
  const activeClasses = schoolClasses.filter((c) => c.status === 'active');
  const totalStudents = activeClasses.reduce((sum, c) => sum + Number(c.student_count || 0), 0);
  const remainingClasses = Math.max(0, maxClasses - activeClasses.length);
  const remainingStudents = Math.max(0, maxStudents - totalStudents);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black">پنل مدیریت Escuela</h1>
        <p className="text-xs text-slate-500 mt-1">
          مدیریت Escuela خودتان، ایجاد کلاس و تخصیص معلم تا سقف بسته فعال.
        </p>
      </div>

      {/* School info + quota */}
      <div className="p-5 rounded-2xl border border-cyan-500/30 bg-cyan-500/5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-extrabold text-sm flex items-center gap-2"><SchoolIcon className="w-4 h-4 text-cyan-500" /> Escuela: <span className="text-cyan-400 font-bold">{school.name}</span></h2>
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
            <div className="font-bold text-sm">{toFaDigits(activeClasses.length)} / {toFaDigits(maxClasses)}</div>
          </div>
        </div>

        {/* Quota warning */}
        {(remainingClasses === 0 || remainingStudents === 0) && (
          <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/5 text-[11px] text-amber-500 font-semibold">
            ⚠️ سقف بسته شما به اتمام رسید. کلاس‌های بیشتر یا دانش‌آموز بیشتر قابل اضافه نیست.
          </div>
        )}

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

      {/* Classes + quota */}
      <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-extrabold text-sm flex items-center gap-2"><Users className="w-4 h-4 text-cyan-500" /> کلاس‌های Escuela</h2>
            <p className="text-[11px] text-slate-500">
              کلاس: {toFaDigits(activeClasses.length)} / {toFaDigits(maxClasses)} • دانش‌آموز: {toFaDigits(totalStudents)} / {toFaDigits(maxStudents)}
            </p>
          </div>
          <button onClick={() => setCreatingClass(true)} className={remainingClasses === 0 ? 'px-4 py-2 rounded-xl bg-slate-500 text-slate-300 font-bold cursor-not-allowed' : 'px-4 py-2 rounded-xl bg-cyan-500 text-white font-bold flex items-center gap-2 cursor-pointer'}>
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
                  <tr><td colSpan={5} className="py-4 text-center text-slate-500">هیچ کلاسی ثبت نشده است.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <form onSubmit={createClass} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <input required ref={newClassTitleRef} defaultValue="" placeholder="عنوان کلاس" className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <input required ref={newClassSlugRef} defaultValue="" dir="ltr" placeholder="شناسه کوتاه" className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10 font-mono" />
            <select required ref={newClassTeacherRef} defaultValue="" className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10">
              <option value="">انتخاب معلم</option>
              {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <input type="number" min={0} ref={newClassStudentCountRef} defaultValue="" placeholder="تعداد دانش‌آموز" className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <div className="col-span-4 flex items-end gap-2">
              <button type="submit" className={remainingClasses === 0 ? 'px-5 py-2.5 rounded-xl bg-slate-500 text-slate-300 cursor-not-allowed' : 'px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer'} disabled={remainingClasses === 0}>
                ساخت کلاس
              </button>
              <button type="button" onClick={() => setCreatingClass(false)} className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-600 font-bold cursor-pointer">لغو</button>
            </div>
          </form>
        )}
      </div>

      {/* Teachers */}
      <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-extrabold text-sm flex items-center gap-2"><UserPlus className="w-4 h-4 text-cyan-500" /> معلمان Escuela</h2>
            <p className="text-[11px] text-slate-500">مدیر Escuela نام کاربری و رمز معلم را تعیین می‌کند.</p>
          </div>
          <button onClick={() => setCreatingTeacher(true)} className="px-4 py-2 rounded-xl bg-cyan-500 text-white font-bold flex items-center gap-2 cursor-pointer">
            <Plus className="w-3.5 h-3.5" /> معلم جدید
          </button>
        </div>

        {!creatingTeacher ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right">
              <thead>
                <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                  <th className="py-2.5 px-3">نام معلم</th>
                  <th className="py-2.5 px-3">ایمیل / نام کاربری</th>
                  <th className="py-2.5 px-3">نقش</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                {teachers.map((t) => (
                  <tr key={t.id}>
                    <td className="py-3 px-3 font-bold">{t.name}</td>
                    <td className="py-3 px-3 font-mono text-slate-500" dir="ltr">{t.email}</td>
                    <td className="py-3 px-3"><span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-400">معلم</span></td>
                  </tr>
                ))}
                {teachers.length === 0 && (
                  <tr><td colSpan={3} className="py-4 text-center text-slate-500">هیچ معلمی ثبت نشده است.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <form onSubmit={createTeacher} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input required ref={newTeacherNameRef} defaultValue="" placeholder="نام معلم" className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <input required ref={newTeacherEmailRef} defaultValue="" dir="ltr" type="email" placeholder="ایمیل / نام کاربری معلم" className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <input required ref={newTeacherPasswordRef} defaultValue="" type="password" placeholder="رمز عبور معلم" className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <div className="col-span-3 flex items-end gap-2">
              <button type="submit" className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">ساخت حساب معلم</button>
              <button type="button" onClick={() => setCreatingTeacher(false)} className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-600 font-bold cursor-pointer">لغو</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default ManagerPanelTab;
