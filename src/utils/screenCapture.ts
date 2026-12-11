// Unified W3C Screen Capture, Android MediaProjection APK Bridge & Wireless TV Cast engine.
// Calls getDisplayMedia SYNCHRONOUSLY inside the user's tap gesture with minimal constraints
// so browsers NEVER waste transient user activation before showing the OS permission dialog,
// then applies desired resolution/frameRate via track.applyConstraints() after approval.

export type MirrorQualityPreset = 'hd' | 'balanced' | 'low';

export type DevicePlatform = 'samsung' | 'xiaomi' | 'android' | 'ios' | 'desktop';

export type ScreenCaptureErrorCode =
  | 'INSECURE_CONTEXT'
  | 'IFRAME_POLICY'
  | 'PERMISSION_DENIED'
  | 'AUDIO_UNSUPPORTED'
  | 'GESTURE_REQUIRED'
  | 'HARDWARE_BUSY'
  | 'NOT_SUPPORTED_BROWSER'
  | 'UNKNOWN';

export interface ScreenCaptureResult {
  ok: boolean;
  stream?: MediaStream;
  usedAudio?: boolean;
  source?: 'w3c' | 'legacy' | 'android-bridge';
  code?: ScreenCaptureErrorCode;
  message?: string;
  detail?: string;
}

type LegacyNavigator = Navigator & {
  getDisplayMedia?: (constraints?: DisplayMediaStreamOptions) => Promise<MediaStream>;
  userActivation?: { isActive?: boolean; hasBeenActive?: boolean };
};

interface NativeAndroidBridge {
  /** Native APK/WebView version string (e.g. "2.0.0"). */
  getAppVersion?: () => string;
  /** Native APK edition: "creator" (full admin/creator app) or "teacher" (locked classroom-only app). */
  getAppEdition?: () => string;
  /** Native APK/WebView handler that launches MediaProjectionManager.createScreenCaptureIntent() (exact AnyDesk popup!). */
  requestScreenCapture?: (quality?: string, includeAudio?: boolean) => Promise<MediaStream | string | boolean> | boolean | void;
  stopScreenCapture?: () => void;
  openCastSettings?: () => void;
}

export type AndroidAppEdition = 'creator' | 'teacher' | 'student' | 'manager' | null;

export const ANDROID_CREATOR_PACKAGE = 'ir.novara.creator';
export const ANDROID_TEACHER_PACKAGE = 'ir.novara.teacher';
export const ANDROID_STUDENT_PACKAGE = 'ir.novara.student';
export const ANDROID_MANAGER_PACKAGE = 'ir.novara.manager';
/** Default package targeted from teacher classroom pages (always the locked Teacher edition). */
export const ANDROID_APP_PACKAGE = ANDROID_TEACHER_PACKAGE;

export const ANDROID_CREATOR_APK_DOWNLOAD_URL =
  'https://github.com/navidsad1391-boop/Class/releases/latest/download/NOVARA-Creator.apk';
export const ANDROID_TEACHER_APK_DOWNLOAD_URL =
  'https://github.com/navidsad1391-boop/Class/releases/latest/download/NOVARA-Teacher.apk';
export const ANDROID_STUDENT_APK_DOWNLOAD_URL =
  'https://github.com/navidsad1391-boop/Class/releases/latest/download/NOVARA-Student.apk';
/** Default APK link shown inside teacher classroom pages (locked Teacher edition, never Creator). */
export const ANDROID_APK_DOWNLOAD_URL = ANDROID_TEACHER_APK_DOWNLOAD_URL;
export const ANDROID_RELEASES_URL = 'https://github.com/navidsad1391-boop/Class/releases';
export const ANDROID_APP_SOURCE_URL = 'https://github.com/navidsad1391-boop/Class/tree/main/android-app';

/** True when currently opened inside any NOVARA Android APK (creator, teacher, or student). */
export function isInsideNOVARAAndroidApp(): boolean {
  return hasAndroidMediaProjectionBridge();
}

/** Detect which Android APK edition is hosting the page: 'creator', 'teacher', 'student', or null (browser). */
export function getAndroidAppEdition(): AndroidAppEdition {
  if (typeof window !== 'undefined') {
    const w = window as BridgeWindow;
    try {
      const raw = (w.NOVARAAndroid?.getAppEdition?.() || w.NavidClassAndroid?.getAppEdition?.() || w.AndroidBridge?.getAppEdition?.() || '')
        .toString()
        .trim()
        .toLowerCase();
      if (raw === 'creator' || raw === 'teacher' || raw === 'student' || raw === 'manager') return raw;
    } catch {
      // ignore
    }
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const m = ua.match(/(?:NOVARAEdition|NavidClassEdition)\/(creator|teacher|student|manager)\b/i);
  if (m) return m[1].toLowerCase() as Exclude<AndroidAppEdition, null>;
  return null;
}

/** True ONLY inside the locked Teacher Android APK (`ir.novara.teacher` — classroom-only, no free use). */
export function isTeacherOnlyAndroidApp(): boolean {
  return getAndroidAppEdition() === 'teacher';
}

/** True ONLY inside the locked Student Android APK (`ir.novara.student` — guest join, share only when teacher allows). */
export function isStudentOnlyAndroidApp(): boolean {
  return getAndroidAppEdition() === 'student';
}

/** True ONLY inside the Creator/Admin Android APK (`ir.novara.creator` — full dashboard + room creation). */
export function isCreatorAndroidApp(): boolean {
  return getAndroidAppEdition() === 'creator';
}

/** True ONLY inside the locked School Manager Android APK (`ir.novara.manager` — own school dashboard only). */
export function isManagerOnlyAndroidApp(): boolean {
  return getAndroidAppEdition() === 'manager';
}

/** Returns installed Android APK version string when running inside the app, else null. */
export function getAndroidAppVersion(): string | null {
  if (typeof window === 'undefined') return null;
  const w = window as BridgeWindow;
  try {
    const v = w.NOVARAAndroid?.getAppVersion?.() || w.NavidClassAndroid?.getAppVersion?.() || w.AndroidBridge?.getAppVersion?.();
    if (v && typeof v === 'string') return v;
  } catch {
    // ignore
  }
  const m = (typeof navigator !== 'undefined' ? navigator.userAgent : '').match(/(?:NOVARAAndroid|NavidClassAndroid)\/([0-9.]+)/);
  return m ? m[1] : null;
}

function sanitizeRoomUrlForDeepLink(rawUrl: string): string {
  const fallback = 'https://navidsad1391-boop.github.io/Class/';
  if (!rawUrl || typeof rawUrl !== 'string') return fallback;
  try {
    const parsed = new URL(rawUrl, fallback);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return fallback;
    if (
      parsed.href.startsWith('https://navidsad1391-boop.github.io/Class') ||
      (typeof window !== 'undefined' && parsed.origin === window.location.origin)
    ) {
      return parsed.href;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

/**
 * Build an Android deep link opening the exact classroom URL straight inside the installed
 * NOVARA APK (`ir.novara.teacher` by default, or `ir.novara.creator` for owner).
 */
export function buildAndroidAppDeepLink(
  roomUrl: string,
  edition: 'teacher' | 'creator' | 'student' = 'teacher',
  fallbackUrl?: string
): {
  intentUrl: string;
  schemeUrl: string;
  packageName: string;
  scheme: string;
} {
  const safeRoom = sanitizeRoomUrlForDeepLink(roomUrl);
  const encRoom = encodeURIComponent(safeRoom);
  const pkg =
    edition === 'creator'
      ? ANDROID_CREATOR_PACKAGE
      : edition === 'student'
        ? ANDROID_STUDENT_PACKAGE
        : ANDROID_TEACHER_PACKAGE;
  const scheme =
    edition === 'creator'
      ? 'novara-creator'
      : edition === 'student'
        ? 'novara-student'
        : 'novara-teacher';
  const defaultFallback =
    edition === 'creator'
      ? ANDROID_CREATOR_APK_DOWNLOAD_URL
      : edition === 'student'
        ? ANDROID_STUDENT_APK_DOWNLOAD_URL
        : ANDROID_TEACHER_APK_DOWNLOAD_URL;
  const encFallback = encodeURIComponent(fallbackUrl || defaultFallback);
  return {
    packageName: pkg,
    scheme,
    schemeUrl: `${scheme}://open?url=${encRoom}`,
    intentUrl: `intent://open?url=${encRoom}#Intent;scheme=${scheme};package=${pkg};S.browser_fallback_url=${encFallback};end`,
  };
}

/** Launch the current classroom inside the installed NOVARA Android APK (teacher, student, or creator). */
export function openCurrentRoomInAndroidApp(
  roomUrl?: string,
  edition: 'teacher' | 'creator' | 'student' = 'teacher'
): { ok: boolean; message: string; url: string } {
  const target =
    roomUrl || (typeof window !== 'undefined' ? window.location.href : 'https://navidsad1391-boop.github.io/Class/');
  const { intentUrl, schemeUrl } = buildAndroidAppDeepLink(target, edition);
  const plat = detectDevicePlatform();
  const isAndroid = plat === 'samsung' || plat === 'xiaomi' || plat === 'android';
  const href = isAndroid ? intentUrl : schemeUrl;
  const editionLabel =
    edition === 'creator' ? 'نسخه سازنده' : edition === 'student' ? 'نسخه دانش‌آموز' : 'نسخه مدرس';

  if (typeof document !== 'undefined' && isAndroid) {
    try {
      const a = document.createElement('a');
      a.href = href;
      a.rel = 'noopener noreferrer';
      a.click();
      return {
        ok: true,
        url: href,
        message: `در حال باز کردن همین کلاس در برنامه اندروید (${editionLabel})... اگر نصب نیست فایل APK دانلود می‌شود.`,
      };
    } catch {
      // ignore
    }
  }
  return {
    ok: false,
    url:
      edition === 'creator'
        ? ANDROID_CREATOR_APK_DOWNLOAD_URL
        : edition === 'student'
          ? ANDROID_STUDENT_APK_DOWNLOAD_URL
          : ANDROID_TEACHER_APK_DOWNLOAD_URL,
    message: `برنامه اندروید (${editionLabel}) مخصوص گوشی‌های سامسونگ، شیائومی و اندروید است؛ روی لپ‌تاپ مستقیم از همین سایت استفاده کنید.`,
  };
}

/** True when a YYYY-MM-DD or ISO room license expiry timestamp has passed (end of expiry day inclusive). */
export function isRoomLicenseExpired(expiresAt?: string | null, nowMs = Date.now()): boolean {
  const raw = String(expiresAt || '').trim();
  if (!raw) return false;
  let ts = NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    ts = Date.parse(`${raw}T23:59:59.999Z`);
  } else {
    ts = Date.parse(raw);
  }
  if (!Number.isFinite(ts)) return false;
  return nowMs > ts;
}

type BridgeWindow = Window & {
  NOVARAAndroid?: NativeAndroidBridge;
  NavidClassAndroid?: NativeAndroidBridge;
  AndroidBridge?: NativeAndroidBridge;
  Capacitor?: {
    Plugins?: {
      ScreenCapture?: {
        requestScreenCapture?: (opts?: { quality?: string; audio?: boolean }) => Promise<{ granted?: boolean; stream?: MediaStream }>;
      };
    };
  };
  __navidClassResolveMediaProjection?: (payload: {
    ok: boolean;
    mode?: 'frames' | 'gdm';
    width?: number;
    height?: number;
    error?: string;
    stream?: MediaStream;
  }) => void;
  __navidClassOnAndroidScreenFrame?: (dataUrlOrBase64: string) => void;
  __navidClassOnAndroidScreenStopped?: () => void;
};

let activeAndroidBridgeCleanup: (() => void) | null = null;

/**
 * Turn live JPEG frames captured by Android's `MediaProjection` + `VirtualDisplay` + `ImageReader`
 * (`ScreenCaptureService.kt` — identical OS mechanism to AnyDesk!) into a standard live WebRTC `MediaStream`.
 */
export function createAndroidFrameBridgeStream(
  quality: MirrorQualityPreset = 'balanced',
  initW = 720,
  initH = 1280
): MediaStream | null {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;
  if (activeAndroidBridgeCleanup) {
    activeAndroidBridgeCleanup();
    activeAndroidBridgeCleanup = null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(160, Math.min(1920, initW || 720));
  canvas.height = Math.max(160, Math.min(1920, initH || 1280));
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;
  ctx.fillStyle = '#020617';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const captureFn =
    canvas.captureStream ||
    (canvas as HTMLCanvasElement & { mozCaptureStream?: (fps?: number) => MediaStream }).mozCaptureStream;
  if (typeof captureFn !== 'function') return null;

  const targetFps = quality === 'hd' ? 18 : quality === 'low' ? 10 : 14;
  const stream = captureFn.call(canvas, targetFps);
  const w = window as BridgeWindow;
  let closed = false;
  let decoding = false;
  let queuedFrame: string | null = null;

  const drawDataUrl = (raw: string) => {
    if (closed || !raw) return;
    if (decoding) {
      // Always keep ONLY the freshest screen frame (zero lag backlog!)
      queuedFrame = raw;
      return;
    }
    decoding = true;
    const src = raw.startsWith('data:') ? raw : `data:image/jpeg;base64,${raw}`;
    const img = new Image();
    img.onload = () => {
      if (!closed && img.naturalWidth > 0 && img.naturalHeight > 0) {
        if (canvas.width !== img.naturalWidth || canvas.height !== img.naturalHeight) {
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      }
      decoding = false;
      if (queuedFrame && !closed) {
        const next = queuedFrame;
        queuedFrame = null;
        drawDataUrl(next);
      }
    };
    img.onerror = () => {
      decoding = false;
      queuedFrame = null;
    };
    img.src = src;
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    queuedFrame = null;
    delete w.__navidClassOnAndroidScreenFrame;
    delete w.__navidClassOnAndroidScreenStopped;
    if (activeAndroidBridgeCleanup === cleanup) activeAndroidBridgeCleanup = null;
  };

  w.__navidClassOnAndroidScreenFrame = drawDataUrl;
  w.__navidClassOnAndroidScreenStopped = () => {
    cleanup();
    stream.getTracks().forEach((t) => {
      try {
        t.stop();
        t.dispatchEvent?.(new Event('ended'));
        if (typeof t.onended === 'function') t.onended(new Event('ended'));
      } catch {
        // ignore
      }
    });
  };

  const vTrack = stream.getVideoTracks()[0];
  if (vTrack) {
    const origStop = vTrack.stop.bind(vTrack);
    vTrack.stop = () => {
      cleanup();
      origStop();
    };
  }
  activeAndroidBridgeCleanup = cleanup;
  return stream;
}

/** Identify user platform so Samsung (Smart View) & Xiaomi (Cast) get tailored options & guidance. */
export function detectDevicePlatform(): DevicePlatform {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) {
    if (/SamsungBrowser|\bSM-[A-Z0-9]+|\bGT-[A-Z0-9]+|SAMSUNG/i.test(ua)) return 'samsung';
    if (/MiuiBrowser|XiaoMi|Redmi|POCO|\bMi\s?[0-9A-Z]/i.test(ua)) return 'xiaomi';
    return 'android';
  }
  return 'desktop';
}

/** True when the page is running inside an Android APK/WebView wrapper exposing MediaProjection. */
export function hasAndroidMediaProjectionBridge(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as BridgeWindow;
  return Boolean(
    typeof w.NOVARAAndroid?.requestScreenCapture === 'function' ||
      typeof w.AndroidBridge?.requestScreenCapture === 'function' ||
      typeof w.Capacitor?.Plugins?.ScreenCapture?.requestScreenCapture === 'function'
  );
}

/** Pure feature detection for standard, legacy, and native Android MediaProjection bridge APIs. */
export function hasDisplayCaptureApi(): boolean {
  if (hasAndroidMediaProjectionBridge()) return true;
  if (typeof navigator === 'undefined') return false;
  if (navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function') {
    return true;
  }
  if (typeof (navigator as LegacyNavigator).getDisplayMedia === 'function') {
    return true;
  }
  return false;
}

/**
 * Check whether requesting `audio: true` on the very first getDisplayMedia() prompt is safe.
 * Desktop Chromium supports tab/system audio in the picker; Safari, Firefox, and mobile engines
 * often reject `audio: true` before showing the picker and consume the user gesture!
 */
export function supportsSystemAudioHint(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  if (isMobile) return false;
  const isChromium = /Chrome|Chromium|Edg|OPR|Brave/i.test(ua) && !/Firefox|FxiOS/i.test(ua);
  return isChromium;
}

/** True when embedded inside a cross-origin or same-origin iframe. */
export function isEmbeddedInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/** Apply preferred quality constraints AFTER permission is granted (never blocks the OS prompt!). */
export async function applyMirrorQualityConstraints(
  stream: MediaStream,
  quality: MirrorQualityPreset
): Promise<void> {
  const videoTrack = stream.getVideoTracks()[0];
  if (!videoTrack) return;
  try {
    if ('contentHint' in videoTrack) {
      videoTrack.contentHint = 'detail';
    }
  } catch {
    // ignore unsupported property
  }
  if (typeof videoTrack.applyConstraints !== 'function') return;
  const preset =
    quality === 'hd'
      ? { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }
      : quality === 'low'
        ? { width: { ideal: 854 }, height: { ideal: 480 }, frameRate: { ideal: 15 } }
        : { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24 } };
  try {
    await videoTrack.applyConstraints(preset);
  } catch {
    // Some mobile/Safari tracks ignore ideal resolution changes — keep active stream cleanly
  }
}

function buildUnsupportedBrowserMessage(): string {
  const plat = detectDevicePlatform();
  if (plat === 'samsung') {
    return 'در گوشی سامسونگ، خود مرورگر (Chrome / Samsung Internet) مجوز سیستمی ضبط صفحه اندروید (MediaProjection) را به هیچ وب‌سایتی نمی‌دهد. برای پخش روی تلویزیون از Smart View گوشی یا دکمه Cast زیر استفاده کنید؛ و برای پخش صفحه داخل کلاس، با «دوربین زنده پشت گوشی»، «لپ‌تاپ/ویندوز» یا اپلیکیشن اندروید متصل به MediaProjection وارد شوید.';
  }
  if (plat === 'xiaomi') {
    return 'در گوشی شیائومی، خود مرورگر (Chrome / Mi Browser) مجوز سیستمی ضبط صفحه اندروید (MediaProjection) را به هیچ وب‌سایتی نمی‌دهد. برای پخش روی تلویزیون از Cast (ارسال بی‌سیم) گوشی یا دکمه زیر استفاده کنید؛ و برای پخش صفحه داخل کلاس، با «دوربین زنده پشت گوشی»، «لپ‌تاپ/ویندوز» یا اپلیکیشن اندروید متصل به MediaProjection وارد شوید.';
  }
  if (plat === 'android') {
    return 'مرورگر فعلی اندروید مجوز ضبط زنده کل صفحه (MediaProjection / getDisplayMedia) را به صفحات وب نمی‌دهد. روی ویندوز/لپ‌تاپ یا داخل نسخه اپ اندروید پنجره مجوز فوری باز می‌شود؛ روی گوشی می‌توانید از Cast، دوربین زنده پشت گوشی یا عکس/وب/PDF استفاده کنید.';
  }
  return 'مرورگر فعلی شما API مجوز ضبط صفحه (getDisplayMedia) را ارائه نمی‌دهد. در ویندوز/لپ‌تاپ (Chrome/Edge/Firefox/Safari) یا Safari iOS 27+ پنجره مجوز بلافاصله باز می‌شود.';
}

function classifyCaptureError(err: unknown, triedAudio: boolean): ScreenCaptureResult {
  const domErr = err as { name?: string; message?: string } | null;
  const name = domErr?.name || '';
  const rawMsg = domErr?.message || '';
  const lower = rawMsg.toLowerCase();

  if (lower.includes('permissions policy') || lower.includes('feature policy') || lower.includes('disallowed')) {
    return {
      ok: false,
      code: 'IFRAME_POLICY',
      message:
        'سایت داخل کادر (iframe) باز شده و سیاست مرورگر جلوی پنجره مجوز آینه‌سازی را گرفته است. روی «باز کردن در تب جدید» بزنید.',
      detail: rawMsg || name,
    };
  }

  if (name === 'InvalidStateError' || lower.includes('user gesture') || lower.includes('transient activation')) {
    return {
      ok: false,
      code: 'GESTURE_REQUIRED',
      message: 'برای نمایش پنجره مجوز، لطفاً یک بار دیگر مستقیم روی دکمه آینه‌سازی بزنید.',
      detail: rawMsg || name,
    };
  }

  if (triedAudio && (name === 'NotSupportedError' || name === 'TypeError' || name === 'OverconstrainedError')) {
    return {
      ok: false,
      code: 'AUDIO_UNSUPPORTED',
      message:
        'این مرورگر ضبط صدای سیستم را همراه صفحه پشتیبانی نمی‌کند. تیک «صدای سیستم» را بردارید و دوباره تلاش کنید.',
      detail: rawMsg || name,
    };
  }

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    if (isEmbeddedInIframe() && (lower.includes('display-capture') || lower.includes('permission'))) {
      return {
        ok: false,
        code: 'IFRAME_POLICY',
        message: 'مرورگر در حالت کادر (iframe) اجازه نمایش پیام مجوز صفحه را نداد. کلاس را در تب جدید باز کنید.',
        detail: rawMsg || name,
      };
    }
    return {
      ok: false,
      code: 'PERMISSION_DENIED',
      message: 'مجوز آینه‌سازی صفحه لغو یا رد شد.',
      detail: rawMsg || name,
    };
  }

  if (name === 'NotReadableError' || name === 'AbortError' || name === 'TrackStartError') {
    return {
      ok: false,
      code: 'HARDWARE_BUSY',
      message: 'سیستم‌عامل نتوانست تصویر صفحه را ارسال کند (احتمالاً برنامه دیگری در حال ضبط صفحه است یا دسترسی ضبط سیستم بسته است).',
      detail: rawMsg || name,
    };
  }

  if (name === 'NotSupportedError' || name === 'TypeError' || name === 'NotFoundError') {
    return {
      ok: false,
      code: 'NOT_SUPPORTED_BROWSER',
      message: buildUnsupportedBrowserMessage(),
      detail: rawMsg || name,
    };
  }

  return {
    ok: false,
    code: 'UNKNOWN',
    message: 'ارسال درخواست مجوز آینه‌سازی ناموفق بود. لطفاً دوباره روی دکمه بزنید.',
    detail: rawMsg || name,
  };
}

/**
 * Trigger the native Android MediaProjection dialog when loaded inside the NOVARA Android APK/WebView wrapper,
 * then automatically call getDisplayMedia() once Android grants MediaProjection if the bridge doesn't return a stream directly.
 */
async function tryAndroidMediaProjectionBridge(
  quality: MirrorQualityPreset,
  wantAudio: boolean
): Promise<ScreenCaptureResult | null> {
  if (typeof window === 'undefined') return null;
  const w = window as BridgeWindow;
  const bridge = w.NOVARAAndroid || w.AndroidBridge;
  const capPlugin = w.Capacitor?.Plugins?.ScreenCapture;

  if (typeof bridge?.requestScreenCapture === 'function') {
    try {
      const waitCallback = new Promise<{
        ok: boolean;
        mode?: 'frames' | 'gdm';
        width?: number;
        height?: number;
        error?: string;
        stream?: MediaStream;
      }>((resolve) => {
        const timeout = setTimeout(() => {
          delete w.__navidClassResolveMediaProjection;
          resolve({ ok: false, error: 'timeout' });
        }, 45_000);
        w.__navidClassResolveMediaProjection = (payload) => {
          clearTimeout(timeout);
          delete w.__navidClassResolveMediaProjection;
          resolve(payload);
        };
      });

      const direct = await bridge.requestScreenCapture(quality, wantAudio);
      if (direct && typeof direct === 'object' && 'getVideoTracks' in direct) {
        delete w.__navidClassResolveMediaProjection;
        void applyMirrorQualityConstraints(direct as MediaStream, quality);
        return {
          ok: true,
          stream: direct as MediaStream,
          usedAudio: (direct as MediaStream).getAudioTracks().length > 0,
          source: 'android-bridge',
        };
      }
      if (direct === false) {
        delete w.__navidClassResolveMediaProjection;
        return { ok: false, code: 'PERMISSION_DENIED', message: 'مجوز ضبط نمایشگر اندروید (MediaProjection) رد شد.' };
      }

      const cbRes = await waitCallback;
      if (!cbRes.ok) {
        return {
          ok: false,
          code: 'PERMISSION_DENIED',
          message: cbRes.error && cbRes.error !== 'timeout' ? cbRes.error : 'مجوز ضبط نمایشگر اندروید (MediaProjection) تأیید نشد.',
        };
      }
      if (cbRes.stream) {
        void applyMirrorQualityConstraints(cbRes.stream, quality);
        return {
          ok: true,
          stream: cbRes.stream,
          usedAudio: cbRes.stream.getAudioTracks().length > 0,
          source: 'android-bridge',
        };
      }
      if (cbRes.mode === 'frames' || !(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function')) {
        const frameStream = createAndroidFrameBridgeStream(quality, cbRes.width || 720, cbRes.height || 1280);
        if (frameStream) {
          return {
            ok: true,
            stream: frameStream,
            usedAudio: false,
            source: 'android-bridge',
          };
        }
      }
      // Native WebView unlocked getDisplayMedia after granting MediaProjection -> continue straight to W3C call below
      return null;
    } catch (err) {
      return classifyCaptureError(err, wantAudio);
    }
  }

  if (typeof capPlugin?.requestScreenCapture === 'function') {
    try {
      const res = await capPlugin.requestScreenCapture({ quality, audio: wantAudio });
      if (res?.stream) {
        void applyMirrorQualityConstraints(res.stream, quality);
        return {
          ok: true,
          stream: res.stream,
          usedAudio: res.stream.getAudioTracks().length > 0,
          source: 'android-bridge',
        };
      }
      if (res?.granted === false) {
        return { ok: false, code: 'PERMISSION_DENIED', message: 'مجوز ضبط صفحه اندروید رد شد.' };
      }
      return null;
    } catch (err) {
      return classifyCaptureError(err, wantAudio);
    }
  }

  return null;
}

/**
 * Trigger the browser's native screen-capture permission prompt immediately inside the caller's click handler.
 * Do NOT `await` anything before calling getDisplayMedia so transient user activation stays valid!
 */
export async function requestDisplayCaptureStream(opts?: {
  quality?: MirrorQualityPreset;
  includeAudio?: boolean;
}): Promise<ScreenCaptureResult> {
  const quality = opts?.quality ?? 'balanced';
  const wantAudio = opts?.includeAudio ?? supportsSystemAudioHint();

  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return {
      ok: false,
      code: 'INSECURE_CONTEXT',
      message: 'برای ارسال پیام مجوز آینه‌سازی صفحه، سایت باید با آدرس امن HTTPS باز شود.',
    };
  }

  // 0. Native Android APK/WebView MediaProjection bridge (Samsung / Xiaomi / all Android devices inside APK wrapper)
  if (hasAndroidMediaProjectionBridge()) {
    const bridgeRes = await tryAndroidMediaProjectionBridge(quality, wantAudio);
    if (bridgeRes) return bridgeRes;
  }

  const nav = typeof navigator !== 'undefined' ? (navigator as LegacyNavigator) : null;
  if (!nav) {
    return {
      ok: false,
      code: 'NOT_SUPPORTED_BROWSER',
      message: 'محیط مرورگر شناسایی نشد.',
    };
  }

  // 1. Standard W3C Screen Capture API (triggers real OS/browser permission dialog synchronously!)
  if (nav.mediaDevices && typeof nav.mediaDevices.getDisplayMedia === 'function') {
    const primaryConstraints: DisplayMediaStreamOptions = wantAudio
      ? { video: true, audio: true }
      : { video: true };
    try {
      const stream = await nav.mediaDevices.getDisplayMedia(primaryConstraints);
      void applyMirrorQualityConstraints(stream, quality);
      return {
        ok: true,
        stream,
        usedAudio: stream.getAudioTracks().length > 0,
        source: 'w3c',
      };
    } catch (err) {
      const classified = classifyCaptureError(err, wantAudio);
      if (
        wantAudio &&
        classified.code === 'AUDIO_UNSUPPORTED' &&
        nav.userActivation?.isActive === true
      ) {
        try {
          const videoOnlyStream = await nav.mediaDevices.getDisplayMedia({ video: true });
          void applyMirrorQualityConstraints(videoOnlyStream, quality);
          return { ok: true, stream: videoOnlyStream, usedAudio: false, source: 'w3c' };
        } catch (retryErr) {
          return classifyCaptureError(retryErr, false);
        }
      }
      return classified;
    }
  }

  // 2. Legacy navigator.getDisplayMedia (older Edge / Chromium builds)
  if (typeof nav.getDisplayMedia === 'function') {
    try {
      const stream = await nav.getDisplayMedia({ video: true });
      void applyMirrorQualityConstraints(stream, quality);
      return { ok: true, stream, usedAudio: stream.getAudioTracks().length > 0, source: 'legacy' };
    } catch (err) {
      return classifyCaptureError(err, false);
    }
  }

  // 3. Legacy Firefox getUserMedia({ video: { mediaSource: 'screen' } })
  const ua = nav.userAgent || '';
  if (/Firefox/i.test(ua) && !/Android/i.test(ua) && nav.mediaDevices?.getUserMedia) {
    try {
      const stream = await nav.mediaDevices.getUserMedia({
        video: { mediaSource: 'screen' } as MediaTrackConstraints,
      });
      void applyMirrorQualityConstraints(stream, quality);
      return { ok: true, stream, usedAudio: false, source: 'legacy' };
    } catch (err) {
      return classifyCaptureError(err, false);
    }
  }

  // 4. Genuine browser-engine absence (Chrome / Samsung Internet / Mi Browser / Firefox Android, iOS < 27)
  return {
    ok: false,
    code: 'NOT_SUPPORTED_BROWSER',
    message: buildUnsupportedBrowserMessage(),
    detail: 'navigator.mediaDevices.getDisplayMedia is undefined',
  };
}

/** Notify native Android MediaProjection wrapper to release foreground capture service when stopped. */
export function notifyAndroidBridgeStop(): void {
  if (activeAndroidBridgeCleanup) {
    activeAndroidBridgeCleanup();
    activeAndroidBridgeCleanup = null;
  }
  if (typeof window === 'undefined') return;
  const w = window as BridgeWindow;
  try {
    w.NOVARAAndroid?.stopScreenCapture?.();
    w.AndroidBridge?.stopScreenCapture?.();
  } catch {
    // ignore
  }
}

/** Open Android system Cast / Smart View / Wireless Display settings when supported (Samsung & Xiaomi helper). */
export function openAndroidWirelessDisplayIntent(): { ok: boolean; message: string } {
  if (typeof window === 'undefined') {
    return { ok: false, message: 'محیط مرورگر در دسترس نیست.' };
  }
  const w = window as BridgeWindow;
  if (typeof w.NOVARAAndroid?.openCastSettings === 'function') {
    w.NOVARAAndroid.openCastSettings();
    return { ok: true, message: 'تنظیمات ارسال بی‌سیم صفحه (Cast / Smart View) باز شد.' };
  }
  const plat = detectDevicePlatform();
  if (plat === 'samsung' || plat === 'xiaomi' || plat === 'android') {
    try {
      const a = document.createElement('a');
      a.href = 'intent:#Intent;action=android.settings.CAST_SETTINGS;end';
      a.rel = 'noopener noreferrer';
      a.click();
      return {
        ok: true,
        message:
          plat === 'samsung'
            ? 'درخواست باز کردن Smart View / Cast ارسال شد (اگر باز نشد از نوار بالای گوشی Smart View را بزنید).'
            : plat === 'xiaomi'
              ? 'درخواست باز کردن Cast (ارسال بی‌سیم) ارسال شد (اگر باز نشد از نوار بالای گوشی Cast / ارسال را بزنید).'
              : 'درخواست باز کردن Cast / Wireless Display اندروید ارسال شد.',
      };
    } catch {
      // fall through
    }
  }
  return {
    ok: false,
    message:
      'در ویندوز کلید Win + K، در سامسونگ Smart View (نوار بالا)، در شیائومی Cast / ارسال بی‌سیم (نوار بالا) و در آیفون Screen Mirroring را بزنید.',
  };
}

/** Check if the browser supports wireless TV casting (AirPlay / Remote Playback / Presentation API). */
export function hasWirelessTvCastApi(videoEl?: HTMLVideoElement | null): boolean {
  if (typeof window === 'undefined') return false;
  const v = videoEl as (HTMLVideoElement & {
    webkitShowPlaybackTargetPicker?: () => void;
    remote?: { prompt?: () => Promise<void> };
  }) | null | undefined;
  if (v?.webkitShowPlaybackTargetPicker) return true;
  if (v?.remote && typeof v.remote.prompt === 'function') return true;
  if ('PresentationRequest' in window) return true;
  const plat = detectDevicePlatform();
  if (plat === 'samsung' || plat === 'xiaomi' || plat === 'android') return true;
  return false;
}

/** Open the browser/OS native wireless TV casting picker (Chromecast / AirPlay / Samsung Smart View / Xiaomi Cast). */
export async function triggerWirelessTvCast(
  roomUrl: string,
  videoEl?: HTMLVideoElement | null
): Promise<{ ok: boolean; message: string }> {
  if (typeof window === 'undefined') {
    return { ok: false, message: 'مرورگر در دسترس نیست.' };
  }
  const v = videoEl as (HTMLVideoElement & {
    webkitShowPlaybackTargetPicker?: () => void;
    remote?: { prompt?: () => Promise<void> };
  }) | null | undefined;

  // 1. Safari AirPlay picker
  if (v && typeof v.webkitShowPlaybackTargetPicker === 'function') {
    try {
      v.webkitShowPlaybackTargetPicker();
      return { ok: true, message: 'پنجره انتخاب AirPlay / تلویزیون باز شد.' };
    } catch {
      // fall through
    }
  }

  // 2. W3C Remote Playback API (Chrome / Edge / Android Cast)
  if (v?.remote && typeof v.remote.prompt === 'function') {
    try {
      await v.remote.prompt();
      return { ok: true, message: 'درخواست پخش بی‌سیم روی تلویزیون (Cast) ارسال شد.' };
    } catch (err) {
      const name = (err as DOMException)?.name;
      if (name === 'NotAllowedError') {
        return { ok: false, message: 'انتخاب تلویزیون لغو شد.' };
      }
      // try PresentationRequest next
    }
  }

  // 3. W3C Presentation API (Chromecast / Android / Edge wireless display)
  const PresReq = (window as unknown as {
    PresentationRequest?: new (urls: string | string[]) => { start: () => Promise<unknown> };
  }).PresentationRequest;
  if (typeof PresReq === 'function' && roomUrl) {
    try {
      const req = new PresReq([roomUrl]);
      await req.start();
      return { ok: true, message: 'اتصال بی‌سیم به صفحه نمایش دوم / تلویزیون آغاز شد.' };
    } catch (err) {
      const name = (err as DOMException)?.name;
      if (name === 'AbortError' || name === 'NotAllowedError') {
        return { ok: false, message: 'انتخاب تلویزیون لغو شد.' };
      }
    }
  }

  // 4. Samsung Smart View / Xiaomi Cast Android settings intent
  const plat = detectDevicePlatform();
  if (plat === 'samsung' || plat === 'xiaomi' || plat === 'android') {
    return openAndroidWirelessDisplayIntent();
  }

  return {
    ok: false,
    message:
      'برای پخش روی تلویزیون در ویندوز کلید Win + K (یا منوی Cast مرورگر Chrome/Edge)، و در آیفون Screen Mirroring را بزنید.',
  };
}
