(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.RiaChatUtils = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  function escapeHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytes(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n < 0) return '';
    if (n < 1024) return n + ' B';
    const units = ['KB', 'MB', 'GB', 'TB'];
    let v = n / 1024;
    let i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return (v >= 10 ? v.toFixed(0) : v.toFixed(1)) + ' ' + units[i];
  }

  function truncateText(text, maxChars) {
    const s = String(text ?? '');
    const max = Math.max(0, Number(maxChars) || 0);
    if (!max || s.length <= max) return s;
    return s.slice(0, max) + '\n...[dipotong]';
  }

  function normalizeSlashes(p) {
    return String(p ?? '').replace(/\\/g, '/');
  }

  function basename(p) {
    const s = normalizeSlashes(String(p ?? '')).replace(/\/+$/, '');
    const parts = s.split('/');
    return parts[parts.length - 1] || s;
  }

  function parseJsonSafe(text, fallback = null) {
    try { return JSON.parse(text); } catch { return fallback; }
  }

  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function debounce(fn, waitMs) {
    let t = null;
    return function debounced(...args) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), waitMs);
    };
  }

  return {
    escapeHtml,
    formatBytes,
    truncateText,
    normalizeSlashes,
    basename,
    parseJsonSafe,
    isPlainObject,
    debounce,
  };
});
