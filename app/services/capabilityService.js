const { spawnSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

let cached = null;
let cachedAt = 0;
const TTL_MS = 60_000;

function probePython() {
  const candidates = process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python'];
  for (const cmd of candidates) {
    try {
      const r = spawnSync(cmd, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
      const out = ((r.stdout || '') + (r.stderr || '')).trim();
      if (r.status === 0 && /python\s+\d/i.test(out)) {
        return { cmd, version: out.replace(/^Python\s*/i, '').trim(), raw: out };
      }
    } catch {}
  }
  return null;
}

function checkModules(pythonCmd) {
  const modules = [
    { name: 'reportlab', feature: 'PDF export (make-pdf)', requiredFor: ['make-pdf'] },
    { name: 'pypdf', feature: 'PDF text read (pypdf)', requiredFor: ['read-file:pdf'] },
    { name: 'fitz', label: 'pymupdf (fitz)', feature: 'PDF text read (PyMuPDF)', requiredFor: ['read-file:pdf'] },
    { name: 'pdfplumber', feature: 'PDF text read fallback', requiredFor: ['read-file:pdf'] },
    { name: 'docx', label: 'python-docx', feature: 'DOCX read/export', requiredFor: ['read-file:docx', 'make-docx'] },
    { name: 'pptx', label: 'python-pptx', feature: 'PPTX read/export', requiredFor: ['read-file:pptx', 'make-pptx'] },
    { name: 'openpyxl', feature: 'XLSX read/export', requiredFor: ['read-file:xlsx', 'make-xlsx'] },
    { name: 'matplotlib', feature: 'Chart generation', requiredFor: ['make-chart'] },
    { name: 'numpy', feature: 'Chart/numeric support', requiredFor: ['make-chart'] },
    { name: 'PIL', label: 'Pillow', feature: 'Image helpers (optional)', requiredFor: ['image'] },
  ];
  const script = [
    "import importlib, json",
    "mods = " + JSON.stringify(modules.map(m => m.name)),
    "out = {}",
    "for m in mods:",
    "    try:",
    "        importlib.import_module(m)",
    "        out[m] = True",
    "    except Exception as e:",
    "        out[m] = False",
    "print(json.dumps(out))",
  ].join('\n');
  try {
    const r = spawnSync(pythonCmd, ['-c', script], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
    const line = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '{}';
    const map = JSON.parse(line);
    return modules.map(m => ({ ...m, available: !!map[m.name] }));
  } catch (e) {
    return modules.map(m => ({ ...m, available: false, error: 'probe failed' }));
  }
}

function buildHints(py, modules) {
  const hints = [];
  if (!py) {
    hints.push('Python tidak ditemukan. Install Python 3 dan pastikan command "python" ada di PATH.');
    return hints;
  }
  const missing = modules.filter(m => !m.available);
  if (!missing.length) return hints;
  const names = missing.map(m => m.label || m.name);
  // map pip package names
  const pipMap = { fitz: 'pymupdf', docx: 'python-docx', pptx: 'python-pptx', PIL: 'Pillow' };
  const pipNames = missing.map(m => pipMap[m.name] || m.name);
  hints.push('Module Python belum lengkap: ' + names.join(', ') + '.');
  hints.push('Install: ' + py.cmd + ' -m pip install ' + pipNames.join(' '));
  // feature-specific
  if (missing.some(m => m.name === 'reportlab')) hints.push('Tanpa reportlab, fitur buat PDF tidak akan jalan.');
  if (missing.some(m => ['docx','pptx','openpyxl'].includes(m.name))) hints.push('Tanpa python-docx/python-pptx/openpyxl, fitur baca/buat dokumen Office terbatas.');
  if (missing.some(m => ['matplotlib'].includes(m.name))) hints.push('Tanpa matplotlib, fitur chart/grafik tidak akan jalan.');
  return hints;
}

function computePythonCapabilities() {
  const py = probePython();
  const modules = py ? checkModules(py.cmd) : [];
  const missing = modules.filter(m => !m.available).map(m => m.name);
  return {
    ok: true,
    checkedAt: new Date().toISOString(),
    python: py ? { available: true, ...py } : { available: false, cmd: null, version: null },
    modules,
    missing,
    hints: buildHints(py, modules),
    summary: {
      pythonAvailable: !!py,
      totalModules: modules.length,
      availableModules: modules.filter(m => m.available).length,
      missingModules: missing.length,
    },
  };
}

function getPythonCapabilities({ force = false } = {}) {
  const now = Date.now();
  if (!force && cached && (now - cachedAt) < TTL_MS) return cached;
  const result = computePythonCapabilities();
  cached = result;
  cachedAt = now;
  return result;
}

function getPythonCapabilitiesCached() {
  const now = Date.now();
  if (cached && (now - cachedAt) < TTL_MS) return cached;
  if (cached) {
    // stale: return stale data but mark for refresh by caller
    return { ...cached, stale: true };
  }
  // return lightweight placeholder without blocking
  return {
    ok: true,
    checkedAt: null,
    python: { available: null, cmd: null, version: null },
    modules: [],
    missing: [],
    hints: [],
    summary: { pythonAvailable: null, totalModules: 0, availableModules: 0, missingModules: 0 },
    pending: true,
  };
}

function refreshPythonCapabilitiesAsync() {
  if (refreshPythonCapabilitiesAsync._running) return refreshPythonCapabilitiesAsync._promise;
  refreshPythonCapabilitiesAsync._running = true;
  refreshPythonCapabilitiesAsync._lastAttemptAt = Date.now();

  const scriptPath = path.join(os.tmpdir(), 'ria-capability-probe-' + process.pid + '.js');
  const probeCode = "try{const m=require(process.argv[2]);process.stdout.write(JSON.stringify(m.computePythonCapabilities()));}catch(e){process.stdout.write(JSON.stringify({ok:false,error:String(e&&e.message||e),stack:String(e&&e.stack||'')}));}";
  try { fs.writeFileSync(scriptPath, probeCode, 'utf8'); } catch {}

  refreshPythonCapabilitiesAsync._promise = new Promise((resolve) => {
    const child = spawn(process.execPath, [scriptPath, __filename], {
      cwd: path.dirname(__filename),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', RIA_CAPABILITY_PROBE_CHILD: '1' },
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; if (out.length > 2_000_000) out = out.slice(-2_000_000); });
    child.stderr.on('data', (d) => { err += d; if (err.length > 200_000) err = err.slice(-200_000); });

    const finish = (parsed, errorMsg) => {
      try { fs.unlinkSync(scriptPath); } catch {}
      refreshPythonCapabilitiesAsync._running = false;
      if (parsed && parsed.ok) {
        cached = parsed;
        cachedAt = Date.now();
        refreshPythonCapabilitiesAsync._lastError = null;
        resolve(cached);
        return;
      }
      const errText = errorMsg || (parsed && parsed.error) || (err || '').trim() || 'Probe gagal tanpa output.';
      refreshPythonCapabilitiesAsync._lastError = errText;
      if (!cached) {
        cached = {
          ok: false,
          checkedAt: new Date().toISOString(),
          python: { available: null, cmd: null, version: null },
          modules: [],
          missing: [],
          hints: ['Pemeriksaan kapabilitas Python gagal: ' + errText],
          summary: { pythonAvailable: null, totalModules: 0, availableModules: 0, missingModules: 0 },
          pending: false,
          error: errText,
        };
        cachedAt = Date.now();
      }
      resolve(cached);
    };

    child.on('close', (code) => {
      try {
        const raw = String(out || '').trim();
        const parsed = raw ? JSON.parse(raw) : null;
        if (!parsed) return finish(null, `Probe keluar tanpa output JSON (exit ${code}). ${err ? 'stderr: ' + err.trim().slice(0, 500) : ''}`.trim());
        return finish(parsed, null);
      } catch (e) {
        return finish(null, `Output probe tidak valid (exit ${code}): ${String(e && e.message || e)}. ${err ? 'stderr: ' + err.trim().slice(0, 500) : ''}`.trim());
      }
    });
    child.on('error', (e) => {
      finish(null, String(e && e.message || e));
    });
  });
  return refreshPythonCapabilitiesAsync._promise;
}

// Warm cache in background (non-blocking) so /api/capabilities doesn't stay pending.
// Guard: jangan jalan di child probe (hindari fork loop), dan jangan saat require dari probe script.
const _isCapabilityProbeChild = process.env.RIA_CAPABILITY_PROBE_CHILD === '1';
if (!_isCapabilityProbeChild) {
  try { refreshPythonCapabilitiesAsync().catch(() => {}); } catch {}
}

module.exports = { getPythonCapabilities, getPythonCapabilitiesCached, refreshPythonCapabilitiesAsync, computePythonCapabilities };
