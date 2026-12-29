const fs = require('fs');
const path = require('path');

function realpathSafe(p) {
  try {
    if (fs.existsSync(p)) return fs.realpathSync.native ? fs.realpathSync.native(p) : fs.realpathSync(p);
  } catch {}
  return path.resolve(String(p || ''));
}

function realpathNearestExisting(p) {
  let cur = path.resolve(String(p || ''));
  while (true) {
    try {
      if (fs.existsSync(cur)) return realpathSafe(cur);
    } catch {}
    const parent = path.dirname(cur);
    if (!parent || parent === cur) return cur;
    cur = parent;
  }
}

function getSecurity(cfg, baseDir) {
  const sec = (cfg && cfg.security) || {};
  const sandbox = sec.sandbox !== false;
  const roots = Array.isArray(sec.allowedRoots) && sec.allowedRoots.length ? sec.allowedRoots : [baseDir];
  const allowedRoots = roots.map((r) => realpathSafe(path.resolve(String(r))));
  return { sandbox, allowedRoots };
}

function isPathInside(root, target) {
  const r = String(root || '').toLowerCase();
  const t = String(target || '').toLowerCase();
  return t === r || t.startsWith(r + path.sep);
}

function isPathAllowed(targetPath, sec) {
  if (!sec || !sec.sandbox) return true;
  const resolved = path.resolve(String(targetPath || ''));
  const realTarget = realpathNearestExisting(resolved);
  return sec.allowedRoots.some((root) => {
    const r = realpathSafe(path.resolve(root));
    return isPathInside(r, resolved) || isPathInside(r, realTarget);
  });
}

function assertPathAllowed(targetPath, sec, label) {
  if (!isPathAllowed(targetPath, sec)) {
    const err = new Error((label || 'Path') + ' di luar sandbox: ' + path.resolve(String(targetPath || '')));
    err.statusCode = 403;
    throw err;
  }
}

function isDangerousCommand(cmd) {
  const raw = String(cmd || '');
  const s = raw.toLowerCase().replace(/\s+/g, ' ').trim();
  const blocked = [
    'format ',
    'mkfs',
    'shutdown',
    'reboot',
    'halt',
    'poweroff',
    'rm -rf /',
    'rm -rf \\',
    'del /f /s /q c:\\',
    'rmdir /s /q c:\\',
    'reg delete',
    'sc delete',
    'net user',
    'net localgroup administrators',
    'diskpart',
    'bcdedit',
    'cipher /w',
    ':(){:|:&};:',
  ];
  if (blocked.some((p) => s.includes(p))) return true;
  // Pola berbahaya umum (best-effort; bukan pengganti auth/sandbox).
  const patterns = [
    /\bformat(\.com|\.exe)?\s+[a-z]:/i,
    /\b(remove-item|ri|del|erase|rd|rmdir)\b[^\n]*\b([a-z]:\\|\/)\b.*(-recurse|-force|\/s|\/q)/i,
    /\b(remove-item|ri)\b[^\n]*-recurse\b[^\n]*-force\b/i,
    /\b(diskpart|bcdedit)\b/i,
    /\bshutdown(\.exe)?\b/i,
  ];
  return patterns.some((re) => re.test(raw));
}

module.exports = { getSecurity, isPathAllowed, assertPathAllowed, isDangerousCommand };
