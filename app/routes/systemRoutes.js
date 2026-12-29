const fs = require('fs');
const path = require('path');
const os = require('os');
const { sendJson, readBody } = require('../services/http');
const { runPs1, startApp, getSystemInfo, listProcesses, killProcess, pickFolder } = require('../services/systemService');
const { mkdirp, deletePath, movePath, copyPath, appendFile } = require('../services/workspaceService');
const processService = require('../services/processService');
const { runCheck } = require('../services/diagnosticsService');
const { getPythonCapabilities, getPythonCapabilitiesCached, refreshPythonCapabilitiesAsync } = require('../services/capabilityService');
const { getAvailableModels } = require('../lib/config');
const { gitStatus, gitBranch } = require('../services/gitService');
const { cacheGet, cacheSet, dirSignature } = require('../services/scanService');
const { loadProjectIndex, saveProjectIndex, buildProjectIndex, queryProjectIndex, buildRepoMap } = require('../services/projectIndexService');
const { addMemory, listMemory } = require('../services/memoryService');

function createSystemRoutes(deps) {
  const { loadConfig, getSecurity, assertPathAllowed, getSettings, saveSettings, getWorkspaceDir, BASE_DIR } = deps;

  return async function handleSystemRoutes(req, res, pathname) {


    if (req.method === 'POST' && pathname === '/api/pick-folder') {
      try {
        const raw = await readBody(req, 64 * 1024);
        const payload = JSON.parse(raw || '{}');
        const result = await pickFolder({ initialDir: payload.initialDir || (getWorkspaceDir ? getWorkspaceDir() : '') });
        sendJson(res, 200, result);
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal membuka dialog folder.' }); }
      return;
    }
    if (req.method === 'GET' && pathname === '/api/health') {
      try {
        const cfg = loadConfig ? loadConfig() : null;
        const models = cfg ? getAvailableModels(cfg) : [];
        const py = typeof getPythonCapabilitiesCached === 'function' ? getPythonCapabilitiesCached() : null;
        const mem = process.memoryUsage();
        sendJson(res, 200, {
          ok: true,
          status: 'ok',
          time: new Date().toISOString(),
          uptimeSec: Math.round(process.uptime()),
          port: Number(process.env.PORT) || 3080,
          node: process.version,
          platform: process.platform,
          pid: process.pid,
          memory: { rss: mem.rss, heapUsed: mem.heapUsed, heapTotal: mem.heapTotal },
          config: {
            loaded: !!(cfg && (cfg.sourcePath || (cfg.keys && cfg.keys.length))),
            sourcePath: cfg && cfg.sourcePath ? cfg.sourcePath : null,
            hasApiKey: !!(cfg && Array.isArray(cfg.keys) && cfg.keys.some((k) => k && k.apiKey)),
            modelCount: models.length,
            defaultModel: cfg && cfg.defaultModel ? cfg.defaultModel : null,
          },
          python: py ? { available: !!py.available, version: py.version || null } : { available: null },
          workspaceDir: getWorkspaceDir ? getWorkspaceDir() : null,
          disk: (() => {
            try {
              const base = getWorkspaceDir ? getWorkspaceDir() : process.cwd();
              const stat = fs.statfsSync ? fs.statfsSync(base) : null;
              if (!stat) return null;
              return { path: base, freeBytes: stat.bavail * stat.bsize, totalBytes: stat.blocks * stat.bsize };
            } catch { return null; }
          })(),
        });
      } catch (err) {
        sendJson(res, 500, { ok: false, status: 'error', error: err.message || String(err) });
      }
      return;
    }

    if (req.method === 'GET' && pathname === '/api/settings') {
      try {
        const settings = getSettings();
        sendJson(res, 200, { ok: true, settings });
      } catch (err) { sendJson(res, 500, { error: err.message }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/settings') {
      try {
        const raw = await readBody(req, 256 * 1024);
        const payload = JSON.parse(raw || '{}');
        const current = getSettings();
        const next = { ...current, security: { ...(current.security || {}) }, ui: { ...(current.ui || {}) } };
        if (payload.security && typeof payload.security === 'object') {
          if (typeof payload.security.sandbox === 'boolean') next.security.sandbox = payload.security.sandbox;
          if (typeof payload.security.fullAccess === 'boolean') next.security.fullAccess = payload.security.fullAccess;
          if (typeof payload.security.allowAdminActions === 'boolean') next.security.allowAdminActions = payload.security.allowAdminActions;
          if (typeof payload.security.allowDesktopAutomation === 'boolean') next.security.allowDesktopAutomation = payload.security.allowDesktopAutomation;
          if (Array.isArray(payload.security.allowedRoots)) next.security.allowedRoots = payload.security.allowedRoots;
        }
        if (typeof payload.workspaceDir === 'string' && payload.workspaceDir.trim()) next.workspaceDir = payload.workspaceDir.trim();
        if (payload.ui && typeof payload.ui === 'object' && !Array.isArray(payload.ui)) {
          // merge UI prefs (last-write wins per key)
          next.ui = { ...(current.ui || {}), ...payload.ui };
        }
        if (next.security.fullAccess === true) next.security.sandbox = false;
        const saved = saveSettings(next);
        sendJson(res, 200, { ok: true, settings: saved });
      } catch (err) { sendJson(res, 400, { error: err.message || 'Gagal menyimpan settings.' }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/workspace/select') {
      try {
        const raw = await readBody(req, 64 * 1024);
        const payload = JSON.parse(raw || '{}');
        const target = path.resolve(String(payload.path || '').trim());
        if (!target) { sendJson(res, 400, { error: 'Path kosong.' }); return; }
        fs.mkdirSync(target, { recursive: true });
        const current = getSettings();
        const saved = saveSettings({ ...current, workspaceDir: target });
        sendJson(res, 200, { ok: true, workspaceDir: saved.workspaceDir, settings: saved });
      } catch (err) { sendJson(res, 400, { error: err.message || 'Gagal memilih workspace.' }); }
      return;
    }
    if (req.method === 'GET' && pathname === '/api/logs') {
      try {
        const url = new URL(req.url, 'http://localhost');
        const tail = Math.max(20, Math.min(2000, Number(url.searchParams.get('tail') || 200) || 200));
        const logDir = path.join(process.cwd(), 'logs');
        const logFile = path.join(logDir, 'app-debug.log');
        let content = '';
        let size = 0;
        let mtime = null;
        if (fs.existsSync(logFile)) {
          const st = fs.statSync(logFile);
          size = st.size;
          mtime = st.mtimeMs;
          const maxRead = 512 * 1024;
          const start = Math.max(0, size - maxRead);
          const fd = fs.openSync(logFile, 'r');
          try {
            const buf = Buffer.alloc(size - start);
            fs.readSync(fd, buf, 0, buf.length, start);
            content = buf.toString('utf8');
          } finally { fs.closeSync(fd); }
          const lines = content.split(/\r?\n/);
          if (start > 0 && lines.length) lines.shift();
          content = lines.filter((l, i) => !(i === lines.length - 1 && l === '')).slice(-tail).join('\n');
        }
        sendJson(res, 200, { ok: true, file: 'logs/app-debug.log', size, mtime, tail, content });
      } catch (err) { sendJson(res, 500, { error: err.message || 'Gagal membaca log.' }); }
      return;
    }

    if (req.method === 'GET' && pathname === '/api/system-info') {
      try { sendJson(res, 200, getSystemInfo()); } catch (err) { sendJson(res, 500, { error: err.message }); }
      return;
    }

    if (req.method === 'GET' && (pathname === '/api/diagnostics' || pathname === '/api/capabilities')) {
      try {
        let python = getPythonCapabilitiesCached();
        if (python && (python.pending || python.stale)) {
          // try to refresh in background; for first-time callers, wait briefly by computing if cache missing
          // but avoid blocking event loop: use async refresh and return pending quickly
          refreshPythonCapabilitiesAsync().catch(() => {});
        }
        const py = (python && typeof python === 'object') ? python : { pending: true, summary: {}, hints: [], missing: [] };
        sendJson(res, 200, {
          ok: true,
          python: py,
          hints: py.hints || [],
          missing: py.missing || [],
          summary: py.summary || {},
        });
      } catch (err) { sendJson(res, 500, { error: err.message || 'Gagal memeriksa kapabilitas.' }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/run-ps1') {
      try {
        const raw = await readBody(req, 2 * 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const sec = getSecurity(loadConfig());
        const cwd = path.resolve((payload.cwd && String(payload.cwd).trim()) ? String(payload.cwd).trim() : process.cwd());
        assertPathAllowed(cwd, sec, 'CWD');
        const elevated = payload.elevated === true;
        if (elevated) {
          const settings = getSettings ? getSettings() : {};
          if (!(settings && settings.security && settings.security.allowAdminActions === true)) {
            sendJson(res, 403, { error: 'Mode Administrator diminta, tapi izin "Allow Admin Actions" belum diaktifkan di Pengaturan.' });
            return;
          }
        }
        const result = await runPs1({ script: payload.script, scriptPath: payload.scriptPath, cwd, timeoutMs: payload.timeoutMs, elevated });
        sendJson(res, 200, result);
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal menjalankan PowerShell.' }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/start-app') {
      try {
        const raw = await readBody(req, 256 * 1024);
        const payload = JSON.parse(raw || '{}');
        const cwd = path.resolve((payload.cwd && String(payload.cwd).trim()) ? String(payload.cwd).trim() : process.cwd());
        const result = startApp({ command: payload.command, args: payload.args, cwd, shell: payload.shell });
        sendJson(res, 200, result);
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal menjalankan aplikasi.' }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/list-processes') {
      try {
        const raw = await readBody(req, 64 * 1024);
        const payload = JSON.parse(raw || '{}');
        sendJson(res, 200, listProcesses({ filter: payload.filter }));
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal mengambil proses.' }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/kill-process') {
      try {
        const raw = await readBody(req, 64 * 1024);
        const payload = JSON.parse(raw || '{}');
        sendJson(res, 200, killProcess({ pid: payload.pid, force: payload.force }));
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal menghentikan proses.' }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/mkdir') {
      try {
        const raw = await readBody(req, 64 * 1024);
        const payload = JSON.parse(raw || '{}');
        const target = path.resolve(String(payload.path || '').trim());
        const sec = getSecurity(loadConfig());
        assertPathAllowed(target, sec, 'Path mkdir');
        sendJson(res, 200, mkdirp({ inputPath: target }));
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal membuat folder.' }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/delete-path') {
      try {
        const raw = await readBody(req, 64 * 1024);
        const payload = JSON.parse(raw || '{}');
        const target = path.resolve(String(payload.path || '').trim());
        const sec = getSecurity(loadConfig());
        assertPathAllowed(target, sec, 'Path delete');
        sendJson(res, 200, deletePath({ inputPath: target, recursive: payload.recursive }));
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal menghapus path.' }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/move-path') {
      try {
        const raw = await readBody(req, 128 * 1024);
        const payload = JSON.parse(raw || '{}');
        const from = path.resolve(String(payload.from || '').trim());
        const to = path.resolve(String(payload.to || '').trim());
        const sec = getSecurity(loadConfig());
        assertPathAllowed(from, sec, 'Path sumber'); assertPathAllowed(to, sec, 'Path tujuan');
        sendJson(res, 200, movePath({ from, to }));
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal memindahkan path.' }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/copy-path') {
      try {
        const raw = await readBody(req, 128 * 1024);
        const payload = JSON.parse(raw || '{}');
        const from = path.resolve(String(payload.from || '').trim());
        const to = path.resolve(String(payload.to || '').trim());
        const sec = getSecurity(loadConfig());
        assertPathAllowed(from, sec, 'Path sumber'); assertPathAllowed(to, sec, 'Path tujuan');
        sendJson(res, 200, copyPath({ from, to, recursive: payload.recursive }));
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal menyalin path.' }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/append-file') {
      try {
        const raw = await readBody(req, 2 * 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const target = path.resolve(String(payload.path || '').trim());
        const sec = getSecurity(loadConfig());
        assertPathAllowed(target, sec, 'Path append');
        sendJson(res, 200, appendFile({ inputPath: target, content: payload.content }));
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal append file.' }); }
      return;
    }

    if (req.method === 'GET' && pathname === '/api/project-index') {
      try {
        const ws = (getWorkspaceDir ? getWorkspaceDir() : process.cwd());
        const reqUrl = new URL(req.url, 'http://localhost');
        const root = path.resolve(String(reqUrl.searchParams.get('path') || ws));
        const sec = getSecurity(loadConfig());
        assertPathAllowed(root, sec, 'Path project-index');
        const idx = await loadProjectIndex(BASE_DIR || process.cwd(), root);
        const q = String(reqUrl.searchParams.get('q') || reqUrl.searchParams.get('query') || '').trim();
        const ext = String(reqUrl.searchParams.get('ext') || '').trim();
        const limit = reqUrl.searchParams.get('limit');
        const offset = reqUrl.searchParams.get('offset');
        if (q || ext || limit || offset) {
          return sendJson(res, 200, { ok: true, root, result: queryProjectIndex(idx || { files: [] }, { query: q, ext, limit, offset }) });
        }
        sendJson(res, 200, { ok: true, root, index: idx });
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal membaca index.' }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/project-index') {
      try {
        const raw = await readBody(req, 128 * 1024).catch(() => '{}');
        const payload = JSON.parse(raw || '{}');
        const ws = (getWorkspaceDir ? getWorkspaceDir() : process.cwd());
        const root = path.resolve(String(payload.path || payload.cwd || ws));
        const sec = getSecurity(loadConfig());
        assertPathAllowed(root, sec, 'Path project-index');
        const built = await buildProjectIndex({ rootPath: root, maxFiles: payload.maxFiles, maxDepth: payload.maxDepth, timeBudgetMs: payload.timeBudgetMs, incremental: payload.incremental !== false, baseDir: BASE_DIR || process.cwd() });
        const saved = await saveProjectIndex(BASE_DIR || process.cwd(), root, built);
        sendJson(res, 200, { ok: true, root, ...built, saved });
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal membangun index.' }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/repo-map') {
      try {
        const raw = await readBody(req, 128 * 1024).catch(() => '{}');
        const payload = JSON.parse(raw || '{}');
        const ws = (getWorkspaceDir ? getWorkspaceDir() : process.cwd());
        const root = path.resolve(String(payload.path || payload.cwd || ws));
        const sec = getSecurity(loadConfig());
        assertPathAllowed(root, sec, 'Path repo-map');
        const map = await buildRepoMap({ rootPath: root, maxFiles: payload.maxFiles, maxDepth: payload.maxDepth, timeBudgetMs: payload.timeBudgetMs, baseDir: BASE_DIR || process.cwd() });
        sendJson(res, 200, map);
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal membuat repo map.' }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/project-context') {
      try {
        const raw = await readBody(req, 128 * 1024).catch(() => '{}');
        const payload = JSON.parse(raw || '{}');
        const ws = (getWorkspaceDir ? getWorkspaceDir() : process.cwd());
        const cwd = path.resolve(String(payload.cwd || ws).trim() || ws);
        const sec = getSecurity(loadConfig());
        assertPathAllowed(cwd, sec, 'CWD project-context');
        const maxFiles = Math.min(Math.max(Number(payload.maxFiles) || 120, 20), 300);
        const maxDepth = Math.min(Math.max(Number(payload.maxDepth) || 3, 1), 6);
        const timeBudgetMs = Math.min(Math.max(Number(payload.timeBudgetMs) || 6000, 1000), 20000);
        const startedAt = Date.now();

        const sig = await dirSignature(cwd);
        const cacheKey = `project-context:${cwd}:${maxFiles}:${maxDepth}:${sig}`;
        const cached = cacheGet(cacheKey);
        if (cached) { sendJson(res, 200, { ...cached, cached: true }); return; }

        const result = { ok: true, cwd, exists: false, isDir: false, tree: [], keyFiles: [], scripts: {}, packageManager: null, readmePreview: '', git: null, partial: false, elapsedMs: 0 };
        let st;
        try { st = await fs.promises.stat(cwd); result.exists = true; } catch {
          sendJson(res, 404, { error: 'Folder tidak ditemukan: ' + cwd }); return;
        }
        if (!st.isDirectory()) { sendJson(res, 400, { error: 'Bukan folder: ' + cwd }); return; }
        result.isDir = true;

        // tree (shallow, async, budgeted) via shared walker
        const { walkWorkspace } = require('../services/walker');
        const w = await walkWorkspace({ rootPath: cwd, maxDepth, maxFiles, timeBudgetMs, includeDirs: true });
        const tree = w.items.map(it => it.rel + (it.type === 'dir' ? '/' : ''));
        if (w.truncated) result.partial = true;
        result.tree = tree;

        // key files
        const candidates = ['README.md','readme.md','package.json','pyproject.toml','requirements.txt','go.mod','Cargo.toml','pom.xml','build.gradle','composer.json','tsconfig.json','vite.config.ts','vite.config.js','next.config.js','next.config.mjs'];
        for (const name of candidates) {
          const p = path.join(cwd, name);
          try {
            const fst = await fs.promises.stat(p);
            if (!fst.isFile()) continue;
            const maxRead = name.toLowerCase() === 'readme.md' ? 4000 : 6000;
            const buf = await fs.promises.readFile(p);
            const preview = buf.toString('utf8').slice(0, maxRead);
            result.keyFiles.push({ name, path: p, preview });
            if (name === 'package.json') {
              try {
                const pkg = JSON.parse(preview);
                result.scripts = pkg.scripts || {};
                const has = async (f) => { try { await fs.promises.access(path.join(cwd, f)); return true; } catch { return false; } };
                result.packageManager = (await has('pnpm-lock.yaml')) ? 'pnpm' : (await has('yarn.lock')) ? 'yarn' : (await has('package-lock.json')) ? 'npm' : null;
              } catch {}
            }
            if (name.toLowerCase() === 'readme.md') result.readmePreview = preview.slice(0, 4000);
          } catch {}
        }

        // suggested checks/commands
        const suggestedChecks = [];
        const scripts = result.scripts || {};
        const pm = result.packageManager || ((await fs.promises.access(path.join(cwd,'package-lock.json')).then(()=>true).catch(()=>false)) ? 'npm' : 'npm');
        const runPm = (cmd) => pm === 'pnpm' ? `pnpm ${cmd}` : pm === 'yarn' ? `yarn ${cmd}` : `npm run ${cmd}`;
        if (scripts.lint) suggestedChecks.push({ kind:'lint', command: runPm('lint'), reason:'package.json scripts.lint' });
        if (scripts.test) suggestedChecks.push({ kind:'test', command: runPm('test'), reason:'package.json scripts.test' });
        if (scripts.build) suggestedChecks.push({ kind:'build', command: runPm('build'), reason:'package.json scripts.build' });
        if (scripts.typecheck) suggestedChecks.push({ kind:'check', command: runPm('typecheck'), reason:'package.json scripts.typecheck' });
        if (scripts.check && !scripts.lint) suggestedChecks.push({ kind:'check', command: runPm('check'), reason:'package.json scripts.check' });
        if (!suggestedChecks.length) {
          const exists = async (f) => { try { await fs.promises.access(path.join(cwd, f)); return true; } catch { return false; } };
          if ((await exists('pytest.ini')) || (await exists('pyproject.toml'))) suggestedChecks.push({ kind:'test', command:'python -m pytest -q', reason:'python project detected' });
          if (await exists('go.mod')) suggestedChecks.push({ kind:'test', command:'go test ./...', reason:'go.mod detected' });
        }
        result.suggestedChecks = suggestedChecks;

        // git
        try {
          const stt = gitStatus({ cwd });
          const br = gitBranch({ cwd });
          result.git = { isRepo: true, branch: br.current || '', status: String(stt.stdout || '').slice(0, 4000) };
        } catch {
          result.git = { isRepo: false };
        }

        result.elapsedMs = Date.now() - startedAt;
        cacheSet(cacheKey, result);
        sendJson(res, 200, result);
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal membuat project context.' }); }
      return;
    }

    // --- Diagnostics / structured checks ---
    if (req.method === 'POST' && pathname === '/api/checks/run') {
      try {
        const raw = await readBody(req, 256 * 1024);
        const payload = JSON.parse(raw || '{}');
        const ws = (getWorkspaceDir ? getWorkspaceDir() : process.cwd());
        const cwd = path.resolve(String(payload.cwd || ws).trim() || ws);
        const sec = getSecurity(loadConfig());
        assertPathAllowed(cwd, sec, 'CWD checks');
        const command = String(payload.command || '').trim();
        if (!command) { sendJson(res, 400, { error: 'Command kosong.' }); return; }
        if (sec.sandbox && deps.isDangerousCommand && deps.isDangerousCommand(command)) { sendJson(res, 403, { error: 'Command diblokir oleh sandbox.' }); return; }
        const result = await runCheck({ kind: payload.kind || 'check', command, cwd, timeoutMs: payload.timeoutMs || 120000 });
        sendJson(res, 200, result);
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal menjalankan check.' }); }
      return;
    }

    // --- Process runs (live output) ---
    if (req.method === 'GET' && pathname === '/api/runs') {
      sendJson(res, 200, { ok: true, runs: processService.listRuns() });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/runs/python') {
      try {
        const raw = await readBody(req, 2 * 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const code = typeof payload.code === 'string' ? payload.code : '';
        const ws = (getWorkspaceDir ? getWorkspaceDir() : (payload.cwd || process.cwd()));
        const sec = getSecurity(loadConfig());
        const cwd = path.resolve(String(payload.cwd || ws).trim() || ws);
        assertPathAllowed(cwd, sec, 'CWD');
        const run = processService.startPythonRun({ code, cwd, timeoutMs: payload.timeoutMs });
        sendJson(res, 200, run);
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal menjalankan Python.' }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/runs/cmd') {
      try {
        const raw = await readBody(req, 256 * 1024);
        const payload = JSON.parse(raw || '{}');
        const command = typeof payload.command === 'string' ? payload.command : '';
        const ws = (getWorkspaceDir ? getWorkspaceDir() : process.cwd());
        const cwd = path.resolve(String(payload.cwd || ws).trim() || ws);
        const sec = getSecurity(loadConfig());
        assertPathAllowed(cwd, sec, 'CWD');
        if (sec.sandbox && deps.isDangerousCommand && deps.isDangerousCommand(command)) { sendJson(res, 403, { error: 'Command diblokir oleh sandbox.' }); return; }
        const elevated = payload.elevated === true;
        if (elevated) {
          const settings = getSettings ? getSettings() : {};
          if (!(settings && settings.security && settings.security.allowAdminActions === true)) {
            sendJson(res, 403, { error: 'Mode Administrator diminta, tapi izin "Allow Admin Actions" belum diaktifkan di Pengaturan.' });
            return;
          }
        }
        const run = processService.startCmdRun({ command, cwd, timeoutMs: payload.timeoutMs, shell: payload.shell, elevated });
        sendJson(res, 200, run);
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal menjalankan command.' }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/runs/ps1') {
      try {
        const raw = await readBody(req, 2 * 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const ws = (getWorkspaceDir ? getWorkspaceDir() : process.cwd());
        const cwd = path.resolve(String(payload.cwd || ws).trim() || ws);
        const sec = getSecurity(loadConfig());
        assertPathAllowed(cwd, sec, 'CWD');
        const elevated = payload.elevated === true;
        if (elevated) {
          const settings = getSettings ? getSettings() : {};
          if (!(settings && settings.security && settings.security.allowAdminActions === true)) {
            sendJson(res, 403, { error: 'Mode Administrator diminta, tapi izin "Allow Admin Actions" belum diaktifkan di Pengaturan.' });
            return;
          }
        }
        const run = processService.startPs1Run({ script: payload.script, scriptPath: payload.scriptPath, cwd, timeoutMs: payload.timeoutMs, elevated });
        sendJson(res, 200, run);
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal menjalankan PowerShell.' }); }
      return;
    }

    if (pathname.startsWith('/api/runs/')) {
      const rest = pathname.slice('/api/runs/'.length);
      const parts = rest.split('/').filter(Boolean);
      const id = parts[0] || '';
      const action = parts[1] || '';
      if (!id) { sendJson(res, 400, { error: 'Run ID kosong.' }); return; }
      if (req.method === 'GET' && !action) {
        const run = processService.getRun(id);
        if (!run) { sendJson(res, 404, { error: 'Run tidak ditemukan.' }); return; }
        sendJson(res, 200, run);
        return;
      }
      if (req.method === 'GET' && action === 'stream') {
        try { processService.streamRun(id, res); } catch (err) { sendJson(res, err.statusCode || 404, { error: err.message }); }
        return;
      }
      if (req.method === 'POST' && action === 'cancel') {
        try { const run = processService.cancelRun(id); sendJson(res, 200, run); } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message }); }
        return;
      }
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }


    if (req.method === 'GET' && pathname === '/api/memory') {
      try {
        const reqUrl = new URL(req.url, 'http://localhost');
        const q = String(reqUrl.searchParams.get('q') || '');
        const project = String(reqUrl.searchParams.get('project') || '');
        const limit = reqUrl.searchParams.get('limit');
        return sendJson(res, 200, await listMemory(BASE_DIR || process.cwd(), { q, project, limit }));
      } catch (err) { return sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal membaca memory.' }); }
    }

    if (req.method === 'POST' && pathname === '/api/memory') {
      try {
        const raw = await readBody(req, 256 * 1024).catch(() => '{}');
        const payload = JSON.parse(raw || '{}');
        return sendJson(res, 200, await addMemory(BASE_DIR || process.cwd(), payload || {}));
      } catch (err) { return sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal menyimpan memory.' }); }
    }

    if (req.method === 'POST' && pathname === '/api/maintenance/clean') {
      try {
        const raw = await readBody(req, 64 * 1024).catch(() => '{}');
        const payload = JSON.parse(raw || '{}');
        const targets = Array.isArray(payload.targets) && payload.targets.length ? payload.targets : ['trash','task-state'];
        const chatsDir = (deps && deps.CHATS_DIR) ? deps.CHATS_DIR : path.join(BASE_DIR || process.cwd(), '..', 'data', 'chats');
        const result = { ok: true, cleaned: [], errors: [] };
        const rmContents = (dir) => {
          let files = 0, dirs = 0, bytes = 0;
          if (!fs.existsSync(dir)) return { dir, files, dirs, bytes, missing: true };
          for (const name of fs.readdirSync(dir)) {
            const full = path.join(dir, name);
            try {
              const st = fs.lstatSync(full);
              if (st.isDirectory()) { dirs++; try { bytes += 0; } catch {} fs.rmSync(full, { recursive: true, force: true }); }
              else { files++; bytes += Number(st.size || 0); fs.rmSync(full, { force: true }); }
            } catch (e) { result.errors.push({ path: full, error: e.message || String(e) }); }
          }
          return { dir, files, dirs, bytes, missing: false };
        };
        if (targets.includes('trash')) result.cleaned.push({ target: 'trash', ...rmContents(path.join(chatsDir, '.trash')) });
        if (targets.includes('task-state')) result.cleaned.push({ target: 'task-state', ...rmContents(path.join(chatsDir, 'task-state')) });
        try { if (deps && typeof deps.logEvent === 'function') deps.logEvent('maintenance.clean', { targets, cleaned: result.cleaned, errors: result.errors.length }); } catch {}
        return sendJson(res, 200, result);
      } catch (err) {
        return sendJson(res, err.statusCode || 500, { error: err.message || 'Gagal membersihkan.' });
      }
    }
    return false;
  };
}

module.exports = { createSystemRoutes };


