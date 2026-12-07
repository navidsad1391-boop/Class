/**
 * Serverless Cross-Device Short-Code Room Registry & Protocol Helpers (Port 443 + MQTT Retained).
 * Stores ONLY salted SHA-256 password verifiers (`tv`, `gp`) — NEVER plaintext passwords.
 */
import { schnorr } from '@noble/secp256k1';
import { sha256Hex } from './hash';
import { decodeRoomConfig, encodeRoomConfig, type EncodedRoomConfig } from './roomLink';

// Globally distributed port-443 public Nostr relays (North America, Europe, Asia-Pacific/Japan, Anycast)
// supporting NIP-78 replaceable events (kind 30078)
export const NOSTR_STORAGE_RELAYS = [
  'wss://nos.lol',                  // EU (Germany/Finland)
  'wss://relay.primal.net',         // US / Global CDN
  'wss://relay.nostr.net',          // Global
  'wss://nostr-01.yakihonne.com',   // Global / Asia
  'wss://relay.snort.social',       // EU / Global
  'wss://nostr.mom',                // EU
  'wss://relay.nostr.wirednet.jp',  // Asia-Pacific (Japan)
  'wss://nostr.sathoarder.com',     // US
  'wss://relay.nostr.band',         // EU / Global
];

// Fast globally distributed port-443 Nostr relays for real-time ephemeral room events (kind 25419)
export const NOSTR_LIVE_RELAYS = [
  'wss://nos.lol',                  // EU (Germany)
  'wss://relay.primal.net',         // US / Global Anycast
  'wss://relay.nostr.net',          // Global
  'wss://nostr-01.yakihonne.com',   // Asia / Global
  'wss://relay.snort.social',       // EU / Global
  'wss://nostr.mom',                // EU
  'wss://relay.damus.io',           // North America (Cloudflare)
  'wss://relay.nostr.com',          // US
  'wss://yabu.me',                  // Asia-Pacific (Japan)
  'wss://relay.nostr.wirednet.jp',  // Asia-Pacific (Japan)
  'wss://relay.nostr.band',         // EU / Global
];

// Globally distributed anonymous MQTT-over-WSS brokers (includes PORT 443 to pierce strict firewalls worldwide!)
export const MQTT_BROKERS = [
  { name: 'Eclipse443', url: 'wss://mqtt.eclipseprojects.io:443/mqtt' }, // Port 443 — bypasses corporate/school/ISP blocks!
  { name: 'EMQX', url: 'wss://broker.emqx.io:8084/mqtt' },               // Global / Asia-EU-US
  { name: 'HiveMQ', url: 'wss://broker.hivemq.com:8884/mqtt' },          // Europe / North America
  { name: 'Mosquitto', url: 'wss://test.mosquitto.org:8081' },           // UK / Europe
  { name: 'ConnectMQ', url: 'wss://broker.connectmq.com:8084/mqtt' },    // North America / Global
];

export const NTFY_BASE = 'https://ntfy.sh';

// Clean 6-char alphabet without ambiguous 0/o/1/i/l (32^6 = 1,073,741,824 combinations)
const SHORT_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function generateShortClassCode(len = 6): string {
  const arr = new Uint8Array(len);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < len; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < len; i++) out += SHORT_ALPHABET[arr[i] % SHORT_ALPHABET.length];
  return out;
}

export function roomMetaTag(slug: string): string {
  return `ncm_${sha256Hex(`navidclass_meta_v2:${slug.toLowerCase()}`).slice(0, 18)}`;
}

export function roomLiveTag(slug: string, legacyRelayKey?: string): string {
  const key = legacyRelayKey && legacyRelayKey.startsWith('legacy:') ? legacyRelayKey : slug.toLowerCase();
  return `ncr_${sha256Hex(`navidclass_live_v2:${key}`).slice(0, 18)}`;
}

// ---- Byte / hex helpers ----
const te = new TextEncoder();
const td = new TextDecoder();

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export interface NostrSigner {
  secretKey: Uint8Array;
  pubkey: string;
}

export function createNostrSigner(): NostrSigner {
  const { secretKey, publicKey } = schnorr.keygen();
  return { secretKey, pubkey: bytesToHex(publicKey) };
}

export interface SignedNostrEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
}

export async function signNostrEvent(
  kind: number,
  tags: string[][],
  content: string,
  signer: NostrSigner = createNostrSigner()
): Promise<SignedNostrEvent> {
  const created_at = Math.floor(Date.now() / 1000);
  const serialized = JSON.stringify([0, signer.pubkey, created_at, kind, tags, content]);
  const idHex = sha256Hex(serialized);
  const idBytes = hexToBytes(idHex);
  const sigBytes = await schnorr.signAsync(idBytes, signer.secretKey);
  return {
    id: idHex,
    pubkey: signer.pubkey,
    created_at,
    kind,
    tags,
    content,
    sig: bytesToHex(sigBytes),
  };
}

// ---- Minimal OASIS MQTT v3.1.1 packet codec (QoS 0 + optional retain flag!) ----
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

export function mqttEncodePublish(topic: string, payload: string, retain = false): Uint8Array {
  const header = retain ? 0x31 : 0x30; // QoS 0, optional RETAIN bit
  return buildPacket(header, [encodeMqttStr(topic), te.encode(payload)]);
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

// ---- Cloud Room Metadata Publish (Nostr NIP-78 + ntfy.sh port 443 + MQTT retained) ----
const META_PREFIX = 'NCM2:';

function encodeMetaPayload(cfg: EncodedRoomConfig): string {
  return `${META_PREFIX}${encodeRoomConfig(cfg)}`;
}

function decodeMetaPayload(raw: string, expectedSlug: string): EncodedRoomConfig | null {
  const trimmed = (raw || '').trim();
  if (!trimmed.startsWith(META_PREFIX)) return null;
  const cfg = decodeRoomConfig(trimmed.slice(META_PREFIX.length));
  if (!cfg || cfg.s.toLowerCase() !== expectedSlug.toLowerCase()) return null;
  return cfg;
}

export async function publishRoomMetaToCloud(
  cfg: EncodedRoomConfig,
  waitMs = 2800
): Promise<{ saved: boolean; channels: string[] }> {
  if (typeof window === 'undefined' || typeof WebSocket === 'undefined') {
    return { saved: false, channels: [] };
  }

  const tag = roomMetaTag(cfg.s);
  const payload = encodeMetaPayload(cfg);
  const channels: string[] = [];

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve({ saved: channels.length > 0, channels: [...channels] });
    };
    const markOk = (label: string) => {
      if (!channels.includes(label)) channels.push(label);
      // Resolve quickly once at least 2 independent cloud channels confirm (rest continue in background!)
      if (channels.length >= 2) finish();
    };

    window.setTimeout(finish, waitMs);

    // 1. Port-443 HTTPS POST to ntfy.sh (plain text body -> zero CORS preflight!)
    fetch(`${NTFY_BASE}/${tag}`, {
      method: 'POST',
      body: payload,
    })
      .then((res) => {
        if (res.ok) markOk('ntfy');
      })
      .catch(() => {});

    // 2. Port-443 Nostr NIP-78 persistent replaceable event (kind 30078) across 6 verified relays
    signNostrEvent(30078, [['d', tag], ['t', tag]], payload)
      .then((ev) => {
        const frame = JSON.stringify(['EVENT', ev]);
        for (const url of NOSTR_STORAGE_RELAYS.slice(0, 6)) {
          try {
            const ws = new WebSocket(url);
            const t = window.setTimeout(() => {
              try {
                ws.close();
              } catch {
                // ignore
              }
            }, 6500);
            ws.onopen = () => {
              try {
                ws.send(frame);
              } catch {
                // ignore
              }
            };
            ws.onmessage = (msg) => {
              try {
                const arr = JSON.parse(String(msg.data));
                if (Array.isArray(arr) && arr[0] === 'OK' && arr[1] === ev.id && arr[2] === true) {
                  markOk(`nostr:${new URL(url).hostname}`);
                  clearTimeout(t);
                  ws.close();
                }
              } catch {
                // ignore
              }
            };
            ws.onerror = () => {
              clearTimeout(t);
            };
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {});

    // 3. MQTT retained message (retain=1) across public WSS brokers in parallel
    const mqttTopic = `navidclass/v2/m/${tag}`;
    for (const broker of MQTT_BROKERS.slice(0, 3)) {
      try {
        const ws = new WebSocket(broker.url, 'mqtt');
        ws.binaryType = 'arraybuffer';
        let rx: Uint8Array = new Uint8Array(0);
        const t = window.setTimeout(() => {
          try {
            ws.close();
          } catch {
            // ignore
          }
        }, 5500);
        ws.onopen = () => {
          ws.send(mqttEncodeConnect(`ncmp_${generateShortClassCode(8)}`, 15));
        };
        ws.onmessage = (ev) => {
          const inc = new Uint8Array(ev.data as ArrayBuffer);
          const m = new Uint8Array(rx.length + inc.length);
          m.set(rx);
          m.set(inc, rx.length);
          const { packets, rest } = mqttDecodePackets(m);
          rx = rest;
          for (const pkt of packets) {
            if (pkt.type === 2) {
              // CONNACK -> send retained PUBLISH
              ws.send(mqttEncodePublish(mqttTopic, payload, true));
              markOk(`mqtt:${broker.name}`);
              window.setTimeout(() => {
                clearTimeout(t);
                try {
                  if (ws.readyState === WebSocket.OPEN) ws.send(new Uint8Array([0xe0, 0x00]));
                  ws.close();
                } catch {
                  // ignore
                }
              }, 350);
            }
          }
        };
        ws.onerror = () => clearTimeout(t);
      } catch {
        // ignore
      }
    }
  });
}

// ---- Cloud Room Metadata Lookup (races Nostr + ntfy.sh + MQTT retained; first valid reply wins!) ----
export async function fetchRoomMetaFromCloud(
  slug: string,
  timeoutMs = 4200
): Promise<EncodedRoomConfig | null> {
  if (typeof window === 'undefined' || !slug) return null;
  const tag = roomMetaTag(slug);

  return new Promise((resolve) => {
    let done = false;
    const sockets: WebSocket[] = [];
    const closeAll = () => {
      for (const s of sockets) {
        try {
          s.close();
        } catch {
          // ignore
        }
      }
    };
    const win = (cfg: EncodedRoomConfig) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      closeAll();
      resolve(cfg);
    };

    const timer = window.setTimeout(() => {
      if (done) return;
      done = true;
      closeAll();
      resolve(null);
    }, timeoutMs);

    // 1. Port-443 HTTPS poll from ntfy.sh
    fetch(`${NTFY_BASE}/${tag}/json?poll=1&since=all`)
      .then((res) => (res.ok ? res.text() : ''))
      .then((text) => {
        if (done || !text) return;
        const lines = text.trim().split('\n').reverse();
        for (const line of lines) {
          try {
            const obj = JSON.parse(line) as { event?: string; message?: string };
            if (obj.event === 'message' && obj.message) {
              const cfg = decodeMetaPayload(obj.message, slug);
              if (cfg) {
                win(cfg);
                return;
              }
            }
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {});

    // 2. Port-443 Nostr NIP-78 query across all 8 verified storage relays
    if (typeof WebSocket !== 'undefined') {
      const subId = `s_${generateShortClassCode(6)}`;
      const reqFrame = JSON.stringify(['REQ', subId, { kinds: [30078], '#d': [tag], limit: 5 }]);
      for (const url of NOSTR_STORAGE_RELAYS) {
        try {
          const ws = new WebSocket(url);
          sockets.push(ws);
          ws.onopen = () => {
            if (!done) ws.send(reqFrame);
          };
          ws.onmessage = (ev) => {
            if (done) return;
            try {
              const arr = JSON.parse(String(ev.data));
              if (Array.isArray(arr) && arr[0] === 'EVENT' && arr[2]?.content) {
                const cfg = decodeMetaPayload(String(arr[2].content), slug);
                if (cfg) win(cfg);
              } else if (Array.isArray(arr) && arr[0] === 'EOSE') {
                ws.close();
              }
            } catch {
              // ignore
            }
          };
        } catch {
          // ignore
        }
      }

      // 3. MQTT retained message query across EMQX, HiveMQ, Mosquitto
      const mqttTopic = `navidclass/v2/m/${tag}`;
      for (const broker of MQTT_BROKERS.slice(0, 3)) {
        try {
          const ws = new WebSocket(broker.url, 'mqtt');
          ws.binaryType = 'arraybuffer';
          sockets.push(ws);
          let rx: Uint8Array = new Uint8Array(0);
          ws.onopen = () => {
            if (!done) ws.send(mqttEncodeConnect(`ncmr_${generateShortClassCode(8)}`, 15));
          };
          ws.onmessage = (ev) => {
            if (done) return;
            const inc = new Uint8Array(ev.data as ArrayBuffer);
            const m = new Uint8Array(rx.length + inc.length);
            m.set(rx);
            m.set(inc, rx.length);
            const { packets, rest } = mqttDecodePackets(m);
            rx = rest;
            for (const pkt of packets) {
              if (pkt.type === 2) {
                ws.send(mqttEncodeSubscribe(1, mqttTopic));
              } else if (pkt.type === 3 && pkt.payload) {
                const cfg = decodeMetaPayload(pkt.payload, slug);
                if (cfg) win(cfg);
              }
            }
          };
        } catch {
          // ignore
        }
      }
    }
  });
}
