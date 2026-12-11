import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';

export const DATA_DIR = path.resolve(process.env.NOVARA_DATA_DIR || path.join(process.cwd(), 'data'));
export const UPLOADS_DIR = path.resolve(process.env.NOVARA_UPLOADS_DIR || path.join(process.cwd(), 'uploads'));
export const RECORDINGS_DIR = path.join(UPLOADS_DIR, 'recordings');
export const FILES_DIR = path.join(UPLOADS_DIR, 'files');
export const ASSIGNMENTS_DIR = path.join(UPLOADS_DIR, 'assignments');
export const LOGOS_DIR = path.join(UPLOADS_DIR, 'logos');

for (const dir of [DATA_DIR, UPLOADS_DIR, RECORDINGS_DIR, FILES_DIR, ASSIGNMENTS_DIR, LOGOS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

export const db = new DatabaseSync(path.join(DATA_DIR, 'novara.sqlite'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 8000;
  PRAGMA synchronous = NORMAL;
  PRAGMA temp_store = MEMORY;
  PRAGMA cache_size = -32000;
`);

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'student', -- admin | operator | student
      avatar_color TEXT DEFAULT '#06b6d4',
      bio TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS org_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      brand_name TEXT NOT NULL DEFAULT 'NOVARA',
      brand_en TEXT NOT NULL DEFAULT 'NOVARA',
      tagline TEXT NOT NULL DEFAULT 'پلتفرم بومی و ایرانی برگزاری کلاس آنلاین، وبینار و جلسات سازمانی',
      logo_url TEXT DEFAULT '',
      accent_color TEXT NOT NULL DEFAULT '#06b6d4',
      secondary_color TEXT NOT NULL DEFAULT '#3b82f6',
      support_phone_1 TEXT DEFAULT '۰۹۰۰ ۳۲۲ ۸۳۲۲',
      support_phone_2 TEXT DEFAULT '۰۲۱-۹۱۳۰۱۲۹۷',
      support_hours TEXT DEFAULT 'شنبه تا چهارشنبه، ۸ تا ۱۷',
      support_email TEXT DEFAULT 'support@novara.ir',
      company_name TEXT DEFAULT 'فناوری ارتباطات NOVARA',
      company_national_id TEXT DEFAULT '۱۴۰۰۹۸۷۶۵۴۳',
      company_address TEXT DEFAULT 'تهران، ناحیه نوآوری، برج فناوری، طبقه ۶',
      -- active subscription state
      plan_id TEXT DEFAULT 'edu-monthly-5000',
      plan_name TEXT DEFAULT 'ماهانه ۵۰۰۰ کاربره جهانی (حداکثر ظرفیت سازمانی و وبینار)',
      plan_type TEXT DEFAULT 'monthly', -- monthly | daily | video_conference
      max_concurrent_users INTEGER DEFAULT 5000,
      max_cameras_edu INTEGER DEFAULT 8,
      max_cameras_vc INTEGER DEFAULT 24,
      max_rooms INTEGER DEFAULT 5000,
      plan_expires_at TEXT,
      recording_quota_hours REAL DEFAULT 60,
      recording_used_seconds INTEGER DEFAULT 0,
      addon_custom_domain INTEGER DEFAULT 1,
      addon_iframe INTEGER DEFAULT 1,
      addon_whitelabel INTEGER DEFAULT 1,
      addon_exam INTEGER DEFAULT 1,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      room_type TEXT NOT NULL DEFAULT 'class', -- class | webinar | video_conference
      owner_id INTEGER NOT NULL,
      password TEXT DEFAULT '',
      allow_guest INTEGER NOT NULL DEFAULT 1,
      recording_enabled INTEGER NOT NULL DEFAULT 1,
      chat_locked INTEGER NOT NULL DEFAULT 0,
      max_cameras INTEGER NOT NULL DEFAULT 4,
      welcome_message TEXT DEFAULT 'به کلاس آنلاین خوش آمدید! لطفاً در صورت داشتن سؤال دست خود را بالا ببرید.',
      status TEXT NOT NULL DEFAULT 'active', -- active | scheduled | archived
      scheduled_at TEXT DEFAULT '',
      school_name TEXT DEFAULT '',
      teacher_name TEXT DEFAULT '',
      teacher_username TEXT DEFAULT '',
      teacher_password_hash TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS room_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id INTEGER NOT NULL,
      user_id INTEGER,
      email TEXT NOT NULL,
      display_name TEXT NOT NULL,
      room_role TEXT NOT NULL DEFAULT 'participant', -- host | operator | presenter | participant
      added_at TEXT DEFAULT (datetime('now')),
      UNIQUE(room_id, email),
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS room_attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id INTEGER NOT NULL,
      user_id INTEGER,
      display_name TEXT NOT NULL,
      room_role TEXT NOT NULL,
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      left_at TEXT,
      duration_seconds INTEGER DEFAULT 0,
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS uploaded_files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uploader_id INTEGER,
      room_id INTEGER,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      category TEXT DEFAULT 'document', -- slide | pdf | image | video | audio | document
      url TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (uploader_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS recordings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id INTEGER,
      room_title TEXT NOT NULL,
      title TEXT NOT NULL,
      recorded_by_id INTEGER,
      recorded_by_name TEXT NOT NULL,
      resolution TEXT DEFAULT '720p',
      duration_seconds INTEGER DEFAULT 0,
      video_url TEXT DEFAULT '',
      video_size INTEGER DEFAULT 0,
      audio_url TEXT DEFAULT '',
      audio_size INTEGER DEFAULT 0,
      share_token TEXT NOT NULL UNIQUE,
      is_public INTEGER DEFAULT 1,
      views INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS exams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      creator_id INTEGER NOT NULL,
      room_id INTEGER,
      course_id INTEGER,
      duration_minutes INTEGER NOT NULL DEFAULT 20,
      pass_score REAL NOT NULL DEFAULT 50,
      shuffle_questions INTEGER DEFAULT 0,
      status TEXT DEFAULT 'published', -- draft | published | closed
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (creator_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS exam_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL,
      q_type TEXT NOT NULL DEFAULT 'mcq', -- mcq | tf | essay
      prompt TEXT NOT NULL,
      options_json TEXT DEFAULT '[]',
      correct_answer TEXT DEFAULT '',
      points REAL NOT NULL DEFAULT 1,
      sort_order INTEGER DEFAULT 0,
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS exam_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      user_name TEXT NOT NULL,
      answers_json TEXT NOT NULL DEFAULT '{}',
      essay_scores_json TEXT NOT NULL DEFAULT '{}',
      auto_score REAL DEFAULT 0,
      manual_score REAL DEFAULT 0,
      total_score REAL DEFAULT 0,
      max_score REAL DEFAULT 0,
      status TEXT DEFAULT 'submitted', -- submitted | graded
      started_at TEXT DEFAULT (datetime('now')),
      submitted_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS courses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      subtitle TEXT DEFAULT '',
      description TEXT DEFAULT '',
      instructor_id INTEGER NOT NULL,
      instructor_name TEXT NOT NULL,
      category TEXT DEFAULT 'فناوری',
      price INTEGER NOT NULL DEFAULT 0,
      cover_gradient TEXT DEFAULT 'from-cyan-600 via-blue-700 to-indigo-900',
      room_id INTEGER,
      group_id INTEGER,
      has_assignments INTEGER DEFAULT 1,
      certificate_enabled INTEGER DEFAULT 1,
      students_count INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (instructor_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS course_lessons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL,
      lesson_number INTEGER NOT NULL,
      title TEXT NOT NULL,
      content TEXT DEFAULT '',
      assignment_prompt TEXT DEFAULT '',
      video_url TEXT DEFAULT '',
      attachment_url TEXT DEFAULT '',
      duration_label TEXT DEFAULT '۴۵ دقیقه',
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS course_enrollments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      paid_amount INTEGER DEFAULT 0,
      coupon_code TEXT DEFAULT '',
      enrolled_at TEXT DEFAULT (datetime('now')),
      UNIQUE(course_id, user_id),
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS course_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL,
      lesson_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      user_name TEXT NOT NULL,
      note TEXT DEFAULT '',
      file_url TEXT DEFAULT '',
      file_name TEXT DEFAULT '',
      feedback_text TEXT DEFAULT '',
      feedback_video_url TEXT DEFAULT '',
      feedback_file_name TEXT DEFAULT '',
      grade TEXT DEFAULT '',
      status TEXT DEFAULT 'pending', -- pending | reviewed | approved
      submitted_at TEXT DEFAULT (datetime('now')),
      reviewed_at TEXT,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
      FOREIGN KEY (lesson_id) REFERENCES course_lessons(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS social_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      icon TEXT DEFAULT '💬',
      is_private INTEGER DEFAULT 0,
      created_by INTEGER,
      members_count INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS social_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL,
      author_id INTEGER NOT NULL,
      author_name TEXT NOT NULL,
      author_role TEXT DEFAULT 'student',
      author_color TEXT DEFAULT '#06b6d4',
      content TEXT NOT NULL,
      attachment_url TEXT DEFAULT '',
      attachment_name TEXT DEFAULT '',
      is_pinned INTEGER DEFAULT 0,
      likes_count INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (group_id) REFERENCES social_groups(id) ON DELETE CASCADE,
      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS social_likes (
      post_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      PRIMARY KEY (post_id, user_id),
      FOREIGN KEY (post_id) REFERENCES social_posts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS social_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL,
      author_id INTEGER NOT NULL,
      author_name TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (post_id) REFERENCES social_posts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'todo', -- todo | in_progress | review | done
      priority TEXT NOT NULL DEFAULT 'medium', -- urgent | high | medium | low
      assignee_name TEXT DEFAULT '',
      tags_json TEXT DEFAULT '[]',
      checklist_json TEXT DEFAULT '[]',
      due_date TEXT DEFAULT '',
      creator_id INTEGER,
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      discount_type TEXT NOT NULL DEFAULT 'percent', -- percent | fixed
      discount_value INTEGER NOT NULL,
      max_uses INTEGER DEFAULT 100,
      used_count INTEGER DEFAULT 0,
      applies_to TEXT DEFAULT 'all', -- all | plans | courses
      active INTEGER DEFAULT 1,
      expires_at TEXT DEFAULT '2027-12-31',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT NOT NULL UNIQUE,
      user_id INTEGER,
      buyer_name TEXT NOT NULL,
      buyer_email TEXT NOT NULL,
      buyer_org TEXT DEFAULT '',
      items_json TEXT NOT NULL,
      subtotal INTEGER NOT NULL,
      discount_amount INTEGER DEFAULT 0,
      coupon_code TEXT DEFAULT '',
      tax_amount INTEGER DEFAULT 0,
      total_amount INTEGER NOT NULL,
      payment_method TEXT DEFAULT 'درگاه آنلاین (شبیه‌سازی‌شده)',
      tracking_code TEXT NOT NULL,
      status TEXT DEFAULT 'paid', -- paid | pending | refunded
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS custom_domains (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      domain TEXT NOT NULL UNIQUE,
      status TEXT DEFAULT 'pending_dns', -- pending_dns | verified | active
      ssl_status TEXT DEFAULT 'pending', -- pending | issued
      txt_record TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS api_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      key_value TEXT NOT NULL UNIQUE,
      scopes TEXT DEFAULT 'rooms:read,rooms:write,recordings:read,exams:read',
      last_used_at TEXT DEFAULT '',
      active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ip_whitelist_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      org_name TEXT NOT NULL,
      contact_name TEXT NOT NULL,
      ip_ranges TEXT NOT NULL,
      ports_note TEXT DEFAULT 'UDP/TCP 10000-20000',
      letter_pdf_url TEXT DEFAULT '',
      letter_pdf_name TEXT DEFAULT '',
      status TEXT DEFAULT 'pending_review', -- pending_review | approved
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_number TEXT NOT NULL UNIQUE,
      user_id INTEGER,
      sender_name TEXT NOT NULL,
      sender_email TEXT NOT NULL,
      category TEXT DEFAULT 'technical', -- technical | billing | large_event | enterprise | live_chat
      subject TEXT NOT NULL,
      priority TEXT DEFAULT 'normal', -- low | normal | high | urgent
      status TEXT DEFAULT 'open', -- open | answered | closed
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ticket_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL,
      sender_name TEXT NOT NULL,
      is_staff INTEGER DEFAULT 0,
      message TEXT NOT NULL,
      attachment_url TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS contact_leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      organization TEXT DEFAULT '',
      phone TEXT NOT NULL,
      email TEXT DEFAULT '',
      estimated_users TEXT DEFAULT '',
      message TEXT NOT NULL,
      status TEXT DEFAULT 'new',
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);

  // Safe migration for existing SQLite databases lacking per-room school/teacher credential columns
  const roomCols = (db.prepare('PRAGMA table_info(rooms)').all() as Array<{ name: string }>).map((c) => c.name);
  for (const col of ['school_name', 'teacher_name', 'teacher_username', 'teacher_password_hash', 'expires_at']) {
    if (!roomCols.includes(col)) {
      db.exec(`ALTER TABLE rooms ADD COLUMN ${col} TEXT DEFAULT ''`);
    }
  }

  // Safe migration: upgrade legacy default seeded plan to maximum 5,000-user tier (matches server/plans.ts ceiling)
  try {
    db.exec(`
      UPDATE org_settings
      SET plan_id = 'edu-monthly-5000',
          plan_name = 'ماهانه ۵۰۰۰ کاربره جهانی (حداکثر ظرفیت سازمانی و وبینار)',
          max_concurrent_users = 5000,
          max_rooms = CASE WHEN max_rooms < 5000 THEN 5000 ELSE max_rooms END
      WHERE id = 1 AND plan_id IN ('edu-monthly-100', 'edu-monthly-1000', 'edu-monthly-1200') AND max_concurrent_users <= 1200;
    `);
  } catch {
    // ignore if table not yet seeded
  }

  // Hot query indexes for 500-1000+ concurrent joins across dozens of rooms
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_rooms_slug ON rooms(slug);
    CREATE INDEX IF NOT EXISTS idx_room_members_room_user ON room_members(room_id, user_id);
    CREATE INDEX IF NOT EXISTS idx_room_attendance_room_joined ON room_attendance(room_id, joined_at);
    CREATE INDEX IF NOT EXISTS idx_room_attendance_user ON room_attendance(user_id);
    CREATE INDEX IF NOT EXISTS idx_uploaded_files_room ON uploaded_files(room_id);
  `);

  const userColumns = (db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>).map((c) => c.name);
  if (!userColumns.includes('permissions')) db.exec("ALTER TABLE users ADD COLUMN permissions TEXT NOT NULL DEFAULT '[]'");
  if (!userColumns.includes('disabled')) db.exec('ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0');
  const supportColumns = (db.prepare('PRAGMA table_info(support_tickets)').all() as Array<{ name: string }>).map((c) => c.name);
  if (!supportColumns.includes('receipt')) db.exec("ALTER TABLE support_tickets ADD COLUMN receipt TEXT DEFAULT ''");
  if (!roomCols.includes('max_students')) db.exec('ALTER TABLE rooms ADD COLUMN max_students INTEGER');
  db.exec(`CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id INTEGER NOT NULL, target_id INTEGER, action TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS support_sessions (id TEXT PRIMARY KEY, actor_id INTEGER NOT NULL, target_id INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0);`);
  // Shared school data lives on the server; classroom identifiers stay independent of the host.
  db.exec(`CREATE TABLE IF NOT EXISTS schools (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
    owner_id INTEGER NOT NULL REFERENCES users(id), package_id INTEGER, package_expires_at TEXT,
    max_classes_override INTEGER NOT NULL, max_students_override INTEGER NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS school_packages (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
    price_toman INTEGER NOT NULL DEFAULT 0, max_classes INTEGER NOT NULL,
    max_students_per_class INTEGER NOT NULL, duration_months INTEGER NOT NULL,
    features TEXT NOT NULL DEFAULT '[]', active INTEGER NOT NULL DEFAULT 1
  );`);
  if (!roomCols.includes('school_id')) db.exec('ALTER TABLE rooms ADD COLUMN school_id INTEGER REFERENCES schools(id)');
  if (!roomCols.includes('deleted')) db.exec('ALTER TABLE rooms ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0');
  if (!userColumns.includes('managed_by')) db.exec('ALTER TABLE users ADD COLUMN managed_by INTEGER REFERENCES users(id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_rooms_school ON rooms(school_id,deleted,status)');

  seedIfEmpty();
}

function seedIfEmpty() {
  db.prepare('INSERT OR IGNORE INTO org_settings (id) VALUES (1)').run();
  const marker = db.prepare("SELECT value FROM app_meta WHERE key = 'production-v2'").get();
  if (marker) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    const users = db.prepare('SELECT * FROM users').all() as Array<Record<string, any>>;
    // Never delete real users or classes; retire only exact known demo logins/passwords.
    for (const user of users) {
      if (['admin@novara.ir', 'teacher@novara.ir', 'student@novara.ir', 'creator@novara.ir', 'manager@novara.ir'].includes(user.email) && bcrypt.compareSync('123456', user.password_hash)) {
        db.prepare("UPDATE users SET disabled = 1, name = 'حساب قدیمی غیرفعال', email = ?, permissions = '[]', password_hash = ? WHERE id = ?").run(`retired-${user.id}@invalid.local`, bcrypt.hashSync(crypto.randomBytes(32).toString('hex'), 10), user.id);
      }
    }
    const existing = db.prepare("SELECT id FROM users WHERE role = 'creator' AND disabled = 0 ORDER BY id LIMIT 1").get() as { id: number } | undefined;
    const hash = process.env.NOVARA_CREATOR_PASSWORD ? bcrypt.hashSync(process.env.NOVARA_CREATOR_PASSWORD, 12) : '$2a$12$Hkt.XTJS5QEqhk5oREUcweokct9eXTKvInA.jvf45Vj8dViSuhFZC';
    if (existing) db.prepare("UPDATE users SET name = 'نوید صادقی', email = 'navid.sad.1391', password_hash = ? WHERE id = ?").run(hash, existing.id);
    else db.prepare("INSERT INTO users (name,email,password_hash,role,avatar_color) VALUES ('نوید صادقی','navid.sad.1391',?,'creator','#06b6d4')").run(hash);
    db.prepare("UPDATE users SET disabled = 1 WHERE role = 'creator' AND email <> 'navid.sad.1391'").run();
    // Remove exact legacy demo rooms owned by retired demo users, never arbitrary owner content.
    db.prepare("DELETE FROM rooms WHERE slug IN ('cyber-security','web-webinar','tech-meeting','calligraphy-live') AND owner_id IN (SELECT id FROM users WHERE disabled = 1 AND email LIKE 'retired-%@invalid.local')").run();
    for (const table of ['rooms', 'courses', 'social_posts', 'social_comments', 'room_members', 'room_attendance', 'tasks', 'support_tickets', 'ticket_messages']) {
      const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
      for (const column of columns) if (['teacher_name','instructor_name','author_name','assignee_name','sender_name','display_name'].includes(column.name)) db.prepare(`UPDATE ${table} SET ${column.name} = '' WHERE ${column.name} IN ('استاد سارا احمدی','علی رضایی')`).run();
    }
    db.prepare("INSERT INTO app_meta (key,value) VALUES ('production-v2','1')").run();
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
