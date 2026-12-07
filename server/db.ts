import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
export const RECORDINGS_DIR = path.join(UPLOADS_DIR, 'recordings');
export const FILES_DIR = path.join(UPLOADS_DIR, 'files');
export const ASSIGNMENTS_DIR = path.join(UPLOADS_DIR, 'assignments');
export const LOGOS_DIR = path.join(UPLOADS_DIR, 'logos');

for (const dir of [DATA_DIR, UPLOADS_DIR, RECORDINGS_DIR, FILES_DIR, ASSIGNMENTS_DIR, LOGOS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

export const db = new DatabaseSync(path.join(DATA_DIR, 'navidclass.sqlite'));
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
      brand_name TEXT NOT NULL DEFAULT 'نویدکلاس',
      brand_en TEXT NOT NULL DEFAULT 'NavidClass',
      tagline TEXT NOT NULL DEFAULT 'پلتفرم بومی و ایرانی برگزاری کلاس آنلاین، وبینار و جلسات سازمانی',
      logo_url TEXT DEFAULT '',
      accent_color TEXT NOT NULL DEFAULT '#06b6d4',
      secondary_color TEXT NOT NULL DEFAULT '#3b82f6',
      support_phone_1 TEXT DEFAULT '۰۹۰۰ ۳۲۲ ۸۳۲۲',
      support_phone_2 TEXT DEFAULT '۰۲۱-۹۱۳۰۱۲۹۷',
      support_hours TEXT DEFAULT 'شنبه تا چهارشنبه، ۸ تا ۱۷',
      support_email TEXT DEFAULT 'support@navidclass.ir',
      company_name TEXT DEFAULT 'فناوری ارتباطات نویدکلاس',
      company_national_id TEXT DEFAULT '۱۴۰۰۹۸۷۶۵۴۳',
      company_address TEXT DEFAULT 'تهران، ناحیه نوآوری، برج فناوری، طبقه ۶',
      -- active subscription state
      plan_id TEXT DEFAULT 'edu-monthly-1200',
      plan_name TEXT DEFAULT 'ماهانه ۱۲۰۰ کاربره سازمانی (پشتیبانی کلاس‌های ۶۰۰+ نفره و ۳۰ کلاس همزمان)',
      plan_type TEXT DEFAULT 'monthly', -- monthly | daily | video_conference
      max_concurrent_users INTEGER DEFAULT 1200,
      max_cameras_edu INTEGER DEFAULT 6,
      max_cameras_vc INTEGER DEFAULT 20,
      max_rooms INTEGER DEFAULT 1200,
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
      assignee_name TEXT DEFAULT 'نوید صادقی',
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
  for (const col of ['school_name', 'teacher_name', 'teacher_username', 'teacher_password_hash']) {
    if (!roomCols.includes(col)) {
      db.exec(`ALTER TABLE rooms ADD COLUMN ${col} TEXT DEFAULT ''`);
    }
  }

  // Safe migration: upgrade legacy default seeded plan so 600-user mega-rooms & 20×40 (800+) classes never hit an artificial cap
  try {
    db.exec(`
      UPDATE org_settings
      SET plan_id = 'edu-monthly-1200',
          plan_name = 'ماهانه ۱۲۰۰ کاربره سازمانی (پشتیبانی کلاس‌های ۶۰۰+ نفره و ۳۰ کلاس همزمان)',
          max_concurrent_users = 1200,
          max_rooms = CASE WHEN max_rooms < 1200 THEN 1200 ELSE max_rooms END
      WHERE id = 1 AND plan_id IN ('edu-monthly-100', 'edu-monthly-1000') AND max_concurrent_users <= 1000;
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

  seedIfEmpty();
}

function writeSampleSlideAssets() {
  const slides = [
    {
      file: 'slide-cyber-intro.svg',
      orig: 'اسلاید-آشنایی-با-امنیت-سایبری.svg',
      title: 'مبانی امنیت سایبری و شبکه',
      subtitle: 'جلسه اول — معماری دفاع در عمق و تحلیل تهدیدات',
      bullets: ['۱. رده‌بندی هکرها (کلاه سفید، سیاه و خاکستری)', '۲. شناسایی حملات فیشینگ و مهندسی اجتماعی', '۳. رمزنگاری ارتباطات و احراز هویت دوعاملی', '۴. امنیت زیرساخت‌های مخابراتی و فیبر نوری'],
      c1: '#082f49',
      c2: '#0f172a',
      accent: '#06b6d4',
    },
    {
      file: 'slide-arch.svg',
      orig: 'اسلاید-معماری-کلاس-آنلاین.svg',
      title: 'معماری زیرساخت کلاس آنلاین بومی',
      subtitle: 'انتقال پایدار صوت، تصویر و داده در مقیاس سازمانی',
      bullets: ['• پروتکل WebRTC برای تاخیر زیر ۲۰۰ میلی‌ثانیه', '• ضبط ابری 720p مستقل از سرعت اینترنت کاربر', '• همگام‌سازی لحظه‌ای تخته جادویی و اسلایدها', '• پورت‌های ارتباطی سازمانی UDP/TCP 10000-20000'],
      c1: '#1e1b4b',
      c2: '#090d1f',
      accent: '#818cf8',
    },
  ];

  const created: Array<{ orig: string; file: string; size: number }> = [];
  for (const s of slides) {
    const p = path.join(FILES_DIR, s.file);
    if (!fs.existsSync(p)) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720" direction="rtl">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${s.c1}"/>
      <stop offset="100%" stop-color="${s.c2}"/>
    </linearGradient>
  </defs>
  <rect width="1280" height="720" fill="url(#bg)"/>
  <circle cx="160" cy="140" r="220" fill="${s.accent}" opacity="0.08"/>
  <circle cx="1100" cy="600" r="260" fill="${s.accent}" opacity="0.06"/>
  <rect x="70" y="70" width="1140" height="580" rx="28" fill="#ffffff" fill-opacity="0.04" stroke="${s.accent}" stroke-opacity="0.35" stroke-width="2"/>
  <rect x="1030" y="120" width="120" height="8" rx="4" fill="${s.accent}"/>
  <text x="1150" y="195" text-anchor="end" font-family="Vazirmatn, Tahoma, sans-serif" font-size="48" font-weight="800" fill="#f8fafc">${s.title}</text>
  <text x="1150" y="250" text-anchor="end" font-family="Vazirmatn, Tahoma, sans-serif" font-size="24" fill="${s.accent}">${s.subtitle}</text>
  <line x1="130" y1="290" x2="1150" y2="290" stroke="#ffffff" stroke-opacity="0.14" stroke-width="1.5"/>
  ${s.bullets
    .map(
      (b, idx) =>
        `<rect x="150" y="${330 + idx * 72}" width="1000" height="54" rx="14" fill="#ffffff" fill-opacity="0.05"/>
         <text x="1120" y="${366 + idx * 72}" text-anchor="end" font-family="Vazirmatn, Tahoma, sans-serif" font-size="24" fill="#e2e8f0">${b}</text>`
    )
    .join('\n')}
  <text x="130" y="618" text-anchor="start" font-family="Vazirmatn, Tahoma, sans-serif" font-size="18" fill="#94a3b8">NavidClass Presentation</text>
</svg>`;
      fs.writeFileSync(p, svg, 'utf8');
    }
    const stat = fs.statSync(p);
    created.push({ orig: s.orig, file: s.file, size: stat.size });
  }
  return created;
}

function seedIfEmpty() {
  const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  if (userCount > 0) return;

  const expires = new Date(Date.now() + 78 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(`INSERT INTO org_settings (id, plan_expires_at, recording_used_seconds) VALUES (1, ?, ?)`).run(expires, 3720);

  const hash = bcrypt.hashSync('123456', 10);
  const insertUser = db.prepare(
    `INSERT INTO users (name, email, phone, password_hash, role, avatar_color, bio) VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const adminId = Number(insertUser.run('نوید صادقی', 'admin@navidclass.ir', '09120001122', hash, 'admin', '#06b6d4', 'مدیر و برگزارکننده ارشد پلتفرم نویدکلاس').lastInsertRowid);
  const teacherId = Number(insertUser.run('استاد سارا احمدی', 'teacher@navidclass.ir', '09120003344', hash, 'operator', '#8b5cf6', 'مدرس برنامه‌نویسی، شبکه و اپراتور ضبط ابری').lastInsertRowid);
  const studentId = Number(insertUser.run('علی رضایی', 'student@navidclass.ir', '09120005566', hash, 'student', '#10b981', 'دانش‌آموز و شرکت‌کننده فعال دوره‌های آنلاین').lastInsertRowid);

  // Rooms
  const insertRoom = db.prepare(
    `INSERT INTO rooms (slug, title, description, room_type, owner_id, password, allow_guest, recording_enabled, max_cameras, status, scheduled_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const r1 = Number(insertRoom.run('cyber-security', 'کلاس جامع امنیت سایبری و شبکه', 'بررسی رده‌بندی هکرها، تحلیل فیشینگ، مهندسی معکوس و مکانیزم‌های دفاعی', 'class', adminId, '', 1, 1, 4, 'active', 'امروز ۱۸:۰۰').lastInsertRowid);
  const r2 = Number(insertRoom.run('web-webinar', 'وبینار تخصصی معماری وب مدرن و WebRTC', 'آشنایی با ارتباطات زنده صوتی و تصویری و مقیاس‌پذیری رویدادهای آنلاین', 'webinar', teacherId, '', 1, 1, 4, 'active', 'فردا ۱۶:۳۰').lastInsertRowid);
  const r3 = Number(insertRoom.run('tech-meeting', 'جلسه ویدئو کنفرانس تیم فنی (۲۰ دوربین)', 'جلسه هفتگی بررسی اسپرینت و زیرساخت با قابلیت فعال‌سازی همزمان ۲۰ دوربین', 'video_conference', adminId, '2026', 1, 1, 20, 'active', 'چهارشنبه ۱۰:۰۰').lastInsertRowid);
  const r4 = Number(insertRoom.run('calligraphy-live', 'کارگاه رفع اشکال چلیپانویسی نستعلیق', 'بررسی زنده تمرین‌ها و تصحیح خطوط هنرجویان دوره عالی', 'class', teacherId, '', 1, 1, 4, 'scheduled', 'پنج‌شنبه ۱۷:۰۰').lastInsertRowid);

  // Room members
  const insertMember = db.prepare(
    `INSERT INTO room_members (room_id, user_id, email, display_name, room_role) VALUES (?, ?, ?, ?, ?)`
  );
  insertMember.run(r1, adminId, 'admin@navidclass.ir', 'نوید صادقی', 'host');
  insertMember.run(r1, teacherId, 'teacher@navidclass.ir', 'استاد سارا احمدی', 'operator');
  insertMember.run(r1, studentId, 'student@navidclass.ir', 'علی رضایی', 'participant');
  insertMember.run(r2, teacherId, 'teacher@navidclass.ir', 'استاد سارا احمدی', 'host');
  insertMember.run(r2, adminId, 'admin@navidclass.ir', 'نوید صادقی', 'operator');
  insertMember.run(r3, adminId, 'admin@navidclass.ir', 'نوید صادقی', 'host');
  insertMember.run(r4, teacherId, 'teacher@navidclass.ir', 'استاد سارا احمدی', 'host');

  // Sample attendance
  const insertAtt = db.prepare(
    `INSERT INTO room_attendance (room_id, user_id, display_name, room_role, joined_at, left_at, duration_seconds) VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  insertAtt.run(r1, adminId, 'نوید صادقی', 'host', '2026-12-05 14:00:00', '2026-12-05 15:25:00', 5100);
  insertAtt.run(r1, teacherId, 'استاد سارا احمدی', 'operator', '2026-12-05 14:02:00', '2026-12-05 15:25:00', 4980);
  insertAtt.run(r1, studentId, 'علی رضایی', 'participant', '2026-12-05 14:05:00', '2026-12-05 15:20:00', 4500);
  insertAtt.run(r1, null, 'مهدی کریمی (میهمان)', 'guest', '2026-12-05 14:12:00', '2026-12-05 15:10:00', 3480);

  // Sample slide SVG assets
  const sampleSlides = writeSampleSlideAssets();
  const insertFile = db.prepare(
    `INSERT INTO uploaded_files (uploader_id, room_id, original_name, stored_name, mime_type, size_bytes, category, url) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertFile.run(adminId, r1, sampleSlides[0].orig, sampleSlides[0].file, 'image/svg+xml', sampleSlides[0].size, 'slide', `/uploads/files/${sampleSlides[0].file}`);
  insertFile.run(teacherId, r2, sampleSlides[1].orig, sampleSlides[1].file, 'image/svg+xml', sampleSlides[1].size, 'slide', `/uploads/files/${sampleSlides[1].file}`);

  // Sample playable audio file for seeded recording preview? Let's write a small silent-ish soft pleasant chime WAV so audio playback truly works!
  const sampleWavName = 'sample-session-audio.wav';
  const sampleWavPath = path.join(RECORDINGS_DIR, sampleWavName);
  if (!fs.existsSync(sampleWavPath)) {
    const sampleRate = 22050;
    const seconds = 4;
    const numSamples = sampleRate * seconds;
    const buffer = Buffer.alloc(44 + numSamples * 2);
    buffer.write('RIFF', 0);
    buffer.writeUInt32LE(36 + numSamples * 2, 4);
    buffer.write('WAVE', 8);
    buffer.write('fmt ', 12);
    buffer.writeUInt32LE(16, 16);
    buffer.writeUInt16LE(1, 20);
    buffer.writeUInt16LE(1, 22);
    buffer.writeUInt32LE(sampleRate, 24);
    buffer.writeUInt32LE(sampleRate * 2, 28);
    buffer.writeUInt16LE(2, 32);
    buffer.writeUInt16LE(16, 34);
    buffer.write('data', 36);
    buffer.writeUInt32LE(numSamples * 2, 40);
    const notes = [440, 554.37, 659.25, 880];
    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const note = notes[Math.floor(t) % notes.length];
      const env = Math.sin(Math.PI * (t % 1)) * 0.25;
      const sample = Math.round(Math.sin(2 * Math.PI * note * t) * env * 32767);
      buffer.writeInt16LE(sample, 44 + i * 2);
    }
    fs.writeFileSync(sampleWavPath, buffer);
  }
  const wavSize = fs.statSync(sampleWavPath).size;
  db.prepare(
    `INSERT INTO recordings (room_id, room_title, title, recorded_by_id, recorded_by_name, resolution, duration_seconds, video_url, video_size, audio_url, audio_size, share_token, is_public, views) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    r1,
    'کلاس جامع امنیت سایبری و شبکه',
    'جلسه صوتی نمونه — مرور مباحث امنیت سایبری (برای ضبط ویدیوی 720p وارد اتاق شوید)',
    adminId,
    'نوید صادقی',
    '720p / Audio',
    4,
    '',
    0,
    `/uploads/recordings/${sampleWavName}`,
    wavSize,
    'demo-cyber-audio',
    1,
    24
  );

  // Social Groups
  const insertGroup = db.prepare(
    `INSERT INTO social_groups (name, description, icon, created_by, members_count) VALUES (?, ?, ?, ?, ?)`
  );
  const g1 = Number(insertGroup.run('گروه دوره امنیت سایبری', 'تبادل نظر، پرسش و پاسخ و اشتراک منابع آموزشی کلاس امنیت سایبری', '🛡️', adminId, 42).lastInsertRowid);
  const g2 = Number(insertGroup.run('انجمن خوشنویسی و چلیپانویسی', 'ارسال سرمشق‌ها، نقد و بررسی خطوط و هماهنگی آزمون انجمن', '✒️', teacherId, 28).lastInsertRowid);
  const g3 = Number(insertGroup.run('تیم فنی و زیرساخت نویدکلاس', 'اطلاعیه‌های داخلی سازمان، برنامه‌ریزی وبینارها و پیگیری تسک‌ها', '⚡', adminId, 15).lastInsertRowid);

  // Posts
  const insertPost = db.prepare(
    `INSERT INTO social_posts (group_id, author_id, author_name, author_role, author_color, content, is_pinned, likes_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const p1 = Number(insertPost.run(g1, adminId, 'نوید صادقی', 'admin', '#06b6d4', 'سلام به همه شرکت‌کنندگان عزیز! 🎉 اسلایدهای جلسه اول امنیت سایبری در مرکز فایل‌های اتاق آپلود شد. لطفاً پیش از جلسه بعدی آزمون ارزیابی پایه را هم شرکت کنید.', 1, 12).lastInsertRowid);
  insertPost.run(g1, studentId, 'علی رضایی', 'student', '#10b981', 'ممنون استاد! بخش تفاوت هکر کلاه سفید و خاکستری و تحلیل ایمیل فیشینگ فوق‌العاده کاربردی بود. آیا لینک ضبط جلسه امروز هم قرار می‌گیره؟', 0, 5);
  insertPost.run(g2, teacherId, 'استاد سارا احمدی', 'operator', '#8b5cf6', 'هنرجویان گرامی، سرمشق چلیپای شماره ۹ بارگذاری شد. پس از ارسال عکس تمرین، فایل و توضیحات تصحیح خط برای شما ارسال خواهد شد.', 1, 9);
  insertPost.run(g3, adminId, 'نوید صادقی', 'admin', '#06b6d4', 'یادآوری: برای رویدادهای با ظرفیت بالاتر از ۱۰۰۰ کاربر، حداقل ۲۴ ساعت قبل از شروع لینک و زمان رویداد را در بخش پشتیبانی ثبت کنید.', 1, 7);

  db.prepare(`INSERT INTO social_comments (post_id, author_id, author_name, content) VALUES (?, ?, ?, ?)`).run(
    p1,
    teacherId,
    'استاد سارا احمدی',
    'تست میکروفون و وبکم اتاق ۱۰ دقیقه قبل از شروع کلاس باز خواهد بود.'
  );

  // Courses (LMS inspired by learning.fanotech.ir)
  const insertCourse = db.prepare(
    `INSERT INTO courses (title, subtitle, description, instructor_id, instructor_name, category, price, cover_gradient, room_id, group_id, has_assignments, certificate_enabled, students_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const c1 = Number(insertCourse.run(
    'دوره جامع امنیت سایبری و شبکه‌های نوین',
    'از مفاهیم پایه تا تحلیل تهدیدات، فیشینگ و دفاع سایبری',
    'در این دوره به‌صورت عملی و تعاملی در اتاق‌های زنده با مفاهیم هک اخلاقی، مهندسی معکوس، امنیت VoIP، دیوار آتش، رمزنگاری و شناسایی حملات فیشینگ آشنا می‌شوید.',
    adminId,
    'نوید صادقی',
    'امنیت و شبکه',
    0,
    'from-cyan-600 via-sky-700 to-slate-900',
    r1,
    g1,
    1,
    1,
    42
  ).lastInsertRowid);

  const c2 = Number(insertCourse.run(
    'دوره عالی چلیپانویسی نستعلیق (با تصحیح خط)',
    '۱۶ سرمشق تخصصی همراه با ارسال تکلیف و بازخورد ویدیویی مدرس',
    'در این دوره هنرجو دو بیت را در قالب زیبای چلیپا اجرا می‌کند. برای هر درس سرمشق ارسال شده، هنرجو تکلیف خود را آپلود می‌کند و پس از بررسی کامل توسط مدرس، بازخورد و نکات اصلاحی دریافت می‌نماید.',
    teacherId,
    'استاد سارا احمدی',
    'هنر و خوشنویسی',
    1200000,
    'from-violet-600 via-purple-800 to-slate-900',
    r4,
    g2,
    1,
    1,
    28
  ).lastInsertRowid);

  const c3 = Number(insertCourse.run(
    'دوره عملی توسعه وب‌اپلیکیشن‌های Real-Time',
    'ساخت سیستم‌های چت، وایت‌برد و کنفرانس با WebRTC و Socket.IO',
    'آموزش گام‌به‌گام طراحی و پیاده‌سازی سامانه‌های ارتباطی پایدار تحت وب بدون نیاز به نصب نرم‌افزار جانبی.',
    teacherId,
    'استاد سارا احمدی',
    'برنامه‌نویسی',
    1850000,
    'from-emerald-600 via-teal-800 to-slate-900',
    r2,
    g3,
    1,
    1,
    35
  ).lastInsertRowid);

  const insertLesson = db.prepare(
    `INSERT INTO course_lessons (course_id, lesson_number, title, content, assignment_prompt, duration_label) VALUES (?, ?, ?, ?, ?, ?)`
  );
  insertLesson.run(c1, 1, 'تعاریف پایه و رده‌بندی هکرها', 'بررسی تاریخچه هک در آزمایشگاه MIT و تفاوت کلاه سفید، سیاه و خاکستری.', 'یک گزارش کوتاه از تفاوت تست نفوذ قانونی و نفوذ غیرمجاز ارسال کنید.', '۴۵ دقیقه');
  insertLesson.run(c1, 2, 'کراکرها و مهندسی معکوس', 'آشنایی با دیباگرها، زبان اسمبلی و مخاطرات نرم‌افزارهای کرک‌شده.', '۳ ریسک امنیتی استفاده از نرم‌افزارهای کرک‌شده را نام ببرید.', '۵۰ دقیقه');
  insertLesson.run(c1, 3, 'تحلیل ایمیل‌های فیشینگ و دفاع سایبری', 'شناسایی دامنه‌های جعلی (Homograph)، فایروال و احراز هویت چندعاملی.', 'یک نمونه ایمیل مشکوک را تحلیل کرده و شاخص‌های خطر آن را مشخص کنید.', '۶۰ دقیقه');

  const lCh1 = Number(insertLesson.run(c2, 1, 'چلیپای شماره ۱ — اصول سطربندی و ترکیب', 'آشنایی با نسبت‌های طلایی در چلیپا، فاصله سطور و کشیده‌های متوازن.', 'تصویر تمرین چلیپای شماره ۱ را با نور مناسب آپلود کنید تا تصحیح شود.', '۳۰ دقیقه').lastInsertRowid);
  insertLesson.run(c2, 2, 'چلیپای شماره ۲ — هماهنگی کشیده‌ها', 'اجرای کشیده معکوس و حفظ ریتم بصری در دو بیت.', 'فایل تمرین خود را پس از ۳ بار مشق نظری بارگذاری کنید.', '۳۰ دقیقه');
  insertLesson.run(c2, 3, 'اجرای ترکیب نهایی و آمادگی آزمون', 'چیدمان نهایی اثر جهت شرکت در آزمون انجمن خوشنویسان.', 'اثر نهایی خود را جهت تایید و دریافت بازخورد ارسال کنید.', '۴۵ دقیقه');

  insertLesson.run(c3, 1, 'آشنایی با WebSocket و Socket.IO', 'مدیریت اتاق‌ها، رویدادهای زنده و همگام‌سازی وضعیت کاربران.', 'یک اتاق چت ساده با رویداد typing پیاده‌سازی کنید.', '۵۵ دقیقه');
  insertLesson.run(c3, 2, 'سیگنالینگ WebRTC و اشتراک تصویر', 'تبادل SDP Offer/Answer و کاندیداهای ICE و مدیریت پهنای باند.', 'معماری اتصال دو کلاینت را به‌صورت نمودار ارسال کنید.', '۶۵ دقیقه');

  db.prepare(`INSERT INTO course_enrollments (course_id, user_id, paid_amount) VALUES (?, ?, ?)`).run(c1, studentId, 0);
  db.prepare(`INSERT INTO course_enrollments (course_id, user_id, paid_amount) VALUES (?, ?, ?)`).run(c2, studentId, 1200000);
  db.prepare(
    `INSERT INTO course_submissions (course_id, lesson_id, user_id, user_name, note, feedback_text, grade, status, reviewed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
  ).run(c2, lCh1, studentId, 'علی رضایی', 'تمرین اول با قلم ۲ میلی‌متر روی کاغذ گلاسه نوشته شد.', 'آفرین علی جان! تناسب سطر اول بسیار عالی است. در سطر سوم شیب کشیده را کمی ملایم‌تر اجرا کن و دوباره ارسال نما.', '۱۸ از ۲۰', 'reviewed');

  // Exams
  const insertExam = db.prepare(
    `INSERT INTO exams (title, description, creator_id, room_id, course_id, duration_minutes, pass_score, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const e1 = Number(insertExam.run('آزمون جامع امنیت سایبری و شبکه', 'ارزیابی تسلط بر مفاهیم هکرها، کراکرها، فریکینگ، فیشینگ و دفاع سایبری', adminId, r1, c1, 15, 60, 'published').lastInsertRowid);
  const e2 = Number(insertExam.run('آزمون آشنایی با کلاس آنلاین و وبینار', 'ارزیابی سریع اپراتورهای برگزاری جلسات و ضبط ابری', teacherId, r2, null, 10, 50, 'published').lastInsertRowid);

  const insertQ = db.prepare(
    `INSERT INTO exam_questions (exam_id, q_type, prompt, options_json, correct_answer, points, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  insertQ.run(e1, 'mcq', 'کدام گروه از هکرها آزمون‌های نفوذپذیری را با مجوز رسمی سازمان انجام می‌دهند؟', JSON.stringify(['هکرهای کلاه سیاه', 'هکرهای کلاه سفید', 'اسکریپت کیدی‌ها', 'فریکرها']), '1', 5, 1);
  insertQ.run(e1, 'mcq', 'ابزار اصلی کراکرها برای تحلیل کدهای باینری و دور زدن قفل نرم‌افزار چیست؟', JSON.stringify(['دیباگرها و زبان اسمبلی', 'سوئیچ مخابراتی', 'جعبه‌های رنگی', 'اسکنر پورت']), '0', 5, 2);
  insertQ.run(e1, 'tf', 'در حملات فیشینگ، ایجاد حس اضطرار مصنوعی (مثل مسدود شدن حساب ظرف ۲۴ ساعت) یکی از شاخص‌های رایج خطر است.', JSON.stringify(['صحیح', 'غلط']), '0', 4, 3);
  insertQ.run(e1, 'essay', 'تفاوت کلیدی بین احراز هویت دوعاملی (2FA) و رمز عبور ساده را در دو خط توضیح دهید.', '[]', '', 6, 4);

  insertQ.run(e2, 'mcq', 'در سرویس‌های آموزشی ماهانه و روزانه، حداکثر چند ویدیوی همزمان در هر اتاق فعال می‌شود؟', JSON.stringify(['۲ ویدیو', '۴ ویدیو', '۸ ویدیو', '۱ ویدیو']), '1', 5, 1);
  insertQ.run(e2, 'tf', 'کاربران ثبت‌نام‌شده در اتاق که آنلاین نیستند از ظرفیت پلن کسر می‌شوند.', JSON.stringify(['صحیح', 'غلط']), '1', 5, 2);
  insertQ.run(e2, 'mcq', 'ویدیوهای ضبط ابری با چه کیفیتی روی سرور ذخیره می‌شوند؟', JSON.stringify(['360p', '480p', '720p', '240p']), '2', 5, 3);

  // Sample attempt
  db.prepare(
    `INSERT INTO exam_attempts (exam_id, user_id, user_name, answers_json, essay_scores_json, auto_score, manual_score, total_score, max_score, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(e1, studentId, 'علی رضایی', JSON.stringify({ '1': '1', '2': '0', '3': '0', '4': 'احراز هویت دوعاملی علاوه بر رمز عبور به یک کد یک‌بارمصرف یا کلید امنیتی نیاز دارد و امنیت حساب را چند برابر می‌کند.' }), JSON.stringify({ '4': 6 }), 14, 6, 20, 20, 'graded');

  // Kanban Tasks
  const insertTask = db.prepare(
    `INSERT INTO tasks (title, description, status, priority, assignee_name, tags_json, checklist_json, due_date, creator_id, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertTask.run('آماده‌سازی اسلایدهای جلسه دوم امنیت', 'افزودن مثال‌های واقعی تحلیل ایمیل فیشینگ و نمودار دیوار آتش', 'todo', 'high', 'نوید صادقی', JSON.stringify(['محتوا', 'کلاس آنلاین']), JSON.stringify([{ text: 'طراحی اسلاید فیشینگ', done: true }, { text: 'بررسی فایل PDF نهایی', done: false }]), '۱۴۰۵/۰۹/۲۰', adminId, 1);
  insertTask.run('هماهنگی وبینار ۱۲۰۰ نفره دانشگاه', 'اطلاع‌رسانی ۲۴ ساعت قبل به تیم فنی جهت تخصیص منابع اختصاصی', 'todo', 'urgent', 'استاد سارا احمدی', JSON.stringify(['وبینار', 'زیرساخت']), JSON.stringify([{ text: 'ثبت تیکت زمان رویداد', done: false }]), '۱۴۰۵/۰۹/۲۲', adminId, 2);
  insertTask.run('تصحیح تمرین‌های چلیپای شماره ۹', 'بررسی فایل‌های ارسالی هنرجویان و ثبت بازخورد اصلاحی', 'in_progress', 'medium', 'استاد سارا احمدی', JSON.stringify(['دوره', 'آموزش']), JSON.stringify([{ text: 'بررسی گروه اول', done: true }, { text: 'ارسال نکات نهایی', done: false }]), '۱۴۰۵/۰۹/۱۹', teacherId, 1);
  insertTask.run('تنظیم رکورد DNS دامنه اختصاصی', 'اتصال class.navidorg.ir و تایید صدور گواهی SSL', 'in_progress', 'high', 'نوید صادقی', JSON.stringify(['سازمانی', 'White-Label']), JSON.stringify([{ text: 'افزودن رکورد CNAME', done: true }, { text: 'تایید SSL', done: false }]), '۱۴۰۵/۰۹/۲۱', adminId, 2);
  insertTask.run('بازبینی سوالات آزمون پایان‌ترم', 'چک کردن بارم‌بندی سوالات تشریحی و زمان آزمون', 'review', 'medium', 'نوید صادقی', JSON.stringify(['آزمون']), JSON.stringify([{ text: 'تست تایمر آزمون', done: true }]), '۱۴۰۵/۰۹/۱۸', adminId, 1);
  insertTask.run('باز کردن پورت‌های فایروال شبکه داخلی', 'هماهنگی با واحد شبکه برای پورت‌های UDP/TCP 10000-20000', 'done', 'high', 'نوید صادقی', JSON.stringify(['شبکه', 'امنیت']), JSON.stringify([{ text: 'تست ارتباط WebRTC', done: true }]), '۱۴۰۵/۰۹/۱۴', adminId, 1);
  insertTask.run('فعال‌سازی کد تخفیف ویژه ترم پاییز', 'ساخت کد NAVID20 با ۲۰ درصد تخفیف برای ثبت‌نام دوره‌ها و سرویس‌ها', 'done', 'low', 'استاد سارا احمدی', JSON.stringify(['مالی']), JSON.stringify([]), '۱۴۰۵/۰۹/۱۲', adminId, 2);

  // Coupons
  const insertCoupon = db.prepare(
    `INSERT INTO coupons (code, discount_type, discount_value, max_uses, used_count, applies_to, active, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertCoupon.run('NAVID20', 'percent', 20, 200, 14, 'all', 1, '2027-06-01');
  insertCoupon.run('WELCOME10', 'percent', 10, 500, 41, 'all', 1, '2027-12-31');
  insertCoupon.run('CLASS50', 'fixed', 50000, 100, 6, 'courses', 1, '2027-03-21');

  // Invoices
  const insertInv = db.prepare(
    `INSERT INTO invoices (invoice_number, user_id, buyer_name, buyer_email, buyer_org, items_json, subtotal, discount_amount, coupon_code, tax_amount, total_amount, tracking_code, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertInv.run(
    'INV-1405-1001',
    adminId,
    'نوید صادقی',
    'admin@navidclass.ir',
    'آکادمی فناوری نوید',
    JSON.stringify([{ title: 'ماهانه ۱۰۰ کاربره (سه ماهه - ۵٪ تخفیف)', qty: 1, price: 7980000 }, { title: 'بسته ضبط ابری ۶۰ ساعته', qty: 1, price: 920000 }]),
    8900000,
    0,
    '',
    890000,
    9790000,
    'NC-84920144',
    'paid'
  );
  insertInv.run(
    'INV-1405-1002',
    adminId,
    'نوید صادقی',
    'admin@navidclass.ir',
    'آکادمی فناوری نوید',
    JSON.stringify([{ title: 'پکیج کامل برندینگ سازمانی (دامنه + iFrame + White-Label)', qty: 1, price: 1590000 }]),
    1590000,
    159000,
    'WELCOME10',
    143100,
    1574100,
    'NC-84920518',
    'paid'
  );

  // Enterprise seed
  db.prepare(`INSERT INTO custom_domains (domain, status, ssl_status, txt_record) VALUES (?, ?, ?, ?)`).run(
    'class.navidorg.ir',
    'active',
    'issued',
    'navidclass-verify=9f31c8b2a04d'
  );
  db.prepare(`INSERT INTO api_keys (name, key_value, scopes) VALUES (?, ?, ?)`).run(
    'اتصال سامانه LMS داخلی',
    `nc_live_${crypto.randomBytes(16).toString('hex')}`,
    'rooms:read,rooms:write,recordings:read,exams:read'
  );
  db.prepare(`INSERT INTO ip_whitelist_requests (org_name, contact_name, ip_ranges, status) VALUES (?, ?, ?, ?)`).run(
    'آکادمی فناوری نوید',
    'نوید صادقی',
    '185.120.44.0/24\n91.98.12.14/32',
    'approved'
  );

  // Tickets
  const t1 = Number(db.prepare(
    `INSERT INTO support_tickets (ticket_number, user_id, sender_name, sender_email, category, subject, priority, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('TK-4021', adminId, 'نوید صادقی', 'admin@navidclass.ir', 'large_event', 'اطلاع‌رسانی برگزاری وبینار ۱۵۰۰ کاربره هفته آینده', 'high', 'answered').lastInsertRowid);
  db.prepare(`INSERT INTO ticket_messages (ticket_id, sender_name, is_staff, message) VALUES (?, ?, ?, ?)`).run(
    t1,
    'نوید صادقی',
    0,
    'سلام، قصد داریم چهارشنبه آینده ساعت ۱۷ یک وبینار با حدود ۱۲۰۰ تا ۱۵۰۰ کاربر همزمان روی لینک web-webinar برگزار کنیم. لطفاً منابع را بررسی فرمایید.'
  );
  db.prepare(`INSERT INTO ticket_messages (ticket_id, sender_name, is_staff, message) VALUES (?, ?, ?, ?)`).run(
    t1,
    'تیم مهندسی پشتیبانی نویدکلاس',
    1,
    'سلام و وقت بخیر. درخواست شما ثبت شد و نودهای کمکی برای تاریخ اعلام‌شده رزرو گردید. ضبط ابری 720p نیز روی اتاق فعال است.'
  );
}
