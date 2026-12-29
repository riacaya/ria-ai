'use strict';

/**
 * Guard sederhana untuk menolak request lintas-situs (CSRF/DNS-rebinding)
 * ke server lokal Ria AI.
 *
 * Aturan:
 *  1. Header `Host` wajib ada dan harus menunjuk ke alamat lokal/privat
 *     (localhost, 127.x.x.x, [::1], 0.0.0.0, atau IP LAN privat).
 *     Ini memblokir DNS rebinding (mis. attacker.com yang resolve ke 127.0.0.1).
 *  2. Jika header `Origin` ada, nilainya harus same-origin dengan `Host`
 *     (hostname + port sama). Origin `null` (file://, sandbox iframe) ditolak.
 *  3. Jika header `Sec-Fetch-Site` ada, nilai `cross-site` ditolak.
 *
 * Semua fungsi murni (tanpa I/O) sehingga mudah diuji.
 */

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1', '0.0.0.0']);

const PRIVATE_IPV4_RE = /^(?:10\.(?:\d{1,3}\.){2}\d{1,3}|192\.168\.(?:\d{1,3}\.)\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.(?:\d{1,3}\.)\d{1,3}|127\.(?:\d{1,3}\.){2}\d{1,3})$/;

/** Ambil header tanpa peduli huruf besar/kecil. */
function getHeader(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const direct = headers[name];
  if (typeof direct === 'string') return direct;
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) {
      const val = headers[key];
      if (Array.isArray(val)) return String(val[0] ?? '');
      return typeof val === 'string' ? val : String(val ?? '');
    }
  }
  return '';
}

/** Parse nilai header Host menjadi URL ter-normalisasi (host + port). */
function parseHost(hostHeader) {
  const raw = String(hostHeader || '').trim();
  if (!raw) return null;
  // Tolak nilai yang mengandung karakter aneh (spasi, slash, '@', dsb).
  if (/[\s/\\@?#]/.test(raw)) return null;
  try {
    return new URL('http://' + raw);
  } catch {
    return null;
  }
}

/**
 * Apakah hostname termasuk alamat lokal / jaringan privat.
 * opts.allowPrivateNetwork === false -> hanya loopback (127.0.0.1 / localhost / ::1).
 */
function isLocalHostname(hostname, opts = {}) {
  const host = String(hostname || '').toLowerCase();
  if (!host) return false;
  if (LOOPBACK_HOSTNAMES.has(host)) return true;
  if (host.endsWith('.localhost')) return true; // *.localhost selalu resolve ke loopback
  if (opts.allowPrivateNetwork === false) return false;
  return PRIVATE_IPV4_RE.test(host);
}

/**
 * @param {Object} headers  - req.headers Node.js
 * @param {Object} [opts]   - { allowPrivateNetwork: boolean }
 * @returns {{ok: boolean, status?: number, reason?: string}}
 */
function checkRequestOrigin(headers, opts = {}) {
  if (process.env.RIA_DISABLE_ORIGIN_GUARD === '1') return { ok: true };

  const hostHeader = getHeader(headers, 'host');
  const hostUrl = parseHost(hostHeader);
  if (!hostUrl) {
    return { ok: false, status: 403, reason: 'missing_or_invalid_host' };
  }
  if (!isLocalHostname(hostUrl.hostname, opts)) {
    return { ok: false, status: 403, reason: 'host_not_local' };
  }

  const originHeader = getHeader(headers, 'origin').trim();
  if (originHeader) {
    if (originHeader.toLowerCase() === 'null') {
      return { ok: false, status: 403, reason: 'origin_null' };
    }
    let originUrl = null;
    try {
      originUrl = new URL(originHeader);
    } catch {
      return { ok: false, status: 403, reason: 'invalid_origin' };
    }
    if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') {
      return { ok: false, status: 403, reason: 'unsupported_origin_protocol' };
    }
    if (!isLocalHostname(originUrl.hostname, opts)) {
      return { ok: false, status: 403, reason: 'cross_site_origin' };
    }
    // Harus same-origin (hostname + port sama) dengan Host yang diminta.
    if (originUrl.host !== hostUrl.host) {
      return { ok: false, status: 403, reason: 'origin_host_mismatch' };
    }
  }

  const fetchSite = getHeader(headers, 'sec-fetch-site').trim().toLowerCase();
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return { ok: false, status: 403, reason: 'sec_fetch_site_' + fetchSite };
  }

  return { ok: true };
}

module.exports = { checkRequestOrigin, isLocalHostname, parseHost, getHeader };
