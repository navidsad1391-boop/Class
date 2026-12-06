/**
 * Serverless Real-Time Classroom Socket for GitHub Pages static deployment.
 * Mirrors the exact Socket.IO contract of `server/socket.ts` using:
 *  1. BroadcastChannel (0ms same-browser multi-tab sync, works offline)
 *  2. Minimal zero-dependency MQTT v3.1.1 over WSS with automatic failover across public relays
 *     on a private SHA-256 topic derived from the room's dedicated secret relay key (`rk`).
 * Supports real cross-device WebRTC (cam/mic/screen), whiteboard, magic board, slides/Word/image,
 * chat (public & private), Q&A, polls, reactions, hand raises, moderation, and attendance!
 */
import type {
  ChatMessage,
  LiveParticipant,
  PollItem,
  QAItem,
  RoomRole,
  SlideState,
  WhiteboardStroke,
} from '../types';
import { hashPasswordSalted, randomId, sha256Hex } from './hash';
import {
  closeStaticAttendance,
  getOrgSettingsStatic,
  getStoredRoomBySlug,
  recordStaticAttendance,
  verifyLocalRoomTeacherToken,
  verifyLocalUserToken,
  type StoredRoom,
} from './staticBackend';

export interface RoomSocketLike {
  id: string;
  on(event: string, fn: (...args: any[]) => void): this;
  off?(event: string, fn?: (...args: any[]) => void): this;
  emit(event: string, ...args: any[]): unknown;
  disconnect(): void;
}

const WSS_BROKERS = [
  { name: 'EMQX', url: 'wss://broker.emqx.io:8084/mqtt' },
  { name: 'HiveMQ', url: 'wss://broker.hivemq.com:8884/mqtt' },
  { name: 'Mosquitto', url: 'wss://test.mosquitto.org:8081/mqtt' },
];

const CHUNK_SIZE = 38_000;

// ---- Minimal OASIS MQTT v3.1.1 binary packet helpers ----
const te = new TextEncoder();
const td = new TextDecoder();

function encodeVarLen(len: number): number[] {
  const out: number[] = [];
  let x = len;
  do {
    let b = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) b |= 0x80;
    out.push(b);
  } while (x > 0);
  return out;
}

function encodeMqttStr(s: string): Uint8Array {
  const bytes = te.encode(s);
  const out = new Uint8Array(2 + bytes.length);
  out[0] = (bytes.length >> 8) & 0xff;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

function buildPacket(headerByte: number, bodyParts: Uint8Array[]): Uint8Array {
  let remLen = 0;
  for (const part of bodyParts) remLen += part.length;
  const vl = encodeVarLen(remLen);
  const pkt = new Uint8Array(1 + vl.length + remLen);
  pkt[0] = headerByte;
  for (let i = 0; i < vl.length; i++) pkt[1 + i] = vl[i];
  let off = 1 + vl.length;
  for (const part of bodyParts) {
    pkt.set(part, off);
    off += part.length;
  }
  return pkt;
}

export function mqttEncodeConnect(clientId: string, keepAliveSec = 30): Uint8Array {
  const proto = encodeMqttStr('MQTT');
  const flags = new Uint8Array([4, 0x02, (keepAliveSec >> 8) & 0xff, keepAliveSec & 0xff]); // v3.1.1, CleanSession=1
  const cid = encodeMqttStr(clientId);
  return buildPacket(0x10, [proto, flags, cid]);
}

export function mqttEncodeSubscribe(packetId: number, topic: string): Uint8Array {
  const pid = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const t = encodeMqttStr(topic);
  const qos = new Uint8Array([0]);
  return buildPacket(0x82, [pid, t, qos]);
}

export function mqttEncodePublish(topic: string, payload: string): Uint8Array {
  return buildPacket(0x30, [encodeMqttStr(topic), te.encode(payload)]);
}

export function mqttDecodePackets(
  buf: Uint8Array
): { packets: Array<{ type: number; topic?: string; payload?: string }>; rest: Uint8Array } {
  const packets: Array<{ type: number; topic?: string; payload?: string }> = [];
  let off = 0;
  while (off + 2 <= buf.length) {
    const header = buf[off];
    const type = (header >> 4) & 0x0f;
    let mult = 1;
    let remLen = 0;
    let pos = off + 1;
    let complete = false;
    while (pos < buf.length && mult <= 128 * 128 * 128) {
      const b = buf[pos++];
      remLen += (b & 0x7f) * mult;
      if ((b & 0x80) === 0) {
        complete = true;
        break;
      }
      mult *= 128;
    }
    if (!complete || pos + remLen > buf.length) break;
    if (type === 3) {
      // PUBLISH
      const qos = (header >> 1) & 0x03;
      if (remLen >= 2) {
        const tLen = (buf[pos] << 8) | buf[pos + 1];
        const tStart = pos + 2;
        const pStart = tStart + tLen + (qos > 0 ? 2 : 0);
        if (pStart <= pos + remLen) {
          packets.push({
            type,
            topic: td.decode(buf.subarray(tStart, tStart + tLen)),
            payload: td.decode(buf.subarray(pStart, pos + remLen)),
          });
        }
      }
    } else {
      packets.push({ type });
    }
    off = pos + remLen;
  }
  return { packets, rest: off === 0 ? buf : buf.slice(off) };
}

class MiniMqttRelay {
  private topic: string;
  private onMsg: (payload: string) => void;
  private onStatus: (state: 'connecting' | 'connected' | 'local', broker?: string) => void;
  private ws: WebSocket | null = null;
  private closed = false;
  private brokerIdx = 0;
  private connected = false;
  private rxBuf: Uint8Array = new Uint8Array(0);
  private pingTimer: number | null = null;
  private retryTimer: number | null = null;
  private connectTimeout: number | null = null;
  private queue: string[] = [];

  constructor(
    topic: string,
    onMsg: (payload: string) => void,
    onStatus: (state: 'connecting' | 'connected' | 'local', broker?: string) => void
  ) {
    this.topic = topic;
    this.onMsg = onMsg;
    this.onStatus = onStatus;
    this.dial();
  }

  private dial() {
    if (this.closed) return;
    const broker = WSS_BROKERS[this.brokerIdx % WSS_BROKERS.length];
    this.onStatus('connecting', broker.name);
    try {
      const ws = new WebSocket(broker.url, 'mqtt');
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      this.rxBuf = new Uint8Array(0);

      this.connectTimeout = window.setTimeout(() => {
        if (!this.connected && this.ws === ws) {
          try {
            ws.close();
          } catch {
            // ignore
          }
        }
      }, 6500);

      ws.onopen = () => {
        if (this.closed || this.ws !== ws) return;
        ws.send(mqttEncodeConnect(`nc_${randomId(14)}`, 28));
      };

      ws.onmessage = (ev) => {
        if (this.closed || this.ws !== ws) return;
        const incoming = new Uint8Array(ev.data as ArrayBuffer);
        const merged = new Uint8Array(this.rxBuf.length + incoming.length);
        merged.set(this.rxBuf);
        merged.set(incoming, this.rxBuf.length);
        const { packets, rest } = mqttDecodePackets(merged);
        this.rxBuf = rest;

        for (const pkt of packets) {
          if (pkt.type === 2) {
            // CONNACK
            if (this.connectTimeout) clearTimeout(this.connectTimeout);
            this.connected = true;
            ws.send(mqttEncodeSubscribe(1, this.topic));
            this.onStatus('connected', broker.name);
            while (this.queue.length > 0) {
              const raw = this.queue.shift()!;
              ws.send(mqttEncodePublish(this.topic, raw));
            }
            if (this.pingTimer) clearInterval(this.pingTimer);
            this.pingTimer = window.setInterval(() => {
              if (this.ws && this.ws.readyState === WebSocket.OPEN) {
                this.ws.send(new Uint8Array([0xc0, 0x00])); // PINGREQ
              }
            }, 22000);
          } else if (pkt.type === 3 && pkt.payload) {
            this.onMsg(pkt.payload);
          }
        }
      };

      ws.onerror = () => {
        // handled in onclose
      };

      ws.onclose = () => {
        if (this.connectTimeout) clearTimeout(this.connectTimeout);
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.connected = false;
        if (this.closed) return;
        this.brokerIdx += 1;
        this.onStatus('local');
        this.retryTimer = window.setTimeout(() => this.dial(), 1800);
      };
    } catch {
      this.brokerIdx += 1;
      this.onStatus('local');
      this.retryTimer = window.setTimeout(() => this.dial(), 2500);
    }
  }

  publish(payload: string) {
    if (this.closed) return;
    if (this.connected && this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(mqttEncodePublish(this.topic, payload));
      } catch {
        // ignore transient send error
      }
    } else if (this.queue.length < 30) {
      this.queue.push(payload);
    }
  }

  close() {
    this.closed = true;
    if (this.connectTimeout) clearTimeout(this.connectTimeout);
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) this.ws.send(new Uint8Array([0xe0, 0x00])); // DISCONNECT
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}

interface WireEnvelope {
  mid: string;
  from: string;
  to?: string;
  ev: string;
  d: any;
}

const AVATAR_COLORS = ['#06b6d4', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899', '#3b82f6'];

export function createStaticRoomSocket(): RoomSocketLike {
  const id = `peer_${randomId(10)}`;
  const listeners = new Map<string, Set<(...args: any[]) => void>>();
  const seenMids = new Set<string>();
  const chunkBuckets = new Map<string, { total: number; parts: string[]; ts: number }>();

  let disconnected = false;
  let roomRow: StoredRoom | null = null;
  let self: LiveParticipant | null = null;
  let bc: BroadcastChannel | null = null;
  let relay: MiniMqttRelay | null = null;
  let heartbeatTimer: number | null = null;
  let pruneTimer: number | null = null;
  let syncedOnce = false;

  const peers = new Map<string, { p: LiveParticipant; lastSeen: number }>();
  let strokes: WhiteboardStroke[] = [];
  let wbPage = 1;
  let wbTotalPages = 3;
  let wbBg: 'white' | 'grid' | 'dark' | 'lined' = 'white';
  let boardAllowAll = false;
  let chatLocked = false;
  let isRecording = false;
  let recordingBy = '';
  let messages: ChatMessage[] = [];
  let qa: QAItem[] = [];
  let polls: PollItem[] = [];
  let slide: SlideState = {
    mode: 'builtin',
    fileUrl: '',
    fileName: 'اسلایدهای خوش‌آمدگویی نویدکلاس',
    fileMime: '',
    page: 1,
    totalPages: 4,
    builtinDeckIndex: 0,
    magicBoardOverlay: false,
    mediaPlaying: false,
    mediaTime: 0,
  };

  const trigger = (event: string, ...args: any[]) => {
    const set = listeners.get(event);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        fn(...args);
      } catch {
        // isolate listener error
      }
    }
  };

  const isMod = (p: LiveParticipant | null) => Boolean(p && (p.role === 'host' || p.role === 'operator'));
  const canPresent = (p: LiveParticipant | null) =>
    Boolean(p && (p.role === 'host' || p.role === 'operator' || p.role === 'presenter'));

  const getParticipantsList = (): LiveParticipant[] => {
    const list: LiveParticipant[] = [];
    if (self) list.push(self);
    for (const entry of peers.values()) {
      if (entry.p.socketId !== id) list.push(entry.p);
    }
    return list.sort((a, b) => a.joinedAt - b.joinedAt);
  };

  const countActiveVideos = (): number => {
    let n = 0;
    for (const p of getParticipantsList()) {
      if (p.camOn) n++;
      if (p.screenOn) n++;
    }
    if (slide.magicBoardOverlay && slide.mode !== 'whiteboard') n++;
    return n;
  };

  const sendWire = (ev: string, d: any, to?: string) => {
    if (disconnected) return;
    const env: WireEnvelope = { mid: `${id}_${randomId(8)}`, from: id, ev, d };
    if (to) env.to = to;
    seenMids.add(env.mid);
    if (seenMids.size > 800) {
      const first = seenMids.values().next().value;
      if (first) seenMids.delete(first);
    }
    const raw = JSON.stringify(env);

    // Local cross-tab channel
    try {
      bc?.postMessage(raw);
    } catch {
      // ignore
    }

    // Remote WSS MQTT broker (auto-chunk payloads > 38KB so images/Word docs flow cleanly)
    if (relay) {
      if (raw.length <= CHUNK_SIZE) {
        relay.publish(raw);
      } else {
        const cid = randomId(10);
        const total = Math.ceil(raw.length / CHUNK_SIZE);
        for (let i = 0; i < total; i++) {
          relay.publish(
            JSON.stringify({
              __c: cid,
              i,
              n: total,
              f: id,
              p: raw.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE),
            })
          );
        }
      }
    }
  };

  const handleRaw = (raw: string) => {
    if (disconnected || !self) return;
    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }

    // Reassemble chunked message
    if (parsed && typeof parsed.__c === 'string') {
      if (parsed.f === id) return;
      let b = chunkBuckets.get(parsed.__c);
      if (!b) {
        b = { total: Number(parsed.n), parts: new Array(Number(parsed.n)), ts: Date.now() };
        chunkBuckets.set(parsed.__c, b);
      }
      b.parts[Number(parsed.i)] = String(parsed.p || '');
      if (b.parts.every((x) => typeof x === 'string')) {
        chunkBuckets.delete(parsed.__c);
        handleRaw(b.parts.join(''));
      }
      return;
    }

    const env = parsed as WireEnvelope;
    if (!env || !env.mid || !env.ev || env.from === id) return;
    if (env.to && env.to !== id) return;
    if (seenMids.has(env.mid)) return;
    seenMids.add(env.mid);

    const existingPeer = peers.get(env.from);
    if (existingPeer) existingPeer.lastSeen = Date.now();

    switch (env.ev) {
      case 'hello': {
        const p = env.d?.participant as LiveParticipant | undefined;
        if (!p || p.socketId === id) return;
        const isNew = !peers.has(p.socketId);
        peers.set(p.socketId, { p, lastSeen: Date.now() });
        const list = getParticipantsList();
        if (isNew) {
          // Introduce ourselves back right away
          sendWire('here', { participant: self }, p.socketId);
          // Respond with state snapshot if we're host or earliest joiner
          const oldest = list[0];
          if (self.role === 'host' || (oldest && oldest.socketId === id)) {
            sendWire(
              'sync-res',
              { strokes, wbPage, wbTotalPages, wbBg, boardAllowAll, chatLocked, slide, messages: messages.slice(-60), qa, polls, isRecording, recordingBy },
              p.socketId
            );
          }
          trigger('room:user-joined', {
            participant: p,
            participants: list,
            activeVideos: countActiveVideos(),
            globalOnline: list.length,
          });
        } else {
          trigger('room:participants-updated', { participants: list, activeVideos: countActiveVideos() });
        }
        break;
      }
      case 'here':
      case 'hb': {
        const p = env.d?.participant as LiveParticipant | undefined;
        if (!p || p.socketId === id) return;
        const isNew = !peers.has(p.socketId);
        peers.set(p.socketId, { p, lastSeen: Date.now() });
        const list = getParticipantsList();
        if (isNew) {
          trigger('room:user-joined', {
            participant: p,
            participants: list,
            activeVideos: countActiveVideos(),
            globalOnline: list.length,
          });
        } else if (env.ev === 'here') {
          trigger('room:participants-updated', { participants: list, activeVideos: countActiveVideos() });
        }
        break;
      }
      case 'bye': {
        if (peers.delete(env.from)) {
          const list = getParticipantsList();
          trigger('room:user-left', {
            socketId: env.from,
            participants: list,
            activeVideos: countActiveVideos(),
            globalOnline: list.length,
          });
        }
        break;
      }
      case 'sync-res': {
        if (syncedOnce) return;
        syncedOnce = true;
        const s = env.d;
        if (Array.isArray(s.strokes)) {
          strokes = s.strokes;
          trigger('wb:sync', { strokes });
        }
        if (s.wbPage) {
          wbPage = s.wbPage;
          wbTotalPages = s.wbTotalPages || wbTotalPages;
          wbBg = s.wbBg || wbBg;
          boardAllowAll = Boolean(s.boardAllowAll);
          trigger('wb:config', { wbPage, wbTotalPages, wbBg, boardAllowAll });
        }
        if (s.slide) {
          slide = s.slide;
          trigger('slide:update', slide);
        }
        if (typeof s.chatLocked === 'boolean') {
          chatLocked = s.chatLocked;
          trigger('room:settings-updated', { chatLocked });
        }
        if (Array.isArray(s.messages) && messages.length === 0) {
          messages = s.messages;
          for (const m of messages) trigger('chat:message', m);
        }
        if (Array.isArray(s.qa)) {
          qa = s.qa;
          trigger('qa:updated', qa);
        }
        if (Array.isArray(s.polls)) {
          polls = s.polls;
          trigger('poll:updated', polls);
        }
        if (typeof s.isRecording === 'boolean') {
          isRecording = s.isRecording;
          recordingBy = String(s.recordingBy || '');
          trigger('rec:status', { isRecording, recordingBy });
        }
        break;
      }
      case 'p:update': {
        const p = env.d?.participant as LiveParticipant | undefined;
        if (!p || p.socketId === id) return;
        peers.set(p.socketId, { p, lastSeen: Date.now() });
        trigger('room:participants-updated', {
          participants: getParticipantsList(),
          activeVideos: countActiveVideos(),
        });
        break;
      }
      case 'user:hand-raised': {
        trigger('user:hand-raised', env.d);
        break;
      }
      case 'room:reaction': {
        trigger('room:reaction', env.d);
        break;
      }
      case 'chat:message': {
        const msg = env.d as ChatMessage;
        messages = [...messages.slice(-149), msg];
        trigger('chat:message', msg);
        break;
      }
      case 'qa:updated': {
        qa = env.d as QAItem[];
        trigger('qa:updated', qa);
        break;
      }
      case 'poll:updated': {
        polls = env.d as PollItem[];
        trigger('poll:updated', polls);
        break;
      }
      case 'wb:stroke': {
        const st = env.d as WhiteboardStroke;
        strokes = [...strokes, st];
        trigger('wb:stroke', st);
        break;
      }
      case 'wb:sync': {
        strokes = (env.d?.strokes || []) as WhiteboardStroke[];
        trigger('wb:sync', { strokes });
        break;
      }
      case 'wb:config': {
        wbPage = env.d.wbPage ?? wbPage;
        wbTotalPages = env.d.wbTotalPages ?? wbTotalPages;
        wbBg = env.d.wbBg ?? wbBg;
        boardAllowAll = Boolean(env.d.boardAllowAll);
        trigger('wb:config', { wbPage, wbTotalPages, wbBg, boardAllowAll });
        break;
      }
      case 'wb:laser': {
        const sender = peers.get(env.from)?.p;
        if (sender && (canPresent(sender) || boardAllowAll)) {
          trigger('wb:laser', { ...env.d, socketId: env.from });
        }
        break;
      }
      case 'slide:update': {
        const sender = peers.get(env.from)?.p;
        if (sender && canPresent(sender)) {
          slide = { ...slide, ...env.d };
          trigger('slide:update', slide);
        }
        break;
      }
      case 'room:settings-updated': {
        const sender = peers.get(env.from)?.p;
        if (sender && isMod(sender)) {
          if (typeof env.d.chatLocked === 'boolean') chatLocked = env.d.chatLocked;
          trigger('room:settings-updated', { chatLocked });
        }
        break;
      }
      case 'rec:status': {
        isRecording = Boolean(env.d.isRecording);
        recordingBy = String(env.d.recordingBy || '');
        trigger('rec:status', { isRecording, recordingBy });
        break;
      }
      case 'mod:apply': {
        const sender = peers.get(env.from)?.p;
        if (!sender || !isMod(sender)) return;
        const patch = env.d as Partial<LiveParticipant>;
        const prevRole = self.role;
        const wasMic = self.micOn;
        const wasCam = self.camOn;
        const wasScreen = self.screenOn;
        Object.assign(self, patch);
        if (patch.role === 'guest' && prevRole !== 'guest') {
          self.canMic = false;
          self.canCam = false;
          self.canScreen = false;
          self.canBoard = false;
        }
        if (wasMic && (!self.canMic || patch.micOn === false)) {
          self.micOn = false;
          trigger('mod:force-media', { kind: 'mic' });
        }
        if (wasCam && (!self.canCam || patch.camOn === false)) {
          self.camOn = false;
          trigger('mod:force-media', { kind: 'cam' });
        }
        if (wasScreen && (!self.canScreen || patch.screenOn === false)) {
          self.screenOn = false;
          trigger('mod:force-media', { kind: 'screen' });
        }
        sendWire('p:update', { participant: self });
        trigger('room:participants-updated', { participants: getParticipantsList(), activeVideos: countActiveVideos() });
        break;
      }
      case 'mod:mute-all': {
        const sender = peers.get(env.from)?.p;
        if (!sender || !isMod(sender) || isMod(self)) return;
        if (self.micOn) {
          self.micOn = false;
          trigger('mod:force-media', { kind: 'mic' });
          sendWire('p:update', { participant: self });
          trigger('room:participants-updated', { participants: getParticipantsList(), activeVideos: countActiveVideos() });
        }
        break;
      }
      case 'mod:kick': {
        const sender = peers.get(env.from)?.p;
        if (!sender || !isMod(sender)) return;
        trigger('mod:kicked', { reason: 'شما توسط مدرس/اپراتور از کلاس خارج شدید.' });
        break;
      }
      case 'webrtc:offer':
      case 'webrtc:answer':
      case 'webrtc:ice': {
        trigger(env.ev, { ...env.d, from: env.from });
        break;
      }
    }
  };

  const onUnload = () => {
    if (self) {
      sendWire('bye', {});
      closeStaticAttendance(self.attendanceId, self.joinedAt);
    }
  };

  const cleanup = () => {
    if (disconnected) return;
    disconnected = true;
    window.removeEventListener('beforeunload', onUnload);
    if (self) {
      try {
        bc?.postMessage(JSON.stringify({ mid: `${id}_bye`, from: id, ev: 'bye', d: {} }));
        relay?.publish(JSON.stringify({ mid: `${id}_bye`, from: id, ev: 'bye', d: {} }));
      } catch {
        // ignore
      }
      closeStaticAttendance(self.attendanceId, self.joinedAt);
    }
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (pruneTimer) clearInterval(pruneTimer);
    bc?.close();
    relay?.close();
    bc = null;
    relay = null;
  };

  const socket: RoomSocketLike = {
    id,
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
      return this;
    },
    off(event, fn) {
      if (!fn) listeners.delete(event);
      else listeners.get(event)?.delete(fn);
      return this;
    },
    emit(event, ...args) {
      const ack = typeof args[args.length - 1] === 'function' ? args[args.length - 1] : null;
      const payload = ack ? args[0] : args[0];

      if (event === 'room:join') {
        const { slug, token, guestName, password } = (payload || {}) as {
          slug: string;
          token?: string;
          guestName?: string;
          password?: string;
        };
        const r = getStoredRoomBySlug(slug);
        if (!r) {
          ack?.({ ok: false, error: 'این کلاس پیدا نشد. لطفاً لینک اختصاصی کامل مدرسه را باز کنید.' });
          return;
        }
        const roomTeacher = verifyLocalRoomTeacherToken(token, r.slug);
        const authUser = !roomTeacher ? verifyLocalUserToken(token) : null;

        let role: RoomRole = 'guest';
        let name = '';
        let email = '';
        let userId: number | null = null;
        let avatarColor = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
        let isGuest = true;

        if (roomTeacher) {
          role = 'host';
          name = roomTeacher.name;
          email = `${roomTeacher.username}@room.local`;
          avatarColor = '#8b5cf6';
          isGuest = false;
        } else if (authUser) {
          role = authUser.role === 'admin' || authUser.id === r.owner_id ? 'host' : authUser.role === 'operator' ? 'operator' : 'participant';
          name = authUser.name;
          email = authUser.email;
          userId = authUser.id;
          avatarColor = authUser.avatar_color;
          isGuest = false;
        } else {
          if (!r.allow_guest) {
            ack?.({ ok: false, error: 'ورود مهمان برای این کلاس بسته است؛ از تب ورود مدرس استفاده کنید.' });
            return;
          }
          const cleanName = (guestName || '').trim();
          if (!cleanName) {
            ack?.({ ok: false, error: 'لطفاً نام خود را وارد کنید.' });
            return;
          }
          if (r.guest_pass_hash && hashPasswordSalted(r.salt, String(password || '')) !== r.guest_pass_hash) {
            ack?.({ ok: false, error: 'رمز ورود مهمان به اتاق نادرست است.' });
            return;
          }
          name = cleanName;
        }

        roomRow = r;
        const privileged = role === 'host' || role === 'operator';
        const attId = recordStaticAttendance(r, name, role);
        self = {
          socketId: id,
          userId,
          attendanceId: attId,
          name,
          email,
          avatarColor,
          role,
          isGuest,
          micOn: false,
          camOn: false,
          screenOn: false,
          handRaised: false,
          canMic: privileged || r.room_type === 'video_conference',
          canCam: privileged || r.room_type === 'video_conference',
          canBoard: privileged,
          canScreen: privileged,
          joinedAt: Date.now(),
        };

        const org = getOrgSettingsStatic();
        const topicHash = sha256Hex(`nc_room_v1:${r.slug}:${r.relay_key}`).slice(0, 32);
        const topic = `navidclass/v1/r/${topicHash}`;

        // 1. Instant local BroadcastChannel
        if (typeof BroadcastChannel !== 'undefined') {
          bc = new BroadcastChannel(topic);
          bc.onmessage = (e) => {
            if (typeof e.data === 'string') handleRaw(e.data);
          };
        }

        // 2. Cross-device WSS MQTT signaling relay (automatic failover across 3 public brokers)
        relay = new MiniMqttRelay(topic, handleRaw, (state, broker) => {
          trigger('relay:status', { state, broker });
          if (state === 'connected' && self) {
            sendWire('hello', { participant: self });
          }
        });

        window.addEventListener('beforeunload', onUnload);
        sendWire('hello', { participant: self });

        heartbeatTimer = window.setInterval(() => {
          if (self) sendWire('hb', { participant: self });
        }, 6000);

        pruneTimer = window.setInterval(() => {
          const now = Date.now();
          let changed = false;
          for (const [sid, entry] of peers.entries()) {
            if (now - entry.lastSeen > 19000) {
              peers.delete(sid);
              changed = true;
              trigger('room:user-left', {
                socketId: sid,
                participants: getParticipantsList(),
                activeVideos: countActiveVideos(),
                globalOnline: getParticipantsList().length,
              });
            }
          }
          // Clean stale partial chunks
          for (const [cid, b] of chunkBuckets.entries()) {
            if (now - b.ts > 20000) chunkBuckets.delete(cid);
          }
          if (changed) {
            trigger('room:participants-updated', {
              participants: getParticipantsList(),
              activeVideos: countActiveVideos(),
            });
          }
        }, 5000);

        ack?.({
          ok: true,
          self,
          room: {
            id: r.id,
            slug: r.slug,
            title: r.title,
            roomType: r.room_type,
            maxCameras: r.max_cameras,
            activeVideos: countActiveVideos(),
            globalOnline: getParticipantsList().length,
            maxConcurrentUsers: org.max_concurrent_users,
            recordingEnabled: Boolean(r.recording_enabled),
            chatLocked,
            boardAllowAll,
            wbPage,
            wbTotalPages,
            wbBg,
            strokes,
            slide,
            participants: getParticipantsList(),
            messages,
            qa,
            polls,
            isRecording,
            recordingBy,
          },
        });
        return;
      }

      if (!self || !roomRow) return;

      switch (event) {
        case 'room:leave':
          cleanup();
          break;

        case 'media:toggle': {
          const { kind, enabled } = payload as { kind: 'mic' | 'cam' | 'screen'; enabled: boolean };
          if (enabled) {
            if (kind === 'mic' && !self.canMic && !isMod(self)) {
              ack?.({ ok: false, error: 'دسترسی میکروفون برای شما فعال نیست.' });
              return;
            }
            if (kind === 'cam' && !self.canCam && !isMod(self)) {
              ack?.({ ok: false, error: 'دسترسی دوربین برای شما فعال نیست.' });
              return;
            }
            if (kind === 'screen' && !self.canScreen && !isMod(self)) {
              ack?.({ ok: false, error: 'دسترسی اشتراک صفحه برای شما فعال نیست.' });
              return;
            }
            if ((kind === 'cam' || kind === 'screen') && countActiveVideos() >= roomRow.max_cameras) {
              const already = kind === 'cam' ? self.camOn : self.screenOn;
              if (!already) {
                ack?.({ ok: false, error: `حداکثر سقف ${roomRow.max_cameras} تصویر همزمان پر شده است.` });
                return;
              }
            }
          }
          if (kind === 'mic') self.micOn = enabled;
          if (kind === 'cam') self.camOn = enabled;
          if (kind === 'screen') self.screenOn = enabled;
          sendWire('p:update', { participant: self });
          trigger('room:participants-updated', {
            participants: getParticipantsList(),
            activeVideos: countActiveVideos(),
          });
          ack?.({ ok: true });
          break;
        }

        case 'user:hand': {
          self.handRaised = Boolean(payload);
          sendWire('p:update', { participant: self });
          if (self.handRaised) {
            sendWire('user:hand-raised', { socketId: id, name: self.name });
          }
          trigger('room:participants-updated', {
            participants: getParticipantsList(),
            activeVideos: countActiveVideos(),
          });
          break;
        }

        case 'room:reaction': {
          const r = { id: randomId(8), emoji: String(payload || '👍') };
          trigger('room:reaction', r);
          sendWire('room:reaction', r);
          break;
        }

        case 'chat:send': {
          if (chatLocked && !isMod(self)) {
            ack?.({ ok: false, error: 'چت عمومی توسط مدرس قفل شده است.' });
            return;
          }
          const d = payload as { text?: string; fileUrl?: string; fileName?: string; fileMime?: string; toSocketId?: string };
          const toPeer = d.toSocketId ? peers.get(d.toSocketId)?.p : undefined;
          const msg: ChatMessage = {
            id: randomId(10),
            senderSocketId: id,
            senderName: self.name,
            senderRole: self.role,
            senderColor: self.avatarColor,
            text: String(d.text || ''),
            fileUrl: d.fileUrl,
            fileName: d.fileName,
            fileMime: d.fileMime,
            privateToSocketId: toPeer?.socketId,
            privateToName: toPeer?.name,
            timestamp: new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }),
          };
          messages = [...messages.slice(-149), msg];
          trigger('chat:message', msg);
          sendWire('chat:message', msg, toPeer?.socketId);
          ack?.({ ok: true });
          break;
        }

        case 'qa:ask': {
          const item: QAItem = {
            id: randomId(8),
            authorName: self.name,
            question: String(payload || '').trim(),
            upvotes: 1,
            upvoters: [id],
            answered: false,
            timestamp: new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }),
          };
          if (!item.question) return;
          qa = [item, ...qa];
          trigger('qa:updated', qa);
          sendWire('qa:updated', qa);
          break;
        }

        case 'qa:upvote': {
          const qid = String(payload);
          qa = qa.map((q) => {
            if (q.id !== qid) return q;
            const has = q.upvoters.includes(id);
            const upvoters = has ? q.upvoters.filter((x) => x !== id) : [...q.upvoters, id];
            return { ...q, upvoters, upvotes: upvoters.length };
          });
          trigger('qa:updated', qa);
          sendWire('qa:updated', qa);
          break;
        }

        case 'qa:answer': {
          if (!isMod(self) && !canPresent(self)) return;
          const { id: qid, answerText } = payload as { id: string; answerText: string };
          qa = qa.map((q) => (q.id === qid ? { ...q, answered: true, answerText } : q));
          trigger('qa:updated', qa);
          sendWire('qa:updated', qa);
          break;
        }

        case 'poll:create': {
          if (!isMod(self) && !canPresent(self)) return;
          const { question, options } = payload as { question: string; options: string[] };
          const poll: PollItem = {
            id: randomId(8),
            question,
            options: options.filter((o) => o.trim()).map((text, i) => ({ id: `opt_${i}`, text: text.trim(), votes: 0 })),
            voters: {},
            active: true,
            createdBy: self.name,
          };
          polls = [poll, ...polls];
          trigger('poll:updated', polls);
          sendWire('poll:updated', polls);
          break;
        }

        case 'poll:vote': {
          const { pollId, optionId } = payload as { pollId: string; optionId: string };
          polls = polls.map((p) => {
            if (p.id !== pollId || !p.active) return p;
            const prev = p.voters[id];
            if (prev === optionId) return p;
            const voters = { ...p.voters, [id]: optionId };
            const options = p.options.map((o) => ({
              ...o,
              votes: Object.values(voters).filter((v) => v === o.id).length,
            }));
            return { ...p, voters, options };
          });
          trigger('poll:updated', polls);
          sendWire('poll:updated', polls);
          break;
        }

        case 'poll:close': {
          if (!isMod(self) && !canPresent(self)) return;
          polls = polls.map((p) => (p.id === String(payload) ? { ...p, active: false } : p));
          trigger('poll:updated', polls);
          sendWire('poll:updated', polls);
          break;
        }

        case 'wb:stroke': {
          if (!canPresent(self) && !self.canBoard && !boardAllowAll) return;
          const st = payload as WhiteboardStroke;
          strokes = [...strokes, st];
          trigger('wb:stroke', st);
          sendWire('wb:stroke', st);
          break;
        }

        case 'wb:undo': {
          if (!canPresent(self) && !self.canBoard && !boardAllowAll) return;
          const { page, layer } = (payload || {}) as { page?: number; layer?: string };
          const next = [...strokes];
          for (let i = next.length - 1; i >= 0; i--) {
            if ((page === undefined || next[i].page === page) && (!layer || next[i].layer === layer)) {
              if (isMod(self) || canPresent(self) || next[i].author === self.name) {
                next.splice(i, 1);
                break;
              }
            }
          }
          strokes = next;
          trigger('wb:sync', { strokes });
          sendWire('wb:sync', { strokes });
          break;
        }

        case 'wb:clear': {
          if (!canPresent(self) && !isMod(self)) return;
          const { page, layer } = (payload || {}) as { page?: number; layer?: string };
          strokes = strokes.filter((s) => !(s.page === page && (!layer || s.layer === layer)));
          trigger('wb:sync', { strokes });
          sendWire('wb:sync', { strokes });
          break;
        }

        case 'wb:config': {
          if (!canPresent(self) && !isMod(self)) return;
          const patch = payload as { wbPage?: number; wbTotalPages?: number; wbBg?: typeof wbBg; boardAllowAll?: boolean };
          if (patch.wbPage !== undefined) wbPage = patch.wbPage;
          if (patch.wbTotalPages !== undefined) wbTotalPages = patch.wbTotalPages;
          if (patch.wbBg !== undefined) wbBg = patch.wbBg;
          if (patch.boardAllowAll !== undefined) boardAllowAll = Boolean(patch.boardAllowAll);
          const cfg = { wbPage, wbTotalPages, wbBg, boardAllowAll };
          trigger('wb:config', cfg);
          sendWire('wb:config', cfg);
          break;
        }

        case 'wb:laser': {
          if (!canPresent(self) && !self.canBoard && !boardAllowAll) return;
          sendWire('wb:laser', payload);
          break;
        }

        case 'slide:update': {
          if (!canPresent(self)) return;
          slide = { ...slide, ...(payload as Partial<SlideState>) };
          trigger('slide:update', slide);
          sendWire('slide:update', slide);
          break;
        }

        case 'mod:chat-lock': {
          if (!isMod(self)) return;
          chatLocked = Boolean(payload);
          trigger('room:settings-updated', { chatLocked });
          sendWire('room:settings-updated', { chatLocked });
          break;
        }

        case 'mod:mute-all': {
          if (!isMod(self)) return;
          sendWire('mod:mute-all', {});
          break;
        }

        case 'mod:update-user': {
          if (!isMod(self)) {
            ack?.({ ok: false, error: 'فقط مدرس/اپراتور مجاز است.' });
            return;
          }
          const d = payload as { socketId: string; role?: RoomRole; canMic?: boolean; canCam?: boolean; canBoard?: boolean; canScreen?: boolean; micOn?: boolean; camOn?: boolean; screenOn?: boolean };
          const target = peers.get(d.socketId)?.p;
          if (!target) {
            ack?.({ ok: false, error: 'کاربر یافت نشد.' });
            return;
          }
          if (target.isGuest && d.role === 'operator') {
            ack?.({ ok: false, error: 'کاربر مهمان نمی‌تواند به اپراتور ارتقا یابد.' });
            return;
          }
          const { socketId: _sid, ...patch } = d;
          Object.assign(target, patch);
          if (patch.role === 'presenter') {
            target.canMic = true;
            target.canCam = true;
            target.canBoard = true;
            target.canScreen = true;
          } else if (patch.role === 'guest') {
            target.canMic = false;
            target.canCam = false;
            target.canBoard = false;
            target.canScreen = false;
            target.micOn = false;
            target.camOn = false;
            target.screenOn = false;
          }
          sendWire('mod:apply', { ...patch, canMic: target.canMic, canCam: target.canCam, canBoard: target.canBoard, canScreen: target.canScreen }, d.socketId);
          trigger('room:participants-updated', { participants: getParticipantsList(), activeVideos: countActiveVideos() });
          ack?.({ ok: true });
          break;
        }

        case 'mod:kick': {
          if (!isMod(self)) return;
          const sid = String(payload);
          sendWire('mod:kick', {}, sid);
          if (peers.delete(sid)) {
            trigger('room:user-left', {
              socketId: sid,
              participants: getParticipantsList(),
              activeVideos: countActiveVideos(),
              globalOnline: getParticipantsList().length,
            });
          }
          break;
        }

        case 'rec:status': {
          if (!isMod(self)) {
            ack?.({ ok: false, error: 'فقط مدرس یا اپراتور می‌تواند ضبط کند.' });
            return;
          }
          isRecording = Boolean(payload?.isRecording);
          recordingBy = isRecording ? self.name : '';
          trigger('rec:status', { isRecording, recordingBy });
          sendWire('rec:status', { isRecording, recordingBy });
          ack?.({ ok: true });
          break;
        }

        case 'webrtc:offer':
        case 'webrtc:answer':
        case 'webrtc:ice': {
          const { to, ...rest } = payload as { to: string; [k: string]: unknown };
          if (to) sendWire(event, rest, to);
          break;
        }
      }
    },
    disconnect() {
      cleanup();
    },
  };

  // Emit synthetic 'connect' on next microtask to match Socket.IO lifecycle
  setTimeout(() => {
    if (!disconnected) trigger('connect');
  }, 10);

  return socket;
}
