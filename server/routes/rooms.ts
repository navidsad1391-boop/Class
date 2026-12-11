import { hasPermission } from '../../src/utils/permissions.ts';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db.ts';
import { optionalAuth, requireAuth, signRoomTeacherToken, signToken, type AuthedRequest } from '../auth.ts';
import { getLiveStats } from '../socket.ts';

const router = Router();

function makeSlug(input: string) {
  const ascii = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 14);
  if (ascii.length >= 3) return `${ascii}-${Math.floor(10 + Math.random() * 89)}`;
  const alpha = 'abcdefghjkmnpqrstuvwxyz23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += alpha[Math.floor(Math.random() * alpha.length)];
  return code;
}

function sanitizeRoom(r: Record<string, unknown>, includePrivateFields = false) {
  const hasTeacherCreds = Boolean(r.teacher_username && r.teacher_password_hash);
  const { teacher_password_hash: _h, password, teacher_username, ...rest } = r;
  return {
    ...rest,
    has_password: Boolean(password),
    password: includePrivateFields ? password : undefined,
    has_teacher_credentials: hasTeacherCreds,
    teacher_username: includePrivateFields ? teacher_username : undefined,
  };
}

router.use((req, res, next) => {
  const value = req.body?.max_students ?? req.body?.student_count;
  if (value !== undefined && (!Number.isSafeInteger(Number(value)) || Number(value) < 1)) { res.status(400).json({ error: 'ظرفیت کلاس باید عدد صحیح مثبت باشد.' }); return; }
  next();
});
function saveCapacity(id: number, body: Record<string, unknown>) {
  const value = body?.max_students ?? body?.student_count;
  if (value !== undefined) db.prepare('UPDATE rooms SET max_students = ? WHERE id = ?').run(Number(value), id);
}

router.get('/', optionalAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT r.*, u.name as owner_name,
        (SELECT COUNT(*) FROM room_members m WHERE m.room_id = r.id) as registered_count
       FROM rooms r
       JOIN users u ON u.id = r.owner_id
       WHERE r.deleted = 0
       ORDER BY r.id DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const stats = getLiveStats();
  const org = db
    .prepare('SELECT max_concurrent_users, max_rooms, plan_name, max_cameras_edu, max_cameras_vc FROM org_settings WHERE id = 1')
    .get() as Record<string, unknown>;

  const isStaff = req.user && (hasPermission(req.user,'rooms_manage') || req.user.role === 'operator');
  const rooms = rows.map((r) => {
    const slug = String(r.slug);
    const live = stats.perRoom[slug] || { online: 0, activeVideos: 0, isRecording: false };
    const base = sanitizeRoom(r, Boolean(isStaff));
    return {
      ...base,
      password: undefined,
      online_count: live.online,
      active_videos: live.activeVideos,
      is_recording: live.isRecording,
    };
  });

  res.json({
    rooms,
    liveSummary: {
      totalOnline: stats.totalOnline,
      activeRoomsCount: stats.activeRoomsCount,
      maxConcurrentUsers: org.max_concurrent_users,
      maxRooms: org.max_rooms,
      roomsUsed: rooms.length,
      planName: org.plan_name,
    },
  });
});

// Public quick-create class right from the home page (`/`): builds a dedicated room link + per-room teacher username/password!
router.post('/quick-create', optionalAuth, (req: AuthedRequest, res) => {
  const org = db.prepare('SELECT max_rooms, max_cameras_edu, max_cameras_vc FROM org_settings WHERE id = 1').get() as {
    max_rooms: number;
    max_cameras_edu: number;
    max_cameras_vc: number;
  };
  const count = (db.prepare('SELECT COUNT(*) as c FROM rooms').get() as { c: number }).c;
  if (count >= org.max_rooms) {
    res.status(400).json({ error: `حداکثر تعداد اتاق مجاز (${org.max_rooms} اتاق) تکمیل شده است.` });
    return;
  }

    const {
      title,
      school_name,
      teacher_name,
      teacher_username,
      teacher_password,
      slug,
      description,
      room_type,
      password,
      allow_guest,
      recording_enabled,
      max_cameras,
    } = req.body || {};
    if (rejectIfTeacherEdition(req, res)) return;

  const cleanTitle = String(title || '').trim();
  const cleanTeacherUser = String(teacher_username || '').trim().toLowerCase();
  const cleanTeacherPass = String(teacher_password || '');
  const cleanTeacherName = String(teacher_name || '').trim() || `مدرس ${cleanTeacherUser}`;
  const cleanSchool = String(school_name || '').trim();

  if (!cleanTitle) {
    res.status(400).json({ error: 'عنوان کلاس را وارد کنید.' });
    return;
  }
  if (cleanTeacherUser.length < 3) {
    res.status(400).json({ error: 'نام کاربری مدرس باید حداقل ۳ کاراکتر باشد.' });
    return;
  }
  if (cleanTeacherPass.length < 4) {
    res.status(400).json({ error: 'رمز عبور مدرس باید حداقل ۴ کاراکتر باشد.' });
    return;
  }

  const rawCustomSlug = slug
    ? String(slug)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '')
    : '';
  let cleanSlug = rawCustomSlug.length >= 2 ? rawCustomSlug : makeSlug(cleanTitle);
  if (db.prepare('SELECT id FROM rooms WHERE slug = ?').get(cleanSlug)) {
    cleanSlug = `${cleanSlug}-${Math.floor(100 + Math.random() * 899)}`;
  }

  const rType = ['class', 'webinar', 'video_conference'].includes(room_type) ? room_type : 'class';
  const defaultCams = rType === 'video_conference' ? org.max_cameras_vc : org.max_cameras_edu;
  const maxCams = Math.max(1, Math.min(rType === 'video_conference' ? 50 : 4, Number(max_cameras) || defaultCams));

  // Owner falls back to primary platform admin when created straight from the public builder
  const fallbackOwner = db.prepare('SELECT id, email, name FROM users ORDER BY id ASC LIMIT 1').get() as {
    id: number;
    email: string;
    name: string;
  };
  const ownerId = req.user?.id || fallbackOwner.id;
  const teacherHash = bcrypt.hashSync(cleanTeacherPass, 10);

  const id = Number(
    db
      .prepare(
        `INSERT INTO rooms (slug, title, description, room_type, owner_id, password, allow_guest, recording_enabled, max_cameras, welcome_message, scheduled_at, school_name, teacher_name, teacher_username, teacher_password_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        cleanSlug,
        cleanTitle,
        String(description || '').trim(),
        rType,
        ownerId,
        String(password || '').trim(),
        allow_guest === false ? 0 : 1,
        recording_enabled === false ? 0 : 1,
        maxCams,
        cleanSchool ? `به کلاس «${cleanTitle}» (${cleanSchool}) خوش آمدید!` : `به کلاس «${cleanTitle}» خوش آمدید!`,
        'آماده برگزاری',
        cleanSchool,
        cleanTeacherName,
        cleanTeacherUser,
        teacherHash
      ).lastInsertRowid
  );

  db.prepare(
    `INSERT OR IGNORE INTO room_members (room_id, user_id, email, display_name, room_role) VALUES (?, ?, ?, ?, 'host')`
  ).run(id, ownerId, req.user?.email || fallbackOwner.email, req.user?.name || fallbackOwner.name);

  saveCapacity(id, req.body);
  const created = db.prepare('SELECT * FROM rooms WHERE id = ?').get(id) as Record<string, unknown>;
  const teacherToken = signRoomTeacherToken({
    roomId: id,
    slug: cleanSlug,
    name: cleanTeacherName,
    username: cleanTeacherUser,
  });

  res.status(201).json({
    room: sanitizeRoom(created, true),
    sharePath: `/c/${cleanSlug}`,
    teacherToken,
    teacher: {
      name: cleanTeacherName,
      username: cleanTeacherUser,
    },
  });
});

function isExpiredDate(raw?: string | null): boolean {
  const s = String(raw || '').trim();
  if (!s) return false;
  const ts = /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(`${s}T23:59:59.999Z`) : Date.parse(s);
  return Number.isFinite(ts) && Date.now() > ts;
}

function rejectIfTeacherEdition(req: { headers: Record<string, unknown> }, res: { status: (c: number) => { json: (b: unknown) => void } }): boolean {
  const ed = String(req.headers['x-novara-edition'] || '').toLowerCase();
  if (ed === 'teacher' || ed === 'student') {
    res.status(403).json({
      error:
        ed === 'student'
          ? 'این عملیات در نسخه دانش‌آموز قفل است. ساخت و مدیریت کلاس فقط در نسخه سازنده مجاز است.'
          : 'این عملیات در نسخه مدرس قفل است. ساخت و مدیریت کلاس فقط در نسخه سازنده مجاز است.',
    });
    return true;
  }
  return false;
}

// Teacher login scoped to a dedicated room link (`/room/:slug`):
// Supports BOTH this room's dedicated teacher username/password AND global platform accounts (creator/website only)!
router.post('/:slug/teacher-login', (req, res) => {
  const editionHdr = String(req.headers['x-novara-edition'] || '').toLowerCase();
  if (editionHdr === 'student') {
    res.status(403).json({ error: 'ورود به‌عنوان مدرس در نسخه دانش‌آموز غیرفعال است.' });
    return;
  }
  const slug = String(req.params.slug || '').trim();
  const { username, email, password } = req.body || {};
  const identifier = String(username ?? email ?? '').trim().toLowerCase();
  const pass = String(password || '');
  const teacherAppLocked = editionHdr === 'teacher';

  if (!identifier || !pass) {
    res.status(400).json({ error: 'نام کاربری و رمز عبور مدرس را وارد کنید.' });
    return;
  }

  const roomRow = db
    .prepare('SELECT id, slug, title, status, expires_at, teacher_name, teacher_username, teacher_password_hash FROM rooms WHERE slug = ? AND deleted = 0')
    .get(slug) as
    | {
        id: number;
        slug: string;
        title: string;
        status: string;
        expires_at: string;
        teacher_name: string;
        teacher_username: string;
        teacher_password_hash: string;
      }
    | undefined;

  if (!roomRow) {
    res.status(404).json({ error: 'کلاس مورد نظر یافت نشد.' });
    return;
  }

  if (roomRow.status === 'archived') {
    res.status(403).json({ error: 'این کلاس توسط سازنده غیرفعال یا مسدود شده است. برای فعال‌سازی با مدیر تماس بگیرید.' });
    return;
  }
  if (isExpiredDate(roomRow.expires_at)) {
    res.status(403).json({ error: 'مهلت اشتراک این کلاس به پایان رسیده است. لطفاً برای تمدید با سازنده (مدیر) تماس بگیرید.' });
    return;
  }

  // 1) Check dedicated per-room teacher credentials FIRST
  if (
    roomRow.teacher_username &&
    roomRow.teacher_password_hash &&
    roomRow.teacher_username.trim().toLowerCase() === identifier &&
    bcrypt.compareSync(pass, roomRow.teacher_password_hash)
  ) {
    const displayName = roomRow.teacher_name.trim() || `مدرس ${roomRow.teacher_username}`;
    const roomToken = signRoomTeacherToken({
      roomId: roomRow.id,
      slug: roomRow.slug,
      name: displayName,
      username: roomRow.teacher_username,
    });
    res.json({
      mode: 'room_teacher',
      roomToken,
      displayName,
      role: 'host',
    });
    return;
  }

  // Locked Teacher Android APK MUST NOT fall back to default demo/platform accounts!
  if (teacherAppLocked) {
    const msg =
      roomRow.teacher_username && roomRow.teacher_password_hash
        ? 'نام کاربری یا رمز عبور اختصاصی مدرس نادرست است.'
        : 'برای این کلاس اشتراک و رمز اختصاصی مدرس تعریف نشده است. با سازنده (مدیر) تماس بگیرید.';
    res.status(401).json({ error: msg });
    return;
  }

  // 2) Fallback: check global platform user accounts (email OR short username before '@')
  type UserRow = {
    id: number;
    name: string;
    email: string;
    phone: string;
    password_hash: string;
    role: string;
    avatar_color: string;
    bio: string;
  };
  let userRow = db
    .prepare('SELECT id, name, email, phone, password_hash, role, avatar_color, bio FROM users WHERE lower(email) = ?')
    .get(identifier) as UserRow | undefined;

  if (!userRow && !identifier.includes('@')) {
    const matches = db
      .prepare(
        `SELECT id, name, email, phone, password_hash, role, avatar_color, bio
         FROM users WHERE lower(substr(email, 1, instr(email, '@') - 1)) = ?`
      )
      .all(identifier) as UserRow[];
    if (matches.length === 1) userRow = matches[0];
  }

  if (userRow && bcrypt.compareSync(pass, userRow.password_hash)) {
    const token = signToken(userRow);
    const { password_hash: _, ...user } = userRow;
    res.json({
      mode: 'account',
      token,
      user,
      displayName: user.name,
      role: user.role,
    });
    return;
  }

  res.status(401).json({ error: 'نام کاربری یا رمز عبور مدرس برای این کلاس نادرست است.' });
});

const LOCKED_DEMO_SLUGS = new Set(['cyber-security', 'web-webinar', 'tech-meeting', 'calligraphy-live']);

router.get('/:slug', optionalAuth, (req: AuthedRequest, res) => {
  const editionHdr = String(req.headers['x-novara-edition'] || '').toLowerCase();
  const reqSlug = String(req.params.slug || '').trim().toLowerCase();
  if (editionHdr === 'student' && LOCKED_DEMO_SLUGS.has(reqSlug)) {
    res.status(403).json({
      error: 'استفاده از کلاس‌های نمونه در نسخه دانش‌آموز مجاز نیست. لطفاً لینک یا کد کلاس معلم خود را وارد کنید.',
    });
    return;
  }
  const row = db
    .prepare(
      `SELECT r.*, u.name as owner_name FROM rooms r JOIN users u ON u.id = r.owner_id WHERE r.slug = ? AND r.deleted = 0`
    )
    .get(String(req.params.slug)) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'اتاق یافت نشد.' });
    return;
  }
  const stats = getLiveStats();
  const live = stats.perRoom[String(row.slug)] || { online: 0, activeVideos: 0, isRecording: false };
  const isOwnerOrAdmin = Boolean(req.user && (req.user.id === row.owner_id || hasPermission(req.user,'rooms_manage')));
  res.json({
    room: {
      ...sanitizeRoom(row, isOwnerOrAdmin),
      online_count: live.online,
      active_videos: live.activeVideos,
      is_recording: live.isRecording,
    },
  });
});

router.post('/', requireAuth, (req: AuthedRequest, res) => {
  const org = db.prepare('SELECT max_rooms, max_cameras_edu, max_cameras_vc FROM org_settings WHERE id = 1').get() as {
    max_rooms: number;
    max_cameras_edu: number;
    max_cameras_vc: number;
  };
  const count = (db.prepare('SELECT COUNT(*) as c FROM rooms').get() as { c: number }).c;
  if (count >= org.max_rooms) {
    res.status(400).json({ error: `حداکثر تعداد اتاق مجاز (${org.max_rooms} اتاق) تکمیل شده است.` });
    return;
  }

  const {
    title,
    slug,
    description,
    room_type,
    password,
    allow_guest,
    recording_enabled,
    max_cameras,
    welcome_message,
    scheduled_at,
    school_name,
    teacher_name,
    teacher_username,
    teacher_password,
  } = req.body || {};
  if (!title || !String(title).trim()) {
    res.status(400).json({ error: 'عنوان اتاق الزامی است.' });
    return;
  }

  const rawCustomSlug = slug
    ? String(slug)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '')
    : '';
  const cleanSlug = rawCustomSlug.length >= 2 ? rawCustomSlug : makeSlug(String(title));

  const dup = db.prepare('SELECT id FROM rooms WHERE slug = ?').get(cleanSlug);
  if (dup) {
    res.status(409).json({ error: 'این شناسه (لینک) اتاق قبلاً استفاده شده است.' });
    return;
  }

  const cleanTUser = String(teacher_username || '').trim().toLowerCase();
  const cleanTPass = String(teacher_password || '');
  const teacherHash = cleanTUser && cleanTPass.length >= 4 ? bcrypt.hashSync(cleanTPass, 10) : '';

  const rType = ['class', 'webinar', 'video_conference'].includes(room_type) ? room_type : 'class';
  const defaultCams = rType === 'video_conference' ? org.max_cameras_vc : org.max_cameras_edu;
  const maxCams = Math.max(1, Math.min(rType === 'video_conference' ? 50 : 4, Number(max_cameras) || defaultCams));

  if (rejectIfTeacherEdition(req, res)) return;
  const cleanExpires = String(req.body?.expires_at || '').trim().slice(0, 32);

  const id = Number(
    db
      .prepare(
        `INSERT INTO rooms (slug, title, description, room_type, owner_id, password, allow_guest, recording_enabled, max_cameras, welcome_message, scheduled_at, school_name, teacher_name, teacher_username, teacher_password_hash, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        cleanSlug,
        String(title).trim(),
        String(description || '').trim(),
        rType,
        req.user!.id,
        String(password || '').trim(),
        allow_guest === false ? 0 : 1,
        recording_enabled === false ? 0 : 1,
        maxCams,
        String(welcome_message || 'به اتاق آنلاین خوش آمدید!').trim(),
        String(scheduled_at || 'آماده برگزاری').trim(),
        String(school_name || '').trim(),
        String(teacher_name || '').trim(),
        cleanTUser,
        teacherHash,
        cleanExpires
      ).lastInsertRowid
  );

  db.prepare(
    `INSERT OR IGNORE INTO room_members (room_id, user_id, email, display_name, room_role) VALUES (?, ?, ?, ?, 'host')`
  ).run(id, req.user!.id, req.user!.email, req.user!.name);

  saveCapacity(id, req.body);
  const created = db.prepare('SELECT * FROM rooms WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json({ room: sanitizeRoom(created, true) });
});

router.put('/:id', requireAuth, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM rooms WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'اتاق یافت نشد.' });
    return;
  }
  if (existing.school_id) { res.status(403).json({ error: 'کلاس مدرسه را از بخش کلاس‌های مدرسه ویرایش کنید تا سهمیه‌ها کنترل شوند.' }); return; }
  const {
    title,
    description,
    room_type,
    password,
    allow_guest,
    recording_enabled,
    max_cameras,
    status,
    welcome_message,
    scheduled_at,
    school_name,
    teacher_name,
    teacher_username,
    teacher_password,
  } = req.body || {};

  const rType = String(room_type || existing.room_type || 'class');
  const maxCams =
    max_cameras !== undefined
      ? Math.max(1, Math.min(rType === 'video_conference' ? 50 : 4, Number(max_cameras)))
      : Number(existing.max_cameras);

  const nextTeacherUser =
    teacher_username !== undefined ? String(teacher_username).trim().toLowerCase() : String(existing.teacher_username ?? '');
  const nextTeacherHash =
    teacher_password !== undefined && String(teacher_password).length >= 4
      ? bcrypt.hashSync(String(teacher_password), 10)
      : nextTeacherUser === ''
      ? ''
      : String(existing.teacher_password_hash ?? '');

  if (rejectIfTeacherEdition(req, res)) return;
  const nextExpires =
    req.body?.expires_at !== undefined
      ? String(req.body.expires_at).trim().slice(0, 32)
      : String(existing.expires_at ?? '');

  db.prepare(
    `UPDATE rooms SET title = ?, description = ?, room_type = ?, password = ?, allow_guest = ?, recording_enabled = ?, max_cameras = ?, status = ?, expires_at = ?, welcome_message = ?, scheduled_at = ?, school_name = ?, teacher_name = ?, teacher_username = ?, teacher_password_hash = ? WHERE id = ?`
  ).run(
    title !== undefined ? String(title).trim() : String(existing.title ?? ''),
    description !== undefined ? String(description).trim() : String(existing.description ?? ''),
    rType,
    password !== undefined ? String(password).trim() : String(existing.password ?? ''),
    allow_guest !== undefined ? (allow_guest ? 1 : 0) : Number(existing.allow_guest ?? 1),
    recording_enabled !== undefined ? (recording_enabled ? 1 : 0) : Number(existing.recording_enabled ?? 1),
    maxCams,
    String(status || existing.status || 'active'),
    nextExpires,
    welcome_message !== undefined ? String(welcome_message).trim() : String(existing.welcome_message ?? ''),
    scheduled_at !== undefined ? String(scheduled_at).trim() : String(existing.scheduled_at ?? ''),
    school_name !== undefined ? String(school_name).trim() : String(existing.school_name ?? ''),
    teacher_name !== undefined ? String(teacher_name).trim() : String(existing.teacher_name ?? ''),
    nextTeacherUser,
    nextTeacherHash,
    id
  );
  saveCapacity(id, req.body);
  const updated = db.prepare('SELECT * FROM rooms WHERE id = ?').get(id) as Record<string, unknown>;
  res.json({ room: sanitizeRoom(updated, true) });
});

router.delete('/:id', requireAuth, (req: AuthedRequest, res) => {
  if (db.prepare('SELECT id FROM rooms WHERE id=? AND school_id IS NOT NULL').get(Number(req.params.id))) { res.status(403).json({error:'کلاس مدرسه را از بخش مدرسه حذف کنید.'}); return; }
  if (rejectIfTeacherEdition(req, res)) return;
  const id = Number(req.params.id);
  db.prepare('DELETE FROM rooms WHERE id = ?').run(id);
  res.json({ ok: true });
});

// Registered members (do NOT consume concurrent capacity until online!)
router.get('/:id/members', requireAuth, (req, res) => {
  const members = db
    .prepare('SELECT * FROM room_members WHERE room_id = ? ORDER BY id DESC')
    .all(Number(req.params.id));
  res.json({ members });
});

router.post('/:id/members', requireAuth, (req, res) => {
  const roomId = Number(req.params.id);
  const { email, display_name, room_role } = req.body || {};
  if (!email || !display_name) {
    res.status(400).json({ error: 'نام و ایمیل کاربر الزامی است.' });
    return;
  }
  const cleanEmail = String(email).trim().toLowerCase();
  const userRow = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail) as { id: number } | undefined;
  const role = ['host', 'operator', 'presenter', 'participant'].includes(room_role) ? room_role : 'participant';

  db.prepare(
    `INSERT INTO room_members (room_id, user_id, email, display_name, room_role)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(room_id, email) DO UPDATE SET display_name = excluded.display_name, room_role = excluded.room_role`
  ).run(roomId, userRow?.id || null, cleanEmail, String(display_name).trim(), role);

  const members = db.prepare('SELECT * FROM room_members WHERE room_id = ? ORDER BY id DESC').all(roomId);
  res.status(201).json({ members });
});

router.delete('/:id/members/:memberId', requireAuth, (req, res) => {
  db.prepare('DELETE FROM room_members WHERE id = ? AND room_id = ?').run(Number(req.params.memberId), Number(req.params.id));
  res.json({ ok: true });
});

// Attendance report
router.get('/:id/attendance', requireAuth, (req, res) => {
  const rows = db
    .prepare('SELECT * FROM room_attendance WHERE room_id = ? ORDER BY id DESC LIMIT 200')
    .all(Number(req.params.id));
  res.json({ attendance: rows });
});

export default router;
