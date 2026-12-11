import { fromBase64Url, toBase64Url } from './hash';

export interface SchoolInviteData {
  v: 1;
  school: { identity?: string; revision?: number; name: string; slug: string; max_classes: number; max_students: number };
  manager: { name: string; email: string; salt: string; pass_hash: string };
}
const bytes = (value: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const base64 = (value: Uint8Array): string => btoa(String.fromCharCode(...value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function key(password: string, salt: Uint8Array<ArrayBuffer>) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 210000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Password-encrypted handoff for separate APK/browser storage. No plaintext password in URLs. */
export async function encryptSchoolInvite(data: SchoolInviteData, password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(password, salt), new TextEncoder().encode(JSON.stringify(data)));
  return toBase64Url(JSON.stringify({ v: 1, s: base64(salt), i: base64(iv), c: base64(new Uint8Array(ciphertext)) }));
}

export async function decryptSchoolInvite(code: string, password: string): Promise<SchoolInviteData> {
  try {
    if (!code || code.length > 12000) throw new Error();
    const envelope = JSON.parse(fromBase64Url(code));
    if (envelope.v !== 1) throw new Error();
    const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(envelope.i) }, await key(password, bytes(envelope.s)), bytes(envelope.c));
    const data = JSON.parse(new TextDecoder().decode(raw)) as SchoolInviteData;
    if (data.v !== 1 || !data.school?.name || !data.school.slug || !data.manager?.email || !data.manager.name ||
        !data.manager.salt || !/^[a-f0-9]{32}$/.test(data.manager.pass_hash) ||
        (data.school.identity !== undefined && !/^[a-z0-9]{24,64}$/.test(data.school.identity)) ||
        (data.school.revision !== undefined && (!Number.isSafeInteger(data.school.revision) || data.school.revision < 1)) ||
        !Number.isSafeInteger(data.school.max_classes) || data.school.max_classes < 1 ||
        !Number.isSafeInteger(data.school.max_students) || data.school.max_students < 1) throw new Error();
    return data;
  } catch { throw new Error('لینک مدرسه نامعتبر است یا رمز مدیر نادرست است.'); }
}

export function schoolEntryPath(school: { slug: string; invite_code?: string }): string {
  const query = new URLSearchParams({ school: school.slug });
  if (school.invite_code) query.set('invite', school.invite_code);
  return `/manager-gate?${query}`;
}

export function parseSchoolEntry(raw: string): { code: string; invite: string } {
  const input = raw.trim();
  if (!/^https?:\/\//i.test(input)) return { code: input, invite: '' };
  const url = new URL(input);
  const route = url.hash ? url.hash.slice(1) : url.pathname;
  if (route.split('?')[0] !== '/manager-gate' && !route.split('?')[0].endsWith('/manager-gate')) {
    throw new Error('این لینک اتاق است، نه مدرسه. لینک مدرسه را از سازنده دریافت کنید.');
  }
  const query = new URLSearchParams(route.includes('?') ? route.slice(route.indexOf('?') + 1) : url.search);
  return { code: query.get('school') || '', invite: query.get('invite') || '' };
}
