import { hasPermission } from './permissions';
import { studentCapacityFull } from './schoolCapacity';
/**
 * Multi-Transport Serverless Real-Time Classroom Socket for GitHub Pages.
 * Connects to ALL transports SIMULTANEOUSLY (zero split-brain between devices!):
 *  1. BroadcastChannel (0ms same-browser multi-tab)
 *  2. Port-443 Nostr Ephemeral WSS Relay Pool (kind 25419 across 5+ relays simultaneously)
 *  3. Port-443 Trystero Encrypted WebRTC DataChannel Mesh (direct P2P low-latency turbo layer)
 *  4. Port-443 ntfy.sh WSS + EventSource SSE fallback + batched plain HTTPS POST
 *  5. Parallel MQTT-over-WSS Pool (EMQX, HiveMQ, Mosquitto, ConnectMQ simultaneously)
 * All duplicates are filtered cleanly by `mid`!
 */
import type {
  ActivityField,
  ActivityFieldType,
  ActivitySubmission,
  ActivityType,
  ChatMessage,
  LiveActivity,
  LiveParticipant,
  PermissionKind,
  PermissionRequestItem,
  PollItem,
  QAItem,
  RoomRole,
  SlideState,
  WhiteboardBg,
  WhiteboardStroke,
} from '../types';
import { hashPasswordSalted, randomId } from './hash';
import {
  createNostrSigner,
  MQTT_BROKERS,
  mqttDecodePackets,
  mqttEncodeConnect,
  mqttEncodePublish,
  mqttEncodeSubscribe,
  NOSTR_LIVE_RELAYS,
  NTFY_BASE,
  publishRoomMetaToCloud,
  roomLiveTag,
  signNostrEvent,
  type NostrSigner,
} from './cloudRoomStore';
import {
  buildRoomConfigObject,
  closeStaticAttendance,
  getOrgSettingsStatic,
  getStoredRoomBySlug,
  recordStaticAttendance,
  registerRoomConfigObject,
  verifyLocalRoomTeacherToken,
  verifyLocalUserToken,
  type StoredRoom,
} from './staticBackend';
import { buildIceConfiguration } from './mediaRelay';
import type { EncodedRoomConfig } from './roomLink';

export interface RoomSocketLike {
  id: string;
  on(event: string, fn: (...args: any[]) => void): this;
  off?(event: string, fn?: (...args: any[]) => void): this;
  emit(event: string, ...args: any[]): unknown;
  disconnect(): void;
  /** Optional uplink WebSocket buffered bytes indicator for adaptive video frame pacing */
  getMediaBackpressure?: () => number;
}

export interface RelayStatusPayload {
  state: 'connecting' | 'connected' | 'local';
  count: number;
  p2pPeers: number;
  channels: string[];
}

const CHUNK_SIZE = 28_000;
const NOSTR_LIVE_KIND = 25419;

interface WireEnvelope {
  mid: string;
  from: string;
  to?: string;
  ev: string;
  d: any;
}

const AVATAR_COLORS = ['#06b6d4', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899', '#3b82f6'];

// ---- 1. Parallel Nostr Port-443 Ephemeral Relay Pool ----
class NostrRelayPool {
  private tag: string;
  private onMsg: (payload: string, sourceKey?: string) => void;
  private onChanged: () => void;
  private onPeerChannelOpen: () => void;
  private signer: NostrSigner;
  private closed = false;
  private openMap = new Map<string, WebSocket>();
  private cooldownUntil = new Map<string, number>();
  private allSockets = new Set<WebSocket>();
  private timers: number[] = [];
  private targetUrls: string[];
  private seenEventIds = new Set<string>();
  private lastLaserAt = 0;

  constructor(
    tag: string,
    onMsg: (payload: string, sourceKey?: string) => void,
    onChanged: () => void,
    onPeerChannelOpen: () => void
  ) {
    this.tag = tag;
    this.onMsg = onMsg;
    this.onChanged = onChanged;
    this.onPeerChannelOpen = onPeerChannelOpen;
    this.signer = createNostrSigner();
    // Connect to 4 independent port-443 relays simultaneously (rotates through all 11 backups on failure)
    // to keep mobile TLS/CPU lean while guaranteeing overlap across carriers worldwide!
    this.targetUrls = NOSTR_LIVE_RELAYS.slice(0, 4);
    for (const url of this.targetUrls) this.connectOne(url, 0);
  }

  getConnectedNames(): string[] {
    return [...this.openMap.keys()].map((u) => {
      try {
        return new URL(u).hostname;
      } catch {
        return u;
      }
    });
  }

  /** Return open Nostr relay hostnames not currently rate-limited/rejected */
  getHealthyHostnames(): string[] {
    const now = Date.now();
    const healthy: string[] = [];
    for (const u of this.openMap.keys()) {
      if ((this.cooldownUntil.get(u) || 0) <= now) {
        try {
          healthy.push(new URL(u).hostname);
        } catch {
          healthy.push(u);
        }
      }
    }
    return healthy.length > 0 ? healthy : this.getConnectedNames();
  }

  getOpenKeys(): string[] {
    return this.getConnectedNames().map((h) => `nostr:${h}`);
  }

  getUrlByHost(host: string): string | undefined {
    for (const u of this.openMap.keys()) {
      try {
        if (new URL(u).hostname === host) return u;
      } catch {
        if (u === host) return u;
      }
    }
    return undefined;
  }

  getMinBuffered(onlyUrls?: string[]): number {
    let min = Infinity;
    const list = onlyUrls && onlyUrls.length > 0 ? onlyUrls : [...this.openMap.keys()];
    for (const u of list) {
      const ws = this.openMap.get(u);
      if (ws && ws.readyState === WebSocket.OPEN) {
        const b = ws.bufferedAmount || 0;
        if (b < min) min = b;
      }
    }
    return min === Infinity ? 0 : min;
  }

  private connectOne(url: string, attempt: number) {
    if (this.closed) return;
    try {
      const ws = new WebSocket(url);
      this.allSockets.add(ws);
      let announced = false;
      const subId = `r_${randomId(6)}`;

      const dialTimeout = window.setTimeout(() => {
        if (ws.readyState === WebSocket.CONNECTING) {
          try {
            ws.close();
          } catch {
            // ignore
          }
        }
      }, 7000);
      this.timers.push(dialTimeout);

      ws.onopen = () => {
        clearTimeout(dialTimeout);
        if (this.closed) {
          ws.close();
          return;
        }
        this.openMap.set(url, ws);
        const since = Math.max(0, Math.floor(Date.now() / 1000) - 90);
        try {
          ws.send(JSON.stringify(['REQ', subId, { kinds: [NOSTR_LIVE_KIND], '#x': [this.tag], since }]));
        } catch {
          // ignore
        }
        this.onChanged();
        const t = window.setTimeout(() => {
          if (!announced && !this.closed && ws.readyState === WebSocket.OPEN) {
            announced = true;
            this.onPeerChannelOpen();
          }
        }, 450);
        this.timers.push(t);
      };

      const hostKey = (() => {
        try {
          return `nostr:${new URL(url).hostname}`;
        } catch {
          return `nostr:${url}`;
        }
      })();
      ws.onmessage = (ev) => {
        if (this.closed) return;
        try {
          const arr = JSON.parse(String(ev.data));
          if (!Array.isArray(arr)) return;
          if (arr[0] === 'EVENT' && arr[2]?.id && typeof arr[2].content === 'string') {
            // Pass sourceKey even on duplicate event id so verifiedRxRelays learns ALL working paths!
            const isDup = this.seenEventIds.has(arr[2].id);
            if (!isDup) {
              this.seenEventIds.add(arr[2].id);
              if (this.seenEventIds.size > 1000) {
                const first = this.seenEventIds.values().next().value;
                if (first) this.seenEventIds.delete(first);
              }
            }
            this.onMsg(arr[2].content, hostKey);
          } else if (arr[0] === 'OK' && arr[2] === false) {
            // Relay rejected or rate-limited our event -> cool down so media auto-shifts to healthy relays!
            const reason = String(arr[3] || '').toLowerCase();
            const isHardBlock =
              reason.includes('block') ||
              reason.includes('restrict') ||
              reason.includes('auth') ||
              reason.includes('pow') ||
              reason.includes('paid') ||
              reason.includes('invalid');
            this.cooldownUntil.set(url, Date.now() + (isHardBlock ? 60_000 : 18_000));
          } else if (arr[0] === 'NOTICE') {
            const msg = String(arr[1] || '').toLowerCase();
            if (msg.includes('rate') || msg.includes('limit') || msg.includes('slow') || msg.includes('too many')) {
              this.cooldownUntil.set(url, Date.now() + 18_000);
            }
          } else if (arr[0] === 'EOSE' && !announced) {
            announced = true;
            this.onPeerChannelOpen();
          }
        } catch {
          // ignore
        }
      };

      ws.onerror = () => {
        clearTimeout(dialTimeout);
      };

      ws.onclose = () => {
        clearTimeout(dialTimeout);
        this.allSockets.delete(ws);
        if (this.openMap.get(url) === ws) {
          this.openMap.delete(url);
          this.onChanged();
        }
        if (this.closed) return;
        // Rotate failed relay across backup list after 2 failures
        const nextUrl =
          attempt >= 2
            ? NOSTR_LIVE_RELAYS[(NOSTR_LIVE_RELAYS.indexOf(url) + 1) % NOSTR_LIVE_RELAYS.length]
            : url;
        const delay = Math.min(18_000, 2200 * (attempt + 1));
        const rt = window.setTimeout(() => this.connectOne(nextUrl, attempt + 1), delay);
        this.timers.push(rt);
      };
    } catch {
      // ignore
    }
  }

  publish(raw: string, eventName: string, opts?: { onlyUrls?: string[]; maxBuffered?: number }) {
    if (this.closed || this.openMap.size === 0) return;
    if (eventName === 'wb:laser') {
      const now = Date.now();
      if (now - this.lastLaserAt < 280) return;
      this.lastLaserAt = now;
    }
    const targets: WebSocket[] = [];
    const maxBuf = opts?.maxBuffered;
    if (opts?.onlyUrls && opts.onlyUrls.length > 0) {
      for (const u of opts.onlyUrls) {
        const ws = this.openMap.get(u);
        if (ws && ws.readyState === WebSocket.OPEN && (maxBuf === undefined || (ws.bufferedAmount || 0) <= maxBuf)) {
          targets.push(ws);
        }
      }
    } else {
      for (const ws of this.openMap.values()) {
        if (ws.readyState === WebSocket.OPEN && (maxBuf === undefined || (ws.bufferedAmount || 0) <= maxBuf)) {
          targets.push(ws);
        }
      }
    }
    if (targets.length === 0) return;
    // Sign ONCE and transmit only to selected non-congested sockets!
    signNostrEvent(NOSTR_LIVE_KIND, [['x', this.tag]], raw, this.signer)
      .then((signed) => {
        if (this.closed) return;
        this.seenEventIds.add(signed.id);
        if (this.seenEventIds.size > 1000) {
          const oldest = this.seenEventIds.values().next().value;
          if (oldest) this.seenEventIds.delete(oldest);
        }
        const frame = JSON.stringify(['EVENT', signed]);
        for (const ws of targets) {
          if (ws.readyState === WebSocket.OPEN && (maxBuf === undefined || (ws.bufferedAmount || 0) <= maxBuf)) {
            try {
              ws.send(frame);
            } catch {
              // ignore
            }
          }
        }
      })
      .catch(() => {});
  }

  close() {
    this.closed = true;
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    for (const ws of this.allSockets) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
    this.allSockets.clear();
    this.openMap.clear();
  }
}

// ---- 2. Port-443 ntfy.sh WSS + EventSource SSE fallback + batched HTTPS POST ----
class NtfyPort443Channel {
  private topic: string;
  private onMsg: (payload: string, sourceKey?: string) => void;
  private onChanged: () => void;
  private onOpenAnnounce: () => void;
  private ws: WebSocket | null = null;
  private es: EventSource | null = null;
  private closed = false;
  private connected = false;
  private mode: 'ws' | 'sse' | '' = '';
  private batchQueue: string[] = [];
  private flushTimer: number | null = null;
  private retryTimer: number | null = null;
  private rateLimitedUntil = 0;
  private lastEmergencyMediaAt = 0;

  constructor(
    topic: string,
    onMsg: (payload: string, sourceKey?: string) => void,
    onChanged: () => void,
    onOpenAnnounce: () => void
  ) {
    this.topic = topic;
    this.onMsg = onMsg;
    this.onChanged = onChanged;
    this.onOpenAnnounce = onOpenAnnounce;
    this.connectWs();
  }

  isConnected(): boolean {
    return this.connected;
  }

  label(): string {
    return this.mode === 'sse' ? 'ntfy-HTTPS' : 'ntfy-443';
  }

  private handleIncomingJson(raw: string) {
    try {
      const obj = JSON.parse(raw) as { event?: string; message?: string };
      if (obj.event === 'open') {
        if (!this.connected) {
          this.connected = true;
          this.onChanged();
          this.onOpenAnnounce();
        }
      } else if (obj.event === 'message' && typeof obj.message === 'string') {
        const body = obj.message;
        try {
          const maybeBatch = JSON.parse(body);
          if (maybeBatch && Array.isArray(maybeBatch.__b)) {
            for (const item of maybeBatch.__b) {
              if (typeof item === 'string') this.onMsg(item, 'ntfy');
            }
            return;
          }
        } catch {
          // single message
        }
        this.onMsg(body, 'ntfy');
      }
    } catch {
      // ignore keepalive / non-json
    }
  }

  private connectWs() {
    if (this.closed) return;
    try {
      const ws = new WebSocket(`wss://ntfy.sh/${this.topic}/ws?since=30s`);
      this.ws = ws;
      const fallbackTimer = window.setTimeout(() => {
        if (!this.connected && this.ws === ws && !this.closed) {
          try {
            ws.close();
          } catch {
            // ignore
          }
          this.connectSse();
        }
      }, 4500);

      ws.onopen = () => {
        clearTimeout(fallbackTimer);
        if (this.closed) return;
        this.mode = 'ws';
        this.connected = true;
        this.onChanged();
        this.onOpenAnnounce();
      };
      ws.onmessage = (ev) => this.handleIncomingJson(String(ev.data));
      ws.onclose = () => {
        clearTimeout(fallbackTimer);
        if (this.ws === ws) this.ws = null;
        if (this.connected && this.mode === 'ws') {
          this.connected = false;
          this.mode = '';
          this.onChanged();
        }
        if (!this.closed && !this.es) {
          this.retryTimer = window.setTimeout(() => this.connectSse(), 2000);
        }
      };
    } catch {
      this.connectSse();
    }
  }

  private connectSse() {
    if (this.closed || typeof EventSource === 'undefined') return;
    try {
      const es = new EventSource(`${NTFY_BASE}/${this.topic}/sse?since=30s`);
      this.es = es;
      es.onopen = () => {
        if (this.closed) return;
        this.mode = 'sse';
        this.connected = true;
        this.onChanged();
        this.onOpenAnnounce();
      };
      es.onmessage = (ev) => this.handleIncomingJson(String(ev.data));
      es.onerror = () => {
        es.close();
        if (this.es === es) this.es = null;
        if (this.connected && this.mode === 'sse') {
          this.connected = false;
          this.mode = '';
          this.onChanged();
        }
        if (!this.closed) {
          this.retryTimer = window.setTimeout(() => this.connectWs(), 6000);
        }
      };
    } catch {
      // ignore
    }
  }

  enqueue(raw: string, eventName: string, hasOtherOnlineRelay: boolean, senderId = '') {
    if (this.closed || Date.now() < this.rateLimitedUntil) return;
    if (eventName === 'wb:laser') return;
    // Skip high-frequency media on ntfy whenever ANY WebSocket relay/P2P exists (keeps ntfy quota for WebRTC signaling!).
    // If ntfy is literally the ONLY reachable transport, allow throttled compact packets (<=3.5KB) so audio/video isn't 100% dead!
    if (eventName === 'media:frame' || eventName === 'media:audio-chunk') {
      if (hasOtherOnlineRelay) return;
      const now = Date.now();
      const minGap = eventName === 'media:audio-chunk' ? 650 : 1400;
      if (raw.length > 3500 || now - this.lastEmergencyMediaAt < minGap) return;
      this.lastEmergencyMediaAt = now;
    }
    // IMPORTANT: NEVER drop `webrtc:ice` on ntfy even when hasOtherOnlineRelay is true —
    // the OTHER phone might be on a strict mobile ISP that can ONLY reach ntfy.sh!
    if (eventName === 'hb' && hasOtherOnlineRelay) return;

    const isCriticalSignal =
      eventName.startsWith('webrtc:') ||
      eventName.startsWith('perm:') ||
      eventName === 'mod:apply' ||
      eventName === 'media:fallback-sub' ||
      eventName === 'class:state' ||
      eventName === 'tool:timer' ||
      eventName === 'tool:picker' ||
      eventName === 'wait:status' ||
      eventName === 'wait:ping';

    // ntfy inline message body cap is ~4KB (larger turns into attachment!).
    // Real mobile Chrome/Safari WebRTC SDP offers/answers are 4.5-7KB -> auto-sub-chunk critical signals!
    if (raw.length > 3400) {
      if (!isCriticalSignal || raw.length > 16_000) return;
      const cid = `n${randomId(9)}`;
      const pieceSize = 2600;
      const total = Math.ceil(raw.length / pieceSize);
      for (let i = 0; i < total; i++) {
        const chunkFrame = JSON.stringify({
          __c: cid,
          i,
          n: total,
          f: senderId,
          p: raw.slice(i * pieceSize, (i + 1) * pieceSize),
        });
        if (this.batchQueue.length < 60) this.batchQueue.push(chunkFrame);
      }
    } else if (this.batchQueue.length < 60) {
      this.batchQueue.push(raw);
    }

    const delay = isCriticalSignal ? 40 : 420;
    if (!this.flushTimer) {
      this.flushTimer = window.setTimeout(() => this.flush(), delay);
    }
  }

  private flush() {
    this.flushTimer = null;
    if (this.closed || this.batchQueue.length === 0 || Date.now() < this.rateLimitedUntil) return;

    // Pack as many queued messages as fit cleanly under 3800 bytes in ONE HTTPS POST
    const batch: string[] = [];
    let size = 10;
    while (this.batchQueue.length > 0) {
      const next = this.batchQueue[0];
      if (batch.length > 0 && size + next.length + 12 > 3800) break;
      batch.push(this.batchQueue.shift()!);
      size += next.length + 12;
    }

    const body = batch.length === 1 ? batch[0] : JSON.stringify({ __b: batch });
    fetch(`${NTFY_BASE}/${this.topic}`, {
      method: 'POST',
      body,
    })
      .then((res) => {
        if (res.status === 429) {
          this.rateLimitedUntil = Date.now() + 25_000;
          this.batchQueue = [];
        }
      })
      .catch(() => {});

    if (this.batchQueue.length > 0 && !this.closed) {
      const nextIsChunk = this.batchQueue[0].startsWith('{"__c":');
      this.flushTimer = window.setTimeout(() => this.flush(), nextIsChunk ? 140 : 750);
    }
  }

  close() {
    this.closed = true;
    if (this.flushTimer) clearTimeout(this.flushTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
    try {
      this.es?.close();
    } catch {
      // ignore
    }
    this.ws = null;
    this.es = null;
  }
}

// ---- 3. Parallel MQTT-over-WSS Pool (ALL reachable brokers simultaneously!) ----
class ParallelMqttPool {
  private topic: string;
  private onMsg: (payload: string, sourceKey?: string) => void;
  private onChanged: () => void;
  private onSubscribed: () => void;
  private closed = false;
  private openMap = new Map<string, WebSocket>();
  private allSockets = new Set<WebSocket>();
  private timers: number[] = [];

  constructor(
    topic: string,
    onMsg: (payload: string, sourceKey?: string) => void,
    onChanged: () => void,
    onSubscribed: () => void
  ) {
    this.topic = topic;
    this.onMsg = onMsg;
    this.onChanged = onChanged;
    this.onSubscribed = onSubscribed;
    for (const broker of MQTT_BROKERS) this.dial(broker.name, broker.url, true, 0);
  }

  getConnectedNames(): string[] {
    return [...this.openMap.keys()];
  }

  getOpenKeys(): string[] {
    return this.getConnectedNames().map((n) => `mqtt:${n}`);
  }

  getMinBuffered(onlyNames?: string[]): number {
    let min = Infinity;
    const list = onlyNames && onlyNames.length > 0 ? onlyNames : [...this.openMap.keys()];
    for (const n of list) {
      const ws = this.openMap.get(n);
      if (ws && ws.readyState === WebSocket.OPEN) {
        const b = ws.bufferedAmount || 0;
        if (b < min) min = b;
      }
    }
    return min === Infinity ? 0 : min;
  }

  private dial(name: string, url: string, withProto: boolean, attempt: number) {
    if (this.closed) return;
    try {
      const ws = withProto ? new WebSocket(url, 'mqtt') : new WebSocket(url);
      ws.binaryType = 'arraybuffer';
      this.allSockets.add(ws);
      let rx: Uint8Array = new Uint8Array(0);
      let pingTimer: number | null = null;
      let subscribed = false;

      const dialTimeout = window.setTimeout(() => {
        if (!subscribed && ws.readyState === WebSocket.CONNECTING) {
          try {
            ws.close();
          } catch {
            // ignore
          }
        }
      }, 6500);
      this.timers.push(dialTimeout);

      ws.onopen = () => {
        clearTimeout(dialTimeout);
        if (this.closed) {
          ws.close();
          return;
        }
        ws.send(mqttEncodeConnect(`nc_${randomId(14)}`, 28));
      };

      ws.onmessage = (ev) => {
        if (this.closed) return;
        const inc = new Uint8Array(ev.data as ArrayBuffer);
        const merged = new Uint8Array(rx.length + inc.length);
        merged.set(rx);
        merged.set(inc, rx.length);
        const { packets, rest } = mqttDecodePackets(merged);
        rx = rest;

        for (const pkt of packets) {
          if (pkt.type === 2) {
            // CONNACK -> subscribe to room topic
            ws.send(mqttEncodeSubscribe(1, this.topic));
            pingTimer = window.setInterval(() => {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(new Uint8Array([0xc0, 0x00]));
              }
            }, 22_000);
            // Fallback in case SUBACK is delayed
            const st = window.setTimeout(() => {
              if (!subscribed && !this.closed && ws.readyState === WebSocket.OPEN) {
                subscribed = true;
                this.openMap.set(name, ws);
                this.onChanged();
                this.onSubscribed();
              }
            }, 400);
            this.timers.push(st);
          } else if (pkt.type === 9) {
            // SUBACK -> guaranteed subscribed!
            if (!subscribed) {
              subscribed = true;
              this.openMap.set(name, ws);
              this.onChanged();
              this.onSubscribed();
            }
          } else if (pkt.type === 3 && pkt.payload) {
            this.onMsg(pkt.payload, `mqtt:${name}`);
          }
        }
      };

      ws.onerror = () => clearTimeout(dialTimeout);
      ws.onclose = () => {
        clearTimeout(dialTimeout);
        if (pingTimer) clearInterval(pingTimer);
        this.allSockets.delete(ws);
        if (this.openMap.get(name) === ws) {
          this.openMap.delete(name);
          this.onChanged();
        }
        if (this.closed) return;
        const delay = Math.min(30_000, 3500 * (attempt + 1));
        const rt = window.setTimeout(() => this.dial(name, url, attempt === 0 ? !withProto : true, attempt + 1), delay);
        this.timers.push(rt);
      };
    } catch {
      // ignore
    }
  }

  publish(raw: string, opts?: { onlyNames?: string[]; maxBuffered?: number }): boolean {
    if (this.closed || this.openMap.size === 0) return false;
    const maxBuf = opts?.maxBuffered;
    const targets: WebSocket[] = [];
    if (opts?.onlyNames && opts.onlyNames.length > 0) {
      for (const n of opts.onlyNames) {
        const ws = this.openMap.get(n);
        if (ws && ws.readyState === WebSocket.OPEN && (maxBuf === undefined || (ws.bufferedAmount || 0) <= maxBuf)) {
          targets.push(ws);
        }
      }
    } else {
      for (const ws of this.openMap.values()) {
        if (ws.readyState === WebSocket.OPEN && (maxBuf === undefined || (ws.bufferedAmount || 0) <= maxBuf)) {
          targets.push(ws);
        }
      }
    }
    if (targets.length === 0) return false;
    const pkt = mqttEncodePublish(this.topic, raw, false);
    let sent = false;
    for (const ws of targets) {
      try {
        ws.send(pkt);
        sent = true;
      } catch {
        // ignore
      }
    }
    return sent;
  }

  close() {
    this.closed = true;
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    for (const ws of this.allSockets) {
      try {
        if (ws.readyState === WebSocket.OPEN) ws.send(new Uint8Array([0xe0, 0x00]));
        ws.close();
      } catch {
        // ignore
      }
    }
    this.allSockets.clear();
    this.openMap.clear();
  }
}

export function createStaticRoomSocket(): RoomSocketLike {
  const id = `peer_${randomId(10)}`;
  const listeners = new Map<string, Set<(...args: any[]) => void>>();
  const seenMids = new Set<string>();
  const chunkBuckets = new Map<string, { total: number; parts: Array<string | undefined>; ts: number }>();

  let disconnected = false;
  let roomRow: StoredRoom | null = null;
  let self: LiveParticipant | null = null;

  let bc: BroadcastChannel | null = null;
  let nostrPool: NostrRelayPool | null = null;
  let ntfyChan: NtfyPort443Channel | null = null;
  let mqttPool: ParallelMqttPool | null = null;
  let trysteroSend: ((data: string) => Promise<void>) | null = null;
  let trysteroLeave: (() => Promise<void>) | null = null;
  let trysteroPeerCount = 0;

  let heartbeatTimer: number | null = null;
  let pruneTimer: number | null = null;
  let waitPingTimer: number | null = null;
  let rosterBroadcastTimer: number | null = null;
  let rosterUiTimer: number | null = null;
  let sharedSyncTimer: number | null = null;
  let rosterDirty = false;
  let hostKnownCount = 0;
  let trysteroDisabledForScale = false;
  let transportsStartedForTag: string | null = null;
  let syncedOnce = false;
  let lastAnnounceAt = 0;

  // Hub-and-Spoke large-room threshold: above 15 peers, switches automatically from O(N²) full mesh
  // to O(N) Hub-and-Spoke so a single room handles 600+ concurrent students cleanly without relay storms!
  const LARGE_ROOM_PEERS = 15;
  const isLargeRoom = () => peers.size >= LARGE_ROOM_PEERS || hostKnownCount >= LARGE_ROOM_PEERS + 1;
  const isActiveSpeaker = (p: LiveParticipant | null | undefined) =>
    Boolean(p && (isMod(p) || p.canMic || p.canCam || p.canBoard || p.canScreen || p.micOn || p.camOn || p.screenOn));

  const ROLE_LIST: RoomRole[] = ['host', 'operator', 'presenter', 'participant', 'guest'];
  type CompactPeerTuple = [string, string, number, number, string];
  const encodePeerTuple = (p: LiveParticipant): CompactPeerTuple => {
    const rIdx = Math.max(0, ROLE_LIST.indexOf(p.role));
    const flags =
      (p.isGuest ? 1 : 0) |
      (p.micOn ? 2 : 0) |
      (p.camOn ? 4 : 0) |
      (p.screenOn ? 8 : 0) |
      (p.handRaised ? 16 : 0) |
      (p.canMic ? 32 : 0) |
      (p.canCam ? 64 : 0) |
      (p.canBoard ? 128 : 0) |
      (p.canScreen ? 256 : 0) |
      (p.stageBlocked ? 512 : 0);
    return [p.socketId, p.name.slice(0, 48), rIdx, flags, p.avatarColor || '#64748b'];
  };
  const decodePeerTuple = (t: CompactPeerTuple, now: number): LiveParticipant => {
    const flags = Number(t[3]) || 0;
    const role = ROLE_LIST[Number(t[2]) || 4] || 'guest';
    return {
      socketId: String(t[0]),
      userId: null,
      attendanceId: 0,
      name: String(t[1] || 'میهمان'),
      email: '',
      avatarColor: String(t[4] || '#64748b'),
      role,
      isGuest: Boolean(flags & 1),
      micOn: Boolean(flags & 2),
      camOn: Boolean(flags & 4),
      screenOn: Boolean(flags & 8),
      handRaised: Boolean(flags & 16),
      canMic: Boolean(flags & 32),
      canCam: Boolean(flags & 64),
      canBoard: Boolean(flags & 128),
      canScreen: Boolean(flags & 256),
      stageBlocked: Boolean(flags & 512),
      joinedAt: now,
    };
  };

  const maybeDisableTrysteroForScale = () => {
    if (trysteroDisabledForScale || !isLargeRoom()) return;
    trysteroDisabledForScale = true;
    // Prevent browsers from attempting O(N²) 600×599/2 WebRTC DataChannel meshes!
    if (trysteroLeave) {
      const leave = trysteroLeave;
      trysteroLeave = null;
      trysteroSend = null;
      trysteroPeerCount = 0;
      leave().catch(() => {});
      emitRelayStatus();
    }
  };

  const trimSeenMids = () => {
    if (seenMids.size <= 12_000) return;
    let removed = 0;
    for (const k of seenMids) {
      seenMids.delete(k);
      if (++removed >= 2_500) break;
    }
  };

  // Strict waiting-room gate: guests CANNOT enter until a verified host/operator starts the class!
  let classStarted = false;
  let classStartedAt: number | null = null;
  let teacherPresent = false;
  let teacherName = '';
  let waitingMode = false;
  let waitingGuestName = '';
  let waitProbeResolvers: Array<() => void> = [];
  const waitingGuests = new Map<string, { name: string; lastSeen: number }>();

  // Low-latency verified dual-path media router (avoids BOTH 10x spam lag AND 1-relay rate-limit blackouts!)
  const peerRelays = new Map<string, string[]>();
  const verifiedRxRelays = new Map<string, Map<string, number>>();
  const activeFallbackSubs = new Set<string>();

  const peers = new Map<string, { p: LiveParticipant; lastSeen: number }>();
  let permRequests: PermissionRequestItem[] = [];
  let strokes: WhiteboardStroke[] = [];
  let wbPage = 1;
  let wbTotalPages = 3;
  let wbBg: WhiteboardBg = 'white';
  let boardAllowAll = false;
  let chatLocked = false;
  let hostOnlyStage = false;
  let prevStageMode: SlideState['mode'] | undefined;
  let isRecording = false;
  let recordingBy = '';
  let eduTimer: import('../types').ClassTimerState | null = null;
  let eduPick: import('../types').RandomPickState | null = null;
  let messages: ChatMessage[] = [];
  let qa: QAItem[] = [];
  let polls: PollItem[] = [];
  let activities: LiveActivity[] = [];
  let slide: SlideState = {
    mode: 'builtin',
    fileUrl: '',
    fileName: 'اسلایدهای خوش‌آمدگویی NOVARA',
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

  const emitRelayStatus = () => {
    const channels: string[] = [];
    const nList = nostrPool?.getConnectedNames() || [];
    const mList = mqttPool?.getConnectedNames() || [];
    if (nList.length > 0) channels.push(`Nostr (${nList.length})`);
    if (ntfyChan?.isConnected()) channels.push(ntfyChan.label());
    if (mList.length > 0) channels.push(`MQTT: ${mList.join(', ')}`);
    if (trysteroPeerCount > 0) channels.push(`P2P (${trysteroPeerCount})`);
    const count = nList.length + mList.length + (ntfyChan?.isConnected() ? 1 : 0) + (trysteroPeerCount > 0 ? 1 : 0);
    const payload: RelayStatusPayload = {
      state: count > 0 ? 'connected' : 'connecting',
      count,
      p2pPeers: trysteroPeerCount,
      channels,
    };
    trigger('relay:status', payload);
  };

  const getConnectedChannelKeys = (): string[] => [
    ...(mqttPool?.getOpenKeys() || []),
    ...(nostrPool?.getOpenKeys() || []),
  ];

  const notifyWaitingUpdated = () => {
    const waitingNames = [...waitingGuests.values()].map((w) => w.name).slice(0, 20);
    trigger('room:waiting-updated', { waitingCount: waitingGuests.size, waitingNames });
  };

  const notifyWaitStatusToSelf = () => {
    trigger('room:status', {
      classStarted,
      classStartedAt,
      teacherPresent,
      teacherName,
      waitingCount: waitingGuests.size,
    });
    if (classStarted && waitProbeResolvers.length > 0) {
      const fns = waitProbeResolvers;
      waitProbeResolvers = [];
      for (const fn of fns) fn();
    }
  };

  const announcePresence = (force = false) => {
    if (disconnected) return;
    const now = Date.now();
    if (!self) {
      // Read-only waiting room probe when a transport opens before guest enters
      if (waitingMode && (force || now - lastAnnounceAt >= 1200)) {
        lastAnnounceAt = now;
        sendWire('wait:ping', { name: waitingGuestName });
      }
      return;
    }
    if (!force && now - lastAnnounceAt < 900) return;
    lastAnnounceAt = now;
    const payload: Record<string, unknown> = {
      participant: self,
      relays: getConnectedChannelKeys(),
    };
    if (isMod(self)) {
      payload.cs = classStarted;
      payload.csAt = classStartedAt;
    }
    sendWire('hello', payload);
    if (roomRow && roomRow.title.startsWith('کلاس آنلاین (')) {
      sendWire('meta-req', {});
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

  const scheduleUiRosterEmit = () => {
    if (rosterUiTimer) return;
    rosterUiTimer = window.setTimeout(() => {
      rosterUiTimer = null;
      if (disconnected || !self) return;
      const list = getParticipantsList();
      const total = Math.max(list.length, hostKnownCount);
      trigger('room:participants-updated', {
        participants: list,
        totalParticipants: total,
        activeVideos: countActiveVideos(),
        globalOnline: total,
      });
    }, peers.size > 150 ? 320 : 200);
  };

  const countActiveVideos = (): number => {
    let n = 0;
    if (self) {
      if (self.camOn) n++;
      if (self.screenOn) n++;
    }
    for (const entry of peers.values()) {
      if (entry.p.camOn) n++;
      if (entry.p.screenOn) n++;
    }
    if (slide.magicBoardOverlay && slide.mode !== 'whiteboard') n++;
    return n;
  };

  const notePeerRxChannel = (peerId: string, sourceKey?: string) => {
    if (!peerId || !sourceKey) return;
    let m = verifiedRxRelays.get(peerId);
    if (!m) {
      m = new Map();
      verifiedRxRelays.set(peerId, m);
    }
    m.set(sourceKey, Date.now());
  };

  const hasVerifiedTrysteroForAllSubs = (targetSocketId?: string): boolean => {
    if (!trysteroSend || trysteroPeerCount <= 0) return false;
    const subIds = targetSocketId ? [targetSocketId] : [...activeFallbackSubs];
    if (subIds.length === 0) return false;
    const cutoff = Date.now() - 15_000;
    return subIds.every((sid) => (verifiedRxRelays.get(sid)?.get('trystero') || 0) >= cutoff);
  };

  /**
   * Pick up to 2 HEALTHY shared/verified channels for fallback media:
   *  - Eliminates PR #3's 10x spam (was 6 Nostr + 4 MQTT simultaneously!)
   *  - Eliminates PR #4's 1-relay blackout when a single Nostr relay or MQTT broker silently drops/rate-limits!
   *  - Prefers channels proven to have ACTUALLY delivered packets from that subscriber (`verifiedRxRelays`),
   *    plus respects Nostr OK=false rate-limit cooldowns (`getHealthyHostnames`).
   */
  let cachedMediaRelays: { key: string; mqttNames: string[]; nostrUrls: string[]; at: number } | null = null;

  const pickOptimalMediaRelays = (
    targetSocketId?: string,
    preferRedundant = true
  ): { mqttNames: string[]; nostrUrls: string[] } => {
    const now = Date.now();
    const cacheKey = `${targetSocketId || '*'}|${preferRedundant ? 'r' : 's'}|${activeFallbackSubs.size}`;
    if (cachedMediaRelays && cachedMediaRelays.key === cacheKey && now - cachedMediaRelays.at < 3000) {
      return { mqttNames: cachedMediaRelays.mqttNames, nostrUrls: cachedMediaRelays.nostrUrls };
    }
    const myMqtt = mqttPool?.getConnectedNames() || [];
    const myNostrHosts = nostrPool?.getHealthyHostnames() || [];
    // Cap sampled subscribers to 60 so 600-student relay audio packets stay O(1) (<0.1ms CPU!)
    const rawSubIds = targetSocketId ? [targetSocketId] : [...activeFallbackSubs];
    const subIds = rawSubIds.length > 60 ? rawSubIds.slice(0, 60) : rawSubIds;
    const recentCutoff = now - 35_000;

    const pickedMqtt = new Set<string>();
    const pickedNostr = new Set<string>();

    const rankMqtt = (sid: string): string[] => {
      const rx = verifiedRxRelays.get(sid);
      const declared = peerRelays.get(sid) || [];
      return myMqtt
        .filter((n) => (rx?.get(`mqtt:${n}`) || 0) >= recentCutoff || declared.includes(`mqtt:${n}`))
        .sort((a, b) => {
          const aVer = (rx?.get(`mqtt:${a}`) || 0) >= recentCutoff ? 0 : 1;
          const bVer = (rx?.get(`mqtt:${b}`) || 0) >= recentCutoff ? 0 : 1;
          if (aVer !== bVer) return aVer - bVer;
          return (mqttPool?.getMinBuffered([a]) || 0) - (mqttPool?.getMinBuffered([b]) || 0);
        });
    };

    const rankNostr = (sid: string): string[] => {
      const rx = verifiedRxRelays.get(sid);
      const declared = peerRelays.get(sid) || [];
      return myNostrHosts
        .filter((h) => (rx?.get(`nostr:${h}`) || 0) >= recentCutoff || declared.includes(`nostr:${h}`))
        .sort((a, b) => {
          const aVer = (rx?.get(`nostr:${a}`) || 0) >= recentCutoff ? 0 : 1;
          const bVer = (rx?.get(`nostr:${b}`) || 0) >= recentCutoff ? 0 : 1;
          if (aVer !== bVer) return aVer - bVer;
          const ua = nostrPool?.getUrlByHost(a);
          const ub = nostrPool?.getUrlByHost(b);
          return (nostrPool?.getMinBuffered(ua ? [ua] : undefined) || 0) - (nostrPool?.getMinBuffered(ub ? [ub] : undefined) || 0);
        });
    };

    if (subIds.length > 0) {
      for (const sid of subIds) {
        const mCand = rankMqtt(sid);
        const nCand = rankNostr(sid);
        let covered = 0;

        // Reuse already-selected channels where possible
        if (mCand.some((n) => pickedMqtt.has(n))) covered++;
        if (nCand.some((h) => { const u = nostrPool?.getUrlByHost(h); return u ? pickedNostr.has(u) : false; })) covered++;

        // 1. Add best shared raw-binary MQTT broker (zero Schnorr crypto -> lowest latency & CPU!)
        if (mCand.length > 0 && !mCand.some((n) => pickedMqtt.has(n))) {
          pickedMqtt.add(mCand[0]);
          covered++;
        }
        // 2. For redundant voice delivery, prefer a 2nd shared raw-binary MQTT broker FIRST before
        // spending main-thread CPU on pure-JS secp256k1 Nostr Schnorr signatures!
        if (preferRedundant && covered < 2 && mCand.length > 1) {
          if (!pickedMqtt.has(mCand[1])) pickedMqtt.add(mCand[1]);
          covered++;
        }
        // 3. Add best healthy shared port-443 Nostr relay if no MQTT overlap OR voice still wants 2nd path
        if ((covered === 0 || (preferRedundant && covered < 2)) && nCand.length > 0) {
          const u = nostrPool?.getUrlByHost(nCand[0]);
          if (u && !pickedNostr.has(u)) {
            pickedNostr.add(u);
            covered++;
          }
        }
        // 4. If still < 2 paths and we have a 2nd shared Nostr relay, use it as backup
        if (preferRedundant && covered < 2 && nCand.length > 1) {
          const u2 = nostrPool?.getUrlByHost(nCand[1]);
          if (u2) {
            pickedNostr.add(u2);
            covered++;
          }
        }
        // 5. If no known overlap yet for this subscriber, prefer MQTT first (+ 1 Nostr only if redundant or no MQTT)
        if (covered === 0) {
          if (myMqtt.length > 0) pickedMqtt.add(myMqtt[0]);
          if (myMqtt.length === 0 || preferRedundant) {
            for (const h of myNostrHosts.slice(0, myMqtt.length > 0 ? 1 : 2)) {
              const u = nostrPool?.getUrlByHost(h);
              if (u) pickedNostr.add(u);
            }
          }
        }
      }
      if (pickedMqtt.size > 0 || pickedNostr.size > 0) {
        const res = {
          mqttNames: [...pickedMqtt].slice(0, 2),
          nostrUrls: [...pickedNostr].slice(0, 2),
        };
        cachedMediaRelays = { key: cacheKey, ...res, at: now };
        return res;
      }
    }

    // Default when no subscriber map yet: 1 MQTT + up to 2 healthy Nostr (vs 10 total)
    const mqttNames = myMqtt.slice(0, 1);
    const nostrUrls = myNostrHosts
      .slice(0, mqttNames.length > 0 ? 1 : 2)
      .map((h) => nostrPool?.getUrlByHost(h))
      .filter((u): u is string => Boolean(u));
    cachedMediaRelays = { key: cacheKey, mqttNames, nostrUrls, at: now };
    return { mqttNames, nostrUrls };
  };

  const getMediaBackpressure = (): number => {
    if (hasVerifiedTrysteroForAllSubs()) return 0;
    const { mqttNames, nostrUrls } = pickOptimalMediaRelays(undefined, false);
    const vals: number[] = [];
    if (mqttNames.length > 0) vals.push(mqttPool?.getMinBuffered(mqttNames) || 0);
    if (nostrUrls.length > 0) vals.push(nostrPool?.getMinBuffered(nostrUrls) || 0);
    return vals.length > 0 ? Math.min(...vals) : 0;
  };

  const fanOutFrame = (frame: string, evName: string, to?: string) => {
    // 1. Same-browser multi-tab (0ms)
    try {
      bc?.postMessage(frame);
    } catch {
      // ignore
    }

    // Smart redundant low-latency router for fallback media:
    //  - Audio gets 2 redundant independent healthy paths + high buffer headroom (120KB) so speech NEVER drops!
    //  - Video gets 1-2 healthy paths + drops stale frames only under real uplink congestion (>40KB)!
    //  - NEVER returns early on Trystero unless the subscriber actually delivered a recent packet via Trystero!
    if (evName === 'media:frame' || evName === 'media:audio-chunk') {
      const isAudio = evName === 'media:audio-chunk';
      const maxBuffered = isAudio ? 120_000 : 40_000;

      if (trysteroSend && trysteroPeerCount > 0 && frame.length <= 15_000) {
        trysteroSend(frame).catch(() => {});
        if (hasVerifiedTrysteroForAllSubs(to)) {
          return;
        }
      }

      // Audio gets 2 redundant paths (preferring 2 raw-binary MQTT brokers before Nostr signing);
      // Video uses 1 fast single path (zero redundant upload & zero main-thread Schnorr signing lag when MQTT is up!).
      const { mqttNames, nostrUrls } = pickOptimalMediaRelays(to, isAudio);
      let anySent = false;
      if (mqttNames.length > 0) {
        if (mqttPool?.publish(frame, { onlyNames: mqttNames, maxBuffered })) anySent = true;
      }
      if (nostrUrls.length > 0) {
        nostrPool?.publish(frame, evName, { onlyUrls: nostrUrls, maxBuffered });
        anySent = true;
      }
      // Emergency pure-ntfy.sh mode ONLY when zero MQTT & zero Nostr sockets are open!
      const hasWsRelay =
        (mqttPool?.getConnectedNames().length || 0) > 0 || (nostrPool?.getConnectedNames().length || 0) > 0;
      if (!anySent && !hasWsRelay) {
        ntfyChan?.enqueue(frame, evName, false, id);
      }
      return;
    }

    // Hub-and-Spoke large-room (15..600+ peers) smart routing for passive background presence (`hb`):
    // Route passive heartbeats on ONLY the primary healthy MQTT broker (or 1 Nostr relay) instead of 11 channels!
    const connectedMqtt = mqttPool?.getConnectedNames() || [];
    const connectedNostr = nostrPool?.getConnectedNames() || [];
    const hasWsRelay = connectedMqtt.length > 0 || connectedNostr.length > 0;
    if (isLargeRoom() && evName === 'hb' && !isActiveSpeaker(self) && hasWsRelay) {
      if (connectedMqtt.length > 0) {
        mqttPool?.publish(frame, { onlyNames: [connectedMqtt[0]] });
      } else {
        const healthy = nostrPool?.getHealthyHostnames()[0];
        const u = healthy ? nostrPool?.getUrlByHost(healthy) : undefined;
        nostrPool?.publish(frame, evName, u ? { onlyUrls: [u] } : undefined);
      }
      return;
    }

    // 2. Direct P2P WebRTC DataChannel (Trystero) — active in small rooms (<15 peers)
    if (trysteroSend && trysteroPeerCount > 0 && !trysteroDisabledForScale) {
      trysteroSend(frame).catch(() => {});
    }
    // 3. Port-443 Nostr ephemeral WSS relays
    if (isLargeRoom() && evName === 'roster' && connectedMqtt.length > 0) {
      // Compact roster goes on up to 2 MQTT brokers + 1 healthy Nostr relay (avoids 10x amplification on 600-user snapshots!)
      mqttPool?.publish(frame, { onlyNames: connectedMqtt.slice(0, 2) });
      const h = nostrPool?.getHealthyHostnames()[0];
      const u = h ? nostrPool?.getUrlByHost(h) : undefined;
      if (u) nostrPool?.publish(frame, evName, { onlyUrls: [u] });
      return;
    }
    nostrPool?.publish(frame, evName);
    // 4. Parallel MQTT WSS pool
    mqttPool?.publish(frame);
    // 5. Port-443 ntfy.sh HTTPS batched fallback (shielded from low-priority presence traffic in large rooms!)
    const hasOther = hasWsRelay || trysteroPeerCount > 0;
    const isPresenceNoise =
      evName === 'hello' ||
      evName === 'here' ||
      evName === 'hb' ||
      evName === 'roster' ||
      evName === 'meta-req' ||
      evName === 'meta-res' ||
      evName === 'wait:ping';
    if (isLargeRoom() && hasWsRelay && isPresenceNoise) return;
    ntfyChan?.enqueue(frame, evName, hasOther, id);
  };

  const sendWire = (ev: string, d: any, to?: string) => {
    if (disconnected) return;
    const env: WireEnvelope = { mid: `${id}_${randomId(8)}`, from: id, ev, d };
    if (to) env.to = to;
    seenMids.add(env.mid);
    trimSeenMids();
    const raw = JSON.stringify(env);

    if (raw.length <= CHUNK_SIZE) {
      fanOutFrame(raw, ev, to);
    } else {
      const cid = randomId(10);
      const total = Math.ceil(raw.length / CHUNK_SIZE);
      for (let i = 0; i < total; i++) {
        const chunkFrame = JSON.stringify({
          __c: cid,
          i,
          n: total,
          f: id,
          p: raw.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE),
        });
        fanOutFrame(chunkFrame, ev, to);
      }
    }
  };

  const handleRaw = (raw: string, sourceKey?: string) => {
    if (disconnected || (!self && !waitingMode)) return;
    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }

    // Reassemble chunked large message (slides / Word docs / images / SDPs)
    if (parsed && typeof parsed.__c === 'string') {
      if (parsed.f === id) return;
      if (typeof parsed.f === 'string') notePeerRxChannel(parsed.f, sourceKey);
      const total = Number(parsed.n);
      const idx = Number(parsed.i);
      if (!Number.isFinite(total) || total <= 0 || total > 64 || idx < 0 || idx >= total) return;
      let b = chunkBuckets.get(parsed.__c);
      if (!b) {
        b = { total, parts: new Array<string | undefined>(total).fill(undefined), ts: Date.now() };
        chunkBuckets.set(parsed.__c, b);
      }
      b.parts[idx] = String(parsed.p ?? '');
      let complete = true;
      for (let k = 0; k < total; k++) {
        if (typeof b.parts[k] !== 'string') {
          complete = false;
          break;
        }
      }
      if (complete) {
        chunkBuckets.delete(parsed.__c);
        handleRaw(b.parts.join(''), sourceKey);
      }
      return;
    }

    const env = parsed as WireEnvelope;
    if (!env || !env.mid || !env.ev || env.from === id) return;
    // Record verified live transport BEFORE mid-dedup so we discover ALL relays that genuinely work for this peer!
    notePeerRxChannel(env.from, sourceKey);
    if (env.to && env.to !== id) return;
    if (seenMids.has(env.mid)) return;
    seenMids.add(env.mid);
    trimSeenMids();

    const existingPeer = peers.get(env.from);
    if (existingPeer) existingPeer.lastSeen = Date.now();

    if (Array.isArray(env.d?.relays)) {
      peerRelays.set(
        env.from,
        (env.d.relays as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 12)
      );
    }

    // Read-only waiting-room filter: before entering, guests process ONLY class-start status & meta (zero data leak!)
    if (!self) {
      if (!waitingMode) return;
      switch (env.ev) {
        case 'meta-res': {
          const cfg = env.d?.cfg as EncodedRoomConfig | undefined;
          if (cfg && roomRow && cfg.s.toLowerCase() === roomRow.slug.toLowerCase()) {
            roomRow = registerRoomConfigObject(cfg);
            trigger('room:meta-updated', { title: roomRow.title, maxCameras: roomRow.max_cameras, roomType: roomRow.room_type });
          }
          break;
        }
        case 'wait:status': {
          if (env.d?.role === 'host' || env.d?.role === 'operator') {
            teacherPresent = true;
            if (env.d?.role === 'host' || !teacherName) {
              teacherName = String(env.d.teacherName || teacherName || 'برگزارکننده');
            }
            if (env.d.classStarted) {
              classStarted = true;
              classStartedAt = typeof env.d.classStartedAt === 'number' ? env.d.classStartedAt : classStartedAt;
            } else if (env.d?.role === 'host') {
              classStarted = false;
              classStartedAt = null;
            }
            notifyWaitStatusToSelf();
          }
          break;
        }
        case 'class:state': {
          if (env.d?.role === 'host' || env.d?.role === 'operator') {
            teacherPresent = true;
            teacherName = String(env.d.by || teacherName || 'مدرس');
            classStarted = Boolean(env.d.started);
            classStartedAt = typeof env.d.startedAt === 'number' ? env.d.startedAt : null;
            notifyWaitStatusToSelf();
          }
          break;
        }
        case 'hello':
        case 'here':
        case 'hb': {
          const p = env.d?.participant as LiveParticipant | undefined;
          if (p && isMod(p)) {
            teacherPresent = true;
            if (p.role === 'host' || !teacherName) teacherName = p.name || teacherName;
            if (env.d?.cs === true) {
              classStarted = true;
              classStartedAt = typeof env.d.csAt === 'number' ? env.d.csAt : classStartedAt;
            } else if (env.d?.cs === false && p.role === 'host' && !classStarted) {
              classStarted = false;
              classStartedAt = null;
            }
            notifyWaitStatusToSelf();
          }
          break;
        }
      }
      return;
    }

    switch (env.ev) {
      case 'wait:ping': {
        const wName = String(env.d?.name || '').trim().slice(0, 60);
        if (wName && !peers.has(env.from)) {
          const isNewWaiter = !waitingGuests.has(env.from);
          waitingGuests.set(env.from, { name: wName, lastSeen: Date.now() });
          if (isNewWaiter) notifyWaitingUpdated();
        }
        if (isMod(self)) {
          sendWire(
            'wait:status',
            {
              role: self.role,
              teacherName: self.name,
              classStarted,
              classStartedAt,
            },
            env.from
          );
          if (roomRow && !roomRow.title.startsWith('کلاس آنلاین (')) {
            sendWire('meta-res', { cfg: buildRoomConfigObject(roomRow) }, env.from);
          }
        }
        break;
      }
      case 'wait:bye': {
        if (waitingGuests.delete(env.from)) {
          notifyWaitingUpdated();
        }
        break;
      }
      case 'class:state': {
        const sender = peers.get(env.from)?.p;
        const senderIsMod = Boolean((sender && isMod(sender)) || env.d?.role === 'host' || env.d?.role === 'operator');
        if (!senderIsMod) return;
        const nextStarted = Boolean(env.d?.started);
        const by = String(sender?.name || env.d?.by || 'مدرس');
        const kickGuests = env.d?.kickGuests !== false;
        classStarted = nextStarted;
        classStartedAt = typeof env.d?.startedAt === 'number' ? env.d.startedAt : null;
        teacherPresent = true;
        teacherName = by;
        trigger('room:class-state', { started: classStarted, startedAt: classStartedAt, by });
        if (!nextStarted && kickGuests && !isMod(self)) {
          closeStaticAttendance(self.attendanceId, self.joinedAt);
          waitingGuestName = self.name;
          self = null;
          waitingMode = true;
          peers.clear();
          permRequests = [];
          activeFallbackSubs.clear();
          trigger('room:class-ended', {
            by,
            reason: `کلاس توسط ${by} متوقف شد. تا شروع مجدد در اتاق انتظار خواهید ماند.`,
          });
          notifyWaitStatusToSelf();
        }
        break;
      }
      case 'meta-req': {
        if (roomRow && !roomRow.title.startsWith('کلاس آنلاین (')) {
          // Only Host/Moderator (or single designated oldest peer if no mod yet) responds —
          // eliminates O(N²) 359,400 redundant meta-res frames in a 600-person classroom!
          const hasAnyMod = isMod(self) || [...peers.values()].some((e) => isMod(e.p));
          const oldest = getParticipantsList()[0];
          const shouldReply =
            self.role === 'host' ||
            (isMod(self) && ![...peers.values()].some((e) => e.p.role === 'host')) ||
            (!hasAnyMod && oldest?.socketId === id);
          if (shouldReply) {
            sendWire('meta-res', { cfg: buildRoomConfigObject(roomRow) }, env.from);
          }
        }
        break;
      }
      case 'meta-res': {
        const cfg = env.d?.cfg as EncodedRoomConfig | undefined;
        if (cfg && roomRow && cfg.s.toLowerCase() === roomRow.slug.toLowerCase()) {
          roomRow = registerRoomConfigObject(cfg);
          trigger('room:meta-updated', { title: roomRow.title, maxCameras: roomRow.max_cameras, roomType: roomRow.room_type });
        }
        break;
      }
      case 'roster': {
        // Compact Hub-and-Spoke participant snapshot from Host/Moderator (scales smoothly to 600+ students!)
        const sender = peers.get(env.from)?.p;
        if (!sender || !isMod(sender)) return;
        const tuples = env.d?.list as CompactPeerTuple[] | undefined;
        if (!Array.isArray(tuples)) return;
        const now = Date.now();
        let changed = false;
        for (const t of tuples) {
          if (!Array.isArray(t) || typeof t[0] !== 'string' || t[0] === id) continue;
          const prev = peers.get(t[0]);
          const decoded = decodePeerTuple(t, prev ? prev.p.joinedAt : now);
          if (!prev) {
            peers.set(t[0], { p: decoded, lastSeen: now });
            changed = true;
          } else {
            // Keep peer fresh & update flags without clobbering more recent live joinedAt
            prev.lastSeen = now;
            if (
              prev.p.role !== decoded.role ||
              prev.p.micOn !== decoded.micOn ||
              prev.p.camOn !== decoded.camOn ||
              prev.p.screenOn !== decoded.screenOn ||
              prev.p.handRaised !== decoded.handRaised ||
              prev.p.canMic !== decoded.canMic ||
              prev.p.canCam !== decoded.canCam ||
              prev.p.canBoard !== decoded.canBoard ||
              prev.p.canScreen !== decoded.canScreen ||
              prev.p.stageBlocked !== decoded.stageBlocked
            ) {
              prev.p = decoded;
              changed = true;
            }
          }
        }
        if (typeof env.d?.total === 'number' && Number.isFinite(env.d.total)) {
          hostKnownCount = Math.max(hostKnownCount, Math.floor(env.d.total));
        }
        if (env.d?.cs === true && !classStarted) {
          classStarted = true;
          classStartedAt = typeof env.d.csAt === 'number' ? env.d.csAt : now;
          trigger('room:class-state', { started: true, startedAt: classStartedAt, by: sender.name });
        }
        maybeDisableTrysteroForScale();
        if (changed) {
          scheduleUiRosterEmit();
        }
        break;
      }
      case 'hello': {
        const p = env.d?.participant as LiveParticipant | undefined;
        if (!p || p.socketId === id || p.socketId !== env.from) return;
        const capacityAuthority = self.role === 'host' || (isMod(self) && ![...peers.values()].some((entry) => entry.p.role === 'host'));
        if (capacityAuthority && !isMod(p) && !peers.has(p.socketId) && studentCapacityFull(roomRow?.max_students, getParticipantsList(), p.socketId)) {
          sendWire('here', { participant: self, cs: classStarted, csAt: classStartedAt }, p.socketId);
          sendWire('capacity:full', {}, p.socketId);
          return;
        }
        if (waitingGuests.delete(p.socketId)) notifyWaitingUpdated();
        if (isMod(p)) {
          teacherPresent = true;
          if (p.role === 'host' || !teacherName) teacherName = p.name;
          // Never let a freshly-joining admin/companion device's initial cs:false shut down an already-live class!
          if (env.d?.cs === true && !classStarted) {
            classStarted = true;
            classStartedAt = typeof env.d.csAt === 'number' ? env.d.csAt : Date.now();
          }
        }
        const isNew = !peers.has(p.socketId);
        peers.set(p.socketId, { p, lastSeen: Date.now() });
        if (isNew) rosterDirty = true;
        maybeDisableTrysteroForScale();

        // Hub-and-Spoke anti-storm rule:
        //  - Small room (<15 peers): everyone replies `here` directly (instant P2P discovery).
        //  - Large room (15..600+ peers): ONLY moderators & active speakers reply `here` immediately!
        //    Passive students are distributed via Host's compact `roster` packet — cuts 179,700 messages down to ~120!
        if (!isLargeRoom() || isActiveSpeaker(self) || isMod(p)) {
          const herePayload: Record<string, unknown> = {
            participant: self,
            relays: getConnectedChannelKeys(),
          };
          if (isMod(self)) {
            herePayload.cs = classStarted;
            herePayload.csAt = classStartedAt;
            herePayload.hc = peers.size + 1;
          }
          sendWire('here', herePayload, p.socketId);
        }

        const isSyncAuthority =
          self.role === 'host' ||
          (isMod(self) && ![...peers.values()].some((e) => e.p.role === 'host')) ||
          (![...peers.values()].some((e) => isMod(e.p)) && getParticipantsList()[0]?.socketId === id);

        if (isSyncAuthority) {
          if (isLargeRoom()) {
            // Coalesce concurrent joiner syncs into ONE shared public `sync-res` every 1.2s!
            // Strictly excludes ALL private messages so student/teacher private chat stays 100% isolated.
            if (!sharedSyncTimer) {
              sharedSyncTimer = window.setTimeout(() => {
                sharedSyncTimer = null;
                if (disconnected || !self) return;
                sendWire('sync-res', {
                  strokes,
                  wbPage,
                  wbTotalPages,
                  wbBg,
                  boardAllowAll,
                  chatLocked,
                  hostOnlyStage,
                  classStarted,
                  classStartedAt,
                  slide,
                  messages: messages.filter((m) => !m.privateToSocketId && m.channel !== 'teacher').slice(-60),
                  qa,
                  polls,
                  activities,
                  permRequests,
                  isRecording,
                  recordingBy,
                  eduTimer,
                  eduPick,
                  cfg: roomRow && !roomRow.title.startsWith('کلاس آنلاین (') ? buildRoomConfigObject(roomRow) : undefined,
                });
              }, 1200);
            }
          } else {
            sendWire(
              'sync-res',
              {
                strokes,
                wbPage,
                wbTotalPages,
                wbBg,
                boardAllowAll,
                chatLocked,
                hostOnlyStage,
                classStarted,
                classStartedAt,
                slide,
                messages: messages
                  .filter(
                    (m) =>
                      (!m.privateToSocketId && m.channel !== 'teacher') ||
                      m.privateToSocketId === p.socketId ||
                      m.senderSocketId === p.socketId ||
                      (m.channel === 'teacher' && isMod(p))
                  )
                  .slice(-60),
                qa,
                polls,
                activities,
                permRequests,
                isRecording,
                recordingBy,
                eduTimer,
                eduPick,
                cfg: roomRow && !roomRow.title.startsWith('کلاس آنلاین (') ? buildRoomConfigObject(roomRow) : undefined,
              },
              p.socketId
            );
          }
        }

        if (isLargeRoom()) {
          scheduleUiRosterEmit();
        } else {
          const list = getParticipantsList();
          if (isNew) {
            trigger('room:user-joined', {
              participant: p,
              participants: list,
              activeVideos: countActiveVideos(),
              globalOnline: list.length,
            });
          } else {
            trigger('room:participants-updated', { participants: list, activeVideos: countActiveVideos() });
          }
        }
        break;
      }
      case 'here':
      case 'hb': {
        const p = env.d?.participant as LiveParticipant | undefined;
        if (!p || p.socketId === id || p.socketId !== env.from) return;
        const capacityAuthority = self.role === 'host' || (isMod(self) && ![...peers.values()].some((entry) => entry.p.role === 'host'));
        if (capacityAuthority && !isMod(p) && !peers.has(p.socketId) && studentCapacityFull(roomRow?.max_students, getParticipantsList(), p.socketId)) {
          sendWire('here', { participant: self, cs: classStarted, csAt: classStartedAt }, p.socketId);
          sendWire('capacity:full', {}, p.socketId);
          return;
        }
        if (waitingGuests.delete(p.socketId)) notifyWaitingUpdated();
        if (isMod(p)) {
          teacherPresent = true;
          if (p.role === 'host' || !teacherName) teacherName = p.name;
          // Only explicit class:state stops a live class; hello/here/hb only promote false -> true (or host overrides)
          if (env.d?.cs === true && !classStarted) {
            classStarted = true;
            classStartedAt = typeof env.d.csAt === 'number' ? env.d.csAt : Date.now();
            trigger('room:class-state', { started: true, startedAt: classStartedAt, by: p.name });
          }
          if (typeof env.d?.hc === 'number' && Number.isFinite(env.d.hc)) {
            hostKnownCount = Math.max(0, Math.floor(env.d.hc));
          }
        }
        const isNew = !peers.has(p.socketId);
        peers.set(p.socketId, { p, lastSeen: Date.now() });
        if (isNew) rosterDirty = true;
        maybeDisableTrysteroForScale();
        if (isNew) {
          // Only reply `here` to unknown `hb` in small rooms OR when we are a moderator/active speaker!
          if (env.ev === 'hb' && (!isLargeRoom() || isActiveSpeaker(self))) {
            const herePayload: Record<string, unknown> = {
              participant: self,
              relays: getConnectedChannelKeys(),
            };
            if (isMod(self)) {
              herePayload.cs = classStarted;
              herePayload.csAt = classStartedAt;
            }
            sendWire('here', herePayload, p.socketId);
          }
          if (isLargeRoom()) {
            scheduleUiRosterEmit();
          } else {
            const list = getParticipantsList();
            trigger('room:user-joined', {
              participant: p,
              participants: list,
              activeVideos: countActiveVideos(),
              globalOnline: list.length,
            });
          }
        } else if (env.ev === 'here') {
          if (isLargeRoom()) {
            scheduleUiRosterEmit();
          } else {
            const list = getParticipantsList();
            trigger('room:participants-updated', { participants: list, activeVideos: countActiveVideos() });
          }
        }
        break;
      }
      case 'bye': {
        activeFallbackSubs.delete(env.from);
        peerRelays.delete(env.from);
        verifiedRxRelays.delete(env.from);
        if (waitingGuests.delete(env.from)) notifyWaitingUpdated();
        if (peers.delete(env.from)) {
          rosterDirty = true;
          const prevLen = permRequests.length;
          permRequests = permRequests.filter((r) => r.socketId !== env.from);
          if (permRequests.length !== prevLen) {
            trigger('perm:requests-updated', { requests: permRequests });
          }
          if (isLargeRoom()) {
            scheduleUiRosterEmit();
            break;
          }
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
        if (env.d?.cfg && roomRow && roomRow.title.startsWith('کلاس آنلاین (')) {
          roomRow = registerRoomConfigObject(env.d.cfg as EncodedRoomConfig);
          trigger('room:meta-updated', { title: roomRow.title, maxCameras: roomRow.max_cameras, roomType: roomRow.room_type });
        }
        if (syncedOnce) return;
        syncedOnce = true;
        const s = env.d;
        if (Array.isArray(s.strokes) && s.strokes.length > 0) {
          // Merge by unique id so strokes received right before sync-res are NEVER wiped!
          const byId = new Map<string, WhiteboardStroke>();
          for (const st of s.strokes as WhiteboardStroke[]) if (st?.id) byId.set(st.id, st);
          for (const st of strokes) if (st?.id && !byId.has(st.id)) byId.set(st.id, st);
          strokes = [...byId.values()].slice(-2000);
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
        if (typeof s.classStarted === 'boolean') {
          if (s.classStarted || peers.get(env.from)?.p?.role === 'host') {
            classStarted = s.classStarted;
            classStartedAt = typeof s.classStartedAt === 'number' ? s.classStartedAt : classStartedAt;
          }
        }
        if (typeof s.chatLocked === 'boolean' || typeof s.hostOnlyStage === 'boolean') {
          if (typeof s.chatLocked === 'boolean') chatLocked = s.chatLocked;
          if (typeof s.hostOnlyStage === 'boolean') hostOnlyStage = s.hostOnlyStage;
          trigger('room:settings-updated', { chatLocked, hostOnlyStage });
        }
        if (Array.isArray(s.messages) && messages.length === 0) {
          messages = s.messages;
          for (const m of messages) trigger('chat:message', m);
        }
        if (Array.isArray(s.qa)) {
          qa = s.qa;
          trigger('qa:updated', qa);
        }
        if (s.eduTimer !== undefined) {
          eduTimer = s.eduTimer || null;
          trigger('tool:timer', eduTimer);
        }
        if (s.eduPick !== undefined) {
          eduPick = s.eduPick
            ? {
                id: String(s.eduPick.id || ''),
                pickedSocketId: String(s.eduPick.pickedSocketId || ''),
                by: String(s.eduPick.by || ''),
                ts: Number(s.eduPick.ts || Date.now()),
              }
            : null;
          trigger('tool:picker', eduPick);
        }
        if (Array.isArray(s.polls)) {
          polls = s.polls;
          trigger('poll:updated', polls);
        }
        if (Array.isArray(s.activities)) {
          // Merge remote activities while preserving any local submissions already collected
          const incoming = s.activities as LiveActivity[];
          const byId = new Map<string, LiveActivity>();
          for (const a of incoming) byId.set(a.id, { ...a, submissions: { ...(a.submissions || {}) } });
          for (const prev of activities) {
            const existing = byId.get(prev.id);
            if (existing) {
              existing.submissions = { ...(prev.submissions || {}), ...(existing.submissions || {}) };
            }
          }
          activities = [...byId.values()];
          trigger('activity:updated', activities);
        }
        if (Array.isArray(s.permRequests)) {
          const activeIds = new Set(getParticipantsList().map((p) => p.socketId));
          const merged = [...permRequests];
          for (const req of s.permRequests as PermissionRequestItem[]) {
            if (activeIds.has(req.socketId) && !merged.some((x) => x.socketId === req.socketId && x.kind === req.kind)) {
              merged.push(req);
            }
          }
          permRequests = merged;
          trigger('perm:requests-updated', { requests: permRequests });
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
        } else {
          trigger('room:participants-updated', { participants: list, activeVideos: countActiveVideos() });
        }
        break;
      }
      case 'user:hand-raised':
        trigger('user:hand-raised', env.d);
        break;
      case 'room:reaction':
        trigger('room:reaction', env.d);
        break;
      case 'chat:message': {
        const msg = env.d as ChatMessage;
        // Privacy guard: ignore private messages not addressed to us (unless teacher-channel and we're mod)
        if (msg.privateToSocketId || msg.channel === 'teacher') {
          const allowed =
            msg.senderSocketId === id ||
            msg.privateToSocketId === id ||
            (msg.channel === 'teacher' && isMod(self));
          if (!allowed) return;
        }
        if (!messages.some((m) => m.id === msg.id)) {
          messages = [...messages.slice(-149), msg];
          trigger('chat:message', msg);
        }
        break;
      }
      case 'qa:updated':
        qa = env.d as QAItem[];
        trigger('qa:updated', qa);
        break;
      case 'poll:updated':
        polls = env.d as PollItem[];
        trigger('poll:updated', polls);
        break;
      case 'activity:create':
      case 'activity:push': {
        const sender = peers.get(env.from)?.p;
        if (sender && !canPresent(sender)) return;
        const act = env.d as LiveActivity;
        if (!act?.id) return;
        const prev = activities.find((x) => x.id === act.id);
        const merged: LiveActivity = {
          ...act,
          submissions: { ...(prev?.submissions || {}), ...(act.submissions || {}) },
        };
        activities = [merged, ...activities.filter((x) => x.id !== act.id)].slice(0, 40);
        trigger('activity:updated', activities);
        trigger('activity:push', merged);
        break;
      }
      case 'activity:sub': {
        const { activityId, submission } = env.d as { activityId: string; submission: ActivitySubmission };
        if (!activityId || !submission?.socketId) return;
        activities = activities.map((a) =>
          a.id === activityId
            ? { ...a, submissions: { ...(a.submissions || {}), [submission.socketId]: submission } }
            : a
        );
        trigger('activity:updated', activities);
        break;
      }
      case 'activity:close': {
        const sender = peers.get(env.from)?.p;
        if (sender && !canPresent(sender)) return;
        const aid = String(env.d?.id || '');
        activities = activities.map((a) => (a.id === aid ? { ...a, active: false } : a));
        trigger('activity:updated', activities);
        break;
      }
      case 'wb:stroke': {
        const sender = peers.get(env.from)?.p;
        if (sender && sender.role !== 'host' && sender.stageBlocked) return;
        if (sender && !canPresent(sender) && !sender.canBoard && !boardAllowAll) return;
        const st = env.d as WhiteboardStroke;
        if (st?.id && !strokes.some((x) => x.id === st.id)) {
          strokes = [...strokes.slice(-1999), st];
          trigger('wb:stroke', st);
        }
        break;
      }
      case 'wb:draft': {
        const sender = peers.get(env.from)?.p;
        if (sender && sender.role !== 'host' && sender.stageBlocked) return;
        if (sender && !canPresent(sender) && !sender.canBoard && !boardAllowAll) return;
        trigger('wb:draft', { socketId: env.from, stroke: (env.d?.stroke || null) as WhiteboardStroke | null });
        break;
      }
      case 'wb:delete': {
        const sender = peers.get(env.from)?.p;
        if (sender && !canPresent(sender) && !sender.canBoard && !boardAllowAll) return;
        const delId = String(env.d?.id || '');
        const idx = strokes.findIndex((x) => x.id === delId);
        if (idx === -1) return;
        const t = strokes[idx];
        if (sender && !isMod(sender) && !canPresent(sender)) {
          const isOwn = t.authorSocketId ? t.authorSocketId === env.from : t.author === sender.name;
          if (!isOwn) return;
        }
        strokes = strokes.filter((x) => x.id !== delId);
        trigger('wb:sync', { strokes });
        break;
      }
      case 'wb:sync':
        strokes = (env.d?.strokes || []) as WhiteboardStroke[];
        trigger('wb:sync', { strokes });
        break;
      case 'wb:config':
        wbTotalPages = env.d.wbTotalPages ?? env.d.totalPages ?? wbTotalPages;
        wbPage = Math.max(1, Math.min(wbTotalPages, env.d.wbPage ?? env.d.page ?? wbPage));
        wbBg = (env.d.wbBg ?? env.d.bg ?? wbBg) as WhiteboardBg;
        if (env.d.boardAllowAll !== undefined) boardAllowAll = Boolean(env.d.boardAllowAll);
        trigger('wb:config', { wbPage, wbTotalPages, wbBg, boardAllowAll });
        break;
      case 'wb:laser': {
        const sender = peers.get(env.from)?.p;
        if (!sender || canPresent(sender) || sender.canBoard || boardAllowAll) {
          trigger('wb:laser', { ...env.d, socketId: env.from });
        }
        break;
      }
      case 'tool:timer': {
        const sender = peers.get(env.from)?.p;
        if (!sender || isMod(sender)) {
          eduTimer = env.d ? (env.d as import('../types').ClassTimerState) : null;
          trigger('tool:timer', eduTimer);
        }
        break;
      }
      case 'tool:picker': {
        const sender = peers.get(env.from)?.p;
        if (!sender || isMod(sender)) {
          // Never forward or store any pickedName on public broadcast!
          eduPick = env.d?.pickedSocketId
            ? {
                id: String(env.d.id || `pk_${Date.now()}`),
                pickedSocketId: String(env.d.pickedSocketId),
                by: String(env.d.by || sender?.name || 'مدرس'),
                ts: Number(env.d.ts || Date.now()),
              }
            : null;
          trigger('tool:picker', eduPick);
        }
        break;
      }
      case 'slide:update': {
        const sender = peers.get(env.from)?.p;
        if (sender && sender.role !== 'host' && (hostOnlyStage || sender.stageBlocked)) break;
        if (!sender || canPresent(sender)) {
          const incoming = env.d as Partial<SlideState>;
          const incSeq = typeof incoming?.syncSeq === 'number' ? incoming.syncSeq : 0;
          const curSeq = typeof slide.syncSeq === 'number' ? slide.syncSeq : 0;
          if (incSeq === 0 || incSeq >= curSeq) {
            slide = { ...slide, ...incoming };
            trigger('slide:update', slide);
          }
        }
        break;
      }
      case 'room:settings-updated': {
        const sender = peers.get(env.from)?.p;
        if (sender && isMod(sender)) {
          if (typeof env.d.chatLocked === 'boolean') chatLocked = env.d.chatLocked;
          if (typeof env.d.hostOnlyStage === 'boolean' && sender.role === 'host') {
            hostOnlyStage = env.d.hostOnlyStage;
            if (hostOnlyStage && self.role !== 'host') {
              let changed = false;
              if (self.camOn) {
                self.camOn = false;
                trigger('mod:force-media', { kind: 'cam' });
                changed = true;
              }
              if (self.screenOn) {
                self.screenOn = false;
                trigger('mod:force-media', { kind: 'screen' });
                changed = true;
              }
              if (changed) {
                sendWire('p:update', { participant: self });
                trigger('room:participants-updated', {
                  participants: getParticipantsList(),
                  activeVideos: countActiveVideos(),
                });
              }
            }
          }
          trigger('room:settings-updated', { chatLocked, hostOnlyStage });
        }
        break;
      }
      case 'rec:status':
        isRecording = Boolean(env.d.isRecording);
        recordingBy = String(env.d.recordingBy || '');
        trigger('rec:status', { isRecording, recordingBy });
        break;
      case 'mod:apply': {
        const sender = peers.get(env.from)?.p;
        if (!sender || !isMod(sender)) return;
        const rawApply = env.d as Partial<LiveParticipant> & {
          _invite?: { mic?: boolean; cam?: boolean; screen?: boolean; board?: boolean };
        };
        const invite = rawApply._invite;
        const patch: Partial<LiveParticipant> = { ...rawApply };
        delete (patch as Record<string, unknown>)._invite;
        const prevRole = self.role;
        const wasCanMic = self.canMic;
        const wasCanCam = self.canCam;
        const wasCanScreen = self.canScreen;
        const wasCanBoard = self.canBoard;
        const wasMic = self.micOn;
        const wasCam = self.camOn;
        const wasScreen = self.screenOn;
        Object.assign(self, patch);
        if ((patch.role === 'guest' || patch.role === 'participant') && prevRole !== patch.role) {
          self.canMic = false;
          self.canCam = false;
          self.canScreen = false;
          self.canBoard = boardAllowAll;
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
        const gained = {
          mic: (!wasCanMic && self.canMic) || Boolean(invite?.mic && self.canMic),
          cam: (!wasCanCam && self.canCam) || Boolean(invite?.cam && self.canCam),
          screen: (!wasCanScreen && self.canScreen) || Boolean(invite?.screen && self.canScreen),
          board: (!wasCanBoard && self.canBoard) || Boolean(invite?.board && self.canBoard),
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
          trigger('perm:result', {
            approve: true,
            kind,
            by: sender.name,
            granted: gained,
          });
        }
        // Drop satisfied pending requests locally
        const prevLen = permRequests.length;
        permRequests = permRequests.filter((rq) => {
          if (rq.socketId !== id) return true;
          if (rq.kind === 'mic' && self!.canMic) return false;
          if (rq.kind === 'cam' && self!.canCam) return false;
          if (rq.kind === 'both' && self!.canMic && self!.canCam) return false;
          if (rq.kind === 'screen' && self!.canScreen) return false;
          return true;
        });
        if (permRequests.length !== prevLen) {
          trigger('perm:requests-updated', { requests: permRequests });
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
      case 'mod:revoke-all-perms': {
        const sender = peers.get(env.from)?.p;
        if (!sender || !isMod(sender)) return;
        if (permRequests.length > 0) {
          permRequests = [];
          trigger('perm:requests-updated', { requests: [] });
        }
        if (boardAllowAll) {
          boardAllowAll = false;
          trigger('wb:config', { allowAll: false });
        }
        if (!isMod(self)) {
          const wasMic = self.micOn;
          const wasCam = self.camOn;
          const wasScreen = self.screenOn;
          const hadAny =
            self.canMic ||
            self.canCam ||
            self.canBoard ||
            self.canScreen ||
            wasMic ||
            wasCam ||
            wasScreen ||
            self.handRaised;
          if (hadAny) {
            self.canMic = false;
            self.canCam = false;
            self.canBoard = false;
            self.canScreen = false;
            self.micOn = false;
            self.camOn = false;
            self.screenOn = false;
            self.handRaised = false;
            if (wasMic) trigger('mod:force-media', { kind: 'mic', enabled: false });
            if (wasCam) trigger('mod:force-media', { kind: 'cam', enabled: false });
            if (wasScreen) trigger('mod:force-media', { kind: 'screen', enabled: false });
            sendWire('p:update', { participant: self });
          }
        }
        for (const entry of peers.values()) {
          if (!isMod(entry.p)) {
            entry.p.canMic = false;
            entry.p.canCam = false;
            entry.p.canBoard = false;
            entry.p.canScreen = false;
            entry.p.micOn = false;
            entry.p.camOn = false;
            entry.p.screenOn = false;
            entry.p.handRaised = false;
          }
        }
        trigger('room:participants-updated', { participants: getParticipantsList(), activeVideos: countActiveVideos() });
        break;
      }
      case 'capacity:full': {
        const sender = peers.get(env.from)?.p;
        if (!sender || !isMod(sender) || isMod(self)) return;
        trigger('mod:kicked', { reason: 'ظرفیت دانش‌آموزان این کلاس تکمیل شده است.' });
        break;
      }
      case 'mod:kick': {
        const sender = peers.get(env.from)?.p;
        if (!sender || !isMod(sender)) return;
        trigger('mod:kicked', { reason: 'شما توسط مدرس/اپراتور از کلاس خارج شدید.' });
        break;
      }
      case 'perm:request': {
        const sender = peers.get(env.from)?.p;
        const req = env.d as PermissionRequestItem | undefined;
        if (!req || req.socketId !== env.from) return;
        const kind: PermissionKind =
          req.kind === 'cam' || req.kind === 'both' || req.kind === 'screen' ? req.kind : 'mic';
        if (sender && isMod(sender)) return;
        // Deduplicate / merge mic + cam into both
        let finalKind: PermissionKind = kind;
        if (
          (kind === 'mic' && permRequests.some((r) => r.socketId === env.from && r.kind === 'cam')) ||
          (kind === 'cam' && permRequests.some((r) => r.socketId === env.from && r.kind === 'mic'))
        ) {
          permRequests = permRequests.filter(
            (r) => !(r.socketId === env.from && (r.kind === 'mic' || r.kind === 'cam'))
          );
          finalKind = 'both';
        } else if (kind === 'both') {
          permRequests = permRequests.filter(
            (r) => !(r.socketId === env.from && (r.kind === 'mic' || r.kind === 'cam' || r.kind === 'both'))
          );
        } else if (permRequests.some((r) => r.socketId === env.from && r.kind === kind)) {
          return;
        }
        const cleanItem: PermissionRequestItem = {
          id: req.id || `${env.from}:${finalKind}:${Date.now()}`,
          socketId: env.from,
          userName: sender?.name || req.userName || 'کاربر',
          avatarColor: sender?.avatarColor || req.avatarColor,
          kind: finalKind,
          createdAt: req.createdAt || Date.now(),
        };
        permRequests = [...permRequests, cleanItem];
        trigger('perm:requests-updated', { requests: permRequests });
        trigger('perm:requested', cleanItem);
        break;
      }
      case 'perm:cancel': {
        const kind = env.d?.kind as PermissionKind | undefined;
        const before = permRequests.length;
        permRequests = permRequests.filter((r) => {
          if (r.socketId !== env.from) return true;
          if (kind && r.kind !== kind) return true;
          return false;
        });
        if (permRequests.length !== before) {
          trigger('perm:requests-updated', { requests: permRequests });
        }
        break;
      }
      case 'perm:resolved': {
        const sender = peers.get(env.from)?.p;
        if (!sender || !isMod(sender)) return;
        const { targetSocketId, kind, approve, effectiveKind } = env.d as {
          targetSocketId: string;
          kind: PermissionKind;
          approve: boolean;
          effectiveKind: PermissionKind;
        };
        permRequests = permRequests.filter((r) => {
          if (r.socketId !== targetSocketId) return true;
          if (effectiveKind === 'all') return false;
          if (effectiveKind === 'both' && (r.kind === 'mic' || r.kind === 'cam' || r.kind === 'both')) return false;
          return r.kind !== kind;
        });
        trigger('perm:requests-updated', { requests: permRequests });
        if (targetSocketId === id) {
          const granted = { mic: false, cam: false, screen: false, board: false };
          if (approve) {
            if (effectiveKind === 'mic' || effectiveKind === 'both' || effectiveKind === 'all') {
              self.canMic = true;
              granted.mic = true;
            }
            if (effectiveKind === 'cam' || effectiveKind === 'both' || effectiveKind === 'all') {
              self.canCam = true;
              granted.cam = true;
            }
            if (effectiveKind === 'screen' || effectiveKind === 'all') {
              self.canScreen = true;
              granted.screen = true;
            }
            if (effectiveKind === 'board' || effectiveKind === 'all') {
              self.canBoard = true;
              granted.board = true;
            }
            sendWire('p:update', { participant: self });
            trigger('room:participants-updated', { participants: getParticipantsList(), activeVideos: countActiveVideos() });
          }
          trigger('perm:result', { approve: Boolean(approve), kind: effectiveKind, by: sender.name, granted });
        } else if (approve) {
          const tp = peers.get(targetSocketId)?.p;
          if (tp) {
            if (effectiveKind === 'mic' || effectiveKind === 'both') tp.canMic = true;
            if (effectiveKind === 'cam' || effectiveKind === 'both') tp.canCam = true;
            if (effectiveKind === 'screen') tp.canScreen = true;
            trigger('room:participants-updated', { participants: getParticipantsList(), activeVideos: countActiveVideos() });
          }
        }
        break;
      }
      case 'webrtc:offer': {
        const sender = peers.get(env.from)?.p;
        const st = env.d?.streamType || 'cam';
        if (sender && !isMod(sender)) {
          if (st === 'screen' && !sender.canScreen) return;
          if (st === 'cam' && !sender.canMic && !sender.canCam) return;
        }
        trigger('webrtc:offer', { ...env.d, from: env.from });
        break;
      }
      case 'webrtc:answer':
      case 'webrtc:ice':
      case 'webrtc:request-media':
        trigger(env.ev, { ...env.d, from: env.from });
        break;
      case 'media:fallback-sub':
        if (env.d?.enabled) activeFallbackSubs.add(env.from);
        else activeFallbackSubs.delete(env.from);
        trigger('media:fallback-sub', { ...env.d, from: env.from });
        break;
      case 'media:frame': {
        const sender = peers.get(env.from)?.p;
        const st = env.d?.streamType || 'cam';
        if (sender && !isMod(sender)) {
          if (st === 'screen' && !sender.canScreen) return;
          if (st === 'cam' && !sender.canCam) return;
        }
        if (typeof env.d?.data === 'string' && env.d.data.length <= 36_000) {
          trigger('media:frame', {
            from: env.from,
            streamType: st,
            data: env.d.data,
            seq: typeof env.d.seq === 'number' ? env.d.seq : undefined,
          });
        }
        break;
      }
      case 'media:audio-chunk': {
        const sender = peers.get(env.from)?.p;
        if (sender && !isMod(sender) && !sender.canMic) return;
        if (typeof env.d?.pcm === 'string' && env.d.pcm.length <= 16_000) {
          trigger('media:audio-chunk', {
            from: env.from,
            pcm: env.d.pcm,
            sampleRate: Number(env.d.sampleRate) || 8000,
            seq: typeof env.d.seq === 'number' ? env.d.seq : undefined,
          });
        }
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
      const byeFrame = JSON.stringify({ mid: `${id}_bye`, from: id, ev: 'bye', d: {} });
      try {
        bc?.postMessage(byeFrame);
        nostrPool?.publish(byeFrame, 'bye');
        mqttPool?.publish(byeFrame);
        trysteroSend?.(byeFrame).catch(() => {});
      } catch {
        // ignore
      }
      closeStaticAttendance(self.attendanceId, self.joinedAt);
    } else if (waitingMode) {
      try {
        const wBye = JSON.stringify({ mid: `${id}_wbye`, from: id, ev: 'wait:bye', d: {} });
        bc?.postMessage(wBye);
        nostrPool?.publish(wBye, 'wait:bye');
        mqttPool?.publish(wBye);
      } catch {
        // ignore
      }
    }
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (pruneTimer) clearInterval(pruneTimer);
    if (waitPingTimer) clearInterval(waitPingTimer);
    if (rosterBroadcastTimer) clearInterval(rosterBroadcastTimer);
    if (rosterUiTimer) clearTimeout(rosterUiTimer);
    if (sharedSyncTimer) clearTimeout(sharedSyncTimer);
    transportsStartedForTag = null;
    waitingMode = false;
    activeFallbackSubs.clear();
    peerRelays.clear();
    verifiedRxRelays.clear();
    waitingGuests.clear();
    for (const fn of waitProbeResolvers) fn();
    waitProbeResolvers = [];
    bc?.close();
    nostrPool?.close();
    ntfyChan?.close();
    mqttPool?.close();
    trysteroLeave?.().catch(() => {});
    bc = null;
    nostrPool = null;
    ntfyChan = null;
    mqttPool = null;
    trysteroSend = null;
    trysteroLeave = null;
  };

  const ensureTransports = (r: StoredRoom) => {
    const liveTag = roomLiveTag(r.slug, r.relay_key);
    if (transportsStartedForTag === liveTag) return;
    transportsStartedForTag = liveTag;
    const mqttTopic = `novara/v2/r/${liveTag}`;

    // 1. Instant same-browser BroadcastChannel (0ms)
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(mqttTopic);
      bc.onmessage = (e) => {
        if (typeof e.data === 'string') handleRaw(e.data, 'bc');
      };
    }

    // 2. Port-443 Nostr Ephemeral Relay Pool (6 independent relays + rate-limit cooldown tracking)
    nostrPool = new NostrRelayPool(liveTag, handleRaw, emitRelayStatus, () => announcePresence(true));

    // 3. Port-443 ntfy.sh WSS + EventSource SSE fallback + batched HTTPS POST
    ntfyChan = new NtfyPort443Channel(liveTag, handleRaw, emitRelayStatus, () => announcePresence(true));

    // 4. Parallel MQTT WSS Pool (raw binary WSS, zero Schnorr crypto!)
    mqttPool = new ParallelMqttPool(mqttTopic, handleRaw, emitRelayStatus, () => announcePresence(true));

    // 5. Lazy-loaded Trystero direct encrypted WebRTC DataChannel turbo layer (auto-skipped in large 15..600+ rooms!)
    if (!trysteroDisabledForScale && !isLargeRoom()) {
      Promise.all([import('trystero'), buildIceConfiguration().catch(() => undefined)])
        .then(([{ joinRoom }, rtcCfg]) => {
          if (disconnected || trysteroDisabledForScale || isLargeRoom()) return;
          try {
            const tRoom = joinRoom(
              {
                appId: 'novara_p2p_v2',
                rtcConfig: rtcCfg || {
                  iceServers: [
                    { urls: 'stun:stun.l.google.com:19302' },
                    { urls: 'stun:stun.cloudflare.com:3478' },
                    { urls: 'stun:global.stun.twilio.com:3478' },
                  ],
                },
              },
              liveTag
            );
            const bus = tRoom.makeAction<string>('ncbus');
            bus.onMessage((data) => {
              if (typeof data === 'string') handleRaw(data, 'trystero');
            });
            trysteroSend = (data: string) => bus.send(data);
            trysteroLeave = () => tRoom.leave();
            tRoom.onPeerJoin(() => {
              trysteroPeerCount = Object.keys(tRoom.getPeers()).length || trysteroPeerCount + 1;
              if (trysteroPeerCount >= LARGE_ROOM_PEERS) {
                maybeDisableTrysteroForScale();
                return;
              }
              emitRelayStatus();
              announcePresence(true);
            });
            tRoom.onPeerLeave(() => {
              trysteroPeerCount = Object.keys(tRoom.getPeers()).length;
              emitRelayStatus();
            });
            tRoom.onError(() => {});
          } catch {
            // Optional turbo layer
          }
        })
        .catch(() => {});
    }
  };

  const socket: RoomSocketLike = {
    id,
    getMediaBackpressure,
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
      const payload = args[0];

      // Read-only Waiting-Room watcher: checks if teacher started the class (leaks ZERO room data!)
      if (event === 'room:watch-status') {
        const { slug, guestName } = (payload || {}) as { slug: string; guestName?: string };
        const r = getStoredRoomBySlug(slug);
        if (!r) {
          ack?.({ ok: false, error: 'اطلاعات کلاس یافت نشد.' });
          return;
        }
        roomRow = r;
        waitingMode = true;
        waitingGuestName = String(guestName || '').trim().slice(0, 60);
        ensureTransports(r);
        sendWire('wait:ping', { name: waitingGuestName });
        if (!waitPingTimer) {
          waitPingTimer = window.setInterval(() => {
            if (waitingMode && !self && !disconnected) {
              sendWire('wait:ping', { name: waitingGuestName });
            }
          }, 5000);
        }
        ack?.({
          ok: true,
          classStarted,
          classStartedAt,
          teacherPresent,
          teacherName,
          waitingCount: waitingGuests.size,
        });
        return;
      }

      if (event === 'room:unwatch-status') {
        if (waitingMode && !self) {
          sendWire('wait:bye', {});
        }
        waitingMode = false;
        waitingGuestName = '';
        if (waitPingTimer) {
          clearInterval(waitPingTimer);
          waitPingTimer = null;
        }
        return;
      }

      if (event === 'room:join') {
        const { slug, token, guestName, password } = (payload || {}) as {
          slug: string;
          token?: string;
          guestName?: string;
          password?: string;
        };
        const r = getStoredRoomBySlug(slug);
        if (!r) {
          ack?.({ ok: false, error: 'اطلاعات این کلاس هنوز بارگذاری نشده است. یک لحظه صبر کرده و دوباره بزنید.' });
          return;
        }
        const roomTeacher = verifyLocalRoomTeacherToken(token, r.slug);
        const authUser = !roomTeacher ? verifyLocalUserToken(token) : null;

        if (authUser?.role === 'admin' && !hasPermission(authUser, 'classroom_enter')) {
          ack?.({ ok: false, error: 'مجوز ورود ادمین برنامه به کلاس را ندارید.' }); return;
        }
        const platformAdmin = hasPermission(authUser, 'classroom_enter');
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
          role = platformAdmin ? 'host' : authUser.role === 'school_manager' ? 'participant' : authUser.id === r.owner_id ? 'host' : 'participant';
          name = platformAdmin ? `${authUser.name} — ادمین برنامه` : authUser.name;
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
        const privileged = ['host', 'operator'].includes(role);
        const finalizeJoin = () => {
          if (disconnected) return;
          if (!privileged && studentCapacityFull(r.max_students, getParticipantsList(), id)) {
            ack?.({ ok: false, error: 'ظرفیت دانش‌آموزان این کلاس تکمیل شده است.' });
            return;
          }
          waitingMode = false;
          if (waitPingTimer) {
            clearInterval(waitPingTimer);
            waitPingTimer = null;
          }
          if (privileged && !classStarted) {
            try {
              if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(`nc_cs_${r.slug}`) === '1') {
                classStarted = true;
                classStartedAt = Date.now();
              }
            } catch {
              // ignore
            }
          }
          const attId = recordStaticAttendance(r, name, role);
          self = {
            socketId: id,
            platformAdmin,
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
            canMic: privileged,
            canCam: privileged,
            canBoard: privileged,
            canScreen: privileged,
            joinedAt: Date.now(),
          };
          if (privileged) {
            teacherPresent = true;
            teacherName = name;
          }

          if (role === 'host' && !r.title.startsWith('کلاس آنلاین (')) {
            void publishRoomMetaToCloud(buildRoomConfigObject(r), 4000);
          }

          const org = getOrgSettingsStatic();
          ensureTransports(r);

          window.addEventListener('beforeunload', onUnload);
          emitRelayStatus();
          announcePresence(true);

          if (!heartbeatTimer) {
            // Random initial phase prevents synchronized 600-student heartbeat spikes (thundering herd!)
            let hbTick = Math.floor(Math.random() * 8);
            heartbeatTimer = window.setInterval(() => {
              if (!self) return;
              try {
                const presence = JSON.parse(localStorage.getItem('novara_room_presence') || '{}');
                presence[r.slug] = { students: getParticipantsList().filter((p) => !isMod(p)).length, updated_at: Date.now() };
                localStorage.setItem('novara_room_presence', JSON.stringify(presence));
              } catch { /* read-only storage */ }
              hbTick++;
              // 5-tier adaptive heartbeat cadence for up to 600-1000+ concurrent peers
              const n = peers.size;
              const skipMod = n > 300 ? 8 : n > 120 ? 6 : n > 40 ? 4 : n > 12 ? 2 : 1;
              if (!isActiveSpeaker(self) && skipMod > 1 && hbTick % skipMod !== 0) return;
              const hb: Record<string, unknown> = {
                participant: self,
                relays: getConnectedChannelKeys(),
              };
              if (isMod(self)) {
                hb.cs = classStarted;
                hb.csAt = classStartedAt;
              }
              sendWire('hb', hb);
            }, 7000);
          }

          // Host compact roster broadcaster in large rooms (15..1000+ peers): replaces O(N²) `here` storms with 1 compact packet!
          if (!rosterBroadcastTimer) {
            rosterBroadcastTimer = window.setInterval(() => {
              if (!self || disconnected || !isLargeRoom() || !rosterDirty) return;
              const isHostAuthority =
                self.role === 'host' || (isMod(self) && ![...peers.values()].some((e) => e.p.role === 'host'));
              if (!isHostAuthority) return;
              rosterDirty = false;
              const fullList = getParticipantsList();
              // Cap compact roster packet to priority speakers + 250 listeners so even 2,000+ peer rooms fit <18KB!
              const MAX_TUPLES = 250;
              let sampled = fullList;
              if (fullList.length > MAX_TUPLES) {
                const pri = fullList.filter((u) => isActiveSpeaker(u) || u.handRaised);
                const rest = fullList.filter((u) => !isActiveSpeaker(u) && !u.handRaised).slice(0, MAX_TUPLES);
                sampled = [...pri, ...rest];
              }
              sendWire('roster', {
                list: sampled.map(encodePeerTuple),
                total: fullList.length,
                cs: classStarted,
                csAt: classStartedAt,
              });
            }, 4500);
          }

          if (!pruneTimer) {
            pruneTimer = window.setInterval(() => {
              const now = Date.now();
              // Match adaptive 5-tier heartbeat window so quiet students in 600-person rooms never falsely drop!
              const n = peers.size;
              const staleAfterMs =
                n > 300 ? 190_000 : n > 120 ? 140_000 : n > 40 ? 92_000 : n > 12 ? 48_000 : 26_000;
              let changed = false;
              for (const [sid, entry] of peers.entries()) {
                if (now - entry.lastSeen > staleAfterMs) {
                  peers.delete(sid);
                  activeFallbackSubs.delete(sid);
                  peerRelays.delete(sid);
                  verifiedRxRelays.delete(sid);
                  const prevReq = permRequests.length;
                  permRequests = permRequests.filter((rq) => rq.socketId !== sid);
                  if (permRequests.length !== prevReq) {
                    trigger('perm:requests-updated', { requests: permRequests });
                  }
                  changed = true;
                  trigger('room:user-left', {
                    socketId: sid,
                    participants: getParticipantsList(),
                    activeVideos: countActiveVideos(),
                    globalOnline: getParticipantsList().length,
                  });
                }
              }
              let wChanged = false;
              for (const [wid, w] of waitingGuests.entries()) {
                if (now - w.lastSeen > 20_000) {
                  waitingGuests.delete(wid);
                  wChanged = true;
                }
              }
              if (wChanged) notifyWaitingUpdated();
              for (const [cid, b] of chunkBuckets.entries()) {
                if (now - b.ts > 25_000) chunkBuckets.delete(cid);
              }
              if (changed) {
                trigger('room:participants-updated', {
                  participants: getParticipantsList(),
                  activeVideos: countActiveVideos(),
                });
              }
            }, 6000);
          }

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
              hostOnlyStage,
              boardAllowAll,
              classStarted,
              classStartedAt,
              waitingCount: waitingGuests.size,
              waitingNames: [...waitingGuests.values()].map((w) => w.name).slice(0, 20),
              wbPage,
              wbTotalPages,
              wbBg,
              strokes,
              slide,
              participants: getParticipantsList(),
              messages: messages.filter(
                (m) => (!m.privateToSocketId && m.channel !== 'teacher') || m.privateToSocketId === id || m.senderSocketId === id || (m.channel === 'teacher' && isMod(self))
              ),
              qa,
              polls,
              activities,
              permRequests,
              isRecording,
              recordingBy,
              eduTimer,
              eduPick,
            },
          });
        };

        // Strict Waiting-Room Gate: guests & students CANNOT enter until a verified moderator has started the class!
        if (!privileged && !classStarted) {
          waitingMode = true;
          waitingGuestName = name;
          ensureTransports(r);
          sendWire('wait:ping', { name });
          if (!waitPingTimer) {
            waitPingTimer = window.setInterval(() => {
              if (waitingMode && !self && !disconnected) {
                sendWire('wait:ping', { name: waitingGuestName });
              }
            }, 5000);
          }
          let done = false;
          const finishCheck = () => {
            if (done || disconnected) return;
            done = true;
            if (classStarted) {
              finalizeJoin();
            } else {
              ack?.({
                ok: false,
                code: 'CLASS_NOT_STARTED',
                waiting: true,
                classStarted: false,
                teacherPresent,
                teacherName,
                error: 'کلاس هنوز توسط مدرس شروع نشده است. لطفاً تا شروع کلاس منتظر بمانید.',
              });
            }
          };
          waitProbeResolvers.push(finishCheck);
          window.setTimeout(finishCheck, 1100);
          return;
        }

        finalizeJoin();
        return;
      }

      if (!self || !roomRow) return;

      switch (event) {
        case 'room:leave':
          if (isMod(self)) {
            try {
              if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(`nc_cs_${roomRow.slug}`);
            } catch {}
          }
          cleanup();
          break;

        case 'mod:class-state': {
          if (!isMod(self)) {
            ack?.({ ok: false, error: 'فقط مدرس یا اپراتور می‌تواند کلاس را شروع یا متوقف کند.' });
            return;
          }
          const d = (payload || {}) as { started: boolean; kickGuests?: boolean };
          classStarted = Boolean(d.started);
          classStartedAt = classStarted ? classStartedAt || Date.now() : null;
          const kickGuests = d.kickGuests !== false;
          try {
            if (typeof sessionStorage !== 'undefined') {
              if (classStarted) sessionStorage.setItem(`nc_cs_${roomRow.slug}`, '1');
              else sessionStorage.removeItem(`nc_cs_${roomRow.slug}`);
            }
          } catch {}
          sendWire('class:state', {
            role: self.role,
            started: classStarted,
            startedAt: classStartedAt,
            by: self.name,
            kickGuests,
          });
          trigger('room:class-state', { started: classStarted, startedAt: classStartedAt, by: self.name });
          if (!classStarted && kickGuests) {
            let removed = false;
            for (const [sid, entry] of [...peers.entries()]) {
              if (!isMod(entry.p)) {
                peers.delete(sid);
                activeFallbackSubs.delete(sid);
                permRequests = permRequests.filter((rq) => rq.socketId !== sid);
                removed = true;
              }
            }
            if (removed) {
              trigger('perm:requests-updated', { requests: permRequests });
              trigger('room:participants-updated', {
                participants: getParticipantsList(),
                activeVideos: countActiveVideos(),
              });
            }
          }
          ack?.({ ok: true, started: classStarted, startedAt: classStartedAt });
          break;
        }

        case 'media:toggle': {
          const { kind, enabled } = payload as { kind: 'mic' | 'cam' | 'screen'; enabled: boolean };
          if (enabled) {
            if (kind === 'mic' && self.role !== 'host' && !self.canMic) {
              ack?.({ ok: false, error: 'دسترسی میکروفون برای شما فعال نیست.' });
              return;
            }
            if ((kind === 'cam' || kind === 'screen') && self.role !== 'host' && (hostOnlyStage || self.stageBlocked)) {
              ack?.({ ok: false, error: 'برگزارکننده دسترسی آمدن روی صفحه را بسته است.' });
              return;
            }
            if (kind === 'cam' && self.role !== 'host' && !self.canCam) {
              ack?.({ ok: false, error: 'دسترسی دوربین برای شما فعال نیست.' });
              return;
            }
            if (kind === 'screen' && self.role !== 'host' && !self.canScreen) {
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
          // Auto-sync students' active stage whenever an allowed presenter/host starts or stops sharing screen/phone!
          if (kind === 'screen' && canPresent(self) && (self.role === 'host' || (!hostOnlyStage && !self.stageBlocked))) {
            if (enabled) {
              if (slide.mode !== 'screen') prevStageMode = slide.mode;
              slide = {
                ...slide,
                mode: 'screen',
                layout: 'stage',
                spotlightSocketId: null,
                updatedBy: self.name,
                syncSeq: (slide.syncSeq || 0) + 1,
              };
              trigger('slide:update', slide);
              sendWire('slide:update', slide);
            } else if (slide.mode === 'screen') {
              const anyOther = [...peers.values()].some((e) => e.p.screenOn);
              if (!anyOther) {
                const restoreMode =
                  prevStageMode && prevStageMode !== 'screen'
                    ? prevStageMode
                    : slide.fileUrl
                      ? 'slides'
                      : 'whiteboard';
                slide = {
                  ...slide,
                  mode: restoreMode,
                  layout: restoreMode === 'gallery' ? 'gallery' : 'stage',
                  updatedBy: self.name,
                  syncSeq: (slide.syncSeq || 0) + 1,
                };
                trigger('slide:update', slide);
                sendWire('slide:update', slide);
              }
            }
          }
          ack?.({ ok: true });
          break;
        }

        case 'user:hand': {
          self.handRaised = Boolean(payload);
          sendWire('p:update', { participant: self });
          if (self.handRaised) sendWire('user:hand-raised', { socketId: id, name: self.name });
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
          const d = payload as {
            text?: string;
            fileUrl?: string;
            fileName?: string;
            fileMime?: string;
            toSocketId?: string;
            channel?: 'public' | 'teacher';
          };
          const isTeacherChan = d.channel === 'teacher';
          const toPeer = d.toSocketId ? peers.get(d.toSocketId)?.p : undefined;
          const isPrivateToMod = isTeacherChan || Boolean(toPeer && isMod(toPeer));
          // Allow private chat with teacher even when public chat is locked!
          if (chatLocked && !isMod(self) && !isPrivateToMod) {
            ack?.({ ok: false, error: 'چت همگانی توسط مدرس قفل شده است. از تب «چت با مدرس» پیام بفرستید.' });
            return;
          }
          if (d.toSocketId && !toPeer) {
            ack?.({ ok: false, error: 'کاربر مقصد دیگر آنلاین نیست.' });
            return;
          }
          const modPeers = [...peers.values()].map((e) => e.p).filter((u) => isMod(u));
          if (isTeacherChan && !isMod(self) && !toPeer && modPeers.length === 0) {
            ack?.({ ok: false, error: 'در حال حاضر مدرس در اتاق حضور ندارد.' });
            return;
          }
          const isPrivate = Boolean(d.toSocketId || isTeacherChan);
          const msg: ChatMessage = {
            id: randomId(10),
            senderSocketId: id,
            senderName: self.name,
            senderRole: self.role,
            senderColor: self.avatarColor,
            text: String(d.text || '').trim().slice(0, 2000),
            fileUrl: d.fileUrl,
            fileName: d.fileName,
            fileMime: d.fileMime,
            channel: isPrivate ? 'teacher' : 'public',
            privateToSocketId: toPeer?.socketId || (isTeacherChan && !isMod(self) ? modPeers[0]?.socketId : undefined),
            privateToName: toPeer?.name || (isTeacherChan && !isMod(self) ? 'مدرس کلاس' : undefined),
            timestamp: new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }),
          };
          messages = [...messages.slice(-149), msg];
          trigger('chat:message', msg);
          if (isPrivate) {
            // Strictly unicast private messages ONLY to intended recipient(s) & moderators (NEVER broadcast publicly!)
            const targets = new Set<string>();
            if (toPeer) targets.add(toPeer.socketId);
            if (isTeacherChan) {
              for (const m of modPeers) targets.add(m.socketId);
            }
            for (const tid of targets) {
              if (tid !== id) sendWire('chat:message', msg, tid);
            }
          } else {
            sendWire('chat:message', msg);
          }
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

        case 'activity:create': {
          if (!isMod(self) && !canPresent(self)) {
            ack?.({ ok: false, error: 'فقط مدرس یا ارائه‌دهنده مجاز است.' });
            return;
          }
          const d = payload as {
            type?: ActivityType;
            title?: string;
            description?: string;
            fields?: ActivityField[];
            required?: boolean;
            showResults?: boolean;
          };
          const cleanFields: ActivityField[] = (Array.isArray(d?.fields) ? d.fields.slice(0, 20) : [])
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
          const activity: LiveActivity = {
            id: `act_${randomId(8)}`,
            type: d.type === 'question' || d.type === 'form' ? d.type : 'poll',
            title: String(d.title || cleanFields[0].label).trim().slice(0, 160),
            description: d.description ? String(d.description).trim().slice(0, 400) : undefined,
            fields: cleanFields,
            required: d.required !== false,
            showResults: d.showResults !== false,
            active: true,
            pushNonce: 1,
            createdBy: self.name,
            createdAt: new Date().toISOString(),
            submissions: {},
          };
          activities = [activity, ...activities].slice(0, 40);
          trigger('activity:updated', activities);
          trigger('activity:push', activity);
          sendWire('activity:create', activity);
          ack?.({ ok: true, activity });
          break;
        }

        case 'activity:submit': {
          const d = payload as { activityId: string; answers: Record<string, string | string[]> };
          const act = activities.find((a) => a.id === d?.activityId);
          if (!act || !act.active) {
            ack?.({ ok: false, error: 'این فعالیت بسته شده است.' });
            return;
          }
          const cleanAnswers: Record<string, string | string[]> = {};
          let score = 0;
          let totalGradable = 0;
          for (const f of act.fields) {
            const raw = d.answers?.[f.id];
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
          const submission: ActivitySubmission = {
            socketId: id,
            userName: self.name,
            avatarColor: self.avatarColor,
            answers: cleanAnswers,
            ...(totalGradable > 0 ? { score, totalGradable } : {}),
            submittedAt: new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }),
          };
          activities = activities.map((a) =>
            a.id === act.id ? { ...a, submissions: { ...(a.submissions || {}), [id]: submission } } : a
          );
          trigger('activity:updated', activities);
          // Per-submission wire message so concurrent students never overwrite each other!
          sendWire('activity:sub', { activityId: act.id, submission });
          ack?.({ ok: true });
          break;
        }

        case 'activity:close': {
          if (!isMod(self) && !canPresent(self)) return;
          const aid = String(payload || '');
          activities = activities.map((a) => (a.id === aid ? { ...a, active: false } : a));
          trigger('activity:updated', activities);
          sendWire('activity:close', { id: aid });
          break;
        }

        case 'activity:repush': {
          if (!isMod(self) && !canPresent(self)) return;
          const aid = String(payload || '');
          let pushed: LiveActivity | null = null;
          activities = activities.map((a) => {
            if (a.id !== aid || !a.active) return a;
            pushed = { ...a, pushNonce: (a.pushNonce || 1) + 1 };
            return pushed;
          });
          if (pushed) {
            trigger('activity:updated', activities);
            trigger('activity:push', pushed);
            sendWire('activity:push', pushed);
          }
          break;
        }

        case 'wb:stroke': {
          if (!canPresent(self) && !self.canBoard && !boardAllowAll) return;
          const rawSt = payload as WhiteboardStroke;
          if (!rawSt?.id || strokes.some((x) => x.id === rawSt.id)) return;
          if (rawSt.imageData && rawSt.imageData.length > 260_000) return;
          const st: WhiteboardStroke = { ...rawSt, author: self.name, authorSocketId: id };
          strokes = [...strokes.slice(-1999), st];
          if (canPresent(self) && st.layer === 'simple' && slide.mode !== 'whiteboard') {
            slide = {
              ...slide,
              mode: 'whiteboard',
              layout: 'stage',
              spotlightSocketId: null,
              updatedBy: self.name,
              syncSeq: (slide.syncSeq || 0) + 1,
            };
          }
          // Do NOT echo wb:stroke back to sender (sender already appended optimistically, matching server/socket.ts socket.to)
          sendWire('wb:stroke', st);
          break;
        }

        case 'wb:delete': {
          if (!canPresent(self) && !self.canBoard && !boardAllowAll) return;
          const delId = String((payload as { id?: string })?.id || '');
          const idx = strokes.findIndex((s) => s.id === delId);
          if (idx === -1) return;
          const t = strokes[idx];
          if (!isMod(self) && !canPresent(self)) {
            const isOwn = t.authorSocketId ? t.authorSocketId === id : t.author === self.name;
            if (!isOwn) return;
          }
          strokes = strokes.filter((s) => s.id !== delId);
          trigger('wb:sync', { strokes });
          sendWire('wb:delete', { id: delId });
          break;
        }

        case 'wb:undo': {
          if (!canPresent(self) && !self.canBoard && !boardAllowAll) return;
          const { page, layer } = (payload || {}) as { page?: number; layer?: string };
          const next = [...strokes];
          for (let i = next.length - 1; i >= 0; i--) {
            if ((page === undefined || next[i].page === page) && (!layer || next[i].layer === layer)) {
              const isOwn = next[i].authorSocketId ? next[i].authorSocketId === id : next[i].author === self.name;
              if (isMod(self) || canPresent(self) || isOwn) {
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
          // Support BOTH { page, totalPages, bg } (sent by Whiteboard.tsx!) AND { wbPage, wbTotalPages, wbBg }
          const patch = payload as {
            page?: number;
            wbPage?: number;
            totalPages?: number;
            wbTotalPages?: number;
            bg?: WhiteboardBg;
            wbBg?: WhiteboardBg;
            boardAllowAll?: boolean;
          };
          const nextTotal = patch.totalPages ?? patch.wbTotalPages;
          const nextPage = patch.page ?? patch.wbPage;
          const nextBg = patch.bg ?? patch.wbBg;
          if (nextTotal !== undefined) wbTotalPages = Math.max(1, Math.min(30, nextTotal));
          if (nextPage !== undefined) wbPage = Math.max(1, Math.min(wbTotalPages, nextPage));
          if (nextBg) wbBg = nextBg;
          if (patch.boardAllowAll !== undefined && isMod(self)) boardAllowAll = Boolean(patch.boardAllowAll);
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

        case 'tool:timer': {
          if (!isMod(self)) return;
          eduTimer = payload ? (payload as import('../types').ClassTimerState) : null;
          trigger('tool:timer', eduTimer);
          sendWire('tool:timer', eduTimer);
          break;
        }

        case 'tool:picker': {
          if (!isMod(self)) return;
          const p = payload as { id?: string; pickedSocketId?: string; ts?: number } | null;
          if (!p || !p.pickedSocketId) {
            eduPick = null;
            trigger('tool:picker', null);
            sendWire('tool:picker', null);
            break;
          }
          // Strictly strip any name before sending on wire!
          eduPick = {
            id: String(p.id || `pk_${Date.now()}`),
            pickedSocketId: String(p.pickedSocketId),
            by: self.name,
            ts: Number(p.ts || Date.now()),
          };
          trigger('tool:picker', eduPick);
          sendWire('tool:picker', eduPick);
          break;
        }

        case 'wb:draft': {
          if (self.role !== 'host' && self.stageBlocked) return;
          if (!canPresent(self) && !self.canBoard && !boardAllowAll) return;
          const d = payload as { stroke: WhiteboardStroke | null };
          sendWire('wb:draft', {
            stroke: d?.stroke ? { ...d.stroke, author: self.name, authorSocketId: id } : null,
          });
          break;
        }

        case 'slide:update': {
          if (!canPresent(self)) return;
          if (self.role !== 'host' && (hostOnlyStage || self.stageBlocked)) return;
          const patch = payload as Partial<SlideState>;
          slide = {
            ...slide,
            ...patch,
            followLock: patch.followLock !== undefined ? Boolean(patch.followLock) : slide.followLock !== false,
            updatedBy: self.name,
            syncSeq: (slide.syncSeq || 0) + 1,
          };
          trigger('slide:update', slide);
          sendWire('slide:update', slide);
          break;
        }

        case 'mod:chat-lock': {
          if (!isMod(self)) return;
          chatLocked = Boolean(payload);
          trigger('room:settings-updated', { chatLocked, hostOnlyStage });
          sendWire('room:settings-updated', { chatLocked, hostOnlyStage });
          break;
        }

        case 'mod:stage-lock': {
          if (self.role !== 'host') {
            ack?.({ ok: false, error: 'فقط برگزارکننده (مدرس) می‌تواند قفل صحنه را تغییر دهد.' });
            return;
          }
          hostOnlyStage = Boolean(payload);
          if (hostOnlyStage) {
            for (const entry of peers.values()) {
              if (entry.p.role !== 'host') {
                entry.p.camOn = false;
                entry.p.screenOn = false;
              }
            }
            if (slide.spotlightSocketId) {
              const sp = peers.get(slide.spotlightSocketId)?.p;
              if (sp && sp.role !== 'host') {
                slide = { ...slide, spotlightSocketId: null, syncSeq: (slide.syncSeq || 0) + 1 };
                trigger('slide:update', slide);
                sendWire('slide:update', slide);
              }
            }
            trigger('room:participants-updated', {
              participants: getParticipantsList(),
              activeVideos: countActiveVideos(),
            });
          }
          trigger('room:settings-updated', { chatLocked, hostOnlyStage });
          sendWire('room:settings-updated', { chatLocked, hostOnlyStage });
          ack?.({ ok: true, hostOnlyStage });
          break;
        }

        case 'mod:mute-all': {
          if (!isMod(self)) return;
          sendWire('mod:mute-all', {});
          break;
        }

        case 'mod:revoke-all-perms': {
          if (!isMod(self)) {
            ack?.({ ok: false });
            return;
          }
          let revokedCount = 0;
          for (const entry of peers.values()) {
            const p = entry.p;
            if (isMod(p)) continue;
            if (p.canMic || p.canCam || p.canBoard || p.canScreen || p.micOn || p.camOn || p.screenOn || p.handRaised) {
              revokedCount++;
              p.canMic = false;
              p.canCam = false;
              p.canBoard = false;
              p.canScreen = false;
              p.micOn = false;
              p.camOn = false;
              p.screenOn = false;
              p.handRaised = false;
            }
          }
          if (boardAllowAll) {
            boardAllowAll = false;
            trigger('wb:config', { allowAll: false });
          }
          if (permRequests.length > 0) {
            permRequests = [];
            trigger('perm:requests-updated', { requests: [] });
          }
          sendWire('mod:revoke-all-perms', {});
          trigger('room:participants-updated', { participants: getParticipantsList(), activeVideos: countActiveVideos() });
          ack?.({ ok: true, count: revokedCount });
          break;
        }

        case 'mod:update-user': {
          if (!isMod(self)) {
            ack?.({ ok: false, error: 'فقط مدرس/اپراتور مجاز است.' });
            return;
          }
          const d = payload as {
            targetSocketId?: string;
            socketId?: string;
            role?: RoomRole;
            canMic?: boolean;
            canCam?: boolean;
            canBoard?: boolean;
            canScreen?: boolean;
            stageBlocked?: boolean;
            micOn?: boolean;
            camOn?: boolean;
            screenOn?: boolean;
            forceMute?: boolean;
            forceCamOff?: boolean;
            lowerHand?: boolean;
            notify?: boolean;
          };
          const targetSid = d.targetSocketId || d.socketId || '';
          const target = peers.get(targetSid)?.p;
          if (!target) {
            ack?.({ ok: false, error: 'کاربر یافت نشد.' });
            return;
          }
          if (target.role === 'host' && self.role !== 'host') {
            ack?.({ ok: false, error: 'امکان تغییر سطح برگزارکننده وجود ندارد.' });
            return;
          }
          if (target.role === 'operator' && self.role !== 'host') {
            ack?.({ ok: false, error: 'فقط برگزارکننده می‌تواند دسترسی ادمین/اپراتور را تغییر دهد.' });
            return;
          }
          if (d.stageBlocked !== undefined && self.role !== 'host') {
            ack?.({ ok: false, error: 'فقط برگزارکننده می‌تواند دسترسی آمدن روی صفحه را ببندد یا باز کند.' });
            return;
          }
          if (target.isGuest && d.role === 'operator') {
            ack?.({ ok: false, error: 'کاربر مهمان نمی‌تواند به اپراتور ارتقا یابد.' });
            return;
          }
          const patch: Partial<LiveParticipant> = {};
          if (d.role !== undefined) patch.role = d.role;
          if (d.canMic !== undefined) patch.canMic = d.canMic;
          if (d.canCam !== undefined) patch.canCam = d.canCam;
          if (d.canBoard !== undefined) patch.canBoard = d.canBoard;
          if (d.canScreen !== undefined) patch.canScreen = d.canScreen;
          if (d.stageBlocked !== undefined) {
            patch.stageBlocked = Boolean(d.stageBlocked);
            if (patch.stageBlocked) {
              patch.canCam = false;
              patch.canScreen = false;
              patch.camOn = false;
              patch.screenOn = false;
            } else if (target.role === 'operator' || target.role === 'presenter') {
              patch.canCam = true;
              patch.canScreen = true;
            }
          }
          if (d.micOn !== undefined) patch.micOn = d.micOn;
          if (d.camOn !== undefined) patch.camOn = d.camOn;
          if (d.screenOn !== undefined) patch.screenOn = d.screenOn;
          if (d.forceMute || d.canMic === false) patch.micOn = false;
          if (d.forceCamOff || d.canCam === false) patch.camOn = false;
          if (d.canScreen === false) patch.screenOn = false;
          if (d.lowerHand) patch.handRaised = false;

          Object.assign(target, patch);
          if (d.role === 'presenter' || d.role === 'operator') {
            target.canMic = true;
            target.canCam = true;
            target.canBoard = true;
            target.canScreen = true;
          } else if (d.role === 'guest' || d.role === 'participant') {
            target.canMic = false;
            target.canCam = false;
            target.canBoard = boardAllowAll;
            target.canScreen = false;
            target.micOn = false;
            target.camOn = false;
            target.screenOn = false;
            patch.micOn = false;
            patch.camOn = false;
            patch.screenOn = false;
          }

          // Clear any pending permission requests now satisfied
          const prevReqLen = permRequests.length;
          permRequests = permRequests.filter((rq) => {
            if (rq.socketId !== targetSid) return true;
            if (rq.kind === 'mic' && target.canMic) return false;
            if (rq.kind === 'cam' && target.canCam) return false;
            if (rq.kind === 'both' && target.canMic && target.canCam) return false;
            if (rq.kind === 'screen' && target.canScreen) return false;
            return true;
          });
          if (permRequests.length !== prevReqLen) {
            trigger('perm:requests-updated', { requests: permRequests });
          }

          sendWire(
            'mod:apply',
            {
              ...patch,
              canMic: target.canMic,
              canCam: target.canCam,
              canBoard: target.canBoard,
              canScreen: target.canScreen,
              handRaised: target.handRaised,
              ...(d.notify
                ? {
                    _invite: {
                      mic: d.canMic === true,
                      cam: d.canCam === true,
                      screen: d.canScreen === true,
                      board: d.canBoard === true,
                    },
                  }
                : {}),
            },
            targetSid
          );
          trigger('room:participants-updated', { participants: getParticipantsList(), activeVideos: countActiveVideos() });
          ack?.({ ok: true });
          break;
        }

        case 'perm:request': {
          const rawKind = (payload as { kind?: PermissionKind } | undefined)?.kind;
          const kind: PermissionKind =
            rawKind === 'cam' || rawKind === 'both' || rawKind === 'screen' ? rawKind : 'mic';
          if (
            isMod(self) ||
            (kind === 'mic' && self.canMic) ||
            (kind === 'cam' && self.canCam) ||
            (kind === 'screen' && self.canScreen) ||
            (kind === 'both' && self.canMic && self.canCam)
          ) {
            ack?.({ ok: true });
            return;
          }
          let finalKind: PermissionKind = kind;
          if (
            (kind === 'mic' && permRequests.some((rq) => rq.socketId === id && rq.kind === 'cam')) ||
            (kind === 'cam' && permRequests.some((rq) => rq.socketId === id && rq.kind === 'mic'))
          ) {
            permRequests = permRequests.filter(
              (rq) => !(rq.socketId === id && (rq.kind === 'mic' || rq.kind === 'cam'))
            );
            finalKind = 'both';
          } else if (kind === 'both') {
            permRequests = permRequests.filter(
              (rq) => !(rq.socketId === id && (rq.kind === 'mic' || rq.kind === 'cam' || rq.kind === 'both'))
            );
          } else {
            const dup = permRequests.find((rq) => rq.socketId === id && rq.kind === kind);
            if (dup) {
              // Re-broadcast silently in case teacher joined or missed it on a relay
              sendWire('perm:request', dup);
              ack?.({ ok: true, request: dup });
              return;
            }
          }
          const item: PermissionRequestItem = {
            id: `${id}:${finalKind}:${Date.now()}`,
            socketId: id,
            userName: self.name,
            avatarColor: self.avatarColor,
            kind: finalKind,
            createdAt: Date.now(),
          };
          permRequests = [...permRequests, item];
          trigger('perm:requests-updated', { requests: permRequests });
          sendWire('perm:request', item);
          ack?.({ ok: true, request: item });
          break;
        }

        case 'perm:cancel': {
          const kind = (payload as { kind?: PermissionKind } | undefined)?.kind;
          const before = permRequests.length;
          permRequests = permRequests.filter((rq) => {
            if (rq.socketId !== id) return true;
            if (kind && rq.kind !== kind) return true;
            return false;
          });
          if (permRequests.length !== before) {
            trigger('perm:requests-updated', { requests: permRequests });
            sendWire('perm:cancel', { kind });
          }
          break;
        }

        case 'perm:respond': {
          if (!isMod(self)) {
            ack?.({ ok: false, error: 'فقط مدرس یا اپراتور می‌تواند اجازه صادر کند.' });
            return;
          }
          const d = payload as {
            targetSocketId: string;
            kind: PermissionKind;
            approve: boolean;
            grantBoth?: boolean;
            grantAll?: boolean;
          };
          const effectiveKind: PermissionKind =
            d.grantAll || d.kind === 'all'
              ? 'all'
              : d.grantBoth
                ? 'both'
                : d.kind === 'cam' || d.kind === 'both' || d.kind === 'screen' || d.kind === 'board'
                  ? d.kind
                  : 'mic';
          permRequests = permRequests.filter((rq) => {
            if (rq.socketId !== d.targetSocketId) return true;
            if (effectiveKind === 'all') return false;
            if (effectiveKind === 'both' && (rq.kind === 'mic' || rq.kind === 'cam' || rq.kind === 'both')) return false;
            return rq.kind !== d.kind;
          });
          const target = peers.get(d.targetSocketId)?.p;
          if (target && d.approve) {
            if (effectiveKind === 'mic' || effectiveKind === 'both' || effectiveKind === 'all') target.canMic = true;
            if (effectiveKind === 'cam' || effectiveKind === 'both' || effectiveKind === 'all') target.canCam = true;
            if (effectiveKind === 'screen' || effectiveKind === 'all') target.canScreen = true;
            if (effectiveKind === 'board' || effectiveKind === 'all') target.canBoard = true;
            trigger('room:participants-updated', { participants: getParticipantsList(), activeVideos: countActiveVideos() });
          }
          trigger('perm:requests-updated', { requests: permRequests });
          // Broadcast resolution so target student AND any co-moderators update immediately
          sendWire('perm:resolved', {
            targetSocketId: d.targetSocketId,
            kind: d.kind,
            approve: Boolean(d.approve),
            effectiveKind,
          });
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

        case 'webrtc:offer': {
          const { to, ...rest } = payload as { to: string; streamType?: 'cam' | 'screen'; [k: string]: unknown };
          const st = rest.streamType || 'cam';
          if (!isMod(self)) {
            if (st === 'screen' && !self.canScreen) return;
            if (st === 'cam' && !self.canMic && !self.canCam) return;
          }
          if (to) sendWire('webrtc:offer', rest, to);
          break;
        }
        case 'webrtc:answer':
        case 'webrtc:ice':
        case 'webrtc:request-media': {
          const { to, ...rest } = payload as { to: string; [k: string]: unknown };
          if (to) sendWire(event, rest, to);
          break;
        }
        case 'media:fallback-sub': {
          const { to, ...rest } = payload as { to: string; [k: string]: unknown };
          // Include our active open relay keys so the sender uses ONLY the SINGLE BEST shared broker!
          if (to) sendWire(event, { ...rest, relays: getConnectedChannelKeys() }, to);
          break;
        }
        case 'media:frame': {
          const { to, streamType, data, seq } = payload as {
            to?: string;
            streamType?: 'cam' | 'screen';
            data: string;
            seq?: number;
          };
          const st = streamType || 'cam';
          if (!isMod(self)) {
            if (st === 'screen' && !self.canScreen) return;
            if (st === 'cam' && !self.canCam) return;
          }
          if (typeof data === 'string' && data.length <= 36_000) {
            sendWire('media:frame', { streamType: st, data, seq }, to);
          }
          break;
        }
        case 'media:audio-chunk': {
          const { to, pcm, sampleRate, seq } = payload as {
            to?: string;
            pcm: string;
            sampleRate?: number;
            seq?: number;
          };
          if (!isMod(self) && !self.canMic) return;
          if (typeof pcm === 'string' && pcm.length <= 16_000) {
            sendWire('media:audio-chunk', { pcm, sampleRate: Number(sampleRate) || 8000, seq }, to);
          }
          break;
        }
      }
    },
    disconnect() {
      cleanup();
    },
  };

  setTimeout(() => {
    if (!disconnected) trigger('connect');
  }, 10);

  return socket;
}
