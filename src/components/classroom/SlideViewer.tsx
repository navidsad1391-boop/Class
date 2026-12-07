import { useEffect, useRef, useState } from 'react';
import { ChevronRight, ChevronLeft, FileUp, Sparkles, Presentation, Film, FolderOpen, X } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { SlideState, UploadedFile } from '../../types';
import { apiFetch, IS_STATIC_MODE } from '../../utils/api';
import { toFaDigits, formatBytes } from '../../utils/format';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export const BUILTIN_SLIDES = [
  {
    num: '01',
    tag: 'بخش اول • تعاریف پایه',
    title: 'خوش آمدید به اتاق کلاس آنلاین هوشمند',
    subtitle: 'ارائه نمونه آماده برای آزمایش اسلاید، تخته جادویی و ضبط ابری 720p',
    points: [
      { h: 'وایت‌برد ساده و جادویی', p: 'دکمه «تخته جادویی» را بزنید تا مستقیماً روی همین اسلاید یا فایل PDF خودتان خط بکشید و یادداشت بگذارید!' },
      { h: 'ویدئوهای همزمان بدون محدودیت اسلاید', p: 'پخش اسلاید، PDF، صوت و ویدیوی آپلودشده جزو سقف ۴ دوربین همزمان اتاق محاسبه نمی‌شود.' },
      { h: 'ضبط ابری ۷۲۰p مستقل', p: 'برگزارکننده و اپراتورها می‌توانند کلاس را با کیفیت 720p و فایل صوتی جداگانه روی سرور ضبط کنند.' },
    ],
    accent: '#06b6d4',
  },
  {
    num: '02',
    tag: 'بخش دوم • امنیت سایبری',
    title: 'رده‌بندی هکرها در علوم رایانه',
    subtitle: 'آشنایی با هکرهای کلاه سفید، کلاه سیاه و کلاه خاکستری',
    points: [
      { h: 'کلاه سفید (White Hat)', p: 'متخصصان امنیت اخلاقی که با مجوز رسمی آسیب‌پذیری‌ها را کشف و برطرف می‌کنند.' },
      { h: 'کلاه سیاه (Black Hat)', p: 'مجرمان سایبری با انگیزه نفوذ غیرمجاز، سرقت داده یا انتشار بدافزار و باج‌افزار.' },
      { h: 'کلاه خاکستری (Grey Hat)', p: 'افرادی که بدون مجوز قبلی رخنه را می‌یابند اما به قصد تخریب عمل نمی‌کنند و گزارش می‌دهند.' },
    ],
    accent: '#3b82f6',
  },
  {
    num: '03',
    tag: 'بخش سوم • مهندسی معکوس',
    title: 'کراکرها و تحلیل فایل‌های اجرایی',
    subtitle: 'تفاوت هکر شبکه و کراکر نرم‌افزار و مخاطرات نسخه‌های کرک‌شده',
    points: [
      { h: 'ابزارهای تخصصی', p: 'دیباگرها، دی‌اسمبلرها و تحلیل دستورات زبان اسمبلی برای دور زدن قفل لایسنس.' },
      { h: 'پیامدهای امنیتی', p: 'بخش بزرگی از آلودگی سیستم‌های خانگی به تروجان و باج‌افزار از طریق فایل‌های کرک‌شده رخ می‌دهد.' },
      { h: 'راهکار امن', p: 'استفاده از نرم‌افزارهای متن‌باز (Open Source) یا لایسنس‌های معتبر سازمانی.' },
    ],
    accent: '#8b5cf6',
  },
  {
    num: '04',
    tag: 'بخش چهارم • امنیت مخابرات',
    title: 'فریکینگ (Phreaking) تا VoIP و 5G',
    subtitle: 'تحول امنیت خطوط تلفن از فرکانس ۲۶۰۰ هرتز تا ارتباطات فیبر نوری',
    points: [
      { h: 'تاریخچه Blue Box', p: 'در دهه‌های ۶۰ و ۷۰ میلادی، تولید تون ۲۶۰۰ هرتز باعث فریب سوئیچ‌های آنالوگ می‌شد.' },
      { h: 'مراکز تلفن دیجیتال', p: 'امروزه امنیت مخابرات روی ایمن‌سازی سرورهای SIP/VoIP و رمزنگاری WebRTC متمرکز است.' },
      { h: 'فایروال سازمانی', p: 'برای ارتباط پایدار وب‌کنفرانس، باز بودن پورت‌های UDP/TCP 10000-20000 توصیه می‌شود.' },
    ],
    accent: '#10b981',
  },
  {
    num: '05',
    tag: 'بخش پنجم • دفاع سایبری',
    title: 'لایه‌های کلیدی حفاظت و دفاع در عمق',
    subtitle: 'ترکیب فناوری، رمزنگاری و آگاهی انسانی برای امنیت پایدار',
    points: [
      { h: 'دیوار آتش و IDS/IPS', p: 'پایش و فیلتر ترافیک مشکوک و مسدودسازی حملات عدم دسترسی (DDoS).' },
      { h: 'رمزنگاری AES-256 و TLS', p: 'محافظت از محرمانگی داده‌ها هنگام ذخیره و انتقال در بستر اینترنت.' },
      { h: 'احراز هویت چندعاملی (2FA)', p: 'مؤثرترین سد در برابر حملات فیشینگ و سرقت رمزهای عبور.' },
    ],
    accent: '#f59e0b',
  },
];

interface Props {
  slide: SlideState;
  canPresent: boolean;
  files: UploadedFile[];
  onSlideUpdate: (patch: Partial<SlideState>) => void;
  onUploadFile: (file: File) => Promise<UploadedFile | null>;
  pdfCanvasRefExternal?: React.RefObject<HTMLCanvasElement | null>;
  overlayChildren?: React.ReactNode;
}

export function SlideViewer({
  slide,
  canPresent,
  files,
  onSlideUpdate,
  onUploadFile,
  pdfCanvasRefExternal,
  overlayChildren,
}: Props) {
  const internalPdfRef = useRef<HTMLCanvasElement | null>(null);
  const pdfCanvasRef = pdfCanvasRefExternal || internalPdfRef;
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [docPages, setDocPages] = useState<string[]>([]);
  const [docLoading, setDocLoading] = useState(false);
  const [docError, setDocError] = useState('');
  const [docZoom, setDocZoom] = useState(100);
  const [showLibrary, setShowLibrary] = useState(false);
  const [uploading, setUploading] = useState(false);

  const lowerName = (slide.fileName || slide.fileUrl || '').toLowerCase();
  const isPdf = slide.fileMime === 'application/pdf' || lowerName.endsWith('.pdf');
  const isImage = slide.fileMime.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(lowerName);
  const isDocPreview =
    /\.(docx|doc|txt|md|csv|json|log)$/i.test(lowerName) ||
    slide.fileMime.includes('wordprocessingml') ||
    slide.fileMime === 'application/msword' ||
    slide.fileMime.startsWith('text/');

  // Load PDF when URL changes
  useEffect(() => {
    if (slide.mode !== 'slides' || !slide.fileUrl || !isPdf) {
      pdfDocRef.current = null;
      return;
    }
    let cancelled = false;
    setPdfLoading(true);
    pdfjsLib
      .getDocument(slide.fileUrl)
      .promise.then((doc) => {
        if (cancelled) return;
        pdfDocRef.current = doc;
        if (canPresent && doc.numPages !== slide.totalPages) {
          onSlideUpdate({ totalPages: doc.numPages });
        }
        renderPdfPage(doc, slide.page);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setPdfLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slide.fileUrl, slide.fileMime, slide.mode, isPdf]);

  // Load Word (.docx) or Text (.txt/.md/.csv) preview when URL changes
  useEffect(() => {
    if (slide.mode !== 'slides' || (!slide.fileUrl && !slide.inlineDocPages?.length) || isPdf || isImage || !isDocPreview) {
      setDocPages([]);
      setDocError('');
      return;
    }
    if (slide.inlineDocPages && slide.inlineDocPages.length > 0) {
      setDocPages(slide.inlineDocPages);
      setDocError('');
      setDocLoading(false);
      return;
    }
    let cancelled = false;
    setDocLoading(true);
    setDocError('');
    apiFetch<{ type?: string; pages?: string[]; totalPages?: number; message?: string; error?: string }>(
      `/api/files/preview?url=${encodeURIComponent(slide.fileUrl)}`
    )
      .then((data) => {
        if (cancelled) return;
        if (data.error) {
          setDocError(data.error);
          setDocPages([]);
        } else if (data.type === 'unsupported_doc') {
          setDocError(data.message || 'فرمت قدیمی .doc پشتیبانی نمی‌شود.');
          setDocPages([]);
        } else {
          const pages = data.pages || [];
          setDocPages(pages);
          if (canPresent && pages.length > 0) {
            const totalSize = pages.reduce((acc, pg) => acc + pg.length, 0);
            const patch: Partial<SlideState> = {};
            if (pages.length !== slide.totalPages) patch.totalPages = pages.length;
            if (IS_STATIC_MODE && totalSize <= 260_000) patch.inlineDocPages = pages;
            if (Object.keys(patch).length > 0) onSlideUpdate(patch);
          }
        }
      })
      .catch(() => {
        if (!cancelled) setDocError('خطا در بارگذاری سند.');
      })
      .finally(() => {
        if (!cancelled) setDocLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slide.fileUrl, slide.fileMime, slide.mode, slide.inlineDocPages, isPdf, isImage, isDocPreview]);

  const renderPdfPage = async (doc: pdfjsLib.PDFDocumentProxy, pageNum: number) => {
    const canvas = pdfCanvasRef.current;
    if (!canvas) return;
    const p = Math.max(1, Math.min(doc.numPages, pageNum));
    const page = await doc.getPage(p);
    const viewport = page.getViewport({ scale: 1.5 });
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    await page.render({ canvasContext: ctx, viewport }).promise;
  };

  useEffect(() => {
    if (pdfDocRef.current && slide.mode === 'slides' && isPdf) {
      renderPdfPage(pdfDocRef.current, slide.page);
    }
  }, [slide.page, isPdf]);

  // Sync remote video/audio playback
  useEffect(() => {
    const el = mediaRef.current;
    if (!el || slide.mode !== 'media') return;
    if (Math.abs(el.currentTime - slide.mediaTime) > 1.8) {
      el.currentTime = slide.mediaTime;
    }
    if (slide.mediaPlaying && el.paused) el.play().catch(() => {});
    if (!slide.mediaPlaying && !el.paused) el.pause();
  }, [slide.mediaPlaying, slide.mediaTime, slide.mode]);

  const openFileOnStage = (f: UploadedFile) => {
    setShowLibrary(false);
    if (f.mime_type.startsWith('video/') || f.mime_type.startsWith('audio/')) {
      onSlideUpdate({
        mode: 'media',
        fileUrl: f.url,
        fileName: f.original_name,
        fileMime: f.mime_type,
        page: 1,
        totalPages: 1,
        mediaPlaying: false,
        mediaTime: 0,
        inlineDocPages: undefined,
      });
    } else {
      onSlideUpdate({
        mode: 'slides',
        fileUrl: f.url,
        fileName: f.original_name,
        fileMime: f.mime_type,
        page: 1,
        totalPages: 1,
        inlineDocPages: undefined,
      });
    }
  };

  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setUploading(true);
    const uploaded = await onUploadFile(f);
    setUploading(false);
    e.target.value = '';
    if (uploaded) openFileOnStage(uploaded);
  };

  const bSlide = BUILTIN_SLIDES[Math.max(0, Math.min(BUILTIN_SLIDES.length - 1, slide.page - 1))];

  return (
    <div className="relative w-full h-full flex flex-col">
      {/* Main Stage */}
      <div className="relative flex-1 min-h-0 rounded-xl overflow-hidden bg-[#071021] border border-white/10 flex items-center justify-center">
        {slide.mode === 'builtin' && (
          <div className="w-full h-full p-6 sm:p-10 flex flex-col justify-between bg-gradient-to-br from-[#09162b] via-[#0b1222] to-[#050a14] text-white overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-[11px] font-bold px-3 py-1 rounded-full border"
                style={{ color: bSlide.accent, borderColor: `${bSlide.accent}55`, backgroundColor: `${bSlide.accent}18` }}
              >
                {bSlide.tag}
              </span>
              <span className="font-mono text-xs text-slate-400" dir="ltr">
                SLIDE {bSlide.num} / 0{BUILTIN_SLIDES.length}
              </span>
            </div>

            <div className="my-auto py-4 space-y-5 max-w-4xl">
              <div>
                <h2 className="text-xl sm:text-3xl lg:text-4xl font-black leading-snug">{bSlide.title}</h2>
                <p className="text-xs sm:text-sm text-slate-300 mt-1.5">{bSlide.subtitle}</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {bSlide.points.map((pt, i) => (
                  <div
                    key={i}
                    className="p-4 rounded-2xl bg-white/[0.04] border border-white/10"
                    style={{ borderTop: `3px solid ${bSlide.accent}` }}
                  >
                    <div className="font-bold text-sm text-white">{pt.h}</div>
                    <p className="text-xs text-slate-300 mt-1.5 leading-6">{pt.p}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="text-[11px] text-slate-500 flex items-center justify-between border-t border-white/10 pt-3">
              <span>ارائه همگام‌شده زنده • با کلیدهای پایین ورق بزنید</span>
              <span>غیرمشمول در سقف ویدیوی همزمان</span>
            </div>
          </div>
        )}

        {slide.mode === 'slides' && isPdf && (
          <div className="w-full h-full flex items-center justify-center p-2 overflow-auto bg-slate-900">
            {pdfLoading && <div className="text-xs text-cyan-400">در حال بارگذاری صفحه PDF...</div>}
            <canvas ref={pdfCanvasRef} className="max-w-full max-h-full object-contain rounded shadow-xl" />
          </div>
        )}

        {slide.mode === 'web' && slide.webUrl && (
          <div className="w-full h-full flex flex-col bg-slate-950">
            <div className="px-3 py-1.5 bg-violet-500/15 border-b border-violet-400/30 flex items-center justify-between gap-2 text-[11px] shrink-0">
              <span className="text-violet-200 font-bold truncate" dir="ltr">
                🌐 {slide.fileName || slide.webUrl}
              </span>
              <a
                href={slide.webUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-0.5 rounded-lg bg-violet-500 hover:bg-violet-400 text-white font-bold text-[10px] shrink-0"
              >
                باز کردن در تب جدید ↗
              </a>
            </div>
            <iframe
              src={slide.webUrl}
              title={slide.fileName || 'صفحه وب اشتراکی'}
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
              referrerPolicy="no-referrer"
              className="flex-1 w-full bg-white border-0"
            />
          </div>
        )}

        {slide.mode === 'slides' && isImage && (
          <img
            src={slide.fileUrl}
            alt={slide.fileName}
            className="max-w-full max-h-full object-contain select-none"
          />
        )}

        {slide.mode === 'slides' && !isImage && !isPdf && isDocPreview && (
          <div className="w-full h-full overflow-auto bg-slate-900/95 p-3 sm:p-6 flex flex-col items-center">
            {docLoading ? (
              <div className="m-auto text-xs text-cyan-400">در حال تبدیل و نمایش سند Word / متنی...</div>
            ) : docError ? (
              <div className="m-auto max-w-md text-center p-6 rounded-2xl bg-white/5 border border-white/10 space-y-3 text-slate-200">
                <Presentation className="w-12 h-12 text-amber-400 mx-auto" />
                <div className="font-bold text-sm">{slide.fileName}</div>
                <p className="text-xs text-slate-300 leading-6">{docError}</p>
                <a
                  href={slide.fileUrl}
                  download={slide.fileName}
                  className="inline-block px-4 py-2 rounded-xl bg-cyan-500 text-white text-xs font-bold"
                >
                  دانلود فایل
                </a>
              </div>
            ) : (
              <div className="w-full max-w-3xl bg-white text-slate-900 rounded-xl shadow-2xl p-5 sm:p-10 min-h-[85%] relative">
                <div className="flex items-center justify-between text-[11px] text-slate-500 pb-3 mb-4 border-b border-slate-200">
                  <span className="font-bold text-blue-700 truncate">📄 {slide.fileName}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setDocZoom((z) => Math.max(75, z - 10))}
                      className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 font-bold cursor-pointer"
                    >
                      −
                    </button>
                    <span>{toFaDigits(docZoom)}٪</span>
                    <button
                      type="button"
                      onClick={() => setDocZoom((z) => Math.min(150, z + 10))}
                      className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 font-bold cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
                <div
                  dir="auto"
                  style={{ fontSize: `${docZoom}%` }}
                  className="docx-sheet leading-8 text-right"
                  dangerouslySetInnerHTML={{
                    __html: docPages[Math.max(0, Math.min(docPages.length - 1, slide.page - 1))] || '',
                  }}
                />
                {docPages.length > 1 && (
                  <div className="mt-6 pt-3 border-t border-slate-200 text-center text-[11px] text-slate-400">
                    صفحه {toFaDigits(Math.min(slide.page, docPages.length))} از {toFaDigits(docPages.length)}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {slide.mode === 'slides' && !isImage && !isPdf && !isDocPreview && (
          <div className="text-center p-8 space-y-3 text-slate-200">
            <Presentation className="w-14 h-14 text-cyan-400 mx-auto" />
            <div className="font-bold text-base">{slide.fileName}</div>
            <p className="text-xs text-slate-400">
              فایل برای همه اعضای اتاق به اشتراک گذاشته شده است. برای نمایش صفحه‌به‌صفحه، فایل را با فرمت PDF، Word (.docx) یا تصویر آپلود کنید.
            </p>
            <a
              href={slide.fileUrl}
              download={slide.fileName}
              className="inline-block px-4 py-2 rounded-xl bg-cyan-500 text-white text-xs font-bold"
            >
              دانلود فایل
            </a>
          </div>
        )}

        {slide.mode === 'media' && slide.fileMime.startsWith('video/') && (
          <video
            ref={mediaRef as React.RefObject<HTMLVideoElement>}
            src={slide.fileUrl}
            controls={canPresent}
            onPlay={(e) => canPresent && onSlideUpdate({ mediaPlaying: true, mediaTime: e.currentTarget.currentTime })}
            onPause={(e) => canPresent && onSlideUpdate({ mediaPlaying: false, mediaTime: e.currentTarget.currentTime })}
            onSeeked={(e) => canPresent && onSlideUpdate({ mediaTime: e.currentTarget.currentTime })}
            className="w-full h-full max-h-full bg-black"
          />
        )}

        {slide.mode === 'media' && slide.fileMime.startsWith('audio/') && (
          <div className="p-8 text-center space-y-4 w-full max-w-md">
            <Film className="w-12 h-12 text-cyan-400 mx-auto" />
            <div className="font-bold text-sm text-white">{slide.fileName}</div>
            <audio
              ref={mediaRef as React.RefObject<HTMLAudioElement>}
              src={slide.fileUrl}
              controls={canPresent}
              onPlay={(e) => canPresent && onSlideUpdate({ mediaPlaying: true, mediaTime: e.currentTarget.currentTime })}
              onPause={(e) => canPresent && onSlideUpdate({ mediaPlaying: false, mediaTime: e.currentTarget.currentTime })}
              className="w-full"
            />
          </div>
        )}

        {/* Magic Board Transparent Annotation Overlay */}
        {slide.magicBoardOverlay && overlayChildren && (
          <div className="absolute inset-0 z-20">{overlayChildren}</div>
        )}

        {/* File Library Drawer inside stage */}
        {showLibrary && (
          <div className="absolute inset-0 z-30 bg-slate-950/92 backdrop-blur-md p-5 flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="font-bold text-sm text-white">مرکز فایل‌ها و اسلایدهای اتاق</div>
              <button onClick={() => setShowLibrary(false)} className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-3 space-y-2">
              <button
                onClick={() => {
                  setShowLibrary(false);
                  onSlideUpdate({ mode: 'builtin', fileName: 'ارائه آماده کلاس آنلاین', page: 1, totalPages: BUILTIN_SLIDES.length });
                }}
                className="w-full p-3 rounded-xl border border-cyan-500/30 bg-cyan-500/10 text-right flex items-center justify-between text-xs text-white hover:bg-cyan-500/20 cursor-pointer"
              >
                <span className="font-bold">✨ ارائه آماده ۵ اسلایدی (امنیت سایبری و راهنمای کلاس)</span>
                <span className="text-cyan-300">نمایش</span>
              </button>
              {files.map((f) => (
                <div
                  key={f.id}
                  className="p-3 rounded-xl border border-white/10 bg-white/5 flex items-center justify-between gap-3 text-xs text-slate-200"
                >
                  <div className="truncate">
                    <div className="font-semibold truncate">{f.original_name}</div>
                    <div className="text-[10px] text-slate-400">{f.category} • {formatBytes(f.size_bytes)}</div>
                  </div>
                  <button
                    onClick={() => openFileOnStage(f)}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-600 text-white font-bold shrink-0 cursor-pointer"
                  >
                    پخش روی صحنه
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Slide Controls Bar */}
      {!slide.magicBoardOverlay && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-900/95 border border-white/15 text-xs text-slate-200">
          <div className="flex items-center gap-2 truncate">
            <span className="truncate max-w-[200px] font-semibold text-cyan-300">{slide.fileName}</span>
            {(slide.mode === 'builtin' || slide.totalPages > 1) && (
              <div className="flex items-center gap-1 bg-slate-800 px-1.5 py-0.5 rounded-lg border border-white/10">
                <button
                  disabled={!canPresent || slide.page <= 1}
                  onClick={() => onSlideUpdate({ page: Math.max(1, slide.page - 1) })}
                  className="p-0.5 disabled:opacity-30 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <span className="px-1 font-mono text-[11px]">
                  {toFaDigits(slide.page)} / {toFaDigits(slide.totalPages)}
                </span>
                <button
                  disabled={!canPresent || slide.page >= slide.totalPages}
                  onClick={() => onSlideUpdate({ page: Math.min(slide.totalPages, slide.page + 1) })}
                  className="p-0.5 disabled:opacity-30 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {canPresent && (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => onSlideUpdate({ magicBoardOverlay: !slide.magicBoardOverlay })}
                className="px-2.5 py-1 rounded-lg bg-violet-500/20 border border-violet-500/40 text-violet-200 hover:bg-violet-500/30 font-bold flex items-center gap-1 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                تخته جادویی (نوشتن روی اسلاید)
              </button>
              <button
                onClick={() => setShowLibrary(true)}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 flex items-center gap-1 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                فایل‌ها ({toFaDigits(files.length)})
              </button>
              <label className="px-2.5 py-1 rounded-lg bg-cyan-500 hover:bg-cyan-600 text-white font-bold flex items-center gap-1 cursor-pointer">
                <FileUp className="w-3.5 h-3.5" />
                {uploading ? 'آپلود...' : 'آپلود PDF / Word / عکس'}
                <input
                  type="file"
                  accept=".pdf,.docx,.doc,.txt,.md,.csv,image/*,video/*,audio/*,.ppt,.pptx,.svg"
                  onChange={handleFileInput}
                  className="hidden"
                />
              </label>
            </div>
          )}
        </div>
      )}

      {slide.magicBoardOverlay && canPresent && (
        <button
          onClick={() => onSlideUpdate({ magicBoardOverlay: false })}
          className="absolute top-3 left-3 z-40 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold shadow-xl flex items-center gap-1 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" /> خروج از تخته جادویی
        </button>
      )}
    </div>
  );
}
