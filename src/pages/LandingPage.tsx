import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Video,
  Cloud,
  Layers,
  ClipboardCheck,
  Check,
  Shield,
  Globe,
  Palette,
  Code2,
  Server,
  KeyRound,
  Workflow,
  Headphones,
  Search,
  Sparkles,
  Phone,
  ArrowDown,
  Radio,
  Users,
  MessageSquare,
  PenTool,
  Disc,
  CheckCircle2,
  Building2,
  GraduationCap,
  Landmark,
  Cpu,
  Briefcase,
  ShieldCheck,
  User as UserIcon,
  Lock,
  Eye,
  EyeOff,
  LayoutDashboard,
  Plus,
  Copy,
  Download,
  RefreshCw,
  ExternalLink,
  Share2,
} from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { SupportWidget } from '../components/SupportWidget';
import { CheckoutModal } from '../components/CheckoutModal';
import { useBranding } from '../context/BrandingContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiFetch, assetUrl, buildAppUrl, buildRoomSharePath, buildRoomShareUrl, IS_STATIC_MODE } from '../utils/api';
import { formatToman, roleLabel, roomTypeLabel, toFaDigits } from '../utils/format';
import type { CheckoutSelection, Room } from '../types';

interface CatalogData {
  monthly: Array<{
    id: string;
    name: string;
    users: number;
    maxCameras: number;
    popular?: boolean;
    durations: Array<{ months: number; label: string; discountPercent: number; originalPrice: number; finalPrice: number }>;
  }>;
  daily: Array<{ id: string; name: string; users: number; maxCameras: number; price: number; popular?: boolean; features: string[] }>;
  videoConference: Array<{ id: string; name: string; users: number; maxCameras: number; price: number; popular?: boolean; features: string[] }>;
  recording: Array<{ id: string; name: string; subtitle: string; price: number; periodLabel: string; quotaLabel?: string; popular?: boolean; features: string[] }>;
  addons: Array<{ id: string; name: string; subtitle: string; price: number; periodLabel: string; popular?: boolean; features: string[] }>;
  exam: Array<{ id: string; name: string; subtitle: string; price: number; periodLabel: string; quotaLabel?: string; popular?: boolean; features: string[] }>;
}

const HERO_SLIDES = [
  {
    badge: 'کلاس آنلاین',
    title: 'پلتفرم بومی و ایرانی برگزاری کلاس آنلاین، وبینار و جلسات سازمانی',
    desc: 'تجربه‌ای پایدار، باکیفیت و تعاملی برای آموزش، همکاری و برگزاری رویدادهای آنلاین بدون نیاز به نصب هیچ نرم‌افزاری بسازید.',
    image: assetUrl('images/hero-network.jpg'),
    ctaPrimary: { label: 'شروع کنید', to: '/auth' },
    ctaSecondary: { label: 'تجربه اتاق زنده', to: '/room/cyber-security' },
  },
  {
    badge: 'وبینار و رویدادهای بزرگ',
    title: 'زیرساخت اختصاصی برای رویدادها با هزاران شرکت‌کننده همزمان',
    desc: 'از کلاس‌های ۵ نفره تا همایش‌های چند هزار نفره با ظرفیت قابل ارتقا، چت، نظرسنجی زنده، پرسش‌وپاسخ و گزارش حضور و غیاب.',
    image: assetUrl('images/hero-webinar.jpg'),
    ctaPrimary: { label: 'مشاهده تعرفه‌ها', to: '#pricing' },
    ctaSecondary: { label: 'مشاوره برای سازمان‌ها', to: '/contact' },
  },
  {
    badge: 'ضبط ابری ۷۲۰p',
    title: 'ضبط هوشمند جلسات روی سرور ابری با دانلود جداگانه صدا و تصویر',
    desc: 'بدون وابستگی به سرعت اینترنت کاربران؛ ویدیوهای خود را با کیفیت استاندارد 720p و ترک صوتی مستقل ذخیره و با یک لینک به اشتراک بگذارید.',
    image: assetUrl('images/national-infra.jpg'),
    ctaPrimary: { label: 'ورود به آرشیو ابری', to: '/dashboard/recordings' },
    ctaSecondary: { label: 'خدمات و قابلیت‌ها', to: '/services' },
  },
  {
    badge: 'فضای کار یکپارچه و آزمون',
    title: 'کلاس زنده، دوره‌ها، آزمون آنلاین، شبکه اجتماعی و تسک‌بورد در یک جا',
    desc: 'به‌جای پراکنده شدن میان ابزارهای مختلف، تمام چرخه آموزش و مدیریت تیم خود را در یک پنل یکپارچه و قابل شخصی‌سازی (White-Label) مدیریت کنید.',
    image: assetUrl('images/hero-network.jpg'),
    ctaPrimary: { label: 'ورود به پنل مدیریت', to: '/dashboard' },
    ctaSecondary: { label: 'امکانات سازمانی', to: '/dashboard/enterprise' },
  },
];

const HOTSPOTS_DATA = {
  live: [
    { id: 1, title: 'تصویر زنده مدرس', desc: 'تصویر واضح مدرس در کادر برجسته بالای اتاق با پشتیبانی از دوربین واقعی و اشتراک صدا تا کلاس حس حضور واقعی داشته باشد.', x: '84%', y: '22%' },
    { id: 2, title: 'چند تصویر همزمان', desc: 'پخش تا ۴ ویدیوی همزمان در پلن‌های آموزشی و ۱۰ تا ۵۰ دوربین همزمان در سرویس ویدئو کنفرانس (بدون احتساب اسلاید آپلودی).', x: '84%', y: '56%' },
    { id: 3, title: 'تخته و اسلاید', desc: 'وایت‌برد ساده و تخته جادویی (نوشتن روی اسلاید و PDF)، نشانگر لیزری، اشکال هندسی و پخش فایل صوتی/ویدیویی همگام.', x: '44%', y: '44%' },
    { id: 4, title: 'کاربران و چت', desc: 'لیست اعضای آنلاین با نقش‌های مجزا، بالا بردن دست، چت عمومی و خصوصی، ارسال فایل/عکس، پرسش‌وپاسخ و نظرسنجی زنده.', x: '13%', y: '46%' },
    { id: 5, title: 'ضبط، اشتراک و ابزار', desc: 'شروع ضبط ابری 720p (ویژه برگزارکننده و اپراتور)، اشتراک دسکتاپ، واکنش‌های ایموجی، قفل چت و دانلود حضور و غیاب.', x: '45%', y: '86%' },
  ],
  social: [
    { id: 1, title: 'گروه‌های درسی و تیمی', desc: 'ساخت گروه‌های اختصاصی برای هر دوره یا دپارتمان سازمانی و نگهداری ارتباط مستمر خارج از ساعت کلاس.', x: '83%', y: '35%' },
    { id: 2, title: 'اطلاعیه‌های پین‌شده', desc: 'سنجاق کردن سرمشق‌ها، لینک جلسات، اسلایدها و قوانین کلاس در بالای فید گروه.', x: '45%', y: '24%' },
    { id: 3, title: 'ارسال پست، فایل و دیدگاه', desc: 'تعامل مستقیم مدرس و شرکت‌کنندگان با امکان لایک، کامنت و پیوست فایل و تصویر.', x: '45%', y: '62%' },
  ],
  tasks: [
    { id: 1, title: 'ستون‌های کانبان', desc: 'سازمان‌دهی شفاف کارها در ۴ وضعیت: انجام نشده، در حال انجام، در حال بررسی و تکمیل شده.', x: '75%', y: '30%' },
    { id: 2, title: 'اولویت و چک‌لیست', desc: 'تعیین سطح اولویت (فوری تا عادی)، مسئول انجام، تاریخ سررسید، برچسب‌ها و چک‌لیست زیروظایف.', x: '48%', y: '55%' },
    { id: 3, title: 'جابه‌جایی سریع کارت‌ها', desc: 'انتقال آسان تسک‌ها بین ستون‌ها با کشیدن و رها کردن (Drag & Drop) یا دکمه‌های سریع.', x: '20%', y: '48%' },
  ],
};

const FAQ_CATEGORIES = [
  {
    id: 'edu',
    label: 'آموزش آنلاین',
    emoji: '🎓',
    items: [
      { q: 'این پلتفرم چیست؟', a: 'یک بستر بومی برگزاری رویدادهای آنلاین است که امکان برگزاری کلاس‌های آموزشی آنلاین، وبینار، جلسات وب‌کنفرانس، دورکاری برای سازمان‌ها و استریم را همراه با تبادل صدا و تصویر، چت، اشتراک‌گذاری دسکتاپ، مدیریت فایل‌ها، وایت‌برد و ضبط ابری در اختیار شما قرار می‌دهد.' },
      { q: 'آیا نسخه فارسی یک محصول خارجی است؟', a: 'خیر. کاملاً بومی و اختصاصی با رابط کاربری راست‌به‌چپ (RTL) و فونت داخلی Vazirmatn پیاده‌سازی شده است تا بدون وابستگی به فونت‌ها یا سرویس‌های خارجی عمل کند.' },
      { q: 'آیا برای استفاده نیاز به نصب نرم‌افزار است؟', a: 'خیر. تمام امکانات تحت وب و مستقیماً درون مرورگر (موبایل، تبلت، لپ‌تاپ و دسکتاپ) اجرا می‌شوند و نیازی به نصب نرم‌افزار نیست.' },
      { q: 'آیا می‌توان کلاس‌های حضوری را به صورت آنلاین هم ارائه کرد؟', a: 'بله؛ در کلاس‌های حضوری نیز با نصب میکروفون و وبکم می‌توان امکان حضور دوطرفه کارآموزان آنلاین را فراهم نمود.' },
      { q: 'آیا امکان پرسش و پاسخ بین مدرس و شرکت‌کنندگان وجود دارد؟', a: 'بله؛ ارتباط می‌تواند کاملاً دوطرفه (صوتی/تصویری) باشد و علاوه‌بر چت عمومی و خصوصی، بخش مجزای پرسش‌وپاسخ (Q&A)، نظرسنجی زنده و ارسال فایل و عکس نیز فعال است.' },
      { q: 'آیا می‌توان چند کلاس آنلاین را به‌صورت همزمان برگزار کرد؟', a: 'بله؛ در پنل کاربری تا ۵۰۰ اتاق مجازی مجزا قابل ایجاد است و مجموع کاربران آنلاین همزمان در همه اتاق‌ها تا سقف ظرفیت سرویس شما پشتیبانی می‌شود.' },
      { q: 'آیا با اینترنت منازل هم می‌توان در کلاس شرکت کرد؟', a: 'بله؛ با اینترنت خانگی ADSL، فیبر نوری یا اینترنت همراه 4G/5G به‌راحتی قابل استفاده است. اتصالات بسیار ناپایدار مثل GPRS یا Wimax قدیمی توصیه نمی‌شوند.' },
      { q: 'برای شرکت در یک کلاس آنلاین چه تجهیزاتی لازم است؟', a: 'یک دستگاه رایانه، لپ‌تاپ، تبلت یا گوشی هوشمند متصل به اینترنت پایدار و یک مرورگر به‌روز کافی است.' },
      { q: 'چه کسانی می‌توانند در دوره‌های آموزش آنلاین شرکت کنند؟', a: 'تمامی افرادی که به اینترنت مناسب دسترسی دارند بدون محدودیت مکانی از داخل یا خارج کشور می‌توانند وارد کلاس شوند.' },
      { q: 'حداکثر چند نفر می‌توانند در یک کلاس آنلاین شرکت کنند؟', a: 'محدودیت نرم‌افزاری ثابتی وجود ندارد و متناسب با پلن تهیه شده (از ۵ کاربر تا ۵۰۰۰ کاربر و بیشتر در حالت سازمانی) می‌توانید کلاس و وبینار برگزار کنید.' },
      { q: 'آیا مدرس باید در محل شرکت یا آموزشگاه حضور داشته باشد؟', a: 'خیر؛ مدرس می‌تواند از هر نقطه با دسترسی به اینترنت وارد اتاق شود و تدریس را مدیریت کند.' },
    ],
  },
  {
    id: 'pricing',
    label: 'تعرفه‌های خدمات',
    emoji: '💳',
    items: [
      { q: 'آیا سرویس‌ها رایگان هستند؟', a: 'سرویس‌های سازمانی و آموزشی به‌صورت اشتراکی ارائه می‌شوند و دارای ضمانت بازگشت وجه هستند. در این نسخه می‌توانید فرآیند خرید، کد تخفیف و اتاق‌های نمونه را به‌صورت کامل آزمایش کنید.' },
      { q: 'تعرفه‌های سایت را از کدام قسمت می‌توان مشاهده کرد؟', a: 'در همین صفحه بخش «انتخاب سرویس» تمامی تعرفه‌های ماهانه (۵ تا ۵۰۰۰ کاربره)، روزانه، ویدئو کنفرانس، ضبط ابری، بسته‌های جانبی و سرویس آزمون قابل مقایسه و خرید است.' },
      { q: 'چه سرویسی برای ما مناسب است؟', a: 'برآورد کنید حداکثر چند کاربر به‌طور همزمان آنلاین خواهند بود. مثلاً برای ۵۰ کاربر آنلاین همزمان و تا ۴ ویدیوی فعال، سرویس آموزشی ۵۰ کاربره بهترین انتخاب است.' },
      { q: 'تفاوت سرویس روزانه، ماهانه و ویدئو کنفرانس چیست؟', a: 'سرویس ماهانه در دوره‌های ۱، ۳، ۶ و ۱۲ ماهه (با تخفیف پلکانی تا ۱۵٪) ارائه می‌شود. سرویس روزانه و ویدئو کنفرانس ۲۴ ساعت اعتبار دارند. در سرویس‌های آموزشی حداکثر ۴ دوربین همزمان در هر اتاق و در سرویس ویدئو کنفرانس ۱۰، ۲۰، ۳۰ یا ۵۰ دوربین همزمان فعال می‌شود.' },
      { q: 'ویدئو همزمان چه مفهومی دارد؟', a: 'مجموع وبکم‌ها و اشتراک دسکتاپ فعال در یک اتاق است (مثلاً ۱ اشتراک صفحه + ۳ وبکم = ۴ ویدیو). پخش اسلاید، PDF یا فایل صوتی/ویدیویی آپلودشده در برنامه جزو سقف ویدیوی همزمان محسوب نمی‌شود.' },
      { q: 'آیا کاربران ثبت‌نام‌شده غیرآنلاین از ظرفیت کم می‌شوند؟', a: 'خیر؛ می‌توانید ۱۰۰ کاربر را در یک اتاق ثبت کنید، اما اگر فقط ۲۰ نفر همزمان آنلاین باشند، فقط همان ۲۰ کاربر محاسبه می‌شوند.' },
      { q: 'تهیه بسته‌های جانبی به چه صورتی است؟', a: 'کاملاً اختیاری است و در مراحل خرید یا از تب «بسته‌های کلاس آنلاین» می‌توانید آی‌فریم، دامنه اختصاصی، شخصی‌سازی برند (White-Label) و ضبط ابری را اضافه کنید.' },
    ],
  },
  {
    id: 'recording',
    label: 'ضبط ابری',
    emoji: '☁️',
    items: [
      { q: 'آیا امکان ضبط جلسات وجود دارد؟', a: 'بله؛ هم ضبط ابری (ذخیره روی سرور و مدیریت از پنل با لینک دانلود و اشتراک‌گذاری) و هم ضبط سمت کاربر پشتیبانی می‌شود.' },
      { q: 'آیا کیفیت اینترنت کاربر روی ضبط ابری اثر می‌گذارد؟', a: 'خیر؛ در معماری ضبط ابری، خروجی با کیفیت استاندارد 720p ذخیره می‌شود و افت سرعت شرکت‌کنندگان بر فایل نهایی تأثیری ندارد.' },
      { q: 'ویدیوها با چه کیفیتی ذخیره می‌شوند؟', a: 'ویدیوهای ضبط ابری با وضوح استاندارد 720p (1280×720) و همراه با امکان دانلود جداگانه فایل صوتی ذخیره می‌شوند.' },
      { q: 'آیا با گوشی موبایل نیز می‌توان ضبط ابری را کنترل کرد؟', a: 'بله؛ برگزارکننده و اپراتورها از طریق موبایل، تبلت، لپ‌تاپ و کامپیوتر می‌توانند ضبط را شروع و متوقف کنند.' },
      { q: 'ضبط سمت کاربر چه محدودیتی دارد؟', a: 'در ضبط سمت کاربر امکان ضبط صدا، تصویر، صفحه‌نمایش و تخته جادویی وجود دارد و تخته ساده به‌تنهایی جدا ضبط نمی‌شود.' },
      { q: 'آیا ضبط ابری دارای محدودیت است؟', a: 'میزان ذخیره بر اساس ساعت بسته ضبط ابری خریداری‌شده (۲۰، ۶۰ یا ۲۰۰ ساعته) تعیین می‌شود و بدون محدودیت دفعات قابل استفاده است.' },
      { q: 'کاربران چگونه به فایل‌های ضبط‌شده دسترسی دارند؟', a: 'برگزارکننده از بخش «ضبط ابری» در پنل کاربری، لینک اشتراک‌گذاری عمومی را کپی کرده و در اختیار کاربران قرار می‌دهد.' },
      { q: 'آیا همه کاربران داخل اتاق به ضبط دسترسی دارند؟', a: 'خیر؛ فقط برگزارکننده (Host) و اپراتورها (Operator) به ضبط دسترسی دارند. کاربران عادی و ارائه‌دهندگان (به‌جز میهمان) با ارتقا به نقش اپراتور می‌توانند ضبط را مدیریت کنند.' },
      { q: 'آیا می‌توان ضبط ابری را برای یک اتاق خاص غیرفعال کرد؟', a: 'بله؛ هنگام ایجاد یا ویرایش هر اتاق در پنل مدیریت، گزینه فعال/غیرفعال‌سازی ضبط ابری در دسترس است.' },
    ],
  },
  {
    id: 'vc',
    label: 'وب کنفرانس',
    emoji: '💼',
    items: [
      { q: 'آیا برگزاری جلسات در شبکه درون‌سازمانی بدون اینترنت ممکن است؟', a: 'در سرویس ابری استاندارد تمامی جلسات بر پایه اینترنت آنلاین برگزار می‌شوند. برای نیازهای ایزوله سازمانی امکان استقرار سرور اختصاصی فراهم است.' },
      { q: 'برای اینترنت سازمانی چه تنظیمات فایروالی لازم است؟', a: 'پورت‌های 10000 تا 20000 از نوع UDP/TCP باید توسط کارشناس شبکه باز شوند. همچنین می‌توانید از بخش «تنظیمات سازمانی ← لیست سفید IP» در پنل، نامه رسمی حاوی رنج IPهای سازمان را در قالب PDF ثبت کنید.' },
      { q: 'آیا می‌توان با خارج از کشور ارتباط وب‌کنفرانس داشت؟', a: 'بله؛ میهمانان و اساتید خارج از کشور نیز می‌توانند بدون مشکل در جلسات شرکت کنند.' },
      { q: 'برای برگزاری وب‌کنفرانس چه تجهیزاتی نیاز است؟', a: 'یک رایانه رومیزی یا لپ‌تاپ متصل به اینترنت همراه با میکروفون و وبکم مناسب.' },
      { q: 'آیا هر جلسه نیاز به هماهنگی قبلی دارد؟', a: 'خیر؛ سرویس‌ها ۲۴ ساعته فعال هستند. تنها برای رویدادهای بالای ۱۰۰۰ کاربر همزمان، ۲۴ ساعت قبل از طریق تیکت پشتیبانی لینک و زمان رویداد را اطلاع دهید.' },
      { q: 'علاوه بر صدا و تصویر چه ابزارهایی در اتاق هست؟', a: 'چت عمومی و خصوصی، نمایش اسلاید/پاورپوینت/PDF، وایت‌برد ساده و جادویی، اشتراک تمام دسکتاپ، ارسال مستقیم فایل، نظرسنجی و پرسش‌وپاسخ.' },
      { q: 'سرعت اینترنت مورد نیاز چقدر است؟', a: 'بسته به تعداد تصاویر همزمان و کیفیت آن‌ها متغیر است؛ برای شرکت عادی ۵۱۲ کیلوبیت تا ۲ مگابیت و برای پخش چند دوربین HD سرعت پایدار ۴ مگابیت به بالا توصیه می‌شود.' },
    ],
  },
];

const ORGS = [
  { name: 'گروه مالی پیشرو', icon: Landmark },
  { name: 'دانشگاه علوم و فناوری', icon: GraduationCap },
  { name: 'مرکز نوآوری سپهر', icon: Cpu },
  { name: 'هلدینگ صنعتی پارس', icon: Building2 },
  { name: 'آکادمی مدیریت ایران', icon: Briefcase },
  { name: 'سازمان آموزش هوشمند', icon: ShieldCheck },
];

export function LandingPage() {
  const { settings } = useBranding();
  const [heroIdx, setHeroIdx] = useState(0);
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [serviceTab, setServiceTab] = useState<'online_class' | 'recording' | 'addons' | 'exam'>('online_class');
  const [classSubTab, setClassSubTab] = useState<'monthly' | 'daily' | 'vc'>('monthly');
  const [selectedDuration, setSelectedDuration] = useState<1 | 3 | 6 | 12>(1);
  const [showAllTiers, setShowAllTiers] = useState(false);

  const [showcaseTab, setShowcaseTab] = useState<'live' | 'social' | 'tasks'>('live');
  const [activeHotspot, setActiveHotspot] = useState(1);

  const [faqCat, setFaqCat] = useState('edu');
  const [faqOpen, setFaqOpen] = useState<number | null>(0);
  const [faqSearch, setFaqSearch] = useState('');

  const [checkoutItem, setCheckoutItem] = useState<CheckoutSelection | null>(null);

  // Unified single-link workflow right on `/`:
  // FIRST: Create Class -> Receive dedicated school link (/room/<slug>) + QR + teacher credentials!
  // SECOND TAB: Browse / enter existing classes or go to management panel.
  const navigate = useNavigate();
  const { user, token, login, logout } = useAuth();
  const { toast } = useToast();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [heroCardTab, setHeroCardTab] = useState<'create' | 'existing'>('create');

  // Step 1: Create class form state
  const [newTitle, setNewTitle] = useState('');
  const [newSchool, setNewSchool] = useState('');
  const [newTeacherName, setNewTeacherName] = useState('');
  const [newTeacherUser, setNewTeacherUser] = useState('');
  const [newTeacherPass, setNewTeacherPass] = useState('');
  const [showNewPass, setShowNewPass] = useState(false);
  const [newRoomPreset, setNewRoomPreset] = useState<'class' | 'webinar' | 'vc20' | 'vc50'>('class');
  const [newGuestPass, setNewGuestPass] = useState('');
  const [newRecEnabled, setNewRecEnabled] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState('');

  // Step 2: Created class result (ONE short dedicated link for the whole school!)
  const [createdClass, setCreatedClass] = useState<{
    room: Room;
    shareUrl: string;
    qrDataUrl: string;
    teacherUsername: string;
    teacherPassword: string;
    teacherName: string;
    guestPassword: string;
    teacherToken: string;
    cloudSync?: { saved: boolean; channels: string[] };
  } | null>(null);
  const [resyncing, setResyncing] = useState(false);

  // Quick join by 6-char class code (or pasted link)
  const [joinCodeInput, setJoinCodeInput] = useState('');

  // Existing classes quick-entry state
  const [selectedSlug, setSelectedSlug] = useState('cyber-security');
  const [entryMode, setEntryMode] = useState<'guest' | 'teacher'>('guest');
  const [guestName, setGuestName] = useState('');
  const [roomPassword, setRoomPassword] = useState('');
  const [teacherUser, setTeacherUser] = useState('');
  const [teacherPass, setTeacherPass] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [entryBusy, setEntryBusy] = useState(false);
  const [entryErr, setEntryErr] = useState('');

  const loadRoomsList = () => {
    apiFetch<{ rooms: Room[] }>('/api/rooms')
      .then((d) => {
        setRooms(d.rooms);
        if (d.rooms.length > 0 && !d.rooms.some((r) => r.slug === selectedSlug)) {
          setSelectedSlug(d.rooms[0].slug);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    apiFetch<{ catalog: CatalogData }>('/api/billing/plans')
      .then((d) => setCatalog(d.catalog))
      .catch(() => {});
    loadRoomsList();
  }, []);

  const copyClipboard = (text: string, msg: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => toast(msg, 'success'))
        .catch(() => toast(msg, 'info'));
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      toast(msg, 'success');
    }
  };

  const generateRandomCreds = () => {
    const num = Math.floor(100 + Math.random() * 899);
    if (!newTeacherUser.trim()) setNewTeacherUser(`teacher${num}`);
    setNewTeacherPass(String(Math.floor(100000 + Math.random() * 899999)));
    setShowNewPass(true);
  };

  const handleQuickCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateErr('');
    const title = newTitle.trim();
    const tUser = newTeacherUser.trim();
    const tPass = newTeacherPass;
    if (!title) {
      setCreateErr('نام کلاس را وارد کنید.');
      return;
    }
    if (tUser.length < 3) {
      setCreateErr('نام کاربری مدرس باید حداقل ۳ کاراکتر باشد.');
      return;
    }
    if (tPass.length < 4) {
      setCreateErr('رمز عبور مدرس باید حداقل ۴ کاراکتر باشد.');
      return;
    }

    const room_type = newRoomPreset === 'webinar' ? 'webinar' : newRoomPreset === 'class' ? 'class' : 'video_conference';
    const max_cameras = newRoomPreset === 'vc50' ? 50 : newRoomPreset === 'vc20' ? 20 : 4;

    setCreating(true);
    try {
      const res = await apiFetch<{
        room: Room;
        sharePath: string;
        cloudSync?: { saved: boolean; channels: string[] };
        teacherToken: string;
        teacher: { name: string; username: string };
      }>('/api/rooms/quick-create', {
        method: 'POST',
        body: JSON.stringify({
          title,
          school_name: newSchool.trim(),
          teacher_name: newTeacherName.trim(),
          teacher_username: tUser,
          teacher_password: tPass,
          room_type,
          max_cameras,
          password: newGuestPass.trim(),
          allow_guest: true,
          recording_enabled: newRecEnabled,
        }),
      });

      const shareUrl = buildAppUrl(res.sharePath);
      const qrDataUrl = await QRCode.toDataURL(shareUrl, {
        width: 220,
        margin: 1,
        color: { dark: '#0f172a', light: '#ffffff' },
      }).catch(() => '');

      setCreatedClass({
        room: res.room,
        shareUrl,
        qrDataUrl,
        teacherUsername: res.teacher.username,
        teacherPassword: tPass,
        teacherName: res.teacher.name,
        guestPassword: newGuestPass.trim(),
        teacherToken: res.teacherToken,
        cloudSync: res.cloudSync,
      });
      setSelectedSlug(res.room.slug);
      loadRoomsList();
      toast('کلاس ساخته شد و لینک کوتاه اختصاصی مدرسه آماده ارسال است!', 'success');
    } catch (err) {
      const msg = (err as Error).message || 'خطا در ساخت کلاس.';
      setCreateErr(msg);
      toast(msg, 'error');
    } finally {
      setCreating(false);
    }
  };

  const resetBuilder = () => {
    setCreatedClass(null);
    setNewTitle('');
    setNewTeacherName('');
    setNewTeacherUser('');
    setNewTeacherPass('');
    setNewGuestPass('');
    setCreateErr('');
  };

  const handleOpenByCode = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = joinCodeInput.trim();
    if (!raw) return;
    // Accept either a 6-char code (`k7m2p9`) OR a pasted full URL (`.../#/c/k7m2p9` or `.../room/slug`)
    const m = raw.match(/\/(?:c|room)\/([a-zA-Z0-9-]+)/);
    const code = (m ? m[1] : raw).replace(/[^a-zA-Z0-9-]/g, '').toLowerCase();
    if (code.length < 3) {
      toast('کد کلاس معتبر وارد کنید (مثلاً k7m2p9).', 'error');
      return;
    }
    navigate(`/c/${encodeURIComponent(code)}`);
  };

  const handleRetryCloudSync = async () => {
    if (!createdClass || resyncing) return;
    setResyncing(true);
    try {
      const r = await apiFetch<{ cloudSync: { saved: boolean; channels: string[] } }>(
        `/api/rooms/${encodeURIComponent(createdClass.room.slug)}/sync`,
        { method: 'POST' }
      );
      setCreatedClass((prev) => (prev ? { ...prev, cloudSync: r.cloudSync } : prev));
      if (r.cloudSync.saved) toast('کلاس با موفقیت روی شبکه ابری ثبت شد!', 'success');
      else toast('هنوز ارتباط با شبکه ابری برقرار نشد؛ اتصال اینترنت را بررسی کنید.', 'info');
    } catch {
      toast('خطا در همگام‌سازی ابری.', 'error');
    } finally {
      setResyncing(false);
    }
  };

  const buildSchoolMessage = () => {
    if (!createdClass) return '';
    const lines = [
      `📚 کلاس آنلاین: ${createdClass.room.title}`,
      createdClass.room.school_name ? `🏫 ${createdClass.room.school_name}` : '',
      createdClass.teacherName ? `👨‍🏫 مدرس: ${createdClass.teacherName}` : '',
      `🔑 کد کوتاه کلاس: ${createdClass.room.slug}`,
      '',
      `🔗 لینک اختصاصی کوتاه ورود (مشترک برای مهمان و مدرس):`,
      createdClass.shareUrl,
      '',
      `👤 ورود دانش‌آموز / مهمان: تب «ورود مهمان» ← فقط نام خود را وارد کنید${
        createdClass.guestPassword ? ` (رمز ورود مهمان: ${createdClass.guestPassword})` : ' (بدون نیاز به رمز)'
      }`,
      `🎓 ورود مدرس: تب «ورود مدرس» ←`,
      `نام کاربری: ${createdClass.teacherUsername}`,
      `رمز عبور: ${createdClass.teacherPassword}`,
    ].filter((l) => l !== '');
    return lines.join('\n');
  };

  const selectedRoom = rooms.find((r) => r.slug === selectedSlug) || rooms[0] || null;

  const handleGuestEnter = (e: React.FormEvent) => {
    e.preventDefault();
    setEntryErr('');
    if (!guestName.trim()) {
      setEntryErr('لطفاً نام خود را وارد کنید.');
      return;
    }
    if (!selectedSlug) return;
    if (selectedRoom?.allow_guest === 0) {
      setEntryErr('ورود مهمان برای این کلاس بسته است؛ از تب «ورود مدرس» وارد شوید.');
      return;
    }
    navigate(buildRoomSharePath(selectedSlug, selectedRoom?.share_code), {
      state: { autoGuest: true, guestName: guestName.trim(), password: roomPassword },
    });
  };

  const handleTeacherEnter = async (dest: 'room' | 'dashboard') => {
    setEntryErr('');
    if (!teacherUser.trim() || !teacherPass) {
      setEntryErr('نام کاربری و رمز عبور را وارد کنید.');
      return;
    }
    setEntryBusy(true);
    try {
      if (dest === 'room') {
        const res = await apiFetch<{
          mode: 'room_teacher' | 'account';
          roomToken?: string;
          token?: string;
          displayName: string;
        }>(`/api/rooms/${encodeURIComponent(selectedSlug)}/teacher-login`, {
          method: 'POST',
          body: JSON.stringify({ username: teacherUser.trim(), password: teacherPass }),
        });
        toast(`خوش آمدید ${res.displayName}!`, 'success');
        navigate(buildRoomSharePath(selectedSlug, selectedRoom?.share_code), {
          state: { autoTeacher: true, authToken: res.roomToken || res.token },
        });
      } else {
        const u = await login(teacherUser.trim(), teacherPass);
        toast(`خوش آمدید ${u.name}!`, 'success');
        navigate('/dashboard/rooms');
      }
    } catch (err) {
      const msg = (err as Error).message || 'نام کاربری یا رمز عبور نادرست است.';
      setEntryErr(msg);
      toast(msg, 'error');
    } finally {
      setEntryBusy(false);
    }
  };

  useEffect(() => {
    const t = setInterval(() => setHeroIdx((i) => (i + 1) % HERO_SLIDES.length), 7000);
    return () => clearInterval(t);
  }, []);

  const currentHero = HERO_SLIDES[heroIdx];
  const currentHotspots = HOTSPOTS_DATA[showcaseTab];
  const activeSpotObj = currentHotspots.find((h) => h.id === activeHotspot) || currentHotspots[0];

  const currentFaqCategory = FAQ_CATEGORIES.find((c) => c.id === faqCat) || FAQ_CATEGORIES[0];
  const visibleFaqs = faqSearch.trim()
    ? FAQ_CATEGORIES.flatMap((c) =>
        c.items
          .filter((it) => it.q.includes(faqSearch.trim()) || it.a.includes(faqSearch.trim()))
          .map((it) => ({ ...it, catLabel: c.label }))
      )
    : currentFaqCategory.items.map((it) => ({ ...it, catLabel: currentFaqCategory.label }));

  const visibleMonthly = catalog ? (showAllTiers ? catalog.monthly : catalog.monthly.slice(0, 8)) : [];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#050a14] text-slate-900 dark:text-slate-100">
      <Navbar />

      {/* HERO SLIDER */}
      <section className="relative min-h-[92vh] pt-16 flex flex-col justify-between overflow-hidden bg-[#050a14] text-white">
        {HERO_SLIDES.map((slide, idx) => (
          <div
            key={idx}
            className={`absolute inset-0 transition-opacity duration-1000 ${idx === heroIdx ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
          >
            <img
              src={slide.image}
              alt={slide.badge}
              className="w-full h-full object-cover object-center opacity-55 scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-l from-[#050a14] via-[#050a14]/82 to-[#050a14]/35" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#050a14] via-transparent to-[#050a14]/50" />
          </div>
        ))}

        <div className="relative z-10 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16 pb-10 flex-1 flex flex-col justify-center">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            {/* FIRST STEP RIGHT ON `/`: Create Class -> Get ONE Dedicated School Link (for both Teacher & Guest!) */}
            <div className="lg:col-span-6 lg:order-2 w-full">
              <div className="p-5 sm:p-6 rounded-3xl border border-cyan-400/25 bg-[#0b1222]/92 backdrop-blur-xl shadow-2xl space-y-4">
                {/* Top Card Switcher: 1. Create Class (Default!) | 2. Existing Classes */}
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-950/90 border border-white/10 text-xs font-extrabold">
                  <button
                    type="button"
                    onClick={() => setHeroCardTab('create')}
                    className={`py-2.5 rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer ${
                      heroCardTab === 'create'
                        ? 'bg-gradient-to-l from-cyan-500 to-blue-600 text-white shadow-lg'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Plus className="w-4 h-4" />
                    ساخت کلاس جدید
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroCardTab('existing')}
                    className={`py-2.5 rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer ${
                      heroCardTab === 'existing'
                        ? 'bg-white/15 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Radio className="w-3.5 h-3.5 text-emerald-400" />
                    کلاس‌های فعال ({toFaDigits(rooms.length)})
                  </button>
                </div>

                {heroCardTab === 'create' ? (
                  createdClass ? (
                    /* STEP 2: DEDICATED SCHOOL LINK GENERATED! */
                    <div className="space-y-3.5 text-xs">
                      <div className="p-3.5 rounded-2xl bg-emerald-500/12 border border-emerald-500/35 flex items-start justify-between gap-2">
                        <div>
                          <div className="font-black text-sm text-emerald-300 flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            کلاس آماده شد! لینک اختصاصی مدرسه:
                          </div>
                          <div className="text-slate-200 font-bold mt-1">
                            {createdClass.room.title}
                            {createdClass.room.school_name ? ` — ${createdClass.room.school_name}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={resetBuilder}
                          className="text-[11px] px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 font-bold cursor-pointer shrink-0"
                        >
                          + کلاس جدید
                        </button>
                      </div>

                      {/* ONE Short Dedicated Share Link + 6-char Code */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] text-cyan-300 font-bold">
                            🔗 لینک کوتاه اختصاصی (هم مدرس و هم مهمان):
                          </label>
                          <button
                            type="button"
                            onClick={() => copyClipboard(createdClass.room.slug, `کد کلاس (${createdClass.room.slug}) کپی شد!`)}
                            className="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-mono font-black text-amber-300 flex items-center gap-1 cursor-pointer"
                            title="کپی کد کوتاه کلاس"
                          >
                            کد: <span dir="ltr">{createdClass.room.slug}</span> <Copy className="w-2.5 h-2.5" />
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            readOnly
                            dir="ltr"
                            value={createdClass.shareUrl}
                            className="flex-1 px-3 py-2.5 rounded-xl bg-slate-950 border border-cyan-500/40 font-mono text-xs text-cyan-300"
                          />
                          <button
                            type="button"
                            onClick={() => copyClipboard(createdClass.shareUrl, 'لینک کوتاه اختصاصی کلاس کپی شد!')}
                            className="px-3.5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white font-extrabold flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <Copy className="w-3.5 h-3.5" /> کپی لینک
                          </button>
                        </div>
                        {IS_STATIC_MODE && createdClass.cloudSync && (
                          <div
                            className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[10px] border ${
                              createdClass.cloudSync.saved
                                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                                : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                            }`}
                          >
                            <span>
                              {createdClass.cloudSync.saved
                                ? `✓ ثبت ابری انجام شد (${toFaDigits(createdClass.cloudSync.channels.length)} سرور) — آماده ورود از هر گوشی و کامپیوتر`
                                : '⚠ ثبت ابری در حال تکمیل است (برای ورود از دستگاه دیگر روی دکمه بزنید)'}
                            </span>
                            {!createdClass.cloudSync.saved && (
                              <button
                                type="button"
                                disabled={resyncing}
                                onClick={handleRetryCloudSync}
                                className="px-2 py-0.5 rounded bg-amber-500/25 hover:bg-amber-500/40 font-bold cursor-pointer shrink-0"
                              >
                                {resyncing ? '...' : 'تلاش مجدد'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* QR Code + Credentials */}
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center p-3 rounded-2xl bg-white/[0.04] border border-white/10">
                        {createdClass.qrDataUrl && (
                          <div className="sm:col-span-4 flex flex-col items-center gap-1.5">
                            <img src={createdClass.qrDataUrl} alt="QR کلاس" className="w-28 h-28 rounded-xl bg-white p-1.5 shadow" />
                            <a
                              href={createdClass.qrDataUrl}
                              download={`qr-${createdClass.room.slug}.png`}
                              className="text-[10px] text-cyan-300 hover:underline flex items-center gap-1"
                            >
                              <Download className="w-3 h-3" /> دانلود QR
                            </a>
                          </div>
                        )}
                        <div className="sm:col-span-8 space-y-2">
                          <div className="p-2.5 rounded-xl bg-violet-500/12 border border-violet-500/30 space-y-1">
                            <div className="text-[11px] font-extrabold text-violet-300">🎓 مشخصات ورود مدرس (محرمانه):</div>
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-slate-400">نام کاربری:</span>
                              <span dir="ltr" className="font-mono font-bold text-white">{createdClass.teacherUsername}</span>
                            </div>
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-slate-400">رمز عبور:</span>
                              <span dir="ltr" className="font-mono font-bold text-white">{createdClass.teacherPassword}</span>
                            </div>
                          </div>
                          <div className="p-2 rounded-xl bg-cyan-500/10 border border-cyan-500/25 text-[11px] text-cyan-100">
                            👤 <b>ورود دانش‌آموز / مهمان:</b> فقط نام
                            {createdClass.guestPassword ? (
                              <> + رمز اتاق <span dir="ltr" className="font-mono font-bold text-amber-300">{createdClass.guestPassword}</span></>
                            ) : (
                              ' (بدون رمز)'
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => copyClipboard(buildSchoolMessage(), 'پیام کامل ارسال به مدرسه و مدرس کپی شد!')}
                          className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Share2 className="w-4 h-4 text-cyan-400" /> کپی پیام آماده برای مدرسه
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            navigate(buildRoomSharePath(createdClass.room.slug, createdClass.room.share_code), {
                              state: { autoTeacher: true, authToken: createdClass.teacherToken },
                            })
                          }
                          className="py-2.5 px-3 rounded-xl bg-gradient-to-l from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white font-extrabold flex items-center justify-center gap-1.5 cursor-pointer shadow-lg"
                        >
                          <ExternalLink className="w-4 h-4" /> ورود مستقیم (به‌عنوان مدرس)
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* STEP 1: CREATE NEW CLASS FORM */
                    <form onSubmit={handleQuickCreateClass} className="space-y-3 text-xs">
                      <div>
                        <h2 className="text-base font-black text-white">اول کلاس خود را بسازید</h2>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          پس از ساخت، <b className="text-cyan-300">یک لینک اختصاصی</b> به شما داده می‌شود تا به مدرسه بدهید؛ مهمان فقط با نام و مدرس با نام کاربری و رمز وارد می‌شود.
                        </p>
                      </div>

                      {createErr && (
                        <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200">
                          {createErr}
                        </div>
                      )}

                      <div>
                        <label className="block text-slate-300 font-semibold mb-1">عنوان کلاس *</label>
                        <input
                          required
                          value={newTitle}
                          onChange={(e) => setNewTitle(e.target.value)}
                          placeholder="مثلاً: ریاضی پایه نهم - کلاس الف"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-sm text-white outline-none focus:border-cyan-500"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-slate-300 font-semibold mb-1">نام مدرسه / آموزشگاه (اختیاری)</label>
                          <input
                            value={newSchool}
                            onChange={(e) => setNewSchool(e.target.value)}
                            placeholder="مثلاً: دبیرستان شهید بهشتی"
                            className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/15 text-white outline-none focus:border-cyan-500"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-300 font-semibold mb-1">نام مدرس (اختیاری)</label>
                          <input
                            value={newTeacherName}
                            onChange={(e) => setNewTeacherName(e.target.value)}
                            placeholder="مثلاً: استاد محمدی"
                            className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/15 text-white outline-none focus:border-cyan-500"
                          />
                        </div>
                      </div>

                      {/* Dedicated Teacher Username & Password for THIS class */}
                      <div className="p-3 rounded-2xl bg-violet-500/10 border border-violet-500/25 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-violet-300 flex items-center gap-1">
                            <GraduationCap className="w-3.5 h-3.5" /> نام کاربری و رمز اختصاصی مدرس *
                          </span>
                          <button
                            type="button"
                            onClick={generateRandomCreds}
                            className="text-[10px] text-cyan-300 hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" /> تولید خودکار
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            required
                            dir="ltr"
                            value={newTeacherUser}
                            onChange={(e) => setNewTeacherUser(e.target.value)}
                            placeholder="نام کاربری (مثلاً ostad1)"
                            className="w-full px-3 py-2 rounded-xl bg-slate-950/80 border border-white/15 text-white outline-none focus:border-violet-500"
                          />
                          <div className="relative">
                            <input
                              required
                              dir="ltr"
                              type={showNewPass ? 'text' : 'password'}
                              value={newTeacherPass}
                              onChange={(e) => setNewTeacherPass(e.target.value)}
                              placeholder="رمز مدرس (حداقل ۴ رقم)"
                              className="w-full px-3 py-2 pl-9 rounded-xl bg-slate-950/80 border border-white/15 text-white outline-none focus:border-violet-500"
                            />
                            <button
                              type="button"
                              onClick={() => setShowNewPass((s) => !s)}
                              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                            >
                              {showNewPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-slate-300 font-semibold mb-1">نوع کلاس و سقف دوربین</label>
                          <select
                            value={newRoomPreset}
                            onChange={(e) => setNewRoomPreset(e.target.value as typeof newRoomPreset)}
                            className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/15 text-white outline-none focus:border-cyan-500"
                          >
                            <option value="class">کلاس آنلاین (تا ۴ دوربین همزمان)</option>
                            <option value="webinar">وبینار / همایش (تا ۴ دوربین همزمان)</option>
                            <option value="vc20">ویدئو کنفرانس (تا ۲۰ دوربین)</option>
                            <option value="vc50">ویدئو کنفرانس (تا ۵۰ دوربین)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-slate-300 font-semibold mb-1">رمز مهمان (اختیاری)</label>
                          <input
                            dir="ltr"
                            value={newGuestPass}
                            onChange={(e) => setNewGuestPass(e.target.value)}
                            placeholder="خالی = ورود مهمان فقط با نام"
                            className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/15 text-white outline-none focus:border-cyan-500"
                          />
                        </div>
                      </div>

                      <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newRecEnabled}
                          onChange={(e) => setNewRecEnabled(e.target.checked)}
                          className="accent-cyan-500"
                        />
                        فعال‌سازی ضبط ابری ۷۲۰p (با دانلود جداگانه صدا و تصویر)
                      </label>

                      <button
                        type="submit"
                        disabled={creating}
                        className="w-full py-3 rounded-xl font-extrabold text-sm text-white shadow-xl cursor-pointer transition hover:opacity-95 disabled:opacity-50"
                        style={{ background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})` }}
                      >
                        {creating ? 'در حال ساخت کلاس و لینک اختصاصی...' : 'ساخت کلاس و دریافت لینک اختصاصی'}
                      </button>
                    </form>
                  )
                ) : (
                  /* TAB 2: JOIN BY 6-CHAR CODE + EXISTING CLASSES + TEACHER/ADMIN PANEL ACCESS */
                  <div className="space-y-3.5 text-xs">
                    <form onSubmit={handleOpenByCode} className="p-2.5 rounded-2xl bg-cyan-500/10 border border-cyan-500/25 space-y-1.5">
                      <label className="block text-[11px] text-cyan-300 font-bold">🔑 ورود با کد کوتاه کلاس (یا لینک مدرسه)</label>
                      <div className="flex gap-1.5">
                        <input
                          dir="ltr"
                          value={joinCodeInput}
                          onChange={(e) => setJoinCodeInput(e.target.value)}
                          placeholder="مثلاً: k7m2p9"
                          className="flex-1 px-3 py-2 rounded-xl bg-slate-950/90 border border-white/15 font-mono text-xs text-white outline-none focus:border-cyan-400"
                        />
                        <button
                          type="submit"
                          className="px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white font-extrabold cursor-pointer shrink-0"
                        >
                          باز کردن
                        </button>
                      </div>
                    </form>

                    <div>
                      <label className="block text-[11px] text-slate-300 font-semibold mb-1.5">یا انتخاب از کلاس‌های این دستگاه</label>
                      <select
                        value={selectedSlug}
                        onChange={(e) => {
                          setSelectedSlug(e.target.value);
                          setRoomPassword('');
                          setEntryErr('');
                        }}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-white/15 text-xs text-white font-semibold outline-none focus:border-cyan-500"
                      >
                        {rooms.length === 0 ? (
                          <option value="cyber-security">در حال بارگذاری کلاس‌ها...</option>
                        ) : (
                          rooms.map((r) => (
                            <option key={r.id} value={r.slug}>
                              {r.has_password ? '🔒 ' : '🟢 '}
                              {r.title}
                              {r.school_name ? ` (${r.school_name})` : ''} • {toFaDigits(r.online_count || 0)} آنلاین
                            </option>
                          ))
                        )}
                      </select>
                      {selectedSlug && (
                        <button
                          type="button"
                          onClick={() =>
                            copyClipboard(
                              buildRoomShareUrl(selectedSlug, selectedRoom?.share_code),
                              'لینک اختصاصی این کلاس کپی شد!'
                            )
                          }
                          className="mt-1.5 text-[11px] text-cyan-400 hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" /> کپی لینک اختصاصی این کلاس
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-950/90 border border-white/10 font-extrabold">
                      <button
                        type="button"
                        onClick={() => {
                          setEntryMode('guest');
                          setEntryErr('');
                        }}
                        className={`py-2 rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer ${
                          entryMode === 'guest' ? 'bg-cyan-500 text-white' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <UserIcon className="w-3.5 h-3.5" /> ورود مهمان
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEntryMode('teacher');
                          setEntryErr('');
                        }}
                        className={`py-2 rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer ${
                          entryMode === 'teacher' ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <GraduationCap className="w-3.5 h-3.5" /> ورود مدرس
                      </button>
                    </div>

                    {entryErr && (
                      <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200">
                        {entryErr}
                      </div>
                    )}

                    {entryMode === 'guest' ? (
                      <form onSubmit={handleGuestEnter} className="space-y-2.5">
                        <input
                          required
                          value={guestName}
                          onChange={(e) => setGuestName(e.target.value)}
                          placeholder="نام شما (فقط نام لازم است)"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-sm text-white outline-none focus:border-cyan-500"
                        />
                        {selectedRoom?.has_password && (
                          <input
                            required
                            dir="ltr"
                            type="password"
                            value={roomPassword}
                            onChange={(e) => setRoomPassword(e.target.value)}
                            placeholder="رمز ورود مهمان..."
                            className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-sm text-white outline-none focus:border-cyan-500"
                          />
                        )}
                        <button
                          type="submit"
                          className="w-full py-2.5 rounded-xl font-extrabold text-sm text-white cursor-pointer"
                          style={{ background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})` }}
                        >
                          ورود به‌عنوان مهمان
                        </button>
                      </form>
                    ) : (
                      <div className="space-y-2.5">
                        {user && token && (
                          <div className="p-2.5 rounded-xl bg-violet-500/15 border border-violet-500/35 flex items-center justify-between gap-2">
                            <span className="truncate font-bold">
                              {user.name} ({roleLabel(user.role)})
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => navigate('/dashboard/rooms')}
                                className="px-2.5 py-1 rounded-lg bg-violet-600 text-white font-bold cursor-pointer"
                              >
                                پنل مدیریت
                              </button>
                              <button type="button" onClick={logout} className="text-rose-300 hover:underline cursor-pointer">
                                خروج
                              </button>
                            </div>
                          </div>
                        )}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleTeacherEnter('room');
                          }}
                          className="space-y-2.5"
                        >
                          <input
                            required
                            dir="ltr"
                            value={teacherUser}
                            onChange={(e) => setTeacherUser(e.target.value)}
                            placeholder="نام کاربری مدرس (یا admin / teacher)"
                            className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-sm text-white outline-none focus:border-violet-500"
                          />
                          <div className="relative">
                            <input
                              required
                              dir="ltr"
                              type={showPass ? 'text' : 'password'}
                              value={teacherPass}
                              onChange={(e) => setTeacherPass(e.target.value)}
                              placeholder="رمز عبور مدرس"
                              className="w-full px-3.5 py-2.5 pl-10 rounded-xl bg-white/5 border border-white/15 text-sm text-white outline-none focus:border-violet-500"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPass((s) => !s)}
                              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                            >
                              {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="submit"
                              disabled={entryBusy}
                              className="py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-extrabold cursor-pointer disabled:opacity-50"
                            >
                              {entryBusy ? 'ورود...' : 'ورود به کلاس'}
                            </button>
                            <button
                              type="button"
                              disabled={entryBusy}
                              onClick={() => void handleTeacherEnter('dashboard')}
                              className="py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <LayoutDashboard className="w-3.5 h-3.5" /> پنل مدیریت
                            </button>
                          </div>
                        </form>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Hero Copy */}
            <div className="lg:col-span-6 lg:order-1 space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-bold border border-cyan-400/30 bg-cyan-500/10 text-cyan-300 backdrop-blur-md">
                <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
                {currentHero.badge} — {settings.brand_name}
              </div>

              <h1 className="text-3xl sm:text-5xl lg:text-[3.1rem] font-black leading-[1.22] tracking-tight text-white">
                {currentHero.title}
              </h1>

              <p className="text-base sm:text-lg text-slate-300 leading-8 max-w-xl">
                {currentHero.desc}
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-2">
              {currentHero.ctaPrimary.to.startsWith('#') ? (
                <button
                  type="button"
                  onClick={() => document.getElementById(currentHero.ctaPrimary.to.slice(1))?.scrollIntoView({ behavior: 'smooth' })}
                  className="px-7 py-3.5 rounded-xl font-bold text-sm text-white shadow-2xl transition hover:scale-[1.02] cursor-pointer"
                  style={{
                    background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})`,
                    boxShadow: `0 12px 32px -6px ${settings.accent_color}66`,
                  }}
                >
                  {currentHero.ctaPrimary.label}
                </button>
              ) : (
                <Link
                  to={currentHero.ctaPrimary.to}
                  className="px-7 py-3.5 rounded-xl font-bold text-sm text-white shadow-2xl transition hover:scale-[1.02]"
                  style={{
                    background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})`,
                    boxShadow: `0 12px 32px -6px ${settings.accent_color}66`,
                  }}
                >
                  {currentHero.ctaPrimary.label}
                </Link>
              )}
              <Link
                to={currentHero.ctaSecondary.to}
                className="px-6 py-3.5 rounded-xl font-bold text-sm text-white border border-white/20 bg-white/5 hover:bg-white/15 backdrop-blur-md transition inline-flex items-center gap-2"
              >
                <Radio className="w-4 h-4 text-emerald-400" />
                {currentHero.ctaSecondary.label}
              </Link>
            </div>

            {/* Slider Controls */}
            <div className="flex items-center gap-4 pt-6">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setHeroIdx((i) => (i - 1 + HERO_SLIDES.length) % HERO_SLIDES.length)}
                  className="w-9 h-9 rounded-full border border-white/20 bg-white/5 hover:bg-white/15 flex items-center justify-center transition cursor-pointer"
                  aria-label="اسلاید قبلی"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setHeroIdx((i) => (i + 1) % HERO_SLIDES.length)}
                  className="w-9 h-9 rounded-full border border-white/20 bg-white/5 hover:bg-white/15 flex items-center justify-center transition cursor-pointer"
                  aria-label="اسلاید بعدی"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
              <span className="text-xs font-mono tracking-widest text-slate-300" dir="ltr">
                0{heroIdx + 1} / 0{HERO_SLIDES.length}
              </span>
              <div className="flex items-center gap-1.5">
                {HERO_SLIDES.map((_, i) => (
                  <button
                    key={i}
                    onClick={() => setHeroIdx(i)}
                    className={`h-1.5 rounded-full transition-all cursor-pointer ${
                      i === heroIdx ? 'w-8 bg-cyan-400' : 'w-2 bg-white/25 hover:bg-white/40'
                    }`}
                  />
                ))}
              </div>
            </div>
            </div>
          </div>
        </div>

        {/* Hero Bottom KPIs */}
        <div className="relative z-10 border-t border-white/10 bg-[#050a14]/70 backdrop-blur-xl">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 grid grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              { val: '+۱۳', unit: 'میلیون ساعت تعامل زنده' },
              { val: '+۶۳', unit: 'هزار نشست و کارگاه تخصصی' },
              { val: '+۳۲', unit: 'هزار ظرفیت همزمان در یک رویداد' },
              { val: '+۱۰', unit: 'میلیون ارتباط موفق و پایدار' },
            ].map((k, i) => (
              <div key={i} className="flex items-baseline gap-3">
                <span className="text-3xl sm:text-4xl font-black brand-text" dir="ltr">
                  {k.val}
                </span>
                <span className="text-xs sm:text-sm text-slate-300 leading-5">{k.unit}</span>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => document.getElementById('clients')?.scrollIntoView({ behavior: 'smooth' })}
            className="hidden sm:flex mx-auto items-center justify-center gap-1.5 pb-3 text-[11px] text-slate-400 hover:text-cyan-300 transition cursor-pointer"
          >
            <span>اسکرول کنید</span>
            <ArrowDown className="w-3 h-3 animate-bounce" />
          </button>
        </div>
      </section>

      {/* TRUST & CLIENTS */}
      <section id="clients" className="py-16 border-b border-slate-200 dark:border-white/5 overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center mb-10">
          <span className="text-xs font-bold text-cyan-500 tracking-wide">مشتریان و سازمان‌ها</span>
          <h2 className="text-2xl sm:text-3xl font-black mt-2">انتخاب اول سازمان‌های پیشرو</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-3 max-w-2xl mx-auto">
            {settings.brand_name} فراتر از یک ابزار؛ زیرساختی پایدار برای رشد و تحول دیجیتال در مدارس، دانشگاه‌ها، آموزشگاه‌ها و سازمان‌هاست.
          </p>
        </div>

        <div className="relative overflow-hidden py-3">
          <div className="animate-marquee-rtl gap-6">
            {[...ORGS, ...ORGS, ...ORGS, ...ORGS].map((o, i) => {
              const Icon = o.icon;
              return (
                <div
                  key={i}
                  className="mx-3 px-6 py-4 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.03] flex items-center gap-3 text-slate-700 dark:text-slate-300 shrink-0"
                >
                  <Icon className="w-5 h-5 text-cyan-500" />
                  <span className="text-sm font-bold whitespace-nowrap">{o.name}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 mt-10 grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { num: '+۲۰۰', label: 'مشتری سازمانی' },
            { num: '۹۸٪', label: 'نرخ نگهداشت مشتری' },
            { num: '+۶', label: 'سال تجربه' },
            { num: '+۵۰M', label: 'جلسات برگزار شده' },
          ].map((s, i) => (
            <div
              key={i}
              className="p-5 rounded-2xl text-center border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.025]"
            >
              <div className="text-2xl sm:text-3xl font-black text-cyan-500" dir="ltr">
                {s.num}
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400 mt-1">{s.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* PRICING & SERVICE SELECTOR */}
      <section id="pricing" className="py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <span className="text-xs font-bold text-cyan-500">سرویس‌ها و تعرفه‌ها</span>
            <h2 className="text-3xl sm:text-4xl font-black mt-2">انتخاب سرویس</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-3">
              پلن کلاس آنلاین (از ۵ تا ۵۰۰۰ کاربر)، وبینار، ویدئو کنفرانس، ضبط ابری، بسته‌های برندینگ و آزمون را مقایسه کنید و خرید را شروع نمایید.
            </p>
          </div>

          {/* 4 Main Service Tabs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-8">
            {[
              { id: 'online_class', title: 'کلاس آنلاین', sub: 'کلاس آنلاین، وبینار، ویدیو کنفرانس', icon: Video },
              { id: 'recording', title: 'ضبط ابری', sub: 'ضبط کلاس و جلسات روی سرور ابری', icon: Cloud },
              { id: 'addons', title: 'بسته‌های کلاس آنلاین', sub: 'دامنه اختصاصی، آی‌فریم، لوگو', icon: Layers },
              { id: 'exam', title: 'سرویس آزمون', sub: 'برگزاری آزمون تستی و تشریحی', icon: ClipboardCheck },
            ].map((t) => {
              const Icon = t.icon;
              const active = serviceTab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setServiceTab(t.id as typeof serviceTab)}
                  className={`p-4 rounded-2xl border text-right transition cursor-pointer flex items-start gap-3 ${
                    active
                      ? 'border-cyan-500 bg-cyan-500/10 shadow-lg shadow-cyan-500/10'
                      : 'border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.025] hover:border-cyan-500/40'
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      active ? 'bg-cyan-500 text-white' : 'bg-slate-100 dark:bg-white/5 text-cyan-500'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="font-extrabold text-sm text-slate-900 dark:text-white">{t.title}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-4">{t.sub}</div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Sub-controls for Online Class */}
          {serviceTab === 'online_class' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
                <div className="inline-flex p-1 rounded-xl bg-slate-200/80 dark:bg-white/5 border border-slate-200 dark:border-white/10">
                  {[
                    { id: 'monthly', label: 'ماهانه' },
                    { id: 'daily', label: 'روزانه (۲۴ ساعته)' },
                    { id: 'vc', label: 'ویدئو کنفرانس (تا ۵۰ دوربین)' },
                  ].map((s) => (
                    <button
                      key={s.id}
                      onClick={() => setClassSubTab(s.id as typeof classSubTab)}
                      className={`px-4 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                        classSubTab === s.id
                          ? 'bg-cyan-500 text-white shadow'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>

                {classSubTab === 'monthly' && (
                  <div className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-slate-200/80 dark:bg-white/5 border border-slate-200 dark:border-white/10">
                    {[
                      { m: 1, label: 'یک ماهه', disc: '' },
                      { m: 3, label: 'سه ماهه', disc: '۵٪' },
                      { m: 6, label: 'شش ماهه', disc: '۱۰٪' },
                      { m: 12, label: 'دوازده ماهه', disc: '۱۵٪' },
                    ].map((d) => (
                      <button
                        key={d.m}
                        onClick={() => setSelectedDuration(d.m as 1 | 3 | 6 | 12)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1 ${
                          selectedDuration === d.m
                            ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <span>{d.label}</span>
                        {d.disc && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-500 font-bold">
                            -{d.disc}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {classSubTab === 'monthly' && catalog && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {visibleMonthly.map((p) => {
                      const activeDur = p.durations.find((d) => d.months === selectedDuration) || p.durations[0];
                      return (
                        <div
                          key={p.id}
                          className={`relative rounded-2xl p-5 border flex flex-col justify-between transition hover:-translate-y-1 ${
                            p.popular
                              ? 'border-cyan-500 bg-gradient-to-b from-cyan-500/10 to-white dark:to-[#0b1222] shadow-xl shadow-cyan-500/10'
                              : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/80'
                          }`}
                        >
                          {p.popular && (
                            <span className="absolute -top-2.5 left-4 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-cyan-500 text-white">
                              پرفروش
                            </span>
                          )}
                          <div>
                            <div className="flex items-center justify-between">
                              <h3 className="font-extrabold text-base">{toFaDigits(p.name)}</h3>
                              <span className="text-[11px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-slate-400">
                                {toFaDigits(p.users)} آنلاین
                              </span>
                            </div>
                            <ul className="mt-3 space-y-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                              <li className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-cyan-500" /> تا ۴ دوربین همزمان در هر اتاق</li>
                              <li className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-cyan-500" /> برگزاری کلاس ۲۴ ساعته</li>
                              <li className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-cyan-500" /> تا ۵۰۰ اتاق مجزا در پنل</li>
                            </ul>

                            {/* All 4 durations quick comparison */}
                            <div className="mt-4 pt-3 border-t border-slate-200 dark:border-white/10 space-y-1.5 text-[11px]">
                              {p.durations.map((d) => (
                                <button
                                  key={d.months}
                                  onClick={() => setSelectedDuration(d.months as 1 | 3 | 6 | 12)}
                                  className={`w-full flex items-center justify-between px-2 py-1 rounded-lg transition cursor-pointer ${
                                    d.months === selectedDuration
                                      ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 font-bold'
                                      : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5'
                                  }`}
                                >
                                  <span>{d.label}</span>
                                  <span className="flex items-center gap-1.5">
                                    {d.discountPercent > 0 && (
                                      <span className="line-through text-[10px] opacity-60">
                                        {toFaDigits(new Intl.NumberFormat('fa-IR').format(d.originalPrice))}
                                      </span>
                                    )}
                                    <span>{formatToman(d.finalPrice)}</span>
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>

                          <button
                            onClick={() =>
                              setCheckoutItem({
                                planId: p.id,
                                title: `${toFaDigits(p.name)} (${activeDur.label})`,
                                subtitle: 'تا ۴ دوربین همزمان • حداکثر ۵۰۰ اتاق',
                                price: activeDur.finalPrice,
                                durationMonths: activeDur.months,
                                isMainPlan: true,
                              })
                            }
                            className={`mt-5 w-full py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                              p.popular
                                ? 'text-white shadow-lg'
                                : 'bg-slate-900 dark:bg-white/10 text-white hover:bg-cyan-600 dark:hover:bg-cyan-500'
                            }`}
                            style={
                              p.popular
                                ? { background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})` }
                                : undefined
                            }
                          >
                            خرید سرویس ({activeDur.label})
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <div className="text-center mt-6">
                    <button
                      onClick={() => setShowAllTiers((v) => !v)}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold border border-slate-300 dark:border-white/15 hover:border-cyan-500 transition cursor-pointer"
                    >
                      {showAllTiers
                        ? 'نمایش کمتر (۸ پلن اول)'
                        : `مشاهده همه ${toFaDigits(catalog.monthly.length)} پلن (تا ۵,۰۰۰ کاربر همزمان)`}
                      <ChevronDown className={`w-4 h-4 transition ${showAllTiers ? 'rotate-180' : ''}`} />
                    </button>
                  </div>
                </>
              )}

              {classSubTab === 'daily' && catalog && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {catalog.daily.map((p) => (
                    <div
                      key={p.id}
                      className={`rounded-2xl p-5 border flex flex-col justify-between ${
                        p.popular
                          ? 'border-cyan-500 bg-cyan-500/10'
                          : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/80'
                      }`}
                    >
                      <div>
                        <h3 className="font-extrabold text-base">{toFaDigits(p.name)}</h3>
                        <div className="text-2xl font-black text-cyan-500 mt-3">{formatToman(p.price)}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">اعتبار ۲۴ ساعته از زمان خرید</div>
                        <ul className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                          {p.features.map((f, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <Check className="w-3.5 h-3.5 text-cyan-500 shrink-0 mt-0.5" /> {f}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <button
                        onClick={() =>
                          setCheckoutItem({
                            planId: p.id,
                            title: `${toFaDigits(p.name)} (۲۴ ساعته)`,
                            price: p.price,
                            isMainPlan: true,
                          })
                        }
                        className="mt-5 w-full py-2.5 rounded-xl text-xs font-bold bg-cyan-500 hover:bg-cyan-600 text-white transition cursor-pointer"
                      >
                        خرید سرویس روزانه
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {classSubTab === 'vc' && catalog && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {catalog.videoConference.map((p) => (
                    <div
                      key={p.id}
                      className={`rounded-2xl p-6 border flex flex-col justify-between ${
                        p.popular
                          ? 'border-cyan-500 bg-cyan-500/10'
                          : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/80'
                      }`}
                    >
                      <div>
                        <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-violet-500/15 text-violet-400">
                          {toFaDigits(p.maxCameras)} دوربین همزمان
                        </span>
                        <h3 className="font-extrabold text-lg mt-3">{toFaDigits(p.name)}</h3>
                        <div className="text-2xl font-black text-cyan-500 mt-2">{formatToman(p.price)}</div>
                        <ul className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                          {p.features.map((f, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <Check className="w-3.5 h-3.5 text-cyan-500 shrink-0 mt-0.5" /> {f}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <button
                        onClick={() =>
                          setCheckoutItem({
                            planId: p.id,
                            title: toFaDigits(p.name),
                            price: p.price,
                            isMainPlan: true,
                          })
                        }
                        className="mt-5 w-full py-2.5 rounded-xl text-xs font-bold bg-cyan-500 hover:bg-cyan-600 text-white transition cursor-pointer"
                      >
                        خرید سرویس ویدئو کنفرانس
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* Recording / Addons / Exam Tabs */}
          {serviceTab !== 'online_class' && catalog && (
            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-5">
              {catalog[serviceTab].map((p) => (
                <div
                  key={p.id}
                  className={`rounded-2xl p-6 border flex flex-col justify-between ${
                    p.popular
                      ? 'border-cyan-500 bg-cyan-500/10 shadow-xl shadow-cyan-500/10'
                      : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/80'
                  }`}
                >
                  <div>
                    {p.popular && (
                      <span className="inline-block mb-2 text-[10px] font-extrabold px-2.5 py-0.5 rounded-full bg-cyan-500 text-white">
                        پیشنهادی
                      </span>
                    )}
                    <h3 className="font-extrabold text-base">{p.name}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{p.subtitle}</p>
                    <div className="text-2xl font-black text-cyan-500 mt-4">
                      {formatToman(p.price)}
                      <span className="text-xs font-normal text-slate-500 mr-1">/ {p.periodLabel}</span>
                    </div>
                    <ul className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                      {p.features.map((f, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <Check className="w-3.5 h-3.5 text-cyan-500 shrink-0 mt-0.5" /> {f}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <button
                    onClick={() => setCheckoutItem({ planId: p.id, title: p.name, subtitle: p.subtitle, price: p.price })}
                    className="mt-6 w-full py-2.5 rounded-xl text-xs font-bold bg-cyan-500 hover:bg-cyan-600 text-white transition cursor-pointer"
                  >
                    خرید و فعال‌سازی
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Plan Rules Guide Box (exact Fanotech clarity) */}
          <div className="mt-8 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.025] text-xs leading-7 text-slate-600 dark:text-slate-300 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <p>• <b>تعداد اتاق مجاز:</b> در پنل کاربری می‌توانید تا <b>۵۰۰ اتاق مجزا</b> بسازید، اما مجموع کاربران آنلاین همزمان در همه اتاق‌ها نمی‌تواند از ظرفیت سرویس خریداری‌شده بیشتر شود.</p>
              <p>• <b>محاسبه هوشمند ظرفیت:</b> تعداد کاربران ثبت‌نام‌شده در یک اتاق تأثیری بر ظرفیت ندارد؛ مثلاً اگر ۱۰۰ نفر ثبت شوند و ۲۰ نفر آنلاین باشند، فقط ۲۰ نفر محاسبه می‌شود.</p>
            </div>
            <div className="space-y-2">
              <p>• <b>ویدئوهای همزمان:</b> در سرویس‌های آموزشی حداکثر <b>۴ ویدیو همزمان</b> در هر اتاق (وبکم + اشتراک دسکتاپ) و در ویدئو کنفرانس <b>۱۰، ۲۰، ۳۰ یا ۵۰ دوربین</b> فعال می‌شود. اسلاید آپلودشده جزو سقف نیست.</p>
              <p>• <b>صدور فاکتور رسمی:</b> بلافاصله پس از پرداخت، از بخش «امور مالی» پنل کاربری فاکتور قابل چاپ دریافت نمایید.</p>
            </div>
          </div>
        </div>
      </section>

      {/* FEATURES & NATIONAL INTERNET */}
      <section className="py-20 bg-slate-100/70 dark:bg-[#070d1b] border-y border-slate-200 dark:border-white/5">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-12">
            <div>
              <span className="text-xs font-bold text-cyan-500">امکانات {settings.brand_name}</span>
              <h2 className="text-3xl sm:text-4xl font-black mt-2">خدمات و قابلیت‌ها</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-2">
                از برگزاری کلاس آنلاین تا وبینارهای بزرگ و جلسات سازمانی — طیف کامل نیازهای شما.
              </p>
            </div>
            <Link to="/services" className="text-xs font-bold text-cyan-500 hover:underline flex items-center gap-1">
              مشاهده صفحه کامل خدمات <ChevronLeft className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-3xl overflow-hidden border border-slate-200 dark:border-white/10 bg-[#050a14] text-white relative min-h-[340px] flex flex-col justify-end p-7">
              <img
                src={assetUrl('images/national-infra.jpg')}
                alt="زیرساخت بومی"
                className="absolute inset-0 w-full h-full object-cover opacity-55"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#050a14] via-[#050a14]/70 to-transparent" />
              <div className="relative z-10 space-y-3">
                <h3 className="text-2xl font-black">پلتفرم کاملاً بومی آماده اجرا روی اینترنت ملی</h3>
                <p className="text-sm text-slate-300 leading-7 max-w-xl">
                  زیرساخت امن، فونت داخلی آفلاین و معماری مستقل بدون وابستگی به شبکه‌های خارجی برای تجربه‌ای سریع و پایدار برای مدرسان و دانشجویان سراسر کشور.
                </p>
                <div className="flex flex-wrap gap-2 pt-2">
                  {['کلاس آنلاین', 'اینترنت ملی', 'آموزش بومی', 'ارتباط پایدار'].map((tag) => (
                    <span key={tag} className="text-[11px] font-bold px-3 py-1 rounded-full bg-cyan-500/20 border border-cyan-400/30 text-cyan-200">
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
              {[
                { title: 'ضبط جلسات با کیفیت 720p', desc: 'ضبط کامل صوت و تصویر روی سرور ابری، همراه امکان دانلود صدا و تصویر به صورت جداگانه.', icon: Disc },
                { title: 'ارتباط پایدار و بدون قطعی', desc: 'تجربه‌ای روان با پروتکل WebRTC و بهینه‌سازی پهنای باند برای جلسات صوتی و تصویری.', icon: Shield },
                { title: 'قیمت مناسب و مقرون‌به‌صرفه', desc: 'محاسبه دقیق بر اساس کاربر آنلاین همزمان و تخفیف تا ۱۵٪ برای اشتراک‌های بلندمدت.', icon: Sparkles },
                { title: 'زیرساخت اختصاصی رویدادهای بزرگ', desc: 'معماری آماده برای وبینارها و همایش‌ها با هزاران شرکت‌کننده همزمان.', icon: Server },
              ].map((f, i) => {
                const Icon = f.icon;
                return (
                  <div
                    key={i}
                    className="p-4 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 flex items-start gap-3.5"
                  >
                    <div className="w-10 h-10 rounded-xl bg-cyan-500/15 text-cyan-500 flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-sm">{f.title}</h4>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-5">{f.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* INTERACTIVE PLATFORM OVERVIEW WITH HOTSPOTS */}
      <section className="py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-10">
            <span className="text-xs font-bold text-cyan-500">نمای کلی پلتفرم</span>
            <h2 className="text-3xl sm:text-4xl font-black mt-2">هر ویژگی، دقیقاً مهندسی‌شده</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-2">
              قابلیت‌های کلیدی را کاوش کنید. روی هر نقطه برجسته کلیک کنید تا بیشتر بدانید.
            </p>
            <div className="inline-flex mt-6 p-1 rounded-xl bg-slate-200/80 dark:bg-white/5 border border-slate-200 dark:border-white/10">
              {[
                { id: 'live', label: 'کلاس آنلاین' },
                { id: 'social', label: 'شبکه اجتماعی' },
                { id: 'tasks', label: 'تسک منیجمنت' },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => {
                    setShowcaseTab(t.id as typeof showcaseTab);
                    setActiveHotspot(1);
                  }}
                  className={`px-5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                    showcaseTab === t.id ? 'bg-cyan-500 text-white shadow' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Interactive Visual Stage */}
            <div className="lg:col-span-8 relative rounded-3xl overflow-hidden border border-slate-300 dark:border-white/15 bg-[#081020] text-white aspect-[16/10] shadow-2xl p-4 flex flex-col">
              {/* Mock top bar */}
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-white/10 text-[11px]">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                  <span className="mr-2 font-bold text-slate-200">
                    {showcaseTab === 'live'
                      ? 'اتاق زنده: کلاس جامع امنیت سایبری'
                      : showcaseTab === 'social'
                      ? 'شبکه اجتماعی: گروه دوره امنیت سایبری'
                      : 'بُرد تسک منیجمنت تیم آموزشی'}
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30 font-mono">
                  {showcaseTab === 'live' ? '● REC 720p' : showcaseTab === 'social' ? '۴۲ عضو' : '۷ تسک فعال'}
                </span>
              </div>

              {showcaseTab === 'live' && (
                <div className="flex-1 grid grid-cols-12 gap-2.5 min-h-0">
                  <div className="col-span-3 flex flex-col gap-2">
                    <div className="h-2/5 rounded-xl bg-gradient-to-br from-cyan-600/40 to-blue-900/60 border border-cyan-400/40 p-2.5 flex flex-col justify-between">
                      <span className="text-[10px] bg-black/40 px-1.5 py-0.5 rounded self-start">مدرس</span>
                      <div className="text-center font-bold text-xs">نوید صادقی</div>
                    </div>
                    <div className="flex-1 grid grid-cols-1 gap-1.5">
                      {['استاد احمدی', 'علی رضایی', 'سارا کریمی'].map((n) => (
                        <div key={n} className="rounded-lg bg-slate-800/80 border border-white/10 px-2 flex items-center justify-between text-[10px]">
                          <span>{n}</span>
                          <span className="w-2 h-2 rounded-full bg-emerald-400" />
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="col-span-6 rounded-xl bg-slate-900/90 border border-white/10 p-4 flex flex-col justify-between">
                    <div className="flex items-center justify-between text-[10px] text-cyan-300">
                      <span className="flex items-center gap-1"><PenTool className="w-3 h-3" /> تخته جادویی + اسلاید ۲/۵</span>
                      <span>حالت همگام زنده</span>
                    </div>
                    <div className="my-auto text-center space-y-2">
                      <div className="text-sm sm:text-base font-black text-white">معماری دفاع سایبری و شبکه</div>
                      <div className="flex justify-center gap-2 text-[10px]">
                        <span className="px-2 py-1 rounded bg-cyan-500/20 text-cyan-200">Firewall</span>
                        <span className="px-2 py-1 rounded bg-violet-500/20 text-violet-200">AES-256</span>
                        <span className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-200">2FA</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-center gap-2 pt-2 border-t border-white/10 text-[10px]">
                      {['میکروفون', 'دوربین', 'اشتراک صفحه', 'ضبط ابری', 'بالا بردن دست'].map((b) => (
                        <span key={b} className="px-2 py-1 rounded-md bg-white/10 hidden sm:inline">{b}</span>
                      ))}
                    </div>
                  </div>
                  <div className="col-span-3 rounded-xl bg-slate-900/70 border border-white/10 p-2.5 flex flex-col justify-between text-[10px]">
                    <div className="flex items-center gap-1 font-bold text-slate-300 border-b border-white/10 pb-1.5">
                      <MessageSquare className="w-3 h-3 text-cyan-400" /> چت و کاربران (۳۸)
                    </div>
                    <div className="space-y-1.5 my-2">
                      <div className="p-1.5 rounded bg-white/5">سلام استاد، صدا عالیه 👍</div>
                      <div className="p-1.5 rounded bg-cyan-500/15 text-cyan-200">فایل PDF آپلود شد 📄</div>
                      <div className="p-1.5 rounded bg-white/5">سوال درباره رمزنگاری...</div>
                    </div>
                    <div className="p-1.5 rounded bg-black/40 text-slate-500">ارسال پیام...</div>
                  </div>
                </div>
              )}

              {showcaseTab === 'social' && (
                <div className="flex-1 grid grid-cols-12 gap-3 text-xs">
                  <div className="col-span-4 space-y-2">
                    {['🛡️ دوره امنیت سایبری', '✒️ انجمن چلیپانویسی', '⚡ تیم فنی سازمان'].map((g, i) => (
                      <div key={g} className={`p-3 rounded-xl border ${i === 0 ? 'bg-cyan-500/15 border-cyan-400/40' : 'bg-white/5 border-white/10'}`}>
                        {g}
                      </div>
                    ))}
                  </div>
                  <div className="col-span-8 space-y-3">
                    <div className="p-3.5 rounded-xl bg-cyan-500/10 border border-cyan-400/30">
                      <div className="text-[10px] text-cyan-300 font-bold">📌 اطلاعیه سنجاق‌شده</div>
                      <p className="mt-1 text-slate-200">اسلایدهای جلسه اول و آزمون ارزیابی در پنل قرار گرفت.</p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-white/5 border border-white/10">
                      <div className="font-bold">علی رضایی</div>
                      <p className="mt-1 text-slate-300 text-[11px]">ممنون بابت کلاس عالی امروز! تمرین رو آپلود کردم.</p>
                      <div className="mt-2 text-[10px] text-slate-400">❤️ ۱۲ پسند • ۳ دیدگاه</div>
                    </div>
                  </div>
                </div>
              )}

              {showcaseTab === 'tasks' && (
                <div className="flex-1 grid grid-cols-4 gap-2.5 text-[10px]">
                  {[
                    { title: 'انجام نشده', color: 'border-slate-500/40', cards: ['اسلاید جلسه دوم', 'هماهنگی وبینار'] },
                    { title: 'در حال انجام', color: 'border-cyan-500/40', cards: ['تصحیح تمرین‌ها', 'رکورد DNS دامنه'] },
                    { title: 'در حال بررسی', color: 'border-amber-500/40', cards: ['سوالات آزمون'] },
                    { title: 'تکمیل شده', color: 'border-emerald-500/40', cards: ['پورت فایروال', 'کد تخفیف پاییز'] },
                  ].map((col) => (
                    <div key={col.title} className={`rounded-xl bg-white/5 border ${col.color} p-2.5 space-y-2`}>
                      <div className="font-bold text-slate-200">{col.title}</div>
                      {col.cards.map((c) => (
                        <div key={c} className="p-2 rounded-lg bg-slate-900/90 border border-white/10 text-slate-300">
                          {c}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}

              {/* Pulsing Numbered Hotspots */}
              {currentHotspots.map((spot) => {
                const isAct = spot.id === activeHotspot;
                return (
                  <button
                    key={spot.id}
                    onClick={() => setActiveHotspot(spot.id)}
                    style={{ left: spot.x, top: spot.y }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full font-black text-xs flex items-center justify-center transition cursor-pointer z-20 ${
                      isAct ? 'bg-cyan-400 text-slate-950 scale-115 shadow-lg shadow-cyan-400/60' : 'bg-slate-900/90 text-white border-2 border-cyan-400'
                    }`}
                  >
                    {isAct && <span className="hotspot-ring absolute inset-0 rounded-full bg-cyan-400" />}
                    <span className="relative z-10">{toFaDigits(spot.id)}</span>
                  </button>
                );
              })}
            </div>

            {/* Active Hotspot Detail Panel */}
            <div className="lg:col-span-4 space-y-3">
              <div className="p-6 rounded-2xl border border-cyan-500/30 bg-cyan-500/5">
                <div className="text-xs font-bold text-cyan-500">
                  ویژگی {toFaDigits(activeSpotObj.id)} از {toFaDigits(currentHotspots.length)}
                </div>
                <h3 className="text-xl font-black mt-1.5">{activeSpotObj.title}</h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-7 mt-2">{activeSpotObj.desc}</p>
                <Link
                  to={showcaseTab === 'live' ? '/room/cyber-security' : showcaseTab === 'social' ? '/dashboard/community' : '/dashboard/tasks'}
                  className="inline-flex items-center gap-1.5 mt-4 text-xs font-bold text-cyan-500 hover:underline"
                >
                  تجربه واقعی این بخش <ChevronLeft className="w-4 h-4" />
                </Link>
              </div>

              <div className="space-y-1.5">
                {currentHotspots.map((spot) => (
                  <button
                    key={spot.id}
                    onClick={() => setActiveHotspot(spot.id)}
                    className={`w-full p-3 rounded-xl border text-right text-xs font-bold flex items-center gap-3 transition cursor-pointer ${
                      spot.id === activeHotspot
                        ? 'border-cyan-500 bg-cyan-500/10 text-cyan-600 dark:text-cyan-300'
                        : 'border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.02] hover:border-cyan-500/40'
                    }`}
                  >
                    <span className="w-6 h-6 rounded-full bg-cyan-500/20 text-cyan-500 flex items-center justify-center shrink-0">
                      {toFaDigits(spot.id)}
                    </span>
                    <span>{spot.title}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ENTERPRISE CAPABILITIES */}
      <section className="py-20 bg-slate-100/70 dark:bg-[#070d1b] border-y border-slate-200 dark:border-white/5">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <span className="text-xs font-bold text-cyan-500">سازمانی</span>
            <h2 className="text-3xl sm:text-4xl font-black mt-2">ساخته‌شده برای مقیاس سازمانی</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-3">
              زیرساخت اختصاصی، قابلیت‌های White-Label و امنیت سازمانی برای مجموعه‌هایی که بهترین را می‌خواهند.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { title: 'دامنه سفارشی', desc: 'استقرار روی دامنه خودتان با کنترل کامل DNS و گواهی‌های SSL.', icon: Globe },
              { title: 'برندینگ و White-Label', desc: 'سفارشی‌سازی کامل برند — لوگو، رنگ‌ها و هویت شما در سراسر پلتفرم.', icon: Palette },
              { title: 'یکپارچه‌سازی iFrame', desc: 'جاسازی یکپارچه اتاق‌های کلاس در وب‌سایت و LMS فعلی شما.', icon: Code2 },
              { title: 'سرور اختصاصی', desc: 'زیرساخت ایزوله با منابع تضمین‌شده و لیست سفید IP سازمانی.', icon: Server },
              { title: 'API خصوصی', desc: 'نقاط پایانی REST API انحصاری با کلید امن و مدیریت خودکار اتاق‌ها.', icon: KeyRound },
              { title: 'یکپارچه‌سازی سفارشی', desc: 'اتصال عمیق به ERP، CRM، Moodle و سامانه‌های داخلی شما.', icon: Workflow },
              { title: 'پشتیبانی اختصاصی', desc: 'پشتیبانی مهندسی ۲۴/۷ با مدیر حساب اختصاصی و تضمین SLA.', icon: Headphones },
            ].map((e, i) => {
              const Icon = e.icon;
              return (
                <div key={i} className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/85">
                  <div className="w-10 h-10 rounded-xl bg-cyan-500/15 text-cyan-500 flex items-center justify-center mb-3.5">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="font-bold text-sm">{e.title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-6">{e.desc}</p>
                </div>
              );
            })}

            <div
              className="p-6 rounded-2xl text-white flex flex-col justify-between"
              style={{ background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})` }}
            >
              <div>
                <span className="text-[11px] font-bold bg-white/20 px-2.5 py-0.5 rounded-full">قیمت‌گذاری سفارشی</span>
                <h3 className="font-black text-lg mt-3">آماده برای سازمانی؟</h3>
                <p className="text-xs text-white/90 mt-1.5 leading-6">
                  با تیم سازمانی ما صحبت کنید یا همین حالا ابزارهای White-Label و API را در پنل تست کنید.
                </p>
              </div>
              <Link
                to="/contact"
                className="mt-4 inline-flex items-center justify-center py-2.5 px-4 rounded-xl bg-white text-slate-900 font-extrabold text-xs hover:bg-slate-100 transition"
              >
                تماس با تیم سازمانی
              </Link>
            </div>
          </div>

          {/* Guarantee Banner */}
          <div className="mt-10 p-6 sm:p-8 rounded-3xl border border-emerald-500/30 bg-emerald-500/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 text-emerald-500 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">بدون ریسک</span>
                <h3 className="text-xl font-black mt-0.5">ضمانت بازگشت وجه</h3>
                <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 mt-1 max-w-2xl leading-6">
                  ما به کیفیت راه‌حل‌هایی که ارائه می‌دهیم متعهدیم. اگر نتیجه مطابق انتظار شما نبود، موضوع را با هم بررسی می‌کنیم و از اصلاح خدمات تا بازپرداخت اقدام خواهیم کرد.
                </p>
              </div>
            </div>
            <Link
              to="/auth"
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shrink-0 transition"
            >
              شروع مطمئن
            </Link>
          </div>
        </div>
      </section>

      {/* FAQ SECTION */}
      <section id="faq" className="py-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <span className="text-xs font-bold text-cyan-500">سؤالات متداول</span>
            <h2 className="text-3xl sm:text-4xl font-black mt-2">سؤالات پرتکرار</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-2">
              همه چیزی که باید درباره آموزش آنلاین، تعرفه‌ها، ضبط ابری و وب‌کنفرانس بدانید.
            </p>
          </div>

          <div className="relative max-w-md mx-auto mb-6">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={faqSearch}
              onChange={(e) => setFaqSearch(e.target.value)}
              placeholder="جستجو در سؤالات پرتکرار..."
              className="w-full pr-10 pl-4 py-2.5 rounded-xl text-xs bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500"
            />
          </div>

          {!faqSearch.trim() && (
            <div className="flex flex-wrap justify-center gap-2 mb-8">
              {FAQ_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    setFaqCat(c.id);
                    setFaqOpen(0);
                  }}
                  className={`px-4 py-2 rounded-xl text-xs font-bold border transition cursor-pointer flex items-center gap-2 ${
                    faqCat === c.id
                      ? 'border-cyan-500 bg-cyan-500/15 text-cyan-600 dark:text-cyan-300'
                      : 'border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.025] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <span>{c.emoji}</span>
                  <span>{c.label}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10">
                    {toFaDigits(c.items.length)}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="space-y-2.5">
            {visibleFaqs.map((item, idx) => {
              const isOpen = faqOpen === idx;
              return (
                <div
                  key={`${item.q}-${idx}`}
                  className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/80 overflow-hidden"
                >
                  <button
                    onClick={() => setFaqOpen(isOpen ? null : idx)}
                    className="w-full px-5 py-4 text-right flex items-center justify-between gap-4 cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-mono font-bold text-cyan-500">
                        {toFaDigits(String(idx + 1).padStart(2, '0'))}
                      </span>
                      <span className="font-bold text-sm">{item.q}</span>
                    </div>
                    <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition ${isOpen ? 'rotate-180 text-cyan-500' : ''}`} />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 pr-12 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-7 border-t border-slate-100 dark:border-white/5 pt-3">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
            {visibleFaqs.length === 0 && (
              <div className="text-center py-10 text-sm text-slate-500">موردی با این عبارت پیدا نشد.</div>
            )}
          </div>
        </div>
      </section>

      {/* FINAL CTA */}
      <section className="py-16 px-4 sm:px-6 lg:px-8">
        <div className="max-w-6xl mx-auto rounded-3xl overflow-hidden border border-cyan-500/30 bg-[#081224] text-white p-8 sm:p-12 relative">
          <div className="absolute -top-24 -left-24 w-72 h-72 rounded-full bg-cyan-500/20 blur-3xl pointer-events-none" />
          <div className="relative z-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
            <div className="space-y-3 max-w-xl">
              <span className="text-xs font-bold text-cyan-400">همین امروز شروع کنید</span>
              <h2 className="text-2xl sm:text-4xl font-black leading-tight">
                آماده برگزاری کلاس آنلاین و جلسات سازمانی خود هستید؟
              </h2>
              <div className="flex flex-wrap gap-3 text-xs text-slate-300 pt-1">
                {['پشتیبانی حرفه‌ای', 'ارتباط پایدار', 'ضبط ابری ۷۲۰p', 'قیمت مناسب'].map((b) => (
                  <span key={b} className="inline-flex items-center gap-1">
                    <Check className="w-3.5 h-3.5 text-emerald-400" /> {b}
                  </span>
                ))}
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto">
              <Link
                to="/dashboard"
                className="px-6 py-3.5 rounded-xl text-sm font-extrabold text-white text-center shadow-xl"
                style={{ background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})` }}
              >
                ورود به پنل کاربری
              </Link>
              <Link
                to="/contact"
                className="px-6 py-3.5 rounded-xl text-sm font-bold border border-white/20 bg-white/5 hover:bg-white/15 text-center transition inline-flex items-center justify-center gap-2"
              >
                <Phone className="w-4 h-4 text-cyan-400" />
                تماس با ما
              </Link>
            </div>
          </div>
          <div className="relative z-10 mt-8 pt-6 border-t border-white/10 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-400">
            <div className="flex flex-wrap items-center gap-5">
              <span>پشتیبانی: <b className="text-white" dir="ltr">{settings.support_phone_1}</b></span>
              <span>روابط عمومی: <b className="text-white" dir="ltr">{settings.support_phone_2}</b></span>
            </div>
            <span className="flex items-center gap-1.5">
              <Users className="w-4 h-4 text-cyan-400" /> {settings.support_hours}
            </span>
          </div>
        </div>
      </section>

      <Footer />
      <SupportWidget />

      {checkoutItem && (
        <CheckoutModal selection={checkoutItem} onClose={() => setCheckoutItem(null)} />
      )}
    </div>
  );
}
