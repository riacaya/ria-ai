const { sendJson, readBody } = require('../services/http');
const path = require('path');
const { gitStatus, gitDiff, gitLog, gitBranch, gitCheckout, gitRestore, gitCommit, gitAdd, gitApplyPatch } = require('../services/gitService');

function createGitRoutes(deps) {
  const { getSecurity, loadConfig, assertPathAllowed, getWorkspaceDir, logEvent } = deps;
  const ws = () => (typeof getWorkspaceDir === 'function' ? getWorkspaceDir() : process.cwd());
  const safeCwd = (payload) => {
    const cwd = path.resolve(String((payload && payload.cwd) || ws()).trim() || ws());
    const sec = getSecurity(loadConfig());
    assertPathAllowed(cwd, sec, 'CWD git');
    return cwd;
  };
  const audit = (action, payload, result) => {
    try { if (logEvent) logEvent('git.' + action, { cwd: payload && payload.cwd, ok: !!(result && result.ok), exitCode: result && result.exitCode }); } catch {}
  };

  return async function handleGitRoutes(req, res, pathname) {
    if (!pathname.startsWith('/api/git/')) return false;

    if (req.method === 'POST' && pathname === '/api/git/status') {
      try { const payload = JSON.parse((await readBody(req, 64*1024)) || '{}'); const r = gitStatus({ cwd: safeCwd(payload) }); audit('status', payload, r); sendJson(res, 200, r); }
      catch (err) { sendJson(res, err.statusCode || 400, { error: err.message }); }
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/git/diff') {
      try { const payload = JSON.parse((await readBody(req, 128*1024)) || '{}'); const r = gitDiff({ cwd: safeCwd(payload), staged: !!payload.staged, pathspec: payload.path || payload.pathspec || '' }); audit('diff', payload, r); sendJson(res, 200, r); }
      catch (err) { sendJson(res, err.statusCode || 400, { error: err.message }); }
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/git/log') {
      try { const payload = JSON.parse((await readBody(req, 64*1024)) || '{}'); const r = gitLog({ cwd: safeCwd(payload), maxCount: payload.maxCount }); audit('log', payload, r); sendJson(res, 200, r); }
      catch (err) { sendJson(res, err.statusCode || 400, { error: err.message }); }
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/git/branch') {
      try { const payload = JSON.parse((await readBody(req, 64*1024)) || '{}'); const r = gitBranch({ cwd: safeCwd(payload) }); audit('branch', payload, r); sendJson(res, 200, r); }
      catch (err) { sendJson(res, err.statusCode || 400, { error: err.message }); }
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/git/checkout') {
      try { const payload = JSON.parse((await readBody(req, 128*1024)) || '{}'); const r = gitCheckout({ cwd: safeCwd(payload), branch: payload.branch, create: !!payload.create }); audit('checkout', payload, r); sendJson(res, 200, r); }
      catch (err) { sendJson(res, err.statusCode || 400, { error: err.message }); }
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/git/restore') {
      try { const payload = JSON.parse((await readBody(req, 128*1024)) || '{}'); const r = gitRestore({ cwd: safeCwd(payload), pathspec: payload.path || payload.pathspec, staged: !!payload.staged }); audit('restore', payload, r); sendJson(res, 200, r); }
      catch (err) { sendJson(res, err.statusCode || 400, { error: err.message }); }
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/git/commit') {
      try { const payload = JSON.parse((await readBody(req, 256*1024)) || '{}'); const r = gitCommit({ cwd: safeCwd(payload), message: payload.message, addAll: !!payload.addAll }); audit('commit', payload, r); sendJson(res, 200, r); }
      catch (err) { sendJson(res, err.statusCode || 400, { error: err.message }); }
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/git/add') {
      try { const payload = JSON.parse((await readBody(req, 256*1024)) || '{}'); const r = gitAdd({ cwd: safeCwd(payload), paths: payload.paths || payload.path || [] }); audit('add', payload, r); sendJson(res, 200, r); }
      catch (err) { sendJson(res, err.statusCode || 400, { error: err.message }); }
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/git/apply-patch') {
      try { const payload = JSON.parse((await readBody(req, 2*1024*1024)) || '{}'); const r = gitApplyPatch({ cwd: safeCwd(payload), patch: payload.patch, check: !!payload.check }); audit('apply_patch', payload, r); sendJson(res, 200, r); }
      catch (err) { sendJson(res, err.statusCode || 400, { error: err.message }); }
      return true;
    }

    sendJson(res, 404, { error: 'Git endpoint tidak ditemukan.' });
    return true;
  };
}

module.exports = { createGitRoutes };
