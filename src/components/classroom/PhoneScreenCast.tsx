import { useEffect, useRef, useState, useCallback } from 'react';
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
} from 'lucide-react';
import { toFaDigits } from '../../utils/format';

export interface PhoneCastSlide {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
}

interface ModalProps {
  canNativeDisplayMedia: boolean;
  /** Optional direct room URL with ?cast=1 for teacher to share live screen from a laptop / second device */
  companionCastUrl?: string;
  onClose: () => void;
  onNativeScreenShare: () => void;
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
  canNativeDisplayMedia,
  companionCastUrl,
  onClose,
  onNativeScreenShare,
  onStartPhoneSlidesCast,
  onShareCameraAsStage,
  onShareWebUrl,
  onUploadStageFile,
  onOpenWhiteboard,
  onOpenQrInvite,
}: ModalProps) {
  const [webOpen, setWebOpen] = useState(false);
  const [webInput, setWebInput] = useState('');
  const [loadingImgs, setLoadingImgs] = useState(false);
  const [copiedCast, setCopiedCast] = useState(false);

  const copyCompanionLink = () => {
    if (!companionCastUrl) return;
    navigator.clipboard?.writeText(companionCastUrl).then(() => {
      setCopiedCast(true);
      window.setTimeout(() => setCopiedCast(false), 2500);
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

  return (
    <div
      dir="rtl"
      onClick={onClose}
      className="fixed inset-0 z-[85] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-3xl bg-[#0b1326] border border-cyan-500/40 p-4 sm:p-5 space-y-3.5 text-xs text-slate-200 shadow-2xl my-auto"
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2 font-black text-sm text-white">
            <Smartphone className="w-5 h-5 text-cyan-400" />
            نمایش زنده صفحه گوشی و محتوا
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/5 hover:bg-white/15 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-3 py-2 rounded-2xl bg-emerald-500/10 border border-emerald-400/30 text-[11px] text-emerald-100 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
          <span>هر گزینه‌ای را انتخاب کنید <b>به‌طور خودکار روی صفحه همه دانش‌آموزان</b> نمایش داده می‌شود.</span>
        </div>

        <div className="space-y-2">
          {/* 1. LIVE Native OS Screen Capture (Laptop, Desktop, iOS Safari 27+, enabled mobile browsers!) */}
          {canNativeDisplayMedia ? (
            <button
              type="button"
              onClick={onNativeScreenShare}
              className="w-full p-3.5 rounded-2xl bg-gradient-to-l from-emerald-500 to-cyan-500 hover:brightness-110 text-slate-950 font-black flex items-center gap-3 text-right cursor-pointer shadow-lg"
            >
              <Monitor className="w-6 h-6 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-xs font-black flex items-center gap-1.5">
                  پخش زنده کل صفحه نمایش / پنجره / تب
                  <span className="px-1.5 py-0.5 rounded bg-slate-950/20 text-[9px]">زنده 🔴</span>
                </div>
                <div className="text-[10px] opacity-85 font-bold">
                  انتقال لحظه‌ای و زنده صفحه (همراه با صدا) برای همه دانش‌آموزان
                </div>
              </div>
            </button>
          ) : (
            /* Companion Live Screen Broadcast for Android Chrome / Firefox where OS blocks getDisplayMedia inside web tabs */
            <div className="p-3 rounded-2xl bg-gradient-to-l from-emerald-500/15 to-cyan-500/15 border border-cyan-400/40 space-y-2">
              <div className="flex items-start gap-2.5">
                <Laptop className="w-5 h-5 text-cyan-300 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-black text-white">پخش زنده مستقیم صفحه (لپ‌تاپ / دستگاه دوم / مرورگر پشتیبان)</div>
                  <div className="text-[10px] text-slate-200/90 leading-4 mt-0.5">
                    مرورگر فعلی این گوشی اجازه ضبط زنده خارج از مرورگر را نمی‌دهد (محدودیت سیستم‌عامل اندروید/iOS). می‌توانید با یک کلیک لینک زیر را در <b>لپ‌تاپ</b> باز کنید تا صفحه زنده پخش شود یا دوربین زنده گوشی را روی صحنه بیاورید:
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {companionCastUrl && (
                  <button
                    type="button"
                    onClick={copyCompanionLink}
                    className="flex-1 py-2 px-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-[10.5px] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {copiedCast ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedCast ? 'لینک اشتراک زنده کپی شد ✓' : 'کپی لینک اشتراک زنده برای لپ‌تاپ'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenQrInvite}
                  className="py-2 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-[10.5px] flex items-center gap-1 cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5 text-cyan-300" /> QR کد
                </button>
              </div>
            </div>
          )}

          {/* 2. LIVE Rear & Front full-stage camera broadcast (works live on EVERY phone & laptop!) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onShareCameraAsStage('environment')}
              className="p-3 rounded-2xl bg-gradient-to-l from-cyan-500/20 to-emerald-500/20 hover:brightness-125 border border-cyan-400/40 text-white font-bold flex items-center gap-2.5 text-right cursor-pointer transition"
            >
              <Camera className="w-5 h-5 shrink-0 text-cyan-300" />
              <div>
                <div className="text-[11px] font-black">پخش زنده دوربین پشت 🔴</div>
                <div className="text-[9.5px] text-slate-300">نمایش زنده جزوه، کتاب، تخته یا صفحه گوشی دوم</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onShareCameraAsStage('user')}
              className="p-3 rounded-2xl bg-white/[0.06] hover:bg-emerald-500/15 border border-white/15 hover:border-emerald-400/40 text-white font-bold flex items-center gap-2.5 text-right cursor-pointer transition"
            >
              <Video className="w-5 h-5 shrink-0 text-emerald-300" />
              <div>
                <div className="text-[11px] font-black">پخش زنده دوربین جلو 🔴</div>
                <div className="text-[9.5px] text-slate-300">تصویر زنده تمام‌صفحه برگزارکننده</div>
              </div>
            </button>
          </div>

          {/* 3. Live Phone Screen Canvas (multiple screenshots with real-time glowing touch cursor & drawing) */}
          <label className="w-full p-2.5 rounded-2xl bg-white/[0.06] hover:bg-cyan-500/15 border border-white/15 hover:border-cyan-400/40 text-white font-bold flex items-center gap-3 text-right cursor-pointer transition">
            <Smartphone className="w-5 h-5 shrink-0 text-cyan-300" />
            <div className="flex-1 min-w-0">
              <div className="text-xs font-bold">
                {loadingImgs ? 'در حال آماده‌سازی...' : 'ارائه زنده روی اسکرین‌شات‌های گوشی (با اشاره‌گر لمسی)'}
              </div>
              <div className="text-[10px] text-slate-400">
                چند تصویر از برنامه گوشی انتخاب کنید و با نشانگر قرمز، زوم و خط‌کشیدن زنده توضیح دهید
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
              className="w-full p-2.5 rounded-2xl bg-white/[0.05] hover:bg-violet-500/15 border border-white/15 hover:border-violet-400/40 text-white font-bold flex items-center gap-3 text-right cursor-pointer transition"
            >
              <Globe className="w-5 h-5 shrink-0 text-violet-300" />
              <div>
                <div className="text-xs font-bold">نمایش زنده سایت یا لینک آموزشی (مثل Desmos / GeoGebra)</div>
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
                  className="flex-1 px-2.5 py-1.5 rounded-xl bg-slate-950 border border-white/15 text-white text-xs outline-none focus:border-violet-400"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-xl bg-violet-500 hover:bg-violet-400 text-white font-black text-xs cursor-pointer"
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

          {/* Upload PDF / Word / Video / Image */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="p-2.5 rounded-2xl bg-white/[0.05] hover:bg-amber-500/15 border border-white/15 text-white font-bold flex items-center gap-2.5 text-right cursor-pointer">
              <Upload className="w-4 h-4 shrink-0 text-amber-300" />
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
              className="p-2.5 rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-200 font-bold flex items-center gap-2.5 text-right cursor-pointer"
            >
              <PenTool className="w-4 h-4 shrink-0" />
              <div>
                <div className="text-[11px] font-bold">تخته سفید هوشمند</div>
                <div className="text-[9.5px] text-emerald-200/80">انتقال فوری همه به تخته</div>
              </div>
            </button>
          </div>
        </div>

        {!canNativeDisplayMedia && (
          <div className="p-2.5 rounded-2xl bg-slate-900/90 border border-white/10 text-[10px] text-slate-300 leading-5 flex items-start justify-between gap-2">
            <span>
              <Sparkles className="w-3 h-3 inline text-amber-300 ml-1" />
              مرورگر <b>Chrome/Firefox اندروید</b> در سطح سیستم‌عامل API ضبط مستقیم خارج از مرورگر (<code>getDisplayMedia</code>) را غیرفعال کرده است؛ با <b>«پخش زنده صفحه گوشی»</b> در بالا یا اتصال <b>کامپیوتر/دستگاه دوم</b> می‌توانید مستقیم کل صفحه را پخش کنید.
            </span>
            <button
              type="button"
              onClick={onOpenQrInvite}
              className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-cyan-200 font-bold shrink-0 flex items-center gap-1 cursor-pointer"
            >
              <QrCode className="w-3 h-3" /> QR
            </button>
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
