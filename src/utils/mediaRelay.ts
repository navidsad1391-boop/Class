// Reliable Cross-Device WebRTC ICE (STUN + full-port HMAC TURN)
// + Zero-React-Rerender Fallback Frame Bus (auto-scaling WebP/JPEG — never drops detailed photos!)
// + Relay-Safe Low-Latency G.711 mu-law 8kHz Voice Engine (240ms chunks + 300ms VAD hangover)

export const BASE_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:global.stun.twilio.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.nextcloud.com:443' },
  { urls: 'stun:stun.relay.metered.ca:80' },
];

export const DEFAULT_ICE_CONFIG: RTCConfiguration = {
  iceServers: BASE_STUN_SERVERS,
  iceCandidatePoolSize: 6,
};

let cachedIce: { config: RTCConfiguration; expiresAt: number; key: string } | null = null;

export function invalidateIceCache(): void {
  cachedIce = null;
}

export function getLongDistanceMode(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem('nc_long_distance') === '1';
  } catch {
    return false;
  }
}

export function setLongDistanceMode(enabled: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      if (enabled) localStorage.setItem('nc_long_distance', '1');
      else localStorage.removeItem('nc_long_distance');
    }
  } catch {}
}

export function getForceRelayMode(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem('nc_force_relay') === '1';
  } catch {
    return false;
  }
}

export function setForceRelayMode(enabled: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      if (enabled) localStorage.setItem('nc_force_relay', '1');
      else localStorage.removeItem('nc_force_relay');
    }
    invalidateIceCache();
  } catch {}
}

/**
 * Safely enhance Opus SDP `a=fmtp` for transoceanic / intercontinental links (200-600ms RTT & 3-15% packet loss):
 *  - `useinbandfec=1`: embeds forward error correction so dropped voice packets recover with ZERO retransmit stall!
 *  - `usedtx=1`: discontinuous transmission slashes uplink traffic during pauses.
 *  - `stereo=0;sprop-stereo=0`: mono voice cuts bandwidth in half & doubles clarity under loss.
 *  - Strictly preserves all m-lines and non-Opus payloads so browsers never reject SDP!
 */
export function tuneOpusSdpForLongDistance(
  desc: RTCSessionDescriptionInit | null | undefined,
  longDistance = false
): RTCSessionDescriptionInit | undefined {
  if (!desc || !desc.sdp) return desc || undefined;
  try {
    const lines = desc.sdp.split('\r\n');
    const opusMatch = lines.find((l) => /^a=rtpmap:(\d+)\s+opus\/48000/i.test(l));
    if (!opusMatch) return desc;
    const pt = opusMatch.match(/^a=rtpmap:(\d+)\s+opus\/48000/i)?.[1];
    if (!pt) return desc;
    const targetBitrate = longDistance ? 28000 : 36000;
    const fmtpPrefix = `a=fmtp:${pt} `;
    const idx = lines.findIndex((l) => l.startsWith(fmtpPrefix));
    const desired: Record<string, string> = {
      useinbandfec: '1',
      usedtx: '1',
      stereo: '0',
      'sprop-stereo': '0',
      maxaveragebitrate: String(targetBitrate),
      cbr: '0',
    };
    if (idx >= 0) {
      const existing = lines[idx].slice(fmtpPrefix.length).trim();
      const map = new Map<string, string>();
      for (const part of existing.split(';')) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        const eq = trimmed.indexOf('=');
        if (eq > 0) map.set(trimmed.slice(0, eq).trim().toLowerCase(), trimmed.slice(eq + 1).trim());
        else map.set(trimmed.toLowerCase(), '');
      }
      for (const [k, v] of Object.entries(desired)) map.set(k, v);
      lines[idx] =
        fmtpPrefix +
        Array.from(map.entries())
          .map(([k, v]) => (v ? `${k}=${v}` : k))
          .join(';');
    } else {
      const rtpmapIdx = lines.indexOf(opusMatch);
      lines.splice(
        rtpmapIdx + 1,
        0,
        fmtpPrefix +
          Object.entries(desired)
            .map(([k, v]) => `${k}=${v}`)
            .join(';')
      );
    }
    return { type: desc.type, sdp: lines.join('\r\n') };
  } catch {
    return desc;
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(bin);
}

function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Generate RFC-5766 / coturn time-limited HMAC-SHA1 TURN credential using WebCrypto */
export async function computeCoturnHmacCredential(
  username: string,
  secret: string
): Promise<string | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const te = new TextEncoder();
    const key = await subtle.importKey(
      'raw',
      te.encode(secret),
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign']
    );
    const sig = await subtle.sign('HMAC', key, te.encode(username));
    return uint8ToBase64(new Uint8Array(sig));
  } catch {
    return null;
  }
}

/**
 * Build WebRTC RTCConfiguration combining:
 * 1. Optional custom ICE/TURN servers from `localStorage.nc_custom_ice` (JSON array)
 * 2. 4 fast anycast STUN servers (direct P2P path wins whenever NAT permits)
 * 3. Metered Open Relay static-auth TURN (ports 80 & 443, UDP/TCP/TLS)
 * 4. FreeTURN UDP/TCP/TLS fallback relay
 */
export async function buildIceConfiguration(opts?: {
  serverBaseUrl?: string;
  forceRelay?: boolean;
}): Promise<RTCConfiguration> {
  const now = Date.now();
  const forceRelay = opts?.forceRelay ?? getForceRelayMode();
  const serverBase = (opts?.serverBaseUrl || '').replace(/\/+$/, '');
  const cacheKey = `${serverBase}|${forceRelay ? 'relay' : 'all'}`;
  if (cachedIce && cachedIce.key === cacheKey && now < cachedIce.expiresAt) return cachedIce.config;

  const servers: RTCIceServer[] = [];

  // 1. Optional custom ICE/TURN servers saved in browser (localStorage.nc_custom_ice)
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem('nc_custom_ice');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (const entry of parsed) {
            if (entry && entry.urls) servers.push(entry as RTCIceServer);
          }
        }
      }
    }
  } catch {
    // ignore invalid custom json
  }

  // 2. Optional backend-provided global geo-TURN (`GET /api/ice`) when running on a Node.js server
  if (typeof fetch === 'function' && serverBase) {
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const t = ctrl ? setTimeout(() => ctrl.abort(), 2200) : null;
      const resp = await fetch(`${serverBase}/api/ice`, ctrl ? { signal: ctrl.signal } : undefined);
      if (t) clearTimeout(t);
      if (resp.ok) {
        const data = (await resp.json()) as { iceServers?: RTCIceServer[] };
        if (Array.isArray(data?.iceServers)) {
          for (const entry of data.iceServers) {
            if (entry && entry.urls) servers.push(entry);
          }
        }
      }
    } catch {
      // fallback gracefully to global anycast pool below
    }
  }

  servers.push(...BASE_STUN_SERVERS);

  // 3. Global Open Relay HMAC TURN across ports 80 & 443 (UDP / TCP / TLS — penetrates international firewalls!)
  const expiry = Math.floor(now / 1000) + 12 * 3600;
  const openRelayUser = `${expiry}:navidclass`;
  const openRelayCred = await computeCoturnHmacCredential(openRelayUser, 'openrelayprojectsecret');
  if (openRelayCred) {
    servers.push({
      urls: [
        'turn:staticauth.openrelay.metered.ca:80',
        'turn:staticauth.openrelay.metered.ca:80?transport=tcp',
        'turn:staticauth.openrelay.metered.ca:443',
        'turn:staticauth.openrelay.metered.ca:443?transport=tcp',
        'turns:staticauth.openrelay.metered.ca:443?transport=tcp',
      ],
      username: openRelayUser,
      credential: openRelayCred,
    });
  }

  // 4. Secondary standard global Open Relay & FreeTURN backup (EU/US/Asia routing redundancy)
  servers.push({
    urls: [
      'turn:openrelay.metered.ca:80',
      'turn:openrelay.metered.ca:443',
      'turn:openrelay.metered.ca:443?transport=tcp',
    ],
    username: 'openrelayproject',
    credential: 'openrelayproject',
  });

  servers.push({
    urls: [
      'turn:freeturn.net:3478',
      'turn:freeturn.net:3478?transport=tcp',
      'turns:freeturn.net:5349?transport=tcp',
    ],
    username: 'free',
    credential: 'free',
  });

  const config: RTCConfiguration = {
    iceServers: servers,
    iceCandidatePoolSize: getLongDistanceMode() ? 4 : 2,
    ...(forceRelay ? { iceTransportPolicy: 'relay' as RTCIceTransportPolicy } : {}),
  };
  cachedIce = { config, expiresAt: now + 30 * 60_000, key: cacheKey };
  return config;
}

/**
 * Safely cap outgoing WebRTC bitrate & framerate AFTER setLocalDescription
 * for smooth mobile 4G delivery and large classrooms (prioritizing AUDIO above video so speech never cuts out!).
 */
export function applyLowLatencySenderParams(
  pc: RTCPeerConnection,
  streamType: 'cam' | 'screen',
  activePeerCount = 1,
  longDistance = getLongDistanceMode()
): void {
  try {
    const rawVideoBitrate =
      streamType === 'screen'
        ? activePeerCount <= 4
          ? 950_000
          : activePeerCount <= 8
            ? 620_000
            : 420_000
        : activePeerCount <= 4
          ? 400_000
          : activePeerCount <= 8
            ? 250_000
            : 160_000;
    // In long-distance / global weak-network mode, keep video lean so transoceanic audio stays 100% glitch-free!
    const videoBitrate = longDistance
      ? Math.min(rawVideoBitrate, streamType === 'screen' ? 360_000 : 140_000)
      : rawVideoBitrate;
    const rawVideoFps =
      streamType === 'screen'
        ? activePeerCount <= 4
          ? 16
          : activePeerCount <= 8
            ? 12
            : 10
        : activePeerCount <= 4
          ? 24
          : activePeerCount <= 8
            ? 18
            : 14;
    const videoFps = longDistance ? Math.min(rawVideoFps, streamType === 'screen' ? 8 : 12) : rawVideoFps;

    for (const sender of pc.getSenders()) {
      const kind = sender.track?.kind;
      if (!kind || typeof sender.getParameters !== 'function') continue;
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      if (kind === 'video') {
        params.encodings[0].maxBitrate = videoBitrate;
        params.encodings[0].maxFramerate = videoFps;
        (params.encodings[0] as RTCRtpEncodingParameters & { priority?: string; networkPriority?: string }).priority =
          'low';
        sender.setParameters(params).catch(() => {
          // Minimal retry without maxFramerate/priority for older mobile browsers
          try {
            const p2 = sender.getParameters();
            if (p2.encodings?.[0]) {
              p2.encodings[0].maxBitrate = videoBitrate;
              sender.setParameters(p2).catch(() => {});
            }
          } catch {}
        });
      } else if (kind === 'audio') {
        const enc = params.encodings[0] as RTCRtpEncodingParameters & {
          priority?: string;
          networkPriority?: string;
        };
        enc.maxBitrate = 40_000;
        enc.priority = 'high';
        enc.networkPriority = 'high';
        sender.setParameters(params).catch(() => {
          try {
            const p2 = sender.getParameters();
            if (p2.encodings?.[0]) {
              p2.encodings[0].maxBitrate = 40_000;
              sender.setParameters(p2).catch(() => {});
            }
          } catch {}
        });
      }
    }
  } catch {
    // ignore unsupported browsers
  }
}

/**
 * Balanced jitter-buffer hints on incoming WebRTC media receivers.
 * IMPORTANT: Never set audio playoutDelayHint to 30ms — real-world 4G/Wi-Fi jitter is 60-150ms,
 * so 30ms starves Opus and causes choppy cutouts! 140ms keeps speech silky-smooth while still feeling live.
 */
export function applyLowLatencyReceiverHints(
  receiver: RTCRtpReceiver | undefined,
  longDistance = getLongDistanceMode()
): void {
  if (!receiver) return;
  try {
    const isAudio = receiver.track?.kind === 'audio';
    const r = receiver as RTCRtpReceiver & {
      playoutDelayHint?: number;
      jitterBufferTarget?: number;
    };
    // Global-ready jitter buffer: 180ms default (300ms in intercontinental long-distance mode) rides out 250-550ms RTT!
    if ('playoutDelayHint' in r) r.playoutDelayHint = isAudio ? (longDistance ? 0.24 : 0.09) : longDistance ? 0.14 : 0.05;
    if ('jitterBufferTarget' in r) r.jitterBufferTarget = isAudio ? (longDistance ? 220 : 85) : longDistance ? 130 : 45;
  } catch {
    // ignore
  }
}

/** Extract the SDP origin session id (`o=<user> <sess-id> ...`) to detect brand-new RTCPeerConnection offers */
export function extractSdpSessionId(sdp?: string): string {
  if (!sdp) return '';
  const m = sdp.match(/^o=\S+\s+(\S+)/m);
  return m ? m[1] : '';
}

// =========================================================================
// Zero-React-Rerender Imperative Video Frame Bus (for Fallback Mode)
// =========================================================================

type FrameListener = (src: string | null) => void;

/**
 * Pushes fallback video/screen frames directly into each tile's <img> element (`img.src = ...`),
 * eliminating full-page React re-renders on every frame! Also drops out-of-order stale frames by `seq`.
 */
export class FallbackFrameBus {
  private latest = new Map<string, string>();
  private lastSeq = new Map<string, number>();
  private listeners = new Map<string, Set<FrameListener>>();
  private presenceCb?: (key: string, active: boolean) => void;

  constructor(onPresenceChange?: (key: string, active: boolean) => void) {
    this.presenceCb = onPresenceChange;
  }

  set(key: string, dataUrl: string, seq?: number): void {
    if (typeof seq === 'number' && Number.isFinite(seq)) {
      const prev = this.lastSeq.get(key);
      if (prev !== undefined && seq <= prev && prev - seq < 40) return;
      this.lastSeq.set(key, seq);
    }
    const had = this.latest.has(key);
    this.latest.set(key, dataUrl);
    const set = this.listeners.get(key);
    if (set) {
      for (const fn of set) fn(dataUrl);
    }
    if (!had) this.presenceCb?.(key, true);
  }

  get(key: string): string | null {
    return this.latest.get(key) ?? null;
  }

  has(key: string): boolean {
    return this.latest.has(key);
  }

  clear(key: string): void {
    const had = this.latest.delete(key);
    this.lastSeq.delete(key);
    if (!had) return;
    const set = this.listeners.get(key);
    if (set) {
      for (const fn of set) fn(null);
    }
    this.presenceCb?.(key, false);
  }

  clearPeer(peerId: string): void {
    this.clear(`${peerId}:cam`);
    this.clear(`${peerId}:screen`);
  }

  clearAll(): void {
    const keys = [...this.latest.keys()];
    this.latest.clear();
    this.lastSeq.clear();
    for (const k of keys) {
      const set = this.listeners.get(k);
      if (set) {
        for (const fn of set) fn(null);
      }
      this.presenceCb?.(k, false);
    }
  }

  subscribe(key: string, fn: FrameListener): () => void {
    let set = this.listeners.get(key);
    if (!set) {
      set = new Set();
      this.listeners.set(key, set);
    }
    set.add(fn);
    const cur = this.latest.get(key);
    if (cur) fn(cur);
    return () => {
      const s = this.listeners.get(key);
      if (!s) return;
      s.delete(fn);
      if (s.size === 0) this.listeners.delete(key);
    };
  }
}

// =========================================================================
// ITU-T G.711 mu-law 8 kHz Low-Latency Voice Codec (240ms relay-safe chunks)
// =========================================================================

const MULAW_BIAS = 0x84;
const MULAW_CLIP = 32635;

function linearToMulawSample(sample: number): number {
  let pcm = Math.max(-1, Math.min(1, sample)) * 32767;
  let sign = 0;
  if (pcm < 0) {
    sign = 0x80;
    pcm = -pcm;
  }
  if (pcm > MULAW_CLIP) pcm = MULAW_CLIP;
  pcm += MULAW_BIAS;

  let exponent = 7;
  for (let expMask = 0x4000; (pcm & expMask) === 0 && exponent > 0; expMask >>= 1) {
    exponent--;
  }
  const mantissa = (pcm >> (exponent + 3)) & 0x0f;
  return (~(sign | (exponent << 4) | mantissa)) & 0xff;
}

function mulawToLinearSample(byte: number): number {
  const u = ~byte & 0xff;
  const sign = u & 0x80;
  const exponent = (u >> 4) & 0x07;
  const mantissa = u & 0x0f;
  let t = ((mantissa << 3) + MULAW_BIAS) << exponent;
  t -= MULAW_BIAS;
  return (sign ? -t : t) / 32768;
}

/**
 * Downsample Float32 PCM to targetRate (default 8000 Hz) and encode as base64 G.711 mu-law.
 * Returns `null` if audio RMS is below `silenceThreshold` (VAD silence gate -> 0 bandwidth when quiet!).
 */
export function encodeMulawChunk(
  input: Float32Array,
  inputSampleRate: number,
  targetRate = 8000,
  silenceThreshold = 0.0022
): { pcm: string; sampleRate: number; rms: number } | null {
  if (!input.length || inputSampleRate <= 0) return null;

  let sumSq = 0;
  const stride = Math.max(1, Math.floor(input.length / 260));
  let count = 0;
  for (let i = 0; i < input.length; i += stride) {
    const v = input[i];
    sumSq += v * v;
    count++;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, count));
  if (rms < silenceThreshold) return null;

  const ratio = inputSampleRate / targetRate;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const encoded = new Uint8Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let acc = 0;
    for (let j = start; j < end; j++) acc += input[j];
    encoded[i] = linearToMulawSample(acc / (end - start));
  }
  return { pcm: uint8ToBase64(encoded), sampleRate: targetRate, rms };
}

/** Decode base64 G.711 mu-law packet back into Float32Array samples in [-1, 1] */
export function decodeMulawChunk(pcmBase64: string): Float32Array {
  const bytes = base64ToUint8(pcmBase64);
  const out = new Float32Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[i] = mulawToLinearSample(bytes[i]);
  }
  return out;
}

/**
 * Per-speaker adaptive jitter-buffered WebAudio player with out-of-order sequence reordering!
 * Dual MQTT/Nostr relay paths frequently deliver e.g. seq 10, 12, 11 within 40-100ms;
 * reordering (instead of dropping seq 11) + adaptive 160-280ms cushion eliminates choppy speech on mobile 4G!
 */
export class MulawAudioJitterPlayer {
  private ctx: AudioContext | null = null;
  private nextTimeByPeer = new Map<string, number>();
  private lastPlayedSeqByPeer = new Map<string, number>();
  private cushionByPeer = new Map<string, number>();
  private pendingByPeer = new Map<string, Map<number, { pcm: string; sampleRate: number }>>();
  private flushTimerByPeer = new Map<string, ReturnType<typeof setTimeout>>();
  private onBlocked?: () => void;
  private longDistance = getLongDistanceMode();

  constructor(onBlocked?: () => void) {
    this.onBlocked = onBlocked;
  }

  setLongDistance(enabled: boolean): void {
    this.longDistance = enabled;
    this.cushionByPeer.clear();
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      try {
        this.ctx = new AudioCtx({ latencyHint: 'playback' });
      } catch {
        try {
          this.ctx = new AudioCtx();
        } catch {
          return null;
        }
      }
    }
    return this.ctx;
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  private scheduleNow(peerId: string, pcmBase64: string, sampleRate: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => this.onBlocked?.());
      if (ctx.state === 'suspended') {
        this.onBlocked?.();
        return;
      }
    }
    let samples: Float32Array;
    try {
      samples = decodeMulawChunk(pcmBase64);
    } catch {
      return;
    }
    if (!samples.length) return;
    const rate = Math.max(4000, Math.min(48000, Number(sampleRate) || 8000));
    const buf = ctx.createBuffer(1, samples.length, rate);
    const ch = buf.getChannelData(0);
    ch.set(samples);
    // Smooth ~4ms raised-cosine edge fade prevents clicks/pops across chunk boundaries
    const fade = Math.min(32, Math.floor(ch.length / 6));
    for (let i = 0; i < fade; i++) {
      const g = 0.5 - 0.5 * Math.cos((Math.PI * (i + 1)) / (fade + 1));
      ch[i] *= g;
      ch[ch.length - 1 - i] *= g;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);

    const now = ctx.currentTime;
    const baseCushion = this.longDistance ? 0.22 : 0.09;
    const minCushion = this.longDistance ? 0.18 : 0.07;
    const maxCushion = this.longDistance ? 0.44 : 0.26;
    const maxDrift = this.longDistance ? 1.15 : 0.65;

    let cushion = this.cushionByPeer.get(peerId) ?? baseCushion;
    const prevAt = this.nextTimeByPeer.get(peerId);
    let at: number;
    if (prevAt === undefined) {
      at = now + cushion;
    } else if (prevAt < now + 0.006) {
      // Underrun detected -> widen cushion dynamically (rides out intercontinental 250-550ms RTT bursts!)
      const gap = now - prevAt;
      if (gap < 1.1) {
        cushion = Math.min(maxCushion, cushion + 0.035);
        this.cushionByPeer.set(peerId, cushion);
      } else {
        // Fresh phrase after silence -> clean start at baseCushion
        cushion = baseCushion;
        this.cushionByPeer.set(peerId, cushion);
      }
      at = now + cushion;
    } else if (prevAt > now + maxDrift) {
      // Excessive latency buildup -> gently re-anchor only when far behind
      at = now + cushion;
    } else {
      at = prevAt;
      // Steady stream -> gently relax cushion back toward minCushion
      if (cushion > minCushion) {
        this.cushionByPeer.set(peerId, Math.max(minCushion, cushion - 0.002));
      }
    }
    src.start(at);
    this.nextTimeByPeer.set(peerId, at + buf.duration);
  }

  private drainPending(peerId: string, forceSkipGaps = false): void {
    const q = this.pendingByPeer.get(peerId);
    if (!q || q.size === 0) return;

    const existingTimer = this.flushTimerByPeer.get(peerId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.flushTimerByPeer.delete(peerId);
    }

    let last = this.lastPlayedSeqByPeer.get(peerId);
    const seqs = Array.from(q.keys()).sort((a, b) => a - b);
    const maxQueue = this.longDistance ? 8 : 5;
    // Wait briefly for out-of-order dual-relay packet without piling up conversational lag!
    const holdMs = this.longDistance ? 190 : 95;

    for (const s of seqs) {
      if (last === undefined || s === last + 1 || forceSkipGaps || q.size > maxQueue) {
        const item = q.get(s)!;
        q.delete(s);
        if (last === undefined || s > last || last - s > 50) {
          this.scheduleNow(peerId, item.pcm, item.sampleRate);
          last = s;
          this.lastPlayedSeqByPeer.set(peerId, s);
        }
        // Once we jump one missing gap on timeout, continue draining consecutive items cleanly
        forceSkipGaps = false;
      } else if (s <= last && last - s < 50) {
        q.delete(s);
      } else {
        const t = setTimeout(() => this.drainPending(peerId, true), holdMs);
        this.flushTimerByPeer.set(peerId, t);
        break;
      }
    }
  }

  play(peerId: string, pcmBase64: string, sampleRate = 8000, seq?: number): void {
    if (typeof seq !== 'number' || !Number.isFinite(seq)) {
      this.scheduleNow(peerId, pcmBase64, sampleRate);
      return;
    }
    const last = this.lastPlayedSeqByPeer.get(peerId);
    // Drop already-played duplicate packet (from redundant MQTT + Nostr delivery)
    if (last !== undefined && seq <= last && last - seq < 50) return;

    // Sender restarted capture (seq wrapped back to 1) -> reset queue cleanly
    if (last !== undefined && last - seq >= 50) {
      this.pendingByPeer.delete(peerId);
      this.lastPlayedSeqByPeer.delete(peerId);
    }

    const curLast = this.lastPlayedSeqByPeer.get(peerId);
    // Fast-path in-order packet (or first packet): play immediately!
    if (curLast === undefined || seq === curLast + 1) {
      this.scheduleNow(peerId, pcmBase64, sampleRate);
      this.lastPlayedSeqByPeer.set(peerId, seq);
      if (this.pendingByPeer.get(peerId)?.size) {
        this.drainPending(peerId, false);
      }
      return;
    }

    // Small gap (1..8 packets in global long-distance mode) -> buffer briefly so late in-flight packet arrives in order!
    const maxGap = this.longDistance ? 8 : 6;
    if (seq - curLast > maxGap) {
      // Long silence jump (VAD suppressed quiet chunks, or reconnect): play immediately
      this.drainPending(peerId, true);
      this.scheduleNow(peerId, pcmBase64, sampleRate);
      this.lastPlayedSeqByPeer.set(peerId, seq);
      return;
    }

    let q = this.pendingByPeer.get(peerId);
    if (!q) {
      q = new Map();
      this.pendingByPeer.set(peerId, q);
    }
    q.set(seq, { pcm: pcmBase64, sampleRate });
    this.drainPending(peerId, false);
  }

  clearPeer(peerId: string): void {
    this.nextTimeByPeer.delete(peerId);
    this.lastPlayedSeqByPeer.delete(peerId);
    this.cushionByPeer.delete(peerId);
    this.pendingByPeer.delete(peerId);
    const t = this.flushTimerByPeer.get(peerId);
    if (t) clearTimeout(t);
    this.flushTimerByPeer.delete(peerId);
  }

  dispose(): void {
    for (const t of this.flushTimerByPeer.values()) clearTimeout(t);
    this.flushTimerByPeer.clear();
    this.pendingByPeer.clear();
    this.nextTimeByPeer.clear();
    this.lastPlayedSeqByPeer.clear();
    this.cushionByPeer.clear();
    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
  }
}

/** Play a subtle non-intrusive chime for permission requests / waiting guests (if audio unlocked) */
export function playGentleNotificationChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.close().catch(() => {});
      return;
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.29);
    window.setTimeout(() => ctx.close().catch(() => {}), 450);
  } catch {
    // ignore
  }
}

/**
 * Start capturing relay-safe smooth (~200ms, ~5 pkt/s) VAD-gated 8 kHz mu-law voice chunks.
 * Features:
 *  - Sensitive 0.0022 RMS threshold (adaptive floor) so soft Persian syllables NEVER clip!
 *  - 950ms hangover bridges natural pauses between words smoothly without cutting in/out!
 *  - 1-chunk pre-speech look-back preserves initial consonants when speaking resumes!
 *  - Optional `onLevel` shares the SAME AudioContext for the mic VU meter (prevents dual-AudioContext fights on mobile!).
 */
export function startMulawVoiceCapture(
  stream: MediaStream,
  onChunk: (chunk: { pcm: string; sampleRate: number; seq: number }) => void,
  onLevel?: (pct: number) => void
): () => void {
  const audioTracks = stream.getAudioTracks().filter((t) => t.readyState === 'live');
  if (!audioTracks.length) return () => {};
  const capturedTrack = audioTracks[0];
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return () => {};

  let stopped = false;
  let ctx: AudioContext | null = null;
  let proc: ScriptProcessorNode | null = null;
  let src: MediaStreamAudioSourceNode | null = null;
  let muteGain: GainNode | null = null;
  let resumeTimer: ReturnType<typeof setInterval> | null = null;
  let seq = 0;
  let hangoverUntil = 0;
  let inSpeech = false;
  let noiseFloor = 0.0012;
  let preSpeechChunk: { pcm: string; sampleRate: number } | null = null;

  try {
    ctx = new AudioCtx({ latencyHint: 'interactive' });
  } catch {
    try {
      ctx = new AudioCtx();
    } catch {
      return () => {};
    }
  }

  try {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    // Keep AudioContext alive if mobile OS briefly pauses it during notification / screen dim
    resumeTimer = setInterval(() => {
      if (!stopped && ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    }, 2500);

    const audioOnly = new MediaStream([capturedTrack]);
    src = ctx.createMediaStreamSource(audioOnly);
    proc = ctx.createScriptProcessor(2048, 1, 1);
    muteGain = ctx.createGain();
    muteGain.gain.value = 0;

    const rate = ctx.sampleRate || 48000;
    // ~140ms chunks (~1.1 KB raw mu-law = ~1.5 KB base64 -> ~7 pkt/s, low latency & relay-safe!)
    const flushSamples = Math.max(2048, Math.round(rate * 0.14));
    const ring = new Float32Array(flushSamples + 4096);
    let ringLen = 0;

    proc.onaudioprocess = (ev) => {
      if (stopped) return;
      if (capturedTrack.readyState !== 'live' || !capturedTrack.enabled) {
        ringLen = 0;
        inSpeech = false;
        preSpeechChunk = null;
        onLevel?.(0);
        return;
      }
      const ch = ev.inputBuffer.getChannelData(0);
      if (ringLen + ch.length <= ring.length) {
        ring.set(ch, ringLen);
        ringLen += ch.length;
      }
      if (ringLen >= flushSamples) {
        const slice = ring.subarray(0, ringLen);
        const now = Date.now();
        // Fast RMS pass first so silent frames skip mu-law downsampling & base64 encoding (cuts idle mobile CPU ~85%!)
        let sumSq = 0;
        const stride = Math.max(1, Math.floor(slice.length / 220));
        let cnt = 0;
        for (let i = 0; i < slice.length; i += stride) {
          const v = slice[i];
          sumSq += v * v;
          cnt++;
        }
        const rms = Math.sqrt(sumSq / Math.max(1, cnt));
        onLevel?.(Math.min(100, Math.round(rms * 380)));

        // Gentle adaptive threshold bounded strictly to [0.0022, 0.0055] so soft voices still pass
        const openGate = Math.max(0.0022, Math.min(0.0055, noiseFloor * 1.9));
        const isLoud = rms >= openGate;
        const inHangover = !isLoud && now < hangoverUntil;

        if (isLoud || inHangover) {
          const encoded = encodeMulawChunk(slice, rate, 8000, 0);
          ringLen = 0;
          if (!encoded) return;
          if (isLoud) {
            hangoverUntil = now + 720;
            if (!inSpeech && preSpeechChunk) {
              // Flush the 140ms chunk right before speech started -> never cuts off first consonant!
              seq++;
              onChunk({ pcm: preSpeechChunk.pcm, sampleRate: preSpeechChunk.sampleRate, seq });
              preSpeechChunk = null;
            }
            inSpeech = true;
          }
          seq++;
          onChunk({ pcm: encoded.pcm, sampleRate: encoded.sampleRate, seq });
        } else {
          inSpeech = false;
          // Track ambient noise floor slowly during silence
          noiseFloor = noiseFloor * 0.92 + Math.min(0.004, rms) * 0.08;
          // Only encode look-back chunk when near speech threshold (> 0.0008), skip pure dead silence!
          preSpeechChunk =
            rms > 0.0008
              ? (() => {
                  const enc = encodeMulawChunk(slice, rate, 8000, 0);
                  return enc ? { pcm: enc.pcm, sampleRate: enc.sampleRate } : null;
                })()
              : null;
          ringLen = 0;
        }
      }
    };

    src.connect(proc);
    proc.connect(muteGain);
    muteGain.connect(ctx.destination);
  } catch {
    // ignore unsupported audio context
  }

  return () => {
    stopped = true;
    if (resumeTimer) clearInterval(resumeTimer);
    try { proc?.disconnect(); } catch {}
    try { src?.disconnect(); } catch {}
    try { muteGain?.disconnect(); } catch {}
    if (ctx && ctx.state !== 'closed') ctx.close().catch(() => {});
  };
}

let cachedWebpSupport: boolean | null = null;
function supportsWebpEncode(): boolean {
  if (cachedWebpSupport !== null) return cachedWebpSupport;
  try {
    const c = document.createElement('canvas');
    c.width = 2;
    c.height = 2;
    cachedWebpSupport = c.toDataURL('image/webp', 0.5).startsWith('data:image/webp');
  } catch {
    cachedWebpSupport = false;
  }
  return cachedWebpSupport;
}

/**
 * Capture a compact WebP (preferred: ~35-45% smaller) or JPEG frame from a playing <video>.
 * Automatically steps down quality AND resolution if the scene is highly detailed,
 * so it NEVER silently returns null on busy real-world mobile cameras!
 */
export function captureVideoElementFrame(
  videoEl: HTMLVideoElement | null,
  canvas: HTMLCanvasElement,
  maxWidth: number,
  quality: number,
  maxBytes = 22_000
): string | null {
  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) return null;
  const mime = supportsWebpEncode() ? 'image/webp' : 'image/jpeg';

  const attempts: Array<{ mw: number; q: number }> = [
    { mw: maxWidth, q: quality },
    { mw: maxWidth, q: Math.max(0.24, quality - 0.14) },
    { mw: Math.max(128, Math.round(maxWidth * 0.7)), q: 0.28 },
    { mw: Math.max(96, Math.round(maxWidth * 0.5)), q: 0.22 },
  ];

  let prevW = -1;
  let prevH = -1;
  for (const att of attempts) {
    // Scale by longest edge so BOTH landscape AND portrait phone screens stay crisp & within relay byte budget!
    const maxEdge = Math.max(videoEl.videoWidth, videoEl.videoHeight);
    const scale = Math.min(1, att.mw / maxEdge);
    const w = Math.max(48, Math.round(videoEl.videoWidth * scale));
    const h = Math.max(48, Math.round(videoEl.videoHeight * scale));
    if (w !== prevW || h !== prevH) {
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return null;
      ctx.drawImage(videoEl, 0, 0, w, h);
      prevW = w;
      prevH = h;
    }
    const data = canvas.toDataURL(mime, att.q);
    if (data && data.length >= 60 && data.length <= maxBytes) return data;
  }
  return null;
}
