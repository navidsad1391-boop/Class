import type { Server, Socket } from 'socket.io';
import { db } from './db.ts';
import { verifyToken, verifyRoomTeacherToken } from './auth.ts';

export type RoomRole = 'host' | 'operator' | 'presenter' | 'participant' | 'guest';

export interface LiveParticipant {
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
  joinedAt: number;
}

export interface WhiteboardStroke {
  id: string;
  page: number;
  layer: 'simple' | 'magic';
  tool: 'pen' | 'highlighter' | 'eraser' | 'line' | 'rect' | 'circle' | 'arrow' | 'text';
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
  text?: string;
  author: string;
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
  privateToSocketId?: string;
  privateToName?: string;
  timestamp: string;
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
  mode: 'whiteboard' | 'slides' | 'media' | 'builtin';
  fileUrl: string;
  fileName: string;
  fileMime: string;
  page: number;
  totalPages: number;
  builtinDeckIndex: number;
  magicBoardOverlay: boolean;
  mediaPlaying: boolean;
  mediaTime: number;
}

export type PermissionKind = 'mic' | 'cam' | 'both' | 'screen';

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
  boardAllowAll: boolean;
  wbPage: number;
  wbTotalPages: number;
  wbBg: 'white' | 'dark' | 'grid' | 'dots' | 'lined';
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
  isRecording: boolean;
  recordingBy: string;
  recordingStartedAt: number | null;
}

const liveRooms = new Map<string, LiveRoomState>();

export function getLiveStats() {
  let totalOnline = 0;
  const perRoom: Record<string, { online: number; activeVideos: number; isRecording: boolean }> = {};
  for (const [slug, room] of liveRooms.entries()) {
    const online = room.participants.size;
    totalOnline += online;
    const activeVideos = countActiveVideos(room);
    perRoom[slug] = { online, activeVideos, isRecording: room.isRecording };
  }
  return { totalOnline, activeRoomsCount: [...liveRooms.values()].filter((r) => r.participants.size > 0).length, perRoom };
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
  return [...room.participants.values()];
}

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
      isRecording: false,
      recordingBy: '',
      recordingStartedAt: null,
    };
    liveRooms.set(row.slug, state);
  } else {
    state.maxCameras = row.max_cameras;
    state.recordingEnabled = row.recording_enabled === 1;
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
          const roomRow = db
            .prepare('SELECT * FROM rooms WHERE slug = ?')
            .get(slug) as
            | {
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
                welcome_message: string;
              }
            | undefined;

          if (!roomRow) {
            ack?.({ ok: false, error: 'اتاق مورد نظر یافت نشد.' });
            return;
          }

          const roomTeacher = payload.token ? verifyRoomTeacherToken(payload.token, roomRow.id) : null;
          const authUser = !roomTeacher && payload.token ? verifyToken(payload.token) : null;

          if (roomRow.password && roomRow.password !== String(payload.password || '')) {
            const canBypassPassword =
              Boolean(roomTeacher) ||
              Boolean(
                authUser &&
                  (authUser.id === roomRow.owner_id || authUser.role === 'admin' || authUser.role === 'operator')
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

          // Check organization concurrent online users limit across ALL rooms!
          const org = db
            .prepare('SELECT max_concurrent_users, plan_name FROM org_settings WHERE id = 1')
            .get() as { max_concurrent_users: number; plan_name: string };
          const stats = getLiveStats();
          if (stats.totalOnline >= org.max_concurrent_users) {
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

            if (authUser.id === roomRow.owner_id || authUser.role === 'admin') {
              role = 'host';
            } else {
              const memberRow = db
                .prepare('SELECT room_role FROM room_members WHERE room_id = ? AND (user_id = ? OR email = ?)')
                .get(roomRow.id, authUser.id, authUser.email) as { room_role: RoomRole } | undefined;
              if (memberRow) {
                role = memberRow.room_role;
              } else if (authUser.role === 'operator') {
                role = 'operator';
              } else {
                role = 'participant';
              }
            }
          }

          const room = getOrCreateLiveRoom(roomRow);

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
          const attId = Number(
            db
              .prepare(
                `INSERT INTO room_attendance (room_id, user_id, display_name, room_role) VALUES (?, ?, ?, ?)`
              )
              .run(roomRow.id, userId, displayName, role).lastInsertRowid
          );

          const participant: LiveParticipant = {
            socketId: socket.id,
            userId,
            attendanceId: attId,
            name: displayName,
            email,
            avatarColor,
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

          const newGlobalOnline = getLiveStats().totalOnline;
          socket.to(roomRow.slug).emit('room:user-joined', {
            participant,
            participants: serializeParticipants(room),
            activeVideos: countActiveVideos(room),
            globalOnline: newGlobalOnline,
          });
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
              permRequests: room.permRequests,
              messages: room.messages.filter(
                (m) => !m.privateToSocketId || m.privateToSocketId === socket.id || m.senderSocketId === socket.id
              ),
              qa: room.qa,
              polls: room.polls,
              isRecording: room.isRecording,
              recordingBy: room.recordingBy,
              recordingStartedAt: room.recordingStartedAt,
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
          if (payload.enabled && !p.canMic && !isModerator(p.role)) {
            ack?.({ ok: false, error: 'دسترسی میکروفون برای شما فعال نیست. دست خود را بالا ببرید.' });
            return;
          }
          p.micOn = payload.enabled;
        } else if (payload.kind === 'cam') {
          if (payload.enabled && !p.canCam && !isModerator(p.role)) {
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
          if (payload.enabled && !p.canScreen && !isModerator(p.role)) {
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

    // Strict-NAT Relay Media Fallback (scoped to same room + strictly permission-gated)
    socket.on('media:fallback-sub', (payload: { to: string; streamType?: 'cam' | 'screen'; enabled: boolean }) => {
      if (!currentSlug || !payload?.to) return;
      const room = liveRooms.get(currentSlug);
      if (!room || !room.participants.has(payload.to)) return;
      io.to(payload.to).emit('media:fallback-sub', {
        from: socket.id,
        streamType: payload.streamType || 'cam',
        enabled: Boolean(payload.enabled),
      });
    });
    socket.on('media:frame', (payload: { to?: string; streamType?: 'cam' | 'screen'; data: string; seq?: number }) => {
      if (!currentSlug || typeof payload?.data !== 'string' || payload.data.length > 36_000) return;
      const room = liveRooms.get(currentSlug);
      const sender = room?.participants.get(socket.id);
      if (!room || !sender) return;
      const st = payload.streamType || 'cam';
      if (!isModerator(sender.role)) {
        if (st === 'screen' && !sender.canScreen) return;
        if (st === 'cam' && !sender.canCam) return;
      }
      const pkt = { from: socket.id, streamType: st, data: payload.data, seq: payload.seq };
      // Use volatile emit so congested sockets drop stale video frames instead of building lag!
      if (payload.to && room.participants.has(payload.to)) {
        io.to(payload.to).volatile.emit('media:frame', pkt);
      } else {
        socket.to(currentSlug).volatile.emit('media:frame', pkt);
      }
    });
    socket.on('media:audio-chunk', (payload: { to?: string; pcm: string; sampleRate?: number; seq?: number }) => {
      if (!currentSlug || typeof payload?.pcm !== 'string' || payload.pcm.length > 16_000) return;
      const room = liveRooms.get(currentSlug);
      const sender = room?.participants.get(socket.id);
      if (!room || !sender) return;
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
        socket.to(currentSlug).emit('media:audio-chunk', pkt);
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
        payload: { targetSocketId: string; kind: PermissionKind; approve: boolean; grantBoth?: boolean },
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
        const effectiveKind: PermissionKind =
          payload.grantBoth ? 'both' : payload.kind === 'cam' || payload.kind === 'both' || payload.kind === 'screen' ? payload.kind : 'mic';

        room.permRequests = room.permRequests.filter((r) => {
          if (r.socketId !== payload.targetSocketId) return true;
          if (effectiveKind === 'both' && (r.kind === 'mic' || r.kind === 'cam' || r.kind === 'both')) return false;
          return r.kind !== payload.kind;
        });

        if (target && payload.approve) {
          if (effectiveKind === 'mic' || effectiveKind === 'both') target.canMic = true;
          if (effectiveKind === 'cam' || effectiveKind === 'both') target.canCam = true;
          if (effectiveKind === 'screen') target.canScreen = true;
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
      if (!currentSlug) return;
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

    // Chat (public + private + file attachments)
    socket.on(
      'chat:send',
      (
        payload: { text: string; fileUrl?: string; fileName?: string; fileMime?: string; toSocketId?: string },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        if (!currentSlug) return;
        const room = liveRooms.get(currentSlug);
        const p = room?.participants.get(socket.id);
        if (!room || !p) return;

        if (room.chatLocked && !isModerator(p.role)) {
          ack?.({ ok: false, error: 'چت توسط مدرس/اپراتور قفل شده است.' });
          return;
        }
        const text = String(payload.text || '').trim().slice(0, 2000);
        if (!text && !payload.fileUrl) return;

        let targetName: string | undefined;
        if (payload.toSocketId) {
          const target = room.participants.get(payload.toSocketId);
          if (!target) {
            ack?.({ ok: false, error: 'کاربر مقصد دیگر آنلاین نیست.' });
            return;
          }
          targetName = target.name;
        }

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
          privateToSocketId: payload.toSocketId || undefined,
          privateToName: targetName,
          timestamp: new Date().toISOString(),
        };
        room.messages.push(msg);
        if (room.messages.length > 300) room.messages.shift();

        if (payload.toSocketId) {
          socket.emit('chat:message', msg);
          if (payload.toSocketId !== socket.id) {
            io.to(payload.toSocketId).emit('chat:message', msg);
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

    // Whiteboard & Magic Board
    socket.on('wb:stroke', (stroke: WhiteboardStroke) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p) return;
      if (!p.canBoard && !room.boardAllowAll && !canPresent(p.role)) return;
      room.strokes.push(stroke);
      if (room.strokes.length > 1500) room.strokes.shift();
      socket.to(currentSlug).emit('wb:stroke', stroke);
    });

    socket.on('wb:undo', (payload: { page: number; layer: 'simple' | 'magic' }) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p || (!p.canBoard && !room.boardAllowAll && !canPresent(p.role))) return;
      for (let i = room.strokes.length - 1; i >= 0; i--) {
        if (room.strokes[i].page === payload.page && room.strokes[i].layer === payload.layer) {
          room.strokes.splice(i, 1);
          break;
        }
      }
      io.to(currentSlug).emit('wb:sync', { strokes: room.strokes });
    });

    socket.on('wb:clear', (payload: { page: number; layer: 'simple' | 'magic' }) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p || !canPresent(p.role)) return;
      room.strokes = room.strokes.filter((s) => !(s.page === payload.page && s.layer === payload.layer));
      io.to(currentSlug).emit('wb:sync', { strokes: room.strokes });
    });

    socket.on('wb:config', (payload: { page?: number; totalPages?: number; bg?: LiveRoomState['wbBg']; boardAllowAll?: boolean }) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p || !canPresent(p.role)) return;
      if (payload.page !== undefined) room.wbPage = Math.max(1, payload.page);
      if (payload.totalPages !== undefined) room.wbTotalPages = Math.max(1, Math.min(30, payload.totalPages));
      if (payload.bg) room.wbBg = payload.bg;
      if (payload.boardAllowAll !== undefined && isModerator(p.role)) {
        room.boardAllowAll = payload.boardAllowAll;
      }
      io.to(currentSlug).emit('wb:config', {
        wbPage: room.wbPage,
        wbTotalPages: room.wbTotalPages,
        wbBg: room.wbBg,
        boardAllowAll: room.boardAllowAll,
      });
    });

    socket.on('wb:laser', (pos: { x: number; y: number; active: boolean }) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p || (!p.canBoard && !room.boardAllowAll && !canPresent(p.role))) return;
      socket.to(currentSlug).emit('wb:laser', { socketId: socket.id, ...pos });
    });

    // Slide / PDF / Media sync
    socket.on('slide:update', (patch: Partial<SlideState>) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const p = room?.participants.get(socket.id);
      if (!room || !p || !canPresent(p.role)) return;
      room.slide = { ...room.slide, ...patch };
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
          forceMute?: boolean;
          forceCamOff?: boolean;
          lowerHand?: boolean;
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

        io.to(currentSlug).emit('room:participants-updated', {
          participants: serializeParticipants(room),
          activeVideos: countActiveVideos(room),
        });
        ack?.({ ok: true });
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

    socket.on('mod:chat-lock', (locked: boolean) => {
      if (!currentSlug) return;
      const room = liveRooms.get(currentSlug);
      const actor = room?.participants.get(socket.id);
      if (!room || !actor || !isModerator(actor.role)) return;
      room.chatLocked = Boolean(locked);
      db.prepare('UPDATE rooms SET chat_locked = ? WHERE id = ?').run(room.chatLocked ? 1 : 0, room.roomId);
      io.to(currentSlug).emit('room:settings-updated', { chatLocked: room.chatLocked });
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
            try {
              db.prepare(`UPDATE room_attendance SET left_at = datetime('now'), duration_seconds = ? WHERE id = ?`).run(
                dur,
                g.attendanceId
              );
            } catch {
              // ignore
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
            io.to(currentSlug).emit('perm:requests-updated', { requests: room.permRequests });
            io.to(currentSlug).emit('room:participants-updated', {
              participants: serializeParticipants(room),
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
  socket.leave(slug);

  const dur = Math.max(1, Math.round((Date.now() - p.joinedAt) / 1000));
  try {
    db.prepare(`UPDATE room_attendance SET left_at = datetime('now'), duration_seconds = ? WHERE id = ?`).run(
      dur,
      p.attendanceId
    );
  } catch {
    // ignore
  }

  if (room.isRecording && room.recordingBy === p.name) {
    room.isRecording = false;
    room.recordingBy = '';
    room.recordingStartedAt = null;
    io.to(slug).emit('rec:status', { isRecording: false, recordingBy: '', recordingStartedAt: null });
  }

  io.to(slug).emit('room:user-left', {
    socketId: socket.id,
    name: p.name,
    participants: serializeParticipants(room),
    activeVideos: countActiveVideos(room),
    globalOnline: getLiveStats().totalOnline,
  });
  if (isModerator(p.role)) {
    broadcastWaitStatus(io, slug, room);
  }
}
