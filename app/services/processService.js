const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

let _isAdminCached = null;
function isWindowsAdmin() {
  if (process.platform !== 'win32') return false;
  if (_isAdminCached !== null) return _isAdminCached;
  try { execFileSync('net', ['session'], { stdio: 'ignore', windowsHide: true }); _isAdminCached = true; }
  catch { _isAdminCached = false; }
  return _isAdminCached;
}

const runs = new Map();
let seq = 1;
const MAX_RUNS = 100;
const MAX_OUTPUT = 400000;

function now() { return Date.now(); }

function trimOutput(s) {
  if (!s) return '';
  if (s.length <= MAX_OUTPUT) return s;
  return s.slice(0, MAX_OUTPUT) + '\n...[dipotong]';
}

function pushChunk(run, stream, text) {
  if (!text) return;
  const chunk = { stream, text: String(text), ts: now() };
  run.chunks.push(chunk);
  if (run.chunks.length > 2000) run.chunks = run.chunks.slice(-1500);
  if (stream === 'stdout') run.stdout = trimOutput(run.stdout + chunk.text);
  else if (stream === 'stderr') run.stderr = trimOutput(run.stderr + chunk.text);
  else run.stdout = trimOutput(run.stdout + chunk.text);
  emit(run, 'chunk', chunk);
  emit(run, 'snapshot', snapshot(run));
}

function emit(run, event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of [...run.listeners]) {
    try { res.write(payload); } catch { run.listeners.delete(res); }
  }
}

function snapshot(run) {
  return {
    ok: true,
    id: run.id,
    kind: run.kind,
    status: run.status,
    command: run.command,
    cwd: run.cwd,
    pid: run.pid || null,
    exitCode: run.exitCode,
    timedOut: run.timedOut,
    cancelled: run.cancelled,
    startedAt: run.startedAt,
    endedAt: run.endedAt,
    durationMs: (run.endedAt || now()) - run.startedAt,
    stdout: run.stdout,
    stderr: run.stderr,
    output: (run.stdout || '') + (run.stderr ? (run.stdout ? '\n' : '') + '[stderr]\n' + run.stderr : ''),
    scriptPath: run.scriptPath || null,
    meta: run.meta || null,
  };
}

function cleanupRuns() {
  if (runs.size <= MAX_RUNS) return;
  const done = [...runs.values()].filter(r => r.status !== 'running').sort((a,b)=>a.startedAt-b.startedAt);
  while (runs.size > MAX_RUNS && done.length) {
    const r = done.shift();
    runs.delete(r.id);
  }
}

function finalize(run, patch) {
  if (run.status !== 'running') return;
  Object.assign(run, patch);
  run.endedAt = now();
  emit(run, 'done', snapshot(run));
  for (const res of [...run.listeners]) { try { res.end(); } catch {} }
  run.listeners.clear();
  cleanupRuns();
}

function createRunBase({ kind, command, cwd, meta, scriptPath }) {
  const run = {
    id: 'run_' + now().toString(36) + '_' + (seq++).toString(36),
    kind,
    status: 'running',
    command: String(command || ''),
    cwd: cwd ? path.resolve(cwd) : process.cwd(),
    pid: null,
    exitCode: null,
    timedOut: false,
    cancelled: false,
    startedAt: now(),
    endedAt: null,
    stdout: '',
    stderr: '',
    chunks: [],
    listeners: new Set(),
    child: null,
    scriptPath: scriptPath || null,
    meta: meta || null,
  };
  runs.set(run.id, run);
  cleanupRuns();
  return run;
}

function attachChild(run, child, { timeoutMs = 120000, onClose } = {}) {
  run.child = child;
  run.pid = child.pid || null;
  const safeTimeout = Math.min(Math.max(Number(timeoutMs) || 120000, 1000), 10 * 60 * 1000);
  const timer = setTimeout(() => {
    if (run.status !== 'running') return;
    run.timedOut = true;
    pushChunk(run, 'stderr', `\n[timeout] Proses dihentikan setelah ${safeTimeout}ms.`);
    try { child.kill('SIGKILL'); } catch {}
    try { if (process.platform === 'win32' && child.pid) spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); } catch {}
  }, safeTimeout);

  child.stdout && child.stdout.on('data', (d) => pushChunk(run, 'stdout', d.toString('utf8')));
  child.stderr && child.stderr.on('data', (d) => pushChunk(run, 'stderr', d.toString('utf8')));
  const cleanupTempScript = () => {
    try {
      const sp = run && run.scriptPath ? String(run.scriptPath) : '';
      if (!sp) return;
      const base = path.basename(sp);
      if (!/^run_.*\.py$/i.test(base) && !/^make_pdf_tmp_.*\.py$/i.test(base) && !/^_com_pdf_.*\.py$/i.test(base) && !/^_artifact_.*\.py$/i.test(base)) return;
      if (fs.existsSync(sp)) fs.unlinkSync(sp);
    } catch {}
  };
  child.on('error', (err) => {
    clearTimeout(timer);
    pushChunk(run, 'stderr', `\n[error] ${err.message || err}`);
    finalize(run, { status: 'failed', exitCode: run.exitCode ?? -1 });
    cleanupTempScript();
    if (onClose) onClose(run);
  });
  child.on('close', (code) => {
    clearTimeout(timer);
    if (run.status !== 'running') { cleanupTempScript(); if (onClose) onClose(run); return; }
    const status = run.cancelled ? 'cancelled' : (run.timedOut ? 'timeout' : (code === 0 ? 'success' : 'failed'));
    finalize(run, { status, exitCode: code });
    cleanupTempScript();
    if (onClose) onClose(run);
  });
  emit(run, 'start', snapshot(run));
  return run;
}

function startPythonRun({ code, cwd, timeoutMs = 180000 }) {
  if (!code || !String(code).trim()) {
    const err = new Error('Kode Python kosong.'); err.statusCode = 400; throw err;
  }
  const workspaceDir = path.resolve(cwd || process.cwd());
  if (!fs.existsSync(workspaceDir)) fs.mkdirSync(workspaceDir, { recursive: true });
  const ts = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const scriptPath = path.join(workspaceDir, `run_${ts}.py`);
  fs.writeFileSync(scriptPath, String(code), 'utf8');
  const run = createRunBase({ kind: 'python', command: 'python ' + scriptPath, cwd: workspaceDir, scriptPath, meta: { codePreview: String(code).slice(0, 200) } });
  const child = spawn('python', [scriptPath], {
    cwd: workspaceDir,
    windowsHide: true,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });
  attachChild(run, child, { timeoutMs });
  return snapshot(run);
}

function startCmdRun({ command, cwd, timeoutMs = 120000, shell, elevated = false }) {
  if (!command || !String(command).trim()) {
    const err = new Error('Command kosong.'); err.statusCode = 400; throw err;
  }
  const resolvedCwd = path.resolve(cwd || process.cwd());
  if (!fs.existsSync(resolvedCwd)) fs.mkdirSync(resolvedCwd, { recursive: true });
  const isWin = process.platform === 'win32';
  const useShell = shell === true;
  let child;
  let label;

  const needUacElevation = elevated && !isWindowsAdmin();
  if (needUacElevation) {
    if (!isWin) { const err = new Error('Mode admin hanya didukung di Windows.'); err.statusCode = 400; throw err; }
    const ts = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    const base = path.join(resolvedCwd, `_elev_cmd_${ts}`);
    const inner = base + '.inner.ps1';
    const outFile = base + '.out.txt';
    const errFile = base + '.err.txt';
    const codeFile = base + '.code.txt';
    const launcher = base + '.launcher.ps1';
    const innerScript = useShell
      ? `Set-Location -LiteralPath ${JSON.stringify(resolvedCwd)}\ncmd.exe /c ${JSON.stringify(String(command))}\n$ec=$LASTEXITCODE; if($null -eq $ec){$ec=0}; Set-Content -LiteralPath ${JSON.stringify(codeFile)} -Value ([string]$ec) -Encoding UTF8`
      : `Set-Location -LiteralPath ${JSON.stringify(resolvedCwd)}\n${String(command)}\n$ec=$LASTEXITCODE; if($null -eq $ec){$ec=0}; Set-Content -LiteralPath ${JSON.stringify(codeFile)} -Value ([string]$ec) -Encoding UTF8`;
    const launcherScript = [
      `$ErrorActionPreference='Stop'`,
      `try {`,
      `  $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -PassThru -WindowStyle Hidden -RedirectStandardOutput ${JSON.stringify(outFile)} -RedirectStandardError ${JSON.stringify(errFile)} -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',${JSON.stringify(inner)})`,
      `  if (!(Test-Path -LiteralPath ${JSON.stringify(codeFile)})) { Set-Content -LiteralPath ${JSON.stringify(codeFile)} -Value ([string]$p.ExitCode) -Encoding UTF8 }`,
      `} catch { Set-Content -LiteralPath ${JSON.stringify(errFile)} -Value ([string]$_.Exception.Message) -Encoding UTF8; Set-Content -LiteralPath ${JSON.stringify(codeFile)} -Value '1' -Encoding UTF8 }`,
      `if (Test-Path -LiteralPath ${JSON.stringify(outFile)}) { Get-Content -LiteralPath ${JSON.stringify(outFile)} -Raw -ErrorAction SilentlyContinue | Write-Output }`,
      `if (Test-Path -LiteralPath ${JSON.stringify(errFile)}) { Get-Content -LiteralPath ${JSON.stringify(errFile)} -Raw -ErrorAction SilentlyContinue | [Console]::Error.Write([string]($_)) }`,
      `$ec = 0; if (Test-Path -LiteralPath ${JSON.stringify(codeFile)}) { try { $ec = [int](Get-Content -LiteralPath ${JSON.stringify(codeFile)} -Raw) } catch { $ec = 0 } }`,
      `Remove-Item -LiteralPath ${JSON.stringify(inner)},${JSON.stringify(outFile)},${JSON.stringify(errFile)},${JSON.stringify(codeFile)},${JSON.stringify(launcher)} -Force -ErrorAction SilentlyContinue`,
      `exit $ec`
    ].join('\n');
    fs.writeFileSync(inner, innerScript, 'utf8');
    fs.writeFileSync(launcher, launcherScript, 'utf8');
    label = '[ADMIN] ' + String(command);
    const run = createRunBase({ kind: 'cmd', command: label, cwd: resolvedCwd, meta: { shell: !!useShell, elevated: true } });
    child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', launcher], { cwd: resolvedCwd, windowsHide: true, env: { ...process.env } });
    attachChild(run, child, { timeoutMs });
    return snapshot(run);
  }

  if (useShell) {
    label = String(command);
    child = spawn(String(command), { cwd: resolvedCwd, windowsHide: true, env: { ...process.env }, shell: true });
  } else {
    const sh = isWin ? 'powershell.exe' : 'bash';
    const args = isWin ? ['-NoProfile', '-Command', String(command)] : ['-lc', String(command)];
    label = String(command);
    child = spawn(sh, args, { cwd: resolvedCwd, windowsHide: true, env: { ...process.env } });
  }
  const run = createRunBase({ kind: 'cmd', command: (elevated && isWindowsAdmin() ? '[ADMIN] ' : '') + label, cwd: resolvedCwd, meta: { shell: !!useShell, elevated: !!elevated, alreadyElevated: !!(elevated && isWindowsAdmin()) } });
  attachChild(run, child, { timeoutMs });
  return snapshot(run);
}

function startPs1Run({ script, scriptPath, cwd, timeoutMs = 120000, elevated = false }) {
  const hasScript = typeof script === 'string' && script.trim();
  const hasPath = typeof scriptPath === 'string' && scriptPath.trim();
  if (!hasScript && !hasPath) { const err = new Error('Script atau scriptPath wajib diisi.'); err.statusCode = 400; throw err; }
  const resolvedCwd = path.resolve(cwd || process.cwd());
  if (!fs.existsSync(resolvedCwd)) fs.mkdirSync(resolvedCwd, { recursive: true });

  const needUacElevation = elevated && !isWindowsAdmin();
  if (needUacElevation) {
    if (process.platform !== 'win32') { const err = new Error('Mode admin hanya didukung di Windows.'); err.statusCode = 400; throw err; }
    const ts = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    const base = path.join(resolvedCwd, `_elev_ps1_${ts}`);
    const inner = base + '.inner.ps1';
    const outFile = base + '.out.txt';
    const errFile = base + '.err.txt';
    const codeFile = base + '.code.txt';
    const launcher = base + '.launcher.ps1';
    const innerScript = hasPath
      ? `Set-Location -LiteralPath ${JSON.stringify(resolvedCwd)}\n& ${JSON.stringify(path.resolve(String(scriptPath)))}\n$ec=$LASTEXITCODE; if($null -eq $ec){$ec=0}; Set-Content -LiteralPath ${JSON.stringify(codeFile)} -Value ([string]$ec) -Encoding UTF8`
      : `Set-Location -LiteralPath ${JSON.stringify(resolvedCwd)}\n${String(script)}\n$ec=$LASTEXITCODE; if($null -eq $ec){$ec=0}; Set-Content -LiteralPath ${JSON.stringify(codeFile)} -Value ([string]$ec) -Encoding UTF8`;
    const launcherScript = [
      `$ErrorActionPreference='Stop'`,
      `try {`,
      `  $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -PassThru -WindowStyle Hidden -RedirectStandardOutput ${JSON.stringify(outFile)} -RedirectStandardError ${JSON.stringify(errFile)} -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',${JSON.stringify(inner)})`,
      `  if (!(Test-Path -LiteralPath ${JSON.stringify(codeFile)})) { Set-Content -LiteralPath ${JSON.stringify(codeFile)} -Value ([string]$p.ExitCode) -Encoding UTF8 }`,
      `} catch { Set-Content -LiteralPath ${JSON.stringify(errFile)} -Value ([string]$_.Exception.Message) -Encoding UTF8; Set-Content -LiteralPath ${JSON.stringify(codeFile)} -Value '1' -Encoding UTF8 }`,
      `if (Test-Path -LiteralPath ${JSON.stringify(outFile)}) { Get-Content -LiteralPath ${JSON.stringify(outFile)} -Raw -ErrorAction SilentlyContinue | Write-Output }`,
      `if (Test-Path -LiteralPath ${JSON.stringify(errFile)}) { Get-Content -LiteralPath ${JSON.stringify(errFile)} -Raw -ErrorAction SilentlyContinue | [Console]::Error.Write([string]($_)) }`,
      `$ec = 0; if (Test-Path -LiteralPath ${JSON.stringify(codeFile)}) { try { $ec = [int](Get-Content -LiteralPath ${JSON.stringify(codeFile)} -Raw) } catch { $ec = 0 } }`,
      `Remove-Item -LiteralPath ${JSON.stringify(inner)},${JSON.stringify(outFile)},${JSON.stringify(errFile)},${JSON.stringify(codeFile)},${JSON.stringify(launcher)} -Force -ErrorAction SilentlyContinue`,
      `exit $ec`
    ].join('\n');
    fs.writeFileSync(inner, innerScript, 'utf8');
    fs.writeFileSync(launcher, launcherScript, 'utf8');
    const run = createRunBase({ kind: 'ps1', command: hasPath ? ('[ADMIN] powershell -File ' + path.resolve(String(scriptPath))) : '[ADMIN] powershell -Command (script)', cwd: resolvedCwd, meta: { hasPath: !!hasPath, elevated: true } });
    const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', launcher], { cwd: resolvedCwd, windowsHide: true, env: { ...process.env } });
    attachChild(run, child, { timeoutMs });
    return snapshot(run);
  }

  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass'];
  if (hasPath) args.push('-File', path.resolve(String(scriptPath))); else args.push('-Command', String(script));
  const adminPrefix = (elevated && isWindowsAdmin()) ? '[ADMIN] ' : '';
  const run = createRunBase({ kind: 'ps1', command: adminPrefix + (hasPath ? ('powershell -File ' + path.resolve(String(scriptPath))) : 'powershell -Command (script)'), cwd: resolvedCwd, meta: { hasPath: !!hasPath, elevated: !!elevated, alreadyElevated: !!(elevated && isWindowsAdmin()) } });
  const child = spawn('powershell.exe', args, { cwd: resolvedCwd, windowsHide: true, env: { ...process.env } });
  attachChild(run, child, { timeoutMs });
  return snapshot(run);
}

function getRun(id) {
  const run = runs.get(String(id));
  if (!run) return null;
  return snapshot(run);
}

function listRuns() {
  return [...runs.values()].sort((a,b)=>b.startedAt-a.startedAt).slice(0, 50).map(snapshot);
}

function cancelRun(id) {
  const run = runs.get(String(id));
  if (!run) { const err = new Error('Run tidak ditemukan.'); err.statusCode = 404; throw err; }
  if (run.status !== 'running') return snapshot(run);
  run.cancelled = true;
  pushChunk(run, 'stderr', '\n[cancelled] Dibatalkan oleh user.');
  try {
    if (process.platform === 'win32' && run.pid) {
      spawn('taskkill', ['/PID', String(run.pid), '/T', '/F'], { windowsHide: true });
    } else if (run.child) {
      run.child.kill('SIGTERM');
    }
  } catch {}
  return snapshot(run);
}

function streamRun(id, res) {
  const run = runs.get(String(id));
  if (!run) { const err = new Error('Run tidak ditemukan.'); err.statusCode = 404; throw err; }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  const snap = snapshot(run);
  try { res.write(`event: snapshot\ndata: ${JSON.stringify(snap)}\n\n`); } catch {}
  if (run.status !== 'running') { try { res.write(`event: done\ndata: ${JSON.stringify(snap)}\n\n`); res.end(); } catch {} return; }
  run.listeners.add(res);
  res.on('close', () => { run.listeners.delete(res); });
}

module.exports = { startPythonRun, startCmdRun, startPs1Run, getRun, listRuns, cancelRun, streamRun };
