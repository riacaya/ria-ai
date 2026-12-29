const { checkRateLimit } = require('../lib/rateLimit');

describe('rateLimit', () => {
  test('allows requests under limit', () => {
    const key = 't1:' + Math.random();
    const r1 = checkRateLimit({ key, limit: 3, windowMs: 60_000 });
    const r2 = checkRateLimit({ key, limit: 3, windowMs: 60_000 });
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(r2.remaining).toBe(1);
  });

  test('blocks when limit exceeded', () => {
    const key = 't2:' + Math.random();
    checkRateLimit({ key, limit: 2, windowMs: 60_000 });
    checkRateLimit({ key, limit: 2, windowMs: 60_000 });
    const r3 = checkRateLimit({ key, limit: 2, windowMs: 60_000 });
    expect(r3.ok).toBe(false);
    expect(r3.remaining).toBe(0);
  });

  test('separate keys do not interfere', () => {
    const a = 't3a:' + Math.random();
    const b = 't3b:' + Math.random();
    checkRateLimit({ key: a, limit: 1, windowMs: 60_000 });
    const blocked = checkRateLimit({ key: a, limit: 1, windowMs: 60_000 });
    const other = checkRateLimit({ key: b, limit: 1, windowMs: 60_000 });
    expect(blocked.ok).toBe(false);
    expect(other.ok).toBe(true);
  });
});
