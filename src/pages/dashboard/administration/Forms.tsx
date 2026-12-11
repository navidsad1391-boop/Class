import { useState, type ReactNode } from 'react';
import { RoomFormField } from '../../../components/RoomFormField';
import { apiFetch, buildAppUrl } from '../../../utils/api';
import { buildStandaloneClassPayload } from '../../../utils/classCreation';
import { schoolEntryPath } from '../../../utils/schoolInvite';
import type { School, SchoolClass } from '../../../types';

export interface Teacher { id: number; name: string; email: string; role: string }
export interface PackageRow { id: number; name: string; slug: string; price_toman: number; max_classes: number; max_students_per_class: number; duration_months: number; features: string[]; active: number }
const selectStyle = 'w-full min-w-0 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-white/10';

export function wholeNumber(raw: string, label: string, min = 1): number {
  const value = raw.trim().replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < min) {
    throw new Error(`${label} باید عدد صحیح و حداقل ${min} باشد.`);
  }
  return Number(value);
}

// Declared at module scope: opening another section or updating data cannot
// replace the component type, remount an input, or steal its focus.
function InlineEditor({ action, children, save }: { action: string; children: ReactNode; save: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="space-y-3">
      {!open ? <button type="button" onClick={() => { setError(''); setOpen(true); }} className="px-4 py-2.5 rounded-xl bg-cyan-600 text-white font-bold">{action}</button> : (
        <form aria-label={action} className="space-y-4 text-sm" onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          setBusy(true);
          setError('');
          try { await save(); setOpen(false); }
          catch (err) { setError(err instanceof Error ? err.message : 'ثبت اطلاعات انجام نشد.'); }
          finally { setBusy(false); }
        }}>
          <fieldset disabled={busy} className="grid grid-cols-1 sm:grid-cols-2 gap-4 min-w-0">{children}</fieldset>
          {error && <p role="alert" className="text-rose-600 dark:text-rose-400">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold disabled:opacity-50">{busy ? 'در حال ذخیره…' : action}</button>
            <button type="button" disabled={busy} onClick={() => setOpen(false)} className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/20">لغو</button>
          </div>
        </form>
      )}
    </div>
  );
}

const emptySchool = { name: '', slug: '', maxClasses: '', maxStudents: '', managerName: '', managerLogin: '', managerPassword: '' };
export function SchoolCreateForm({ onSaved }: { onSaved: (school: School) => void }) {
  const [form, setForm] = useState(emptySchool);
  const [result, setResult] = useState<{ link: string; login: string } | null>(null);
  return <div className="space-y-4">
    <InlineEditor action="ساخت مدرسه" save={async () => {
      const response = await apiFetch<{ school: School; manager: { email: string } }>('/api/schools', { method: 'POST', body: JSON.stringify({
        name: form.name.trim(), slug: form.slug.trim(),
        max_classes: wholeNumber(form.maxClasses, 'تعداد کلاس'), max_students: wholeNumber(form.maxStudents, 'تعداد دانش‌آموز'),
        manager_name: form.managerName.trim(), manager_login: form.managerLogin.trim(), manager_password: form.managerPassword,
      }) });
      setResult({ link: buildAppUrl(schoolEntryPath(response.school)), login: response.manager.email });
      setForm(emptySchool);
      onSaved(response.school);
    }}>
      <RoomFormField label="نام مدرسه" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      <RoomFormField label="شناسه مدرسه" required dir="ltr" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
      <RoomFormField label="تعداد کلاس مجاز" required value={form.maxClasses} onChange={(e) => setForm({ ...form, maxClasses: e.target.value })} />
      <RoomFormField label="تعداد کل دانش‌آموز" required value={form.maxStudents} onChange={(e) => setForm({ ...form, maxStudents: e.target.value })} />
      <RoomFormField label="نام مدیر مدرسه" required value={form.managerName} onChange={(e) => setForm({ ...form, managerName: e.target.value })} />
      <RoomFormField label="نام کاربری مدیر" required dir="ltr" autoComplete="off" value={form.managerLogin} onChange={(e) => setForm({ ...form, managerLogin: e.target.value })} />
      <RoomFormField label="رمز مدیر مدرسه" required minLength={4} type="password" autoComplete="new-password" value={form.managerPassword} onChange={(e) => setForm({ ...form, managerPassword: e.target.value })} />
      <p className="col-span-full text-xs text-amber-600">احتیاط: ظرفیت‌ها را دستی و دقیق وارد کنید. مشخصات ورود را فقط به مدیر بدهید؛ مدیر فقط ظرفیت شرکت‌کنندگان هر کلاس را تعیین می‌کند و امکان خرید اشتراک ندارد.</p>
    </InlineEditor>
    {result && <div role="status" className="space-y-2 text-sm"><p>مدرسه ساخته شد. نام کاربری مدیر: <b dir="ltr">{result.login}</b></p><a href={result.link} className="block text-cyan-600 underline" aria-label="لینک مدرسه برای مدیر">لینک مدرسه برای مدیر</a></div>}
  </div>;
}

export function StandaloneClassForm({ teachers, onSaved }: { teachers: Teacher[]; onSaved: () => void }) {
  const empty = { title: '', slug: '', teacher_id: '', teacher_password: '', student_count: '' };
  const [form, setForm] = useState(empty);
  const [link, setLink] = useState('');
  return <div className="space-y-4">
    <InlineEditor action="ساخت کلاس تکی" save={async () => {
      const response = await apiFetch<{ sharePath: string }>('/api/rooms/quick-create', { method: 'POST', body: JSON.stringify(buildStandaloneClassPayload(form, teachers)) });
      setLink(buildAppUrl(response.sharePath)); setForm(empty); onSaved();
    }}>
      <RoomFormField label="عنوان کلاس" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
      <RoomFormField label="شناسه کلاس" required dir="ltr" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
      <label>معلم<select aria-label="معلم" required value={form.teacher_id} onChange={(e) => setForm({ ...form, teacher_id: e.target.value })} className={selectStyle}><option value="">انتخاب معلم</option>{teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</select></label>
      <RoomFormField label="رمز ورود معلم به کلاس" required minLength={4} type="password" autoComplete="new-password" value={form.teacher_password} onChange={(e) => setForm({ ...form, teacher_password: e.target.value })} />
      <RoomFormField label="تعداد دانش‌آموز" required value={form.student_count} onChange={(e) => setForm({ ...form, student_count: e.target.value })} />
      <p className="col-span-full text-xs text-amber-600">احتیاط: ابتدا حساب معلم بسازید. رمز این کلاس را خودتان تعیین کنید و همراه لینک فقط به معلم بدهید.</p>
    </InlineEditor>
    {link && <div role="status"><p>کلاس ساخته شد. لینک ورود:</p><a className="block break-all text-cyan-600 underline" dir="ltr" href={link}>{link}</a></div>}
  </div>;
}

export function SchoolClassForm({ school, onSaved }: { school: School; onSaved: (item: SchoolClass) => void }) {
  const empty = { title: '', slug: '', teacher_name: '', teacher_username: '', teacher_password: '', max_students: '' };
  const [form, setForm] = useState(empty);
  return <InlineEditor action="ساخت کلاس مدرسه" save={async () => {
    const capacity = wholeNumber(form.max_students, 'ظرفیت کلاس');
    if (form.teacher_username.trim().length < 3) throw new Error('نام کاربری معلم باید حداقل ۳ کاراکتر باشد.');
    if (form.teacher_password.length < 4) throw new Error('رمز معلم باید حداقل ۴ کاراکتر باشد.');
    const response = await apiFetch<{ class: SchoolClass }>('/api/school-classes', { method: 'POST', body: JSON.stringify({ school_id: school.id, title: form.title.trim(), slug: form.slug.trim(), teacher_name: form.teacher_name.trim(), teacher_username: form.teacher_username.trim(), teacher_password: form.teacher_password, max_students: capacity }) });
    setForm(empty); onSaved(response.class);
  }}>
    <RoomFormField label="عنوان کلاس مدرسه" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
    <RoomFormField label="شناسه کلاس مدرسه" required dir="ltr" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
    <RoomFormField label="نام معلم کلاس" value={form.teacher_name} onChange={(e) => setForm({ ...form, teacher_name: e.target.value })} />
    <RoomFormField label="نام کاربری معلم کلاس" required minLength={3} maxLength={60} dir="ltr" autoComplete="off" value={form.teacher_username} onChange={(e) => setForm({ ...form, teacher_username: e.target.value })} />
    <RoomFormField label="رمز معلم کلاس" required minLength={4} type="password" autoComplete="new-password" value={form.teacher_password} onChange={(e) => setForm({ ...form, teacher_password: e.target.value })} />
    <RoomFormField label="ظرفیت کلاس" required value={form.max_students} onChange={(e) => setForm({ ...form, max_students: e.target.value })} />
    <p className="col-span-full text-xs text-slate-500">ظرفیت کلاس، حداکثر تعداد دانش‌آموزانی است که می‌توانند هم‌زمان در این کلاس شرکت کنند؛ معلم از این تعداد کم نمی‌شود.</p>
  </InlineEditor>;
}

export function AccountCreateForm({ role, onSaved }: { role: 'operator' | 'school_manager'; onSaved: () => void }) {
  const empty = { name: '', email: '', password: '' };
  const [form, setForm] = useState(empty);
  const person = role === 'operator' ? 'معلم' : 'مدیر';
  return <InlineEditor action={`ساخت حساب ${person}`} save={async () => {
    await apiFetch('/api/users', { method: 'POST', body: JSON.stringify({ ...form, role }) }); setForm(empty); onSaved();
  }}>
    <RoomFormField label={`نام ${person}`} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
    <RoomFormField label={`ایمیل ${person}`} required type="email" dir="ltr" autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
    <RoomFormField label={`رمز ${person}`} required type="password" minLength={4} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
  </InlineEditor>;
}

export function PackageCreateForm({ onSaved }: { onSaved: () => void }) {
  const empty = { name: '', slug: '', price_toman: '', max_classes: '', max_students_per_class: '', duration_months: '', features: '' };
  const [form, setForm] = useState(empty);
  return <InlineEditor action="ساخت پکیج" save={async () => {
    await apiFetch('/api/packages', { method: 'POST', body: JSON.stringify({
      name: form.name.trim(), slug: form.slug.trim(), price_toman: wholeNumber(form.price_toman, 'قیمت', 0),
      max_classes: wholeNumber(form.max_classes, 'تعداد کلاس'), max_students_per_class: wholeNumber(form.max_students_per_class, 'دانش‌آموز در کلاس'),
      duration_months: wholeNumber(form.duration_months, 'مدت اشتراک'), features: form.features.split(/[,،]/).map((value) => value.trim()).filter(Boolean),
    }) }); setForm(empty); onSaved();
  }}>
    <RoomFormField label="نام پکیج" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
    <RoomFormField label="شناسه پکیج" required dir="ltr" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
    <RoomFormField label="قیمت (تومان)" required value={form.price_toman} onChange={(e) => setForm({ ...form, price_toman: e.target.value })} />
    <RoomFormField label="تعداد کلاس پکیج" required value={form.max_classes} onChange={(e) => setForm({ ...form, max_classes: e.target.value })} />
    <RoomFormField label="دانش‌آموز در کلاس" required value={form.max_students_per_class} onChange={(e) => setForm({ ...form, max_students_per_class: e.target.value })} />
    <RoomFormField label="مدت (ماه)" required value={form.duration_months} onChange={(e) => setForm({ ...form, duration_months: e.target.value })} />
    <RoomFormField label="ویژگی‌ها (با ویرگول جدا کنید)" value={form.features} onChange={(e) => setForm({ ...form, features: e.target.value })} />
  </InlineEditor>;
}

export function CapacityForm({ school, onSaved }: { school: School; onSaved: () => void }) {
  const [form, setForm] = useState({ classes: String(school.max_classes_override ?? ''), students: String(school.max_students_override ?? '') });
  return <InlineEditor action="تنظیم ظرفیت" save={async () => {
    await apiFetch(`/api/admin/schools/${school.id}/limit`, { method: 'PUT', body: JSON.stringify({ max_classes_override: form.classes.trim() ? wholeNumber(form.classes, 'تعداد کلاس', 0) : null, max_students_override: form.students.trim() ? wholeNumber(form.students, 'تعداد دانش‌آموز', 0) : null }) }); onSaved();
  }}>
    <RoomFormField label="حداکثر کلاس" value={form.classes} onChange={(e) => setForm({ ...form, classes: e.target.value })} />
    <RoomFormField label="حداکثر دانش‌آموز" value={form.students} onChange={(e) => setForm({ ...form, students: e.target.value })} />
  </InlineEditor>;
}

export function SchoolClassCredentials({ item, onSaved }: { item: SchoolClass; onSaved: (item: SchoolClass) => void }) {
  const [form, setForm] = useState({ name: '', username: item.teacher_username || '', password: '' });
  return <InlineEditor action="تنظیم ورود معلم کلاس" save={async () => {
    const response = await apiFetch<{ class: SchoolClass }>(`/api/school-classes/${item.id}`, { method: 'PUT', body: JSON.stringify({ teacher_name: form.name, teacher_username: form.username, teacher_password: form.password }) });
    setForm({ ...form, password: '' }); onSaved(response.class);
  }}>
    <RoomFormField label="نام معلم این کلاس" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
    <RoomFormField label="نام کاربری معلم این کلاس" required minLength={3} maxLength={60} dir="ltr" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
    <RoomFormField label="رمز معلم این کلاس" required minLength={4} type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
  </InlineEditor>;
}


export function SchoolClassCapacityForm({ item, onSaved }: { item: SchoolClass; onSaved: (item: SchoolClass) => void }) {
  const [capacity, setCapacity] = useState(String(item.max_students));
  const [title, setTitle] = useState(item.title);
  const [slug, setSlug] = useState(item.slug);
  return <InlineEditor action="تغییر ظرفیت شرکت‌کنندگان کلاس" save={async () => {
    const response = await apiFetch<{ class: SchoolClass }>(`/api/school-classes/${item.id}`, { method: 'PUT', body: JSON.stringify({ title: title.trim(), slug: slug.trim(), max_students: wholeNumber(capacity, 'ظرفیت شرکت‌کنندگان کلاس') }) });
    onSaved(response.class);
  }}>
    <RoomFormField label="عنوان کلاس" required value={title} onChange={(event) => setTitle(event.target.value)} />
    <RoomFormField label="شناسه کلاس" required dir="ltr" value={slug} onChange={(event) => setSlug(event.target.value)} />
    <RoomFormField label="ظرفیت شرکت‌کنندگان کلاس" required value={capacity} onChange={(event) => setCapacity(event.target.value)} />
  </InlineEditor>;
}


export function SchoolEditForm({ school, onSaved }: { school: School; onSaved: (school: School) => void }) {
  const [form, setForm] = useState({ name: school.name, slug: school.slug, classes: String(school.max_classes_override ?? ''), students: String(school.max_students_override ?? ''), managerName: school.manager_name || '', managerLogin: school.manager_login || '', password: '', expiry: school.package_expires_at || '' });
  return <InlineEditor action="ویرایش مدرسه و ورود مدیر" save={async () => {
    const response = await apiFetch<{ school: School }>(`/api/schools/${school.id}`, { method: 'PUT', body: JSON.stringify({ name: form.name.trim(), slug: form.slug.trim(), max_classes_override: wholeNumber(form.classes, 'تعداد کلاس مجاز'), max_students_override: wholeNumber(form.students, 'ظرفیت کل دانش‌آموزان'), manager_name: form.managerName.trim(), manager_login: form.managerLogin.trim(), manager_password: form.password, package_expires_at: form.expiry || null }) });
    setForm({ ...form, password: '' }); onSaved(response.school);
  }}>
    <RoomFormField label="نام مدرسه" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
    <RoomFormField label="شناسه مدرسه" required dir="ltr" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
    <RoomFormField label="تعداد کلاس مجاز" required value={form.classes} onChange={(e) => setForm({ ...form, classes: e.target.value })} />
    <RoomFormField label="ظرفیت کل دانش‌آموزان مدرسه" required value={form.students} onChange={(e) => setForm({ ...form, students: e.target.value })} />
    <RoomFormField label="نام مدیر مدرسه" required value={form.managerName} onChange={(e) => setForm({ ...form, managerName: e.target.value })} />
    <RoomFormField label="نام کاربری مدیر" required dir="ltr" autoComplete="off" value={form.managerLogin} onChange={(e) => setForm({ ...form, managerLogin: e.target.value })} />
    <RoomFormField label="اعتبار مدرسه تا (اختیاری)" type="date" value={form.expiry} onChange={(e) => setForm({ ...form, expiry: e.target.value })} />
    <RoomFormField label="رمز جدید مدیر (اختیاری)" minLength={4} type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
    <p className="col-span-full text-xs text-amber-600">خالی گذاشتن رمز یعنی حفظ رمز قبلی. برای رمز فراموش‌شده رمز جدید تعیین کنید. بعد از ویرایش، لینک تازه را به مدیر بدهید؛ بدون رمز جدید، لینک را با رمز فعلی دوباره آماده کنید. در حالت بدون سرور، اطلاعات دستگاه‌های دیگر خودکار به‌روز نمی‌شود.</p>
  </InlineEditor>;
}
