/** Fixed-window counter: true while `key` has made at most `max` calls in the window. */
const hits = new Map<string, { count: number; resetAt: number }>();
export function allow(key: string, max: number, windowMs = 60_000, now = Date.now()) {
  if (hits.size > 10_000) for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
  let h = hits.get(key);
  if (!h || h.resetAt <= now) hits.set(key, h = { count: 0, resetAt: now + windowMs });
  return ++h.count <= max;
}
