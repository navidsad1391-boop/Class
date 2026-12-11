import { hasPermission } from '../src/utils/permissions.ts';
import { studentCapacityFull } from '../src/utils/schoolCapacity.ts';
import type { Server, Socket } from 'socket.io';
import { db } from './db.ts';
import { verifyToken, verifyRoomTeacherToken } from './auth.ts';

export type RoomRole = 'host' | 'operator' | 'presenter' | 'participant' | 'guest';

export interface LiveParticipant {
  platformAdmin?: boolean;
  socketId: string;
  userId: number | null;
  attendanceId: number;
  name: string;
  email: string;
  avatarColor: string;
  role: RoomRole;
  isGuest: boolean;
  micOn: boolean;
  camOn: boolean;
  screenOn: boolean;
  handRaised: boolean;
  canMic: boolean;
  canCam: boolean;
  canBoard: boolean;
  canScreen: boolean;
  stageBlocked?: boolean;
  joinedAt: number;
}

export type WhiteboardBg = 'white' | 'dark' | 'chalk' | 'grid' | 'dots' | 'lined' | 'coord' | 'music';

export interface WhiteboardStroke {
  id: string;
  page: number;
  layer: 'simple' | 'magic' | 'screen';
  tool:
    | 'pen'
    | 'highlighter'
    | 'eraser'
    | 'line'
    | 'rect'
    | 'circle'
    | 'arrow'
    | 'triangle'
    | 'diamond'
    | 'star'
    | 'axes'
    | 'text'
    | 'sticky'
    | 'image';
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
  text?: string;
  filled?: boolean;
  dashed?: boolean;
  opacity?: number;
  stickyBg?: string;
  imageData?: string;
  author: string;
  authorSocketId?: string;
}

export interface ChatMessage {
  id: string;
  senderSocketId: string;
  senderName: string;
  senderRole: RoomRole;
  senderColor: string;
  text: string;
  fileUrl?: string;
  fileName?: string;
  fileMime?: string;
  channel?: 'public' | 'teacher';
  privateToSocketId?: string;
  privateToName?: string;
  timestamp: string;
}

export type ActivityType = 'poll' | 'question' | 'form';
export type ActivityFieldType = 'single' | 'multi' | 'text' | 'textarea' | 'yesno' | 'rating' | 'number';

export interface ActivityField {
  id: string;
  label: string;
  type: ActivityFieldType;
  options?: string[];
  correctOption?: string;
  required?: boolean;
  placeholder?: string;
}

export interface ActivitySubmission {
  socketId: string;
  userName: string;
  avatarColor?: string;
  answers: Record<string, string | string[]>;
  score?: number;
  totalGradable?: number;
  submittedAt: string;
}

export interface LiveActivity {
  id: string;
  type: ActivityType;
  title: string;
  description?: string;
  fields: ActivityField[];
  required: boolean;
  showResults: boolean;
  active: boolean;
  pushNonce: number;
  createdBy: string;
  createdAt: string;
  submissions: Record<string, ActivitySubmission>;
}

export interface QAItem {
  id: string;
  authorName: string;
  question: string;
  upvotes: number;
  upvoters: string[];
  answered: boolean;
  answerText?: string;
  timestamp: string;
}

export interface PollItem {
  id: string;
  question: string;
  options: Array<{ id: string; text: string; votes: number }>;
  voters: Record<string, string>; // socketId -> optionId
  active: boolean;
  createdBy: string;
}

export interface SlideState {
  mode: 'whiteboard' | 'slides' | 'media' | 'builtin' | 'gallery' | 'screen' | 'web';
  fileUrl: string;
  fileName: string;
  fileMime: string;
  page: number;
  totalPages: number;
  builtinDeckIndex: number;
  magicBoardOverlay: boolean;
  mediaPlaying: boolean;
  mediaTime: number;
  layout?: 'stage' | 'gallery';
  spotlightSocketId?: string | null;
  followLock?: boolean;
  updatedBy?: string;
  syncSeq?: number;
  webUrl?: string;
}

export type PermissionKind = 'mic' | 'cam' | 'both' | 'screen' | 'board' | 'all';

export interface PermissionRequestItem {
  id: string;
  socketId: string;
  userName: string;
  avatarColor?: string;
  kind: PermissionKind;
  createdAt: number;
}

export interface LiveRoomState {
  roomId: number;
  slug: string;
  maxCameras: number;
  recordingEnabled: boolean;
  chatLocked: boolean;
  /** When true (set exclusively by host), ONLY host can appear on camera/screen/stage — even admins/operators are blocked! */
  hostOnlyStage: boolean;
  prevStageMode?: SlideState['mode'];
  boardAllowAll: boolean;
  wbPage: number;
  wbTotalPages: number;
  wbBg: WhiteboardBg;
  strokes: WhiteboardStroke[];
  slide: SlideState;
  participants: Map<string, LiveParticipant>;
  permRequests: PermissionRequestItem[];
  classStarted: boolean;
  classStartedAt: number | null;
  waitingGuests: Map<string, { name: string; since: number }>;
  messages: ChatMessage[];
  qa: QAItem[];
  polls: PollItem[];
  activities: LiveActivity[];
  isRecording: boolean;
  recordingBy: string;
  recordingStartedAt: number | null;
  eduTimer: {
    id: string;
    label: string;
    totalSec: number;
    remainingSec: number;
    running: boolean;
    endsAt: number | null;
    by: string;
    updatedAt: number;
  } | null;
  eduPick: {
    id: string;
    pickedSocketId: string;
    by: string;
    ts: number;
  } | null;
  eduPickName: string | null;
  lastActivityAt: number;
  rosterFlushTimer?: ReturnType<typeof setTimeout> | null;
}

const liveRooms = new Map<string, LiveRoomState>();

// Coalesce room-wide participant broadcasts when a single room has >25 online users!
// Eliminates O(N²) JSON storms (e.g. 600 students joining 1 room: 360,000 serialized entries -> ~6,000!)
const LARGE_ROOM_COALESCE_THRESHOLD = 25;
function getTotalOnlineFast(): number {
  let n = 0;
  for (const r of liveRooms.values()) n += r.participants.size;
  return n;
}
function scheduleParticipantsSnapshot(io: Server, room: LiveRoomState, delayMs = 120): void {
  if (room.rosterFlushTimer) return;
  room.rosterFlushTimer = setTimeout(() => {
    room.rosterFlushTimer = null;
    if (room.participants.size === 0) return;
    io.to(room.slug).emit('room:participants-updated', {
      participants: serializeParticipants(room),
      totalParticipants: room.participants.size,
      activeVideos: countActiveVideos(room),
      globalOnline: getTotalOnlineFast(),
    });
  }, delayMs);
}

// 5-second TTL cache for organization capacity so 500-1000 simultaneous joins don't hammer SQLite
let cachedOrgLimit: { max_concurrent_users: number; plan_name: string; fetchedAt: number } | null = null;
function getCachedOrgCapacity(): { max_concurrent_users: number; plan_name: string } {
  const now = Date.now();
  if (cachedOrgLimit && now - cachedOrgLimit.fetchedAt < 5_000) {
    return cachedOrgLimit;
  }
  const row = db
    .prepare('SELECT max_concurrent_users, plan_name FROM org_settings WHERE id = 1')
    .get() as { max_concurrent_users: number; plan_name: string } | undefined;
  cachedOrgLimit = {
    max_concurrent_users: row?.max_concurrent_users || 1000,
    plan_name: row?.plan_name || 'سازمانی ۱۰۰۰ کاربره',
    fetchedAt: now,
  };
  return cachedOrgLimit;
}

// Targeted Socket.IO sub-room name for relay media fallback subscribers (eliminates room-wide waste!)
function fbSubRoom(slug: string, senderSocketId: string, streamType: 'cam' | 'screen'): string {
  return `fb:${slug}:${senderSocketId}:${streamType}`;
}

// Periodic garbage collector evicting idle empty rooms (>20 min with 0 participants & 0 waiting guests)
const ROOM_IDLE_GC_MS = 20 * 60 * 1000;
const roomGcInterval = setInterval(() => {
  const now = Date.now();
  for (const [slug, room] of liveRooms.entries()) {
    if (
      room.participants.size === 0 &&
      room.waitingGuests.size === 0 &&
      !room.isRecording &&
      now - room.lastActivityAt > ROOM_IDLE_GC_MS
    ) {
      liveRooms.delete(slug);
    }
  }
}, 5 * 60 * 1000);
if (typeof roomGcInterval.unref === 'function') roomGcInterval.unref();

export function getLiveStats() {
  let totalOnline = 0;
  let activeRoomsCount = 0;
  const perRoom: Record<string, { students: number; online: number; activeVideos: number; isRecording: boolean }> = {};
  for (const [slug, room] of liveRooms.entries()) {
    const online = room.participants.size;
    if (online > 0) activeRoomsCount++;
    totalOnline += online;
    const activeVideos = countActiveVideos(room);
    if (online > 0 || room.isRecording) {
      perRoom[slug] = { students: [...room.participants.values()].filter((p) => !isModerator(p.role)).length, online, activeVideos, isRecording: room.isRecording };
    }
  }
  return { totalOnline, activeRoomsCount, cachedRoomsCount: liveRooms.size, perRoom };
}

function countActiveVideos(room: LiveRoomState): number {
  let count = 0;
  for (const p of room.participants.values()) {
    if (p.camOn) count++;
    if (p.screenOn) count++;
  }
  return count;
}

function isModerator(role: RoomRole) {
  return role === 'host' || role === 'operator';
}

function canPresent(role: RoomRole) {
  return role === 'host' || role === 'operator' || role === 'presenter';
}

function serializeParticipants(room: LiveRoomState) {
  const MAX_WIRE_LISTENERS = 250;
  if (room.participants.size <= MAX_WIRE_LISTENERS) {
    return [...room.participants.values()];
  }
  // Mega-room wire cap (251..5,000+ users in ONE room): ALWAYS include ALL moderators, presenters,
  // active speakers/permission holders, raised hands, and pending requests + up to 250 listeners!
  // Keeps every broadcast packet <40 KB instead of >1.5 MB while exact total is sent in `totalParticipants`.
  const pendingIds = new Set(room.permRequests.map((r) => r.socketId));
  const priority: LiveParticipant[] = [];
  const listeners: LiveParticipant[] = [];
  for (const p of room.participants.values()) {
    if (
      p.role === 'host' ||
      p.role === 'operator' ||
      p.role === 'presenter' ||
      p.canMic ||
      p.canCam ||
      p.canBoard ||
      p.canScreen ||
      p.micOn ||
      p.camOn ||
      p.screenOn ||
      p.handRaised ||
      pendingIds.has(p.socketId)
    ) {
      priority.push(p);
    } else if (listeners.length < MAX_WIRE_LISTENERS) {
      listeners.push(p);
    }
  }
  return [...priority, ...listeners];
}

// 3-second TTL room metadata cache (turns 5,000 simultaneous joins into 1 SQLite SELECT!)
interface CachedRoomRow {
  id: number;
  slug: string;
  title: string;
  room_type: string;
  owner_id: number;
  password: string;
  allow_guest: number;
  recording_enabled: number;
  chat_locked: number;
  max_cameras: number;
  max_students?: number;
  welcome_message: string;
  status?: string;
  school_id?: number;
  expires_at?: string;
}
const roomRowCache = new Map<string, { row: CachedRoomRow; at: number }>();
function getCachedRoomRow(slug: string): CachedRoomRow | undefined {
  const now = Date.now();
  const hit = roomRowCache.get(slug);
  if (hit && now - hit.at < 3_000) return hit.row;
  const row = db.prepare('SELECT * FROM rooms WHERE slug = ? AND deleted = 0').get(slug) as CachedRoomRow | undefined;
  if (row) {
    roomRowCache.set(slug, { row, at: now });
    if (roomRowCache.size > 6000) {
      const oldestKey = roomRowCache.keys().next().value;
      if (oldestKey) roomRowCache.delete(oldestKey);
    }
  } else {
    roomRowCache.delete(slug);
  }
  return row;
}

// Batched SQLite attendance transaction queue (flushes every 250ms in ONE WAL transaction -> 40x faster join storms!)
interface PendingAttendanceJoin {
  participant: LiveParticipant;
  roomId: number;
  userId: number | null;
  displayName: string;
  role: RoomRole;
  leftDur?: number;
}
const pendingAttJoins: PendingAttendanceJoin[] = [];
const pendingAttLeaves: Array<{ id: number; dur: number }> = [];
let attFlushTimer: ReturnType<typeof setTimeout> | null = null;

export function flushAttendanceQueue(): void {
  if (attFlushTimer) {
    clearTimeout(attFlushTimer);
    attFlushTimer = null;
  }
  if (pendingAttJoins.length === 0 && pendingAttLeaves.length === 0) return;
  const joins = pendingAttJoins.splice(0, pendingAttJoins.length);
  const leaves = pendingAttLeaves.splice(0, pendingAttLeaves.length);
  try {
    const ins = db.prepare(
      `INSERT INTO room_attendance (room_id, user_id, display_name, room_role) VALUES (?, ?, ?, ?)`
    );
    const insClosed = db.prepare(
      `INSERT INTO room_attendance (room_id, user_id, display_name, room_role, left_at, duration_seconds) VALUES (?, ?, ?, ?, datetime('now'), ?)`
    );
    const upd = db.prepare(
      `UPDATE room_attendance SET left_at = datetime('now'), duration_seconds = ? WHERE id = ?`
    );
    db.exec('BEGIN');
    for (const j of joins) {
      if (j.leftDur !== undefined) {
        j.participant.attendanceId = Number(
          insClosed.run(j.roomId, j.userId, j.displayName, j.role, j.leftDur).lastInsertRowid
        );
      } else {
        j.participant.attendanceId = Number(
          ins.run(j.roomId, j.userId, j.displayName, j.role).lastInsertRowid
        );
      }
    }
    for (const l of leaves) {
      if (l.id > 0) upd.run(l.dur, l.id);
    }
    db.exec('COMMIT');
  } catch {
    try { db.exec('ROLLBACK'); } catch {}
  }
}

function scheduleAttendanceFlush(): void {
  if (pendingAttJoins.length + pendingAttLeaves.length >= 250) {
    flushAttendanceQueue();
    return;
  }
  if (!attFlushTimer) {
    attFlushTimer = setTimeout(flushAttendanceQueue, 250);
    if (typeof attFlushTimer.unref === 'function') attFlushTimer.unref();
  }
}
process.once('beforeExit', flushAttendanceQueue);

function getOrCreateLiveRoom(row: {
  id: number;
  slug: string;
  max_cameras: number;
  recording_enabled: number;
  chat_locked: number;
}): LiveRoomState {
  let state = liveRooms.get(row.slug);
  if (!state) {
    state = {
      roomId: row.id,
      slug: row.slug,
      maxCameras: row.max_cameras,
      recordingEnabled: row.recording_enabled === 1,
      chatLocked: row.chat_locked === 1,
      hostOnlyStage: false,
      boardAllowAll: false,
      wbPage: 1,
      wbTotalPages: 3,
      wbBg: 'white',
      strokes: [],
      slide: {
        mode: 'builtin',
        fileUrl: '',
        fileName: 'ارائه آماده کلاس آنلاین',
        fileMime: 'builtin',
        page: 1,
        totalPages: 5,
        builtinDeckIndex: 0,
        magicBoardOverlay: false,
        mediaPlaying: false,
        mediaTime: 0,
      },
      participants: new Map(),
      permRequests: [],
      classStarted: false,
      classStartedAt: null,
      waitingGuests: new Map(),
      messages: [],
      qa: [],
      polls: [],
      activities: [],
      isRecording: false,
      recordingBy: '',
      recordingStartedAt: null,
      eduTimer: null,
      eduPick: null,
      eduPickName: null,
      lastActivityAt: Date.now(),
    };
    liveRooms.set(row.slug, state);
  } else {
    state.maxCameras = row.max_cameras;
    state.recordingEnabled = row.recording_enabled === 1;
    state.lastActivityAt = Date.now();
  }
  return state;
}

function buildWaitStatus(room: LiveRoomState) {
  let teacherPresent = false;
  let teacherName = '';
  for (const p of room.participants.values()) {
    if (isModerator(p.role)) {
      teacherPresent = true;
      if (!teacherName) teacherName = p.name;
    }
  }
  const waitingNames = [...room.waitingGuests.values()].map((w) => w.name).slice(0, 20);
  return {
    classStarted: room.classStarted,
    classStartedAt: room.classStartedAt,
    teacherPresent,
    teacherName,
    waitingCount: room.waitingGuests.size,
    waitingNames,
  };
}

function broadcastWaitStatus(io: Server, slug: string, room: LiveRoomState) {
  const status = buildWaitStatus(room);
  io.to(`wait:${slug}`).emit('room:status', {
    classStarted: status.classStarted,
    classStartedAt: status.classStartedAt,
    teacherPresent: status.teacherPresent,
    teacherName: status.teacherName,
    waitingCount: status.waitingCount,
  });
  io.to(slug).emit('room:waiting-updated', {
    waitingCount: status.waitingCount,
    waitingNames: status.waitingNames,
  });
}

export function setupSocketIO(io: Server) {
  io.on('connection', (socket: Socket) => {
    let currentSlug: string | null = null;
    let watchingSlug: string | null = null;
    socket.use((_packet, next) => {
      const platformToken = socket.data.platformToken as string | undefined;
      if (platformToken && !hasPermission(verifyToken(platformToken), 'classroom_enter')) {
        socket.emit('mod:kicked', { reason: 'مجوز ورود ادمین برنامه لغو شده است.' }); socket.disconnect(true); next(new Error('Permission revoked')); return;
      }
      next();
    });
    // Lightweight per-socket flood guard so one noisy client can never stall 500-1000 concurrent users
    const lastEventAt = new Map<string, number>();
    const allowRate = (key: string, minGapMs: number): boolean => {
      const now = Date.now();
      const prev = lastEventAt.get(key) || 0;
      if (now - prev < minGapMs) return false;
      lastEventAt.set(key, now);
      return true;
    };

    const leaveWaiting = () => {
      if (!watchingSlug) return;
      const wRoom = liveRooms.get(watchingSlug);
      socket.leave(`wait:${watchingSlug}`);
      if (wRoom && wRoom.waitingGuests.delete(socket.id)) {
        broadcastWaitStatus(io, watchingSlug, wRoom);
      }
      watchingSlug = null;
    };

    // Lightweight read-only waiting room subscription (leaks ZERO chat/whiteboard/slides/media/participants!)
    socket.on(
      'room:watch-status',
      (
        payload: { slug: string; guestName?: string },
        ack?: (res: Record<string, unknown>) => void
      ) => {
        const slug = String(payload?.slug || '').trim();
        const roomRow = db
          .prepare('SELECT id, slug, max_cameras, recording_enabled, chat_locked FROM rooms WHERE slug = ?')
          .get(slug) as
          | { id: number; slug: string; max_cameras: number; recording_enabled: number; chat_locked: number }
          | undefined;
        if (!roomRow) {
          ack?.({ ok: false, error: 'اتاق پیدا نشد.' });
          return;
        }
        leaveWaiting();
        const room = getOrCreateLiveRoom(roomRow);
        watchingSlug = slug;
        socket.join(`wait:${slug}`);
        const cleanName = String(payload?.guestName || '').trim().slice(0, 60);
        if (cleanName) {
          room.waitingGuests.set(socket.id, { name: cleanName, since: Date.now() });
          broadcastWaitStatus(io, slug, room);
        }
        const st = buildWaitStatus(room);
        ack?.({
          ok: true,
          classStarted: st.classStarted,
          classStartedAt: st.classStartedAt,
          teacherPresent: st.teacherPresent,
          teacherName: st.teacherName,
          waitingCount: st.waitingCount,
        });
      }
    );

    socket.on('room:unwatch-status', () => {
      leaveWaiting();
    });

    socket.on(
      'room:join',
      (
        payload: { slug: string; token?: string; guestName?: string; password?: string },
        ack?: (res: Record<string, unknown>) => void
      ) => {
        try {
          const slug = String(payload?.slug || '').trim();
          const roomRow = getCachedRoomRow(slug);

          if (!roomRow) {
            ack?.({ ok: false, error: 'اتاق مورد نظر یافت نشد.' });
            return;
          }

          const school = roomRow.school_id ? db.prepare('SELECT deleted,package_expires_at FROM schools WHERE id=?').get(roomRow.school_id) : undefined;
          if (roomRow.status === 'archived' || (roomRow.expires_at && Date.parse(roomRow.expires_at) < Date.now()) || school?.deleted || (school?.package_expires_at && Date.parse(String(school.package_expires_at)) < Date.now())) {
            ack?.({ok:false,error:'کلاس غیرفعال است یا اعتبار آن پایان یافته است.'}); return;
          }

          const roomTeacher = payload.token ? verifyRoomTeacherToken(payload.token, roomRow.id) : null;
          const authUser = !roomTeacher && payload.token ? verifyToken(payload.token) : null;

          if (authUser?.role === 'admin' && !hasPermission(authUser, 'classroom_enter')) { ack?.({ ok: false, error: 'مجوز ورود ادمین برنامه به کلاس را ندارید.' }); return; }
          const platformAdmin = hasPermission(authUser, 'classroom_enter');

          if (roomRow.password && roomRow.password !== String(payload.password || '')) {
            const canBypassPassword =
              Boolean(roomTeacher) ||
              Boolean(
                authUser &&
                  (platformAdmin || (authUser.id === roomRow.owner_id && authUser.role !== 'school_manager'))
              );
            if (!canBypassPassword) {
              ack?.({ ok: false, error: 'رمز عبور اتاق اشتباه است.', needPassword: true });
              return;
            }
          }

          if (!authUser && !roomTeacher && roomRow.allow_guest !== 1) {
            ack?.({ ok: false, error: 'ورود میهمان برای این اتاق غیرفعال است. لطفاً با تب «ورود مدرس» وارد شوید.' });
            return;
          }

          // Leave any prior room BEFORE checking org concurrent capacity (avoids double-counting self)
          if (currentSlug) {
            leaveCurrentRoom(socket, currentSlug, io);
            currentSlug = null;
          }

          // Check organization concurrent online users limit across ALL rooms (5s cached for 500-1000+ join bursts!)
          const org = getCachedOrgCapacity();
          let totalOnline = 0;
          for (const lr of liveRooms.values()) totalOnline += lr.participants.size;
          if (!platformAdmin && totalOnline >= org.max_concurrent_users) {
            ack?.({
              ok: false,
              error: `ظرفیت کاربران آنلاین همزمان سرویس (${org.max_concurrent_users} کاربر) تکمیل شده است.`,
            });
            return;
          }

          // Determine role in room
          let role: RoomRole = 'guest';
          let displayName = (payload.guestName || '').trim() || `میهمان ${Math.floor(100 + Math.random() * 900)}`;
          let email = '';
          let avatarColor = '#64748b';
          let userId: number | null = null;
          let isGuest = true;

          if (roomTeacher) {
            isGuest = false;
            userId = null;
            displayName = roomTeacher.name;
            email = roomTeacher.username;
            avatarColor = '#8b5cf6';
            role = 'host';
          } else if (authUser) {
            isGuest = false;
            userId = authUser.id;
            displayName = authUser.name;
            email = authUser.email;
            avatarColor = authUser.avatar_color || '#06b6d4';

            const hasDedicatedTeacher = Boolean(
              (roomRow as unknown as { teacher_username?: string | null }).teacher_username
            );
            const existingHost = liveRooms.get(roomRow.slug)
              ? [...liveRooms.get(roomRow.slug)!.participants.values()].some((u) => u.role === 'host')
              : false;
            const isAdminVisiting = authUser.role === 'admin' && (hasDedicatedTeacher || existingHost || authUser.id !== roomRow.owner_id);
            if (isAdminVisiting) {
              // Admins visiting a teacher's room enter as operator so the teacher (host) stays in control of stage access!
              role = 'operator';
            } else if (authUser.id === roomRow.owner_id) {
              role = 'host';
            } else {
              const memberRow = db
                .prepare('SELECT room_role FROM room_members WHERE room_id = ? AND (user_id = ? OR email = ?)')
                .get(roomRow.id, authUser.id, authUser.email) as { room_role: RoomRole } | undefined;
              if (memberRow) {
                role = memberRow.room_role;
              } else {
                role = 'participant';
              }
            }
          }

          if (platformAdmin) { role = 'host'; displayName = `${authUser!.name} — ادمین برنامه`; }
          else if (authUser?.role === 'school_manager') role = 'participant';
          const room = getOrCreateLiveRoom(roomRow);
          if (!isModerator(role) && studentCapacityFull(roomRow.max_students, [...room.participants.values()], socket.id)) { ack?.({ ok: false, error: 'ظرفیت دانش‌آموزان این کلاس تکمیل شده است.' }); return; }


          // Strict Waiting-Room Gate: guests & students CANNOT enter until teacher/moderator starts the class!
          if (!isModerator(role) && !room.classStarted) {
            const st = buildWaitStatus(room);
            ack?.({
              ok: false,
              code: 'CLASS_NOT_STARTED',
              waiting: true,
              classStarted: false,
              teacherPresent: st.teacherPresent,
              teacherName: st.teacherName,
              waitingCount: st.waitingCount,
              error: 'کلاس هنوز توسط مدرس شروع نشده است. لطفاً تا شروع کلاس منتظر بمانید.',
            });
            return;
          }

          leaveWaiting();
          const participant: LiveParticipant = {
            socketId: socket.id,
            userId,
            attendanceId: 0,
            name: displayName,
            email,
            avatarColor,
            platformAdmin,
            role,
            isGuest,
            micOn: false,
            camOn: false,
            screenOn: false,
            handRaised: false,
            canMic: canPresent(role),
            canCam: canPresent(role),
            canBoard: canPresent(role) || room.boardAllowAll,
            canScreen: canPresent(role),
            joinedAt: Date.now(),
          };

          room.participants.set(socket.id, participant);
          currentSlug = roomRow.slug;
          socket.data.platformToken = platformAdmin ? payload.token : undefined;
          socket.join(roomRow.slug);

          // Welcome system message if first time
          if (room.messages.length === 0 && roomRow.welcome_message) {
            room.messages.push({
              id: `sys-${Date.now()}`,
              senderSocketId: 'system',
              senderName: 'سیستم اتاق',
              senderRole: 'host',
              senderColor: '#06b6d4',
              text: roomRow.welcome_message,
              timestamp: new Date().toISOString(),
            });
          }

          const attEntry: PendingAttendanceJoin = {
            participant,
            roomId: roomRow.id,
            userId,
            displayName,
            role,
          };
          pendingAttJoins.push(attEntry);
          scheduleAttendanceFlush();

          const newGlobalOnline = getTotalOnlineFast();
          if (room.participants.size > LARGE_ROOM_COALESCE_THRESHOLD) {
            // Large classroom (26..5,000+ users in 1 room): coalesce full/priority roster snapshot!
            const delay = room.participants.size > 1000 ? 350 : room.participants.size > 200 ? 200 : 120;
            scheduleParticipantsSnapshot(io, room, delay);
          } else {
            socket.to(roomRow.slug).emit('room:user-joined', {
              participant,
              participants: serializeParticipants(room),
              totalParticipants: room.participants.size,
              activeVideos: countActiveVideos(room),
              globalOnline: newGlobalOnline,
            });
          }
          if (isModerator(role)) {
            broadcastWaitStatus(io, roomRow.slug, room);
          }

          const waitSt = buildWaitStatus(room);
          ack?.({
            ok: true,
            self: participant,
            room: {
              id: roomRow.id,
              slug: roomRow.slug,
              title: roomRow.title,
              roomType: roomRow.room_type,
              maxCameras: room.maxCameras,
              recordingEnabled: room.recordingEnabled,
              chatLocked: room.chatLocked,
              hostOnlyStage: room.hostOnlyStage,
              boardAllowAll: room.boardAllowAll,
              classStarted: room.classStarted,
              classStartedAt: room.classStartedAt,
              waitingCount: waitSt.waitingCount,
              waitingNames: waitSt.waitingNames,
              wbPage: room.wbPage,
              wbTotalPages: room.wbTotalPages,
              wbBg: room.wbBg,
              strokes: room.strokes,
              slide: room.slide,
              participants: serializeParticipants(room),
              totalParticipants: room.participants.size,
              permRequests: room.permRequests,
              messages: room.messages.filter((m) => {
                if (!m.privateToSocketId && m.channel !== 'teacher') return true;
                if (m.senderSocketId === socket.id || m.privateToSocketId === socket.id) return true;
                if (m.channel === 'teacher' && isModerator(role)) return true;
                return false;
              }),
              qa: room.qa,
              polls: room.polls,
              activities: room.activities,
              isRecording: room.isRecording,
              recordingBy: room.recordingBy,
              recordingStartedAt: room.recordingStartedAt,
              eduTimer: room.eduTimer,
              eduPick: room.eduPick,
              eduPickName: isModerator(role) ? room.eduPickName : null,
              activeVideos: countActiveVideos(room),
              globalOnline: newGlobalOnline,
              maxConcurrentUsers: org.max_concurrent_users,
            },
          });
        } catch (err) {
          console.error('room:join error', err);
          ack?.({ ok: false, error: 'خطای داخلی هنگام ورود به اتاق.' });
        }
      }
    );

    // Media toggles with camera simultaneous quota enforcement
    socket.on(
      'media:toggle',
      (
        payload: { kind: 'mic' | 'cam' | 'screen'; enabled: boolean },
        ack?: (res: { ok: boolean; error?: string; activeVideos?: number }) => void
      ) => {
        if (!currentSlug) return;
        const room = liveRooms.get(currentSlug);
        if (!room) return;
        const p = room.participants.get(socket.id);
        if (!p) return;

        if (payload.kind === 'mic') {
          if (payload.enabled && p.role !== 'host' && !p.canMic) {
            ack?.({ ok: false, error: 'دسترسی میکروفون برای شما فعال نیست. دست خود را بالا ببرید.' });
            return;
          }
          p.micOn = payload.enabled;
        } else if (payload.kind === 'cam') {
          if (payload.enabled && p.role !== 'host' && (room.hostOnlyStage || p.stageBlocked)) {
            ack?.({ ok: false, error: 'برگزارکننده دسترسی آمدن روی صفحه را بسته است.' });
            return;
          }
          if (payload.enabled && p.role !== 'host' && !p.canCam) {
            ack?.({ ok: false, error: 'دسترسی دوربین برای شما فعال نیست.' });
            return;
          }
          if (payload.enabled && !p.camOn) {
            const active = countActiveVideos(room);
            if (active >= room.maxCameras) {
              ack?.({
                ok: false,
                error: `سقف ویدیوی همزمان این اتاق (${room.maxCameras} ویدیو شامل وبکم و اشتراک صفحه) پر شده است. توجه: اسلاید و فایل آپلودی جزو این سقف نیست.`,
              });
              return;
            }
          }
          p.camOn = payload.enabled;
        } else if (payload.kind === 'screen') {
          if (payload.enabled && p.role !== 'host' && (room.hostOnlyStage || p.stageBlocked)) {
            ack?.({ ok: false, error: 'برگزارکننده دسترسی آمدن روی صفحه را بسته است.' });
            return;
          }
          if (payload.enabled && p.role !== 'host' && !p.canScreen) {
            ack?.({ ok: false, error: 'دسترسی اشتراک‌گذاری صفحه برای شما فعال نیست.' });
            return;
          }
          if (payload.enabled && !p.screenOn) {
            const active = countActiveVideos(room);
            if (active >= room.maxCameras) {
              ack?.({
                ok: false,
                error: `سقف ویدیوی همزمان این اتاق (${room.maxCameras} ویدیو) تکمیل است. ابتدا یکی از دوربین‌ها را غیرفعال کنید.`,
              });
              return;
            }
          }
          p.screenOn = payload.enabled;
        }

        const activeVideos = countActiveVideos(room);
        io.to(currentSlug).emit('room:participants-updated', {
          participants: serializeParticipants(room),
          activeVideos,
        });
        // Auto-sync students' active stage whenever an allowed presenter/host starts or stops sharing screen/phone!
        if (payload.kind === 'screen' && canPresent(p.role) && (p.role === 'host' || (!room.hostOnlyStage && !p.stageBlocked))) {
          if (payload.enabled) {
            if (room.slide.mode !== 'screen') room.prevStageMode = room.slide.mode;
            room.slide = {
              ...room.slide,
              mode: 'screen',
              layout: 'stage',
              spotlightSocketId: null,
              updatedBy: p.name,
              syncSeq: (room.slide.syncSeq || 0) + 1,
            };
            io.to(currentSlug).emit('slide:update', room.slide);
          } else if (room.slide.mode === 'screen') {
            const anyOtherScreen = [...room.participants.values()].some((u) => u.screenOn);
            if (!anyOtherScreen) {
              const restoreMode =
                room.prevStageMode && room.prevStageMode !== 'screen'
                  ? room.prevStageMode
                  : room.slide.fileUrl
                    ? 'slides'
                    : 'whiteboard';
              room.slide = {
                ...room.slide,
                mode: restoreMode,
                layout: restoreMode === 'gallery' ? 'gallery' : 'stage',
                updatedBy: p.name,
                syncSeq: (room.slide.syncSeq || 0) + 1,
              };
              io.to(currentSlug).emit('slide:update', room.slide);
            }
          }
        }
        ack?.({ ok: true, activeVideos });
      }
    );

    // WebRTC Mesh Signaling (strictly scoped to members of the SAME active room + permission enforced)
    socket.on('webrtc:offer', (payload: { to: string; sdp: unknown; streamType?: 'cam' | 'screen' }) => {
      if (!currentSlug || !payload?.to) return;
      const room = liveRooms.get(currentSlug);
      const sender = room?.participants.get(socket.id);
      if (!room || !sender || !room.participants.has(payload.to)) return;
      const st = payload.streamType || 'cam';
      if (!isModerator(sender.role)) {
        if (st === 'screen' && !sender.canScreen) return;
        if (st === 'cam' && !sender.canMic && !sender.canCam) return;
      }
      io.to(payload.to).emit('webrtc:offer', { from: socket.id, sdp: payload.sdp, streamType: st });
    });
    socket.on('webrtc:answer', (payload: { to: string; sdp: unknown; streamType?: 'cam' | 'screen' }) => {
      if (!currentSlug || !payload?.to) return;
      const room = liveRooms.get(currentSlug);
      if (!room || !room.participants.has(payload.to)) return;
      io.to(payload.to).emit('webrtc:answer', { from: socket.id, sdp: payload.sdp, streamType: payload.streamType || 'cam' });
    });
    socket.on(
      'webrtc:ice',
      (payload: { to: string; candidate?: unknown; candidates?: unknown[]; streamType?: 'cam' | 'screen' }) => {
        if (!currentSlug || !payload?.to) return;
        const room = liveRooms.get(currentSlug);
        if (!room || !room.participants.has(payload.to)) return;
        io.to(payload.to).emit('webrtc:ice', {
          from: socket.id,
          candidate: payload.candidate,
          candidates: Array.isArray(payload.candidates) ? payload.candidates.slice(0, 40) : undefined,
          streamType: payload.streamType || 'cam',
        });
      }
    );
    socket.on('webrtc:request-media', (payload: { to: string; streamType?: 'cam' | 'screen'; force?: boolean }) => {
      if (!currentSlug || !payload?.to) return;
      const room = liveRooms.get(currentSlug);
      if (!room || !room.participants.has(payload.to)) return;
      io.to(payload.to).emit('webrtc:request-media', {
        from: socket.id,
        streamType: payload.streamType || 'cam',
        force: Boolean(payload.force),
      });
    });

    // Strict-NAT / Large-Class Hybrid Relay Media Fallback
    // Uses targeted Socket.IO sub-rooms (`fb:<slug>:<sender>:<streamType>`) so media ONLY goes to
    // subscribed relay viewers — ZERO bandwidth wasted on peers already receiving direct WebRTC!
    socket.on('media:fallback-sub', (payload: { to: string; streamType?: 'cam' | 'screen'; enabled: boolean }) => {
      if (!currentSlug || !payload?.to) return;
      const room = liveRooms.get(currentSlug);
      if (!room || !room.participants.has(payload.to)) return;
      const st = payload.streamType === 'screen' ? 'screen' : 'cam';
      const enabled = Boolean(payload.enabled);
      const subRoom = fbSubRoom(currentSlug, payload.to, st);
      if (enabled) {
        socket.join(subRoom);
      } else {
        socket.leave(subRoom);
      }
      io.to(payload.to).emit('media:fallback-sub', {
        from: socket.id,
        streamType: st,
        enabled,
      });
    });
    socket.on('media:frame', (payload: { to?: string; streamType?: 'cam' | 'screen'; data: string; seq?: number }) => {
      if (!currentSlug || typeof payload?.data !== 'string' || payload.data.length > 36_000) return;
      const room = liveRooms.get(currentSlug);
      const sender = room?.participants.get(socket.id);
      if (!room || !sender) return;
      room.lastActivityAt = Date.now();
      const st = payload.streamType === 'screen' ? 'screen' : 'cam';
      if (!isModerator(sender.role)) {
        if (st === 'screen' && !sender.canScreen) return;
        if (st === 'cam' && !sender.canCam) return;
      }
      const pkt = { from: socket.id, streamType: st, data: payload.data, seq: payload.seq };
      // Use volatile emit so congested sockets drop stale video frames instead of building lag!
      if (payload.to && room.participants.has(payload.to)) {
        io.to(payload.to).volatile.emit('media:frame', pkt);
      } else {
        const subRoom = fbSubRoom(currentSlug, socket.id, st);
        const subSize = io.sockets.adapter.rooms.get(subRoom)?.size || 0;
        if (subSize > 0) {
          socket.to(subRoom).volatile.emit('media:frame', pkt);
        }
      }
    });
    socket.on('media:audio-chunk', (payload: { to?: string; pcm: string; sampleRate?: number; seq?: number }) => {
      if (!currentSlug || typeof payload?.pcm !== 'string' || payload.pcm.length > 16_000) return;
      const room = liveRooms.get(currentSlug);
      const sender = room?.participants.get(socket.id);
      if (!room || !sender) return;
      room.lastActivityAt = Date.now();
      if (!isModerator(sender.role) && !sender.canMic) return;
      const pkt = {
        from: socket.id,
        pcm: payload.pcm,
        sampleRate: Number(payload.sampleRate) || 8000,
        seq: payload.seq,
      };
      // Voice is small & critical — never use .volatile on audio so a video frame in flight never drops speech!
      if (payload.to && room.participants.has(payload.to)) {
        io.to(payload.to).emit('media:audio-chunk', pkt);
      } else {
        const subRoom = fbSubRoom(currentSlug, socket.id, 'cam');
        const subSize = io.sockets.adapter.rooms.get(subRoom)?.size || 0;
        if (subSize > 0) {
          socket.to(subRoom).emit('media:audio-chunk', pkt);
        }
      }
    });

    // Student Permission Requests for Mic / Camera / Screen Share
    socket.on(
      'perm:request',
      (
        payload: { kind: PermissionKind },
        ack?: (res: { ok: boolean; error?: string; request?: PermissionRequestItem }) => void
      ) => {
        if (!currentSlug) return;
        const room = liveRooms.get(currentSlug);
        const p = room?.participants.get(socket.id);
        if (!room || !p) return;
        const kind: PermissionKind =
          payload?.kind === 'cam' || payload?.kind === 'both' || payload?.kind === 'screen' ? payload.kind : 'mic';

        // If already allowed, return friendly ok
        if (
          isModerator(p.role) ||
          (kind === 'mic' && p.canMic) ||
          (kind === 'cam' && p.canCam) ||
          (kind === 'screen' && p.canScreen) ||
          (kind === 'both' && p.canMic && p.canCam)
        ) {
          ack?.({ ok: true });
          return;
        }

        // Deduplicate / upgrade mic+cam into 'both' cleanly
        const existingIdx = room.permRequests.findIndex((r) => r.socketId === socket.id && r.kind === kind);
        if (existingIdx >= 0) {
          ack?.({ ok: true, request: room.permRequests[existingIdx] });
          return;
        }
        let finalKind: PermissionKind = kind;
        if (
          (kind === 'mic' && room.permRequests.some((r) => r.socketId === socket.id && r.kind === 'cam')) ||
          (kind === 'cam' && room.permRequests.some((r) => r.socketId === socket.id && r.kind === 'mic'))
        ) {
          room.permRequests = room.permRequests.filter(
            (r) => !(r.socketId === socket.id && (r.kind === 'mic' || r.kind === 'cam'))
          );
          finalKind = 'both';
        } else if (kind === 'both') {
          room.permRequests = room.permRequests.filter(
            (r) => !(r.socketId === socket.id && (r.kind === 'mic' || r.kind === 'cam' || r.kind === 'both'))
          );
        }

        const item: PermissionRequestItem = {
          id: `${socket.id}:${finalKind}:${Date.now()}`,
          socketId: socket.id,
          userName: p.name,
          avatarColor: p.avatarColor,
          kind: finalKind,
          createdAt: Date.now(),
        };
        room.permRequests.push(item);
        io.to(currentSlug).emit('perm:requests-updated', { requests: room.permRequests });
        socket.to(currentSlug).emit('perm:requested', item);
        ack?.({ ok: true, request: item });
      }
    );

    socket.on('perm:cancel', (payload?: { kind?: PermissionKind }) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      if (!room) return;
      const before = room.permRequests.length;
      room.permRequests = room.permRequests.filter((r) => {
        if (r.socketId !== socket.id) return true;
        if (payload?.kind && r.kind !== payload.kind) return true;
        return false;
      });
      if (room.permRequests.length !== before) {
        io.to(currentSlug).emit('perm:requests-updated', { requests: room.permRequests });
      }
    });

    socket.on(
      'perm:respond',
      (
        payload: { targetSocketId: string; kind: PermissionKind; approve: boolean; grantBoth?: boolean; grantAll?: boolean },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        if (!currentSlug) return;
        const room = liveRooms.get(currentSlug);
        const actor = room?.participants.get(socket.id);
        const target = room?.participants.get(payload?.targetSocketId);
        if (!room || !actor || !isModerator(actor.role)) {
          ack?.({ ok: false, error: 'فقط مدرس یا اپراتور می‌تواند اجازه صادر کند.' });
          return;
        }
        const effectiveKind: PermissionKind = payload.grantAll || payload.kind === 'all'
          ? 'all'
          : payload.grantBoth
            ? 'both'
            : payload.kind === 'cam' || payload.kind === 'both' || payload.kind === 'screen' || payload.kind === 'board'
              ? payload.kind
              : 'mic';

        room.permRequests = room.permRequests.filter((r) => {
          if (r.socketId !== payload.targetSocketId) return true;
          if (effectiveKind === 'all') return false;
          if (effectiveKind === 'both' && (r.kind === 'mic' || r.kind === 'cam' || r.kind === 'both')) return false;
          return r.kind !== payload.kind;
        });

        const granted = { mic: false, cam: false, screen: false, board: false };
        if (target && payload.approve) {
          if (effectiveKind === 'mic' || effectiveKind === 'both' || effectiveKind === 'all') {
            target.canMic = true;
            granted.mic = true;
          }
          if (effectiveKind === 'cam' || effectiveKind === 'both' || effectiveKind === 'all') {
            target.canCam = true;
            granted.cam = true;
          }
          if (effectiveKind === 'screen' || effectiveKind === 'all') {
            target.canScreen = true;
            granted.screen = true;
          }
          if (effectiveKind === 'board' || effectiveKind === 'all') {
            target.canBoard = true;
            granted.board = true;
          }
          io.to(currentSlug).emit('room:participants-updated', {
            participants: serializeParticipants(room),
            activeVideos: countActiveVideos(room),
          });
        }
        io.to(currentSlug).emit('perm:requests-updated', { requests: room.permRequests });
        if (target) {
          io.to(target.socketId).emit('perm:result', {
            approve: Boolean(payload.approve),
            kind: effectiveKind,
            by: actor.name,
            granted,
          });
        }
        ack?.({ ok: true });
      }
    );

    // Raise hand
    socket.on('user:hand', (raised: boolean) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p) return;
      const next = Boolean(raised);
      const changed = p.handRaised !== next;
      p.handRaised = next;
      io.to(currentSlug).emit('room:participants-updated', {
        participants: serializeParticipants(room),
        activeVideos: countActiveVideos(room),
      });
      if (changed && next) {
        socket.to(currentSlug).emit('user:hand-raised', { socketId: socket.id, name: p.name });
      }
    });

    // Reactions
    socket.on('room:reaction', (emoji: string) => {
      if (!currentSlug || !allowRate('reaction', 350)) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!p) return;
      const allowed = ['👍', '👏', '❤️', '🎉', '🤔', '🔥', '✅'];
      if (!allowed.includes(emoji)) return;
      io.to(currentSlug).emit('room:reaction', {
        id: `${Date.now()}-${Math.random()}`,
        emoji,
        senderName: p.name,
      });
    });

    // Chat (public + private-to-teacher + direct private + file attachments)
    socket.on(
      'chat:send',
      (
        payload: {
          text: string;
          fileUrl?: string;
          fileName?: string;
          fileMime?: string;
          toSocketId?: string;
          channel?: 'public' | 'teacher';
        },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        if (!currentSlug) return;
        const room = liveRooms.get(currentSlug);
        const p = room?.participants.get(socket.id);
        if (!room || !p) return;
        if (!isModerator(p.role) && !allowRate('chat', 250)) {
          ack?.({ ok: false, error: 'لطفاً کمی آهسته‌تر پیام ارسال کنید.' });
          return;
        }
        room.lastActivityAt = Date.now();

        const isTeacherChan = payload.channel === 'teacher';
        const targetParticipant = payload.toSocketId ? room.participants.get(payload.toSocketId) : undefined;
        const isPrivateToMod = isTeacherChan || Boolean(targetParticipant && isModerator(targetParticipant.role));

        // Allow private messages to teacher/moderators even when public chat is locked!
        if (room.chatLocked && !isModerator(p.role) && !isPrivateToMod) {
          ack?.({ ok: false, error: 'چت همگانی توسط مدرس قفل شده است. از تب «چت با مدرس» پیام خصوصی بفرستید.' });
          return;
        }
        const text = String(payload.text || '').trim().slice(0, 2000);
        if (!text && !payload.fileUrl) return;

        if (payload.toSocketId && !targetParticipant) {
          ack?.({ ok: false, error: 'کاربر مقصد دیگر آنلاین نیست.' });
          return;
        }

        const modSockets = [...room.participants.values()].filter((u) => isModerator(u.role));
        if (isTeacherChan && !isModerator(p.role) && !targetParticipant && modSockets.length === 0) {
          ack?.({ ok: false, error: 'در حال حاضر مدرس در اتاق حضور ندارد.' });
          return;
        }

        const isPrivate = Boolean(payload.toSocketId || isTeacherChan);
        const effectiveChannel: 'public' | 'teacher' = isPrivate ? 'teacher' : 'public';
        const resolvedToId = targetParticipant?.socketId || (isTeacherChan && !isModerator(p.role) ? modSockets[0]?.socketId : undefined);
        const resolvedToName = targetParticipant?.name || (isTeacherChan && !isModerator(p.role) ? 'مدرس کلاس' : undefined);

        const msg: ChatMessage = {
          id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          senderSocketId: socket.id,
          senderName: p.name,
          senderRole: p.role,
          senderColor: p.avatarColor,
          text,
          fileUrl: payload.fileUrl,
          fileName: payload.fileName,
          fileMime: payload.fileMime,
          channel: effectiveChannel,
          privateToSocketId: resolvedToId,
          privateToName: resolvedToName,
          timestamp: new Date().toISOString(),
        };
        room.messages.push(msg);
        if (room.messages.length > 250) room.messages.shift();

        if (isPrivate) {
          const recipients = new Set<string>([socket.id]);
          if (targetParticipant) recipients.add(targetParticipant.socketId);
          if (isTeacherChan) {
            for (const m of modSockets) recipients.add(m.socketId);
          }
          for (const sid of recipients) {
            io.to(sid).emit('chat:message', msg);
          }
        } else {
          io.to(currentSlug).emit('chat:message', msg);
        }
        ack?.({ ok: true });
      }
    );

    // Q&A
    socket.on('qa:ask', (question: string) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p) return;
      const q = String(question || '').trim().slice(0, 600);
      if (!q) return;
      room.qa.unshift({
        id: `qa-${Date.now()}`,
        authorName: p.name,
        question: q,
        upvotes: 1,
        upvoters: [socket.id],
        answered: false,
        timestamp: new Date().toISOString(),
      });
      io.to(currentSlug).emit('qa:updated', room.qa);
    });

    socket.on('qa:upvote', (id: string) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const item = room?.qa.find((x) => x.id === id);
      if (!room || !item) return;
      if (item.upvoters.includes(socket.id)) {
        item.upvoters = item.upvoters.filter((u) => u !== socket.id);
        item.upvotes = Math.max(0, item.upvotes - 1);
      } else {
        item.upvoters.push(socket.id);
        item.upvotes++;
      }
      io.to(currentSlug).emit('qa:updated', room.qa);
    });

    socket.on('qa:answer', (payload: { id: string; answerText: string }) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p || !canPresent(p.role)) return;
      const item = room.qa.find((x) => x.id === payload.id);
      if (!item) return;
      item.answered = true;
      item.answerText = String(payload.answerText || '').trim();
      io.to(currentSlug).emit('qa:updated', room.qa);
    });

    // Live Polls
    socket.on('poll:create', (payload: { question: string; options: string[] }) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p || !isModerator(p.role)) return;
      const opts = (payload.options || []).map((t) => String(t).trim()).filter(Boolean).slice(0, 6);
      if (!payload.question?.trim() || opts.length < 2) return;
      room.polls.unshift({
        id: `poll-${Date.now()}`,
        question: payload.question.trim(),
        options: opts.map((text, i) => ({ id: `opt-${i}`, text, votes: 0 })),
        voters: {},
        active: true,
        createdBy: p.name,
      });
      io.to(currentSlug).emit('poll:updated', room.polls);
    });

    socket.on('poll:vote', (payload: { pollId: string; optionId: string }) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const poll = room?.polls.find((x) => x.id === payload.pollId && x.active);
      if (!room || !poll) return;
      const prev = poll.voters[socket.id];
      if (prev) {
        const po = poll.options.find((o) => o.id === prev);
        if (po) po.votes = Math.max(0, po.votes - 1);
      }
      const next = poll.options.find((o) => o.id === payload.optionId);
      if (!next) return;
      next.votes++;
      poll.voters[socket.id] = payload.optionId;
      io.to(currentSlug).emit('poll:updated', room.polls);
    });

    socket.on('poll:close', (pollId: string) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p || !isModerator(p.role)) return;
      const poll = room.polls.find((x) => x.id === pollId);
      if (poll) poll.active = false;
      io.to(currentSlug).emit('poll:updated', room.polls);
    });

    // Interactive on-screen activities: Polls, Quick Questions/Quizzes, and Multi-field Forms
    socket.on(
      'activity:create',
      (
        payload: {
          type?: ActivityType;
          title?: string;
          description?: string;
          fields?: ActivityField[];
          required?: boolean;
          showResults?: boolean;
        },
        ack?: (res: { ok: boolean; activity?: LiveActivity; error?: string }) => void
      ) => {
        if (!currentSlug) return;
        const room = liveRooms.get(currentSlug);
        const p = room?.participants.get(socket.id);
        if (!room || !p || !canPresent(p.role)) {
          ack?.({ ok: false, error: 'فقط مدرس یا ارائه‌دهنده مجاز است.' });
          return;
        }
        const rawFields = Array.isArray(payload?.fields) ? payload.fields.slice(0, 20) : [];
        const cleanFields: ActivityField[] = rawFields
          .map((f, idx) => ({
            id: String(f.id || `f_${idx}`).slice(0, 40),
            label: String(f.label || '').trim().slice(0, 300),
            type: (['single', 'multi', 'text', 'textarea', 'yesno', 'rating', 'number'].includes(f.type)
              ? f.type
              : 'text') as ActivityFieldType,
            options: Array.isArray(f.options)
              ? f.options.map((o) => String(o || '').trim().slice(0, 160)).filter(Boolean).slice(0, 12)
              : undefined,
            correctOption: f.correctOption ? String(f.correctOption).trim().slice(0, 160) : undefined,
            required: f.required !== false,
            placeholder: f.placeholder ? String(f.placeholder).trim().slice(0, 160) : undefined,
          }))
          .filter((f) => f.label);
        if (!cleanFields.length) {
          ack?.({ ok: false, error: 'حداقل یک سوال یا فیلد وارد کنید.' });
          return;
        }
        const actType: ActivityType =
          payload.type === 'question' || payload.type === 'form' ? payload.type : 'poll';
        const activity: LiveActivity = {
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: actType,
          title: String(payload.title || cleanFields[0].label).trim().slice(0, 160),
          description: payload.description ? String(payload.description).trim().slice(0, 400) : undefined,
          fields: cleanFields,
          required: payload.required !== false,
          showResults: payload.showResults !== false,
          active: true,
          pushNonce: 1,
          createdBy: p.name,
          createdAt: new Date().toISOString(),
          submissions: {},
        };
        room.activities.unshift(activity);
        if (room.activities.length > 40) room.activities.pop();
        io.to(currentSlug).emit('activity:updated', room.activities);
        io.to(currentSlug).emit('activity:push', activity);
        ack?.({ ok: true, activity });
      }
    );

    socket.on(
      'activity:submit',
      (
        payload: { activityId: string; answers: Record<string, string | string[]> },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        if (!currentSlug) return;
        const room = liveRooms.get(currentSlug);
        const p = room?.participants.get(socket.id);
        if (!room || !p) return;
        const act = room.activities.find((a) => a.id === payload?.activityId);
        if (!act || !act.active) {
          ack?.({ ok: false, error: 'این فعالیت بسته شده است.' });
          return;
        }
        const cleanAnswers: Record<string, string | string[]> = {};
        let score = 0;
        let totalGradable = 0;
        for (const f of act.fields) {
          const raw = payload.answers?.[f.id];
          if (Array.isArray(raw)) {
            cleanAnswers[f.id] = raw.map((x) => String(x || '').slice(0, 200)).filter(Boolean).slice(0, 12);
          } else {
            cleanAnswers[f.id] = String(raw ?? '').trim().slice(0, 1200);
          }
          if (f.correctOption) {
            totalGradable++;
            if (cleanAnswers[f.id] === f.correctOption) score++;
          }
        }
        act.submissions[socket.id] = {
          socketId: socket.id,
          userName: p.name,
          avatarColor: p.avatarColor,
          answers: cleanAnswers,
          ...(totalGradable > 0 ? { score, totalGradable } : {}),
          submittedAt: new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }),
        };
        io.to(currentSlug).emit('activity:updated', room.activities);
        ack?.({ ok: true });
      }
    );

    socket.on('activity:close', (activityId: string) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p || !canPresent(p.role)) return;
      const act = room.activities.find((a) => a.id === String(activityId));
      if (act) {
        act.active = false;
        io.to(currentSlug).emit('activity:updated', room.activities);
      }
    });

    socket.on('activity:repush', (activityId: string) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p || !canPresent(p.role)) return;
      const act = room.activities.find((a) => a.id === String(activityId));
      if (act && act.active) {
        act.pushNonce = (act.pushNonce || 1) + 1;
        io.to(currentSlug).emit('activity:updated', room.activities);
        io.to(currentSlug).emit('activity:push', act);
      }
    });

    // Whiteboard & Magic Board
    socket.on('wb:stroke', (stroke: WhiteboardStroke) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p) return;
      if (!p.canBoard && !room.boardAllowAll && !canPresent(p.role)) return;
      if (!stroke?.id || room.strokes.some((x) => x.id === stroke.id)) return;
      const cleanStroke: WhiteboardStroke = {
        ...stroke,
        author: p.name,
        authorSocketId: socket.id,
      };
      // Guard oversized image stamps (>250KB data URL)
      if (cleanStroke.imageData && cleanStroke.imageData.length > 260_000) return;
      room.strokes.push(cleanStroke);
      if (room.strokes.length > 1500) room.strokes.shift();
      // Keep room slide snapshot aligned with active whiteboard so late joiners land right on the board!
      if (canPresent(p.role) && cleanStroke.layer === 'simple' && room.slide.mode !== 'whiteboard') {
        room.slide = {
          ...room.slide,
          mode: 'whiteboard',
          layout: 'stage',
          spotlightSocketId: null,
          updatedBy: p.name,
          syncSeq: (room.slide.syncSeq || 0) + 1,
        };
      }
      socket.to(currentSlug).emit('wb:stroke', cleanStroke);
    });

    socket.on('wb:delete', (payload: { id: string }) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p || (!p.canBoard && !room.boardAllowAll && !canPresent(p.role))) return;
      const targetId = String(payload?.id || '');
      const idx = room.strokes.findIndex((s) => s.id === targetId);
      if (idx === -1) return;
      const targetStroke = room.strokes[idx];
      if (!canPresent(p.role) && !isModerator(p.role)) {
        const isOwn = targetStroke.authorSocketId ? targetStroke.authorSocketId === socket.id : targetStroke.author === p.name;
        if (!isOwn) return;
      }
      room.strokes.splice(idx, 1);
      io.to(currentSlug).emit('wb:sync', { strokes: room.strokes });
    });

    socket.on('wb:undo', (payload: { page: number; layer: 'simple' | 'magic' | 'screen' }) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p || (!p.canBoard && !room.boardAllowAll && !canPresent(p.role))) return;
      for (let i = room.strokes.length - 1; i >= 0; i--) {
        const st = room.strokes[i];
        if (st.page === payload.page && st.layer === payload.layer) {
          if (isModerator(p.role) || canPresent(p.role) || (st.authorSocketId ? st.authorSocketId === socket.id : st.author === p.name)) {
            room.strokes.splice(i, 1);
            break;
          }
        }
      }
      io.to(currentSlug).emit('wb:sync', { strokes: room.strokes });
    });

    socket.on('wb:clear', (payload: { page: number; layer: 'simple' | 'magic' | 'screen' }) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p || !canPresent(p.role)) return;
      room.strokes = room.strokes.filter((s) => !(s.page === payload.page && s.layer === payload.layer));
      io.to(currentSlug).emit('wb:sync', { strokes: room.strokes });
    });

    // Educational Tools: Synced Countdown Timer (moderator only)
    socket.on(
      'tool:timer',
      (
        payload: {
          id?: string;
          label?: string;
          totalSec?: number;
          remainingSec?: number;
          running?: boolean;
          endsAt?: number | null;
          updatedAt?: number;
        } | null
      ) => {
        if (!currentSlug) return;
        const room = liveRooms.get(currentSlug);
        const p = room?.participants.get(socket.id);
        if (!room || !p || !isModerator(p.role)) return;
        if (!payload) {
          room.eduTimer = null;
          io.to(currentSlug).emit('tool:timer', null);
          return;
        }
        const totalSec = Math.max(5, Math.min(7200, Math.round(Number(payload.totalSec) || 60)));
        const remainingSec = Math.max(0, Math.min(7200, Math.round(Number(payload.remainingSec ?? totalSec))));
        const running = Boolean(payload.running);
        const now = Date.now();
        room.eduTimer = {
          id: String(payload.id || `tmr_${now}`).slice(0, 64),
          label: String(payload.label || 'تایمر کلاس').trim().slice(0, 50),
          totalSec,
          remainingSec,
          running,
          endsAt: running ? (typeof payload.endsAt === 'number' ? payload.endsAt : now + remainingSec * 1000) : null,
          by: p.name,
          updatedAt: now,
        };
        io.to(currentSlug).emit('tool:timer', room.eduTimer);
      }
    );

    // Educational Tools: Privacy-Safe Random Student Picker (moderator only; NEVER broadcasts pickedName to students!)
    socket.on(
      'tool:picker',
      (payload: { id?: string; pickedSocketId?: string; ts?: number } | null) => {
        if (!currentSlug) return;
        const room = liveRooms.get(currentSlug);
        const actor = room?.participants.get(socket.id);
        if (!room || !actor || !isModerator(actor.role)) return;
        if (!payload || !payload.pickedSocketId) {
          room.eduPick = null;
          room.eduPickName = null;
          io.to(currentSlug).emit('tool:picker', null);
          return;
        }
        const targetSid = String(payload.pickedSocketId);
        const target = room.participants.get(targetSid);
        if (!target) return;
        const now = Date.now();
        room.eduPick = {
          id: String(payload.id || `pk_${now}`).slice(0, 64),
          pickedSocketId: target.socketId,
          by: actor.name,
          ts: now,
        };
        room.eduPickName = target.name;
        // O(1) broadcast WITHOUT pickedName so other students NEVER receive anyone's name!
        io.to(currentSlug).emit('tool:picker', room.eduPick);
        // Unicast real name ONLY to room moderators (handles >250 mega-rooms too)
        for (const [sid, mp] of room.participants) {
          if (isModerator(mp.role)) {
            io.to(sid).emit('tool:picker-name', {
              id: room.eduPick.id,
              pickedSocketId: target.socketId,
              pickedName: target.name,
            });
          }
        }
      }
    );

    socket.on(
      'wb:config',
      (payload: {
        page?: number;
        wbPage?: number;
        totalPages?: number;
        wbTotalPages?: number;
        bg?: WhiteboardBg;
        wbBg?: WhiteboardBg;
        boardAllowAll?: boolean;
      }) => {
        if (!currentSlug) return;
        const room = liveRooms.get(currentSlug);
        const p = room?.participants.get(socket.id);
        if (!room || !p || !canPresent(p.role)) return;
        const nextPage = payload.page ?? payload.wbPage;
        const nextTotal = payload.totalPages ?? payload.wbTotalPages;
        const nextBg = payload.bg ?? payload.wbBg;
        if (nextTotal !== undefined) room.wbTotalPages = Math.max(1, Math.min(30, nextTotal));
        if (nextPage !== undefined) room.wbPage = Math.max(1, Math.min(room.wbTotalPages, nextPage));
        if (nextBg) room.wbBg = nextBg;
        if (payload.boardAllowAll !== undefined && isModerator(p.role)) {
          room.boardAllowAll = payload.boardAllowAll;
        }
        io.to(currentSlug).emit('wb:config', {
          wbPage: room.wbPage,
          wbTotalPages: room.wbTotalPages,
          wbBg: room.wbBg,
          boardAllowAll: room.boardAllowAll,
        });
      }
    );

    socket.on('wb:laser', (pos: { x: number; y: number; active: boolean }) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p || (!p.canBoard && !room.boardAllowAll && !canPresent(p.role))) return;
      socket.to(currentSlug).emit('wb:laser', { socketId: socket.id, ...pos });
    });

    // Real-time in-progress whiteboard stroke preview so guests see lines AS teacher draws (not only at the end!)
    socket.on('wb:draft', (payload: { stroke: WhiteboardStroke | null }) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p) return;
      if (p.role !== 'host' && p.stageBlocked) return;
      if (!p.canBoard && !room.boardAllowAll && !canPresent(p.role)) return;
      if (payload?.stroke?.imageData && payload.stroke.imageData.length > 260_000) return;
      socket.volatile.to(currentSlug).emit('wb:draft', {
        socketId: socket.id,
        stroke: payload?.stroke
          ? { ...payload.stroke, author: p.name, authorSocketId: socket.id }
          : null,
      });
    });

    // Slide / PDF / Media / Unified Teacher Stage Sync (every student follows what teacher activates!)
    socket.on('slide:update', (patch: Partial<SlideState>) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p || !canPresent(p.role)) return;
      // When host locked the stage or blocked this user (including admin/operator), they cannot hijack the screen!
      if (p.role !== 'host' && (room.hostOnlyStage || p.stageBlocked)) return;
      // Do not allow spotlighting a blocked user or non-host while hostOnlyStage is locked
      let safeSpotlight = patch.spotlightSocketId;
      if (safeSpotlight) {
        const spTarget = room.participants.get(safeSpotlight);
        if (!spTarget || (spTarget.role !== 'host' && (room.hostOnlyStage || spTarget.stageBlocked))) {
          safeSpotlight = null;
        }
      }
      const nextSeq = (room.slide.syncSeq || 0) + 1;
      room.slide = {
        ...room.slide,
        ...patch,
        ...(patch.spotlightSocketId !== undefined ? { spotlightSocketId: safeSpotlight } : {}),
        followLock: patch.followLock !== undefined ? Boolean(patch.followLock) : room.slide.followLock !== false,
        updatedBy: p.name,
        syncSeq: nextSeq,
      };
      io.to(currentSlug).emit('slide:update', room.slide);
    });

    // Moderation & Role upgrades
    socket.on(
      'mod:update-user',
      (
        payload: {
          targetSocketId: string;
          role?: RoomRole;
          canMic?: boolean;
          canCam?: boolean;
          canBoard?: boolean;
          canScreen?: boolean;
          stageBlocked?: boolean;
          forceMute?: boolean;
          forceCamOff?: boolean;
          lowerHand?: boolean;
          notify?: boolean;
        },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        if (!currentSlug) return;
        const room = liveRooms.get(currentSlug);
        const actor = room?.participants.get(socket.id);
        const target = room?.participants.get(payload.targetSocketId);
        if (!room || !actor || !target || !isModerator(actor.role)) {
          ack?.({ ok: false, error: 'دسترسی غیرمجاز.' });
          return;
        }
        if (target.role === 'host' && actor.role !== 'host') {
          ack?.({ ok: false, error: 'امکان تغییر سطح برگزارکننده وجود ندارد.' });
          return;
        }
        if (target.role === 'operator' && actor.role !== 'host') {
          ack?.({ ok: false, error: 'فقط برگزارکننده (مدرس) می‌تواند دسترسی ادمین/اپراتور را تغییر دهد.' });
          return;
        }
        if (payload.stageBlocked !== undefined && actor.role !== 'host') {
          ack?.({ ok: false, error: 'فقط برگزارکننده (مدرس) می‌تواند دسترسی آمدن روی صفحه را ببندد یا باز کند.' });
          return;
        }
        const prevCanMic = target.canMic;
        const prevCanCam = target.canCam;
        const prevCanScreen = target.canScreen;
        const prevCanBoard = target.canBoard;
        if (payload.role) {
          // Exact Fanotech rule: Guests cannot be promoted to Operator!
          if (payload.role === 'operator' && target.isGuest) {
            ack?.({
              ok: false,
              error: 'طبق قوانین دسترسی، کاربران میهمان امکان ارتقا به نقش اپراتور (و دسترسی ضبط ابری) را ندارند.',
            });
            return;
          }
          target.role = payload.role;
          if (payload.role === 'operator' || payload.role === 'presenter') {
            target.canMic = true;
            target.canCam = true;
            target.canBoard = true;
            target.canScreen = true;
          } else if (payload.role === 'participant' || payload.role === 'guest') {
            const wasMic = target.micOn;
            const wasCam = target.camOn;
            const wasScreen = target.screenOn;
            target.canMic = false;
            target.canCam = false;
            target.canBoard = room.boardAllowAll;
            target.canScreen = false;
            target.micOn = false;
            target.camOn = false;
            target.screenOn = false;
            if (wasMic) io.to(target.socketId).emit('mod:force-media', { kind: 'mic', enabled: false });
            if (wasCam) io.to(target.socketId).emit('mod:force-media', { kind: 'cam', enabled: false });
            if (wasScreen) io.to(target.socketId).emit('mod:force-media', { kind: 'screen', enabled: false });
          }
        }
        if (payload.canMic !== undefined) {
          target.canMic = payload.canMic;
          if (!payload.canMic && target.micOn) {
            target.micOn = false;
            io.to(target.socketId).emit('mod:force-media', { kind: 'mic', enabled: false });
          }
        }
        if (payload.canCam !== undefined) {
          target.canCam = payload.canCam;
          if (!payload.canCam && target.camOn) {
            target.camOn = false;
            io.to(target.socketId).emit('mod:force-media', { kind: 'cam', enabled: false });
          }
        }
        if (payload.canBoard !== undefined) target.canBoard = payload.canBoard;
        if (payload.canScreen !== undefined) {
          target.canScreen = payload.canScreen;
          if (!payload.canScreen && target.screenOn) {
            target.screenOn = false;
            io.to(target.socketId).emit('mod:force-media', { kind: 'screen', enabled: false });
          }
        }
        if (payload.stageBlocked !== undefined) {
          target.stageBlocked = Boolean(payload.stageBlocked);
          if (target.stageBlocked) {
            const wasCam = target.camOn;
            const wasScr = target.screenOn;
            target.canCam = false;
            target.canScreen = false;
            target.camOn = false;
            target.screenOn = false;
            if (wasCam) io.to(target.socketId).emit('mod:force-media', { kind: 'cam', enabled: false });
            if (wasScr) io.to(target.socketId).emit('mod:force-media', { kind: 'screen', enabled: false });
            if (room.slide.spotlightSocketId === target.socketId) {
              room.slide = { ...room.slide, spotlightSocketId: null, syncSeq: (room.slide.syncSeq || 0) + 1 };
              io.to(currentSlug).emit('slide:update', room.slide);
            }
          } else if (target.role === 'operator' || target.role === 'presenter') {
            target.canCam = true;
            target.canScreen = true;
          }
        }
        if (payload.forceMute) {
          target.micOn = false;
          io.to(target.socketId).emit('mod:force-media', { kind: 'mic', enabled: false });
        }
        if (payload.forceCamOff) {
          target.camOn = false;
          const hadScreen = target.screenOn;
          target.screenOn = false;
          io.to(target.socketId).emit('mod:force-media', { kind: 'cam', enabled: false });
          if (hadScreen) io.to(target.socketId).emit('mod:force-media', { kind: 'screen', enabled: false });
        }
        if (payload.lowerHand) target.handRaised = false;

        // Auto-clear satisfied permission requests & notify student if teacher manually granted mic/cam/screen
        const prevReqLen = room.permRequests.length;
        room.permRequests = room.permRequests.filter((r) => {
          if (r.socketId !== target.socketId) return true;
          if (r.kind === 'mic' && target.canMic) return false;
          if (r.kind === 'cam' && target.canCam) return false;
          if (r.kind === 'both' && target.canMic && target.canCam) return false;
          if (r.kind === 'screen' && target.canScreen) return false;
          return true;
        });
        if (room.permRequests.length !== prevReqLen) {
          io.to(currentSlug).emit('perm:requests-updated', { requests: room.permRequests });
        }

        const gained = {
          mic: (!prevCanMic && target.canMic) || Boolean(payload.notify && payload.canMic === true && target.canMic),
          cam: (!prevCanCam && target.canCam) || Boolean(payload.notify && payload.canCam === true && target.canCam),
          screen: (!prevCanScreen && target.canScreen) || Boolean(payload.notify && payload.canScreen === true && target.canScreen),
          board: (!prevCanBoard && target.canBoard) || Boolean(payload.notify && payload.canBoard === true && target.canBoard),
        };
        if (gained.mic || gained.cam || gained.screen || gained.board) {
          const allFour = gained.mic && gained.cam && gained.screen && gained.board;
          const kind: PermissionKind = allFour
            ? 'all'
            : gained.mic && gained.cam
              ? 'both'
              : gained.mic
                ? 'mic'
                : gained.cam
                  ? 'cam'
                  : gained.screen
                    ? 'screen'
                    : 'board';
          io.to(target.socketId).emit('perm:result', {
            approve: true,
            kind,
            by: actor.name,
            granted: gained,
          });
        }

        io.to(currentSlug).emit('room:participants-updated', {
          participants: serializeParticipants(room),
          activeVideos: countActiveVideos(room),
        });
        ack?.({ ok: true });
      }
    );

    // Fast server-side search for mega-rooms (>250..5,000 participants) so moderators find any student instantly!
    socket.on(
      'room:search-users',
      (
        payload: { query?: string; limit?: number },
        ack?: (res: { ok: boolean; results: LiveParticipant[]; total: number }) => void
      ) => {
        if (!currentSlug) {
          ack?.({ ok: false, results: [], total: 0 });
          return;
        }
        const room = liveRooms.get(currentSlug);
        const actor = room?.participants.get(socket.id);
        if (!room || !actor || !isModerator(actor.role)) {
          ack?.({ ok: false, results: [], total: 0 });
          return;
        }
        const q = String(payload?.query || '').trim().toLowerCase();
        const lim = Math.min(80, Math.max(10, Number(payload?.limit) || 40));
        const results: LiveParticipant[] = [];
        for (const p of room.participants.values()) {
          if (!q || p.name.toLowerCase().includes(q) || p.role.toLowerCase().includes(q)) {
            results.push(p);
            if (results.length >= lim) break;
          }
        }
        ack?.({ ok: true, results, total: room.participants.size });
      }
    );

    socket.on('mod:mute-all', () => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const actor = room?.participants.get(socket.id);
      if (!room || !actor || !isModerator(actor.role)) return;
      for (const p of room.participants.values()) {
        if (!isModerator(p.role)) {
          p.micOn = false;
          io.to(p.socketId).emit('mod:force-media', { kind: 'mic', enabled: false });
        }
      }
      io.to(currentSlug).emit('room:participants-updated', {
        participants: serializeParticipants(room),
        activeVideos: countActiveVideos(room),
      });
    });

    // 1-tap revoke ALL granted permissions (mic/cam/board/screen) for all non-moderator participants
    socket.on('mod:revoke-all-perms', (ack?: (res: { ok: boolean; count?: number }) => void) => {
      if (!currentSlug) {
        ack?.({ ok: false });
        return;
      }
      const room = liveRooms.get(currentSlug);
      const actor = room?.participants.get(socket.id);
      if (!room || !actor || !isModerator(actor.role)) {
        ack?.({ ok: false });
        return;
      }
      let revokedCount = 0;
      for (const p of room.participants.values()) {
        if (isModerator(p.role)) continue;
        const hadAny =
          p.canMic || p.canCam || p.canBoard || p.canScreen || p.micOn || p.camOn || p.screenOn || p.handRaised;
        if (!hadAny) continue;
        revokedCount++;
        const wasMic = p.micOn;
        const wasCam = p.camOn;
        const wasScreen = p.screenOn;
        p.canMic = false;
        p.canCam = false;
        p.canBoard = false;
        p.canScreen = false;
        p.micOn = false;
        p.camOn = false;
        p.screenOn = false;
        p.handRaised = false;
        if (wasMic) io.to(p.socketId).emit('mod:force-media', { kind: 'mic', enabled: false });
        if (wasCam) io.to(p.socketId).emit('mod:force-media', { kind: 'cam', enabled: false });
        if (wasScreen) io.to(p.socketId).emit('mod:force-media', { kind: 'screen', enabled: false });
      }
      if (room.boardAllowAll) {
        room.boardAllowAll = false;
        io.to(currentSlug).emit('wb:config', { allowAll: false });
      }
      if (room.permRequests.length > 0) {
        room.permRequests = [];
        io.to(currentSlug).emit('perm:requests-updated', { requests: [] });
      }
      if (room.slide.spotlightSocketId) {
        const spotP = room.participants.get(room.slide.spotlightSocketId);
        if (spotP && !isModerator(spotP.role)) {
          room.slide = { ...room.slide, spotlightSocketId: null, syncSeq: (room.slide.syncSeq || 0) + 1 };
          io.to(currentSlug).emit('slide:update', room.slide);
        }
      }
      io.to(currentSlug).emit('room:participants-updated', {
        participants: serializeParticipants(room),
        activeVideos: countActiveVideos(room),
      });
      ack?.({ ok: true, count: revokedCount });
    });

    socket.on('mod:chat-lock', (locked: boolean) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const actor = room?.participants.get(socket.id);
      if (!room || !actor || !isModerator(actor.role)) return;
      room.chatLocked = Boolean(locked);
      roomRowCache.delete(currentSlug);
      db.prepare('UPDATE rooms SET chat_locked = ? WHERE id = ?').run(room.chatLocked ? 1 : 0, room.roomId);
      io.to(currentSlug).emit('room:settings-updated', { chatLocked: room.chatLocked, hostOnlyStage: room.hostOnlyStage });
    });

    // Exclusive HOST stage lock: blocks ALL non-host users (including admins/operators/presenters) from coming onto camera/screen/stage!
    socket.on('mod:stage-lock', (hostOnly: boolean, ack?: (res: { ok: boolean; hostOnlyStage?: boolean; error?: string }) => void) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const actor = room?.participants.get(socket.id);
      if (!room || !actor || actor.role !== 'host') {
        ack?.({ ok: false, error: 'فقط برگزارکننده (مدرس) می‌تواند قفل صحنه را تغییر دهد.' });
        return;
      }
      room.hostOnlyStage = Boolean(hostOnly);
      if (room.hostOnlyStage) {
        for (const u of room.participants.values()) {
          if (u.role !== 'host') {
            if (u.camOn) {
              u.camOn = false;
              io.to(u.socketId).emit('mod:force-media', { kind: 'cam', enabled: false });
            }
            if (u.screenOn) {
              u.screenOn = false;
              io.to(u.socketId).emit('mod:force-media', { kind: 'screen', enabled: false });
            }
          }
        }
        if (room.slide.spotlightSocketId) {
          const sp = room.participants.get(room.slide.spotlightSocketId);
          if (!sp || sp.role !== 'host') {
            room.slide = { ...room.slide, spotlightSocketId: null, syncSeq: (room.slide.syncSeq || 0) + 1 };
            io.to(currentSlug).emit('slide:update', room.slide);
          }
        }
        io.to(currentSlug).emit('room:participants-updated', {
          participants: serializeParticipants(room),
          activeVideos: countActiveVideos(room),
        });
      }
      io.to(currentSlug).emit('room:settings-updated', { chatLocked: room.chatLocked, hostOnlyStage: room.hostOnlyStage });
      ack?.({ ok: true, hostOnlyStage: room.hostOnlyStage });
    });

    socket.on('mod:kick', (targetSocketId: string) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const actor = room?.participants.get(socket.id);
      const target = room?.participants.get(targetSocketId);
      if (!room || !actor || !target || !isModerator(actor.role) || target.role === 'host') return;
      io.to(targetSocketId).emit('mod:kicked', { reason: 'شما توسط برگزارکننده یا اپراتور از اتاق خارج شدید.' });
      const targetSocket = io.sockets.sockets.get(targetSocketId);
      if (targetSocket) leaveCurrentRoom(targetSocket, currentSlug, io);
    });

    // Recording status broadcast (host/operator only!)
    socket.on(
      'rec:status',
      (payload: { isRecording: boolean }, ack?: (res: { ok: boolean; error?: string }) => void) => {
        if (!currentSlug) return;
        const room = liveRooms.get(currentSlug);
        const actor = room?.participants.get(socket.id);
        if (!room || !actor) return;
        if (!isModerator(actor.role)) {
          ack?.({ ok: false, error: 'فقط برگزارکننده و اپراتورها به ضبط ابری دسترسی دارند.' });
          return;
        }
        if (payload.isRecording && !room.recordingEnabled) {
          ack?.({ ok: false, error: 'قابلیت ضبط ابری در تنظیمات این اتاق غیرفعال شده است.' });
          return;
        }
        room.isRecording = payload.isRecording;
        room.recordingBy = payload.isRecording ? actor.name : '';
        room.recordingStartedAt = payload.isRecording ? Date.now() : null;
        io.to(currentSlug).emit('rec:status', {
          isRecording: room.isRecording,
          recordingBy: room.recordingBy,
          recordingStartedAt: room.recordingStartedAt,
        });
        ack?.({ ok: true });
      }
    );

    // Teacher Start / Pause-End Class Control (gates guest entry strictly!)
    socket.on(
      'mod:class-state',
      (
        payload: { started: boolean; kickGuests?: boolean },
        ack?: (res: Record<string, unknown>) => void
      ) => {
        if (!currentSlug) return;
        const room = liveRooms.get(currentSlug);
        const mod = room?.participants.get(socket.id);
        if (!room || !mod || !isModerator(mod.role)) {
          ack?.({ ok: false, error: 'فقط مدرس یا اپراتور می‌تواند کلاس را شروع یا متوقف کند.' });
          return;
        }
        const nextStarted = Boolean(payload?.started);
        room.classStarted = nextStarted;
        room.classStartedAt = nextStarted ? room.classStartedAt || Date.now() : null;

        io.to(currentSlug).emit('room:class-state', {
          started: room.classStarted,
          startedAt: room.classStartedAt,
          by: mod.name,
        });

        // If teacher ends/pauses class with kickGuests !== false, move all non-moderators back to waiting screen
        if (!nextStarted && payload?.kickGuests !== false) {
          const toReturn: LiveParticipant[] = [];
          for (const p of room.participants.values()) {
            if (!isModerator(p.role)) toReturn.push(p);
          }
          for (const g of toReturn) {
            const gSock = io.sockets.sockets.get(g.socketId);
            room.participants.delete(g.socketId);
            room.permRequests = room.permRequests.filter((r) => r.socketId !== g.socketId);
            const dur = Math.max(1, Math.round((Date.now() - g.joinedAt) / 1000));
            if (g.attendanceId > 0) {
              pendingAttLeaves.push({ id: g.attendanceId, dur });
            } else {
              const buffered = pendingAttJoins.find((j) => j.participant === g);
              if (buffered) buffered.leftDur = dur;
            }
            if (gSock) {
              gSock.leave(currentSlug);
              gSock.emit('room:class-ended', {
                by: mod.name,
                reason: `کلاس توسط ${mod.name} متوقف شد. تا شروع مجدد در اتاق انتظار خواهید ماند.`,
              });
            }
          }
          if (toReturn.length > 0) {
            if (toReturn.length > 0) scheduleAttendanceFlush();
            io.to(currentSlug).emit('perm:requests-updated', { requests: room.permRequests });
            io.to(currentSlug).emit('room:participants-updated', {
              participants: serializeParticipants(room),
              totalParticipants: room.participants.size,
              activeVideos: countActiveVideos(room),
            });
          }
        }

        broadcastWaitStatus(io, currentSlug, room);
        ack?.({ ok: true, started: room.classStarted, startedAt: room.classStartedAt });
      }
    );

    socket.on('room:leave', () => {
      leaveWaiting();
      if (currentSlug) {
        leaveCurrentRoom(socket, currentSlug, io);
        currentSlug = null;
      }
    });

    socket.on('disconnect', () => {
      leaveWaiting();
      if (currentSlug) {
        leaveCurrentRoom(socket, currentSlug, io);
        currentSlug = null;
      }
    });
  });
}

function leaveCurrentRoom(socket: Socket, slug: string, io: Server) {
  const room = liveRooms.get(slug);
  if (!room) return;
  const p = room.participants.get(socket.id);
  if (!p) return;
  room.participants.delete(socket.id);
  const prevReqCount = room.permRequests.length;
  room.permRequests = room.permRequests.filter((r) => r.socketId !== socket.id);
  if (room.permRequests.length !== prevReqCount) {
    io.to(slug).emit('perm:requests-updated', { requests: room.permRequests });
  }
  room.lastActivityAt = Date.now();
  socket.leave(slug);
  // Clean up any targeted fallback media sub-rooms joined by this socket
  for (const joinedRoom of Array.from(socket.rooms)) {
    if (joinedRoom.startsWith(`fb:${slug}:`)) {
      socket.leave(joinedRoom);
    }
  }

  const dur = Math.max(1, Math.round((Date.now() - p.joinedAt) / 1000));
  if (p.attendanceId > 0) {
    pendingAttLeaves.push({ id: p.attendanceId, dur });
    scheduleAttendanceFlush();
  } else {
    // Still buffered in pendingAttJoins (joined & left within 250ms window) -> record duration directly
    const buffered = pendingAttJoins.find((j) => j.participant === p);
    if (buffered) buffered.leftDur = dur;
  }

  if (room.isRecording && room.recordingBy === p.name) {
    room.isRecording = false;
    room.recordingBy = '';
    room.recordingStartedAt = null;
    io.to(slug).emit('rec:status', { isRecording: false, recordingBy: '', recordingStartedAt: null });
  }

  if (room.participants.size > LARGE_ROOM_COALESCE_THRESHOLD) {
    const delay = room.participants.size > 1000 ? 350 : room.participants.size > 200 ? 200 : 120;
    scheduleParticipantsSnapshot(io, room, delay);
  } else {
    if (room.rosterFlushTimer) {
      clearTimeout(room.rosterFlushTimer);
      room.rosterFlushTimer = null;
    }
    io.to(slug).emit('room:user-left', {
      socketId: socket.id,
      name: p.name,
      participants: serializeParticipants(room),
      totalParticipants: room.participants.size,
      activeVideos: countActiveVideos(room),
      globalOnline: getTotalOnlineFast(),
    });
  }
  if (isModerator(p.role)) {
    broadcastWaitStatus(io, slug, room);
  }
}
