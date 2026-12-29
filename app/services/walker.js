const fs = require('fs');
const path = require('path');

const DEFAULT_IGNORE_DIRS = new Set([
  'node_modules', '.git', '.next', 'dist', 'build', 'out', 'coverage', '.cache',
  '__pycache__', '.venv', 'venv', '.idea', '.vscode', '.turbo', '.pnpm-store',
  'target', 'bin', 'obj', '.gradle', '.mvn'
]);
const DEFAULT_IGNORE_FILES = new Set([
  'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb'
]);

function loadIgnoreFile(rootPath) {
  const rules = [];
  for (const name of ['.gitignore', '.aiignore']) {
    try {
      const raw = fs.readFileSync(path.join(rootPath, name), 'utf8');
      for (const line of raw.split(/\r?\n/)) {
        const t = line.trim();
        if (!t || t.startsWith('#') || t.startsWith('!')) continue;
        rules.push(t.replace(/\\/g, '/').replace(/\/+$/, ''));
      }
    } catch {}
  }
  return rules;
}

function matchIgnore(rel, name, isDir, rules) {
  const relNorm = String(rel || '').replace(/\\/g, '/');
  const base = String(name || '');
  for (const r of rules) {
    if (!r) continue;
    const rr = r.replace(/^\//, '');
    if (rr.includes('/')) {
      if (relNorm === rr || relNorm.startsWith(rr + '/') || (isDir && rr === relNorm)) return true;
    } else {
      if (base === rr) return true;
      if (rr.startsWith('*.') && base.toLowerCase().endsWith(rr.slice(1).toLowerCase())) return true;
    }
  }
  return false;
}

async function safeRealpath(p) {
  try { return await fs.promises.realpath(p); } catch { return path.resolve(p); }
}

async function walkWorkspace({
  rootPath,
  maxDepth = 8,
  maxFiles = 5000,
  maxDirs = 5000,
  timeBudgetMs = 8000,
  exts = null,
  includeDirs = false,
  ignoreDirs = null,
  ignoreFiles = null,
  useIgnoreFiles = true,
}) {
  const root = path.resolve(rootPath);
  const ignoreDirSet = ignoreDirs ? new Set(ignoreDirs) : new Set(DEFAULT_IGNORE_DIRS);
  const ignoreFileSet = ignoreFiles ? new Set(ignoreFiles) : new Set(DEFAULT_IGNORE_FILES);
  const ignoreRules = useIgnoreFiles ? loadIgnoreFile(root) : [];
  const extSet = exts && exts.length ? new Set(exts.map(e => e.toLowerCase())) : null;

  const out = [];
  const visitedDirs = new Set();
  let scannedDirs = 0;
  let scannedFiles = 0;
  let truncated = false;
  let timedOut = false;
  const startedAt = Date.now();
  const stack = [{ dir: root, depth: 0 }];

  while (stack.length) {
    if ((Date.now() - startedAt) > timeBudgetMs) { timedOut = true; truncated = true; break; }
    const { dir, depth } = stack.pop();
    if (depth > maxDepth) continue;
    const realDir = await safeRealpath(dir);
    if (visitedDirs.has(realDir)) continue;
    visitedDirs.add(realDir);
    scannedDirs++;
    if (scannedDirs > maxDirs) { truncated = true; break; }

    let entries = [];
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { continue; }
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const ent of entries) {
      if ((Date.now() - startedAt) > timeBudgetMs) { timedOut = true; truncated = true; break; }
      if (out.length >= maxFiles) { truncated = true; break; }
      const name = ent.name;
      const full = path.join(dir, name);
      const rel = path.relative(root, full).replace(/\\/g, '/');
      const isDir = ent.isDirectory();
      const isFile = ent.isFile();
      const isSymlink = ent.isSymbolicLink && ent.isSymbolicLink();

      if (isDir) {
        if (ignoreDirSet.has(name)) continue;
        if (matchIgnore(rel, name, true, ignoreRules)) continue;
        if (includeDirs) out.push({ path: full, rel, name, type: 'dir', depth });
        if (depth < maxDepth) stack.push({ dir: full, depth: depth + 1 });
        continue;
      }

      let fileLike = isFile;
      let resolvedFull = full;
      if (isSymlink) {
        try {
          const st = await fs.promises.stat(full);
          if (st.isDirectory()) {
            if (ignoreDirSet.has(name)) continue;
            if (matchIgnore(rel, name, true, ignoreRules)) continue;
            const real = await safeRealpath(full);
            if (visitedDirs.has(real)) continue;
            if (includeDirs) out.push({ path: full, rel, name, type: 'dir', depth, symlink: true });
            if (depth < maxDepth) stack.push({ dir: full, depth: depth + 1 });
            continue;
          }
          fileLike = st.isFile();
          resolvedFull = full;
        } catch { continue; }
      }

      if (!fileLike) continue;
      if (ignoreFileSet.has(name)) continue;
      if (matchIgnore(rel, name, false, ignoreRules)) continue;
      const ext = path.extname(name).toLowerCase();
      if (extSet && !extSet.has(ext)) continue;
      scannedFiles++;
      out.push({ path: resolvedFull, rel, name, type: 'file', ext, depth });
    }
    if (truncated) break;
  }

  return { ok: true, root, items: out, files: out.filter(x => x.type === 'file'), dirs: out.filter(x => x.type === 'dir'), truncated, timedOut, scannedDirs, scannedFiles, elapsedMs: Date.now() - startedAt };
}

module.exports = { walkWorkspace, loadIgnoreFile, DEFAULT_IGNORE_DIRS };
