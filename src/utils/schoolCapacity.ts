interface SchoolLimits {
  max_classes_override: number | null;
  max_students_override: number | null;
}
interface ClassAllocation { id: number; school_id: number; max_students: number; status: string }

/** School totals are independent of subscription/package display metadata. */
export function schoolLimits(school: SchoolLimits, fallback?: { max_classes: number; max_students_per_class: number } | null) {
  return {
    classes: school.max_classes_override ?? fallback?.max_classes ?? 0,
    students: school.max_students_override ?? fallback?.max_students_per_class ?? 0,
  };
}

export function validateClassAllocation(limits: { classes: number; students: number }, classes: ClassAllocation[], schoolId: number, capacity: number, excludeId?: number, active = true) {
  if (!Number.isSafeInteger(capacity) || capacity < 1) throw new Error('ظرفیت شرکت‌کنندگان کلاس باید عدد صحیح و حداقل ۱ باشد.');
  if (!active) return;
  const others = classes.filter((item) => item.school_id === schoolId && item.status === 'active' && item.id !== excludeId);
  if (others.length + 1 > limits.classes) throw new Error(`سقف تعداد کلاس‌های مدرسه (${limits.classes}) تکمیل شده است.`);
  const allocated = others.reduce((sum, item) => sum + Number(item.max_students || 0), 0);
  if (allocated + capacity > limits.students) throw new Error(`ظرفیت کل دانش‌آموزان مدرسه ${limits.students} نفر است؛ ${allocated} ظرفیت به کلاس‌های دیگر اختصاص یافته و ${Math.max(0, limits.students - allocated)} ظرفیت باقی مانده است.`);
}

export function studentCapacityFull(capacity: number | undefined, participants: { socketId: string; role: string }[], incomingId?: string): boolean {
  return Number.isSafeInteger(capacity) && capacity! > 0 &&
    participants.filter((item) => item.socketId !== incomingId && item.role !== 'host' && item.role !== 'operator').length >= capacity!;
}
