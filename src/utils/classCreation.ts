export interface StandaloneClassDraft {
  title: string;
  slug: string;
  teacher_id: string;
  teacher_password: string;
  student_count: string;
}

interface ClassTeacher {
  id: number;
  name: string;
  email: string;
  role: string;
}

export function buildStandaloneClassPayload(draft: StandaloneClassDraft, teachers: ClassTeacher[]) {
  const teacher = teachers.find((item) => item.role === 'operator' && String(item.id) === draft.teacher_id);
  if (!draft.title.trim()) throw new Error('عنوان کلاس را وارد کنید.');
  if (!teacher) throw new Error('یک معلم انتخاب کنید. اگر فهرست خالی است، ابتدا حساب معلم بسازید.');
  if (teacher.email.trim().length < 3) throw new Error('نام کاربری معلم معتبر نیست.');
  if (draft.teacher_password.length < 4) throw new Error('رمز ورود معلم به کلاس باید حداقل ۴ کاراکتر باشد.');
  const count = draft.student_count.trim()
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
  if (!/^\d+$/.test(count) || !Number.isSafeInteger(Number(count)) || Number(count) < 1) {
    throw new Error('تعداد دانش‌آموز را به صورت عدد صحیح بزرگ‌تر از صفر وارد کنید.');
  }
  return {
    title: draft.title.trim(),
    slug: draft.slug.trim(),
    teacher_username: teacher.email.trim(),
    teacher_name: teacher.name,
    teacher_password: draft.teacher_password,
    student_count: Number(count),
    max_cameras: 4,
    room_type: 'class' as const,
  };
}
