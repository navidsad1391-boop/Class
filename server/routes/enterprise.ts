import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, LOGOS_DIR, FILES_DIR } from '../db.ts';
import { requireAuth, requireStaff } from '../auth.ts';

const router = Router();

const logoUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, LOGOS_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase() || '.png';
      cb(null, `logo-${Date.now()}${ext}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const letterUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, FILES_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase() || '.pdf';
      cb(null, `ip-letter-${Date.now()}${ext}`);
    },
  }),
  limits: { fileSize: 20 * 1024 * 1024 },
});

// Public white-label branding endpoint
router.get('/branding', (_req, res) => {
  const s = db.prepare('SELECT * FROM org_settings WHERE id = 1').get();
  res.json({ settings: s });
});

router.put('/branding', requireStaff, (req, res) => {
  const s = db.prepare('SELECT * FROM org_settings WHERE id = 1').get() as Record<string, unknown>;
  const {
    brand_name,
    brand_en,
    tagline,
    logo_url,
    accent_color,
    secondary_color,
    support_phone_1,
    support_phone_2,
    support_hours,
    support_email,
    company_name,
    company_national_id,
    company_address,
  } = req.body || {};

  db.prepare(
    `UPDATE org_settings SET
      brand_name = ?, brand_en = ?, tagline = ?, logo_url = ?,
      accent_color = ?, secondary_color = ?,
      support_phone_1 = ?, support_phone_2 = ?, support_hours = ?, support_email = ?,
      company_name = ?, company_national_id = ?, company_address = ?,
      updated_at = datetime('now')
     WHERE id = 1`
  ).run(
    brand_name !== undefined ? String(brand_name).trim() || 'نویدکلاس' : String(s.brand_name ?? 'نویدکلاس'),
    brand_en !== undefined ? String(brand_en).trim() || 'NavidClass' : String(s.brand_en ?? 'NavidClass'),
    tagline !== undefined ? String(tagline).trim() : String(s.tagline ?? ''),
    logo_url !== undefined ? String(logo_url).trim() : String(s.logo_url ?? ''),
    accent_color !== undefined ? String(accent_color).trim() : String(s.accent_color ?? '#06b6d4'),
    secondary_color !== undefined ? String(secondary_color).trim() : String(s.secondary_color ?? '#3b82f6'),
    support_phone_1 !== undefined ? String(support_phone_1).trim() : String(s.support_phone_1 ?? ''),
    support_phone_2 !== undefined ? String(support_phone_2).trim() : String(s.support_phone_2 ?? ''),
    support_hours !== undefined ? String(support_hours).trim() : String(s.support_hours ?? ''),
    support_email !== undefined ? String(support_email).trim() : String(s.support_email ?? ''),
    company_name !== undefined ? String(company_name).trim() : String(s.company_name ?? ''),
    company_national_id !== undefined ? String(company_national_id).trim() : String(s.company_national_id ?? ''),
    company_address !== undefined ? String(company_address).trim() : String(s.company_address ?? '')
  );
  res.json({ settings: db.prepare('SELECT * FROM org_settings WHERE id = 1').get() });
});

router.post('/branding/logo', requireStaff, logoUpload.single('logo'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'فایل لوگو انتخاب نشده است.' });
    return;
  }
  const url = `/uploads/logos/${req.file.filename}`;
  db.prepare(`UPDATE org_settings SET logo_url = ?, updated_at = datetime('now') WHERE id = 1`).run(url);
  res.json({ logo_url: url, settings: db.prepare('SELECT * FROM org_settings WHERE id = 1').get() });
});

// Custom domains
router.get('/domains', requireAuth, (_req, res) => {
  res.json({ domains: db.prepare('SELECT * FROM custom_domains ORDER BY id DESC').all() });
});

router.post('/domains', requireStaff, (req, res) => {
  const domain = String(req.body?.domain || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
  if (!domain || !domain.includes('.')) {
    res.status(400).json({ error: 'دامنه معتبر وارد کنید (مثلاً class.company.ir).' });
    return;
  }
  const dup = db.prepare('SELECT id FROM custom_domains WHERE domain = ?').get(domain);
  if (dup) {
    res.status(409).json({ error: 'این دامنه قبلاً ثبت شده است.' });
    return;
  }
  const txt = `navidclass-verify=${crypto.randomBytes(6).toString('hex')}`;
  const id = Number(
    db.prepare('INSERT INTO custom_domains (domain, txt_record) VALUES (?, ?)').run(domain, txt).lastInsertRowid
  );
  res.status(201).json({ domain: db.prepare('SELECT * FROM custom_domains WHERE id = ?').get(id) });
});

router.post('/domains/:id/verify', requireStaff, (req, res) => {
  const id = Number(req.params.id);
  db.prepare(`UPDATE custom_domains SET status = 'active', ssl_status = 'issued' WHERE id = ?`).run(id);
  res.json({ domain: db.prepare('SELECT * FROM custom_domains WHERE id = ?').get(id) });
});

router.delete('/domains/:id', requireStaff, (req, res) => {
  db.prepare('DELETE FROM custom_domains WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// Private API keys
router.get('/api-keys', requireAuth, (_req, res) => {
  res.json({ keys: db.prepare('SELECT * FROM api_keys ORDER BY id DESC').all() });
});

router.post('/api-keys', requireStaff, (req, res) => {
  const name = String(req.body?.name || '').trim() || 'کلید API جدید';
  const scopes = String(req.body?.scopes || 'rooms:read,rooms:write,recordings:read,exams:read');
  const keyVal = `nc_live_${crypto.randomBytes(18).toString('hex')}`;
  const id = Number(db.prepare('INSERT INTO api_keys (name, key_value, scopes) VALUES (?, ?, ?)').run(name, keyVal, scopes).lastInsertRowid);
  res.status(201).json({ key: db.prepare('SELECT * FROM api_keys WHERE id = ?').get(id) });
});

router.patch('/api-keys/:id/toggle', requireStaff, (req, res) => {
  const id = Number(req.params.id);
  db.prepare('UPDATE api_keys SET active = CASE WHEN active = 1 THEN 0 ELSE 1 END WHERE id = ?').run(id);
  res.json({ key: db.prepare('SELECT * FROM api_keys WHERE id = ?').get(id) });
});

router.delete('/api-keys/:id', requireStaff, (req, res) => {
  db.prepare('DELETE FROM api_keys WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// Official IP Whitelist & Firewall requests (UDP/TCP 10000-20000)
router.get('/ip-requests', requireAuth, (_req, res) => {
  res.json({ requests: db.prepare('SELECT * FROM ip_whitelist_requests ORDER BY id DESC').all() });
});

router.post('/ip-requests', requireAuth, letterUpload.single('letter'), (req, res) => {
  const { org_name, contact_name, ip_ranges } = req.body || {};
  if (!org_name || !ip_ranges) {
    res.status(400).json({ error: 'نام سازمان و رنج IP الزامی است.' });
    return;
  }
  const file = req.file;
  const origName = file ? Buffer.from(file.originalname, 'latin1').toString('utf8') : '';
  const id = Number(
    db
      .prepare(
        `INSERT INTO ip_whitelist_requests (org_name, contact_name, ip_ranges, letter_pdf_url, letter_pdf_name)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        String(org_name).trim(),
        String(contact_name || '').trim(),
        String(ip_ranges).trim(),
        file ? `/uploads/files/${file.filename}` : '',
        origName
      ).lastInsertRowid
  );
  res.status(201).json({ request: db.prepare('SELECT * FROM ip_whitelist_requests WHERE id = ?').get(id) });
});

router.patch('/ip-requests/:id/approve', requireStaff, (req, res) => {
  const id = Number(req.params.id);
  db.prepare(`UPDATE ip_whitelist_requests SET status = 'approved' WHERE id = ?`).run(id);
  res.json({ request: db.prepare('SELECT * FROM ip_whitelist_requests WHERE id = ?').get(id) });
});

export default router;
