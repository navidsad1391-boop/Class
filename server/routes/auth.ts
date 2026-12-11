import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db.ts';
import { readAuthUser, requireAuth, signToken, type AuthedRequest } from '../auth.ts';

const router = Router();
const COLORS = ['#06b6d4', '#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899', '#14b8a6'];

function rejectLockedEdition(
  req: { headers: Record<string, unknown> },
  res: { status: (c: number) => { json: (b: unknown) => void } }
): boolean {
  const ed = String(req.headers['x-novara-edition'] || '').toLowerCase();
  if (ed === 'teacher' || ed === 'student') {
    res.status(403).json({
      error:
        ed === 'student'
          ? 'ثبت‌نام و ورود حساب کاربری در نسخه دانش‌آموز غیرفعال است.'
          : 'ثبت‌نام و ورود حساب کاربری در نسخه مدرس قفل است. فقط از طریق کد کلاس و رمز اختصاصی وارد شوید.',
    });
    return true;
  }
  return false;
}

router.post('/register', (req, res) => {
  if (rejectLockedEdition(req, res)) return;
  const { name, email, phone, password, role } = req.body || {};
  if (!name || !email || !password || String(password).length < 4) {
    res.status(400).json({ error: 'نام، ایمیل و رمز عبور (حداقل ۴ کاراکتر) الزامی است.' });
    return;
  }
  const cleanEmail = String(email).trim().toLowerCase();
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
  if (exists) {
    res.status(409).json({ error: 'این ایمیل قبلاً ثبت شده است.' });
    return;
  }
  const allowedRole = role === 'operator' ? 'operator' : 'student';
  const hash = bcrypt.hashSync(String(password), 10);
  const color = COLORS[Math.floor(Math.random() * COLORS.length)];
  const id = Number(
    db
      .prepare('INSERT INTO users (name, email, phone, password_hash, role, avatar_color) VALUES (?, ?, ?, ?, ?, ?)')
      .run(String(name).trim(), cleanEmail, String(phone || '').trim(), hash, allowedRole, color).lastInsertRowid
  );
  const user = { id, name: String(name).trim(), email: cleanEmail, phone: String(phone || '').trim(), role: allowedRole, avatar_color: color };
  const token = signToken(user);
  res.status(201).json({ token, user });
});

router.post('/login', (req, res) => {
  if (rejectLockedEdition(req, res)) return;
  const { email, username, password } = req.body || {};
  const identifier = String(email ?? username ?? '').trim().toLowerCase();
  if (!identifier || !password) {
    res.status(400).json({ error: 'نام کاربری (یا ایمیل) و رمز عبور را وارد کنید.' });
    return;
  }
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
  let row = db
    .prepare('SELECT id, name, email, phone, password_hash, role, avatar_color, bio FROM users WHERE lower(email) = ?')
    .get(identifier) as UserRow | undefined;

  // Also support short username (part before '@' in email, e.g. "admin", "teacher", "student")
  if (!row && !identifier.includes('@')) {
    const matches = db
      .prepare(
        `SELECT id, name, email, phone, password_hash, role, avatar_color, bio
         FROM users WHERE lower(substr(email, 1, instr(email, '@') - 1)) = ?`
      )
      .all(identifier) as UserRow[];
    if (matches.length === 1) {
      row = matches[0];
    }
  }

  if (!row || !readAuthUser(row.id) || !bcrypt.compareSync(String(password), row.password_hash)) {
    res.status(401).json({ error: 'نام کاربری / ایمیل یا رمز عبور نادرست است.' });
    return;
  }
  const token = signToken(row);
  db.prepare('INSERT INTO audit_log (actor_id,target_id,action) VALUES (?,?,?)').run(row.id,row.id,'auth:login');
  const user = { ...row, ...readAuthUser(row.id) } as any; delete user.password_hash;
  res.json({ token, user });
});

router.get('/me', requireAuth, (req: AuthedRequest, res) => {
  const user = db
    .prepare('SELECT id, name, email, phone, role, avatar_color, bio, created_at FROM users WHERE id = ?')
    .get(req.user!.id);
  res.json({ user: { ...user as object, ...req.user } });
});

router.put('/me', requireAuth, (req: AuthedRequest, res) => {
  const { name, phone, bio } = req.body || {};
  if (['role','permissions','email','password','disabled'].some((key) => req.body?.[key] !== undefined)) { res.status(403).json({ error: 'تغییر نقش، رمز یا مجوز از این مسیر مجاز نیست.' }); return; }
  db.prepare('UPDATE users SET name = ?, phone = ?, bio = ? WHERE id = ?').run(
    String(name || req.user!.name).trim(),
    String(phone || '').trim(),
    String(bio || '').trim(),
    req.user!.id
  );
  const user = db
    .prepare('SELECT id, name, email, phone, role, avatar_color, bio, created_at FROM users WHERE id = ?')
    .get(req.user!.id);
  res.json({ user: { ...user as object, ...req.user } });
});

router.get('/users', requireAuth, (_req, res) => {
  const users = db.prepare('SELECT id, name, email, role, avatar_color, created_at FROM users ORDER BY id ASC').all();
  res.json({ users });
});

export default router;
