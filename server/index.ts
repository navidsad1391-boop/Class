import express from 'express';
import { rateLimit } from './rateLimit.ts';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import cors from 'cors';
import { Server as SocketIOServer } from 'socket.io';

import { initDatabase, db, UPLOADS_DIR } from './db.ts';
import { setupSocketIO, getLiveStats, flushAttendanceQueue } from './socket.ts';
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
import platformRoutes from './routes/platform.ts';
import schoolRoutes from './routes/schools.ts';
import { hasPermission } from '../src/utils/permissions.ts';
import { optionalAuth, requirePermission, type AuthedRequest } from './auth.ts';
import publicApiRoutes from './routes/publicApi.ts';

initDatabase();

const app = express();
const server = http.createServer(app);
// HTTP connection tuning is not a tested concurrent-user capacity guarantee.
server.keepAliveTimeout = 75_000;
server.headersTimeout = 76_000;
server.maxConnections = 12_000;

const allowedOrigins = new Set((process.env.NOVARA_ALLOWED_ORIGINS || '').split(',').map(v=>v.trim()).filter(Boolean));
const corsOrigin = (origin: string | undefined, done: (error: Error | null, allowed?: boolean) => void) => {
  done(null, !origin || allowedOrigins.has(origin) || (process.env.NODE_ENV !== 'production' && allowedOrigins.size === 0));
};
const io = new SocketIOServer(server, {
  cors: { origin: corsOrigin, credentials: true },
  maxHttpBufferSize: 10 * 1024 * 1024,
  // Tolerate transient latency; validate heartbeat/media behavior on the deployment network.
  pingInterval: 30_000,
  pingTimeout: 65_000,
  connectTimeout: 30_000,
  // Avoid redundant compression of already encoded media chunks.
  perMessageDeflate: false,
  httpCompression: false,
});

setupSocketIO(io);

app.use(cors({ origin: corsOrigin, credentials: true }));
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true }));
app.disable('x-powered-by');
if (process.env.NOVARA_TRUST_PROXY === '1') app.set('trust proxy', 'loopback');

// Per-IP, single-process guard; the reverse proxy should also enforce request/upload limits.
app.post(['/api/auth/login', '/api/auth/register', '/api/rooms/:slug/teacher-login'], rateLimit(60, 15 * 60 * 1000));
app.post(['/api/support/tickets', '/api/support/contact'], rateLimit(30, 60 * 1000));

// Allow iframe embedding for /embed/* and preview hosts + explicitly allow screen-capture/camera/mic permission prompts
app.use((_req, res, next) => {
  res.removeHeader('X-Frame-Options');
  res.setHeader('Permissions-Policy', 'camera=*, microphone=*, display-capture=*, fullscreen=*');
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
app.get('/api/overview', requirePermission('monitor'), (_req, res) => {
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

// Lightweight event-loop lag tracker (samples every 2s with negligible overhead)
let lastLoopTick = Date.now();
let eventLoopLagMs = 0;
const loopLagTimer = setInterval(() => {
  const now = Date.now();
  eventLoopLagMs = Math.max(0, now - lastLoopTick - 2000);
  lastLoopTick = now;
}, 2000);
if (typeof loopLagTimer.unref === 'function') loopLagTimer.unref();

app.get('/api/health', (_req, res) => {
  const mem = process.memoryUsage();
  const org = db
    .prepare('SELECT max_concurrent_users, max_rooms, plan_id FROM org_settings WHERE id = 1')
    .get() as { max_concurrent_users: number; max_rooms: number; plan_id: string } | undefined;
  res.json({
    ok: true,
    service: 'novara',
    region: process.env.SERVER_REGION || 'global',
    uptimeSec: Math.round(process.uptime()),
    eventLoopLagMs,
    memoryMb: {
      rss: Math.round(mem.rss / 1024 / 1024),
      heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
    },
    capacity: org
      ? { maxConcurrentUsers: org.max_concurrent_users, maxRooms: org.max_rooms, planId: org.plan_id }
      : { maxConcurrentUsers: 5000, maxRooms: 5000, planId: 'edu-monthly-5000' },
    live: getLiveStats(),
  });
});

// Dynamic global ICE/TURN configuration endpoint (supports self-hosted coturn / Cloudflare / Twilio / Metered via env vars)
app.get('/api/ice', (_req, res) => {
  const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [];
  if (process.env.CUSTOM_ICE_JSON) {
    try {
      const parsed = JSON.parse(process.env.CUSTOM_ICE_JSON);
      if (Array.isArray(parsed)) iceServers.push(...parsed);
    } catch {
      // ignore malformed env json
    }
  }
  if (process.env.CUSTOM_TURN_URL) {
    const urls = process.env.CUSTOM_TURN_URL.split(',').map((u) => u.trim()).filter(Boolean);
    if (urls.length > 0) {
      iceServers.push({
        urls,
        ...(process.env.CUSTOM_TURN_USER ? { username: process.env.CUSTOM_TURN_USER } : {}),
        ...(process.env.CUSTOM_TURN_CRED ? { credential: process.env.CUSTOM_TURN_CRED } : {}),
      });
    }
  }
  res.json({ ok: true, region: process.env.SERVER_REGION || 'global', iceServers });
});

app.use('/api', optionalAuth, (req: AuthedRequest, res, next) => {
  const path = req.path;
  if (path === '/overview' && !hasPermission(req.user, 'monitor')) { res.status(403).json({ error: 'مجوز مشاهده آمار سامانه ندارید.' }); return; }
  if ((path === '/rooms' || path === '/rooms/quick-create' || /^\/rooms\/\d+(?:\/members(?:\/\d+)?)?$/.test(path)) && req.method !== 'GET' && !hasPermission(req.user, 'rooms_manage')) { res.status(403).json({ error: 'مجوز مدیریت کلاس‌ها ندارید.' }); return; }
  if (path.startsWith('/enterprise/') && req.method !== 'GET' && !hasPermission(req.user,'billing_manage')) { res.status(403).json({ error: 'مجوز تغییر تنظیمات سامانه ندارید.' }); return; }
  if (path === '/auth/users' && !hasPermission(req.user, 'schools_manage') && !hasPermission(req.user, 'rooms_manage')) { res.status(403).json({ error: 'مجوز مشاهده حساب‌ها ندارید.' }); return; }

  if (req.user?.support_actor_id && req.method !== 'GET') {
    if (req.path !== '/auth/me' || req.method !== 'PUT') { res.status(403).json({ error: 'نشست پشتیبانی فقط برای اصلاح مشخصات حساب مجاز است.' }); return; }
    db.prepare('INSERT INTO audit_log (actor_id,target_id,action) VALUES (?,?,?)').run(req.user.support_actor_id,req.user.id,`support:profile ${req.method} ${req.path}`);
  }
  next();
});
app.use('/api', (req, res, next) => {
  if (/^\/(schools|school-classes|users|packages|admin\/schools)(\/|$)/.test(req.path)) schoolRoutes(req, res, next);
  else next();
});
app.use('/api/platform', platformRoutes);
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

app.use('/api', (_req, res) => res.status(404).json({ error: 'مسیر API یافت نشد.' }));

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
server.listen(PORT, process.env.NOVARA_BIND_HOST || '0.0.0.0', () => {
  console.log(`🚀 NOVARA server listening on http://0.0.0.0:${PORT}`);
});

function handleGracefulShutdown() {
  try {
    flushAttendanceQueue();
  } catch {
    // ignore
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2500).unref();
}
process.once('SIGTERM', handleGracefulShutdown);
process.once('SIGINT', handleGracefulShutdown);
