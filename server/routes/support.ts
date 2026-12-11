import { Router } from 'express';
import crypto from 'node:crypto';
import { db } from '../db.ts';
import { optionalAuth, requireAuth, requirePermission, readAuthUser, signSupportToken, type AuthedRequest } from '../auth.ts';
import { hasPermission } from '../../src/utils/permissions.ts';

const router = Router();
router.use(optionalAuth);
const receiptHash = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
function ticket(id: number) {
  const row = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(id) as Record<string, any> | undefined;
  if (!row) return null;
  const { receipt, ...clean } = row;
  return { ...clean, messages: db.prepare('SELECT * FROM ticket_messages WHERE ticket_id = ? ORDER BY id').all(id) };
}
function canRead(req: AuthedRequest, row: Record<string, any>) {
  return hasPermission(req.user, 'support_view') || (req.user && row.user_id === req.user.id) || (!row.user_id && req.headers['x-support-receipt'] && row.receipt === receiptHash(String(req.headers['x-support-receipt'])));
}
router.get('/tickets', (req: AuthedRequest, res) => {
  if (!req.user && !req.headers['x-support-receipt']) { res.status(401).json({ error: 'ابتدا وارد شوید یا رسید پیام را ارائه کنید.' }); return; }
  const rows = db.prepare('SELECT * FROM support_tickets ORDER BY id DESC').all() as Array<Record<string, any>>;
  const visible = rows.filter((row) => req.headers['x-support-receipt'] ? row.receipt === receiptHash(String(req.headers['x-support-receipt'])) && canRead(req,row) : canRead(req,row));
  res.json({ tickets: visible.map((row) => ticket(Number(row.id))), leads: hasPermission(req.user, 'support_view') ? db.prepare('SELECT * FROM contact_leads ORDER BY id DESC').all() : [] });
});
router.post('/tickets', (req: AuthedRequest, res) => {
  const message = String(req.body?.message || '').trim();
  const name = String(req.body?.sender_name || req.user?.name || '').trim();
  if (!message || message.length > 10000 || !name || name.length > 150) { res.status(400).json({ error: 'نام و نام خانوادگی و پیام (حداکثر ۱۰۰۰۰ کاراکتر) الزامی است.' }); return; }
  const receipt = crypto.randomBytes(32).toString('hex');
  const number = `TK-${crypto.randomBytes(10).toString('hex').toUpperCase()}`;
  db.exec('BEGIN IMMEDIATE');
  try {
    const id = Number(db.prepare("INSERT INTO support_tickets (ticket_number,user_id,sender_name,sender_email,subject,category,priority,receipt) VALUES (?,?,?,?,?,'technical','normal',?)").run(number, req.user?.id || null, name, req.user?.email || String(req.body?.sender_email || '').slice(0,200), String(req.body?.subject || 'درخواست پشتیبانی').slice(0,200), receiptHash(receipt)).lastInsertRowid);
    db.prepare('INSERT INTO ticket_messages (ticket_id,sender_name,is_staff,message) VALUES (?,?,0,?)').run(id,name,message);
    db.exec('COMMIT');
    res.status(201).json({ ticket: ticket(id), receipt, storage: 'server' });
  } catch (error) { db.exec('ROLLBACK'); throw error; }
});
router.post('/tickets/:id/reply', (req: AuthedRequest, res) => {
  const row = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(Number(req.params.id)) as Record<string, any> | undefined;
  if (!row || !canRead(req,row)) { res.status(403).json({ error: 'دسترسی به این پیام مجاز نیست.' }); return; }
  const message = String(req.body?.message || '').trim();
  if (!message || message.length > 10000) { res.status(400).json({ error: 'متن پاسخ نامعتبر است.' }); return; }
  const staff = hasPermission(req.user,'support_view');
  db.prepare('INSERT INTO ticket_messages (ticket_id,sender_name,is_staff,message) VALUES (?,?,?,?)').run(row.id,req.user?.name || row.sender_name,staff ? 1 : 0,message);
  db.prepare("UPDATE support_tickets SET status = ?, updated_at = datetime('now') WHERE id = ?").run(staff ? 'answered' : 'open',row.id);
  if (staff) db.prepare('INSERT INTO audit_log (actor_id,target_id,action) VALUES (?,?,?)').run(req.user!.id,row.user_id,`support:reply ticket:${row.id}`);
  res.json({ ticket: ticket(Number(row.id)) });
});
router.patch('/tickets/:id/status', requirePermission('support_view'), (req, res) => {
  const status = String(req.body?.status || 'closed');
  if (!['open','answered','closed'].includes(status)) { res.status(400).json({ error: 'وضعیت نامعتبر است.' }); return; }
  db.prepare("UPDATE support_tickets SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status,Number(req.params.id));
  res.json({ ok: true });
});
router.post('/tickets/:id/access', requirePermission('support_access'), (req: AuthedRequest, res) => {
  if (!hasPermission(req.user,'support_view')) { res.status(403).json({ error: 'مجوز مشاهده پشتیبانی لازم است.' }); return; }
  const row = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(Number(req.params.id));
  const target = row?.user_id ? readAuthUser(Number(row.user_id)) : null;
  if (!target || ['creator','admin'].includes(target.role)) { res.status(403).json({ error: 'این پیام حساب قابل ورود پشتیبانی ندارد.' }); return; }
  const id = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO support_sessions (id,actor_id,target_id,expires_at) VALUES (?,?,?,?)').run(id,req.user!.id,target.id,Date.now()+900000);
  db.prepare('INSERT INTO audit_log (actor_id,target_id,action) VALUES (?,?,?)').run(req.user!.id,target.id,`support:access ticket:${row!.id}`);
  res.json({ token: signSupportToken(target,id), user: target, expires_in: 900 });
});
router.post('/end-access', requirePermission('support_access'), (req: AuthedRequest, res) => {
  // Revocation is by actor, never by a user-supplied actor ID.
  db.prepare('UPDATE support_sessions SET revoked = 1 WHERE actor_id = ?').run(req.user!.id);
  res.json({ ok: true });
});

router.post('/contact', (req, res) => {
  const { name, organization, phone, email, estimated_users, message } = req.body || {};
  if (!name || !phone || !message) {
    res.status(400).json({ error: 'نام، شماره تماس و شرح درخواست الزامی است.' });
    return;
  }
  const id = Number(
    db
      .prepare(
        `INSERT INTO contact_leads (name, organization, phone, email, estimated_users, message) VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        String(name).trim(),
        String(organization || '').trim(),
        String(phone).trim(),
        String(email || '').trim(),
        String(estimated_users || '').trim(),
        String(message).trim()
      ).lastInsertRowid
  );
  res.status(201).json({ ok: true, id });
});


export default router;
