import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { db, RECORDINGS_DIR } from '../db.ts';
import { requireAuth, verifyRoomTeacherToken, verifyToken, type AuthedRequest } from '../auth.ts';

const router = Router();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, RECORDINGS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || (file.fieldname === 'audio' ? '.webm' : '.webm');
    cb(null, `rec-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
  },
});

const upload = multer({ storage, limits: { fileSize: 250 * 1024 * 1024 } });

router.get('/', requireAuth, (_req, res) => {
  const recordings = db.prepare('SELECT * FROM recordings ORDER BY id DESC').all();
  const org = db
    .prepare('SELECT recording_quota_hours, recording_used_seconds FROM org_settings WHERE id = 1')
    .get();
  res.json({ recordings, quota: org });
});

// Public shared recording route
router.get('/share/:token', (req, res) => {
  const rec = db
    .prepare('SELECT * FROM recordings WHERE share_token = ? AND is_public = 1')
    .get(String(req.params.token)) as Record<string, unknown> | undefined;
  if (!rec) {
    res.status(404).json({ error: 'فایل ضبط‌شده یافت نشد یا دسترسی عمومی آن بسته شده است.' });
    return;
  }
  db.prepare('UPDATE recordings SET views = views + 1 WHERE id = ?').run(Number(rec.id));
  res.json({ recording: { ...rec, views: Number(rec.views) + 1 } });
});

// Upload real cloud recording (720p video + optional separate audio track)
// Accepts either a platform user token OR a dedicated per-room teacher token for that room!
router.post(
  '/upload',
  upload.fields([
    { name: 'video', maxCount: 1 },
    { name: 'audio', maxCount: 1 },
  ]),
  (req: AuthedRequest, res) => {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const { room_id, room_title, title, duration_seconds, resolution } = req.body || {};
    const parsedRoomId = room_id ? Number(room_id) : undefined;
    const authUser = bearer ? verifyToken(bearer) : null;
    const roomTeacher = !authUser && bearer ? verifyRoomTeacherToken(bearer, parsedRoomId) : null;
    if (!authUser && !roomTeacher) {
      res.status(401).json({ error: 'فقط مدرس یا مدیر واردشده می‌تواند ضبط ابری ذخیره کند.' });
      return;
    }

    const files = (req.files || {}) as { video?: Express.Multer.File[]; audio?: Express.Multer.File[] };
    const videoFile = files.video?.[0];
    const audioFile = files.audio?.[0];
    if (!videoFile && !audioFile) {
      res.status(400).json({ error: 'هیچ فایل ویدیویی یا صوتی ارسال نشده است.' });
      return;
    }

    const dur = Math.max(1, Number(duration_seconds) || 1);
    const shareToken = crypto.randomBytes(8).toString('hex');

    const id = Number(
      db
        .prepare(
          `INSERT INTO recordings (room_id, room_title, title, recorded_by_id, recorded_by_name, resolution, duration_seconds, video_url, video_size, audio_url, audio_size, share_token, is_public)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
        )
        .run(
          parsedRoomId ?? null,
          String(room_title || 'اتاق کلاس آنلاین'),
          String(title || `ضبط ابری — ${new Date().toLocaleDateString('fa-IR')}`),
          authUser?.id ?? null,
          authUser?.name ?? roomTeacher!.name,
          String(resolution || '720p'),
          dur,
          videoFile ? `/uploads/recordings/${videoFile.filename}` : '',
          videoFile ? videoFile.size : 0,
          audioFile ? `/uploads/recordings/${audioFile.filename}` : '',
          audioFile ? audioFile.size : 0,
          shareToken
        ).lastInsertRowid
    );

    db.prepare('UPDATE org_settings SET recording_used_seconds = recording_used_seconds + ? WHERE id = 1').run(dur);
    const recording = db.prepare('SELECT * FROM recordings WHERE id = ?').get(id);
    res.status(201).json({ recording });
  }
);

router.patch('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const { title, is_public } = req.body || {};
  const existing = db.prepare('SELECT * FROM recordings WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'ضبط یافت نشد.' });
    return;
  }
  db.prepare('UPDATE recordings SET title = ?, is_public = ? WHERE id = ?').run(
    title !== undefined ? String(title).trim() : String(existing.title ?? ''),
    is_public !== undefined ? (is_public ? 1 : 0) : Number(existing.is_public ?? 0),
    id
  );
  res.json({ recording: db.prepare('SELECT * FROM recordings WHERE id = ?').get(id) });
});

router.delete('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const rec = db.prepare('SELECT * FROM recordings WHERE id = ?').get(id) as
    | { video_url: string; audio_url: string; duration_seconds: number }
    | undefined;
  if (rec) {
    for (const u of [rec.video_url, rec.audio_url]) {
      if (u && u.startsWith('/uploads/recordings/')) {
        const p = path.join(RECORDINGS_DIR, path.basename(u));
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
    }
    db.prepare('DELETE FROM recordings WHERE id = ?').run(id);
  }
  res.json({ ok: true });
});

export default router;
