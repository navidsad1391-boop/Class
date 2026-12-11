import type { RequestHandler } from 'express';

/** Single-process abuse guard, not a replacement for proxy/network rate limits. */
export function rateLimit(limit: number, windowMs: number): RequestHandler {
  const counters = new Map<string, { count: number; until: number }>();
  return (req, res, next) => {
    const now = Date.now();
    // Bound memory even if an attacker rotates addresses.
    if (counters.size >= 10000) {
      for (const [key, value] of counters) if (value.until <= now) counters.delete(key);
      if (counters.size >= 10000) { res.status(429).json({ error: 'درخواست‌های زیادی ارسال شده است؛ کمی بعد تلاش کنید.' }); return; }
    }
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const value = counters.get(key);
    const current = value && value.until > now ? value : { count: 0, until: now + windowMs };
    current.count++;
    counters.set(key, current);
    if (current.count > limit) {
      res.setHeader('Retry-After', Math.max(1, Math.ceil((current.until - now) / 1000)));
      res.status(429).json({ error: 'تعداد تلاش‌ها بیش از حد مجاز است؛ کمی بعد دوباره تلاش کنید.' });
      return;
    }
    next();
  };
}
