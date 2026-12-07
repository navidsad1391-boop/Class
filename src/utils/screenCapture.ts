// Unified W3C Screen Capture & Wireless TV Cast permission engine.
// Calls getDisplayMedia SYNCHRONOUSLY inside the user's tap gesture with minimal constraints
// so browsers NEVER waste transient user activation before showing the OS permission dialog,
// then applies desired resolution/frameRate via track.applyConstraints() after approval.

export type MirrorQualityPreset = 'hd' | 'balanced' | 'low';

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
  code?: ScreenCaptureErrorCode;
  message?: string;
  detail?: string;
}

type LegacyNavigator = Navigator & {
  getDisplayMedia?: (constraints?: DisplayMediaStreamOptions) => Promise<MediaStream>;
  userActivation?: { isActive?: boolean; hasBeenActive?: boolean };
};

/** Pure feature detection for standard + legacy screen-capture permission APIs (never UA-sniff to hide!). */
export function hasDisplayCaptureApi(): boolean {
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

/** True when the app is embedded inside an iframe (cross-origin iframes require allow="display-capture"). */
export function isEmbeddedInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/** Apply preferred resolution/FPS AFTER the user grants permission (never causes picker rejection). */
export async function applyMirrorQualityConstraints(
  stream: MediaStream,
  quality: MirrorQualityPreset
): Promise<void> {
  const track = stream.getVideoTracks()[0];
  if (!track || typeof track.applyConstraints !== 'function') return;
  try {
    if ('contentHint' in track) {
      (track as MediaStreamTrack & { contentHint?: string }).contentHint =
        quality === 'low' ? 'motion' : 'detail';
    }
    const target: MediaTrackConstraints =
      quality === 'hd'
        ? { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }
        : quality === 'low'
          ? { width: { ideal: 854 }, height: { ideal: 480 }, frameRate: { ideal: 15 } }
          : { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24 } };
    await track.applyConstraints(target);
  } catch {
    // Keep the browser's native captured resolution if constraint adjustment is declined
  }
}

function classifyCaptureError(err: unknown, triedAudio: boolean): ScreenCaptureResult {
  const e = err as { name?: string; message?: string } | undefined;
  const name = String(e?.name || '');
  const rawMsg = String(e?.message || '');
  const lower = rawMsg.toLowerCase();

  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return {
      ok: false,
      code: 'INSECURE_CONTEXT',
      message: 'برای ارسال پیام مجوز آینه‌سازی صفحه، سایت باید با آدرس امن HTTPS باز شود.',
      detail: rawMsg || name,
    };
  }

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
      message: 'برای نمایش پنجره مجوز، لطفاً یک بار دیگر مستقیم روی دکمه «ارسال درخواست مجوز آینه‌سازی» بزنید.',
      detail: rawMsg || name,
    };
  }

  if (triedAudio && (name === 'NotSupportedError' || name === 'TypeError' || name === 'OverconstrainedError')) {
    return {
      ok: false,
      code: 'AUDIO_UNSUPPORTED',
      message:
        'این مرورگر ضبط صدای سیستم را همراه صفحه پشتیبانی نمی‌کند. تیک «صدای سیستم» را بردارید و دوباره روی دکمه مجوز بزنید.',
      detail: rawMsg || name,
    };
  }

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    if (isEmbeddedInIframe() && (lower.includes('display-capture') || lower.includes('permission'))) {
      return {
        ok: false,
        code: 'IFRAME_POLICY',
        message:
          'مرورگر در حالت کادر (iframe) اجازه نمایش پیام مجوز صفحه را نداد. برای نمایش مجوز، کلاس را در تب جدید باز کنید.',
        detail: rawMsg || name,
      };
    }
    return {
      ok: false,
      code: 'PERMISSION_DENIED',
      message:
        'مجوز آینه‌سازی صفحه رد یا لغو شد. اگر پنجره مجوز باز نشد، دسترسی Screen Recording / ضبط صفحه مرورگر را در تنظیمات دستگاه بررسی کنید و دوباره تلاش کنید.',
      detail: rawMsg || name,
    };
  }

  if (name === 'NotReadableError' || name === 'AbortError' || name === 'TrackStartError') {
    return {
      ok: false,
      code: 'HARDWARE_BUSY',
      message:
        'سیستم‌عامل نتوانست تصویر صفحه را ارسال کند (ممکن است برنامه دیگری در حال ضبط صفحه باشد یا مجوز ضبط سیستم خاموش باشد).',
      detail: rawMsg || name,
    };
  }

  if (name === 'NotSupportedError' || name === 'TypeError' || name === 'NotFoundError') {
    return {
      ok: false,
      code: 'NOT_SUPPORTED_BROWSER',
      message:
        'مرورگر فعلی شما مجوز ضبط زنده کل صفحه (getDisplayMedia) را به وب‌سایت‌ها ارائه نمی‌دهد. در لپ‌تاپ/دسکتاپ (Chrome/Edge/Firefox/Safari) یا Safari iOS 27+ پنجره مجوز بلافاصله باز می‌شود؛ در گوشی اندروید می‌توانید از «پخش روی تلویزیون (Cast)»، «دوربین زنده روی صفحه» یا لینک QR روی لپ‌تاپ استفاده کنید.',
      detail: rawMsg || name,
    };
  }

  return {
    ok: false,
    code: 'UNKNOWN',
    message: 'ارسال درخواست مجوز آینه‌سازی با خطا روبه‌رو شد. لطفاً دوباره روی دکمه بزنید.',
    detail: rawMsg || name,
  };
}

/**
 * Trigger the browser's native screen-capture permission prompt immediately inside the caller's click handler.
 * Do NOT `await` anything before calling this function so transient user activation stays valid!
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

  const nav = typeof navigator !== 'undefined' ? (navigator as LegacyNavigator) : null;
  if (!nav) {
    return {
      ok: false,
      code: 'NOT_SUPPORTED_BROWSER',
      message: 'محیط مرورگر شناسایی نشد.',
    };
  }

  // 1. Standard W3C Screen Capture API (triggers real OS/browser permission dialog!)
  if (nav.mediaDevices && typeof nav.mediaDevices.getDisplayMedia === 'function') {
    const primaryConstraints: DisplayMediaStreamOptions = wantAudio
      ? { video: true, audio: true }
      : { video: true };
    try {
      const stream = await nav.mediaDevices.getDisplayMedia(primaryConstraints);
      void applyMirrorQualityConstraints(stream, quality);
      return { ok: true, stream, usedAudio: stream.getAudioTracks().length > 0 };
    } catch (err) {
      const eName = (err as DOMException)?.name;
      // Only auto-retry without audio if audio was requested, user didn't reject, AND user gesture is still active!
      const gestureStillActive = nav.userActivation ? Boolean(nav.userActivation.isActive) : false;
      if (
        wantAudio &&
        gestureStillActive &&
        eName !== 'NotAllowedError' &&
        eName !== 'PermissionDeniedError'
      ) {
        try {
          const stream = await nav.mediaDevices.getDisplayMedia({ video: true });
          void applyMirrorQualityConstraints(stream, quality);
          return { ok: true, stream, usedAudio: false };
        } catch (err2) {
          return classifyCaptureError(err2, false);
        }
      }
      return classifyCaptureError(err, wantAudio);
    }
  }

  // 2. Legacy navigator.getDisplayMedia (older Edge / Chromium builds)
  if (typeof nav.getDisplayMedia === 'function') {
    try {
      const stream = await nav.getDisplayMedia({ video: true });
      void applyMirrorQualityConstraints(stream, quality);
      return { ok: true, stream, usedAudio: stream.getAudioTracks().length > 0 };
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
      return { ok: true, stream, usedAudio: false };
    } catch (err) {
      return classifyCaptureError(err, false);
    }
  }

  // 4. Genuine browser-engine absence (e.g. Chrome/Firefox Android where Google/Mozilla omit getDisplayMedia)
  return {
    ok: false,
    code: 'NOT_SUPPORTED_BROWSER',
    message:
      'این مرورگر (مثل Chrome/Firefox اندروید یا iOS قبل از ۲۷) اصلاً پنجره مجوز ضبط صفحه (getDisplayMedia) را در موتور خود ندارد و اجازه ضبط برنامه‌های دیگر را به وب‌سایت نمی‌دهد. برای باز شدن پنجره مجوز از لپ‌تاپ/دسکتاپ یا Safari iOS 27+ استفاده کنید، یا روی گوشی از گزینه‌های «پخش روی تلویزیون (Cast)»، «دوربین زنده» یا «عکس/وب/PDF» بهره ببرید.',
    detail: 'navigator.mediaDevices.getDisplayMedia is undefined',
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
  return false;
}

/** Open the browser/OS native wireless TV casting picker (Chromecast / AirPlay / Wireless Display). */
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
        return { ok: false, message: 'انتخاب تلویزیون توسط کاربر لغو شد.' };
      }
      // try PresentationRequest next if no compatible remote playback video
    }
  }

  // 3. W3C Presentation API (Chromecast / Smart TV secondary display picker)
  const PresReq = (window as unknown as {
    PresentationRequest?: new (urls: string[]) => { start: () => Promise<unknown> };
  }).PresentationRequest;
  if (typeof PresReq === 'function') {
    try {
      const req = new PresReq([roomUrl]);
      await req.start();
      return { ok: true, message: 'اتصال به نمایشگر / تلویزیون هوشمند برقرار شد.' };
    } catch (err) {
      const name = (err as DOMException)?.name;
      if (name === 'NotAllowedError' || name === 'AbortError') {
        return { ok: false, message: 'پنجره انتخاب نمایشگر / تلویزیون بسته شد.' };
      }
      if (name === 'NotFoundError') {
        return {
          ok: false,
          message: 'هیچ تلویزیون هوشمند یا نمایشگر بی‌سیم (Chromecast / Cast) در شبکه Wi-Fi پیدا نشد.',
        };
      }
    }
  }

  return {
    ok: false,
    message:
      'برای پخش روی تلویزیون، از منوی بالای گوشی گزینه Smart View / Cast / Screen Mirroring را روشن کنید یا لینک کلاس را در مرورگر تلویزیون باز نمایید.',
  };
}
