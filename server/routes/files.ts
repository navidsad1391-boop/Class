import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import mammoth from 'mammoth';
import { db, FILES_DIR } from '../db.ts';
import { optionalAuth, requireAuth, type AuthedRequest } from '../auth.ts';

const router = Router();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, FILES_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().slice(0, 10) || '.bin';
    cb(null, `f-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
  },
});

const upload = multer({ storage, limits: { fileSize: 100 * 1024 * 1024 } });

function detectCategory(mime: string, name: string) {
  const ext = path.extname(name).toLowerCase();
  if (mime === 'application/pdf' || ext === '.pdf') return 'pdf';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (['.ppt', '.pptx', '.key', '.svg'].includes(ext)) return 'slide';
  if (['.doc', '.docx', '.rtf', '.odt'].includes(ext)) return 'word';
  return 'document';
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function sanitizeDocxHtml(html: string): string {
  return html
    .replace(/<(script|iframe|object|embed|style|form)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '$1="#"');
}

function paginateHtml(html: string, maxCharsPerPage = 1900): string[] {
  const blocks = html.match(/<(p|h[1-6]|table|ul|ol|blockquote|pre|div)[^>]*>[\s\S]*?<\/\1>/gi);
  if (!blocks || blocks.length === 0) {
    return html.trim() ? [html] : ['<p>این سند متنی ندارد.</p>'];
  }
  const pages: string[] = [];
  let buf = '';
  let plainLen = 0;
  for (const b of blocks) {
    const textLen = b.replace(/<[^>]+>/g, '').trim().length;
    const isMajorHeading = /^<h[12]\b/i.test(b) && plainLen > 450;
    if ((plainLen + textLen > maxCharsPerPage && buf) || isMajorHeading) {
      pages.push(buf);
      buf = '';
      plainLen = 0;
    }
    buf += b;
    plainLen += Math.max(textLen, b.includes('<img') ? 600 : 40);
  }
  if (buf) pages.push(buf);
  return pages.length ? pages : ['<p>این سند متنی ندارد.</p>'];
}

router.get('/preview', optionalAuth, async (req, res) => {
  try {
    const rawUrl = String(req.query.url || '');
    if (!rawUrl.startsWith('/uploads/files/')) {
      res.status(400).json({ error: 'آدرس فایل نامعتبر است.' });
      return;
    }
    const safeBase = path.basename(rawUrl.split('?')[0]);
    const fullPath = path.join(FILES_DIR, safeBase);
    if (!fullPath.startsWith(FILES_DIR) || !fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'فایل یافت نشد.' });
      return;
    }
    const ext = path.extname(safeBase).toLowerCase();

    if (ext === '.docx') {
      const result = await mammoth.convertToHtml({ path: fullPath });
      const clean = sanitizeDocxHtml(result.value || '');
      const pages = paginateHtml(clean);
      res.json({ type: 'docx', pages, totalPages: pages.length });
      return;
    }

    if (ext === '.doc') {
      res.json({
        type: 'unsupported_doc',
        pages: [],
        totalPages: 1,
        message: 'فرمت قدیمی .doc به‌طور مستقیم در مرورگر رندر نمی‌شود. لطفاً در Word با فرمت .docx یا PDF ذخیره و آپلود کنید (کاربران همچنان می‌توانند فایل را دانلود کنند).',
      });
      return;
    }

    if (['.txt', '.md', '.csv', '.json', '.log'].includes(ext)) {
      const raw = fs.readFileSync(fullPath, 'utf8');
      const lines = raw.split(/\r?\n/);
      const perPage = 32;
      const pages: string[] = [];
      for (let i = 0; i < lines.length; i += perPage) {
        const chunk = escapeHtml(lines.slice(i, i + perPage).join('\n'));
        pages.push(`<pre class="whitespace-pre-wrap leading-7 font-sans text-sm">${chunk}</pre>`);
      }
      res.json({ type: 'text', pages: pages.length ? pages : ['<p>فایل خالی است.</p>'], totalPages: Math.max(1, pages.length) });
      return;
    }

    res.status(400).json({ error: 'پیش‌نمایش متنی برای این نوع فایل پشتیبانی نمی‌شود.' });
  } catch (err) {
    res.status(500).json({ error: 'خطا در پردازش سند: ' + (err as Error).message });
  }
});

router.get('/', optionalAuth, (req, res) => {
  const roomId = req.query.room_id ? Number(req.query.room_id) : null;
  const rows = roomId
    ? db
        .prepare(
          `SELECT f.*, u.name as uploader_name FROM uploaded_files f LEFT JOIN users u ON u.id = f.uploader_id
           WHERE f.room_id = ? OR f.room_id IS NULL ORDER BY f.id DESC`
        )
        .all(roomId)
    : db
        .prepare(
          `SELECT f.*, u.name as uploader_name FROM uploaded_files f LEFT JOIN users u ON u.id = f.uploader_id ORDER BY f.id DESC`
        )
        .all();
  res.json({ files: rows });
});

router.post('/upload', optionalAuth, upload.single('file'), (req: AuthedRequest, res) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'فایلی انتخاب نشده است.' });
    return;
  }
  const origName = Buffer.from(file.originalname, 'latin1').toString('utf8');
  const safeOrig = origName.includes('\uFFFD') ? file.originalname : origName;
  const category = detectCategory(file.mimetype, safeOrig);
  const url = `/uploads/files/${file.filename}`;
  const roomId = req.body.room_id ? Number(req.body.room_id) : null;

  const id = Number(
    db
      .prepare(
        `INSERT INTO uploaded_files (uploader_id, room_id, original_name, stored_name, mime_type, size_bytes, category, url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(req.user?.id || null, roomId, safeOrig, file.filename, file.mimetype, file.size, category, url).lastInsertRowid
  );
  const created = db.prepare('SELECT * FROM uploaded_files WHERE id = ?').get(id);
  res.status(201).json({ file: created });
});

router.delete('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT stored_name FROM uploaded_files WHERE id = ?').get(id) as { stored_name: string } | undefined;
  if (row) {
    const p = path.join(FILES_DIR, path.basename(row.stored_name));
    if (fs.existsSync(p)) fs.unlinkSync(p);
    db.prepare('DELETE FROM uploaded_files WHERE id = ?').run(id);
  }
  res.json({ ok: true });
});

export default router;
