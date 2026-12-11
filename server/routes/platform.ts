import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db } from '../db.ts';
import { requireAuth, requirePermission, readAuthUser, type AuthedRequest } from '../auth.ts';
import { cleanPermissions } from '../../src/utils/permissions.ts';
import { getLiveStats } from '../socket.ts';

const router = Router();
router.use(requireAuth);
router.get('/monitor', requirePermission('monitor'), (_req, res) => {
  const live = getLiveStats();
  const rooms = db.prepare('SELECT id,slug,title,school_id,school_name,max_students,status FROM rooms WHERE deleted=0 ORDER BY school_name,title').all();
  const schools = db.prepare('SELECT * FROM schools WHERE deleted=0 ORDER BY id').all();
  res.json({ mode: 'server', schools: schools.map(s => ({...s, rooms: rooms.filter(r => r.school_id === s.id).map(r => ({...r, online_students: live.perRoom[String(r.slug)]?.students || 0}))})), rooms: rooms.map((row) => ({ ...row, online_students: live.perRoom[String(row.slug)]?.students || 0 })) });
});
router.get('/audit', requirePermission('support_access'), (_req, res) => res.json({ audit: db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT 200').all() }));
router.use('/admins', (req: AuthedRequest, res, next) => {
  if (req.user?.role !== 'creator') { res.status(403).json({ error: 'فقط سازنده می‌تواند ادمین‌ها را مدیریت کند.' }); return; }
  next();
});
router.get('/admins', (_req, res) => {
  const rows = db.prepare("SELECT id FROM users WHERE role = 'admin' AND disabled = 0").all();
  res.json({ admins: rows.map((row) => readAuthUser(Number(row.id))) });
});
router.post('/admins', (req: AuthedRequest, res) => {
  const name = String(req.body?.name || '').trim(); const login = String(req.body?.login || '').trim().toLowerCase(); const password = String(req.body?.password || '');
  if (!name || login.length < 3 || password.length < 8) { res.status(400).json({ error: 'نام، نام کاربری حداقل ۳ و رمز حداقل ۸ کاراکتر لازم است.' }); return; }
  if (db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(login)) { res.status(409).json({ error: 'نام کاربری تکراری است.' }); return; }
  const id = Number(db.prepare("INSERT INTO users (name,email,password_hash,role,permissions) VALUES (?,?,?,'admin',?)").run(name, login, bcrypt.hashSync(password, 12), JSON.stringify(cleanPermissions(req.body?.permissions))).lastInsertRowid);
  db.prepare('INSERT INTO audit_log (actor_id,target_id,action) VALUES (?,?,?)').run(req.user!.id, id, 'admin:create');
  res.status(201).json({ admin: readAuthUser(id) });
});
router.put('/admins/:id', (req: AuthedRequest, res) => {
  const user = readAuthUser(Number(req.params.id));
  if (user?.role !== 'admin') { res.status(404).json({ error: 'ادمین یافت نشد.' }); return; }
  const password = String(req.body?.password || '');
  if (password && password.length < 8) { res.status(400).json({ error: 'رمز حداقل ۸ کاراکتر لازم است.' }); return; }
  if (req.body?.permissions !== undefined) db.prepare('UPDATE users SET permissions = ? WHERE id = ?').run(JSON.stringify(cleanPermissions(req.body.permissions)), user.id);
  if (req.body?.name && String(req.body.name).trim()) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(String(req.body.name).trim(), user.id);
  if (password) db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 12), user.id);
  db.prepare('UPDATE support_sessions SET revoked = 1 WHERE actor_id = ?').run(user.id);
  db.prepare('INSERT INTO audit_log (actor_id,target_id,action) VALUES (?,?,?)').run(req.user!.id, user.id, 'admin:update');
  res.json({ admin: readAuthUser(user.id) });
});
router.delete('/admins/:id', (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const user = readAuthUser(id);
  if (user?.role !== 'admin') { res.status(404).json({ error: 'ادمین یافت نشد.' }); return; }
  db.prepare('UPDATE users SET disabled = 1 WHERE id = ?').run(id);
  db.prepare('UPDATE support_sessions SET revoked = 1 WHERE actor_id = ?').run(id);
  db.prepare('INSERT INTO audit_log (actor_id,target_id,action) VALUES (?,?,?)').run(req.user!.id, id, 'admin:disable');
  res.json({ ok: true });
});
export default router;
