import { fromBase64Url, toBase64Url } from './hash';

export interface EncodedRoomConfig {
  v: 1;
  s: string; // slug
  t: string; // title
  sc?: string; // school_name
  tn?: string; // teacher_name
  tu?: string; // teacher_username (lowercase)
  tv?: string; // double-salted SHA-256 teacher password verifier (never plaintext)
  gp?: string; // double-salted SHA-256 guest password verifier (optional)
  sa: string; // salt
  rk: string; // secret relay key for private room signaling topic
  rt: 'class' | 'webinar' | 'video_conference';
  ms?: number; // simultaneous student capacity, independent of camera count
  mc: number; // max_cameras
  ag: 0 | 1; // allow_guest
  re: 0 | 1; // recording_enabled
  ex?: string; // optional subscription expiry date (YYYY-MM-DD)
  st?: 'active' | 'archived'; // room active vs blocked by creator
}

export function encodeRoomConfig(cfg: EncodedRoomConfig): string {
  const clean: Record<string, unknown> = {
    v: 1,
    s: cfg.s,
    t: cfg.t,
    sa: cfg.sa,
    rk: cfg.rk,
    rt: cfg.rt,
    mc: cfg.mc,
    ag: cfg.ag,
    re: cfg.re,
  };
  if (cfg.ms !== undefined) clean.ms = cfg.ms;
  if (cfg.sc) clean.sc = cfg.sc;
  if (cfg.tn) clean.tn = cfg.tn;
  if (cfg.tu) clean.tu = cfg.tu;
  if (cfg.tv) clean.tv = cfg.tv;
  if (cfg.gp) clean.gp = cfg.gp;
  if (cfg.ex) clean.ex = cfg.ex;
  if (cfg.st === 'archived') clean.st = 'archived';
  return toBase64Url(JSON.stringify(clean));
}

export function decodeRoomConfig(raw: string | null | undefined): EncodedRoomConfig | null {
  if (!raw || raw.length > 4096) return null;
  try {
    const parsed = JSON.parse(fromBase64Url(raw)) as Partial<EncodedRoomConfig>;
    if (!parsed || parsed.v !== 1 || typeof parsed.s !== 'string' || typeof parsed.t !== 'string') {
      return null;
    }
    const rt =
      parsed.rt === 'webinar' || parsed.rt === 'video_conference' || parsed.rt === 'class'
        ? parsed.rt
        : 'class';
    return {
      v: 1,
      s: parsed.s.slice(0, 80),
      t: parsed.t.slice(0, 140),
      sc: typeof parsed.sc === 'string' ? parsed.sc.slice(0, 120) : '',
      tn: typeof parsed.tn === 'string' ? parsed.tn.slice(0, 100) : '',
      tu: typeof parsed.tu === 'string' ? parsed.tu.toLowerCase().slice(0, 60) : '',
      tv: typeof parsed.tv === 'string' ? parsed.tv.slice(0, 64) : '',
      gp: typeof parsed.gp === 'string' ? parsed.gp.slice(0, 64) : '',
      sa: typeof parsed.sa === 'string' ? parsed.sa.slice(0, 32) : 'default',
      rk: typeof parsed.rk === 'string' ? parsed.rk.slice(0, 32) : parsed.s,
      rt,
      ms: Number.isSafeInteger(parsed.ms) && Number(parsed.ms) > 0 ? Number(parsed.ms) : undefined,
      mc: Math.max(1, Math.min(50, Number(parsed.mc) || (rt === 'video_conference' ? 20 : 4))),
      ag: parsed.ag === 0 ? 0 : 1,
      re: parsed.re === 0 ? 0 : 1,
      ex: typeof parsed.ex === 'string' ? parsed.ex.slice(0, 32) : '',
      st: parsed.st === 'archived' ? 'archived' : 'active',
    };
  } catch {
    return null;
  }
}
