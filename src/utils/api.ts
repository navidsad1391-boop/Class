import { getStoredRoomShareCode, handleStaticApi } from './staticBackend';

export const IS_STATIC_MODE = import.meta.env.VITE_STATIC_MODE === 'true';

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
  if (IS_STATIC_MODE) {
    const basePath = window.location.pathname.replace(/index\.html$/, '');
    return `${window.location.origin}${basePath}#${norm}`;
  }
  return `${window.location.origin}${norm}`;
}

export function buildRoomSharePath(slug: string, shareCode?: string | null): string {
  if (IS_STATIC_MODE) {
    const code = shareCode || getStoredRoomShareCode(slug);
    if (code) return `/room/${slug}?c=${code}`;
  }
  return `/room/${slug}`;
}

export function buildRoomShareUrl(slug: string, shareCode?: string | null): string {
  return buildAppUrl(buildRoomSharePath(slug, shareCode));
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  if (IS_STATIC_MODE && url.startsWith('/api/')) {
    return handleStaticApi<T>(url, options, token);
  }

  const headers = new Headers(options.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `خطای سرور (${res.status})`);
  }
  return data as T;
}
