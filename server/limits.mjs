// Limits per visitor, kept in memory. Generous, because a whole class can share one address.

/** The visitor's address. Only headers the host itself sets are trusted; anyone can send the others. */
export function clientIp(req, env = process.env) {
  const h = req.headers;
  const fromHost = env.FLY_APP_NAME ? h['fly-client-ip'] : env.RENDER ? h['cf-connecting-ip'] : undefined;
  return String(fromHost ?? '').trim() || req.socket?.remoteAddress || '';
}

/** Allows `max` hits per `windowMs` for each key. */
export function limiter(max, windowMs) {
  const hits = new Map();
  const recent = (key) => (hits.get(key) ?? []).filter((t) => Date.now() - t < windowMs);
  return {
    full: (key) => recent(key).length >= max,
    note(key) {
      if (hits.size > 5000) for (const k of hits.keys()) if (!recent(k).length) hits.delete(k);
      hits.set(key, [...recent(key), Date.now()].slice(-max));
    },
    clear: (key) => hits.delete(key),
  };
}

const MINUTE = 60_000;
/** The costly endpoints: AI and speech use up the owner's quota, page reading uses the processor. */
const RULES = [
  [/^\/api\/extract$/, limiter(40, 10 * MINUTE)],
  [/^\/api\/personal\/story$/, limiter(60, 10 * MINUTE)],
  [/^\/api\/(lumo\/|personal\/)/, limiter(1500, 5 * MINUTE)],
];

/** Answers 429 and returns true when this visitor has made too many requests. */
export function overLimit(req, res) {
  if (req.method === 'GET') return false;
  const path = (req.url || '').split('?')[0];
  const rule = RULES.find(([pattern]) => pattern.test(path))?.[1];
  if (!rule) return false;
  const key = clientIp(req);
  if (!rule.full(key)) { rule.note(key); return false; }
  res.statusCode = 429;
  res.setHeader('content-type', 'application/json');
  res.setHeader('retry-after', '60');
  res.end(JSON.stringify({ error: 'Lumo needs a short rest. Please try again in a few minutes.' }));
  return true;
}
