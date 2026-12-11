import { hasPermission, cleanPermissions } from './permissions';
import { schoolLimits, validateClassAllocation } from './schoolCapacity';
import { canCreateSchools } from './schoolPermissions';
import { decryptSchoolInvite, encryptSchoolInvite } from './schoolInvite';
import { ALL_CATALOG, findPlanForCheckout } from '../../server/plans';
import type { Invoice, OrgSettings, Recording, Room, UploadedFile, User, UserRole } from '../types';
import { fromBase64Url, hashPasswordSalted, randomId, toBase64Url } from './hash';
import { decodeRoomConfig, encodeRoomConfig, type EncodedRoomConfig } from './roomLink';
import { fetchRoomMetaFromCloud, generateShortClassCode, publishRoomMetaToCloud } from './cloudRoomStore';
import { isRoomLicenseExpired, isStudentOnlyAndroidApp, isTeacherOnlyAndroidApp } from './screenCapture';

const STORAGE_KEY = 'novara_static_db_v1';
const SEEDED_DEMO_SLUGS = new Set(['cyber-security', 'web-webinar', 'tech-meeting', 'calligraphy-live']);

interface StoredUser extends User {
  salt: string;
  pass_hash: string;
}

export interface StoredRoom extends Room {
  school_id?: number;
  school_class_id?: number;
  salt: string;
  relay_key: string;
  guest_pass_hash?: string;
  teacher_pass_hash?: string;
}

interface StoredMember {
  id: number;
  room_id: number;
  user_id: number | null;
  email: string;
  display_name: string;
  room_role: string;
}

interface StoredAttendance {
  id: number;
  room_id: number;
  room_title?: string;
  room_slug?: string;
  display_name: string;
  room_role: string;
  joined_at: string;
  left_at: string | null;
  duration_seconds: number;
}

interface StoredCoupon {
  id: number;
  code: string;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  applies_to: string;
  usage_limit: number;
  used_count: number;
  active: number;
  expires_at: string;
}

interface StoredPackage {
  id: number;
  name: string;
  slug: string;
  price_toman: number;
  max_classes: number;
  max_students_per_class: number;
  duration_months: number;
  features: string[];
  active: number;
}

interface StoredSchool {
  invite_identity?: string;
  invite_revision?: number;
  invite_code?: string;
  id: number;
  name: string;
  slug: string;
  owner_id: number;
  package_id: number | null;
  package_expires_at: string | null;
  max_classes_override: number | null;
  max_students_override: number | null;
  created_at: string;
}

interface StoredSchoolClass {
  room_id?: number;
  share_code?: string;
  teacher_username?: string;
  id: number;
  school_id: number;
  title: string;
  slug: string;
  teacher_id: number | null;
  student_count: number;
  max_students: number;
  status: 'active' | 'expired' | 'draft';
  created_at: string;
}

interface StaticDB {
  productionVersion?: number;
  sessions: Record<string, { uid: number; expires: number; actorId?: number }>;
  audit: Array<{ id: number; actor_id: number; target_id?: number; action: string; created_at: string }>;
  nextId: number;
  org: OrgSettings;
  users: StoredUser[];
  rooms: StoredRoom[];
  members: StoredMember[];
  attendance: StoredAttendance[];
  files: UploadedFile[];
  recordings: Recording[];
  coupons: StoredCoupon[];
  invoices: Invoice[];
  packages: StoredPackage[];
  schools: StoredSchool[];
  schoolClasses: StoredSchoolClass[];
  exams: Array<Record<string, unknown>>;
  examAttempts: Array<Record<string, unknown>>;
  courses: Array<Record<string, unknown>>;
  lessons: Array<Record<string, unknown>>;
  enrollments: Array<Record<string, unknown>>;
  submissions: Array<Record<string, unknown>>;
  groups: Array<Record<string, unknown>>;
  posts: Array<Record<string, unknown>>;
  comments: Array<Record<string, unknown>>;
  tasks: Array<Record<string, unknown>>;
  domains: Array<Record<string, unknown>>;
  apiKeys: Array<Record<string, unknown>>;
  ipRequests: Array<Record<string, unknown>>;
  tickets: Array<Record<string, unknown>>;
}

// Ephemeral in-memory blob storage for files uploaded in the current browser session
const memoryFileBuffers = new Map<string, { buffer: ArrayBuffer; mime: string; name: string }>();
const memoryPreviewCache = new Map<string, { type: string; pages: string[]; totalPages: number; message?: string }>();

function nowIso(): string {
  return new Date().toISOString();
}

function futureIso(days: number): string {
  return new Date(Date.now() + days * 86400 * 1000).toISOString();
}

const CREATOR_LOGIN = 'navid.sad.1391';
const CREATOR_SALT = 'creator-bootstrap-v1';
const CREATOR_VERIFIER = '04b472d19b06e14ec12f73ce72d0f6a9';
function buildSeedDB(): StaticDB {
  return {
    productionVersion: 2, sessions: {}, audit: [], nextId: 100,
    org: {
      id: 1,
      brand_name: 'NOVARA',
      brand_en: 'NOVARA',
      tagline: 'پلتفرم بومی کلاس آنلاین، وبینار و ویدیو کنفرانس',
      logo_url: '',
      accent_color: '#06b6d4',
      secondary_color: '#2563eb',
      support_phone_1: '021-91001234',
      support_phone_2: '021-91005678',
      support_hours: 'شنبه تا چهارشنبه ۸ الی ۱۷',
      support_email: 'support@novara.ir',
      company_name: 'فناوری آموزش هوشمند NOVARA',
      company_national_id: '14009876543',
      company_address: 'تهران، ناحیه نوآوری، برج فناوری، طبقه ۴',
      plan_id: 'edu-monthly-5000',
      plan_name: 'پکیج ماهانه ۵۰۰۰ کاربره جهانی (حداکثر ظرفیت)',
      plan_type: 'monthly',
      max_concurrent_users: 5000,
      max_cameras_edu: 8,
      max_cameras_vc: 24,
      max_rooms: 5000,
      plan_expires_at: futureIso(90),
      recording_quota_hours: 60,
      recording_used_seconds: 0,
      addon_custom_domain: 1,
      addon_iframe: 1,
      addon_whitelabel: 1,
      addon_exam: 1,
    },
    users: [{ id: 1, name: 'نوید صادقی', email: CREATOR_LOGIN, role: 'creator', avatar_color: '#06b6d4', created_at: nowIso(), salt: CREATOR_SALT, pass_hash: CREATOR_VERIFIER }],
    rooms: [],
    members: [],
    attendance: [],
    files: [],
    recordings: [],
    coupons: [],
    packages: [],
    schools: [],
    schoolClasses: [],
    invoices: [],
    exams: [],
    examAttempts: [],
    courses: [],
    lessons: [],
    enrollments: [],
    submissions: [],
    groups: [],
    posts: [],
    comments: [],
    tasks: [],
    domains: [],
    apiKeys: [],
    ipRequests: [],
    tickets: [],
  };
}

function loadDB(): StaticDB {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StaticDB;
      if (parsed && Array.isArray(parsed.rooms) && Array.isArray(parsed.users) && parsed.org) {
        if (
          (parsed.org.plan_id === 'edu-monthly-100' ||
            parsed.org.plan_id === 'edu-monthly-1000' ||
            parsed.org.plan_id === 'edu-monthly-1200') &&
          (parsed.org.max_concurrent_users || 0) <= 1200
        ) {
          parsed.org.plan_id = 'edu-monthly-5000';
          parsed.org.plan_name = 'پکیج ماهانه ۵۰۰۰ کاربره جهانی (حداکثر ظرفیت)';
          parsed.org.max_concurrent_users = 5000;
          parsed.org.max_rooms = Math.max(5000, parsed.org.max_rooms || 5000);
        }
        if (parsed.productionVersion !== 2) {
          const creator = parsed.users.find((u) => u.role === 'creator') || parsed.users.find((u) => u.email === CREATOR_LOGIN);
          const owner: StoredUser = creator || { id: ++parsed.nextId, name: '', email: '', role: 'creator', avatar_color: '#06b6d4', salt: '', pass_hash: '' };
          if (!creator) parsed.users.push(owner);
          Object.assign(owner, { name: 'نوید صادقی', email: CREATOR_LOGIN, role: 'creator', salt: CREATOR_SALT, pass_hash: CREATOR_VERIFIER, disabled: false, permissions: [] });
          const demoEmails = ['admin@novara.ir', 'teacher@novara.ir', 'student@novara.ir', 'manager@novara.ir', 'creator@novara.ir'];
          for (const user of parsed.users) {
            if (user.id !== owner.id && ((demoEmails.includes(user.email) && user.salt === `seed_u${user.id}` && user.pass_hash === hashPasswordSalted(user.salt, '123456')) || user.role === 'creator')) {
              user.disabled = true; user.name = 'حساب قدیمی غیرفعال'; user.email = `retired-${user.id}@invalid.local`; user.permissions = []; user.pass_hash = hashPasswordSalted(randomId(20), randomId(30));
            }
          }
          for (const room of parsed.rooms) if (room.teacher_name === 'استاد سارا احمدی') { room.teacher_name = ''; room.share_code = buildShareCodeForRoom(room); }
          const demoRooms = parsed.rooms.filter((r) => SEEDED_DEMO_SLUGS.has(r.slug) && r.salt === `seed_r${r.id}`);
          const ids = new Set(demoRooms.map((r) => r.id));
          parsed.rooms = parsed.rooms.filter((r) => !ids.has(r.id));
          parsed.members = parsed.members.filter((m) => !ids.has(m.room_id));
          parsed.attendance = parsed.attendance.filter((m) => !ids.has(m.room_id));
          const demoSchools = parsed.schools.filter((x) => (x.id === 1 && x.slug === 'demo-school') || (x.id === 2 && x.slug === 'manager-school'));
          // Delete a demo school only if it contains no user-created class.
          const schoolIds = new Set(demoSchools.filter((school) => !parsed.schoolClasses.some((c) => c.school_id === school.id && !(c.id === 1 && c.slug === 'math-grade-3' && !c.room_id))).map((school) => school.id));
          parsed.schools = parsed.schools.filter((x) => !schoolIds.has(x.id));
          parsed.schoolClasses = parsed.schoolClasses.filter((x) => !schoolIds.has(x.school_id));
          // These arrays in the old static seed used IDs below 100. Preserve all real records (allocated from 101).
          for (const key of ['courses', 'lessons', 'groups', 'posts', 'comments', 'tasks', 'tickets', 'exams', 'invoices', 'coupons', 'domains', 'apiKeys', 'ipRequests'] as const) parsed[key] = (parsed[key] || []).filter((x) => Number(x.id) >= 100) as never;
          parsed.productionVersion = 2; parsed.sessions = {}; parsed.audit = [];
          saveDB(parsed);
        }
        parsed.sessions ||= {}; parsed.audit ||= [];
        return parsed;
      }
    }
  } catch (error) {
    // Never replace an existing installation with a new seed when upgrade/read fails.
    throw new Error('خواندن یا ارتقای اطلاعات این دستگاه انجام نشد؛ اطلاعات قبلی حفظ شده است.');
  }
  const seed = buildSeedDB();
  saveDB(seed);
  return seed;
}

function saveDB(db: StaticDB): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // quota exceeded - keep in memory gracefully
  }
}

export function buildRoomConfigObject(r: StoredRoom): EncodedRoomConfig {
  return {
    v: 1,
    s: r.slug,
    t: r.title,
    sc: r.school_name || '',
    tn: r.teacher_name || '',
    tu: r.teacher_username || '',
    tv: r.teacher_pass_hash || '',
    gp: r.guest_pass_hash || '',
    sa: r.salt,
    rk: r.relay_key,
    rt: r.room_type,
    mc: r.max_cameras,
    ms: r.max_students,
    ag: r.allow_guest ? 1 : 0,
    re: r.recording_enabled ? 1 : 0,
    ex: r.expires_at || '',
    st: r.status === 'archived' ? 'archived' : 'active',
  };
}

export function buildShareCodeForRoom(r: StoredRoom): string {
  return encodeRoomConfig(buildRoomConfigObject(r));
}

export function registerRoomConfigObject(cfg: EncodedRoomConfig, rawCode?: string): StoredRoom {
  const db = loadDB();
  let existing = db.rooms.find((r) => r.slug.toLowerCase() === cfg.s.toLowerCase());
  if (existing) {
    existing.title = cfg.t;
    existing.school_name = cfg.sc || existing.school_name || '';
    existing.teacher_name = cfg.tn || existing.teacher_name || '';
    existing.teacher_username = cfg.tu || existing.teacher_username || '';
    existing.teacher_pass_hash = cfg.tv || existing.teacher_pass_hash || '';
    existing.guest_pass_hash = cfg.gp || '';
    existing.salt = cfg.sa;
    existing.relay_key = cfg.rk || cfg.s;
    existing.room_type = cfg.rt;
    existing.max_cameras = cfg.mc;
    if (cfg.ms !== undefined) existing.max_students = cfg.ms;
    existing.allow_guest = cfg.ag;
    existing.recording_enabled = cfg.re;
    if (cfg.ex !== undefined) existing.expires_at = cfg.ex;
    if (cfg.st === 'archived' || cfg.st === 'active') existing.status = cfg.st;
    existing.has_password = Boolean(existing.guest_pass_hash);
    existing.has_teacher_credentials = Boolean(existing.teacher_username && existing.teacher_pass_hash);
    existing.share_code = rawCode || buildShareCodeForRoom(existing);
  } else {
    existing = {
      id: ++db.nextId,
      slug: cfg.s.toLowerCase(),
      title: cfg.t,
      description: '',
      room_type: cfg.rt,
      owner_id: 1,
      owner_name: cfg.tn || 'مدرس کلاس',
      school_name: cfg.sc || '',
      teacher_name: cfg.tn || '',
      teacher_username: cfg.tu || '',
      teacher_pass_hash: cfg.tv || '',
      guest_pass_hash: cfg.gp || '',
      salt: cfg.sa,
      relay_key: cfg.rk || cfg.s,
      allow_guest: cfg.ag,
      recording_enabled: cfg.re,
      chat_locked: 0,
      max_cameras: cfg.mc,
      max_students: cfg.ms,
      welcome_message: 'به کلاس آنلاین خوش آمدید!',
      status: cfg.st === 'archived' ? 'archived' : 'active',
      expires_at: cfg.ex || '',
      scheduled_at: 'آماده برگزاری',
      created_at: nowIso(),
      has_password: Boolean(cfg.gp),
      has_teacher_credentials: Boolean(cfg.tu && cfg.tv),
      share_code: rawCode || encodeRoomConfig(cfg),
    };
    db.rooms.unshift(existing);
  }
  saveDB(db);
  return existing;
}

/** Register a room opened from a legacy `?c=...` URL */
export function registerRoomFromShareCode(code: string | null | undefined): StoredRoom | null {
  const cfg = decodeRoomConfig(code);
  if (!cfg) return null;
  // Preserve legacy topic key only when opened from an old v1 `?c=` link
  const withLegacy: EncodedRoomConfig =
    cfg.rk && cfg.rk !== cfg.s && !cfg.rk.startsWith('pub_')
      ? { ...cfg, rk: cfg.rk.startsWith('legacy:') ? cfg.rk : `legacy:${cfg.rk}` }
      : cfg;
  return registerRoomConfigObject(withLegacy, code || undefined);
}

function ensureProvisionalRoom(slug: string): StoredRoom {
  const clean = slug.toLowerCase();
  const db = loadDB();
  let existing = db.rooms.find((r) => r.slug.toLowerCase() === clean);
  if (existing) return existing;
  existing = {
    id: ++db.nextId,
    slug: clean,
    title: `کلاس آنلاین (${clean})`,
    description: '',
    room_type: 'class',
    owner_id: 1,
    owner_name: 'مدرس کلاس',
    school_name: '',
    teacher_name: '',
    teacher_username: '',
    teacher_pass_hash: '',
    guest_pass_hash: '',
    salt: clean,
    relay_key: clean,
    allow_guest: 1,
    recording_enabled: 1,
    chat_locked: 0,
    max_cameras: 4,
    welcome_message: 'به کلاس آنلاین خوش آمدید!',
    status: 'active',
    scheduled_at: 'آماده برگزاری',
    created_at: nowIso(),
    has_password: false,
    has_teacher_credentials: false,
  };
  db.rooms.unshift(existing);
  saveDB(db);
  return existing;
}

export function getStoredRoomBySlug(slug: string): StoredRoom | null {
  const db = loadDB();
  const clean = slug.toLowerCase();
  return db.rooms.find((r) => r.slug.toLowerCase() === clean) || null;
}

export function getStoredRoomShareCode(slug: string): string | null {
  const r = getStoredRoomBySlug(slug);
  if (!r) return null;
  return r.share_code || buildShareCodeForRoom(r);
}

// Local signed tokens (clearly scoped: user session token vs per-room teacher token)
interface LocalUserToken {
  kind: 'user';
  uid: number;
  email: string;
  role: UserRole;
  name: string;
  exp: number;
}

export interface LocalRoomTeacherToken {
  kind: 'room_teacher';
  roomId: number;
  slug: string;
  name: string;
  username: string;
  verifier: string;
  exp: number;
}

function signLocalToken(payload: LocalUserToken | LocalRoomTeacherToken): string {
  return `ncl.${toBase64Url(JSON.stringify(payload))}`;
}

function issueUserSession(db: StaticDB, user: StoredUser, actorId?: number): string {
  const token = `ncs.${randomId(48)}`;
  db.sessions[token] = { uid: user.id, expires: Date.now() + (actorId ? 15 * 60 * 1000 : 7 * 86400 * 1000), actorId };
  saveDB(db); return token;
}

export function verifyLocalUserToken(token: string | null | undefined): StoredUser | null {
  if (!token) return null;
  const db = loadDB(); const session = db.sessions[token];
  if (!session || session.expires < Date.now()) return null;
  const user = db.users.find((u) => u.id === session.uid && !u.disabled);
  if (session.actorId) {
    const actor = db.users.find((u) => u.id === session.actorId && !u.disabled);
    if (!hasPermission(actor, 'support_access') || !user || ['admin', 'creator'].includes(user.role)) return null;
  }
  return user || null;
}

export function verifyLocalRoomTeacherToken(
  token: string | null | undefined,
  expectedSlug?: string
): LocalRoomTeacherToken | null {
  if (!token || !token.startsWith('ncl.')) return null;
  try {
    const p = JSON.parse(fromBase64Url(token.slice(4))) as Partial<LocalRoomTeacherToken>;
    if (p.kind !== 'room_teacher' || !p.slug || !p.exp || Date.now() > p.exp) return null;
    if (expectedSlug && p.slug !== expectedSlug) return null;
    const room = getStoredRoomBySlug(p.slug);
    if (!room || !room.teacher_pass_hash || room.teacher_pass_hash !== p.verifier) return null;
    return p as LocalRoomTeacherToken;
  } catch {
    return null;
  }
}

export function getOrgSettingsStatic(): OrgSettings {
  return loadDB().org;
}

export function recordStaticAttendance(room: StoredRoom, displayName: string, role: string): number {
  const db = loadDB();
  const id = ++db.nextId;
  db.attendance.unshift({
    id,
    room_id: room.id,
    room_title: room.title,
    room_slug: room.slug,
    display_name: displayName,
    room_role: role,
    joined_at: nowIso(),
    left_at: null,
    duration_seconds: 0,
  });
  db.attendance = db.attendance.slice(0, 200);
  saveDB(db);
  return id;
}

export function closeStaticAttendance(attendanceId: number, joinedAtMs: number): void {
  const db = loadDB();
  const row = db.attendance.find((a) => a.id === attendanceId);
  if (row && !row.left_at) {
    row.left_at = nowIso();
    row.duration_seconds = Math.max(1, Math.round((Date.now() - joinedAtMs) / 1000));
    saveDB(db);
  }
}

function sanitizeUser(u: StoredUser): User {
  const { salt: _s, pass_hash: _p, ...clean } = u;
  return clean;
}

function sanitizeRoom(r: StoredRoom, includePrivate: boolean): Room {
  const share_code = r.share_code || buildShareCodeForRoom(r);
  const out: Room = {
    id: r.id,
    slug: r.slug,
    title: r.title,
    description: r.description || '',
    room_type: r.room_type,
    owner_id: r.owner_id,
    owner_name: r.owner_name,
    school_name: r.school_name || '',
    teacher_name: r.teacher_name || '',
    has_password: Boolean(r.guest_pass_hash),
    has_teacher_credentials: Boolean(r.teacher_username && r.teacher_pass_hash),
    share_code,
    allow_guest: r.allow_guest,
    recording_enabled: r.recording_enabled,
    chat_locked: r.chat_locked,
    max_cameras: r.max_cameras,
    max_students: r.max_students,
    welcome_message: r.welcome_message,
    status: r.status,
    expires_at: r.expires_at || '',
    scheduled_at: r.scheduled_at,
    registered_count: 0,
    online_count: 0,
    active_videos: 0,
    is_recording: false,
    created_at: r.created_at,
  };
  if (includePrivate && r.teacher_username) {
    out.teacher_username = r.teacher_username;
  }
  return out;
}

function makeSlug(customSlugRaw: string, existing: StoredRoom[]): string {
  const custom = (customSlugRaw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 16);
  // Short, clean 6-character code by default (e.g. k7m2p9 -> .../Class/#/c/k7m2p9)
  let candidate = custom.length >= 3 ? custom : generateShortClassCode(6);
  while (existing.some((r) => r.slug.toLowerCase() === candidate.toLowerCase())) {
    candidate = custom.length >= 3 ? `${custom.slice(0, 10)}-${generateShortClassCode(3)}` : generateShortClassCode(6);
  }
  return candidate;
}

/** Create the actual classroom behind a school-class record, including legacy records. */
function ensureSchoolClassRoom(db: StaticDB, school: StoredSchool, cls: StoredSchoolClass, credentials?: { username: string; password: string; name: string }): StoredRoom {
  let room = db.rooms.find((item) => item.id === cls.room_id && item.school_id === school.id);
  if (!room) {
    if (db.rooms.length >= db.org.max_rooms) throw new Error('سقف تعداد اتاق‌های سامانه تکمیل شده است.');
    const account = db.users.find((user) => user.id === (cls.teacher_id || school.owner_id));
    if (!credentials && !account) throw new Error('حساب مدیر مدرسه یافت نشد.');
    const salt = randomId(12);
    room = {
      id: ++db.nextId, slug: makeSlug(cls.slug, db.rooms), title: cls.title, description: '', room_type: 'class',
      school_id: school.id, school_class_id: cls.id, school_name: school.name,
      owner_id: school.owner_id, owner_name: db.users.find((user) => user.id === school.owner_id)?.name || school.name,
      teacher_name: credentials?.name || account?.name || '', teacher_username: credentials?.username || '',
      teacher_pass_hash: credentials ? hashPasswordSalted(salt, credentials.password) : '',
      salt, relay_key: randomId(24), guest_pass_hash: '', allow_guest: 1, recording_enabled: 1, chat_locked: 0,
      max_cameras: 4, welcome_message: 'به کلاس مدرسه خوش آمدید!',
      status: cls.status === 'active' ? 'active' : 'archived', scheduled_at: 'آماده برگزاری', created_at: nowIso(),
    };
    db.rooms.unshift(room);
    cls.room_id = room.id;
  }
  room.school_name = school.name;
  room.max_students = cls.max_students;
  cls.slug = room.slug;
  cls.teacher_username = room.teacher_username;
  room.share_code = buildShareCodeForRoom(room);
  cls.share_code = room.share_code;
  return room;
}

function findUserByLogin(db: StaticDB, identifier: string): StoredUser | null {
  const clean = identifier.trim().toLowerCase();
  if (!clean) return null;
  const exact = db.users.find((u) => u.email.toLowerCase() === clean);
  if (exact) return exact;
  if (!clean.includes('@')) {
    const matches = db.users.filter((u) => u.email.toLowerCase().split('@')[0] === clean);
    if (matches.length === 1) return matches[0];
  }
  return null;
}

function getBearer(options: RequestInit, fallbackToken: string | null): string | null {
  const h = new Headers(options.headers || {});
  const auth = h.get('Authorization');
  if (auth?.startsWith('Bearer ')) return auth.slice(7).trim();
  return fallbackToken;
}

function parseJsonBody(options: RequestInit): Record<string, unknown> {
  if (!options.body || typeof options.body !== 'string') return {};
  try {
    return JSON.parse(options.body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function stripDangerousHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<(iframe|object|embed|form)[\s\S]*?<\/\1>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
}

function paginateHtmlBlocks(html: string): string[] {
  const safe = stripDangerousHtml(html);
  const blocks = safe.match(/<(p|h[1-6]|ul|ol|table|blockquote|pre|div)[^>]*>[\s\S]*?<\/\1>/gi) || [safe];
  const pages: string[] = [];
  let cur = '';
  for (const b of blocks) {
    if (cur.length > 0 && cur.length + b.length > 2600) {
      pages.push(cur);
      cur = b;
    } else {
      cur += b;
    }
  }
  if (cur.trim()) pages.push(cur);
  return pages.length > 0 ? pages : ['<p>سند خالی است.</p>'];
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function classifyFile(name: string, mime: string): UploadedFile['category'] {
  const ext = name.toLowerCase().split('.').pop() || '';
  if (mime.includes('pdf') || ext === 'pdf') return 'pdf';
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return 'image';
  if (mime.startsWith('video/') || ['mp4', 'webm', 'mov'].includes(ext)) return 'video';
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a'].includes(ext)) return 'audio';
  if (['ppt', 'pptx'].includes(ext)) return 'slide';
  return 'document';
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result || ''));
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(file);
  });
}

export async function handleStaticApi<T = unknown>(
  rawUrl: string,
  options: RequestInit = {},
  storedToken: string | null = null
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const parsed = new URL(rawUrl, 'https://static.novara.local');
  const p = parsed.pathname;
  const bearer = getBearer(options, storedToken);
  const authUser = verifyLocalUserToken(bearer);
  if (p.startsWith('/api/billing/') && method !== 'GET' && !hasPermission(authUser, 'billing_manage')) throw new Error('خرید یا تغییر اشتراک فقط برای سازنده یا مدیر سیستم مجاز است.');
  if (p.startsWith('/api/enterprise/') && method !== 'GET' && !hasPermission(authUser, 'billing_manage')) throw new Error('تغییر تنظیمات و سقف سامانه فقط برای سازنده یا مدیر سیستم مجاز است.');
  if (authUser?.role === 'school_manager' && ((method === 'POST' && (p === '/api/rooms' || p === '/api/rooms/quick-create')) || (method !== 'GET' && /^\/api\/rooms\/\d+$/.test(p)))) throw new Error('مدیر مدرسه باید کلاس را از بخش کلاس‌های مدرسه مدیریت کند.');
  if ((p === '/api/rooms' || p === '/api/rooms/quick-create') && method === 'POST' && !hasPermission(authUser, 'rooms_manage')) throw new Error('فقط سازنده یا ادمین دارای مجوز می‌تواند کلاس بسازد.');
  const db = loadDB();
  const supportSession = bearer ? db.sessions[bearer] : undefined;
  if (authUser?.role === 'admin') {
    const permission = p.startsWith('/api/schools') || p.startsWith('/api/admin/schools') || p === '/api/creator/limit-check' ? 'schools_manage'
      : p.startsWith('/api/school-classes') || p === '/api/users' || (p.startsWith('/api/rooms') && method !== 'GET' && !p.endsWith('/teacher-login')) ? 'rooms_manage'
      : p === '/api/overview' ? 'monitor' : null;
    const sharedRead = method === 'GET' && (p === '/api/users' || p === '/api/schools' || p.startsWith('/api/school-classes')) && (hasPermission(authUser, 'schools_manage') || hasPermission(authUser, 'rooms_manage'));
    if (permission && !sharedRead && !hasPermission(authUser, permission)) throw new Error('شما مجوز این عملیات را ندارید.');
  }
  if (supportSession?.actorId && method !== 'GET') {
    if (p !== '/api/auth/me') throw new Error('نشست پشتیبانی فقط برای اصلاح مشخصات حساب مجاز است.');
    db.audit.push({ id: ++db.nextId, actor_id: supportSession.actorId, target_id: authUser!.id, action: `${method} ${p}`, created_at: nowIso() });
    saveDB(db);
  }

  const fail = (msg: string): never => {
    throw new Error(msg);
  };

  // Defense-in-depth edition lock (mirrors apiFetch so direct handleStaticApi calls are equally locked)
  const teacherLocked = isTeacherOnlyAndroidApp();
  const studentLocked = isStudentOnlyAndroidApp();
  if (teacherLocked || studentLocked) {
    if (studentLocked && /^\/api\/rooms\/[^/]+\/teacher-login$/.test(p)) {
      fail('ورود به‌عنوان مدرس در نسخه دانش‌آموز غیرفعال است.');
    }
    if (method === 'POST' && (p === '/api/rooms' || p === '/api/rooms/quick-create')) {
      fail('ساخت کلاس فقط از طریق نسخه سازنده (مدیر) مجاز است.');
    }
    if ((method === 'PUT' || method === 'PATCH' || method === 'DELETE') && /^\/api\/rooms\/\d+$/.test(p)) {
      fail('ویرایش یا حذف کلاس فقط از طریق نسخه سازنده (مدیر) مجاز است.');
    }
    if (p === '/api/auth/register' || p === '/api/auth/login') {
      fail('ثبت‌نام و ورود حساب کاربری در این نسخه قفل است.');
    }
    if (p.startsWith('/api/billing') && method !== 'GET') {
      fail('تغییر اشتراک فقط از طریق نسخه سازنده مجاز است.');
    }
    const slugGet = method === 'GET' ? p.match(/^\/api\/rooms\/([^/]+)$/) : null;
    if (studentLocked && slugGet && SEEDED_DEMO_SLUGS.has(decodeURIComponent(slugGet[1]).toLowerCase())) {
      fail('استفاده از کلاس‌های نمونه در نسخه دانش‌آموز مجاز نیست. لطفاً لینک کلاس معلم خود را وارد کنید.');
    }
  }

  // Check if URL hash contains a `?c=` room config to keep room state fresh
  if (typeof window !== 'undefined') {
    const hashQuery = window.location.hash.split('?')[1] || '';
    const cParam = new URLSearchParams(hashQuery).get('c') || new URLSearchParams(window.location.search).get('c');
    if (cParam) registerRoomFromShareCode(cParam);
  }

  // Platform administration: creator-only admin provisioning; explicit capabilities elsewhere.
  if (p.startsWith('/api/platform/admins')) {
    if (authUser?.role !== 'creator') fail('فقط سازنده می‌تواند ادمین‌ها و دسترسی‌هایشان را مدیریت کند.');
    const id = Number(p.split('/')[4]);
    if (method === 'GET') return { admins: db.users.filter((u) => u.role === 'admin' && !u.disabled).map(sanitizeUser) } as T;
    const b = parseJsonBody(options);
    if (method === 'POST' && p === '/api/platform/admins') {
      const name = String(b.name || '').trim(); const login = String(b.login || '').trim().toLowerCase(); const password = String(b.password || '');
      if (!name || login.length < 3 || password.length < 8) fail('نام، نام کاربری حداقل ۳ و رمز حداقل ۸ کاراکتر لازم است.');
      if (findUserByLogin(db, login)) fail('نام کاربری تکراری است.');
      const salt = randomId(16);
      const user: StoredUser = { id: ++db.nextId, name, email: login, role: 'admin', permissions: cleanPermissions(b.permissions), salt, pass_hash: hashPasswordSalted(salt, password), avatar_color: '#8b5cf6', created_at: nowIso() };
      db.users.push(user); db.audit.push({ id: ++db.nextId, actor_id: authUser!.id, target_id: user.id, action: 'admin:create', created_at: nowIso() }); saveDB(db);
      return { admin: sanitizeUser(user) } as T;
    }
    const target = db.users.find((u) => u.id === id && u.role === 'admin'); if (!target) fail('ادمین یافت نشد.');
    if (method === 'PUT' || method === 'DELETE') {
      if (b.password && String(b.password).length < 8) fail('رمز باید حداقل ۸ کاراکتر باشد.');
      if (b.name !== undefined && !String(b.name).trim()) fail('نام الزامی است.');
      if (b.permissions !== undefined) target!.permissions = cleanPermissions(b.permissions);
      if (b.name !== undefined) target!.name = String(b.name).trim();
      if (b.password) { target!.salt = randomId(16); target!.pass_hash = hashPasswordSalted(target!.salt, String(b.password)); }
      if (method === 'DELETE') target!.disabled = true;
      for (const [key, session] of Object.entries(db.sessions)) if (session.uid === id || session.actorId === id) delete db.sessions[key];
      db.audit.push({ id: ++db.nextId, actor_id: authUser!.id, target_id: id, action: method === 'DELETE' ? 'admin:disable' : 'admin:update', created_at: nowIso() }); saveDB(db);
      return { admin: sanitizeUser(target!) } as T;
    }
  }
  if (p === '/api/platform/monitor' && method === 'GET') {
    if (!hasPermission(authUser, 'monitor')) fail('مجوز مشاهده آمار ندارید.');
    const presence = JSON.parse(localStorage.getItem('novara_room_presence') || '{}') as Record<string, { students: number; updated_at: number }>;
    return { mode: 'local', schools: db.schools, rooms: db.rooms.map((room) => ({ ...sanitizeRoom(room, false), school_id: room.school_id, online_students: presence[room.slug]?.updated_at > Date.now() - 25000 ? presence[room.slug].students : null })) } as T;
  }
  if (p === '/api/platform/audit' && method === 'GET') {
    if (!hasPermission(authUser, 'support_access')) fail('مجوز مشاهده سابقه ندارید.');
    return { audit: db.audit.slice(-200).reverse() } as T;
  }
  const supportAccess = p.match(/^\/api\/support\/tickets\/(\d+)\/access$/);
  if (supportAccess && method === 'POST') {
    if (!hasPermission(authUser, 'support_access') || !hasPermission(authUser, 'support_view')) fail('مجوز ورود پشتیبانی ندارید.');
    const ticket = db.tickets.find((t) => t.id === Number(supportAccess[1]));
    const target = db.users.find((u) => u.id === ticket?.user_id && !u.disabled);
    if (!target || ['creator', 'admin'].includes(target.role)) fail('این حساب برای ورود پشتیبانی مجاز نیست.');
    db.audit.push({ id: ++db.nextId, actor_id: authUser!.id, target_id: target!.id, action: `support:access ticket:${ticket!.id}`, created_at: nowIso() });
    const token = issueUserSession(db, target!, authUser!.id);
    return { token, user: sanitizeUser(target!), expires_in: 900 } as T;
  }
  if (p === '/api/support/end-access' && method === 'POST') {
    // Ending a support session uses the original actor token, never a client-selected actor ID.
    if (!hasPermission(authUser, 'support_access')) fail('دسترسی مجاز نیست.');
    const b = parseJsonBody(options); const targetToken = String(b.session || '');
    if (db.sessions[targetToken]?.actorId === authUser!.id) { delete db.sessions[targetToken]; saveDB(db); }
    return { ok: true } as T;
  }

  // ---- Health & Overview ----
  if (p === '/api/health') {
    return { ok: true, service: 'novara-static', live: { totalOnline: 0, activeRoomsCount: 0, perRoom: {} } } as T;
  }

  if (p === '/api/overview') {
    if (!hasPermission(authUser, 'monitor')) fail('مجوز مشاهده آمار سامانه ندارید.');
    const fresh = loadDB();
    return {
      settings: fresh.org,
      live: { totalOnline: 0, activeRoomsCount: 0, perRoom: {} },
      counts: {
        rooms: fresh.rooms.length,
        recordings: fresh.recordings.length,
        exams: fresh.exams.length,
        courses: fresh.courses.length,
        tasksOpen: fresh.tasks.filter((t) => t.status !== 'done').length,
        ticketsOpen: fresh.tickets.filter((t) => t.status !== 'closed').length,
        users: fresh.users.length,
      },
      recentAttendance: fresh.attendance.slice(0, 6),
    } as T;
  }

  // ---- Auth ----
  if (p === '/api/auth/me' && method === 'GET') {
    if (!authUser) fail('لطفاً وارد حساب کاربری شوید.');
    return { user: sanitizeUser(authUser!) } as T;
  }

  if (p === '/api/auth/me' && method === 'PUT') {
    if (!authUser) fail('ابتدا وارد حساب شوید.');
    const b = parseJsonBody(options);
    if (['role','permissions','email','password','disabled'].some((key) => b[key] !== undefined)) fail('تغییر نقش، دسترسی یا رمز از این مسیر مجاز نیست.');
    const target = db.users.find((u) => u.id === authUser!.id)!;
    if (b.name !== undefined) { if (!String(b.name).trim()) fail('نام الزامی است.'); target.name = String(b.name).trim(); }
    if (b.phone !== undefined) target.phone = String(b.phone).trim();
    if (b.bio !== undefined) target.bio = String(b.bio).trim();
    saveDB(db); return { user: sanitizeUser(target) } as T;
  }

  if (p === '/api/auth/login' && method === 'POST') {
    const b = parseJsonBody(options);
    const idf = String(b.email || b.username || '').trim();
    const pass = String(b.password || '');
    const u = findUserByLogin(db, idf);
    if (!u || u.disabled || hashPasswordSalted(u.salt, pass) !== u.pass_hash) {
      fail('نام کاربری یا رمز عبور نادرست است.');
    }
    const token = issueUserSession(db, u!);
    return { token, user: sanitizeUser(u!) } as T;
  }

  if (p === '/api/auth/register' && method === 'POST') {
    const b = parseJsonBody(options);
    const name = String(b.name || '').trim();
    const email = String(b.email || '').trim().toLowerCase();
    const pass = String(b.password || '');
    if (!name || !email || pass.length < 4) fail('نام، ایمیل و رمز عبور (حداقل ۴ کاراکتر) الزامی است.');
    if (db.users.some((u) => u.email.toLowerCase() === email)) fail('این ایمیل قبلاً ثبت شده است.');
    const salt = randomId(12);
    const colors = ['#06b6d4', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899'];
    const u: StoredUser = {
      id: ++db.nextId,
      name,
      email,
      phone: String(b.phone || ''),
      role: b.role === 'operator' ? 'operator' : 'student',
      avatar_color: colors[db.nextId % colors.length],
      bio: '',
      created_at: nowIso(),
      salt,
      pass_hash: hashPasswordSalted(salt, pass),
    };
    db.users.push(u);
    saveDB(db);
    const token = issueUserSession(db, u);
    return { token, user: sanitizeUser(u) } as T;
  }

  // ---- Rooms ----
  if (p === '/api/rooms/quick-create' && method === 'POST') {
    const b = parseJsonBody(options);
    const title = String(b.title || '').trim();
    const tUser = String(b.teacher_username || '').trim().toLowerCase();
    const tPass = String(b.teacher_password || '');
    if (!title) fail('عنوان کلاس را وارد کنید.');
    if (tUser.length < 3) fail('نام کاربری مدرس باید حداقل ۳ کاراکتر باشد.');
    if (tPass.length < 4) fail('رمز عبور مدرس باید حداقل ۴ کاراکتر باشد.');
    if (db.rooms.length >= db.org.max_rooms) fail(`حداکثر سقف ${db.org.max_rooms} اتاق تکمیل شده است.`);

    const room_type =
      b.room_type === 'webinar' || b.room_type === 'video_conference' ? b.room_type : 'class';
    const max_cameras = Math.max(1, Math.min(50, Number(b.max_cameras) || (room_type === 'video_conference' ? 20 : 4)));
    // Always generate a short 6-character code unless an explicit ASCII custom slug was passed
    const slug = makeSlug(typeof b.slug === 'string' ? b.slug : '', db.rooms);
    const salt = randomId(12);
    const guestPass = String(b.password || '').trim();
    const teacherName = String(b.teacher_name || '').trim() || tUser;
    const teacher_pass_hash = hashPasswordSalted(salt, tPass);

    const room: StoredRoom = {
      id: ++db.nextId,
      slug,
      title,
      description: String(b.description || '').trim(),
      room_type,
      owner_id: authUser?.id || 1,
      owner_name: authUser?.name || teacherName,
      school_name: String(b.school_name || '').trim(),
      teacher_name: teacherName,
      teacher_username: tUser,
      teacher_pass_hash,
      guest_pass_hash: guestPass ? hashPasswordSalted(salt, guestPass) : '',
      salt,
      relay_key: slug,
      allow_guest: b.allow_guest === false ? 0 : 1,
      recording_enabled: b.recording_enabled === false ? 0 : 1,
      chat_locked: 0,
      max_cameras,
      max_students: b.max_students !== undefined || b.student_count !== undefined ? Number(b.max_students ?? b.student_count) : undefined,
      welcome_message: 'به کلاس آنلاین خوش آمدید!',
      status: 'active',
      scheduled_at: 'آماده برگزاری',
      created_at: nowIso(),
    };
    if (room.max_students !== undefined && (!Number.isSafeInteger(room.max_students) || room.max_students < 1)) fail('ظرفیت کلاس معتبر نیست.');
    room.share_code = buildShareCodeForRoom(room);
    db.rooms.unshift(room);
    saveDB(db);

    // Publish salted-hash room config across Nostr NIP-78 (port 443), ntfy.sh (port 443), & MQTT retained
    // so the short 6-char link `/c/<slug>` works on ANY phone/PC worldwide!
    const cloudSync = await publishRoomMetaToCloud(buildRoomConfigObject(room), 2800);

    const teacherToken = signLocalToken({
      kind: 'room_teacher',
      roomId: room.id,
      slug: room.slug,
      name: teacherName,
      username: tUser,
      verifier: teacher_pass_hash,
      exp: Date.now() + 7 * 86400 * 1000,
    });

    return {
      room: sanitizeRoom(room, true),
      sharePath: `/c/${room.slug}`,
      cloudSync,
      teacherToken,
      teacher: { name: teacherName, username: tUser },
    } as T;
  }

  const resyncMatch = p.match(/^\/api\/rooms\/([^/]+)\/sync$/);
  if (resyncMatch && method === 'POST') {
    const slug = decodeURIComponent(resyncMatch[1]).toLowerCase();
    const r = getStoredRoomBySlug(slug);
    if (!r) fail('اتاق یافت نشد.');
    const cloudSync = await publishRoomMetaToCloud(buildRoomConfigObject(r!), 4500);
    return { cloudSync } as T;
  }

  const teacherLoginMatch = p.match(/^\/api\/rooms\/([^/]+)\/teacher-login$/);
  if (teacherLoginMatch && method === 'POST') {
    if (isStudentOnlyAndroidApp()) {
      fail('ورود به‌عنوان مدرس در نسخه دانش‌آموز غیرفعال است.');
    }
    const slug = decodeURIComponent(teacherLoginMatch[1]).toLowerCase();
    const b = parseJsonBody(options);
    const idf = String(b.username || b.email || '').trim().toLowerCase();
    const pass = String(b.password || '');
    let fresh = loadDB();
    let room = fresh.rooms.find((r) => r.slug.toLowerCase() === slug);

    // If opened on a brand-new device before cloud metadata finished hydrating, pull fresh metadata now!
    if (!room || (!room.teacher_pass_hash && room.title.startsWith('کلاس آنلاین ('))) {
      const cloudCfg = await fetchRoomMetaFromCloud(slug, 4500);
      if (cloudCfg) {
        room = registerRoomConfigObject(cloudCfg);
        fresh = loadDB();
      }
    }
    if (!room) fail('اطلاعات کلاس از شبکه ابری دریافت نشد. لطفاً اینترنت خود را بررسی کرده و دوباره تلاش کنید.');

    // Enforce Creator block / license expiry for teachers
    if (room!.status === 'archived') {
      fail('این کلاس توسط سازنده غیرفعال یا مسدود شده است. برای فعال‌سازی با مدیر تماس بگیرید.');
    }
    if (isRoomLicenseExpired(room!.expires_at)) {
      fail('مهلت اشتراک این کلاس به پایان رسیده است. برای تمدید با سازنده (مدیر) تماس بگیرید.');
    }

    const teacherAppLocked = isTeacherOnlyAndroidApp();

    // In locked Teacher Android APK (`ir.novara.teacher`), forbid free demo rooms without explicit Creator credentials
    if (teacherAppLocked && SEEDED_DEMO_SLUGS.has(room!.slug.toLowerCase()) && !(room!.teacher_username && room!.teacher_pass_hash)) {
      fail('استفاده رایگان از کلاس‌های نمونه در نسخه مدرس مجاز نیست. لطفاً لینک و رمز اختصاصی کلاس خود را از سازنده دریافت کنید.');
    }

    // 1. Check dedicated per-room teacher username + password verifier
    if (
      room!.teacher_username &&
      room!.teacher_pass_hash &&
      room!.teacher_username.toLowerCase() === idf &&
      hashPasswordSalted(room!.salt, pass) === room!.teacher_pass_hash
    ) {
      const displayName = room!.teacher_name || room!.teacher_username;
      const roomToken = signLocalToken({
        kind: 'room_teacher',
        roomId: room!.id,
        slug: room!.slug,
        name: displayName,
        username: room!.teacher_username,
        verifier: room!.teacher_pass_hash,
        exp: Date.now() + 7 * 86400 * 1000,
      });
      return { mode: 'room_teacher', roomToken, displayName, role: 'host' } as T;
    }

    // In locked Teacher Android APK, NEVER fall back to default demo platform accounts (teacher/123456, admin/123456)
    if (teacherAppLocked) {
      if (!(room!.teacher_username && room!.teacher_pass_hash)) {
        fail('برای این کلاس نام کاربری و رمز اختصاصی مدرس تعریف نشده است. از سازنده بخواهید اشتراک مدرس را فعال کند.');
      }
      fail('نام کاربری یا رمز عبور اختصاصی مدرس نادرست است.');
    }

    // 2. Fallback to platform accounts (admin / teacher / registered users) — Creator/Website only
    const u = findUserByLogin(fresh, idf);
    if (u && hashPasswordSalted(u.salt, pass) === u.pass_hash) {
      const token = signLocalToken({
        kind: 'user',
        uid: u.id,
        email: u.email,
        role: u.role,
        name: u.name,
        exp: Date.now() + 7 * 86400 * 1000,
      });
      return { mode: 'account', token, user: sanitizeUser(u), displayName: u.name, role: u.role } as T;
    }

    fail('نام کاربری یا رمز عبور مدرس نادرست است.');
  }

  if (p === '/api/rooms' && method === 'GET') {
    const fresh = loadDB();
    const isAdmin = authUser?.role === 'admin' || authUser?.role === 'operator';
    return {
      rooms: fresh.rooms.map((r) => sanitizeRoom(r, Boolean(isAdmin || (authUser && authUser.id === r.owner_id)))),
      maxRooms: fresh.org.max_rooms,
    } as T;
  }

  if (p === '/api/rooms' && method === 'POST') {
    if (!authUser) fail('برای ساخت اتاق از پنل وارد شوید.');
    const b = parseJsonBody(options);
    const title = String(b.title || '').trim();
    if (!title) fail('عنوان اتاق الزامی است.');
    const room_type =
      b.room_type === 'webinar' || b.room_type === 'video_conference' ? b.room_type : 'class';
    const max_cameras = Math.max(1, Math.min(50, Number(b.max_cameras) || (room_type === 'video_conference' ? 20 : 4)));
    const slug = makeSlug(typeof b.slug === 'string' ? b.slug : '', db.rooms);
    const salt = randomId(12);
    const guestPass = String(b.password || '').trim();
    const tUser = String(b.teacher_username || '').trim().toLowerCase();
    const tPass = String(b.teacher_password || '');
    const room: StoredRoom = {
      id: ++db.nextId,
      slug,
      title,
      description: String(b.description || ''),
      room_type,
      owner_id: authUser!.id,
      owner_name: authUser!.name,
      school_name: String(b.school_name || '').trim(),
      teacher_name: String(b.teacher_name || '').trim(),
      teacher_username: tUser,
      teacher_pass_hash: tUser && tPass.length >= 4 ? hashPasswordSalted(salt, tPass) : '',
      guest_pass_hash: guestPass ? hashPasswordSalted(salt, guestPass) : '',
      salt,
      relay_key: slug,
      allow_guest: b.allow_guest === false ? 0 : 1,
      recording_enabled: b.recording_enabled === false ? 0 : 1,
      chat_locked: 0,
      max_cameras,
      welcome_message: String(b.welcome_message || 'به کلاس آنلاین خوش آمدید!'),
      status: b.status === 'archived' ? 'archived' : 'active',
      expires_at: String(b.expires_at || '').trim().slice(0, 32),
      scheduled_at: String(b.scheduled_at || 'آماده برگزاری'),
      created_at: nowIso(),
    };
    room.share_code = buildShareCodeForRoom(room);
    db.rooms.unshift(room);
    saveDB(db);
    await publishRoomMetaToCloud(buildRoomConfigObject(room), 2600);
    return { room: sanitizeRoom(room, true) } as T;
  }

  const roomMembersMatch = p.match(/^\/api\/rooms\/(\d+)\/members(?:\/(\d+))?$/);
  if (roomMembersMatch) {
    const rid = Number(roomMembersMatch[1]);
    const mid = roomMembersMatch[2] ? Number(roomMembersMatch[2]) : null;
    if (method === 'GET') {
      return { members: db.members.filter((m) => m.room_id === rid) } as T;
    }
    if (method === 'POST') {
      const b = parseJsonBody(options);
      const email = String(b.email || '').trim().toLowerCase();
      const m: StoredMember = {
        id: ++db.nextId,
        room_id: rid,
        user_id: null,
        email,
        display_name: String(b.display_name || email.split('@')[0] || 'کاربر'),
        room_role: String(b.room_role || 'participant'),
      };
      db.members.push(m);
      saveDB(db);
      return { member: m } as T;
    }
    if (method === 'DELETE' && mid) {
      db.members = db.members.filter((m) => !(m.room_id === rid && m.id === mid));
      saveDB(db);
      return { ok: true } as T;
    }
  }

  const roomAttMatch = p.match(/^\/api\/rooms\/(\d+)\/attendance$/);
  if (roomAttMatch && method === 'GET') {
    const rid = Number(roomAttMatch[1]);
    return { attendance: db.attendance.filter((a) => a.room_id === rid) } as T;
  }

  const roomIdMatch = p.match(/^\/api\/rooms\/(\d+)$/);
  if (roomIdMatch && (method === 'PUT' || method === 'DELETE')) {
    if (!authUser) fail('دسترسی غیرمجاز.');
    const rid = Number(roomIdMatch[1]);
    const idx = db.rooms.findIndex((r) => r.id === rid);
    if (idx < 0) fail('اتاق یافت نشد.');
    if (method === 'DELETE') {
      db.rooms.splice(idx, 1);
      saveDB(db);
      return { ok: true } as T;
    }
    const r = db.rooms[idx];
    const b = parseJsonBody(options);
    if (b.title !== undefined) r.title = String(b.title).trim() || r.title;
    if (b.description !== undefined) r.description = String(b.description);
    if (b.room_type === 'class' || b.room_type === 'webinar' || b.room_type === 'video_conference') r.room_type = b.room_type;
    if (b.max_cameras !== undefined) r.max_cameras = Math.max(1, Math.min(50, Number(b.max_cameras) || r.max_cameras));
    if (b.allow_guest !== undefined) r.allow_guest = b.allow_guest ? 1 : 0;
    if (b.recording_enabled !== undefined) r.recording_enabled = b.recording_enabled ? 1 : 0;
    if (b.scheduled_at !== undefined) r.scheduled_at = String(b.scheduled_at);
    if (b.status === 'active' || b.status === 'archived' || b.status === 'scheduled') r.status = b.status;
    if (b.expires_at !== undefined) r.expires_at = String(b.expires_at).trim().slice(0, 32);
    if (b.welcome_message !== undefined) r.welcome_message = String(b.welcome_message);
    if (b.school_name !== undefined) r.school_name = String(b.school_name).trim();
    if (b.teacher_name !== undefined) r.teacher_name = String(b.teacher_name).trim();
    if (b.teacher_username !== undefined) r.teacher_username = String(b.teacher_username).trim().toLowerCase();
    if (typeof b.teacher_password === 'string' && b.teacher_password.length >= 4) {
      r.teacher_pass_hash = hashPasswordSalted(r.salt, b.teacher_password);
    }
    if (b.password === '') {
      r.guest_pass_hash = '';
    } else if (typeof b.password === 'string' && b.password.length > 0) {
      r.guest_pass_hash = hashPasswordSalted(r.salt, b.password);
    }
    r.share_code = buildShareCodeForRoom(r);
    saveDB(db);
    void publishRoomMetaToCloud(buildRoomConfigObject(r), 2600);
    return { room: sanitizeRoom(r, true) } as T;
  }

  const roomSlugMatch = p.match(/^\/api\/rooms\/([^/]+)$/);
  if (roomSlugMatch && method === 'GET') {
    const slug = decodeURIComponent(roomSlugMatch[1]).toLowerCase();
    const fresh = loadDB();
    let r = fresh.rooms.find((x) => x.slug.toLowerCase() === slug);
    let isProvisional = false;
    const isSeeded = ['cyber-security', 'web-webinar', 'tech-meeting', 'calligraphy-live'].includes(slug);

    // On a different phone/PC opening the short link `#/c/k7m2p9`, fetch room metadata from port-443 cloud relays!
    if (!r || (!isSeeded && r.title.startsWith('کلاس آنلاین ('))) {
      const cloudCfg = await fetchRoomMetaFromCloud(slug, 4200);
      if (cloudCfg) {
        r = registerRoomConfigObject(cloudCfg);
      } else if (!r) {
        if (!/^[a-z0-9-]{3,40}$/.test(slug)) {
          fail('کد کلاس نامعتبر است.');
        }
        r = ensureProvisionalRoom(slug);
        isProvisional = true;
      } else {
        isProvisional = true;
      }
    }

    const canPriv = Boolean(authUser && (authUser.role === 'admin' || authUser.id === r!.owner_id));
    return { room: sanitizeRoom(r!, canPriv), provisional: isProvisional } as T;
  }

  // ---- Files & Client-side Word (.docx) / Text Preview ----
  if (p === '/api/files/preview' && method === 'GET') {
    const fileUrl = parsed.searchParams.get('url') || '';
    if (memoryPreviewCache.has(fileUrl)) {
      return memoryPreviewCache.get(fileUrl) as T;
    }
    const entry = memoryFileBuffers.get(fileUrl);
    if (!entry) {
      return { error: 'فایل در این مرورگر یافت نشد. مدرس باید فایل را در همین جلسه بارگذاری کند.' } as T;
    }
    const lower = entry.name.toLowerCase();
    if (lower.endsWith('.doc')) {
      return {
        type: 'unsupported_doc',
        pages: [],
        totalPages: 0,
        message: 'فرمت قدیمی .doc پشتیبانی نمی‌شود؛ لطفاً فایل را با فرمت .docx ذخیره و آپلود کنید.',
      } as T;
    }
    if (lower.endsWith('.docx')) {
      const mammothMod = await import('mammoth/mammoth.browser.min.js');
      const mammoth = mammothMod.default || mammothMod;
      const result = await mammoth.convertToHtml({ arrayBuffer: entry.buffer.slice(0) });
      const pages = paginateHtmlBlocks(result.value || '');
      const out = { type: 'docx', pages, totalPages: pages.length };
      memoryPreviewCache.set(fileUrl, out);
      return out as T;
    }
    const text = new TextDecoder().decode(entry.buffer);
    const lines = text.split(/\r?\n/);
    const pages: string[] = [];
    for (let i = 0; i < lines.length; i += 32) {
      pages.push(`<pre style="white-space:pre-wrap;font-family:inherit;line-height:1.8">${escapeHtml(lines.slice(i, i + 32).join('\n'))}</pre>`);
    }
    const out = { type: 'text', pages: pages.length ? pages : ['<p>فایل خالی است.</p>'], totalPages: Math.max(1, pages.length) };
    memoryPreviewCache.set(fileUrl, out);
    return out as T;
  }

  if (p === '/api/files' && method === 'GET') {
    const ridParam = parsed.searchParams.get('room_id');
    const list = ridParam
      ? db.files.filter((f) => f.room_id === Number(ridParam) || f.room_id === null)
      : db.files;
    // Drop dead blob: URLs from previous reloads
    const live = list.filter((f) => !f.url.startsWith('blob:') || memoryFileBuffers.has(f.url));
    return { files: live } as T;
  }

  if (p === '/api/files/upload' && method === 'POST') {
    const fd = options.body as FormData;
    const file = fd?.get('file') as File | null;
    if (!file) fail('فایلی انتخاب نشده است.');
    const roomIdRaw = fd.get('room_id');
    const room_id = roomIdRaw ? Number(roomIdRaw) || null : null;
    const buf = await file!.arrayBuffer();
    const cat = classifyFile(file!.name, file!.type || '');
    // Compress phone screenshots/photos (>120KB) to crisp JPEG data URLs (<=190KB) so EVERY student phone
    // receives the actual image across WSS relays (never a broken local-only blob: URL!).
    let url: string;
    if (cat === 'image') {
      if (file!.size <= 140 * 1024) {
        url = await readFileAsDataUrl(file!);
      } else {
        url = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof Image === 'undefined' || typeof document === 'undefined') {
              return resolve(URL.createObjectURL(file!));
            }
            const img = new Image();
            img.onload = () => {
              const maxSide = 1280;
              const sc = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
              const cw = Math.max(80, Math.round(img.width * sc));
              const ch = Math.max(80, Math.round(img.height * sc));
              const c = document.createElement('canvas');
              c.width = cw;
              c.height = ch;
              const ctx = c.getContext('2d');
              if (!ctx) return resolve(URL.createObjectURL(file!));
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, cw, ch);
              ctx.drawImage(img, 0, 0, cw, ch);
              let q = 0.78;
              let out = c.toDataURL('image/jpeg', q);
              while (out.length > 240_000 && q > 0.28) {
                q -= 0.12;
                out = c.toDataURL('image/jpeg', q);
              }
              resolve(out);
            };
            img.onerror = () => resolve(URL.createObjectURL(file!));
            img.src = String(reader.result || '');
          };
          reader.onerror = () => resolve(URL.createObjectURL(file!));
          reader.readAsDataURL(file!);
        });
      }
    } else {
      url = URL.createObjectURL(file!);
    }
    memoryFileBuffers.set(url, { buffer: buf, mime: file!.type || 'application/octet-stream', name: file!.name });

    const rec: UploadedFile = {
      id: ++db.nextId,
      uploader_id: authUser?.id ?? null,
      uploader_name: authUser?.name || 'مدرس کلاس',
      room_id,
      original_name: file!.name,
      stored_name: file!.name,
      mime_type: file!.type || 'application/octet-stream',
      size_bytes: file!.size,
      category: cat,
      url,
      created_at: nowIso(),
    };
    db.files.unshift(rec);
    // Avoid exceeding localStorage quota with large data URLs
    const toPersist = { ...db, files: db.files.filter((f) => f.url.length < 180_000).slice(0, 40) };
    saveDB(toPersist);
    return { file: rec } as T;
  }

  const fileDel = p.match(/^\/api\/files\/(\d+)$/);
  if (fileDel && method === 'DELETE') {
    const id = Number(fileDel[1]);
    db.files = db.files.filter((f) => f.id !== id);
    saveDB(db);
    return { ok: true } as T;
  }

  // ---- Recordings (Browser-saved session recordings w/ video + separate audio download!) ----
  if (p === '/api/recordings' && method === 'GET') {
    return { recordings: db.recordings } as T;
  }

  if (p === '/api/recordings/upload' && method === 'POST') {
    const fd = options.body as FormData;
    const roomId = Number(fd?.get('room_id') || 0);
    const room = db.rooms.find((r) => r.id === roomId);
    const roomTeacher = !authUser && room ? verifyLocalRoomTeacherToken(bearer, room.slug) : null;
    if (!authUser && !roomTeacher) fail('فقط مدرس یا اپراتور مجاز به ذخیره ضبط است.');
    const video = fd?.get('video') as Blob | null;
    const audio = fd?.get('audio') as Blob | null;
    const video_url = video ? URL.createObjectURL(video) : '';
    const audio_url = audio ? URL.createObjectURL(audio) : '';
    const dur = Number(fd?.get('duration_seconds') || 0);
    const rec: Recording = {
      id: ++db.nextId,
      room_id: roomId || null,
      room_title: room?.title || 'کلاس آنلاین',
      title: String(fd?.get('title') || `ضبط ${room?.title || 'کلاس'}`),
      recorded_by_name: authUser?.name || roomTeacher?.name || 'مدرس',
      resolution: '1280x720',
      duration_seconds: dur,
      video_url,
      video_size: video?.size || 0,
      audio_url,
      audio_size: audio?.size || 0,
      share_token: randomId(12),
      is_public: 1,
      views: 0,
      created_at: nowIso(),
    };
    db.recordings.unshift(rec);
    db.org.recording_used_seconds += dur;
    saveDB(db);
    return { recording: rec } as T;
  }

  const recShare = p.match(/^\/api\/recordings\/share\/([^/]+)$/);
  if (recShare && method === 'GET') {
    const tok = recShare[1];
    const rec = db.recordings.find((r) => r.share_token === tok && r.is_public);
    if (!rec) fail('ویدیوی ضبط‌شده در این مرورگر در دسترس نیست.');
    rec!.views += 1;
    saveDB(db);
    return { recording: rec } as T;
  }

  const recId = p.match(/^\/api\/recordings\/(\d+)$/);
  if (recId) {
    const id = Number(recId[1]);
    const rec = db.recordings.find((r) => r.id === id);
    if (!rec) fail('ضبط یافت نشد.');
    if (method === 'DELETE') {
      db.recordings = db.recordings.filter((r) => r.id !== id);
      saveDB(db);
      return { ok: true } as T;
    }
    if (method === 'PATCH') {
      const b = parseJsonBody(options);
      if (b.title !== undefined) rec!.title = String(b.title);
      if (b.is_public !== undefined) rec!.is_public = b.is_public ? 1 : 0;
      saveDB(db);
      return { recording: rec } as T;
    }
  }

  // ---- Billing & Fanotech Plans ----
  if (p === '/api/billing/plans' && method === 'GET') {
    return { catalog: ALL_CATALOG, settings: db.org } as T;
  }
  if (p === '/api/billing/coupons' && method === 'GET') return { coupons: db.coupons } as T;
  if (p === '/api/billing/coupons' && method === 'POST') {
    const b = parseJsonBody(options);
    const c: StoredCoupon = {
      id: ++db.nextId,
      code: String(b.code || '').toUpperCase().trim(),
      discount_type: b.discount_type === 'fixed' ? 'fixed' : 'percent',
      discount_value: Number(b.discount_value) || 10,
      applies_to: String(b.applies_to || 'all'),
      usage_limit: Number(b.usage_limit) || 100,
      used_count: 0,
      active: 1,
      expires_at: futureIso(90),
    };
    db.coupons.unshift(c);
    saveDB(db);
    return { coupon: c } as T;
  }
  const cDel = p.match(/^\/api\/billing\/coupons\/(\d+)$/);
  if (cDel && method === 'DELETE') {
    db.coupons = db.coupons.filter((c) => c.id !== Number(cDel[1]));
    saveDB(db);
    return { ok: true } as T;
  }
  if (p === '/api/billing/coupons/validate' && method === 'POST') {
    const b = parseJsonBody(options);
    const code = String(b.code || '').toUpperCase().trim();
    const amount = Number(b.amount || 0);
    const c = db.coupons.find((x) => x.code.toUpperCase() === code && x.active);
    if (!c) fail('کد تخفیف نامعتبر یا منقضی است.');
    const discount =
      c!.discount_type === 'percent' ? Math.round((amount * c!.discount_value) / 100) : Math.min(amount, c!.discount_value);
    return { valid: true, coupon: c, discountAmount: discount, finalAmount: Math.max(0, amount - discount) } as T;
  }
  if (p === '/api/billing/invoices' && method === 'GET') return { invoices: db.invoices, subscription: db.org } as T;
  if (p === '/api/billing/checkout' && method === 'POST') {
    const b = parseJsonBody(options);
    const planId = String(b.planId || '');
    const dur = Number(b.durationMonths || 1);
    const found = findPlanForCheckout(planId, dur);
    const subtotal = found ? found.unitPrice : Number(b.amount || 0);
    const code = String(b.couponCode || '').toUpperCase().trim();
    const c = code ? db.coupons.find((x) => x.code === code && x.active) : undefined;
    const discount = c
      ? c.discount_type === 'percent'
        ? Math.round((subtotal * c.discount_value) / 100)
        : Math.min(subtotal, c.discount_value)
      : 0;
    const after = Math.max(0, subtotal - discount);
    const tax = Math.round(after * 0.1);
    const inv: Invoice = {
      id: ++db.nextId,
      invoice_number: `NC-1405-${1000 + db.nextId}`,
      buyer_name: String(b.buyerName || authUser?.name || 'کاربر NOVARA'),
      buyer_email: String(b.buyerEmail || authUser?.email || 'user@novara.ir'),
      buyer_org: String(b.buyerOrg || ''),
      items: [{ title: found?.title || String(b.title || 'سرویس NOVARA'), qty: 1, price: subtotal }],
      subtotal,
      discount_amount: discount,
      coupon_code: c?.code || '',
      tax_amount: tax,
      total_amount: after + tax,
      payment_method: String(b.paymentMethod || 'درگاه شاپرک (شبیه‌سازی)'),
      tracking_code: `TRK-${Math.floor(1000000 + Math.random() * 8999999)}`,
      status: 'paid',
      created_at: nowIso(),
    };
    db.invoices.unshift(inv);
    if (found && found.users > 0) {
      db.org.plan_id = found.id;
      db.org.plan_name = found.title;
      db.org.max_concurrent_users = found.users;
      db.org.plan_expires_at = futureIso(found.durationDays || 30);
    }
    if (found?.quotaHours) db.org.recording_quota_hours += found.quotaHours;
    if (c) c.used_count += 1;
    saveDB(db);
    return { invoice: inv, settings: db.org } as T;
  }

  // ---- Exams ----
  const normalizeExamQuestions = (rawQs: unknown): Array<{ id: number; q_type: 'mcq' | 'tf' | 'essay'; prompt: string; options: string[]; correct_answer?: string; points: number }> => {
    if (!Array.isArray(rawQs)) return [];
    return rawQs.map((qRaw, idx) => {
      const q = (qRaw || {}) as Record<string, unknown>;
      const rawType = String(q.q_type || q.type || 'mcq');
      const q_type: 'mcq' | 'tf' | 'essay' = rawType === 'essay' ? 'essay' : rawType === 'tf' ? 'tf' : 'mcq';
      const numId = typeof q.id === 'number' ? q.id : Number(String(q.id || '').replace(/\D/g, '')) || idx + 1;
      const corr =
        q.correct_answer !== undefined
          ? String(q.correct_answer)
          : q.correctIndex !== undefined
            ? String(q.correctIndex)
            : undefined;
      return {
        id: numId,
        q_type,
        prompt: String(q.prompt || q.text || ''),
        options: Array.isArray(q.options) ? q.options.map((o) => String(o)) : q_type === 'tf' ? ['درست', 'نادرست'] : [],
        correct_answer: corr,
        points: Number(q.points || 0),
      };
    });
  };
  const normalizeExamSummary = (exRaw: Record<string, unknown>) => {
    const qs = normalizeExamQuestions(exRaw.questions);
    const maxScore = Number(exRaw.max_score || qs.reduce((s, q) => s + Number(q.points || 0), 0) || 100);
    return {
      ...exRaw,
      creator_name: String(exRaw.creator_name || 'مدرس کلاس'),
      questions_count: Number(exRaw.questions_count ?? qs.length),
      max_score: maxScore,
      attempts_count: Number(exRaw.attempts_count ?? 0),
    };
  };
  const normalizeExamAttempt = (aRaw: Record<string, unknown>) => {
    const autoScore = Number(aRaw.auto_score ?? aRaw.score ?? 0);
    const manualScore = Number(aRaw.manual_score ?? 0);
    const totalScore = Number(aRaw.total_score ?? (aRaw.score !== undefined ? aRaw.score : autoScore + manualScore));
    const maxScore = Number(aRaw.max_score ?? aRaw.total_points ?? 100);
    return {
      ...aRaw,
      user_name: String(aRaw.user_name || aRaw.student_name || 'شرکت‌کننده'),
      answers_json: typeof aRaw.answers_json === 'string' ? aRaw.answers_json : JSON.stringify(aRaw.answers || {}),
      essay_scores_json: typeof aRaw.essay_scores_json === 'string' ? aRaw.essay_scores_json : JSON.stringify(aRaw.essay_scores || {}),
      auto_score: autoScore,
      manual_score: manualScore,
      total_score: totalScore,
      max_score: maxScore,
      status: String(aRaw.status || 'graded'),
      submitted_at: String(aRaw.submitted_at || nowIso()),
    };
  };
  if (p === '/api/exams' && method === 'GET') {
    const exams = (db.exams || []).map((x) => normalizeExamSummary(x as Record<string, unknown>));
    const myAttempts = (db.examAttempts || []).map((a) => normalizeExamAttempt(a as Record<string, unknown>));
    return { exams, myAttempts } as T;
  }
  if (p === '/api/exams' && method === 'POST') {
    const b = parseJsonBody(options);
    const qs = normalizeExamQuestions(b.questions);
    const ex = {
      id: ++db.nextId,
      ...b,
      questions: qs,
      creator_name: authUser?.name || 'مدرس کلاس',
      questions_count: qs.length,
      max_score: qs.reduce((s, q) => s + Number(q.points || 0), 0) || 100,
      status: 'published',
      attempts_count: 0,
      created_at: nowIso(),
    };
    db.exams.unshift(ex);
    saveDB(db);
    return { exam: normalizeExamSummary(ex as Record<string, unknown>) } as T;
  }
  const exSub = p.match(/^\/api\/exams\/(\d+)\/submit$/);
  if (exSub && method === 'POST') {
    const eid = Number(exSub[1]);
    const ex = db.exams.find((x) => x.id === eid) as Record<string, unknown> | undefined;
    if (!ex) fail('آزمون یافت نشد.');
    const qs = normalizeExamQuestions(ex!.questions);
    const b = parseJsonBody(options);
    const answers = (b.answers || {}) as Record<string, string>;
    let autoScore = 0;
    let maxScore = 0;
    for (const q of qs) {
      maxScore += Number(q.points || 0);
      if (q.q_type !== 'essay' && q.correct_answer !== undefined && String(answers[String(q.id)] ?? '') === String(q.correct_answer)) {
        autoScore += Number(q.points || 0);
      }
    }
    const hasEssay = qs.some((q) => q.q_type === 'essay');
    const attempt = {
      id: ++db.nextId,
      exam_id: eid,
      user_name: authUser?.name || String(b.student_name || 'شرکت‌کننده'),
      student_name: authUser?.name || String(b.student_name || 'شرکت‌کننده'),
      answers_json: JSON.stringify(answers),
      essay_scores_json: '{}',
      auto_score: autoScore,
      manual_score: 0,
      total_score: autoScore,
      max_score: maxScore || 100,
      score: autoScore,
      total_points: maxScore || 100,
      status: hasEssay ? 'pending_review' : 'graded',
      submitted_at: nowIso(),
    };
    db.examAttempts.unshift(attempt);
    ex!.attempts_count = Number(ex!.attempts_count || 0) + 1;
    saveDB(db);
    return { attempt: normalizeExamAttempt(attempt), hasEssay } as T;
  }
  const exGrade = p.match(/^\/api\/exams\/attempts\/(\d+)\/grade$/);
  if (exGrade && method === 'POST') {
    const aid = Number(exGrade[1]);
    const att = db.examAttempts.find((a) => a.id === aid) as Record<string, unknown> | undefined;
    if (att) {
      const b = parseJsonBody(options);
      if (b.essay_scores && typeof b.essay_scores === 'object') {
        const scoresObj = b.essay_scores as Record<string, number>;
        const manual = Object.values(scoresObj).reduce((s, v) => s + Number(v || 0), 0);
        const autoS = Number(att.auto_score ?? att.score ?? 0);
        att.essay_scores_json = JSON.stringify(scoresObj);
        att.manual_score = manual;
        att.total_score = autoS + manual;
        att.score = autoS + manual;
      } else if (b.score !== undefined) {
        att.total_score = Number(b.score);
        att.score = Number(b.score);
      }
      att.status = 'graded';
      saveDB(db);
    }
    return { attempt: att ? normalizeExamAttempt(att) : null } as T;
  }
  const exOne = p.match(/^\/api\/exams\/(\d+)$/);
  if (exOne) {
    const eid = Number(exOne[1]);
    if (method === 'GET') {
      const exam = db.exams.find((x) => x.id === eid) as Record<string, unknown> | undefined;
      const questions = exam ? normalizeExamQuestions(exam.questions) : [];
      const attempts = (db.examAttempts || [])
        .filter((a) => a.exam_id === eid)
        .map((a) => normalizeExamAttempt(a as Record<string, unknown>));
      return {
        exam: exam ? normalizeExamSummary(exam) : null,
        questions,
        attempts,
      } as T;
    }
    if (method === 'DELETE') {
      db.exams = db.exams.filter((x) => x.id !== eid);
      saveDB(db);
      return { ok: true } as T;
    }
  }

  // ---- Courses ----
  if (p === '/api/courses' && method === 'GET') return { courses: db.courses } as T;
  if (p === '/api/courses' && method === 'POST') {
    const b = parseJsonBody(options);
    const c = { id: ++db.nextId, ...b, instructor_name: authUser?.name || 'مدرس', enrolled_count: 0, lessons_count: 0, status: 'published', created_at: nowIso() };
    db.courses.unshift(c);
    saveDB(db);
    return { course: c } as T;
  }
  const cLesson = p.match(/^\/api\/courses\/(\d+)\/lessons$/);
  if (cLesson && method === 'POST') {
    const cid = Number(cLesson[1]);
    const b = parseJsonBody(options);
    const l = { id: ++db.nextId, course_id: cid, ...b, sort_order: db.lessons.length + 1 };
    db.lessons.push(l);
    const course = db.courses.find((c) => c.id === cid);
    if (course) course.lessons_count = Number(course.lessons_count || 0) + 1;
    saveDB(db);
    return { lesson: l } as T;
  }
  const cEnroll = p.match(/^\/api\/courses\/(\d+)\/enroll$/);
  if (cEnroll && method === 'POST') {
    const cid = Number(cEnroll[1]);
    const b = parseJsonBody(options);
    const course = db.courses.find((c) => c.id === cid);
    const basePrice = Number(course?.price || 0);
    const code = String(b.couponCode || '').toUpperCase().trim();
    const cp = code ? db.coupons.find((x) => x.code === code && x.active) : undefined;
    const discount = cp
      ? cp.discount_type === 'percent'
        ? Math.round((basePrice * Number(cp.discount_value || 0)) / 100)
        : Math.min(basePrice, Number(cp.discount_value || 0))
      : 0;
    const paidAmount = Math.max(0, basePrice - discount);
    db.enrollments.push({ id: ++db.nextId, course_id: cid, user_id: authUser?.id || 1, enrolled_at: nowIso() });
    if (course) course.enrolled_count = Number(course.enrolled_count || 0) + 1;
    saveDB(db);
    return { ok: true, paidAmount, discount } as T;
  }
  const cSub = p.match(/^\/api\/courses\/(\d+)\/lessons\/(\d+)\/submit$/);
  if (cSub && method === 'POST') {
    const fd = options.body as FormData;
    const sub = {
      id: ++db.nextId,
      course_id: Number(cSub[1]),
      lesson_id: Number(cSub[2]),
      student_name: authUser?.name || 'دانشجو',
      note: String(fd?.get?.('note') || ''),
      status: 'submitted',
      feedback: '',
      score: null,
      created_at: nowIso(),
    };
    db.submissions.unshift(sub);
    saveDB(db);
    return { submission: sub } as T;
  }
  const cRev = p.match(/^\/api\/courses\/submissions\/(\d+)\/review$/);
  if (cRev && method === 'POST') {
    const sub = db.submissions.find((s) => s.id === Number(cRev[1]));
    if (sub) {
      const fd = options.body as FormData;
      sub.feedback = String(fd?.get?.('feedback') || '');
      sub.score = Number(fd?.get?.('score') || 100);
      sub.status = 'reviewed';
      saveDB(db);
    }
    return { submission: sub } as T;
  }
  const cOne = p.match(/^\/api\/courses\/(\d+)$/);
  if (cOne && method === 'GET') {
    const cid = Number(cOne[1]);
    const course = db.courses.find((c) => c.id === cid);
    return {
      course,
      lessons: db.lessons.filter((l) => l.course_id === cid),
      enrolled: db.enrollments.some((e) => e.course_id === cid && e.user_id === (authUser?.id || 1)),
      submissions: db.submissions.filter((s) => s.course_id === cid),
    } as T;
  }

  // ---- Community ----
  if (p === '/api/community/groups' && method === 'GET') return { groups: db.groups } as T;
  if (p === '/api/community/groups' && method === 'POST') {
    const b = parseJsonBody(options);
    const g = { id: ++db.nextId, name: String(b.name || 'گروه جدید'), description: String(b.description || ''), members_count: 1, posts_count: 0 };
    db.groups.push(g);
    saveDB(db);
    return { group: g } as T;
  }
  const gPosts = p.match(/^\/api\/community\/groups\/(\d+)\/posts$/);
  if (gPosts) {
    const gid = Number(gPosts[1]);
    if (method === 'GET') {
      const posts = db.posts
        .filter((x) => x.group_id === gid)
        .map((x) => ({
          ...x,
          liked: Boolean((x as Record<string, unknown>).liked),
          likes_count: Number((x as Record<string, unknown>).likes_count ?? (x as Record<string, unknown>).likes ?? 0),
          comments: db.comments.filter((c) => c.post_id === x.id),
        }));
      return { posts } as T;
    }
    if (method === 'POST') {
      const b = parseJsonBody(options);
      const post = {
        id: ++db.nextId,
        group_id: gid,
        author_id: authUser?.id || 1,
        author_name: authUser?.name || 'کاربر',
        author_role: authUser?.role || 'operator',
        author_color: authUser?.avatar_color || '#06b6d4',
        content: String(b.content || ''),
        likes: 0,
        likes_count: 0,
        liked: false,
        pinned: 0,
        comments: [],
        created_at: nowIso(),
      };
      db.posts.unshift(post);
      saveDB(db);
      return { post } as T;
    }
  }
  const pAction = p.match(/^\/api\/community\/posts\/(\d+)(?:\/(like|pin|comments))?$/);
  if (pAction) {
    const pid = Number(pAction[1]);
    const act = pAction[2];
    const post = db.posts.find((x) => x.id === pid);
    if (method === 'DELETE') {
      db.posts = db.posts.filter((x) => x.id !== pid);
      saveDB(db);
      return { ok: true } as T;
    }
    if (post && act === 'like') {
      const rec = post as Record<string, unknown>;
      const nextLiked = !Boolean(rec.liked);
      const cur = Number(rec.likes_count ?? rec.likes ?? 0);
      const nextCount = Math.max(0, cur + (nextLiked ? 1 : -1));
      rec.liked = nextLiked;
      rec.likes_count = nextCount;
      rec.likes = nextCount;
      saveDB(db);
      return { post, liked: nextLiked, likes_count: nextCount } as T;
    }
    if (post && act === 'pin') {
      post.pinned = post.pinned ? 0 : 1;
      saveDB(db);
      return { post } as T;
    }
    if (post && act === 'comments' && method === 'POST') {
      const b = parseJsonBody(options);
      const cm = { id: ++db.nextId, post_id: pid, author_name: authUser?.name || 'کاربر', content: String(b.content || ''), created_at: nowIso() };
      db.comments.push(cm);
      saveDB(db);
      return { comment: cm } as T;
    }
  }

  // ---- Tasks ----
  if (p === '/api/tasks' && method === 'GET') {
    const tasks = (db.tasks || []).map((t) => {
      const rec = t as Record<string, unknown>;
      return {
        ...rec,
        tags: Array.isArray(rec.tags) ? rec.tags : [],
        checklist: Array.isArray(rec.checklist) ? rec.checklist : [],
      };
    });
    return { tasks } as T;
  }
  if (p === '/api/tasks' && method === 'POST') {
    const b = parseJsonBody(options);
    const t = {
      id: ++db.nextId,
      ...b,
      status: b.status || 'todo',
      priority: b.priority || 'medium',
      tags: Array.isArray(b.tags) ? b.tags : [],
      checklist: Array.isArray(b.checklist) ? b.checklist : [],
      created_at: nowIso(),
    };
    db.tasks.unshift(t);
    saveDB(db);
    return { task: t } as T;
  }
  const tOne = p.match(/^\/api\/tasks\/(\d+)$/);
  if (tOne) {
    const tid = Number(tOne[1]);
    if (method === 'DELETE') {
      db.tasks = db.tasks.filter((t) => t.id !== tid);
      saveDB(db);
      return { ok: true } as T;
    }
    if (method === 'PUT' || method === 'PATCH') {
      const t = db.tasks.find((x) => x.id === tid);
      if (t) Object.assign(t, parseJsonBody(options));
      saveDB(db);
      return { task: t } as T;
    }
  }

  // ---- Enterprise / White-Label ----
  if (p === '/api/enterprise/branding') {
    if (method === 'GET') return { settings: db.org } as T;
    if (method === 'PUT') {
      Object.assign(db.org, parseJsonBody(options));
      saveDB(db);
      return { settings: db.org } as T;
    }
  }
  if (p === '/api/enterprise/branding/logo' && method === 'POST') {
    const fd = options.body as FormData;
    const f = fd?.get('logo') as File | null;
    if (f) {
      db.org.logo_url = await readFileAsDataUrl(f);
      saveDB(db);
    }
    return { logo_url: db.org.logo_url, settings: db.org } as T;
  }
  if (p === '/api/enterprise/domains' && method === 'GET') return { domains: db.domains } as T;
  if (p === '/api/enterprise/domains' && method === 'POST') {
    const b = parseJsonBody(options);
    const d = { id: ++db.nextId, domain: String(b.domain || ''), cname_target: 'edge.novara.ir', dns_verified: 0, ssl_status: 'pending', created_at: nowIso() };
    db.domains.unshift(d);
    saveDB(db);
    return { domain: d } as T;
  }
  const dMatch = p.match(/^\/api\/enterprise\/domains\/(\d+)(?:\/(verify))?$/);
  if (dMatch) {
    const did = Number(dMatch[1]);
    if (dMatch[2] === 'verify') {
      const d = db.domains.find((x) => x.id === did);
      if (d) {
        d.dns_verified = 1;
        d.ssl_status = 'active';
        saveDB(db);
      }
      return { domain: d } as T;
    }
    if (method === 'DELETE') {
      db.domains = db.domains.filter((x) => x.id !== did);
      saveDB(db);
      return { ok: true } as T;
    }
  }
  if (p === '/api/enterprise/api-keys' && method === 'GET') return { keys: db.apiKeys } as T;
  if (p === '/api/enterprise/api-keys' && method === 'POST') {
    const b = parseJsonBody(options);
    const val = `nc_live_${randomId(20)}`;
    const k = { id: ++db.nextId, name: String(b.name || 'کلید API'), key_prefix: val.slice(0, 12), key_value: val, permissions: String(b.permissions || 'rooms:read,rooms:write'), active: 1, created_at: nowIso() };
    db.apiKeys.unshift(k);
    saveDB(db);
    return { key: k } as T;
  }
  const kDel = p.match(/^\/api\/enterprise\/api-keys\/(\d+)$/);
  if (kDel && method === 'DELETE') {
    db.apiKeys = db.apiKeys.filter((k) => k.id !== Number(kDel[1]));
    saveDB(db);
    return { ok: true } as T;
  }
  if (p === '/api/enterprise/ip-requests' && method === 'GET') return { requests: db.ipRequests } as T;
  if (p === '/api/enterprise/ip-requests' && method === 'POST') {
    const fd = options.body as FormData;
    const req = { id: ++db.nextId, org_name: String(fd?.get?.('org_name') || db.org.company_name), ip_range: String(fd?.get?.('ip_range') || ''), status: 'pending', created_at: nowIso() };
    db.ipRequests.unshift(req);
    saveDB(db);
    return { request: req } as T;
  }
  const ipApp = p.match(/^\/api\/enterprise\/ip-requests\/(\d+)\/approve$/);
  if (ipApp && method === 'POST') {
    const r = db.ipRequests.find((x) => x.id === Number(ipApp[1]));
    if (r) {
      r.status = 'approved';
      saveDB(db);
    }
    return { request: r } as T;
  }
  if (p === '/api/v1/status') {
    const key = new Headers(options.headers || {}).get('x-api-key') || '';
    if (!db.apiKeys.some((k) => k.key_value === key)) fail('کلید API نامعتبر است.');
    return { ok: true, mode: 'static-pages', roomsCount: db.rooms.length, plan: db.org.plan_name } as T;
  }

  // ---- Support ----
  const normalizeTicket = (raw: Record<string, unknown>) => {
    const rawMsgs = Array.isArray(raw.messages) ? raw.messages : [];
    const messages = rawMsgs.map((mRaw, idx) => {
      const m = (mRaw || {}) as Record<string, unknown>;
      return {
        id: Number(m.id || idx + 1),
        sender_name: String(m.sender_name || m.sender || 'کاربر'),
        is_staff: m.is_staff !== undefined ? Number(m.is_staff) : m.role === 'support' || m.role === 'admin' ? 1 : 0,
        message: String(m.message || m.text || ''),
        created_at: String(m.created_at || m.at || nowIso()),
      };
    });
    const tid = Number(raw.id || 1);
    return {
      ...raw,
      receipt: undefined,
      id: tid,
      ticket_number: String(raw.ticket_number || `NC-${1000 + tid}`),
      sender_name: String(raw.sender_name || raw.user_name || 'کاربر'),
      category: String(raw.category || 'technical'),
      subject: String(raw.subject || 'تیکت پشتیبانی'),
      priority: String(raw.priority || 'normal'),
      status: String(raw.status || 'open'),
      created_at: String(raw.created_at || nowIso()),
      messages,
    };
  };
  if (p === '/api/support/contact' && method === 'POST') {
    return { ok: true, message: 'پیام شما با موفقیت ثبت شد.' } as T;
  }
  if (p === '/api/support/tickets' && method === 'GET') {
    return {
      tickets: (db.tickets || []).filter((t) => new Headers(options.headers).get('X-Support-Receipt') ? t.receipt === new Headers(options.headers).get('X-Support-Receipt') && (!t.user_id || (authUser && t.user_id === authUser.id) || hasPermission(authUser, 'support_view')) : hasPermission(authUser, 'support_view') || (authUser && t.user_id === authUser.id)).map((x) => normalizeTicket(x as Record<string, unknown>)),
      leads: [],
    } as T;
  }
  if (p === '/api/support/tickets' && method === 'POST') {
    const b = parseJsonBody(options);
    if (!String(b.message || '').trim()) fail('متن پیام الزامی است.');
    const fullName = String(b.sender_name || authUser?.name || '').trim();
    if (!fullName) fail('نام و نام خانوادگی الزامی است.');
    const id = ++db.nextId;
    const t = {
      user_id: authUser?.id || null, receipt: randomId(40),
      sender_email: authUser?.email || String(b.sender_email || ''),
      id,
      ticket_number: `NC-${1000 + id}`,
      sender_name: fullName,
      category: String(b.category || 'technical'),
      subject: String(b.subject || 'تیکت جدید'),
      department: String(b.department || 'پشتیبانی فنی'),
      priority: String(b.priority || 'normal'),
      status: 'open',
      user_name: fullName,
      created_at: nowIso(),
      messages: [
        {
          id: ++db.nextId,
          sender_name: fullName,
          is_staff: 0,
          message: String(b.message || ''),
          created_at: nowIso(),
        },
      ],
    };
    db.tickets.unshift(t);
    saveDB(db);
    return { ticket: normalizeTicket(t), receipt: t.receipt, storage: 'local' } as T;
  }
  const tkAct = p.match(/^\/api\/support\/tickets\/(\d+)\/(reply|status)$/);
  if (tkAct && (method === 'POST' || method === 'PATCH')) {
    const t = db.tickets.find((x) => x.id === Number(tkAct[1])) as Record<string, unknown> | undefined;
    if (!t || (!hasPermission(authUser, 'support_view') && (!authUser || t.user_id !== authUser.id) && (t.user_id || !new Headers(options.headers).get('X-Support-Receipt') || t.receipt !== new Headers(options.headers).get('X-Support-Receipt')))) fail('دسترسی به این پیام مجاز نیست.');
    if (t) {
      const b = parseJsonBody(options);
      if (tkAct[2] === 'reply') {
        if (!String(b.message || '').trim()) fail('متن پاسخ الزامی است.');
        const msgs = (Array.isArray(t.messages) ? t.messages : []) as unknown[];
        msgs.push({
          id: ++db.nextId,
          sender_name: authUser?.name || 'کاربر',
          is_staff: hasPermission(authUser, 'support_view') ? 1 : 0,
          message: String(b.message || ''),
          created_at: nowIso(),
        });
        t.messages = msgs;
      } else {
        if (!hasPermission(authUser, 'support_view')) fail('مجوز تغییر وضعیت ندارید.');
        t.status = String(b.status || 'closed');
      }
      saveDB(db);
    }
    return { ticket: t ? normalizeTicket(t) : null } as T;
  }

  // ============================================================
  //  پنل سازنده و مدیر —culate
  // ============================================================

  /* --- Packages (پکیج‌ها) --- */
  if (p === '/api/packages' && method === 'GET') {
    return { packages: db.packages } as T;
  }
  if (p === '/api/packages' && method === 'POST') {
    if (!hasPermission(authUser, 'schools_manage')) fail('مجوز مدیریت بسته‌های مدرسه ندارید.');
    const b = parseJsonBody(options);
    const id = ++db.nextId;
    const pkg: StoredPackage = {
      id,
      name: String(b.name || 'پکیج جدید'),
      slug: String(b.slug || `pkg-${id}`),
      price_toman: Number(b.price_toman || 0),
      max_classes: Number(b.max_classes || 1),
      max_students_per_class: Number(b.max_students_per_class || 30),
      duration_months: Number(b.duration_months || 1),
      features: Array.isArray(b.features) ? b.features : [],
      active: b.active !== undefined ? Number(b.active) : 1,
    };
    db.packages.push(pkg);
    saveDB(db);
    return { package: pkg } as T;
  }
  const pkgById = p.match(/^\/api\/packages\/(\d+)$/);
  if (pkgById && method === 'GET') {
    const pkg = db.packages.find((x) => x.id === Number(pkgById[1]));
    return { package: pkg || null } as T;
  }

  // Encrypted school handoff: a different APK/browser can open the school link
  // with the manager's password, without publishing plaintext credentials.
  if (p === '/api/school-invites/import' && method === 'POST') {
    const body = parseJsonBody(options);
    const password = String(body.password || '');
    const invite = await decryptSchoolInvite(String(body.invite || ''), password);
    const identifier = String(body.login || '').trim().toLowerCase();
    if (identifier !== invite.manager.email.toLowerCase() && identifier !== invite.manager.email.split('@')[0].toLowerCase()) fail('نام کاربری مدیر نادرست است.');
    if (hashPasswordSalted(invite.manager.salt, password) !== invite.manager.pass_hash) fail('رمز مدیر نادرست است.');
    // Reload after async decryption; never overwrite changes made while deriving the key.
    const fresh = loadDB();
    const identityOf = (school: StoredSchool) => school.invite_identity || (school.invite_code ? hashPasswordSalted('school-identity', school.invite_code) : '');
    const existing = fresh.schools.find((school) => (invite.school.identity && identityOf(school) === invite.school.identity) || school.slug.toLowerCase() === invite.school.slug.toLowerCase());
    const currentRevision = existing?.invite_revision ?? 1;
    const incomingRevision = invite.school.revision ?? 1;
    const update = Boolean(existing && invite.school.identity && identityOf(existing) === invite.school.identity && incomingRevision > currentRevision);
    if (existing && incomingRevision < currentRevision) fail('این لینک قدیمی است؛ لینک جدید مدرسه را از سازنده دریافت کنید.');
    let manager = update ? fresh.users.find((user) => user.id === existing!.owner_id) : fresh.users.find((user) => user.email.toLowerCase() === invite.manager.email.toLowerCase());
    if (manager && (manager.role !== 'school_manager' || (!update && hashPasswordSalted(manager.salt, password) !== manager.pass_hash))) fail('این حساب قبلاً با مشخصات دیگری ثبت شده است؛ لینک به‌روز مدرسه را بگیرید.');
    if (existing && existing.owner_id !== manager?.id) fail('این شناسه مدرسه قبلاً به حساب دیگری تعلق دارد.');
    if (update) {
      if (fresh.users.some((user) => user.id !== manager!.id && user.email.toLowerCase() === invite.manager.email.toLowerCase())) fail('نام کاربری مدیر تکراری است.');
      const active = fresh.schoolClasses.filter((item) => item.school_id === existing!.id && item.status === 'active');
      if (active.length > invite.school.max_classes || active.reduce((sum, item) => sum + item.max_students, 0) > invite.school.max_students) fail('ابتدا تعداد یا ظرفیت کلاس‌های موجود را کاهش دهید؛ سپس لینک جدید را باز کنید.');
      Object.assign(manager!, invite.manager);
      Object.assign(existing!, { name: invite.school.name, slug: invite.school.slug, max_classes_override: invite.school.max_classes, max_students_override: invite.school.max_students, invite_identity: invite.school.identity, invite_revision: incomingRevision, invite_code: String(body.invite) });
      for (const room of fresh.rooms.filter((item) => item.school_id === existing!.id)) {
        room.school_name = existing!.name; room.owner_name = manager!.name; room.share_code = buildShareCodeForRoom(room);
        const cls = fresh.schoolClasses.find((item) => item.room_id === room.id); if (cls) cls.share_code = room.share_code;
      }
    }
    if (!manager) {
      manager = { id: ++fresh.nextId, ...invite.manager, role: 'school_manager', avatar_color: '#ec4899', created_at: nowIso() };
      fresh.users.push(manager);
    }
    if (!existing) fresh.schools.push({
      id: ++fresh.nextId, name: invite.school.name, slug: invite.school.slug, owner_id: manager.id,
      package_id: null, package_expires_at: null, max_classes_override: invite.school.max_classes,
      max_students_override: invite.school.max_students, created_at: nowIso(), invite_code: String(body.invite),
      invite_identity: invite.school.identity, invite_revision: incomingRevision,
    });
    saveDB(fresh);
    return { ok: true } as T;
  }

  /* --- Schools (مدارس) --- */
  if (p === '/api/schools' && method === 'GET') {
    if (!authUser || !['creator', 'admin', 'school_manager'].includes(authUser.role)) fail('دسترسی به مدارس مجاز نیست.');
    let schools = db.schools as StoredSchool[];
    // school_manager sees only their own school
    if (authUser && authUser.role === 'school_manager') {
      schools = schools.filter((s) => s.owner_id === authUser.id);
    }
    const result = schools.map((s) => {
      const pkg = s.package_id ? db.packages.find((x) => x.id === s.package_id) : null;
      const manager = db.users.find((item) => item.id === s.owner_id);
      return { ...s, manager_name: manager?.name || '', manager_login: manager?.email || '', package: pkg || null };
    });
    return { schools: result } as T;
  }
  if (p === '/api/schools' && method === 'POST') {
    if (!authUser || !canCreateSchools(authUser.role)) fail('فقط مدیر سیستم یا سازنده می‌تواند مدرسه بسازد.');
    const b = parseJsonBody(options);
    const name = String(b.name || '').trim();
    const slug = String(b.slug || '').trim();
    const maxClasses = Number(b.max_classes || 0);
    const maxStudents = Number(b.max_students || 0);
    const managerName = String(b.manager_name || '').trim();
    const managerLogin = String(b.manager_login || '').trim().toLowerCase();
    const managerPassword = String(b.manager_password || '');
    if (!name) fail('نام مدرسه الزامی است.');
    if (!slug) fail('شناسه کوتاه (slug) مدرسه الزامی است.');
    if (db.schools.some((s) => s.slug.toLowerCase() === slug.toLowerCase())) fail('این slug مدرسه قبلاً استفاده شده است.');
    if (!managerName) fail('نام مدیر مدرسه الزامی است.');
    if (!managerLogin) fail('نام کاربری / ایمیل مدیر مدرسه الزامی است.');
    if (!managerLogin.includes('@')) {
      // Save as email-like login for auth compatibility
    }
    if (db.users.some((u) => u.email.toLowerCase() === managerLogin)) fail('این نام کاربری مدیر قبلاً استفاده شده است.');
    if (managerPassword.length < 4) fail('رمز عبور مدیر مدرسه باید حداقل ۴ کاراکتر باشد.');
    if (!Number.isSafeInteger(maxClasses) || maxClasses < 1) fail('تعداد کلاس باید عدد صحیح و حداقل ۱ باشد.');
    if (!Number.isSafeInteger(maxStudents) || maxStudents < 1) fail('تعداد دانش‌آموز باید عدد صحیح و حداقل ۱ باشد.');
    // Create school_manager user account first (so they own the school)
    const salt = randomId(12);
    const managerEmail = managerLogin.includes('@') ? managerLogin : `${managerLogin}@school.ir`;
    const managerUser: StoredUser = {
      id: ++db.nextId,
      name: managerName,
      email: managerEmail,
      phone: '',
      role: 'school_manager',
      avatar_color: '#ec4899',
      bio: '',
      created_at: nowIso(),
      salt,
      pass_hash: hashPasswordSalted(salt, managerPassword),
    };
    // Create school owned by the manager (not the creator)
    const id = ++db.nextId;
    const school: StoredSchool = {
      id,
      name,
      slug,
      owner_id: managerUser.id,
      package_id: null,
      package_expires_at: null,
      max_classes_override: maxClasses,
      max_students_override: maxStudents,
      created_at: nowIso(),
    };
    school.invite_identity = randomId(24); school.invite_revision = 1;
    school.invite_code = await encryptSchoolInvite({ v: 1,
      school: { identity: school.invite_identity, revision: 1, name, slug, max_classes: maxClasses, max_students: maxStudents },
      manager: { name: managerUser.name, email: managerUser.email, salt: managerUser.salt, pass_hash: managerUser.pass_hash },
    }, managerPassword);
    // Re-read after async encryption to avoid losing a concurrent save.
    const fresh = loadDB();
    if (fresh.schools.some((item) => item.slug.toLowerCase() === slug.toLowerCase()) || fresh.users.some((item) => item.email.toLowerCase() === managerEmail)) fail('این مدرسه یا نام کاربری قبلاً ثبت شده است.');
    managerUser.id = ++fresh.nextId; school.id = ++fresh.nextId; school.owner_id = managerUser.id;
    fresh.users.push(managerUser); fresh.schools.push(school);
    saveDB(fresh);
    return { school, manager: { id: managerUser.id, name: managerUser.name, email: managerUser.email, role: managerUser.role } } as T;
  }
  const schoolInviteMatch = p.match(/^\/api\/schools\/(\d+)\/invite$/);
  if (schoolInviteMatch && method === 'POST') {
    const school = db.schools.find((item) => item.id === Number(schoolInviteMatch[1]));
    if (!school || !authUser || !['creator', 'admin', 'school_manager'].includes(authUser.role) || (authUser.role === 'school_manager' && school.owner_id !== authUser.id)) fail('دسترسی به لینک مدرسه مجاز نیست.');
    const manager = db.users.find((item) => item.id === school!.owner_id && item.role === 'school_manager');
    const password = String(parseJsonBody(options).manager_password || '');
    if (!manager || hashPasswordSalted(manager.salt, password) !== manager.pass_hash) fail('رمز مدیر مدرسه نادرست است.');
    const pkg = db.packages.find((item) => item.id === school!.package_id);
    const maxClasses = school!.max_classes_override ?? pkg?.max_classes ?? 0;
    const maxStudents = school!.max_students_override ?? pkg?.max_students_per_class ?? 0;
    if (maxClasses < 1 || maxStudents < 1) fail('ابتدا ظرفیت مدرسه را تعیین کنید.');
    const identity = school!.invite_identity || (school!.invite_code ? hashPasswordSalted('school-identity', school!.invite_code) : randomId(24));
    const invite = await encryptSchoolInvite({ v: 1,
      school: { identity, revision: school!.invite_revision ?? 1, name: school!.name, slug: school!.slug, max_classes: maxClasses, max_students: maxStudents },
      manager: { name: manager!.name, email: manager!.email, salt: manager!.salt, pass_hash: manager!.pass_hash },
    }, password);
    const fresh = loadDB();
    const target = fresh.schools.find((item) => item.id === school!.id);
    if (!target) fail('مدرسه حذف شده است.');
    target!.invite_identity = identity; target!.invite_revision = school!.invite_revision ?? 1; target!.invite_code = invite; saveDB(fresh);
    return { school: target } as T;
  }
  const schoolById = p.match(/^\/api\/schools\/(\d+)$/);
  if (schoolById) {
    const school = db.schools.find((x) => x.id === Number(schoolById[1]));
    if (!school) fail('مدرسه یافت نشد.');
    const sch = school!;
    if (!authUser || !['creator', 'admin', 'school_manager'].includes(authUser.role) || (authUser.role === 'school_manager' && sch.owner_id !== authUser.id)) fail('دسترسی به این مدرسه مجاز نیست.');
    if (method === 'GET') {
      const pkg = sch.package_id ? db.packages.find((x) => x.id === sch.package_id) : null;
      return { school: { ...sch, package: pkg || null } } as T;
    }
    if (method === 'PUT') {
      if (!authUser || (authUser.role !== 'creator' && authUser.role !== 'admin')) fail('فقط سازنده یا مدیر می‌تواند مدرسه را ویرایش کند.');
      const b = parseJsonBody(options);
      const next = { ...sch };
      if (b.name !== undefined) next.name = String(b.name).trim();
      if (b.slug !== undefined) next.slug = String(b.slug).trim();
      if (!next.name || !next.slug) fail('نام و شناسه مدرسه الزامی است.');
      if (db.schools.some((item) => item.id !== sch.id && item.slug.toLowerCase() === next.slug.toLowerCase())) fail('شناسه مدرسه تکراری است.');
      if (b.package_id !== undefined) next.package_id = b.package_id === null ? null : Number(b.package_id);
      if (b.package_expires_at !== undefined) next.package_expires_at = b.package_expires_at ? String(b.package_expires_at) : null;
      if (b.max_classes_override !== undefined) next.max_classes_override = b.max_classes_override === null ? null : Number(b.max_classes_override);
      if (b.max_students_override !== undefined) next.max_students_override = b.max_students_override === null ? null : Number(b.max_students_override);
      const limits = schoolLimits(next, db.packages.find((item) => item.id === next.package_id));
      const active = db.schoolClasses.filter((item) => item.school_id === sch.id && item.status === 'active');
      if (!Number.isSafeInteger(limits.classes) || limits.classes < 1 || !Number.isSafeInteger(limits.students) || limits.students < 1) fail('ظرفیت مدرسه باید عدد صحیح و حداقل ۱ باشد.');
      if (active.length > limits.classes || active.reduce((sum, item) => sum + item.max_students, 0) > limits.students) fail('ابتدا تعداد یا ظرفیت کلاس‌های موجود را کاهش دهید؛ سقف مدرسه کمتر از ظرفیت اختصاص‌یافته نمی‌تواند باشد.');
      const manager = db.users.find((item) => item.id === sch.owner_id && item.role === 'school_manager');
      if (!manager) fail('حساب مدیر مدرسه یافت نشد.');
      const updatedManager = { ...manager! };
      if (b.manager_name !== undefined) updatedManager.name = String(b.manager_name).trim();
      if (b.manager_login !== undefined) {
        const login = String(b.manager_login).trim().toLowerCase();
        if (!login) fail('نام کاربری مدیر الزامی است.');
        updatedManager.email = login.includes('@') ? login : `${login}@school.ir`;
      }
      if (!updatedManager.name) fail('نام مدیر الزامی است.');
      if (db.users.some((item) => item.id !== manager!.id && (item.email.toLowerCase() === updatedManager.email || item.email.split('@')[0].toLowerCase() === updatedManager.email.split('@')[0]))) fail('نام کاربری مدیر تکراری است.');
      const password = String(b.manager_password || '');
      if (password && password.length < 4) fail('رمز جدید مدیر باید حداقل ۴ کاراکتر باشد.');
      if (password) {
        updatedManager.salt = randomId(12);
        updatedManager.pass_hash = hashPasswordSalted(updatedManager.salt, password);
      }
      // A changed bootstrap must never keep the previous credentials or quotas.
      next.invite_identity = sch.invite_identity || (sch.invite_code ? hashPasswordSalted('school-identity', sch.invite_code) : randomId(24));
      next.invite_revision = (sch.invite_revision ?? 1) + 1;
      next.invite_code = undefined;
      const before = JSON.stringify(db);
      if (password) next.invite_code = await encryptSchoolInvite({ v: 1,
        school: { identity: next.invite_identity, revision: next.invite_revision, name: next.name, slug: next.slug, max_classes: limits.classes, max_students: limits.students },
        manager: { name: updatedManager.name, email: updatedManager.email, salt: updatedManager.salt, pass_hash: updatedManager.pass_hash },
      }, password);
      if (JSON.stringify(loadDB()) !== before) fail('اطلاعات هم‌زمان تغییر کرده است؛ دوباره تلاش کنید.');
      if (password) updatedManager.disabled = false;
      Object.assign(sch, next); Object.assign(manager!, updatedManager);
      const rooms = db.rooms.filter((item) => item.school_id === sch.id);
      for (const room of rooms) { room.school_name = sch.name; room.owner_name = updatedManager.name; room.share_code = buildShareCodeForRoom(room); }
      for (const cls of db.schoolClasses.filter((item) => item.school_id === sch.id)) { const room = rooms.find((item) => item.id === cls.room_id); if (room) cls.share_code = room.share_code; }
      saveDB(db);
      for (const room of rooms) void publishRoomMetaToCloud(buildRoomConfigObject(room), 2800);
      return { school: { ...sch, manager_name: updatedManager.name, manager_login: updatedManager.email } } as T;
    }
    if (method === 'DELETE') {
      if (!authUser || (authUser.role !== 'creator' && authUser.role !== 'admin')) fail('فقط سازنده یا مدیر می‌تواند مدرسه را حذف کند.');
      const rooms = db.rooms.filter((item) => item.school_id === sch.id);
      for (const room of rooms) { room.status = 'archived'; room.share_code = buildShareCodeForRoom(room); }
      db.schools = db.schools.filter((x) => x.id !== sch.id);
      db.schoolClasses = db.schoolClasses.filter((x) => x.school_id !== sch.id);
      saveDB(db);
      for (const room of rooms) void publishRoomMetaToCloud(buildRoomConfigObject(room), 2800);
      return { ok: true } as T;
    }
  }

  /* --- School Classes (کلاس‌های مدرسه) --- */
  if (p === '/api/school-classes' && method === 'GET') {
    const schoolId = parsed.searchParams.get('school_id');
    if (!authUser || !['creator', 'admin', 'school_manager'].includes(authUser.role)) fail('دسترسی به کلاس‌های مدرسه مجاز نیست.');
    let classes = db.schoolClasses as StoredSchoolClass[];
    if (schoolId) classes = classes.filter((x) => x.school_id === Number(schoolId));
    // school_manager sees only classes for their own school
    if (authUser && authUser.role === 'school_manager') {
      const mySchoolIds = db.schools.filter((s) => s.owner_id === authUser.id).map((s) => s.id);
      classes = classes.filter((c) => mySchoolIds.includes(c.school_id));
    }
    for (const cls of classes) {
      const school = db.schools.find((item) => item.id === cls.school_id);
      if (!school) continue;
      const previous = cls.room_id;
      const previousCapacity = db.rooms.find((item) => item.id === previous)?.max_students;
      const room = ensureSchoolClassRoom(db, school, cls);
      if (previous !== room.id || previousCapacity !== cls.max_students) { void publishRoomMetaToCloud(buildRoomConfigObject(room), 2800); }
    }
    saveDB(db);
    return { classes } as T;
  }
  if (p === '/api/school-classes' && method === 'POST') {
    if (!authUser) fail('لطفاً وارد حساب کاربری شوید.');
    const au = authUser!;
    if (au.role !== 'creator' && au.role !== 'admin' && au.role !== 'school_manager') fail('فقط سازنده، مدیر یا مدیر مدرسه می‌تواند کلاس بسازد.');
    const b = parseJsonBody(options);
    const schoolId = Number(b.school_id);
    const school = db.schools.find((x) => x.id === schoolId);
    if (!school) fail('مدرسه یافت نشد.');
    const sch2 = school!;
    // school_manager can only create classes for their own school
    if (au.role === 'school_manager' && sch2.owner_id !== au.id) fail('شما فقط می‌توانید برای مدرسه‌ی خود کلاس بسازید.');
    const pkg = sch2.package_id ? db.packages.find((x) => x.id === sch2.package_id) : null;
    const { classes: maxClasses, students: maxStudents } = schoolLimits(sch2, pkg);
    const existingClasses = db.schoolClasses.filter((x) => x.school_id === schoolId && x.status === 'active');
    if (existingClasses.length >= maxClasses) fail(`تعداد کلاس‌های فعال مدرسه به سقف مجاز (${maxClasses}) رسید.`);
    const title = String(b.title || '').trim();
    const teacherUsername = String(b.teacher_username || '').trim().toLowerCase();
    const teacherPassword = String(b.teacher_password || '');
    if (!title) fail('عنوان کلاس را وارد کنید.');
    if (teacherUsername.length < 3 || teacherUsername.length > 60) fail('نام کاربری معلم باید بین ۳ و ۶۰ کاراکتر باشد.');
    if (teacherPassword.length < 4) fail('رمز معلم باید حداقل ۴ کاراکتر باشد.');
    const capacity = Number(b.max_students);
    if (!Number.isSafeInteger(capacity) || capacity < 1) fail('ظرفیت کلاس معتبر نیست.');
    validateClassAllocation({ classes: maxClasses, students: maxStudents }, db.schoolClasses, schoolId, capacity);
    const id = ++db.nextId;
    const cls: StoredSchoolClass = {
      id,
      school_id: schoolId,
      title: String(b.title || 'کلاس جدید'),
      slug: String(b.slug || `class-${id}`),
      teacher_id: b.teacher_id !== undefined ? Number(b.teacher_id) : null,
      student_count: 0,
      max_students: capacity,
      status: 'active',
      created_at: nowIso(),
    };
    cls.teacher_id = null;
    const room = ensureSchoolClassRoom(db, sch2, cls, { username: teacherUsername, password: teacherPassword, name: String(b.teacher_name || teacherUsername).trim() });
    db.schoolClasses.push(cls);
    saveDB(db);
    const cloudSync = await publishRoomMetaToCloud(buildRoomConfigObject(room), 2800);
    return { class: cls, room: sanitizeRoom(room, true), sharePath: `/c/${room.slug}`, cloudSync } as T;
  }
  const classById = p.match(/^\/api\/school-classes\/(\d+)$/);
  if (classById) {
    const cls = db.schoolClasses.find((x) => x.id === Number(classById[1]));
    if (!cls) fail('کلاس یافت نشد.');
    if (!authUser || !['creator', 'admin', 'school_manager'].includes(authUser.role) || (authUser.role === 'school_manager' && !db.schools.some((item) => item.id === cls!.school_id && item.owner_id === authUser.id))) fail('دسترسی به این کلاس مجاز نیست.');
    const clz = cls!;
    if (method === 'GET') {
      return { class: clz } as T;
    }
    if (method === 'PUT') {
      if (!authUser) fail('لطفاً وارد حساب کاربری شوید.');
      const au = authUser!;
      if (au.role !== 'creator' && au.role !== 'admin') {
        // school_manager can edit classes for their own school
        if (au.role !== 'school_manager') fail('فقط سازنده یا مدیر می‌تواند کلاس را ویرایش کند.');
        const school = db.schools.find((s) => s.id === clz.school_id && s.owner_id === au.id);
        if (!school) fail('شما فقط می‌توانید کلاس‌های مدرسه‌ی خود را ویرایش کنید.');
      }
      const b = parseJsonBody(options);
      if (b.teacher_username !== undefined || b.teacher_password !== undefined) {
        if (String(b.teacher_username || '').trim().length < 3 || String(b.teacher_password || '').length < 4) fail('نام کاربری معلم حداقل ۳ و رمز حداقل ۴ کاراکتر باشد.');
      }
      if (b.status !== undefined && !['active', 'expired', 'draft'].includes(String(b.status))) fail('وضعیت کلاس معتبر نیست.');
      if (b.max_students !== undefined || b.status !== undefined) {
        const school = db.schools.find((item) => item.id === clz.school_id)!;
        validateClassAllocation(schoolLimits(school, db.packages.find((item) => item.id === school.package_id)), db.schoolClasses, school.id, b.max_students === undefined ? clz.max_students : Number(b.max_students), clz.id, (b.status ?? clz.status) === 'active');
      }
      if (b.title !== undefined && !String(b.title).trim()) fail('عنوان کلاس الزامی است.');
      if (b.title !== undefined) clz.title = String(b.title).trim();
      if (b.slug !== undefined) clz.slug = String(b.slug);
      if (b.teacher_id !== undefined) clz.teacher_id = Number(b.teacher_id);
      // Legacy enrollment counts never allocate school capacity.
      if (b.max_students !== undefined) clz.max_students = Number(b.max_students);
      if (b.status !== undefined) clz.status = b.status as any;
      const room = db.rooms.find((item) => item.id === clz.room_id && item.school_id === clz.school_id);
      if (room) {
        room.title = clz.title;
        room.max_students = clz.max_students;
        if (b.teacher_username !== undefined) {
          room.teacher_username = String(b.teacher_username).trim().toLowerCase();
          room.teacher_name = String(b.teacher_name || room.teacher_username).trim();
          room.teacher_pass_hash = hashPasswordSalted(room.salt, String(b.teacher_password));
          clz.teacher_username = room.teacher_username;
        }
        if (b.slug !== undefined) { room.slug = makeSlug(String(b.slug), db.rooms.filter((item) => item.id !== room.id)); clz.slug = room.slug; }
        room.status = clz.status === 'active' ? 'active' : 'archived';
        room.share_code = buildShareCodeForRoom(room); clz.share_code = room.share_code;
      }
      saveDB(db);
      if (room) void publishRoomMetaToCloud(buildRoomConfigObject(room), 2800);
      return { class: clz } as T;
    }
    if (method === 'DELETE') {
      if (!authUser) fail('لطفاً وارد حساب کاربری شوید.');
      const au = authUser!;
      if (au.role !== 'creator' && au.role !== 'admin') {
        if (au.role !== 'school_manager') fail('فقط سازنده یا مدیر می‌تواند کلاس را حذف کند.');
        const school = db.schools.find((s) => s.id === clz.school_id && s.owner_id === au.id);
        if (!school) fail('شما فقط می‌توانید کلاس‌های مدرسه‌ی خود را حذف کنید.');
      }
      const room = db.rooms.find((item) => item.id === clz.room_id && item.school_id === clz.school_id);
      if (room) { room.status = 'archived'; room.share_code = buildShareCodeForRoom(room); }
      db.schoolClasses = db.schoolClasses.filter((x) => x.id !== clz.id);
      saveDB(db);
      if (room) void publishRoomMetaToCloud(buildRoomConfigObject(room), 2800);
      return { ok: true } as T;
    }
  }

  /* --- Limit check قبل از ساخت کلاس --- */
  if (p === '/api/creator/limit-check' && method === 'POST') {
    if (!authUser) fail('لطفاً وارد حساب کاربری شوید.');
    const au = authUser!;
    if (!canCreateSchools(au.role) && au.role !== 'school_manager') fail('فقط مدیر سیستم، سازنده یا مدیر مدرسه می‌تواند بررسی محدودیت کند.');
    const b = parseJsonBody(options);
    const schoolId = Number(b.school_id);
    const school = db.schools.find((x) => x.id === schoolId);
    if (!school) fail('مدرسه یافت نشد.');
    const sch2 = school!;
    // school_manager can only check limit for their own school
    if (au.role === 'school_manager' && sch2.owner_id !== au.id) fail('شما فقط می‌توانید برای مدرسه‌ی خود بررسی-limited کنید.');
    const pkg = sch2.package_id ? db.packages.find((x) => x.id === sch2.package_id) : null;
    const { classes: maxClasses, students: maxStudents } = schoolLimits(sch2, pkg);
    const activeClasses = db.schoolClasses.filter((x) => x.school_id === schoolId && x.status === 'active');
    return {
      ok: activeClasses.length < maxClasses && activeClasses.reduce((sum, item) => sum + item.max_students, 0) < maxStudents,
      maxClasses,
      currentClasses: activeClasses.length,
      maxStudents,
      allocatedStudents: activeClasses.reduce((sum, item) => sum + item.max_students, 0),
      remainingStudents: Math.max(0, maxStudents - activeClasses.reduce((sum, item) => sum + item.max_students, 0)),
      reason: activeClasses.length >= maxClasses ? 'سقف کلاس‌های مدرسه به اتمام رسید.' : undefined,
    } as T;
  }

  /* --- Admin: نمایش همه مدارس و تخصیص پکیج --- */
  if (p === '/api/admin/schools' && method === 'GET') {
    if (!hasPermission(authUser, 'schools_manage')) fail('مجوز مدیریت مدارس ندارید.');
    const schools = db.schools.map((s) => {
      const pkg = s.package_id ? db.packages.find((x) => x.id === s.package_id) : null;
      const clsCount = db.schoolClasses.filter((x) => x.school_id === s.id && x.status === 'active').length;
      return { ...s, package: pkg || null, activeClasses: clsCount };
    });
    return { schools } as T;
  }
  const adminSchoolById = p.match(/^\/api\/admin\/schools\/(\d+)\/(package|limit)$/);
  if (adminSchoolById && method === 'PUT') {
    if (!authUser) fail('لطفاً وارد حساب کاربری شوید.');
    const schoolId = Number(adminSchoolById[1]);
    const school = db.schools.find((x) => x.id === schoolId);
    if (!school) fail('مدرسه یافت نشد.');
    const admSch = school!;
    const au = authUser!;

    if (!canCreateSchools(au.role)) fail('فقط سازنده یا مدیر سیستم می‌تواند اشتراک و سقف مدرسه را تغییر دهد.');

    const b = parseJsonBody(options);
    if (adminSchoolById[2] === 'package') {
      admSch.package_id = b.package_id != null ? Number(b.package_id) : null;
      admSch.package_expires_at = b.package_expires_at ? String(b.package_expires_at) : null;
    } else {
      admSch.max_classes_override = b.max_classes_override != null ? Number(b.max_classes_override) : null;
      admSch.max_students_override = b.max_students_override != null ? Number(b.max_students_override) : null;
    }
    const limits = schoolLimits(admSch, db.packages.find((item) => item.id === admSch.package_id));
    const active = db.schoolClasses.filter((item) => item.school_id === admSch.id && item.status === 'active');
    if (!Number.isSafeInteger(limits.classes) || limits.classes < 1 || !Number.isSafeInteger(limits.students) || limits.students < 1 || active.length > limits.classes || active.reduce((sum, item) => sum + item.max_students, 0) > limits.students) fail('سقف مدرسه نامعتبر یا کمتر از ظرفیت کلاس‌های موجود است.');
    admSch.invite_identity ||= admSch.invite_code ? hashPasswordSalted('school-identity', admSch.invite_code) : randomId(24);
    admSch.invite_revision = (admSch.invite_revision ?? 1) + 1;
    admSch.invite_code = undefined;
    saveDB(db);
    const pkg = admSch.package_id ? db.packages.find((x) => x.id === admSch.package_id) : null;
    return { school: { ...admSch, package: pkg || null } } as T;
  }

  /* --- Users (مدیریت کاربران توسط سازنده/مدیر) --- */
  if (p === '/api/users' && method === 'GET') {
    if (!authUser) fail('لطفاً وارد حساب کاربری شوید.');
    const au = authUser!;
    if (au.role !== 'admin' && au.role !== 'creator' && au.role !== 'school_manager') fail('فقط مدیر، سازنده یا مدیر مدرسه می‌تواند لیست کاربران را ببیند.');
    let users = db.users.filter((u) => !u.disabled) as StoredUser[];
    // school_manager sees only teachers (operators)
    if (au.role === 'school_manager') {
      users = users.filter((u) => u.role === 'operator');
    }
    const result = users.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      avatar_color: u.avatar_color,
      created_at: u.created_at,
    }));
    return { users: result } as T;
  }
  if (p === '/api/users' && method === 'POST') {
    if (!authUser) fail('لطفاً وارد حساب کاربری شوید.');
    const au = authUser!;
    if (au.role !== 'admin' && au.role !== 'creator' && au.role !== 'school_manager') fail('فقط مدیر، سازنده یا مدیر مدرسه می‌تواند کاربر جدید بسازد.');
    const b = parseJsonBody(options);
    const id = ++db.nextId;
    const name = String(b.name || 'کاربر جدید').trim();
    const email = String(b.email || '').trim().toLowerCase();
    const password = String(b.password || '');
    const role = (b.role as UserRole) || 'student';
    if (!['student', 'operator', 'school_manager'].includes(role)) fail('ساخت ادمین فقط از بخش ادمین‌های برنامه و توسط سازنده مجاز است.');
    if (!name) fail('نام کاربر الزامی است.');
    if (!email) fail('ایمیل / نام کاربری الزامی است.');
    if (password.length < 4) fail('رمز عبور باید حداقل ۴ کاراکتر باشد.');
    if (db.users.some((u) => u.email.toLowerCase() === email)) fail('این ایمیل قبلاً ثبت شده است.');
    // school_manager can only create operator (teacher) accounts
    if (au.role === 'school_manager' && role !== 'operator') fail('مدیر مدرسه فقط می‌تواند حساب معلم بسازد.');
    const salt = randomId(12);
    const newUser: StoredUser = {
      id,
      name,
      email,
      phone: String(b.phone || ''),
      role,
      avatar_color: String(b.avatar_color || '#06b6d4'),
      bio: '',
      created_at: nowIso(),
      salt,
      pass_hash: hashPasswordSalted(salt, password),
    };
    db.users.push(newUser);
    saveDB(db);
    return { user: { id: newUser.id, name: newUser.name, email: newUser.email, role: newUser.role, avatar_color: newUser.avatar_color } } as T;
  }

  return { ok: true } as T;
}
