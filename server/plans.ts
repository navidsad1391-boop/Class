export interface PlanDurationPrice {
  months: 1 | 3 | 6 | 12;
  label: string;
  discountPercent: number;
  originalPrice: number;
  finalPrice: number;
}

export interface MonthlyPlan {
  id: string;
  category: 'online_class';
  subtype: 'monthly';
  name: string;
  users: number;
  maxCameras: number;
  maxRooms: number;
  durations: PlanDurationPrice[];
  features: string[];
  popular?: boolean;
}

export interface DailyPlan {
  id: string;
  category: 'online_class';
  subtype: 'daily' | 'video_conference';
  name: string;
  users: number;
  maxCameras: number;
  validityHours: number;
  price: number;
  features: string[];
  popular?: boolean;
}

export interface AddonPlan {
  id: string;
  category: 'recording' | 'addons' | 'exam';
  name: string;
  subtitle: string;
  price: number;
  periodLabel: string;
  quotaLabel?: string;
  quotaHours?: number;
  addonKey?: 'custom_domain' | 'iframe' | 'whitelabel' | 'bundle' | 'recording' | 'exam';
  features: string[];
  popular?: boolean;
}

const MONTHLY_BASE: Array<[number, number]> = [
  [5, 275000],
  [10, 400000],
  [20, 650000],
  [30, 1000000],
  [40, 1350000],
  [50, 1500000],
  [100, 2800000],
  [150, 4150000],
  [200, 5200000],
  [250, 6400000],
  [300, 7700000],
  [400, 9700000],
  [500, 14600000],
  [750, 18700000],
  [1000, 24000000],
  [1500, 35000000],
  [2000, 46000000],
  [3000, 72000000],
  [4000, 105000000],
  [5000, 140000000],
];

const DURATION_CONFIG: Array<{ months: 1 | 3 | 6 | 12; label: string; discountPercent: number }> = [
  { months: 1, label: 'یک ماهه', discountPercent: 0 },
  { months: 3, label: 'سه ماهه', discountPercent: 5 },
  { months: 6, label: 'شش ماهه', discountPercent: 10 },
  { months: 12, label: 'دوازده ماهه', discountPercent: 15 },
];

export const MONTHLY_PLANS: MonthlyPlan[] = MONTHLY_BASE.map(([users, base]) => ({
  id: `edu-monthly-${users}`,
  category: 'online_class',
  subtype: 'monthly',
  name: `ماهانه ${users} کاربره`,
  users,
  maxCameras: 4,
  maxRooms: 500,
  popular: users === 50 || users === 100,
  durations: DURATION_CONFIG.map((d) => {
    const originalPrice = base * d.months;
    const finalPrice = Math.round(originalPrice * (1 - d.discountPercent / 100));
    return {
      months: d.months,
      label: d.label,
      discountPercent: d.discountPercent,
      originalPrice,
      finalPrice,
    };
  }),
  features: [
    'تا ۴ دوربین همزمان در هر اتاق',
    'برگزاری کلاس ۲۴ ساعته بدون محدودیت جلسه',
    'امکان ساخت تا ۵۰۰ اتاق مجزا',
    'محاسبه صرفاً بر اساس کاربران آنلاین همزمان',
    'وایت‌برد ساده و جادویی، اسلاید، PDF و اشتراک دسکتاپ',
  ],
}));

const DAILY_BASE: Array<[number, number]> = [
  [20, 120000],
  [50, 240000],
  [100, 420000],
  [200, 780000],
  [300, 1100000],
  [500, 1850000],
  [1000, 3200000],
  [2000, 5900000],
];

export const DAILY_PLANS: DailyPlan[] = DAILY_BASE.map(([users, price]) => ({
  id: `edu-daily-${users}`,
  category: 'online_class',
  subtype: 'daily',
  name: `روزانه ${users} کاربره`,
  users,
  maxCameras: 4,
  validityHours: 24,
  price,
  popular: users === 100,
  features: [
    'اعتبار ۲۴ ساعته از لحظه خرید',
    'تا ۴ دوربین همزمان در هر اتاق',
    'مناسب وبینارها، همایش‌ها و جلسات تک‌روزه',
    'چت، پرسش‌وپاسخ، نظرسنجی و ارسال فایل',
  ],
}));

const VC_BASE: Array<[number, number, number]> = [
  [10, 10, 290000],
  [20, 20, 520000],
  [30, 30, 760000],
  [50, 50, 1250000],
  [100, 20, 1100000],
  [100, 50, 1890000],
];

export const VIDEO_CONFERENCE_PLANS: DailyPlan[] = VC_BASE.map(([users, cams, price]) => ({
  id: `vc-${users}-${cams}cam`,
  category: 'online_class',
  subtype: 'video_conference',
  name: `ویدئو کنفرانس ${users} کاربره (${cams} دوربین)`,
  users,
  maxCameras: cams,
  validityHours: 24,
  price,
  popular: cams === 20 && users === 20,
  features: [
    `تا ${cams} دوربین همزمان فعال در اتاق`,
    'اعتبار ۲۴ ساعته از لحظه فعال‌سازی',
    'نمای گالری هوشمند برای جلسات هیئت‌مدیره و تیم‌ها',
    'کیفیت HD صدا و تصویر بدون قطعی',
  ],
}));

export const RECORDING_PLANS: AddonPlan[] = [
  {
    id: 'rec-20h',
    category: 'recording',
    name: 'بسته ضبط ابری ۲۰ ساعته',
    subtitle: 'کیفیت استاندارد 720p روی سرور ابری',
    price: 380000,
    periodLabel: 'ماهانه',
    quotaLabel: '۲۰ ساعت ذخیره ابری',
    quotaHours: 20,
    addonKey: 'recording',
    features: [
      'ضبط با کیفیت 720p بدون وابستگی به اینترنت کاربر',
      'دانلود ویدیو کامل و فایل صوتی به‌صورت جداگانه',
      'لینک اشتراک‌گذاری مستقیم برای شرکت‌کنندگان',
      'قابل کنترل توسط برگزارکننده و اپراتورها',
    ],
  },
  {
    id: 'rec-60h',
    category: 'recording',
    name: 'بسته ضبط ابری ۶۰ ساعته',
    subtitle: 'محبوب آموزشگاه‌ها و مدارس',
    price: 920000,
    periodLabel: 'ماهانه',
    quotaLabel: '۶۰ ساعت ذخیره ابری',
    quotaHours: 60,
    addonKey: 'recording',
    popular: true,
    features: [
      'ضبط همزمان چند اتاق بدون افت کیفیت',
      'خروجی 720p + ترک صوتی مستقل',
      'آرشیو ابری امن با قابلیت فعال/غیرفعال‌سازی هر اتاق',
      'قابل استفاده از موبایل، تبلت و دسکتاپ',
    ],
  },
  {
    id: 'rec-200h',
    category: 'recording',
    name: 'بسته ضبط ابری ۲۰۰ ساعته',
    subtitle: 'ویژه دانشگاه‌ها و سازمان‌های بزرگ',
    price: 2450000,
    periodLabel: 'ماهانه',
    quotaLabel: '۲۰۰ ساعت ذخیره ابری',
    quotaHours: 200,
    addonKey: 'recording',
    features: [
      'ظرفیت ۲۰۰ ساعت ضبط ابری 720p',
      'پهنای باند دانلود پرسرعت داخلی',
      'دانلود جداگانه صدا و تصویر و مدیریت لینک عمومی',
      'پشتیبان‌گیری خودکار ابری',
    ],
  },
];

export const ADDON_PLANS: AddonPlan[] = [
  {
    id: 'addon-iframe',
    category: 'addons',
    name: 'بسته یکپارچه‌سازی iFrame',
    subtitle: 'جاسازی مستقیم کلاس در سایت و LMS شما',
    price: 450000,
    periodLabel: 'ماهانه',
    addonKey: 'iframe',
    features: [
      'نمایش اتاق کلاس درون وب‌سایت خودتان',
      'تنظیم دلخواه ابعاد و حالت تمام‌صفحه',
      'پشتیبانی از ورود خودکار (SSO / Token)',
      'سازگار با مودل، وردپرس و پنل‌های اختصاصی',
    ],
  },
  {
    id: 'addon-domain',
    category: 'addons',
    name: 'بسته دامنه اختصاصی + SSL',
    subtitle: 'اجرا روی دامنه رسمی سازمان شما',
    price: 650000,
    periodLabel: 'ماهانه',
    addonKey: 'custom_domain',
    features: [
      'اتصال دامنه دلخواه (مثل class.yourorg.ir)',
      'صدور و تمدید خودکار گواهی SSL',
      'راهنمای تنظیم رکوردهای DNS (A / CNAME / TXT)',
      'حذف آدرس پیش‌فرض پلتفرم',
    ],
  },
  {
    id: 'addon-whitelabel',
    category: 'addons',
    name: 'بسته برندینگ و White-Label',
    subtitle: 'لوگو، رنگ‌ها و هویت بصری کاملاً اختصاصی',
    price: 890000,
    periodLabel: 'ماهانه',
    addonKey: 'whitelabel',
    features: [
      'تغییر نام برند، لوگو و فاوآیکون در سراسر پلتفرم',
      'انتخاب رنگ اصلی و تم سازمانی',
      'سفارشی‌سازی هدر فاکتورها و صفحه ورود',
      'تغییر اطلاعات تماس و ساعات پشتیبانی',
    ],
  },
  {
    id: 'addon-bundle',
    category: 'addons',
    name: 'پکیج کامل برندینگ سازمانی',
    subtitle: 'دامنه اختصاصی + آی‌فریم + White-Label',
    price: 1590000,
    periodLabel: 'ماهانه',
    addonKey: 'bundle',
    popular: true,
    features: [
      'شامل هر سه بسته با ۲۰٪ تخفیف تجمیعی',
      'دسترسی به کلیدهای API خصوصی',
      'پشتیبانی فنی اولویت‌دار',
      'امکان درخواست لیست سفید IP سازمانی',
    ],
  },
];

export const EXAM_PLANS: AddonPlan[] = [
  {
    id: 'exam-basic',
    category: 'exam',
    name: 'سرویس آزمون پایه (تا ۲۰۰ آزمون‌دهنده)',
    subtitle: 'مناسب مدارس و اساتید مستقل',
    price: 320000,
    periodLabel: 'ماهانه',
    quotaLabel: 'تا ۲۰۰ شرکت‌کننده در ماه',
    addonKey: 'exam',
    features: [
      'سوالات تستی، صحیح/غلط و تشریحی',
      'تصحیح خودکار و کارنامه آنی',
      'تایمر معکوس و تصادفی‌سازی سوالات',
      'خروجی و چاپ کارنامه دانش‌آموز',
    ],
  },
  {
    id: 'exam-pro',
    category: 'exam',
    name: 'سرویس آزمون حرفه‌ای (تا ۱۰۰۰ آزمون‌دهنده)',
    subtitle: 'مناسب آموزشگاه‌ها و کنکور آزمایشی',
    price: 890000,
    periodLabel: 'ماهانه',
    quotaLabel: 'تا ۱۰۰۰ شرکت‌کننده در ماه',
    addonKey: 'exam',
    popular: true,
    features: [
      'آزمون‌های نامحدود با بارم‌بندی دقیق',
      'پانل تصحیح سوالات تشریحی برای مدرسان',
      'اتصال مستقیم آزمون به کلاس و دوره آموزشی',
      'گزارش تحلیلی میانگین و توزیع نمرات',
    ],
  },
  {
    id: 'exam-enterprise',
    category: 'exam',
    name: 'سرویس آزمون سازمانی (نامحدود)',
    subtitle: 'ویژه دانشگاه‌ها و آزمون‌های استخدامی',
    price: 2200000,
    periodLabel: 'ماهانه',
    quotaLabel: 'شرکت‌کننده نامحدود',
    addonKey: 'exam',
    features: [
      'ظرفیت نامحدود آزمون همزمان',
      'یکپارچه‌سازی با API و خروجی جامع',
      'بانک سوال و مدیریت دسترسی اپراتورها',
      'پشتیبانی اختصاصی در روز برگزاری آزمون',
    ],
  },
];

export const ALL_CATALOG = {
  monthly: MONTHLY_PLANS,
  daily: DAILY_PLANS,
  videoConference: VIDEO_CONFERENCE_PLANS,
  recording: RECORDING_PLANS,
  addons: ADDON_PLANS,
  exam: EXAM_PLANS,
};

export function findPlanForCheckout(planId: string, durationMonths: number = 1) {
  const m = MONTHLY_PLANS.find((p) => p.id === planId);
  if (m) {
    const dur = m.durations.find((d) => d.months === durationMonths) || m.durations[0];
    return {
      id: m.id,
      type: 'monthly' as const,
      title: `${m.name} (${dur.label})`,
      unitPrice: dur.finalPrice,
      originalPrice: dur.originalPrice,
      users: m.users,
      maxCameras: m.maxCameras,
      durationDays: dur.months * 30,
      quotaHours: 0,
      addonKey: undefined,
    };
  }
  const d = [...DAILY_PLANS, ...VIDEO_CONFERENCE_PLANS].find((p) => p.id === planId);
  if (d) {
    return {
      id: d.id,
      type: d.subtype,
      title: `${d.name} (۲۴ ساعته)`,
      unitPrice: d.price,
      originalPrice: d.price,
      users: d.users,
      maxCameras: d.maxCameras,
      durationDays: 1,
      quotaHours: 0,
      addonKey: undefined,
    };
  }
  const a = [...RECORDING_PLANS, ...ADDON_PLANS, ...EXAM_PLANS].find((p) => p.id === planId);
  if (a) {
    return {
      id: a.id,
      type: a.category,
      title: a.name,
      unitPrice: a.price,
      originalPrice: a.price,
      users: 0,
      maxCameras: 0,
      durationDays: 30,
      quotaHours: a.quotaHours || 0,
      addonKey: a.addonKey,
    };
  }
  return null;
}
