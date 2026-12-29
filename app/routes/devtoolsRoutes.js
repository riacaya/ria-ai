const path = require('path');
const { sendJson, readBody } = require('../services/http');
const { listSymbols, findDefinition, findReferences, validateFile, formatFile, getProjectMap, startShellSession, shellSessionList, shellSessionClose, shellSessionRun, runTaskPreset, verifyProject } = require('../services/devtoolsService');

function createDevtoolsRoutes(deps) {
  const { getSecurity, loadConfig, assertPathAllowed, getWorkspaceDir, logEvent } = deps;
  const ws = () => (typeof getWorkspaceDir === 'function' ? getWorkspaceDir() : process.cwd());
  const safe = (p, label='Path') => { const resolved = path.resolve(String(p||'').trim()); const sec = getSecurity(loadConfig()); assertPathAllowed(resolved, sec, label); return resolved; };
  const safeCwd = (payload) => safe((payload && payload.cwd) || ws(), 'CWD devtools');

  return async function handleDevtoolsRoutes(req, res, pathname) {
    try {
      if (req.method === 'POST' && pathname === '/api/dev/symbols') {
        const p = JSON.parse((await readBody(req, 256*1024)) || '{}');
        const root = safe(p.path || p.root || p.cwd || ws(), 'Path symbols');
        if (p.index === true || p.mode === 'index' || p.mode === 'build-index') {
          const { buildSymbolIndex } = require('../services/projectIndexService');
          return sendJson(res, 200, await buildSymbolIndex({ rootPath: root, query: p.query || '', maxFiles: p.maxFiles, maxDepth: p.maxDepth, timeBudgetMs: p.timeBudgetMs, save: !!p.save, baseDir: (deps && deps.BASE_DIR) || process.cwd() }));
        }
        if (p.mode === 'query-index') {
          const { querySymbolIndex } = require('../services/projectIndexService');
          return sendJson(res, 200, await querySymbolIndex((deps && deps.BASE_DIR) || process.cwd(), root, { query: p.query || '', limit: p.maxResults || p.limit, offset: p.offset }));
        }
        return sendJson(res, 200, await listSymbols({ rootPath: root, query: p.query || '', maxFiles: p.maxFiles, maxResults: p.maxResults, timeBudgetMs: p.timeBudgetMs }));
      }
      if (req.method === 'POST' && pathname === '/api/dev/definition') {
        const p = JSON.parse((await readBody(req, 256*1024)) || '{}');
        const root = safe(p.path || p.root || p.cwd || ws(), 'Path definition');
        return sendJson(res, 200, await findDefinition({ rootPath: root, symbol: p.symbol || p.name || p.query || '', maxFiles: p.maxFiles, maxResults: p.maxResults, timeBudgetMs: p.timeBudgetMs }));
      }
      if (req.method === 'POST' && pathname === '/api/dev/references') {
        const p = JSON.parse((await readBody(req, 256*1024)) || '{}');
        const root = safe(p.path || p.root || p.cwd || ws(), 'Path references');
        return sendJson(res, 200, await findReferences({ rootPath: root, symbol: p.symbol || p.name || p.query || '', maxFiles: p.maxFiles, maxResults: p.maxResults, timeBudgetMs: p.timeBudgetMs }));
      }
      if (req.method === 'POST' && pathname === '/api/dev/validate') {
        const p = JSON.parse((await readBody(req, 256*1024)) || '{}');
        const file = safe(p.path || p.filePath, 'Path validate');
        return sendJson(res, 200, await validateFile({ filePath: file }));
      }
      if (req.method === 'POST' && pathname === '/api/dev/format') {
        const p = JSON.parse((await readBody(req, 256*1024)) || '{}');
        const file = safe(p.path || p.filePath, 'Path format');
        return sendJson(res, 200, await formatFile({ filePath: file, write: p.write !== false }));
      }
      if (req.method === 'POST' && pathname === '/api/dev/project-map') {
        const p = JSON.parse((await readBody(req, 256*1024)) || '{}');
        const root = safe(p.path || p.root || p.cwd || ws(), 'Path project-map');
        return sendJson(res, 200, await getProjectMap({ rootPath: root, maxDepth: p.maxDepth, maxEntries: p.maxEntries }));
      }
      if (req.method === 'POST' && pathname === '/api/dev/run-task') {
        const p = JSON.parse((await readBody(req, 256*1024)) || '{}');
        const cwd = safeCwd(p);
        const r = runTaskPreset({ kind: p.kind || p.task || '', cwd, command: p.command || '', timeoutMs: p.timeoutMs });
        try { if (logEvent) logEvent('dev.run_task', { kind:p.kind, cwd, ok:!!r.ok, exitCode:r.exitCode }); } catch {}
        return sendJson(res, 200, r);
      }
      if (req.method === 'POST' && pathname === '/api/dev/verify') {
        const p = JSON.parse((await readBody(req, 256*1024)) || '{}');
        const cwd = safeCwd(p);
        const kinds = Array.isArray(p.kinds) ? p.kinds : (typeof p.kinds === 'string' ? p.kinds.split(',').map(s=>s.trim()).filter(Boolean) : undefined);
        const r = await verifyProject({ cwd, kinds, timeoutMs: p.timeoutMs, stopOnFail: !!p.stopOnFail });
        try { if (logEvent) logEvent('dev.verify', { cwd, ok:!!r.ok, passed:r.summary?.passed, failed:r.summary?.failed }); } catch {}
        return sendJson(res, 200, r);
      }
      if (req.method === 'POST' && pathname === '/api/dev/shell/start') {
        const p = JSON.parse((await readBody(req, 128*1024)) || '{}');
        const cwd = safeCwd(p);
        return sendJson(res, 200, startShellSession({ cwd, env: p.env }));
      }
      if (req.method === 'GET' && pathname === '/api/dev/shell/list') {
        return sendJson(res, 200, shellSessionList());
      }
      if (req.method === 'POST' && pathname === '/api/dev/shell/run') {
        const p = JSON.parse((await readBody(req, 512*1024)) || '{}');
        const sec = getSecurity(loadConfig());
        // command safety follows existing sandbox behavior via run_task philosophy; keep simple allow/deny at route level
        if (sec.sandbox && /rm\s+-rf|del\s+\/s|format\s+[a-z]:|shutdown|reboot|mkfs|diskpart/i.test(String(p.command||''))) {
          return sendJson(res, 403, { error: 'Command diblokir oleh sandbox.' });
        }
        const r = shellSessionRun({ sessionId: p.sessionId || p.id, command: p.command, timeoutMs: p.timeoutMs });
        try { if (logEvent) logEvent('dev.shell_run', { sessionId:r.sessionId, ok:!!r.ok, exitCode:r.exitCode }); } catch {}
        return sendJson(res, 200, r);
      }
      if (req.method === 'POST' && pathname === '/api/dev/shell/close') {
        const p = JSON.parse((await readBody(req, 64*1024)) || '{}');
        return sendJson(res, 200, shellSessionClose({ sessionId: p.sessionId || p.id }));
      }
    } catch (err) {
      return sendJson(res, err.statusCode || 400, { error: err.message || 'Devtools error', detail: err.detail });
    }
    return false;
  };
}

module.exports = { createDevtoolsRoutes };
