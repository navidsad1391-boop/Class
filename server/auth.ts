import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { hasPermission, cleanPermissions } from '../src/utils/permissions.ts';
import type { AdminPermission } from '../src/utils/permissions.ts';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { db, DATA_DIR } from './db.ts';

const keyPath = path.join(DATA_DIR, '.jwt-secret');
if (!process.env.JWT_SECRET && !fs.existsSync(keyPath)) fs.writeFileSync(keyPath, crypto.randomBytes(48).toString('hex'), { mode: 0o600, flag: 'wx' });
const JWT_SECRET = process.env.JWT_SECRET || fs.readFileSync(keyPath, 'utf8').trim();

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: 'admin' | 'operator' | 'student' | 'creator' | 'school_manager';
  permissions?: AdminPermission[];
  disabled?: boolean;
  support_actor_id?: number;
  support_session_id?: string;
  avatar_color: string;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
}

export interface RoomTeacherClaims {
  roomHost: true;
  roomId: number;
  slug: string;
  name: string;
  username: string;
}

export function signToken(user: { id: number; email: string; role: string }) {
  return jwt.sign({ uid: user.id, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
}

export function signRoomTeacherToken(payload: { roomId: number; slug: string; name: string; username: string }) {
  return jwt.sign(
    {
      roomHost: true,
      roomId: payload.roomId,
      slug: payload.slug,
      name: payload.name,
      username: payload.username,
    },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

export function verifyRoomTeacherToken(token: string, expectedRoomId?: number): RoomTeacherClaims | null {
  try {
    const p = jwt.verify(token, JWT_SECRET) as Partial<RoomTeacherClaims>;
    if (p.roomHost !== true || !p.roomId || !p.slug || !p.username) return null;
    if (expectedRoomId !== undefined && Number(p.roomId) !== Number(expectedRoomId)) return null;
    return {
      roomHost: true,
      roomId: Number(p.roomId),
      slug: String(p.slug),
      name: String(p.name || p.username),
      username: String(p.username),
    };
  } catch {
    return null;
  }
}

export function verifyToken(token: string): AuthUser | null {
  try {
    const payload = jwt.verify(token, JWT_SECRET) as { uid?: number; sid?: string };
    if (!payload.uid) return null;
    const row = db
      .prepare('SELECT id, name, email, role, avatar_color, permissions, disabled FROM users WHERE id = ?')
      .get(payload.uid) as AuthUser | undefined;
    if (!row || row.disabled) return null;
    row.permissions = cleanPermissions(JSON.parse(String(row.permissions || '[]')));
    if (payload.sid) {
      const session = db.prepare('SELECT * FROM support_sessions WHERE id = ? AND revoked = 0 AND expires_at > ?').get(payload.sid, Date.now()) as { actor_id: number; target_id: number } | undefined;
      if (!session || session.target_id !== row.id || ['admin', 'creator'].includes(row.role)) return null;
      const actor = readAuthUser(session.actor_id);
      if (!hasPermission(actor, 'support_access')) return null;
      row.support_actor_id = session.actor_id; row.support_session_id = payload.sid;
    }
    return row;
  } catch {
    return null;
  }
}

export function readAuthUser(id: number): AuthUser | null {
  const user = db.prepare('SELECT id,name,email,role,avatar_color,permissions,disabled FROM users WHERE id = ?').get(id) as (Omit<AuthUser, 'permissions'> & { permissions: string }) | undefined;
  if (!user || user.disabled) return null;
  return { ...user, permissions: cleanPermissions(JSON.parse(user.permissions || '[]')), disabled: Boolean(user.disabled) };
}
export function signSupportToken(user: AuthUser, session: string) {
  return jwt.sign({ uid: user.id, sid: session }, JWT_SECRET, { expiresIn: '15m' });
}
export function requirePermission(permission: AdminPermission) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => requireAuth(req, res, () => {
    if (!hasPermission(req.user, permission)) { res.status(403).json({ error: 'مجوز این عملیات را ندارید.' }); return; }
    next();
  });
}

function extractToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) return header.slice(7);
  if (typeof req.query.token === 'string' && req.query.token) return req.query.token;
  return null;
}

export function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const token = extractToken(req);
  if (token) {
    const user = verifyToken(token);
    if (user) req.user = user;
  }
  next();
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractToken(req);
  if (!token) {
    res.status(401).json({ error: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' });
    return;
  }
  const user = verifyToken(token);
  if (!user) {
    res.status(401).json({ error: 'نشست کاربری معتبر نیست یا منقضی شده است.' });
    return;
  }
  req.user = user;
  next();
}

export function requireStaff(req: AuthedRequest, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    if (req.user?.role !== 'creator' && req.user?.role !== 'operator' && !hasPermission(req.user, 'rooms_manage')) {
      res.status(403).json({ error: 'این بخش فقط برای مدیران و مدرسان/اپراتورها قابل دسترسی است.' });
      return;
    }
    next();
  });
}

export function requireApiKey(req: Request, res: Response, next: NextFunction) {
  const key = req.headers['x-api-key'] || req.query.api_key;
  if (typeof key !== 'string' || !key) {
    res.status(401).json({ error: 'Missing x-api-key header' });
    return;
  }
  const row = db.prepare('SELECT id, active FROM api_keys WHERE key_value = ?').get(key) as { id: number; active: number } | undefined;
  if (!row || !row.active) {
    res.status(403).json({ error: 'Invalid or revoked API key' });
    return;
  }
  db.prepare(`UPDATE api_keys SET last_used_at = datetime('now') WHERE id = ?`).run(row.id);
  next();
}
