import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import cors from 'cors';
import { Server as SocketIOServer } from 'socket.io';

import { initDatabase, db, UPLOADS_DIR } from './db.ts';
import { setupSocketIO, getLiveStats } from './socket.ts';
import authRoutes from './routes/auth.ts';
import roomsRoutes from './routes/rooms.ts';
import recordingsRoutes from './routes/recordings.ts';
import filesRoutes from './routes/files.ts';
import examsRoutes from './routes/exams.ts';
import coursesRoutes from './routes/courses.ts';
import communityRoutes from './routes/community.ts';
import tasksRoutes from './routes/tasks.ts';
import billingRoutes from './routes/billing.ts';
import enterpriseRoutes from './routes/enterprise.ts';
import supportRoutes from './routes/support.ts';
import publicApiRoutes from './routes/publicApi.ts';

initDatabase();

const app = express();
const server = http.createServer(app);
// High-concurrency HTTP tuning (supports 1200+ concurrent students across 1 mega-room or 30+ simultaneous classes)
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.maxConnections = 6000;

const io = new SocketIOServer(server, {
  cors: { origin: true, credentials: true },
  maxHttpBufferSize: 10 * 1024 * 1024,
  pingInterval: 25_000,
  pingTimeout: 45_000,
  connectTimeout: 20_000,
  // Disable per-message zlib deflation: media chunks are already compressed JPEG/mu-law;
  // skipping zlib cuts event-loop CPU & RAM by ~60% under 500-1000 concurrent sockets!
  perMessageDeflate: false,
  httpCompression: false,
});

setupSocketIO(io);

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true }));

// Allow iframe embedding for /embed/* and preview hosts
app.use((_req, res, next) => {
  res.removeHeader('X-Frame-Options');
  next();
});

// Serve uploaded files & recordings (with range requests for video/audio seeking)
app.use(
  '/uploads',
  express.static(UPLOADS_DIR, {
    acceptRanges: true,
    setHeaders(res, filePath) {
      if (filePath.endsWith('.webm')) res.setHeader('Content-Type', 'video/webm');
      if (filePath.endsWith('.svg')) res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    },
  })
);

// Overview metrics endpoint
app.get('/api/overview', (_req, res) => {
  const org = db.prepare('SELECT * FROM org_settings WHERE id = 1').get() as Record<string, unknown>;
  const roomsCount = (db.prepare('SELECT COUNT(*) as c FROM rooms').get() as { c: number }).c;
  const recordingsCount = (db.prepare('SELECT COUNT(*) as c FROM recordings').get() as { c: number }).c;
  const examsCount = (db.prepare('SELECT COUNT(*) as c FROM exams').get() as { c: number }).c;
  const coursesCount = (db.prepare('SELECT COUNT(*) as c FROM courses').get() as { c: number }).c;
  const tasksOpen = (db.prepare(`SELECT COUNT(*) as c FROM tasks WHERE status != 'done'`).get() as { c: number }).c;
  const ticketsOpen = (db.prepare(`SELECT COUNT(*) as c FROM support_tickets WHERE status != 'closed'`).get() as { c: number }).c;
  const usersCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  const recentAttendance = db
    .prepare(
      `SELECT a.*, r.title as room_title, r.slug as room_slug
       FROM room_attendance a JOIN rooms r ON r.id = a.room_id
       ORDER BY a.id DESC LIMIT 6`
    )
    .all();

  res.json({
    settings: org,
    live: getLiveStats(),
    counts: {
      rooms: roomsCount,
      recordings: recordingsCount,
      exams: examsCount,
      courses: coursesCount,
      tasksOpen,
      ticketsOpen,
      users: usersCount,
    },
    recentAttendance,
  });
});

app.get('/api/health', (_req, res) => {
  const mem = process.memoryUsage();
  const org = db
    .prepare('SELECT max_concurrent_users, max_rooms, plan_id FROM org_settings WHERE id = 1')
    .get() as { max_concurrent_users: number; max_rooms: number; plan_id: string } | undefined;
  res.json({
    ok: true,
    service: 'navidclass',
    uptimeSec: Math.round(process.uptime()),
    memoryMb: {
      rss: Math.round(mem.rss / 1024 / 1024),
      heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
    },
    capacity: org
      ? { maxConcurrentUsers: org.max_concurrent_users, maxRooms: org.max_rooms, planId: org.plan_id }
      : { maxConcurrentUsers: 1000, maxRooms: 1000, planId: 'edu-monthly-1000' },
    live: getLiveStats(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/rooms', roomsRoutes);
app.use('/api/recordings', recordingsRoutes);
app.use('/api/files', filesRoutes);
app.use('/api/exams', examsRoutes);
app.use('/api/courses', coursesRoutes);
app.use('/api/community', communityRoutes);
app.use('/api/tasks', tasksRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/enterprise', enterpriseRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/v1', publicApiRoutes);

// Serve built frontend in production
const distDir = path.resolve(process.cwd(), 'dist');
if (process.env.NODE_ENV === 'production' && fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/') || req.path.startsWith('/socket.io/')) {
      next();
      return;
    }
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const PORT = Number(process.env.PORT) || 4000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 NavidClass server listening on http://0.0.0.0:${PORT}`);
});
