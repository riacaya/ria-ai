const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { walkWorkspace } = require('./walker');
const { extractSymbolsFromFile } = require('./symbolService');
let PATHS = null;
try { ({ PATHS } = require('../lib/paths')); } catch {}

function indexDir(baseDir) {
  const dir = baseDir
    ? path.join(baseDir, 'data', 'indexes')
    : ((PATHS && PATHS.INDEXES_DIR) || path.join(process.cwd(), 'data', 'indexes'));
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function keyForRoot(root) {
  return crypto.createHash('sha1').update(String(root || '')).digest('hex').slice(0, 16);
}
function indexPath(baseDir, root) {
  return path.join(indexDir(baseDir), keyForRoot(root) + '.json');
}

function symbolIndexPath(baseDir, root) {
  return path.join(indexDir(baseDir), keyForRoot(root) + '.symbols.json');
}

async function loadSymbolIndex(baseDir, root) {
  const p = symbolIndexPath(baseDir, root);
  try { const raw = await fs.promises.readFile(p, 'utf8'); const data = JSON.parse(raw); return (data && typeof data==='object') ? data : null; } catch { return null; }
}

async function saveSymbolIndex(baseDir, root, payload) {
  const p = symbolIndexPath(baseDir, root);
  const tmp = p + '.tmp';
  const data = { version: 1, root: path.resolve(root), savedAt: new Date().toISOString(), ...(payload || {}) };
  await fs.promises.writeFile(tmp, JSON.stringify(data), 'utf8');
  await fs.promises.rename(tmp, p);
  return { ok:true, path:p, count:Array.isArray(data.symbols)?data.symbols.length:0 };
}


async function loadProjectIndex(baseDir, root) {
  const p = indexPath(baseDir, root);
  try {
    const raw = await fs.promises.readFile(p, 'utf8');
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return null;
    return data;
  } catch { return null; }
}

async function saveProjectIndex(baseDir, root, payload) {
  const p = indexPath(baseDir, root);
  const tmp = p + '.tmp';
  const data = { version: 2, root: path.resolve(root), savedAt: new Date().toISOString(), ...(payload || {}) };
  await fs.promises.writeFile(tmp, JSON.stringify(data), 'utf8');
  await fs.promises.rename(tmp, p);
  return { ok: true, path: p, count: Array.isArray(data.files) ? data.files.length : 0 };
}

function toMetaMap(prev) {
  const map = new Map();
  const arr = prev && Array.isArray(prev.files) ? prev.files : [];
  for (const f of arr) {
    if (!f) continue;
    if (typeof f === 'string') map.set(f.replace(/\\/g,'/'), { rel: f.replace(/\\/g,'/'), path: f.replace(/\\/g,'/') });
    else if (f.rel) map.set(String(f.rel), f);
  }
  return map;
}

async function statMeta(root, rel) {
  const full = path.join(root, rel);
  try {
    const st = await fs.promises.stat(full);
    return { rel, path: rel, size: st.size, mtimeMs: Math.round(st.mtimeMs || 0), ext: path.extname(rel).toLowerCase() };
  } catch {
    return { rel, path: rel, size: 0, mtimeMs: 0, ext: path.extname(rel).toLowerCase(), missing: true };
  }
}

async function buildProjectIndex({ rootPath, maxFiles = 8000, maxDepth = 10, timeBudgetMs = 12000, ignore = [], incremental = true, baseDir = process.cwd() }) {
  const root = path.resolve(rootPath);
  const prev = incremental ? await loadProjectIndex(baseDir, root) : null;
  const prevMap = toMetaMap(prev);
  const walked = await walkWorkspace({ rootPath: root, maxDepth, maxFiles, timeBudgetMs, includeDirs: false, ignoreDirs: ignore && ignore.length ? ignore : null });

  const files = [];
  let reused = 0;
  let updated = 0;
  let summaryTruncated = false;
  const startedAt = Date.now();
  for (const item of walked.files) {
    if ((Date.now() - startedAt) > Math.max(1000, timeBudgetMs)) { summaryTruncated = true; break; }
    const rel = item.rel;
    const old = prevMap.get(rel);
    const meta = await statMeta(root, rel);
    if (old && old.mtimeMs === meta.mtimeMs && old.size === meta.size && old.ext === meta.ext) reused++; else updated++;
    files.push(meta);
  }
  files.sort((a,b)=>a.rel.localeCompare(b.rel));

  const summary = {
    totalFiles: files.length,
    reused,
    updated,
    truncated: walked.truncated || summaryTruncated,
    timedOut: walked.timedOut,
    elapsedMs: walked.elapsedMs,
  };
  return { ok: true, root, files, count: files.length, summary, generatedAt: new Date().toISOString() };
}

function queryProjectIndex(index, { query = '', limit = 50, offset = 0, ext = '' } = {}) {
  const q = String(query || '').trim().toLowerCase();
  const e = String(ext || '').trim().toLowerCase();
  const off = Math.max(Number(offset) || 0, 0);
  const lim = Math.min(Math.max(Number(limit) || 50, 1), 500);
  const files = Array.isArray(index && index.files) ? index.files : [];
  const filtered = files.filter(f => {
    const rel = String((f && (f.rel || f.path)) || '').toLowerCase();
    if (q && !rel.includes(q)) return false;
    if (e && String((f && f.ext) || '').toLowerCase() !== (e.startsWith('.') ? e : '.' + e)) return false;
    return true;
  });
  const items = filtered.slice(off, off + lim);
  return { ok: true, total: filtered.length, offset: off, limit: lim, truncated: off + items.length < filtered.length, items };
}


async function buildRepoMap({ rootPath, maxFiles = 2000, maxDepth = 8, timeBudgetMs = 8000, baseDir = process.cwd() }) {
  const root = path.resolve(rootPath);
  const idx = (await loadProjectIndex(baseDir, root)) || (await buildProjectIndex({ rootPath: root, maxFiles, maxDepth, timeBudgetMs, baseDir, incremental: true }));
  const files = Array.isArray(idx.files) ? idx.files : [];
  const byExt = {};
  let totalSize = 0;
  for (const f of files) {
    const ext = (f.ext || path.extname(f.rel || '').toLowerCase() || '(noext)');
    byExt[ext] = (byExt[ext] || 0) + 1;
    totalSize += Number(f.size || 0);
  }
  const topDirs = {};
  for (const f of files) {
    const rel = String(f.rel || '');
    const top = rel.includes('/') ? rel.split('/')[0] : '.';
    topDirs[top] = (topDirs[top] || 0) + 1;
  }
  const entries = Object.entries(topDirs).sort((a,b)=>b[1]-a[1]).slice(0,30).map(([name,count])=>({name,count}));
  // key files
  const keyNames = ['package.json','tsconfig.json','pyproject.toml','requirements.txt','go.mod','Cargo.toml','README.md','server.js','app.js','main.py','index.html'];
  const keyFiles = [];
  for (const k of keyNames) {
    const hit = files.find(f => String(f.rel||'').toLowerCase() === k.toLowerCase() || String(f.rel||'').toLowerCase().endsWith('/'+k.toLowerCase()));
    if (hit) keyFiles.push(hit.rel);
  }
  // sample important paths
  const important = files.filter(f => /(^|\/)(src|app|server|routes|services|lib|api|pages|components|tests?)(\/|$)/i.test(String(f.rel||''))).slice(0,200).map(f=>f.rel);
  return {
    ok: true,
    root,
    generatedAt: new Date().toISOString(),
    summary: { totalFiles: files.length, totalSize, truncated: !!(idx.summary && idx.summary.truncated) },
    topExtensions: Object.entries(byExt).sort((a,b)=>b[1]-a[1]).slice(0,20).map(([ext,count])=>({ext,count})),
    topDirs: entries,
    keyFiles,
    importantPaths: important,
    note: 'Repo map ringkas berbasis index metadata. Gunakan search_text/list_symbols/read_file_range untuk detail.'
  };
}


async function buildSymbolIndex({ rootPath, maxFiles = 2000, maxDepth = 10, timeBudgetMs = 12000, query = '', baseDir = process.cwd(), save = false }) {
  const root = path.resolve(rootPath);
  const q = String(query || '').trim().toLowerCase();
  const exts = ['.js','.mjs','.cjs','.ts','.tsx','.jsx','.py','.go','.php','.css','.html'];
  const w = await walkWorkspace({ rootPath: root, maxDepth, maxFiles, timeBudgetMs, includeDirs: false, exts });
  const out = [];
  let scanned = 0;
  const startedAt = Date.now();
  for (const f of w.files) {
    if ((Date.now() - startedAt) > timeBudgetMs) break;
    scanned++;
    const r = await extractSymbolsFromFile(f.path, 200000);
    for (const sym of (r.symbols || [])) {
      const item = { ...sym, file: f.path, relPath: f.rel };
      out.push(item);
      if (out.length >= 5000) break;
    }
    if (out.length >= 5000) break;
  }
  const payload = { ok: true, root, count: out.length, scannedFiles: scanned, truncated: w.truncated || out.length >= 5000, elapsedMs: Date.now() - startedAt, symbols: out };
  if (save) {
    try { payload.saved = await saveSymbolIndex(baseDir, root, { symbols: out, scannedFiles: scanned, truncated: payload.truncated, elapsedMs: payload.elapsedMs }); } catch (e) { payload.saveError = e.message || String(e); }
  }
  const filtered = q ? out.filter(s => String(s.name).toLowerCase().includes(q) || String(s.relPath||'').toLowerCase().includes(q)) : out;
  return { ...payload, query: q, count: filtered.length, total: out.length, symbols: filtered.slice(0, 2000) };
}

async function querySymbolIndex(baseDir, rootPath, { query = '', limit = 200, offset = 0 } = {}) {
  const idx = await loadSymbolIndex(baseDir, rootPath);
  if (!idx || !Array.isArray(idx.symbols)) return { ok: false, error: 'Symbol index belum ada. Bangun dulu dengan mode index/save.' };
  const q = String(query||'').trim().toLowerCase();
  const off = Math.max(Number(offset)||0,0);
  const lim = Math.min(Math.max(Number(limit)||200,1),1000);
  const filtered = idx.symbols.filter(s => !q || String(s.name||'').toLowerCase().includes(q) || String(s.relPath||'').toLowerCase().includes(q));
  return { ok:true, root: path.resolve(rootPath), query:q, total: filtered.length, offset: off, limit: lim, truncated: off+lim < filtered.length, items: filtered.slice(off, off+lim), savedAt: idx.savedAt || null };
}
module.exports = { loadProjectIndex, saveProjectIndex, buildProjectIndex, indexPath, queryProjectIndex, buildRepoMap, buildSymbolIndex, loadSymbolIndex, saveSymbolIndex, querySymbolIndex, symbolIndexPath };

