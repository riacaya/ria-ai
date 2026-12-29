const path = require('path');
const { spawn } = require('child_process');

function runCommandCapture({ command, cwd, timeoutMs = 120000 }) {
  return new Promise((resolve, reject) => {
    if (!command || !String(command).trim()) return reject(Object.assign(new Error('Command kosong.'), { statusCode: 400 }));
    const resolvedCwd = path.resolve(cwd || process.cwd());
    const isWin = process.platform === 'win32';
    const shell = isWin ? 'powershell.exe' : 'bash';
    const args = isWin ? ['-NoProfile', '-Command', String(command)] : ['-lc', String(command)];
    const child = spawn(shell, args, { cwd: resolvedCwd, windowsHide: true, env: { ...process.env } });
    let stdout = '', stderr = ''; let done = false;
    const started = Date.now();
    const safeTimeout = Math.min(Math.max(Number(timeoutMs) || 120000, 1000), 300000);
    const timer = setTimeout(() => { if (done) return; try { child.kill('SIGKILL'); } catch {}; }, safeTimeout);
    child.stdout.on('data', d => { stdout += d.toString('utf8'); if (stdout.length > 400000) stdout = stdout.slice(0,400000) + '\n...[dipotong]'; });
    child.stderr.on('data', d => { stderr += d.toString('utf8'); if (stderr.length > 400000) stderr = stderr.slice(0,400000) + '\n...[dipotong]'; });
    child.on('error', err => { if (done) return; done=true; clearTimeout(timer); reject(err); });
    child.on('close', code => { if (done) return; done=true; clearTimeout(timer); resolve({ exitCode: code, stdout, stderr, durationMs: Date.now()-started, cwd: resolvedCwd }); });
  });
}

function summarize(kind, stdout, stderr, exitCode) {
  const text = `${stdout || ''}\n${stderr || ''}`;
  const lines = text.split(/\r?\n/);
  const errorLines = lines.filter(l => /(\berror\b|\bfailed\b|\bexception\b|traceback|fatal:|syntaxerror|typeerror|referenceerror)/i.test(l)).slice(0, 30);
  const warningLines = lines.filter(l => /(\bwarn(?:ing)?\b|deprecated)/i.test(l)).slice(0, 20);
  const pickNum = (re) => { const m = text.match(re); return m ? Number(m[1]) : null; };
  const passed = pickNum(/(\d+)\s+(?:tests?\s+)?passed/i) ?? pickNum(/pass(?:ed)?\D+(\d+)/i);
  const failed = pickNum(/(\d+)\s+(?:tests?\s+)?failed/i) ?? pickNum(/fail(?:ed|ures?)?\D+(\d+)/i);
  const total = pickNum(/(\d+)\s+(?:tests?\s+)?total/i);
  return {
    kind: kind || 'check',
    success: exitCode === 0,
    exitCode,
    errors: errorLines,
    warnings: warningLines,
    counts: { passed, failed, total },
  };
}

async function runCheck({ kind='check', command, cwd, timeoutMs }) {
  const r = await runCommandCapture({ command, cwd, timeoutMs });
  const summary = summarize(kind, r.stdout, r.stderr, r.exitCode);
  return { ok: true, kind, command: String(command), cwd: r.cwd, exitCode: r.exitCode, durationMs: r.durationMs, stdout: r.stdout, stderr: r.stderr, summary };
}

module.exports = { runCheck };
