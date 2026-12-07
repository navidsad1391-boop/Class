import { useEffect, useRef, useState, useCallback } from 'react';
import QRCode from 'qrcode';
import {
  Smartphone,
  Camera,
  Video,
  Globe,
  Upload,
  PenTool,
  X,
  Monitor,
  Plus,
  ChevronRight,
  ChevronLeft,
  Pointer,
  Pencil,
  Highlighter,
  Trash2,
  Square,
  QrCode,
  Sparkles,
  CheckCircle2,
  ZoomIn,
  ZoomOut,
  Copy,
  Check,
  Laptop,
  Tv,
  Cast,
  Info,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  ExternalLink,
  AlertTriangle,
  Volume2,
  Download,
} from 'lucide-react';
import { toFaDigits } from '../../utils/format';
import {
  ANDROID_APK_DOWNLOAD_URL,
  ANDROID_APP_SOURCE_URL,
  ANDROID_STUDENT_APK_DOWNLOAD_URL,
  detectDevicePlatform,
  getAndroidAppVersion,
  hasAndroidMediaProjectionBridge,
  isCreatorAndroidApp,
  isInsideNavidClassAndroidApp,
  isStudentOnlyAndroidApp,
  openAndroidWirelessDisplayIntent,
  openCurrentRoomInAndroidApp,
  supportsSystemAudioHint,
  type MirrorQualityPreset,
  type ScreenCaptureErrorCode,
} from '../../utils/screenCapture';

export type { MirrorQualityPreset };

export interface ScreenPermissionFeedback {
  code: ScreenCaptureErrorCode;
  message: string;
  detail?: string;
}

export interface PhoneCastSlide {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
}

interface ModalProps {
  /** True when opened by a student/guest (who received teacher `canScreen` permission) — routes Android APK links to Student edition instead of Teacher edition */
  isStudent?: boolean;
  canNativeDisplayMedia: boolean;
  /** Optional direct room URL with ?cast=1 for teacher to mirror live screen from a laptop / second device */
  companionCastUrl?: string;
  /** Short 6-char room pairing code shown just like a Smart TV Screen Mirror screen */
  roomCode?: string;
  /** Latest permission prompt result/error from attempting native display capture */
  permissionFeedback?: ScreenPermissionFeedback | null;
  /** Whether a wireless TV cast picker (AirPlay / RemotePlayback / Presentation API) is available */
  canWirelessTvCast?: boolean;
  onClose: () => void;
  onNativeScreenShare: (quality?: MirrorQualityPreset, includeAudio?: boolean) => void;
  onWirelessTvCast?: () => void;
  onStartPhoneSlidesCast: (slides: PhoneCastSlide[]) => void;
  onShareCameraAsStage: (facing: 'environment' | 'user') => void;
  onShareWebUrl: (url: string, title?: string) => void;
  onUploadStageFile: (file: File) => void;
  onOpenWhiteboard: () => void;
  onOpenQrInvite: () => void;
}

const WEB_SHORTCUTS = [
  { label: 'ماشین‌حساب نمودار Desmos', url: 'https://www.desmos.com/calculator' },
  { label: 'ریاضی GeoGebra', url: 'https://www.geogebra.org/calculator' },
  { label: 'ویکی‌پدیا فارسی', url: 'https://fa.wikipedia.org' },
];

export async function loadPhoneCastFiles(fileList: FileList | File[]): Promise<PhoneCastSlide[]> {
  const arr = Array.from(fileList).filter((f) => f.type.startsWith('image/')).slice(0, 15);
  const results: PhoneCastSlide[] = [];
  for (const file of arr) {
    const item = await new Promise<PhoneCastSlide | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxSide = 1280;
          const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(120, Math.round(img.width * scale));
          const h = Math.max(120, Math.round(img.height * scale));
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const ctx = c.getContext('2d');
          if (!ctx) return resolve(null);
          ctx.fillStyle = '#000000';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve({
            id: `ps-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            dataUrl: c.toDataURL('image/jpeg', 0.84),
            width: w,
            height: h,
          });
        };
        img.onerror = () => resolve(null);
        img.src = String(reader.result || '');
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
    if (item) results.push(item);
  }
  return results;
}

export function PhoneScreenCastModal({
  isStudent = false,
  canNativeDisplayMedia,
  companionCastUrl,
  roomCode,
  permissionFeedback,
  canWirelessTvCast = false,
  onClose,
  onNativeScreenShare,
  onWirelessTvCast,
  onStartPhoneSlidesCast,
  onShareCameraAsStage,
  onShareWebUrl,
  onUploadStageFile,
  onOpenWhiteboard,
  onOpenQrInvite,
}: ModalProps) {
  const [activeTab, setActiveTab] = useState<'mirror' | 'camera' | 'content'>('mirror');
  const [quality, setQuality] = useState<MirrorQualityPreset>('balanced');
  const [includeAudio, setIncludeAudio] = useState<boolean>(() => supportsSystemAudioHint());
  const [showTvGuide, setShowTvGuide] = useState(false);
  const [castQrUrl, setCastQrUrl] = useState('');
  const [webOpen, setWebOpen] = useState(false);
  const [webInput, setWebInput] = useState('');
  const [loadingImgs, setLoadingImgs] = useState(false);
  const [copiedCast, setCopiedCast] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (!companionCastUrl) return;
    let alive = true;
    QRCode.toDataURL(companionCastUrl, {
      width: 176,
      margin: 1,
      color: { dark: '#050a14', light: '#ffffff' },
    })
      .then((url) => {
        if (alive) setCastQrUrl(url);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [companionCastUrl]);

  const copyCompanionLink = () => {
    if (!companionCastUrl) return;
    navigator.clipboard?.writeText(companionCastUrl).then(() => {
      setCopiedCast(true);
      window.setTimeout(() => setCopiedCast(false), 2500);
    }).catch(() => {});
  };

  const copyRoomCode = () => {
    if (!roomCode) return;
    navigator.clipboard?.writeText(roomCode.toUpperCase()).then(() => {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    }).catch(() => {});
  };

  const pickScreenshots = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setLoadingImgs(true);
    const loaded = await loadPhoneCastFiles(files);
    setLoadingImgs(false);
    e.target.value = '';
    if (loaded.length > 0) {
      onStartPhoneSlidesCast(loaded);
    }
  };

  const submitWeb = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = webInput.trim();
    if (!raw) return;
    const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    try {
      const u = new URL(normalized);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return;
      onShareWebUrl(u.toString(), u.hostname);
    } catch {
      /* ignore invalid url */
    }
  };

  const displayCode = (roomCode || '').replace(/[^a-zA-Z0-9-]/g, '').toUpperCase();

  return (
    <div
      dir="rtl"
      onClick={onClose}
      className="fixed inset-0 z-[85] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-3xl bg-[#091224] border border-cyan-500/40 p-4 sm:p-5 space-y-3 text-xs text-slate-200 shadow-2xl my-auto max-h-[92dvh] overflow-y-auto"
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-cyan-500/30 to-emerald-500/30 border border-cyan-400/40 flex items-center justify-center">
              <Tv className="w-5 h-5 text-cyan-300" />
            </div>
            <div>
              <div className="font-black text-sm text-white flex items-center gap-1.5">
                آینه‌سازی زنده صفحه (مثل تلویزیون)
                <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-400/40 text-[9px] font-black">
                  MIRROR
                </span>
              </div>
              <div className="text-[10px] text-slate-400">
                پخش زنده خودکار روی صفحه تمام دانش‌آموزان بدون نیاز به تغییر تب
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/5 hover:bg-white/15 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3 Clean Smart-TV Studio Tabs */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-950/90 border border-white/10 text-[11px] font-extrabold">
          <button
            type="button"
            onClick={() => setActiveTab('mirror')}
            className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeTab === 'mirror'
                ? 'bg-gradient-to-l from-emerald-500 to-cyan-500 text-slate-950 shadow'
                : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <Cast className="w-3.5 h-3.5 shrink-0" />
            <span>آینه صفحه (TV)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('camera')}
            className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeTab === 'camera'
                ? 'bg-cyan-500 text-slate-950 shadow'
                : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <Camera className="w-3.5 h-3.5 shrink-0" />
            <span>دوربین زنده HD</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('content')}
            className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeTab === 'content'
                ? 'bg-violet-500 text-white shadow'
                : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5 shrink-0" />
            <span>عکس / وب / فایل</span>
          </button>
        </div>

        {/* TAB 1: Smart-TV Screen Mirroring */}
        {activeTab === 'mirror' && (
          <div className="space-y-3">
            {/* ALWAYS render the direct permission prompt button so any capable/enabled browser pops its OS dialog immediately! */}
            <div className="p-3.5 rounded-2xl bg-gradient-to-l from-emerald-500/15 to-cyan-500/15 border border-emerald-400/45 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-black text-emerald-200 flex items-center gap-1.5">
                  {canNativeDisplayMedia ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      آماده ارسال پیام مجوز آینه‌سازی صفحه
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4 text-cyan-300 shrink-0" />
                      درخواست مجوز آینه‌سازی زنده صفحه
                    </>
                  )}
                </span>
                <div className="flex items-center gap-1 bg-slate-950/70 p-0.5 rounded-lg border border-white/10 text-[10px]">
                  {(
                    [
                      { id: 'hd', label: '1080p واضح' },
                      { id: 'balanced', label: '720p متعادل' },
                      { id: 'low', label: '480p سریع' },
                    ] as const
                  ).map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setQuality(q.id)}
                      className={`px-2 py-0.5 rounded-md font-bold cursor-pointer ${
                        quality === q.id ? 'bg-cyan-500 text-slate-950' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onNativeScreenShare(quality, includeAudio)}
                className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-l from-emerald-500 to-cyan-500 hover:brightness-110 active:scale-[0.99] transition text-slate-950 font-black flex items-center justify-center gap-2.5 cursor-pointer shadow-lg text-xs sm:text-sm"
              >
                <Monitor className="w-5 h-5 shrink-0" />
                <span>ارسال درخواست مجوز و شروع آینه‌سازی صفحه 🔴</span>
              </button>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="inline-flex items-center gap-1.5 text-[10.5px] text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeAudio}
                    onChange={(e) => setIncludeAudio(e.target.checked)}
                    className="w-3.5 h-3.5 accent-emerald-400"
                  />
                  <Volume2 className="w-3.5 h-3.5 text-emerald-300" />
                  <span>همراه با صدای سیستم / تب (در مرورگرهای پشتیبان)</span>
                </label>

                {onWirelessTvCast && (
                  <button
                    type="button"
                    onClick={onWirelessTvCast}
                    className="px-2.5 py-1 rounded-lg bg-slate-950/75 hover:bg-slate-900 border border-cyan-400/40 text-cyan-200 font-bold text-[10px] inline-flex items-center gap-1 cursor-pointer"
                    title="باز کردن پنجره انتخاب تلویزیون هوشمند / Chromecast / AirPlay"
                  >
                    <Cast className="w-3.5 h-3.5" />
                    <span>{canWirelessTvCast ? 'پخش روی تلویزیون (Cast / AirPlay)' : 'راهنمای Cast به تلویزیون'}</span>
                  </button>
                )}
              </div>

              <div className="text-[10px] text-slate-300 leading-5">
                💡 با زدن دکمه بالا، پنجره <b>مجوز مرورگر</b> باز می‌شود تا <b>کل صفحه نمایش</b>، یک <b>پنجره خاص</b> یا یک <b>تب مرورگر</b> را انتخاب و زنده پخش کنید. (کیفیت پس از تأیید مجوز اعمال می‌شود تا پیام مجوز هرگز رد نشود.)
              </div>

              {permissionFeedback && (
                <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-400/45 text-[10.5px] text-amber-100 leading-5 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="font-black text-amber-200">وضعیت درخواست مجوز مرورگر:</div>
                      <p className="mt-0.5 text-amber-50/95">{permissionFeedback.message}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pr-6">
                    {permissionFeedback.code === 'AUDIO_UNSUPPORTED' && (
                      <button
                        type="button"
                        onClick={() => {
                          setIncludeAudio(false);
                          onNativeScreenShare(quality, false);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[10px] cursor-pointer"
                      >
                        تلاش مجدد بدون صدای سیستم (باز کردن مجوز)
                      </button>
                    )}
                    {permissionFeedback.code === 'IFRAME_POLICY' && typeof window !== 'undefined' && (
                      <button
                        type="button"
                        onClick={() => window.open(window.location.href, '_blank', 'noopener,noreferrer')}
                        className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-[10px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        باز کردن کلاس در تب جدید
                      </button>
                    )}
                    {permissionFeedback.code === 'NOT_SUPPORTED_BROWSER' &&
                      (detectDevicePlatform() === 'samsung' ||
                        detectDevicePlatform() === 'xiaomi' ||
                        detectDevicePlatform() === 'android') && (
                        <>
                          <button
                            type="button"
                            onClick={() => openAndroidWirelessDisplayIntent()}
                            className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-[10px] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Cast className="w-3.5 h-3.5" />
                            {detectDevicePlatform() === 'samsung'
                              ? 'باز کردن Smart View / Cast سامسونگ'
                              : detectDevicePlatform() === 'xiaomi'
                                ? 'باز کردن Cast / ارسال بی‌سیم شیائومی'
                                : 'باز کردن Cast اندروید'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onShareCameraAsStage('environment')}
                            className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[10px] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            دوربین پشت روی صفحه (زنده)
                          </button>
                        </>
                      )}
                    {(permissionFeedback.code === 'PERMISSION_DENIED' ||
                      permissionFeedback.code === 'GESTURE_REQUIRED' ||
                      permissionFeedback.code === 'HARDWARE_BUSY' ||
                      permissionFeedback.code === 'UNKNOWN') && (
                      <button
                        type="button"
                        onClick={() => onNativeScreenShare(quality, false)}
                        className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-[10px] cursor-pointer"
                      >
                        ارسال مجدد پیام مجوز
                      </button>
                    )}
                  </div>
                </div>
              )}

              {!canNativeDisplayMedia && !permissionFeedback && (
                <div className="p-2.5 rounded-xl bg-slate-950/60 border border-white/10 text-[10px] text-slate-300 leading-5 flex items-start gap-2">
                  <Info className="w-3.5 h-3.5 text-cyan-300 shrink-0 mt-0.5" />
                  <span>
                    {detectDevicePlatform() === 'samsung' ? (
                      <>
                        <b>گوشی سامسونگ (مثل AnyDesk):</b> پنجرهٔ «اجازه ضبط نمایشگر می‌دهید؟» (<code>MediaProjection</code>) در اندروید فقط از داخل <b>اپلیکیشن نصبی (APK)</b> باز می‌شود و خود Chrome / Samsung Internet به هیچ وب‌سایتی این اجازه را نمی‌دهد. پروژهٔ آمادهٔ APK در مخزن (<code>android-app/</code>) مستقیم به این سایت وصل است. در مرورگر فعلی از <b>Smart View / Cast</b>، <b>دوربین زنده</b>، <b>عکس/وب/PDF</b> یا <b>QR لپ‌تاپ</b> استفاده کنید.
                      </>
                    ) : detectDevicePlatform() === 'xiaomi' ? (
                      <>
                        <b>گوشی شیائومی (مثل AnyDesk):</b> پنجرهٔ «اجازه ضبط نمایشگر می‌دهید؟» (<code>MediaProjection</code>) در اندروید فقط از داخل <b>اپلیکیشن نصبی (APK)</b> باز می‌شود و خود Chrome / Mi Browser به هیچ وب‌سایتی این اجازه را نمی‌دهد. پروژهٔ آمادهٔ APK در مخزن (<code>android-app/</code>) مستقیم به این سایت وصل است. در مرورگر فعلی از <b>Cast / ارسال بی‌سیم</b>، <b>دوربین زنده</b>، <b>عکس/وب/PDF</b> یا <b>QR لپ‌تاپ</b> استفاده کنید.
                      </>
                    ) : (
                      <>
                        مرورگر فعلی API استاندارد <code dir="ltr" className="text-cyan-200">getDisplayMedia</code> را ارائه نمی‌دهد (پنجرهٔ ضبط نمایشگر مثل AnyDesk در اندروید نیاز به نصب APK از پوشهٔ <code dir="ltr" className="text-emerald-200">android-app/</code> دارد). در ویندوز/لپ‌تاپ مستقیم از همین سایت با ۱ کلیک کار می‌کند.
                      </>
                    )}
                  </span>
                </div>
              )}
              {hasAndroidMediaProjectionBridge() && (
                <div className="px-2.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/45 text-[10.5px] text-emerald-200 font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-300" />
                  <span>
                    متصل از طریق <b>{isCreatorAndroidApp() ? 'برنامه اندروید سازنده' : isStudentOnlyAndroidApp() ? 'برنامه اندروید دانش‌آموز (با اجازه معلم)' : 'برنامه اندروید مدرس'}{getAndroidAppVersion() ? ` (v${getAndroidAppVersion()})` : ''}</b> — با زدن دکمه بالا پنجرهٔ «اجازه ضبط نمایشگر» (MediaProjection مثل AnyDesk) باز می‌شود.
                  </span>
                </div>
              )}
            </div>

            {/* Dual-Mode Teacher Selector: Website (Laptop) vs Android Teacher App (Samsung/Xiaomi APK like AnyDesk) */}
            {!isInsideNavidClassAndroidApp() && (
              <div className="p-3.5 rounded-2xl bg-gradient-to-l from-violet-500/12 via-slate-900/90 to-cyan-500/12 border border-violet-400/35 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-black text-white flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4 text-violet-300 shrink-0" />
                    دو حالت ورود مدرس (سایت یا برنامه اندروید)
                  </span>
                  <span className="text-[9.5px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-200 border border-emerald-400/30 font-bold">
                    دانش‌آموز: بدون نیاز به نصب
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px]">
                  <div className="p-2.5 rounded-xl bg-slate-950/70 border border-white/10 space-y-1">
                    <div className="font-black text-cyan-200 flex items-center gap-1">
                      <Laptop className="w-3.5 h-3.5" /> با لپ‌تاپ / کامپیوتر (همین سایت)
                    </div>
                    <p className="text-slate-300 leading-4">
                      بدون نصب هیچ برنامه‌ای، دکمهٔ سبز بالا پیام مجوز اشتراک کل صفحه و صدای سیستم را باز می‌کند.
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-950/70 border border-violet-400/30 space-y-1">
                    <div className="font-black text-violet-200 flex items-center gap-1">
                      <Smartphone className="w-3.5 h-3.5" /> با گوشی سامسونگ / شیائومی (برنامه APK)
                    </div>
                    <p className="text-slate-300 leading-4">
                      برای پیام «اجازه ضبط نمایشگر می‌دهید؟» مثل <b>AnyDesk</b> (حتی داخل تلگرام و شاد)، این کلاس را در برنامه باز کنید.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      openCurrentRoomInAndroidApp(
                        typeof window !== 'undefined' ? window.location.href : undefined,
                        isStudent ? 'student' : 'teacher'
                      )
                    }
                    className={`flex-1 min-w-[160px] py-2 px-3 rounded-xl text-white font-black text-[11px] inline-flex items-center justify-center gap-1.5 cursor-pointer shadow ${
                      isStudent
                        ? 'bg-emerald-600 hover:bg-emerald-500'
                        : 'bg-violet-500 hover:bg-violet-400'
                    }`}
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isStudent
                        ? 'باز کردن در برنامه دانش‌آموز'
                        : 'باز کردن همین کلاس در برنامه'}
                    </span>
                  </button>
                  <a
                    href={isStudent ? ANDROID_STUDENT_APK_DOWNLOAD_URL : ANDROID_APK_DOWNLOAD_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-2 px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-emerald-200 font-extrabold text-[11px] inline-flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isStudent
                        ? 'دانلود APK دانش‌آموز'
                        : 'دانلود برنامه اندروید (APK)'}
                    </span>
                  </a>
                  <a
                    href={ANDROID_APP_SOURCE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-2 px-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 font-bold text-[10px] inline-flex items-center gap-1"
                    title="مشاهده پروژه آماده Android Studio و راهنمای ساخت APK"
                  >
                    راهنمای ساخت APK
                  </a>
                </div>
              </div>
            )}

            {/* Smart-TV Pairing Box: QR Code + 6-char Code (just like casting to a Smart TV!) */}
            {companionCastUrl && (
              <div className="p-3.5 rounded-2xl bg-slate-950/85 border border-cyan-500/35 flex flex-col sm:flex-row items-center gap-3.5">
                {castQrUrl ? (
                  <div className="p-2 rounded-2xl bg-white shrink-0 shadow-lg">
                    <img src={castQrUrl} alt="QR آینه‌سازی کلاس" className="w-28 h-28 sm:w-32 sm:h-32 block" />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenQrInvite}
                    className="w-28 h-28 rounded-2xl bg-white/5 border border-white/15 flex flex-col items-center justify-center gap-1 text-cyan-300 shrink-0 cursor-pointer"
                  >
                    <QrCode className="w-8 h-8" />
                    <span className="text-[10px]">نمایش QR</span>
                  </button>
                )}
                <div className="flex-1 min-w-0 space-y-2 text-center sm:text-right w-full">
                  <div className="flex items-center justify-center sm:justify-between gap-2 flex-wrap">
                    <span className="font-black text-white text-xs flex items-center gap-1.5">
                      <Laptop className="w-4 h-4 text-cyan-400" />
                      گیرنده زنده کلاس (اتصال مثل تلویزیون)
                    </span>
                    {displayCode && (
                      <button
                        type="button"
                        onClick={copyRoomCode}
                        title="کپی کد اتاق"
                        className="px-2.5 py-0.5 rounded-lg bg-cyan-500/20 border border-cyan-400/50 font-mono text-cyan-200 font-black tracking-widest text-xs cursor-pointer"
                        dir="ltr"
                      >
                        {copiedCode ? 'COPIED ✓' : displayCode}
                      </button>
                    )}
                  </div>
                  <p className="text-[10.5px] text-slate-300 leading-5">
                    این QR را با <b>لپ‌تاپ / تبلت / iPhone (iOS 27+)</b> اسکن کنید یا لینک زیر را باز کنید تا مستقیم دکمه <b>«شروع پخش زنده صفحه 🔴»</b> باز شود:
                  </p>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={copyCompanionLink}
                      className="flex-1 py-2 px-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {copiedCast ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedCast ? 'لینک گیرنده زنده کپی شد ✓' : 'کپی لینک آینه‌سازی مستقیم (?cast=1)'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Step-by-step live Phone-to-Class TV mirroring recipe */}
            <div className="rounded-2xl bg-white/[0.03] border border-white/10 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowTvGuide((v) => !v)}
                className="w-full px-3.5 py-2.5 flex items-center justify-between text-[11px] font-black text-cyan-200 hover:bg-white/5 cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  روش ۱۰۰٪ زنده پخش صفحه گوشی اندروید/آیفون روی کلاس (مثل Smart View)
                </span>
                {showTvGuide ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
              {showTvGuide && (
                <div className="px-3.5 pb-3 space-y-2 text-[10.5px] text-slate-300 leading-5 border-t border-white/10 pt-2.5">
                  <div className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-cyan-500/20 text-cyan-300 font-black text-[10px] flex items-center justify-center shrink-0 mt-0.5">۱</span>
                    <span>
                      <b>اندروید:</b> گوشی را با <b>Smart View / Cast / Phone Link ویندوز / LetsView / scrcpy</b> روی لپ‌تاپ بیندازید.{' '}
                      <b>آیفون:</b> با کابل و <b>QuickTime</b> (مک) یا <b>AirPlay</b> روی لپ‌تاپ بیندازید (در iOS 27+ مستقیم در Safari گوشی کار می‌کند).
                    </span>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-cyan-500/20 text-cyan-300 font-black text-[10px] flex items-center justify-center shrink-0 mt-0.5">۲</span>
                    <span>
                      در لپ‌تاپ لینک <b>آینه‌سازی مستقیم (QR بالا)</b> را باز کرده و پنجره گوشی را انتخاب کنید.
                    </span>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-300 font-black text-[10px] flex items-center justify-center shrink-0 mt-0.5">۳</span>
                    <span>
                      کل صفحه عمودی گوشی شما (تلگرام، شاد، جزوه، گالری و برنامه‌ها) <b>دقیقاً مثل تلویزیون</b> زنده وسط صفحه دانش‌آموزان نمایش داده می‌شود!
                    </span>
                  </div>
                  <div className="pt-1 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => onShareCameraAsStage('environment')}
                      className="px-2.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 font-bold text-[10px] cursor-pointer"
                    >
                      لپ‌تاپ ندارم ← پخش زنده با دوربین پشت 📷
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('content')}
                      className="px-2.5 py-1.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-violet-200 font-bold text-[10px] cursor-pointer"
                    >
                      ارائه با اسکرین‌شات / سایت / PDF 📱
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: Live Overhead / Document Camera Stage (HD) */}
        {activeTab === 'camera' && (
          <div className="space-y-2.5">
            <div className="px-3 py-2 rounded-2xl bg-cyan-500/10 border border-cyan-400/30 text-[10.5px] text-cyan-100 leading-5">
              📷 تصویر دوربین گوشی به‌صورت <b>زنده و تمام‌صفحه (۳۰ فریم)</b> روی صفحه همه پخش می‌شود — همراه با دکمه‌های <b>چراغ‌قوه 🔦، زوم دیجیتال تا ۳ برابر 🔍، قرینه 🪞 و توقف موقت تصویر ⏸️</b> روی صحنه!
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onShareCameraAsStage('environment')}
                className="p-4 rounded-2xl bg-gradient-to-l from-cyan-500/25 to-emerald-500/25 hover:brightness-125 border border-cyan-400/50 text-white font-bold flex flex-col items-start gap-2 text-right cursor-pointer transition shadow-lg"
              >
                <Camera className="w-7 h-7 text-cyan-300" />
                <div>
                  <div className="text-xs font-black">پخش زنده دوربین پشت 🔴</div>
                  <div className="text-[10px] text-slate-200/85 mt-0.5 leading-4">
                    عالی برای نمایش زنده کتاب، دفتر، تخته واقعی، آزمایشگاه یا صفحه یک گوشی دوم
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onShareCameraAsStage('user')}
                className="p-4 rounded-2xl bg-white/[0.06] hover:bg-emerald-500/15 border border-white/15 hover:border-emerald-400/40 text-white font-bold flex flex-col items-start gap-2 text-right cursor-pointer transition"
              >
                <Video className="w-7 h-7 text-emerald-300" />
                <div>
                  <div className="text-xs font-black">پخش زنده دوربین جلو 🔴</div>
                  <div className="text-[10px] text-slate-300 mt-0.5 leading-4">
                    نمایش تمام‌صفحه تصویر زنده برگزارکننده برای همه شرکت‌کنندگان
                  </div>
                </div>
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: Phone Screenshots / Live Web / PDF / Whiteboard */}
        {activeTab === 'content' && (
          <div className="space-y-2">
            {/* Live Phone Screen Canvas (multiple screenshots with real-time glowing touch cursor & drawing) */}
            <label className="w-full p-3 rounded-2xl bg-gradient-to-l from-cyan-500/15 to-violet-500/15 hover:brightness-125 border border-cyan-400/40 text-white font-bold flex items-center gap-3 text-right cursor-pointer transition">
              <Smartphone className="w-6 h-6 shrink-0 text-cyan-300" />
              <div className="flex-1 min-w-0">
                <div className="text-xs font-black">
                  {loadingImgs ? 'در حال آماده‌سازی...' : 'ارائه زنده روی اسکرین‌شات‌های گوشی (با اشاره‌گر قرمز لمسی)'}
                </div>
                <div className="text-[10px] text-slate-300 mt-0.5">
                  تا ۱۵ تصویر از برنامه گوشی انتخاب کنید و با زوم، نشانگر لمسی و خط‌کشیدن زنده درس بدهید
                </div>
              </div>
              <input
                type="file"
                accept="image/*"
                multiple
                onChange={pickScreenshots}
                className="hidden"
              />
            </label>

            {/* Live Web Page / Educational Link Share */}
            {!webOpen ? (
              <button
                type="button"
                onClick={() => setWebOpen(true)}
                className="w-full p-3 rounded-2xl bg-white/[0.05] hover:bg-violet-500/15 border border-white/15 hover:border-violet-400/40 text-white font-bold flex items-center gap-3 text-right cursor-pointer transition"
              >
                <Globe className="w-5 h-5 shrink-0 text-violet-300" />
                <div>
                  <div className="text-xs font-bold">نمایش زنده سایت یا لینک آموزشی (Desmos / GeoGebra / ویکی‌پدیا)</div>
                  <div className="text-[10px] text-slate-400">همه دانش‌آموزان همان صفحه وب را همزمان می‌بینند</div>
                </div>
              </button>
            ) : (
              <form onSubmit={submitWeb} className="p-3 rounded-2xl bg-violet-500/10 border border-violet-400/40 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold text-violet-200">
                  <span>🌐 آدرس صفحه وب برای نمایش روی صفحه همه:</span>
                  <button type="button" onClick={() => setWebOpen(false)} className="cursor-pointer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex gap-1.5">
                  <input
                    autoFocus
                    dir="ltr"
                    value={webInput}
                    onChange={(e) => setWebInput(e.target.value)}
                    placeholder="https://www.desmos.com/calculator"
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-950 border border-white/15 text-white text-xs outline-none focus:border-violet-400"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-xl bg-violet-500 hover:bg-violet-400 text-white font-black text-xs cursor-pointer shrink-0"
                  >
                    نمایش
                  </button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {WEB_SHORTCUTS.map((sc) => (
                    <button
                      key={sc.url}
                      type="button"
                      onClick={() => onShareWebUrl(sc.url, sc.label)}
                      className="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] text-violet-100 cursor-pointer"
                    >
                      + {sc.label}
                    </button>
                  ))}
                </div>
              </form>
            )}

            {/* Upload PDF / Word / Video / Image & Whiteboard */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="p-3 rounded-2xl bg-white/[0.05] hover:bg-amber-500/15 border border-white/15 text-white font-bold flex items-center gap-2.5 text-right cursor-pointer">
                <Upload className="w-5 h-5 shrink-0 text-amber-300" />
                <div>
                  <div className="text-[11px] font-bold">آپلود PDF / Word / ویدیو</div>
                  <div className="text-[9.5px] text-slate-400">نمایش + تخته جادویی</div>
                </div>
                <input
                  type="file"
                  accept="image/*,.pdf,.doc,.docx,video/*,audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) onUploadStageFile(f);
                  }}
                />
              </label>

              <button
                type="button"
                onClick={onOpenWhiteboard}
                className="p-3 rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-200 font-bold flex items-center gap-2.5 text-right cursor-pointer"
              >
                <PenTool className="w-5 h-5 shrink-0" />
                <div>
                  <div className="text-[11px] font-bold">تخته سفید هوشمند</div>
                  <div className="text-[9.5px] text-emerald-200/80">انتقال فوری همه به تخته</div>
                </div>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

interface PresenterProps {
  slides: PhoneCastSlide[];
  onAddSlides: (extra: PhoneCastSlide[]) => void;
  onStreamReady: (stream: MediaStream) => void;
  onStop: () => void;
}

interface InkLine {
  tool: 'pen' | 'highlighter';
  color: string;
  pts: Array<{ x: number; y: number }>;
}

/**
 * Interactive Phone Screen Presenter:
 * Renders phone screenshots inside a crisp aspect-aware canvas streamed live via captureStream(12),
 * complete with a real-time glowing red touch pointer, pen/highlighter markup, zoom, and instant swap!
 */
export function LivePhoneCastPresenter({ slides, onAddSlides, onStreamReady, onStop }: PresenterProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const streamStartedRef = useRef(false);

  const [idx, setIdx] = useState(0);
  const [tool, setTool] = useState<'pointer' | 'pen' | 'highlighter'>('pointer');
  const [penColor, setPenColor] = useState('#ef4444');
  const [zoom, setZoom] = useState(1);
  const [linesBySlide, setLinesBySlide] = useState<Record<string, InkLine[]>>({});
  const draftRef = useRef<InkLine | null>(null);
  const pointerRef = useRef<{ x: number; y: number; active: boolean }>({ x: 0.5, y: 0.5, active: false });
  const drawingRef = useRef(false);

  const cur = slides[Math.min(idx, Math.max(0, slides.length - 1))];

  const redraw = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const w = c.width;
    const h = c.height;
    ctx.fillStyle = '#050b16';
    ctx.fillRect(0, 0, w, h);

    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      const scale = Math.min(w / img.naturalWidth, h / img.naturalHeight) * zoom;
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      const dx = (w - dw) / 2;
      const dy = (h - dh) / 2;
      ctx.drawImage(img, dx, dy, dw, dh);
    }

    const lines = (cur ? linesBySlide[cur.id] : undefined) || [];
    const drawLine = (ln: InkLine) => {
      if (!ln.pts.length) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ln.color;
      ctx.globalAlpha = ln.tool === 'highlighter' ? 0.35 : 1;
      ctx.lineWidth = ln.tool === 'highlighter' ? 24 : 6;
      ctx.beginPath();
      ctx.moveTo(ln.pts[0].x * w, ln.pts[0].y * h);
      for (let i = 1; i < ln.pts.length; i++) {
        ctx.lineTo(ln.pts[i].x * w, ln.pts[i].y * h);
      }
      ctx.stroke();
      ctx.restore();
    };
    lines.forEach(drawLine);
    if (draftRef.current) drawLine(draftRef.current);

    // Live glowing red touch pointer burned right into the video stream so students see every tap!
    if (pointerRef.current.active) {
      const px = pointerRef.current.x * w;
      const py = pointerRef.current.y * h;
      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, 24, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(244, 63, 94, 0.28)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(px, py, 11, 0, Math.PI * 2);
      ctx.fillStyle = '#f43f5e';
      ctx.shadowColor = 'rgba(244,63,94,0.95)';
      ctx.shadowBlur = 18;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.restore();
    }
  }, [cur, linesBySlide, zoom]);

  // Load current screenshot image and adapt canvas aspect smoothly (portrait vs landscape)
  useEffect(() => {
    if (!cur) return;
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      redraw();
    };
    img.src = cur.dataUrl;
  }, [cur, redraw]);

  // Keep canvas frames refreshing gently so WebRTC & fallback encoders always push crisp updates
  useEffect(() => {
    redraw();
    const timer = window.setInterval(redraw, 350);
    return () => window.clearInterval(timer);
  }, [redraw]);

  // Start MediaStream once on mount
  useEffect(() => {
    if (streamStartedRef.current) return;
    const c = canvasRef.current;
    if (!c || typeof c.captureStream !== 'function') return;
    streamStartedRef.current = true;
    redraw();
    const stream = c.captureStream(12);
    onStreamReady(stream);
  }, [onStreamReady, redraw]);

  const normPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - r.left) / (r.width || 1))),
      y: Math.max(0, Math.min(1, (e.clientY - r.top) / (r.height || 1))),
    };
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = normPt(e);
    if (tool === 'pointer') {
      pointerRef.current = { ...pt, active: true };
      redraw();
      return;
    }
    drawingRef.current = true;
    draftRef.current = { tool, color: penColor, pts: [pt] };
    redraw();
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = normPt(e);
    if (tool === 'pointer') {
      if (e.buttons > 0 || e.pointerType !== 'mouse') {
        pointerRef.current = { ...pt, active: true };
        redraw();
      }
      return;
    }
    if (!drawingRef.current || !draftRef.current) return;
    draftRef.current.pts.push(pt);
    redraw();
  };

  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    } catch { /* ignore */ }
    if (tool === 'pointer') {
      pointerRef.current.active = false;
      redraw();
      return;
    }
    if (drawingRef.current && draftRef.current && cur) {
      const done = draftRef.current;
      draftRef.current = null;
      drawingRef.current = false;
      setLinesBySlide((prev) => ({ ...prev, [cur.id]: [...(prev[cur.id] || []), done] }));
    }
    redraw();
  };

  const addMore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fl = e.target.files;
    if (!fl?.length) return;
    const extra = await loadPhoneCastFiles(fl);
    e.target.value = '';
    if (extra.length) {
      const nextIndex = slides.length;
      onAddSlides(extra);
      setIdx(nextIndex);
    }
  };

  const isPortrait = cur ? cur.height > cur.width * 1.1 : false;

  return (
    <div className="w-full h-full flex flex-col bg-[#050b16] rounded-xl border border-cyan-400/40 overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-cyan-500/15 border-b border-cyan-400/30 text-[11px] font-bold shrink-0">
        <div className="flex items-center gap-2 text-cyan-200 truncate">
          <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">پخش زنده صفحه گوشی ({toFaDigits(idx + 1)}/{toFaDigits(slides.length)})</span>
        </div>
        <button
          type="button"
          onClick={onStop}
          className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-black flex items-center gap-1 cursor-pointer shrink-0"
        >
          <Square className="w-3 h-3 fill-current" /> توقف پخش
        </button>
      </div>

      <div className="flex-1 min-h-0 flex items-center justify-center p-2 bg-black/70 overflow-hidden">
        <canvas
          ref={canvasRef}
          width={isPortrait ? 720 : 1280}
          height={isPortrait ? 1280 : 720}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          className={`max-w-full max-h-full touch-none select-none rounded-2xl border-2 border-slate-700 shadow-2xl ${
            tool === 'pointer' ? 'cursor-pointer' : 'cursor-crosshair'
          }`}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 bg-slate-900 border-t border-white/10 text-[10px] sm:text-[11px] shrink-0">
        <div className="flex items-center gap-1 flex-wrap">
          <button
            type="button"
            onClick={() => setTool('pointer')}
            className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 cursor-pointer ${
              tool === 'pointer' ? 'bg-rose-500 text-white' : 'bg-white/5 text-slate-300'
            }`}
          >
            <Pointer className="w-3.5 h-3.5" /> اشاره‌گر
          </button>
          <button
            type="button"
            onClick={() => setTool('pen')}
            className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 cursor-pointer ${
              tool === 'pen' ? 'bg-cyan-500 text-slate-950 font-black' : 'bg-white/5 text-slate-300'
            }`}
          >
            <Pencil className="w-3.5 h-3.5" /> قلم
          </button>
          <button
            type="button"
            onClick={() => setTool('highlighter')}
            className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 cursor-pointer ${
              tool === 'highlighter' ? 'bg-amber-400 text-slate-950 font-black' : 'bg-white/5 text-slate-300'
            }`}
          >
            <Highlighter className="w-3.5 h-3.5" /> هایلایت
          </button>
          {tool !== 'pointer' && (
            <div className="flex items-center gap-1 mr-1">
              {['#ef4444', '#facc15', '#22d3ee', '#10b981', '#ffffff'].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setPenColor(c)}
                  style={{ backgroundColor: c }}
                  className={`w-4 h-4 rounded-full border cursor-pointer ${
                    penColor === c ? 'scale-125 border-white ring-2 ring-cyan-400' : 'border-white/30'
                  }`}
                />
              ))}
            </div>
          )}
          {cur && (linesBySlide[cur.id]?.length || 0) > 0 && (
            <button
              type="button"
              onClick={() => setLinesBySlide((prev) => ({ ...prev, [cur.id]: [] }))}
              title="پاک کردن خط‌های این صفحه"
              className="p-1 rounded-lg bg-rose-500/20 text-rose-300 hover:bg-rose-500/35 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex items-center bg-slate-800 rounded-lg border border-white/10 px-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
              className="p-0.5 cursor-pointer"
            >
              <ZoomOut className="w-3 h-3" />
            </button>
            <span className="px-1 text-[10px] font-bold">{toFaDigits(Math.round(zoom * 100))}٪</span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2, Number((z + 0.25).toFixed(2))))}
              className="p-0.5 cursor-pointer"
            >
              <ZoomIn className="w-3 h-3" />
            </button>
          </div>

          {slides.length > 1 && (
            <div className="inline-flex items-center gap-0.5 bg-slate-800 rounded-lg border border-white/10 px-1 py-0.5">
              <button
                type="button"
                disabled={idx <= 0}
                onClick={() => setIdx((i) => Math.max(0, i - 1))}
                className="p-0.5 disabled:opacity-30 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <span className="px-1 font-bold">{toFaDigits(idx + 1)}/{toFaDigits(slides.length)}</span>
              <button
                type="button"
                disabled={idx >= slides.length - 1}
                onClick={() => setIdx((i) => Math.min(slides.length - 1, i + 1))}
                className="p-0.5 disabled:opacity-30 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <label className="px-2 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-emerald-200 font-bold flex items-center gap-1 cursor-pointer">
            <Plus className="w-3.5 h-3.5" /> اسکرین‌شات جدید
            <input type="file" accept="image/*" multiple onChange={addMore} className="hidden" />
          </label>
        </div>
      </div>
    </div>
  );
}
