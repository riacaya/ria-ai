const fs = require('fs');
const path = require('path');
const { spawnSync, spawn } = require('child_process');

const shellSessions = new Map(); // id -> { id, cwd, env, createdAt, lastUsedAt, history: [] }

function mkId(prefix='sess') { return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2,8); }
function clamp(n, a, b){ return Math.min(Math.max(n,a),b); }

async function walkFiles(root, { maxFiles=400, maxDepth=8, exts=null, ignoreDirs=null, timeBudgetMs=8000 } = {}) {
  const { walkWorkspace } = require('./walker');
  const r = await walkWorkspace({ rootPath: root, maxFiles, maxDepth, exts, ignoreDirs, timeBudgetMs, includeDirs: false });
  return { files: r.files.map(f => f.path), timedOut: !!r.timedOut, scanned: r.scannedFiles, truncated: !!r.truncated, elapsedMs: r.elapsedMs };
}

async function readTextSafe(file, maxBytes=300000) { return symbolService.readTextSafe(file, maxBytes); }

function parseSymbols(text, ext) { return symbolService.parseSymbolsFromText(text, ext); }

async function listSymbols({ rootPath, query='', maxFiles=200, maxResults=200, timeBudgetMs=8000 }) {
  const root = path.resolve(String(rootPath || '.'));
  const q = String(query || '').trim().toLowerCase();
  const w = await walkFiles(root, { maxFiles: Math.min(Math.max(Number(maxFiles)||200,1),1000), exts: ['.js','.mjs','.cjs','.ts','.tsx','.jsx','.py','.html','.css','.json'], timeBudgetMs });
  const files = w.files;
  const results = [];
  const startedAt = Date.now();
  for (const f of files) {
    if ((Date.now()-startedAt) > timeBudgetMs || results.length >= maxResults) break;
    const ext = path.extname(f).toLowerCase();
    if (ext === '.json') {
      if (!q || path.basename(f).toLowerCase().includes(q)) results.push({ kind:'json', name:path.basename(f), file:f, line:1, preview:path.basename(f) });
      continue;
    }
    const r = await readTextSafe(f, 200000); if (!r || !r.text) continue;
    for (const sym of parseSymbols(r.text, ext)) {
      if (q && !sym.name.toLowerCase().includes(q) && !String(sym.preview).toLowerCase().includes(q)) continue;
      results.push({ ...sym, file:f });
      if (results.length >= maxResults) break;
    }
  }
  return { ok:true, root, query:q, count: results.length, results, truncated: results.length >= maxResults || !!w.timedOut, scannedFiles: files.length, elapsedMs: Date.now()-startedAt };
}

function escapeRegExp(s){ return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

async function findDefinition({ rootPath, symbol, maxFiles=250, maxResults=100, timeBudgetMs=8000 }) {
  const root = path.resolve(String(rootPath || '.'));
  const q = String(symbol || '').trim();
  if (!q) { const e=new Error('Symbol kosong.'); e.statusCode=400; throw e; }
  const w = await walkFiles(root, { maxFiles: Math.min(Math.max(Number(maxFiles)||250,1),1200), exts: ['.js','.mjs','.cjs','.ts','.tsx','.jsx','.py','.html','.css'], timeBudgetMs });
  const defs = [];
  const startedAt = Date.now();
  const patterns = [
    new RegExp('\\bfunction\\s+' + escapeRegExp(q) + '\\b'),
    new RegExp('\\bclass\\s+' + escapeRegExp(q) + '\\b'),
    new RegExp('\\b(?:const|let|var)\\s+' + escapeRegExp(q) + '\\b'),
    new RegExp('^\\s*def\\s+' + escapeRegExp(q) + '\\b'),
    new RegExp('\\bid=["\']' + escapeRegExp(q) + '["\']'),
  ];
  for (const f of w.files) {
    if ((Date.now()-startedAt) > timeBudgetMs || defs.length >= maxResults) break;
    const r = await readTextSafe(f, 250000); if (!r || !r.text) continue;
    const lines = r.text.split(/\r?\n/);
    for (let i=0;i<lines.length;i++) {
      const line = lines[i];
      if (patterns.some(rx => rx.test(line))) {
        defs.push({ symbol:q, file:f, line:i+1, preview: line.trim().slice(0,220) });
        if (defs.length>=maxResults) break;
      }
    }
  }
  return { ok:true, root, symbol:q, count: defs.length, results: defs, truncated: defs.length >= maxResults || !!w.timedOut, scannedFiles: w.files.length, elapsedMs: Date.now()-startedAt };
}

async function findReferences({ rootPath, symbol, maxFiles=250, maxResults=200, timeBudgetMs=8000 }) {
  const root = path.resolve(String(rootPath || '.'));
  const q = String(symbol || '').trim();
  if (!q) { const e=new Error('Symbol kosong.'); e.statusCode=400; throw e; }
  const w = await walkFiles(root, { maxFiles: Math.min(Math.max(Number(maxFiles)||250,1),1200), exts: ['.js','.mjs','.cjs','.ts','.tsx','.py','.html','.css','.json','.md'], timeBudgetMs });
  const refs = [];
  const rx = new RegExp('\\b' + escapeRegExp(q) + '\\b');
  const startedAt = Date.now();
  for (const f of w.files) {
    if ((Date.now()-startedAt) > timeBudgetMs || refs.length >= maxResults) break;
    const r = await readTextSafe(f, 250000); if (!r || !r.text) continue;
    const lines = r.text.split(/\r?\n/);
    for (let i=0;i<lines.length;i++) {
      const lineText = lines[i];
      const trimmed = lineText.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('*') || trimmed.startsWith('/*')) continue;
      if (rx.test(lineText)) {
        refs.push({ symbol:q, file:f, line:i+1, preview: lineText.trim().slice(0,220) });
        if (refs.length>=maxResults) break;
      }
    }
  }
  return { ok:true, root, symbol:q, count: refs.length, results: refs, truncated: refs.length >= maxResults || !!w.timedOut, scannedFiles: w.files.length, elapsedMs: Date.now()-startedAt };
}

async function validateFile({ filePath }) {
  const resolved = path.resolve(String(filePath || ''));
  if (!resolved) { const e=new Error('filePath kosong.'); e.statusCode=400; throw e; }
  let st; try { st = await fs.promises.stat(resolved); } catch { const e=new Error('File tidak ditemukan: '+resolved); e.statusCode=404; throw e; }
  if (!st.isFile()) { const e=new Error('Bukan file: '+resolved); e.statusCode=400; throw e; }
  const ext = path.extname(resolved).toLowerCase();
  const text = await fs.promises.readFile(resolved, 'utf8');
  const result = { ok:true, file: resolved, ext, valid: true, issues: [] };
  try {
    if (ext === '.json') {
      JSON.parse(text);
    } else if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
      new Function(text);
    } else if (ext === '.html') {
      const openTags = (text.match(/<([a-zA-Z0-9-]+)(\s|>)/g) || []).length;
      const closeTags = (text.match(/<\/([a-zA-Z0-9-]+)>/g) || []).length;
      if (closeTags > openTags) result.issues.push({ level:'warn', message:'Jumlah closing tag lebih banyak dari opening tag (cek kasar).' });
    } else {
      result.issues.push({ level:'info', message:'Validator khusus belum ada untuk ekstensi ini; hanya cek baca file.' });
    }
  } catch (e) {
    result.valid = false;
    result.issues.push({ level:'error', message: e && e.message ? e.message : String(e) });
  }
  return result;
}

async function formatFile({ filePath, write=false }) {
  const resolved = path.resolve(String(filePath || ''));
  if (!resolved) { const e=new Error('filePath kosong.'); e.statusCode=400; throw e; }
  let st; try { st = await fs.promises.stat(resolved); } catch { const e=new Error('File tidak ditemukan: '+resolved); e.statusCode=404; throw e; }
  if (!st.isFile()) { const e=new Error('Bukan file: '+resolved); e.statusCode=400; throw e; }
  const ext = path.extname(resolved).toLowerCase();
  const text = await fs.promises.readFile(resolved, 'utf8');
  let formatted = text;
  let changed = false;
  let note = '';
  if (ext === '.json') {
    const obj = JSON.parse(text);
    formatted = JSON.stringify(obj, null, 2) + (text.endsWith('\n') ? '\n' : '');
    changed = formatted !== text;
    note = 'JSON formatted';
  } else {
    const lines = text.replace(/\r\n/g, '\n').split('\n').map(l => l.replace(/[ \t]+$/g, ''));
    formatted = lines.join('\n');
    if (!formatted.endsWith('\n')) formatted += '\n';
    changed = formatted !== text;
    note = 'Whitespace normalized (trim trailing spaces, ensure final newline)';
  }
  if (write && changed) await fs.promises.writeFile(resolved, formatted, 'utf8');
  return { ok:true, file: resolved, ext, changed, wrote: !!(write && changed), note, preview: formatted.slice(0, 2000) };
}
async function getProjectMap({ rootPath, maxDepth=4, maxEntries=400, timeBudgetMs=8000 }) {
  const root = path.resolve(String(rootPath || '.'));
  try { const st = await fs.promises.stat(root); if (!st.isDirectory()) throw new Error('not dir'); } catch {
    const e=new Error('Path tidak ditemukan: '+root); e.statusCode=404; throw e;
  }
  const { walkWorkspace } = require('./walker');
  const w = await walkWorkspace({ rootPath: root, maxDepth, maxFiles: maxEntries, timeBudgetMs, includeDirs: true });
  const entries = w.items.map(it => ({ path: it.rel, type: it.type }));
  const keyFiles = ['package.json','package-lock.json','tsconfig.json','pyproject.toml','requirements.txt','README.md','server.js','index.html'];
  const keyInfo = {};
  for (const k of keyFiles) {
    const p = path.join(root, k);
    try {
      const st = await fs.promises.stat(p);
      if (!st.isFile()) continue;
      keyInfo[k] = { exists:true, size: st.size };
      if (k === 'package.json') {
        const pkg = JSON.parse(await fs.promises.readFile(p,'utf8'));
        keyInfo[k].name = pkg.name; keyInfo[k].scripts = pkg.scripts || {}; keyInfo[k].dependencies = Object.keys(pkg.dependencies||{}).slice(0,30);
      }
    } catch {}
  }
  return { ok:true, root, entries, keyFiles: keyInfo, count: entries.length, truncated: !!w.truncated, elapsedMs: w.elapsedMs };
}


const _shellSessions = new Map();

function startShellSession({ cwd, env } = {}) {
  const sessionId = mkId('shell');
  const session = {
    id: sessionId,
    cwd: path.resolve(String(cwd || process.cwd())),
    env: Object.assign({}, process.env, (env && typeof env === 'object') ? env : {}),
    createdAt: Date.now(),
    lastUsedAt: Date.now(),
    history: [],
  };
  _shellSessions.set(sessionId, session);
  return { ok: true, sessionId, cwd: session.cwd };
}

function shellSessionList() {
  const sessions = Array.from(_shellSessions.values()).map(s => ({ sessionId: s.id, cwd: s.cwd, createdAt: s.createdAt, lastUsedAt: s.lastUsedAt, commands: s.history.length }));
  return { ok: true, sessions };
}

function shellSessionClose({ sessionId } = {}) {
  const id = String(sessionId || '');
  const existed = _shellSessions.delete(id);
  return { ok: true, sessionId: id, closed: existed };
}

function shellSessionRun({ sessionId, command, timeoutMs = 120000 } = {}) {
  const id = String(sessionId || '');
  const session = _shellSessions.get(id);
  if (!session) { const e = new Error('Shell session tidak ditemukan: ' + id); e.statusCode = 404; throw e; }
  const cmd = String(command || '').trim();
  if (!cmd) { const e = new Error('Command kosong.'); e.statusCode = 400; throw e; }
  session.lastUsedAt = Date.now();
  const timeout = Math.min(Math.max(Number(timeoutMs) || 120000, 1000), 300000);
  const cdMatch = cmd.match(/^cd\s+(?:"([^"]+)"|'([^']+)'|(.+))\s*$/i);
  if (cdMatch) {
    const target = (cdMatch[1] || cdMatch[2] || cdMatch[3] || '').trim();
    const next = path.resolve(session.cwd, target);
    try {
      const st = fs.statSync(next);
      if (!st.isDirectory()) throw new Error('Bukan folder');
      session.cwd = next;
      session.history.push({ command: cmd, cwd: session.cwd, exitCode: 0, stdout: session.cwd, stderr: '', at: Date.now() });
      return { ok: true, sessionId: id, cwd: session.cwd, exitCode: 0, stdout: session.cwd, stderr: '', durationMs: 0 };
    } catch (err) {
      return { ok: false, sessionId: id, cwd: session.cwd, exitCode: 1, stdout: '', stderr: err.message || String(err), durationMs: 0 };
    }
  }
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', cmd], { cwd: session.cwd, encoding: 'utf8', timeout, maxBuffer: 4 * 1024 * 1024, windowsHide: true, env: session.env });
  const stdout = String(r.stdout || '').slice(0, 20000);
  const stderr = String(r.stderr || '').slice(0, 20000);
  const exitCode = typeof r.status === 'number' ? r.status : 1;
  session.history.push({ command: cmd, cwd: session.cwd, exitCode, at: Date.now() });
  if (session.history.length > 50) session.history = session.history.slice(-50);
  return { ok: exitCode === 0 && !r.error, sessionId: id, cwd: session.cwd, exitCode, stdout, stderr, error: r.error ? (r.error.message || String(r.error)) : null, timedOut: !!(r.error && r.error.code === 'ETIMEDOUT') };
}

function runTaskPreset({ kind = '', cwd = process.cwd(), command = '', timeoutMs = 120000 } = {}) {
  const root = path.resolve(String(cwd || process.cwd()));
  const k = String(kind || '').trim().toLowerCase();
  let cmd = String(command || '').trim();
  const detected = { kind: k || 'custom', command: cmd, source: cmd ? 'custom' : 'preset' };

  const hasFile = (name) => { try { return fs.existsSync(path.join(root, name)); } catch { return false; } };
  let pkg = null;
  try { pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); } catch {}

  if (!cmd) {
    const scripts = (pkg && pkg.scripts) || {};
    const pm = hasFile('pnpm-lock.yaml') ? 'pnpm' : hasFile('yarn.lock') ? 'yarn' : 'npm';
    const runPm = (sname) => pm === 'pnpm' ? ('pnpm ' + sname) : pm === 'yarn' ? ('yarn ' + sname) : ('npm run ' + sname);
    if (k === 'lint') cmd = scripts.lint ? runPm('lint') : ((hasFile('eslint.config.js') || hasFile('.eslintrc') || hasFile('.eslintrc.js') || hasFile('.eslintrc.json')) ? 'npx eslint .' : '');
    else if (k === 'test') cmd = scripts.test ? runPm('test') : ((hasFile('pytest.ini') || hasFile('pyproject.toml')) ? 'python -m pytest -q' : '');
    else if (k === 'build') cmd = scripts.build ? runPm('build') : (hasFile('tsconfig.json') ? 'npx tsc --noEmit' : '');
    else if (k === 'check' || k === 'audit' || k === 'verify') cmd = scripts.check ? runPm('check') : (scripts.lint ? runPm('lint') : (scripts.test ? runPm('test') : ''));
    else if (k === 'typecheck') cmd = scripts.typecheck ? runPm('typecheck') : (hasFile('tsconfig.json') ? 'npx tsc --noEmit' : '');
    detected.command = cmd;
  }

  if (!cmd) {
    return { ok: false, kind: detected.kind, cwd: root, command: '', error: 'Tidak ada command yang cocok untuk task ini. Isi command manual atau tambahkan script di package.json.' };
  }

  const timeout = Math.min(Math.max(Number(timeoutMs) || 120000, 1000), 300000);
  const startedAt = Date.now();
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', cmd], { cwd: root, encoding: 'utf8', timeout, maxBuffer: 4 * 1024 * 1024, windowsHide: true, env: Object.assign({}, process.env) });
  const stdout = String(r.stdout || '').slice(0, 20000);
  const stderr = String(r.stderr || '').slice(0, 20000);
  const exitCode = typeof r.status === 'number' ? r.status : 1;
  return {
    ok: exitCode === 0 && !r.error,
    kind: detected.kind,
    cwd: root,
    command: cmd,
    exitCode,
    stdout,
    stderr,
    durationMs: Date.now() - startedAt,
    timedOut: !!(r.error && r.error.code === 'ETIMEDOUT'),
    error: r.error ? (r.error.message || String(r.error)) : null,
  };
}


function parseDiagnostics(text) {
  const out = [];
  const lines = String(text || '').split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^(.+?):(\d+)(?::(\d+))?:\s*(error|warning|warn|fail|failed)?\s*(.*)$/i);
    if (m) {
      const file = m[1].trim();
      if (/^[A-Za-z]:\\/.test(file) || file.includes('/') || file.includes('\\')) {
        out.push({ file, line: Number(m[2]), col: m[3] ? Number(m[3]) : null, level: (m[4]||'info').toLowerCase(), message: (m[5]||'').trim().slice(0,300) });
      }
    }
    if (out.length >= 50) break;
  }
  return out;
}
async function verifyProject({ cwd = process.cwd(), kinds = ['check','lint','test','build'], timeoutMs = 120000, stopOnFail = false } = {}) {
  const root = path.resolve(String(cwd || process.cwd()));
  const list = Array.isArray(kinds) && kinds.length ? kinds : ['check','lint','test','build'];
  const steps = [];
  for (const k of list) {
    const kind = String(k || '').trim().toLowerCase();
    if (!kind) continue;
    const r = runTaskPreset({ kind, cwd: root, timeoutMs });
    const stdoutTail = String(r.stdout || '').slice(-4000);
    const stderrTail = String(r.stderr || '').slice(-4000);
    const diagnostics = parseDiagnostics(stdoutTail + "\n" + stderrTail);
    steps.push({
      kind,
      ok: !!r.ok,
      exitCode: r.exitCode,
      command: r.command || '',
      durationMs: r.durationMs || 0,
      timedOut: !!r.timedOut,
      error: r.error || null,
      stdoutTail,
      stderrTail,
      diagnostics,
    });
    if (stopOnFail && !r.ok) break;
  }
  const ok = steps.length > 0 && steps.every(s => s.ok);
  const summary = {
    ok,
    cwd: root,
    total: steps.length,
    passed: steps.filter(s => s.ok).length,
    failed: steps.filter(s => !s.ok).length,
  };
  return { ok, summary, steps };
}
module.exports = {
  listSymbols, findDefinition, findReferences,
  validateFile, formatFile, getProjectMap,
  startShellSession, shellSessionList, shellSessionClose, shellSessionRun,
  runTaskPreset,
  verifyProject,
};
