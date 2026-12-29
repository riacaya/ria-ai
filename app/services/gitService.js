const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

function runGit(args, cwd, timeout = 30000) {
  const resolved = path.resolve(cwd || process.cwd());
  const r = spawnSync('git', args, { cwd: resolved, encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 });
  return {
    ok: r.status === 0,
    exitCode: r.status,
    stdout: (r.stdout || '').toString(),
    stderr: (r.stderr || '').toString(),
    cwd: resolved,
    cmd: 'git ' + args.join(' '),
  };
}

function ensureRepo(cwd) {
  const r = runGit(['rev-parse', '--is-inside-work-tree'], cwd);
  if (!r.ok || String(r.stdout).trim() !== 'true') {
    const err = new Error('Bukan git repository: ' + path.resolve(cwd || process.cwd()));
    err.statusCode = 400;
    throw err;
  }
  return true;
}

function gitStatus({ cwd }) {
  ensureRepo(cwd);
  const r = runGit(['status', '--short', '--branch'], cwd);
  return { ...r, statusText: r.stdout };
}
function gitDiff({ cwd, staged = false, pathspec = '' }) {
  ensureRepo(cwd);
  const args = ['diff'];
  if (staged) args.push('--staged');
  if (pathspec) args.push('--', pathspec);
  const r = runGit(args, cwd);
  return { ...r, diff: r.stdout };
}
function gitLog({ cwd, maxCount = 20 }) {
  ensureRepo(cwd);
  const n = Math.min(Math.max(Number(maxCount) || 20, 1), 100);
  const r = runGit(['log', '--oneline', '-n', String(n), '--decorate'], cwd);
  return { ...r, log: r.stdout };
}
function gitBranch({ cwd }) {
  ensureRepo(cwd);
  const r = runGit(['branch', '--show-current'], cwd);
  const l = runGit(['branch', '--list'], cwd);
  return { ok: r.ok && l.ok, current: String(r.stdout || '').trim(), branches: String(l.stdout || ''), stderr: (r.stderr||'') + (l.stderr||'') };
}
function gitCheckout({ cwd, branch, create = false }) {
  ensureRepo(cwd);
  const name = String(branch || '').trim();
  if (!name) { const err = new Error('Branch kosong.'); err.statusCode = 400; throw err; }
  const args = ['checkout'];
  if (create) args.push('-b');
  args.push(name);
  return runGit(args, cwd);
}
function gitRestore({ cwd, pathspec, staged = false }) {
  ensureRepo(cwd);
  const p = String(pathspec || '').trim();
  if (!p) { const err = new Error('pathspec kosong.'); err.statusCode = 400; throw err; }
  const args = ['restore'];
  if (staged) args.push('--staged');
  args.push('--', p);
  return runGit(args, cwd);
}
function gitCommit({ cwd, message, addAll = false }) {
  ensureRepo(cwd);
  const msg = String(message || '').trim();
  if (!msg) { const err = new Error('Commit message kosong.'); err.statusCode = 400; throw err; }
  let addRes = null;
  if (addAll) addRes = runGit(['add', '-A'], cwd);
  const c = runGit(['commit', '-m', msg], cwd);
  return { ...c, add: addRes, message: msg };
}

function gitAdd({ cwd, paths = [] }) {
  ensureRepo(cwd);
  let arr = [];
  if (Array.isArray(paths)) arr = paths.map(String).filter(Boolean);
  else if (typeof paths === 'string' && paths.trim()) arr = [paths.trim()];
  if (!arr.length) { const err = new Error('paths kosong.'); err.statusCode = 400; throw err; }
  return runGit(['add', '--', ...arr], cwd);
}

function parseUnifiedPatch(text) {
  const lines = String(text || '').replace(/\r\n/g,'\n').split('\n');
  const files = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith('diff --git ')) { i++; continue; }
    if (line.startsWith('--- ')) {
      const oldPath = line.slice(4).trim().replace(/^a\//,'').replace(/^"|"$/g,'');
      i++;
      if (i >= lines.length || !lines[i].startsWith('+++ ')) throw Object.assign(new Error('Patch invalid: missing +++ line'), { statusCode: 400 });
      const newPath = lines[i].slice(4).trim().replace(/^b\//,'').replace(/^"|"$/g,'');
      i++;
      const hunks = [];
      while (i < lines.length && lines[i].startsWith('@@')) {
        const m = lines[i].match(/^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/);
        if (!m) throw Object.assign(new Error('Patch invalid hunk header: ' + lines[i]), { statusCode: 400 });
        i++;
        const hunkLines = [];
        while (i < lines.length) {
          const l = lines[i];
          if (l.startsWith('@@') || l.startsWith('diff --git ') || l.startsWith('--- ')) break;
          if (l.startsWith('\\ No newline at end of file')) { i++; continue; }
          if (l === '') { // could be empty context line in some diffs? treat as context if prefixed by space; else end
            // lookahead: if next is + - space @ or eof maybe part of patch; safer require prefix
          }
          if (/^[ +\-]/.test(l)) { hunkLines.push(l); i++; continue; }
          // tolerate blank line as context only when inside hunk and next looks like patch content
          if (l === '' && (i+1 < lines.length) && /^[ +\-@\\]/.test(lines[i+1] || ' ')) { hunkLines.push(' '); i++; continue; }
          break;
        }
        hunks.push({
          oldStart: parseInt(m[1],10), oldLines: parseInt(m[2]||'1',10),
          newStart: parseInt(m[3],10), newLines: parseInt(m[4]||'1',10),
          lines: hunkLines
        });
      }
      files.push({ oldPath: oldPath === '/dev/null' ? null : oldPath, newPath: newPath === '/dev/null' ? null : newPath, hunks });
      continue;
    }
    i++;
  }
  return files;
}

function applyUnifiedPatchFallback({ cwd, patch, check = false }) {
  const fs = require('fs');
  const base = path.resolve(cwd || process.cwd());
  const files = parseUnifiedPatch(patch);
  if (!files.length) {
    const err = new Error('Patch tidak berisi file/hunk yang bisa diparse.');
    err.statusCode = 400;
    throw err;
  }
  const results = [];
  for (const f of files) {
    const relTarget = f.newPath || f.oldPath;
    if (!relTarget) { results.push({ ok:false, error:'Target path kosong' }); continue; }
    const target = path.resolve(base, relTarget);
    const isDelete = f.newPath == null;
    const isAdd = f.oldPath == null;
    let original = '';
    let existed = fs.existsSync(target);
    if (isDelete) {
      if (!existed) { results.push({ ok:false, file: target, error:'File untuk dihapus tidak ditemukan' }); continue; }
      if (!check) fs.unlinkSync(target);
      results.push({ ok:true, file: target, action:'delete', check: !!check });
      continue;
    }
    if (existed) original = fs.readFileSync(target, 'utf8').replace(/\r\n/g,'\n');
    else if (!isAdd) {
      // sometimes patch omits /dev/null for new file; allow if content looks like full add
    }
    let lines = original.split('\n');
    // remove trailing empty string artifact for consistent handling, keep via join later
    if (lines.length === 1 && lines[0] === '' && original === '') lines = [];
    let offset = 0;
    for (const h of f.hunks) {
      let idx = Math.max(0, h.oldStart - 1 + offset);
      // verify/apply
      const oldSlice = [];
      const newSlice = [];
      for (const hl of h.lines) {
        const tag = hl[0];
        const content = hl.slice(1);
        if (tag === ' ' || tag === '-') oldSlice.push(content);
        if (tag === ' ' || tag === '+') newSlice.push(content);
      }
      // try exact position, then small search window
      const matchesAt = (pos) => {
        for (let j=0;j<oldSlice.length;j++) {
          if ((lines[pos+j] ?? '') !== oldSlice[j]) return false;
        }
        return true;
      };
      let found = -1;
      if (matchesAt(idx)) found = idx;
      else {
        for (let d=1; d<=50; d++) {
          if (idx-d >= 0 && matchesAt(idx-d)) { found = idx-d; break; }
          if (matchesAt(idx+d)) { found = idx+d; break; }
        }
        if (found === -1) {
          // global scan fallback
          for (let p=0; p<=lines.length-oldSlice.length; p++) { if (matchesAt(p)) { found = p; break; } }
        }
      }
      if (found === -1) {
        results.push({ ok:false, file: target, error:'Hunk tidak cocok diterapkan', hunk: { oldStart: h.oldStart, oldLines: h.oldLines } });
        // continue to next file
        found = null;
        break;
      }
      lines.splice(found, oldSlice.length, ...newSlice);
      offset += (newSlice.length - oldSlice.length);
    }
    const failed = results.find(r => r.file === target && r.ok === false);
    if (failed) continue;
    const out = lines.join('\n');
    if (!check) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, out, 'utf8');
    }
    results.push({ ok:true, file: target, action: existed ? 'update' : 'create', check: !!check, hunks: f.hunks.length });
  }
  const ok = results.length > 0 && results.every(r => r.ok);
  return { ok, mode: 'fallback-js', check: !!check, cwd: base, results };
}

function gitApplyPatch({ cwd, patch, check = false }) {
  const text = String(patch || '');
  if (!text.trim()) { const err = new Error('Patch kosong.'); err.statusCode = 400; throw err; }
  // Try git apply first when inside a git repo
  try {
    ensureRepo(cwd);
    const fs = require('fs');
    const os = require('os');
    const tmp = path.join(os.tmpdir(), 'ria_patch_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2,8) + '.patch');
    fs.writeFileSync(tmp, text, 'utf8');
    try {
      const args = ['apply'];
      if (check) args.push('--check');
      args.push('--whitespace=nowarn', tmp);
      const r = runGit(args, cwd);
      return { ...r, check: !!check, patchFile: tmp, mode: 'git-apply' };
    } finally {
      try { fs.unlinkSync(tmp); } catch {}
    }
  } catch (err) {
    const msg = String(err && err.message || '').toLowerCase();
    const notRepo = (err && err.statusCode === 400) || msg.includes('bukan git repository') || msg.includes('not a git repository');
    if (!notRepo) throw err;
    // Fallback for non-git workspace
    return applyUnifiedPatchFallback({ cwd, patch: text, check });
  }
}

module.exports = { runGit, gitStatus, gitDiff, gitLog, gitBranch, gitCheckout, gitRestore, gitCommit, gitAdd, gitApplyPatch };
