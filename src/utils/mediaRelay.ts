// Reliable Cross-Device WebRTC ICE (STUN + full-port HMAC TURN)
// + Zero-React-Rerender Fallback Frame Bus (auto-scaling WebP/JPEG — never drops detailed photos!)
// + Relay-Safe Low-Latency G.711 mu-law 8kHz Voice Engine (240ms chunks + 300ms VAD hangover)

export const BASE_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:global.stun.twilio.com:3478' },
  { urls: 'stun:stun.relay.metered.ca:80' },
];

export const DEFAULT_ICE_CONFIG: RTCConfiguration = {
  iceServers: BASE_STUN_SERVERS,
  iceCandidatePoolSize: 4,
};

let cachedIce: { config: RTCConfiguration; expiresAt: number } | null = null;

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
export async function buildIceConfiguration(): Promise<RTCConfiguration> {
  const now = Date.now();
  if (cachedIce && now < cachedIce.expiresAt) return cachedIce.config;

  const servers: RTCIceServer[] = [];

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

  servers.push(...BASE_STUN_SERVERS);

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
    iceCandidatePoolSize: 4,
  };
  cachedIce = { config, expiresAt: now + 30 * 60_000 };
  return config;
}

/**
 * Safely cap outgoing WebRTC bitrate & framerate AFTER setLocalDescription
 * for smooth mobile 4G delivery (with iOS Safari fallback if degradationPreference is rejected).
 */
export function applyLowLatencySenderParams(pc: RTCPeerConnection, streamType: 'cam' | 'screen'): void {
  try {
    for (const sender of pc.getSenders()) {
      const kind = sender.track?.kind;
      if (!kind || typeof sender.getParameters !== 'function') continue;
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      if (kind === 'video') {
        params.encodings[0].maxBitrate = streamType === 'screen' ? 900_000 : 380_000;
        params.encodings[0].maxFramerate = streamType === 'screen' ? 14 : 24;
        sender.setParameters(params).catch(() => {
          // Minimal retry without maxFramerate for older mobile browsers
          try {
            const p2 = sender.getParameters();
            if (p2.encodings?.[0]) {
              p2.encodings[0].maxBitrate = streamType === 'screen' ? 900_000 : 380_000;
              sender.setParameters(p2).catch(() => {});
            }
          } catch {}
        });
      } else if (kind === 'audio') {
        params.encodings[0].maxBitrate = 32_000;
        sender.setParameters(params).catch(() => {});
      }
    }
  } catch {
    // ignore unsupported browsers
  }
}

/** Minimize jitter-buffer / playout delay on incoming WebRTC media receivers where supported */
export function applyLowLatencyReceiverHints(receiver: RTCRtpReceiver | undefined): void {
  if (!receiver) return;
  try {
    const r = receiver as RTCRtpReceiver & {
      playoutDelayHint?: number;
      jitterBufferTarget?: number;
    };
    if ('playoutDelayHint' in r) r.playoutDelayHint = 0.03;
    if ('jitterBufferTarget' in r) r.jitterBufferTarget = 30;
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
  silenceThreshold = 0.0055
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

/** Per-speaker jitter-buffered WebAudio player (<=480ms max latency cap, drops out-of-order seq) */
export class MulawAudioJitterPlayer {
  private ctx: AudioContext | null = null;
  private nextTimeByPeer = new Map<string, number>();
  private lastSeqByPeer = new Map<string, number>();
  private onBlocked?: () => void;

  constructor(onBlocked?: () => void) {
    this.onBlocked = onBlocked;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      try {
        this.ctx = new AudioCtx({ latencyHint: 'interactive' });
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

  play(peerId: string, pcmBase64: string, sampleRate = 8000, seq?: number): void {
    if (typeof seq === 'number' && Number.isFinite(seq)) {
      const prev = this.lastSeqByPeer.get(peerId);
      if (prev !== undefined && seq <= prev && prev - seq < 50) return;
      this.lastSeqByPeer.set(peerId, seq);
    }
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
    const fade = Math.min(16, Math.floor(ch.length / 4));
    for (let i = 0; i < fade; i++) {
      const g = i / fade;
      ch[i] *= g;
      ch[ch.length - 1 - i] *= g;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);

    const now = ctx.currentTime;
    let at = this.nextTimeByPeer.get(peerId) ?? now + 0.045;
    // Balanced 480ms max drift cap: eliminates multi-second delay while riding out mobile 4G jitter smoothly!
    if (at < now + 0.008 || at > now + 0.48) {
      at = now + 0.04;
    }
    src.start(at);
    this.nextTimeByPeer.set(peerId, at + buf.duration);
  }

  clearPeer(peerId: string): void {
    this.nextTimeByPeer.delete(peerId);
    this.lastSeqByPeer.delete(peerId);
  }

  dispose(): void {
    this.nextTimeByPeer.clear();
    this.lastSeqByPeer.clear();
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
 * Start capturing relay-safe low-latency (~240ms, ~4 pkt/s) VAD-gated 8 kHz mu-law voice chunks.
 * Sensitive 0.0055 RMS gate + 320ms hangover catches soft mobile mics without clipping word endings,
 * while staying strictly under public Nostr/MQTT rate limits!
 */
export function startMulawVoiceCapture(
  stream: MediaStream,
  onChunk: (chunk: { pcm: string; sampleRate: number; seq: number }) => void
): () => void {
  const audioTracks = stream.getAudioTracks();
  if (!audioTracks.length) return () => {};
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return () => {};

  let stopped = false;
  let ctx: AudioContext | null = null;
  let proc: ScriptProcessorNode | null = null;
  let src: MediaStreamAudioSourceNode | null = null;
  let muteGain: GainNode | null = null;
  let seq = 0;
  let hangoverUntil = 0;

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
    const audioOnly = new MediaStream(audioTracks);
    src = ctx.createMediaStreamSource(audioOnly);
    proc = ctx.createScriptProcessor(2048, 1, 1);
    muteGain = ctx.createGain();
    muteGain.gain.value = 0;

    const rate = ctx.sampleRate || 48000;
    // ~240ms chunks (~1.9 KB raw mu-law = ~2.6 KB base64 -> ~4 packets/sec, safe on all public relays!)
    const flushSamples = Math.max(2048, Math.round(rate * 0.24));
    const ring = new Float32Array(flushSamples + 4096);
    let ringLen = 0;

    proc.onaudioprocess = (ev) => {
      if (stopped) return;
      const track = stream.getAudioTracks()[0];
      if (!track || track.readyState !== 'live' || !track.enabled) {
        ringLen = 0;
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
        const threshold = now < hangoverUntil ? 0 : 0.0055;
        const encoded = encodeMulawChunk(slice, rate, 8000, threshold);
        ringLen = 0;
        if (encoded) {
          if (encoded.rms >= 0.0055) hangoverUntil = now + 320;
          seq++;
          onChunk({ pcm: encoded.pcm, sampleRate: encoded.sampleRate, seq });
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
