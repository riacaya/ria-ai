'use strict';

const { checkRequestOrigin } = require('../lib/originGuard');

describe('originGuard.checkRequestOrigin', () => {
  test('mengizinkan request same-origin dari localhost', () => {
    const r = checkRequestOrigin({
      host: 'localhost:3080',
      origin: 'http://localhost:3080',
      'sec-fetch-site': 'same-origin',
    });
    expect(r.ok).toBe(true);
  });

  test('mengizinkan request tanpa Origin (navigasi/kurul langsung)', () => {
    expect(checkRequestOrigin({ host: '127.0.0.1:3080' }).ok).toBe(true);
    expect(checkRequestOrigin({ host: 'localhost:3080', 'sec-fetch-site': 'none' }).ok).toBe(true);
  });

  test('menolak Origin lintas-situs (http://evil.com)', () => {
    const r = checkRequestOrigin({ host: 'localhost:3080', origin: 'http://evil.com' });
    expect(r.ok).toBe(false);
    expect(r.status).toBe(403);
    expect(r.reason).toBe('cross_site_origin');
  });

  test('menolak Origin localhost beda port', () => {
    const r = checkRequestOrigin({ host: 'localhost:3080', origin: 'http://localhost:9999' });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('origin_host_mismatch');
  });

  test('menolak Origin "null" (file:// / sandbox iframe)', () => {
    const r = checkRequestOrigin({ host: 'localhost:3080', origin: 'null' });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('origin_null');
  });

  test('menolak Host non-lokal (DNS rebinding)', () => {
    const r = checkRequestOrigin({ host: 'attacker.example.com:3080' });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('host_not_local');
  });

  test('menolak Host kosong / tidak valid', () => {
    expect(checkRequestOrigin({}).reason).toBe('missing_or_invalid_host');
    expect(checkRequestOrigin({ host: 'localhost:3080/evil' }).ok).toBe(false);
    expect(checkRequestOrigin({ host: 'user@localhost:3080' }).ok).toBe(false);
  });

  test('menolak Sec-Fetch-Site cross-site walau tanpa Origin', () => {
    const r = checkRequestOrigin({ host: 'localhost:3080', 'sec-fetch-site': 'cross-site' });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('sec_fetch_site_cross-site');
  });

  test('mengizinkan IP LAN privat bila allowPrivateNetwork=true', () => {
    const r = checkRequestOrigin(
      { host: '192.168.1.10:3080', origin: 'http://192.168.1.10:3080' },
      { allowPrivateNetwork: true }
    );
    expect(r.ok).toBe(true);
  });

  test('menolak IP LAN privat bila allowPrivateNetwork=false', () => {
    const r = checkRequestOrigin({ host: '192.168.1.10:3080' }, { allowPrivateNetwork: false });
    expect(r.ok).toBe(false);
  });

  test('header case-insensitive', () => {
    const r = checkRequestOrigin({ Host: 'localhost:3080', Origin: 'http://localhost:3080' });
    expect(r.ok).toBe(true);
  });

  test('mengizinkan IPv6 loopback', () => {
    const r = checkRequestOrigin({ host: '[::1]:3080', origin: 'http://[::1]:3080' });
    expect(r.ok).toBe(true);
  });
});
