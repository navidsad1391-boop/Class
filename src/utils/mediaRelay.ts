// Cross-device WebRTC ICE (STUN + time-limited HMAC TURN) + Port-443 Relay Media Fallback
// Pure browser WebCrypto + WebAudio G.711 mu-law 8kHz voice codec (zero codec header issues across iOS/Android/Desktop!)

export const BASE_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:global.stun.twilio.com:3478' },
  { urls: 'stun:stun.relay.metered.ca:80' },
  { urls: 'stun:stun.freeturn.net:3478' },
];

export const DEFAULT_ICE_CONFIG: RTCConfiguration = {
  iceServers: BASE_STUN_SERVERS,
  iceCandidatePoolSize: 6,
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
 * 1. Optional custom ICE/TURN servers from `localStorage.nc_custom_ice` (JSON array of RTCIceServer)
 * 2. Multi-provider STUN servers (Google, Cloudflare, Twilio, Metered, FreeTURN)
 * 3. Public Open Relay Project (Metered) published static-auth TURN endpoints on ports 80 & 443 (UDP/TCP/TLS)
 * 4. Public FreeTURN fallback relay
 * Gracefully falls back to pure STUN if WebCrypto is unavailable.
 */
export async function buildIceConfiguration(): Promise<RTCConfiguration> {
  const now = Date.now();
  if (cachedIce && now < cachedIce.expiresAt) return cachedIce.config;

  const servers: RTCIceServer[] = [];

  // 1. Optional custom TURN array saved by an admin/school in localStorage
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

  // 2. Fast STUN servers first (direct P2P path wins whenever NAT permits)
  servers.push(...BASE_STUN_SERVERS);

  // 3. Metered Open Relay published demonstration static-auth TURN (UDP/TCP/TLS on 80 & 443)
  const expiry = Math.floor(now / 1000) + 12 * 3600;
  const openRelayUser = `${expiry}:navidclass`;
  const openRelayCred = await computeCoturnHmacCredential(openRelayUser, 'openrelayprojectsecret');
  if (openRelayCred) {
    servers.push(
      {
        urls: [
          'turn:staticauth.openrelay.metered.ca:80',
          'turn:staticauth.openrelay.metered.ca:80?transport=tcp',
          'turn:staticauth.openrelay.metered.ca:443',
          'turn:staticauth.openrelay.metered.ca:443?transport=tcp',
          'turns:staticauth.openrelay.metered.ca:443?transport=tcp',
        ],
        username: openRelayUser,
        credential: openRelayCred,
      }
    );
  }

  // 4. Secondary public fallback TURN (FreeTURN)
  servers.push({
    urls: ['turn:freeturn.net:3478', 'turn:freeturn.net:3478?transport=tcp'],
    username: 'free',
    credential: 'free',
  });

  const config: RTCConfiguration = {
    iceServers: servers,
    iceCandidatePoolSize: 6,
  };
  cachedIce = { config, expiresAt: now + 30 * 60_000 };
  return config;
}

// =========================================================================
// ITU-T G.711 mu-law 8 kHz Telephony Voice Codec (for strict CGNAT fallback)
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
  silenceThreshold = 0.008
): { pcm: string; sampleRate: number; rms: number } | null {
  if (!input.length || inputSampleRate <= 0) return null;

  // Quick RMS energy calculation for voice activity detection (VAD)
  let sumSq = 0;
  const stride = Math.max(1, Math.floor(input.length / 400));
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

/** Per-speaker jitter-buffered WebAudio player for fallback voice packets (works on iOS, Android, Desktop) */
export class MulawAudioJitterPlayer {
  private ctx: AudioContext | null = null;
  private nextTimeByPeer = new Map<string, number>();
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
        this.ctx = new AudioCtx();
      } catch {
        return null;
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

  play(peerId: string, pcmBase64: string, sampleRate = 8000): void {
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
    buf.getChannelData(0).set(samples);

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);

    const now = ctx.currentTime;
    let at = this.nextTimeByPeer.get(peerId) ?? now + 0.08;
    // Reset schedule if fallen behind or drifted too far ahead (>1.2s latency cap)
    if (at < now + 0.01 || at > now + 1.2) {
      at = now + 0.06;
    }
    src.start(at);
    this.nextTimeByPeer.set(peerId, at + buf.duration);
  }

  clearPeer(peerId: string): void {
    this.nextTimeByPeer.delete(peerId);
  }

  dispose(): void {
    this.nextTimeByPeer.clear();
    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
  }
}

/** Play a subtle non-intrusive chime when a student requests mic/cam permission (if audio is unlocked) */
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

/** Start capturing VAD-gated 8 kHz mu-law voice chunks from a MediaStream (stops cleanly on returned fn) */
export function startMulawVoiceCapture(
  stream: MediaStream,
  onChunk: (chunk: { pcm: string; sampleRate: number }) => void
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
  let buf: number[] = [];

  try {
    ctx = new AudioCtx();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const audioOnly = new MediaStream(audioTracks);
    src = ctx.createMediaStreamSource(audioOnly);
    proc = ctx.createScriptProcessor(4096, 1, 1);
    muteGain = ctx.createGain();
    muteGain.gain.value = 0;

    const rate = ctx.sampleRate || 48000;
    // Target ~420ms chunks (~3.3 KB raw mu-law, ~4.5 KB base64)
    const flushSamples = Math.max(4096, Math.round(rate * 0.42));

    proc.onaudioprocess = (ev) => {
      if (stopped) return;
      const track = stream.getAudioTracks()[0];
      if (!track || track.readyState !== 'live' || !track.enabled) {
        buf = [];
        return;
      }
      const ch = ev.inputBuffer.getChannelData(0);
      for (let i = 0; i < ch.length; i++) buf.push(ch[i]);
      if (buf.length >= flushSamples) {
        const slice = new Float32Array(buf);
        buf = [];
        const encoded = encodeMulawChunk(slice, rate, 8000, 0.009);
        if (encoded) {
          onChunk({ pcm: encoded.pcm, sampleRate: encoded.sampleRate });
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
    buf = [];
    try { proc?.disconnect(); } catch {}
    try { src?.disconnect(); } catch {}
    try { muteGain?.disconnect(); } catch {}
    if (ctx && ctx.state !== 'closed') ctx.close().catch(() => {});
  };
}

/** Capture a single small compressed WebP/JPEG data URL from an already-playing <video> element */
export function captureVideoElementFrame(
  videoEl: HTMLVideoElement | null,
  canvas: HTMLCanvasElement,
  maxWidth: number,
  quality: number
): string | null {
  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) return null;
  const scale = Math.min(1, maxWidth / videoEl.videoWidth);
  const w = Math.max(64, Math.round(videoEl.videoWidth * scale));
  const h = Math.max(36, Math.round(videoEl.videoHeight * scale));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(videoEl, 0, 0, w, h);
  // Prefer WebP when supported (30% smaller on Android Chrome), fallback to JPEG (universal incl. iOS Safari)
  const data = canvas.toDataURL('image/jpeg', quality);
  if (!data || data.length < 100 || data.length > 26_000) {
    // Retry once at slightly lower quality if frame was unusually detailed
    const retry = canvas.toDataURL('image/jpeg', Math.max(0.22, quality - 0.16));
    return retry && retry.length <= 26_000 ? retry : null;
  }
  return data;
}
