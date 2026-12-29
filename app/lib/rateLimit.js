const buckets = new Map();

function now() { return Date.now(); }

function pruneIfOld(entry, ts, windowMs) {
  if (!entry || (ts - entry.start) > windowMs * 2) return { start: ts, count: 0 };
  return entry;
}

function checkRateLimit({ key, limit, windowMs }) {
  const ts = now();
  const k = String(key || 'global');
  const lim = Number(limit) > 0 ? Number(limit) : 60;
  const win = Number(windowMs) > 0 ? Number(windowMs) : 60_000;
  if (buckets.size > 1000) cleanup(win);
  let entry = pruneIfOld(buckets.get(k), ts, win);
  if (ts - entry.start >= win) {
    entry = { start: ts, count: 0 };
  }
  entry.count += 1;
  buckets.set(k, entry);

  const remaining = Math.max(0, lim - entry.count);
  const resetMs = Math.max(0, win - (ts - entry.start));
  const ok = entry.count <= lim;
  return { ok, limit: lim, remaining, resetMs, count: entry.count };
}

// Opportunistic cleanup to avoid unbounded growth.
function cleanup(windowMs = 60_000) {
  const ts = now();
  for (const [k, v] of buckets.entries()) {
    if (!v || (ts - v.start) > windowMs * 3) buckets.delete(k);
  }
}

module.exports = { checkRateLimit, cleanup };
