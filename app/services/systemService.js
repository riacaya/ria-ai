const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, spawnSync, execFileSync } = require('child_process');

let _isAdminCached = null;
function isWindowsAdmin() {
  if (process.platform !== 'win32') return false;
  if (_isAdminCached !== null) return _isAdminCached;
  try { execFileSync('net', ['session'], { stdio: 'ignore', windowsHide: true }); _isAdminCached = true; }
  catch { _isAdminCached = false; }
  return _isAdminCached;
}

function runPs1({ script, scriptPath, cwd, timeoutMs = 30000, elevated = false }) {
  return new Promise((resolve, reject) => {
    const hasScript = typeof script === 'string' && script.trim();
    const hasPath = typeof scriptPath === 'string' && scriptPath.trim();
    if (!hasScript && !hasPath) return reject(Object.assign(new Error('Script atau scriptPath wajib diisi.'), { statusCode: 400 }));
    const resolvedCwd = path.resolve(cwd || process.cwd());
    const safeTimeout = Math.min(Math.max(Number(timeoutMs) || 30000, 1000), 120000);

    const needUacElevation = elevated && !isWindowsAdmin();
    if (needUacElevation) {
      if (process.platform !== 'win32') return reject(Object.assign(new Error('Mode admin hanya didukung di Windows.'), { statusCode: 400 }));
      const tmpBase = path.join(resolvedCwd, `_elev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,8)}`);
      const outFile = tmpBase + '.out.txt';
      const errFile = tmpBase + '.err.txt';
      const codeFile = tmpBase + '.code.txt';
      const innerFile = tmpBase + '.ps1';
      const launcherFile = tmpBase + '.launcher.ps1';

      const innerScript = hasPath
        ? `Set-Location -LiteralPath ${JSON.stringify(resolvedCwd)}\n& ${JSON.stringify(path.resolve(scriptPath))}\n$code=$LASTEXITCODE\nif($null -eq $code){ $code = 0 }\nSet-Content -LiteralPath ${JSON.stringify(codeFile)} -Value ([string]$code) -Encoding UTF8`
        : `Set-Location -LiteralPath ${JSON.stringify(resolvedCwd)}\n${String(script)}\n$code=$LASTEXITCODE\nif($null -eq $code){ $code = 0 }\nSet-Content -LiteralPath ${JSON.stringify(codeFile)} -Value ([string]$code) -Encoding UTF8`;

      // Launcher runs non-elevated, starts elevated inner script and waits, capturing output to files.
      const launcher = [
        `$ErrorActionPreference = 'Stop'`,
        `$out = ${JSON.stringify(outFile)}`,
        `$err = ${JSON.stringify(errFile)}`,
        `$codeFile = ${JSON.stringify(codeFile)}`,
        `$inner = ${JSON.stringify(innerFile)}`,
        `try {`,
        `  $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -PassThru -WindowStyle Hidden `,
        `    -RedirectStandardOutput $out -RedirectStandardError $err `,
        `    -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',$inner)`,
        `  if (!(Test-Path -LiteralPath $codeFile)) { Set-Content -LiteralPath $codeFile -Value ([string]$p.ExitCode) -Encoding UTF8 }`,
        `  exit 0`,
        `} catch {`,
        `  Set-Content -LiteralPath $err -Value ([string]$_.Exception.Message) -Encoding UTF8`,
        `  Set-Content -LiteralPath $codeFile -Value '1' -Encoding UTF8`,
        `  exit 1`,
        `}`
      ].join('\n');

      try {
        fs.writeFileSync(innerFile, innerScript, 'utf8');
        fs.writeFileSync(launcherFile, launcher, 'utf8');
      } catch (e) {
        return reject(Object.assign(new Error('Gagal menyiapkan script elevated: ' + e.message), { statusCode: 500 }));
      }

      const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', launcherFile], { cwd: resolvedCwd, windowsHide: true, env: { ...process.env } });
      let launcherErr = '';
      let done = false;
      const killTimer = setTimeout(() => { if (done) return; try { child.kill('SIGKILL'); } catch {} }, safeTimeout);
      child.stderr.on('data', (d) => { launcherErr += d.toString('utf8'); });
      child.on('error', (err) => {
        if (done) return; done = true; clearTimeout(killTimer);
        try { [innerFile, launcherFile, outFile, errFile, codeFile].forEach(f => { try { fs.unlinkSync(f); } catch {} }); } catch {}
        reject(Object.assign(new Error('Gagal menjalankan PowerShell (elevated): ' + err.message), { statusCode: 500 }));
      });
      child.on('close', () => {
        if (done) return; done = true; clearTimeout(killTimer);
        let stdout = ''; let stderr = ''; let exitCode = 0;
        try { stdout = fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8') : ''; } catch {}
        try { stderr = fs.existsSync(errFile) ? fs.readFileSync(errFile, 'utf8') : ''; } catch {}
        try { exitCode = fs.existsSync(codeFile) ? parseInt(String(fs.readFileSync(codeFile, 'utf8')).trim(), 10) : 0; } catch { exitCode = 0; }
        if (!Number.isFinite(exitCode)) exitCode = 0;
        if (launcherErr && !stderr) stderr = launcherErr;
        if (stdout.length > 200000) stdout = stdout.slice(0, 200000) + '\n...[dipotong]';
        if (stderr.length > 200000) stderr = stderr.slice(0, 200000) + '\n...[dipotong]';
        try { [innerFile, launcherFile, outFile, errFile, codeFile].forEach(f => { try { fs.unlinkSync(f); } catch {} }); } catch {}
        resolve({ ok: true, exitCode, stdout, stderr, cwd: resolvedCwd, elevated: true });
      });
      return;
    }

    const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass'];
    if (hasPath) {
      args.push('-File', path.resolve(scriptPath));
    } else {
      args.push('-Command', String(script));
    }
    const child = spawn('powershell.exe', args, { cwd: resolvedCwd, windowsHide: true, env: { ...process.env } });
    let stdout = ''; let stderr = ''; let done = false;
    const killTimer = setTimeout(() => { if (done) return; try { child.kill('SIGKILL'); } catch {} }, safeTimeout);
    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); if (stdout.length > 200000) stdout = stdout.slice(0, 200000) + '\n...[dipotong]'; });
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); if (stderr.length > 200000) stderr = stderr.slice(0, 200000) + '\n...[dipotong]'; });
    child.on('error', (err) => { if (done) return; done = true; clearTimeout(killTimer); reject(Object.assign(new Error('Gagal menjalankan PowerShell: ' + err.message), { statusCode: 500 })); });
    child.on('close', (code) => { if (done) return; done = true; clearTimeout(killTimer); resolve({ ok: true, exitCode: code, stdout, stderr, cwd: resolvedCwd, elevated: !!elevated, alreadyElevated: !!(elevated && isWindowsAdmin()) }); });
  });
}

function startApp({ command, args = [], cwd, shell = false }) {
  if (!command || !String(command).trim()) {
    const err = new Error('Command/app wajib diisi.'); err.statusCode = 400; throw err;
  }
  const resolvedCwd = path.resolve(cwd || process.cwd());
  const child = spawn(String(command), Array.isArray(args) ? args.map(String) : [], {
    cwd: resolvedCwd,
    detached: true,
    stdio: 'ignore',
    shell: Boolean(shell),
    windowsHide: false,
    env: { ...process.env },
  });
  child.unref();
  return { ok: true, pid: child.pid, command: String(command), args: Array.isArray(args) ? args : [], cwd: resolvedCwd };
}

function getSystemInfo() {
  const drives = [];
  if (process.platform === 'win32') {
    try {
      const r = spawnSync('powershell.exe', ['-NoProfile', '-Command',
        "Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID,VolumeName,FileSystem,Size,FreeSpace,DriveType | ConvertTo-Json -Compress"
      ], { encoding: 'utf8', windowsHide: true, timeout: 10000 });
      const out = (r.stdout || '').trim();
      if (out) {
        const parsed = JSON.parse(out);
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        for (const d of arr) drives.push(d);
      }
    } catch {}
  }
  return {
    ok: true,
    platform: process.platform,
    release: os.release(),
    arch: os.arch(),
    hostname: os.hostname(),
    user: os.userInfo ? os.userInfo().username : undefined,
    cwd: process.cwd(),
    homeDir: os.homedir(),
    tmpDir: os.tmpdir(),
    cpus: os.cpus() ? os.cpus().length : undefined,
    totalMem: os.totalmem(),
    freeMem: os.freemem(),
    drives,
    env: {
      PATH: process.env.PATH ? '(set)' : '(empty)',
      ComSpec: process.env.ComSpec,
      SHELL: process.env.SHELL,
    },
  };
}

function listProcesses({ filter = '' } = {}) {
  if (process.platform !== 'win32') return { ok: false, processes: [], note: 'Hanya diimplementasikan untuk Windows saat ini.' };
  const f = String(filter || '').trim().toLowerCase();
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command',
    "Get-Process | Select-Object Id,ProcessName,CPU,StartTime,Path | Sort-Object CPU -Descending | Select-Object -First 120 | ConvertTo-Json -Compress"
  ], { encoding: 'utf8', windowsHide: true, timeout: 15000, maxBuffer: 4 * 1024 * 1024 });
  const out = (r.stdout || '').trim();
  let arr = [];
  try { const parsed = JSON.parse(out || '[]'); arr = Array.isArray(parsed) ? parsed : [parsed]; } catch {}
  if (f) arr = arr.filter((p) => String(p.ProcessName || '').toLowerCase().includes(f) || String(p.Path || '').toLowerCase().includes(f) || String(p.Id || '') === f);
  return { ok: true, processes: arr.slice(0, 120) };
}

function killProcess({ pid, force = true }) {
  const n = Number(pid);
  if (!Number.isFinite(n) || n <= 0) { const err = new Error('PID tidak valid.'); err.statusCode = 400; throw err; }
  const args = process.platform === 'win32'
    ? ['/PID', String(n), ...(force ? ['/F'] : []), '/T']
    : ['-TERM', String(n)];
  const cmd = process.platform === 'win32' ? 'taskkill' : 'kill';
  const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 10000 });
  if (r.status !== 0) {
    const err = new Error(((r.stderr || r.stdout || '').trim()) || 'Gagal kill process.'); err.statusCode = 400; throw err;
  }
  return { ok: true, pid: n, output: (r.stdout || '').trim() };
}



async function pickFolder({ initialDir = '' } = {}) {
  const init = String(initialDir || '').trim();

  // Di Electron desktop: pakai dialog native (non-blocking event loop).
  if (process.versions && process.versions.electron) {
    try {
      const { dialog, BrowserWindow } = require('electron');
      const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || null;
      const opts = { properties: ['openDirectory'], defaultPath: init || undefined };
      const result = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      const selected = (result && !result.canceled && Array.isArray(result.filePaths) && result.filePaths[0]) ? result.filePaths[0] : '';
      return { ok: true, cancelled: !selected, path: selected };
    } catch (e) {
      // fallback ke PowerShell di bawah
    }
  }

  if (process.platform !== 'win32') {
    const err = new Error('Folder picker hanya didukung di Windows.'); err.statusCode = 400; throw err;
  }
  // Dialog dijalankan dari proses background (Node). Tanpa owner + force-front, Windows
  // menaruh dialog di belakang jendela aplikasi yang sedang aktif.
  const ps = `
Add-Type -AssemblyName System.Windows.Forms | Out-Null
Add-Type -AssemblyName System.Drawing | Out-Null
Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class RiaPickNative {
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint attach, uint attachTo, bool fAttach);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
  public static IntPtr FindDialog(uint pid) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      uint wpid; GetWindowThreadProcessId(h, out wpid);
      if (wpid != pid) return true;
      var sb = new StringBuilder(256); GetClassName(h, sb, 256);
      if (sb.ToString() == "#32770") { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }
  public static void ForceFront(IntPtr hwnd) {
    SetWindowPos(hwnd, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040);
    IntPtr fg = GetForegroundWindow();
    uint fpid; uint fthread = GetWindowThreadProcessId(fg, out fpid);
    uint cur = GetCurrentThreadId();
    bool attached = false;
    if (fthread != 0 && fthread != cur) attached = AttachThreadInput(cur, fthread, true);
    ShowWindow(hwnd, 5);
    BringWindowToTop(hwnd);
    SetForegroundWindow(hwnd);
    if (attached) AttachThreadInput(cur, fthread, false);
  }
}
'@
$d = New-Object System.Windows.Forms.FolderBrowserDialog
$d.Description = 'Pilih folder kerja Ria AI'
$d.ShowNewFolderButton = $true
if ($env:RIA_PICK_INITIAL_DIR) { $d.SelectedPath = $env:RIA_PICK_INITIAL_DIR }
$fg = [RiaPickNative]::GetForegroundWindow()
$owner = $null
if ($fg -ne [IntPtr]::Zero) { $owner = New-Object System.Windows.Forms.NativeWindow; $owner.AssignHandle($fg) }
$script:riaPickTimer = New-Object System.Windows.Forms.Timer
$script:riaPickTimer.Interval = 150
$script:riaPickTimer.Add_Tick({
  $h = [RiaPickNative]::FindDialog([uint32]$PID)
  if ($h -ne [IntPtr]::Zero) { [RiaPickNative]::ForceFront($h); $script:riaPickTimer.Stop() }
})
$script:riaPickTimer.Start()
try {
  if ($owner) { $r = $d.ShowDialog($owner) } else { $r = $d.ShowDialog() }
} finally {
  $script:riaPickTimer.Stop()
  $script:riaPickTimer.Dispose()
  if ($owner) { $owner.ReleaseHandle() }
}
if ($r -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath }
`;
  const encoded = Buffer.from(ps, 'utf16le').toString('base64');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 300000,
    env: { ...process.env, RIA_PICK_INITIAL_DIR: init },
  });
  const selected = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '';
  return { ok: true, cancelled: !selected, path: selected };
}

module.exports = { runPs1, startApp, getSystemInfo, listProcesses, killProcess, pickFolder };

