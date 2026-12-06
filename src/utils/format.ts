const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function toFaDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
}

export function formatToman(amount: number): string {
  if (!amount) return 'رایگان';
  return `${new Intl.NumberFormat('fa-IR').format(Math.round(amount))} تومان`;
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat('fa-IR').format(n);
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '۰ بایت';
  if (bytes < 1024) return `${toFaDigits(bytes)} بایت`;
  if (bytes < 1024 * 1024) return `${toFaDigits((bytes / 1024).toFixed(1))} کیلوبایت`;
  return `${toFaDigits((bytes / (1024 * 1024)).toFixed(2))} مگابایت`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const pad = (v: number) => String(v).padStart(2, '0');
  if (h > 0) return toFaDigits(`${pad(h)}:${pad(m)}:${pad(rem)}`);
  return toFaDigits(`${pad(m)}:${pad(rem)}`);
}

export function formatDateFa(iso?: string): string {
  if (!iso) return '—';
  try {
    const normalized = iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z';
    const d = new Date(normalized);
    if (Number.isNaN(d.getTime())) return toFaDigits(iso);
    return new Intl.DateTimeFormat('fa-IR', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return toFaDigits(iso);
  }
}

export function formatTimeFa(iso?: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit' }).format(d);
  } catch {
    return '';
  }
}

export function roleLabel(role: string): string {
  const map: Record<string, string> = {
    admin: 'مدیر سیستم',
    host: 'برگزارکننده',
    operator: 'اپراتور / مدرس',
    presenter: 'ارائه‌دهنده',
    participant: 'کاربر عادی',
    student: 'دانش‌آموز / کاربر',
    guest: 'میهمان',
  };
  return map[role] || role;
}

export function roomTypeLabel(t: string): string {
  if (t === 'webinar') return 'وبینار';
  if (t === 'video_conference') return 'ویدئو کنفرانس';
  return 'کلاس آنلاین';
}
