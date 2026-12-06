import { Router } from 'express';
import { db } from '../db.ts';
import { optionalAuth, requireAuth, type AuthedRequest } from '../auth.ts';

const router = Router();

router.get('/tickets', requireAuth, (_req, res) => {
  const tickets = db.prepare('SELECT * FROM support_tickets ORDER BY id DESC').all() as Array<Record<string, unknown>>;
  const enriched = tickets.map((t) => ({
    ...t,
    messages: db.prepare('SELECT * FROM ticket_messages WHERE ticket_id = ? ORDER BY id ASC').all(Number(t.id)),
  }));
  const leads = db.prepare('SELECT * FROM contact_leads ORDER BY id DESC').all();
  res.json({ tickets: enriched, leads });
});

router.post('/tickets', optionalAuth, (req: AuthedRequest, res) => {
  const { subject, message, category, priority, sender_name, sender_email } = req.body || {};
  if (!message || !String(message).trim()) {
    res.status(400).json({ error: 'متن پیام الزامی است.' });
    return;
  }
  const num = `TK-${Math.floor(4100 + Math.random() * 5800)}`;
  const name = String(sender_name || req.user?.name || 'کاربر سایت').trim();
  const email = String(sender_email || req.user?.email || 'guest@navidclass.ir').trim();
  const cat = ['technical', 'billing', 'large_event', 'enterprise', 'live_chat'].includes(category) ? category : 'technical';
  const pr = ['low', 'normal', 'high', 'urgent'].includes(priority) ? priority : 'normal';
  const subj = String(subject || (cat === 'live_chat' ? 'گفتگوی آنلاین پشتیبانی' : 'درخواست پشتیبانی')).trim();

  const id = Number(
    db
      .prepare(
        `INSERT INTO support_tickets (ticket_number, user_id, sender_name, sender_email, category, subject, priority, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'open')`
      )
      .run(num, req.user?.id || null, name, email, cat, subj, pr).lastInsertRowid
  );
  db.prepare('INSERT INTO ticket_messages (ticket_id, sender_name, is_staff, message) VALUES (?, ?, 0, ?)').run(
    id,
    name,
    String(message).trim()
  );

  // Instant helpful auto-acknowledgement for live chat widget
  if (cat === 'live_chat') {
    db.prepare('INSERT INTO ticket_messages (ticket_id, sender_name, is_staff, message) VALUES (?, ?, 1, ?)').run(
      id,
      'پشتیبانی آنلاین',
      `سلام ${name} عزیز! پیام شما با شماره پیگیری ${num} در پنل پشتیبانی ثبت شد. کارشناسان ما در ساعات اداری (شنبه تا چهارشنبه ۸ تا ۱۷) پاسخگوی شما هستند.`
    );
  }

  const ticket = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(id) as Record<string, unknown>;
  const messages = db.prepare('SELECT * FROM ticket_messages WHERE ticket_id = ? ORDER BY id ASC').all(id);
  res.status(201).json({ ticket: { ...ticket, messages } });
});

router.post('/tickets/:id/reply', requireAuth, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const message = String(req.body?.message || '').trim();
  if (!message) {
    res.status(400).json({ error: 'متن پاسخ الزامی است.' });
    return;
  }
  const isStaff = req.user!.role === 'admin' || req.user!.role === 'operator' ? 1 : 0;
  db.prepare('INSERT INTO ticket_messages (ticket_id, sender_name, is_staff, message) VALUES (?, ?, ?, ?)').run(
    id,
    isStaff ? `${req.user!.name} (پشتیبانی)` : req.user!.name,
    isStaff,
    message
  );
  db.prepare(`UPDATE support_tickets SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(
    isStaff ? 'answered' : 'open',
    id
  );
  const ticket = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(id) as Record<string, unknown>;
  const messages = db.prepare('SELECT * FROM ticket_messages WHERE ticket_id = ? ORDER BY id ASC').all(id);
  res.status(201).json({ ticket: { ...ticket, messages } });
});

router.patch('/tickets/:id/status', requireAuth, (req, res) => {
  const st = ['open', 'answered', 'closed'].includes(req.body?.status) ? req.body.status : 'closed';
  db.prepare(`UPDATE support_tickets SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(st, Number(req.params.id));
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
