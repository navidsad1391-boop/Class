import { Router } from 'express';
import { db } from '../db.ts';
import { requireApiKey } from '../auth.ts';
import { getLiveStats } from '../socket.ts';

const router = Router();
router.use(requireApiKey);

router.get('/status', (_req, res) => {
  const org = db
    .prepare('SELECT brand_name, plan_name, max_concurrent_users, max_rooms, recording_quota_hours, recording_used_seconds FROM org_settings WHERE id = 1')
    .get();
  res.json({ ok: true, timestamp: new Date().toISOString(), live: getLiveStats(), organization: org });
});

router.get('/rooms', (_req, res) => {
  const rooms = db
    .prepare('SELECT id, slug, title, room_type, max_cameras, allow_guest, recording_enabled, status, created_at FROM rooms ORDER BY id DESC')
    .all();
  res.json({ ok: true, count: rooms.length, rooms });
});

router.post('/rooms', (req, res) => {
  const { title, room_type, max_cameras } = req.body || {};
  if (!title) {
    res.status(400).json({ error: 'title is required' });
    return;
  }
  const slug = `api-${Date.now().toString(36)}`;
  const admin = db.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).get() as { id: number };
  const rType = ['class', 'webinar', 'video_conference'].includes(room_type) ? room_type : 'class';
  const id = Number(
    db
      .prepare('INSERT INTO rooms (slug, title, room_type, owner_id, max_cameras) VALUES (?, ?, ?, ?, ?)')
      .run(slug, String(title).trim(), rType, admin?.id || 1, Math.min(50, Math.max(1, Number(max_cameras) || 4))).lastInsertRowid
  );
  res.status(201).json({ ok: true, room: db.prepare('SELECT id, slug, title, room_type, max_cameras FROM rooms WHERE id = ?').get(id) });
});

router.get('/recordings', (_req, res) => {
  const rows = db
    .prepare('SELECT id, room_title, title, resolution, duration_seconds, video_url, audio_url, share_token, is_public, created_at FROM recordings ORDER BY id DESC')
    .all();
  res.json({ ok: true, count: rows.length, recordings: rows });
});

router.get('/exams', (_req, res) => {
  const rows = db.prepare('SELECT id, title, duration_minutes, pass_score, status, created_at FROM exams ORDER BY id DESC').all();
  res.json({ ok: true, count: rows.length, exams: rows });
});

export default router;
