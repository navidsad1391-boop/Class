import { handleStaticApi } from './staticBackend';
import { getAndroidAppEdition, isStudentOnlyAndroidApp, isTeacherOnlyAndroidApp } from './screenCapture';

function blockedEditionError(url: string, methodRaw?: string): string | null {
  const teacherLocked = isTeacherOnlyAndroidApp();
  const studentLocked = isStudentOnlyAndroidApp();
  if (!teacherLocked && !studentLocked) return null;
  const method = (methodRaw || 'GET').toUpperCase();
  const path = url.split('?')[0];
  if (studentLocked && /^\/api\/rooms\/[^/]+\/teacher-login$/.test(path)) {
    return 'ورود به‌عنوان مدرس در نسخه دانش‌آموز غیرفعال است. لطفاً از نسخه مدرس استفاده کنید.';
  }
  if (method === 'POST' && (path === '/api/rooms' || path === '/api/rooms/quick-create')) {
    return 'ساخت کلاس فقط از طریق نسخه سازنده (مدیر) مجاز است.';
  }
  if ((method === 'PUT' || method === 'PATCH' || method === 'DELETE') && /^\/api\/rooms\/\d+$/.test(path)) {
    return 'ویرایش یا حذف کلاس فقط از طریق نسخه سازنده (مدیر) مجاز است.';
  }
  if (path === '/api/auth/register' || path === '/api/auth/login') {
    return 'این قابلیت در این نسخه قفل است. مدیریت حساب‌ها فقط در نسخه سازنده مجاز است.';
  }
  if (path.startsWith('/api/billing') && method !== 'GET') {
    return 'تغییر اشتراک فقط از طریق نسخه سازنده مجاز است.';
  }
  return null;
}

export const IS_STATIC_MODE = Boolean(import.meta.env?.VITE_STATIC_MODE === 'true');
const SERVER_URL_STORAGE_KEY = 'nc_server_url';

function normalizeServerOrigin(raw: string | null | undefined): string {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^https?:\/\/[^/\s]+/i.test(s)) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.origin;
  } catch {
    return '';
  }
}

// Legacy/unpinned builds may configure a backend origin. Production APKs use VITE_SERVER_URL.
export function getCustomServerUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    // A production APK is pinned to its build-time host; invitations cannot switch it.
    const configured = normalizeServerOrigin(import.meta.env.VITE_SERVER_URL);
    if (configured) return configured;
    const fromSearch = new URLSearchParams(window.location.search).get('server');
    const hashQ = window.location.hash.includes('?') ? window.location.hash.split('?')[1] : '';
    const fromHash = hashQ ? new URLSearchParams(hashQ).get('server') : null;
    const param = fromSearch ?? fromHash;
    if (param !== null) {
      if (param === '' || param === 'off' || param === 'static') {
        localStorage.removeItem(SERVER_URL_STORAGE_KEY);
        return '';
      }
      const norm = normalizeServerOrigin(param);
      if (norm) {
        localStorage.setItem(SERVER_URL_STORAGE_KEY, norm);
        return norm;
      }
    }
    return normalizeServerOrigin(import.meta.env.VITE_SERVER_URL) || normalizeServerOrigin(localStorage.getItem(SERVER_URL_STORAGE_KEY));
  } catch {
    return '';
  }
}

export function setCustomServerUrl(url: string | null): string {
  if (typeof window === 'undefined') return '';
  try {
    const norm = normalizeServerOrigin(url);
    if (norm) {
      localStorage.setItem(SERVER_URL_STORAGE_KEY, norm);
      return norm;
    }
    localStorage.removeItem(SERVER_URL_STORAGE_KEY);
    return '';
  } catch {
    return '';
  }
}

/** True when using built-in zero-server Hub-and-Spoke static mode (no dedicated Socket.IO backend attached). */
export function isStaticTransportActive(): boolean {
  return IS_STATIC_MODE && !getCustomServerUrl();
}

export function getStoredToken(): string | null {
  return localStorage.getItem('nc_token');
}

export function setStoredToken(token: string | null) {
  if (token) localStorage.setItem('nc_token', token);
  else localStorage.removeItem('nc_token');
}

export function assetUrl(relPath: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const clean = relPath.replace(/^\/+/, '');
  return base.endsWith('/') ? `${base}${clean}` : `${base}/${clean}`;
}

export function buildAppUrl(routePath: string): string {
  const norm = routePath.startsWith('/') ? routePath : `/${routePath}`;
  const customSrv = IS_STATIC_MODE ? getCustomServerUrl() : '';
  const srvSuffix = customSrv
    ? `${norm.includes('?') ? '&' : '?'}server=${encodeURIComponent(customSrv)}`
    : '';
  if (IS_STATIC_MODE) {
    const basePath = window.location.pathname.replace(/index\.html$/, '');
    return `${window.location.origin}${basePath}#${norm}${srvSuffix}`;
  }
  return `${window.location.origin}${norm}`;
}

/** Short, clean single shareable path for every class (e.g. `/c/k7m2p9`) — zero huge query blobs! */
export function buildRoomSharePath(slug: string, _shareCode?: string | null): string {
  return `/c/${encodeURIComponent(slug)}`;
}

export function buildRoomShareUrl(slug: string, shareCode?: string | null): string {
  return buildAppUrl(buildRoomSharePath(slug, shareCode));
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const blockMsg = blockedEditionError(url, options.method);
  if (blockMsg) {
    throw new Error(blockMsg);
  }
  const token = getStoredToken();
  const customSrv = IS_STATIC_MODE ? getCustomServerUrl() : '';
  if (IS_STATIC_MODE && !customSrv && url.startsWith('/api/')) {
    return handleStaticApi<T>(url, options, token);
  }
  const targetUrl = customSrv && url.startsWith('/') ? `${customSrv}${url}` : url;

  const headers = new Headers(options.headers || {});
  const appEdition = getAndroidAppEdition();
  if (appEdition === 'teacher' || appEdition === 'student') {
    headers.set('X-NOVARA-Edition', appEdition);
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(targetUrl, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `خطای سرور (${res.status})`);
  }
  return data as T;
}
