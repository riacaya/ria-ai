const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { sendJson, readBody } = require('../services/http');
const { desktopAction } = require('../services/desktopAutomationService');
const { browserAction } = require('../services/browserAutomationService');

function createAutomationRoutes(deps) {
  const { getSettings, getWorkspaceDir } = deps;

  function ensureAllowed(res) {
    const settings = getSettings ? getSettings() : {};
    if (!(settings && settings.security && settings.security.allowDesktopAutomation === true)) {
      sendJson(res, 403, { ok: false, error: 'Automasi desktop & browser belum diaktifkan. Aktifkan "Izinkan automasi desktop & browser" di Pengaturan > Akses PC.' });
      return false;
    }
    return true;
  }

  return async function handleAutomationRoutes(req, res, pathname) {
    if (req.method === 'POST' && pathname === '/api/automation/desktop') {
      try {
        if (!ensureAllowed(res)) return true;
        const raw = await readBody(req, 2 * 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const workspaceDir = getWorkspaceDir ? getWorkspaceDir() : process.cwd();
        const result = await desktopAction(payload, { workspaceDir });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, err.statusCode || 500, { ok: false, error: err.message || 'Desktop automation gagal.', detail: err.detail || err.stderr || undefined });
      }
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/automation/browser/install') {
      try {
        if (!ensureAllowed(res)) return true;
        const cwd = path.resolve(__dirname, '..');
        const cmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
        const args = ['playwright', 'install', 'chromium'];
        const child = spawn(cmd, args, { cwd, windowsHide: true, env: { ...process.env } });
        let stdout = ''; let stderr = ''; let done = false;
        const timer = setTimeout(() => { if (done) return; done = true; try { child.kill('SIGKILL'); } catch {} sendJson(res, 504, { ok:false, error:'Install Playwright timeout.' }); }, 10 * 60 * 1000);
        child.stdout.on('data', d => { stdout += d.toString('utf8'); if (stdout.length > 200000) stdout = stdout.slice(-200000); });
        child.stderr.on('data', d => { stderr += d.toString('utf8'); if (stderr.length > 200000) stderr = stderr.slice(-200000); });
        child.on('error', err => { if (done) return; done = true; clearTimeout(timer); sendJson(res, 500, { ok:false, error: err.message, hint:'Pastikan Node/npm/npx tersedia.' }); });
        child.on('close', code => { if (done) return; done = true; clearTimeout(timer); sendJson(res, code === 0 ? 200 : 500, { ok: code === 0, exitCode: code, stdout: stdout.slice(-20000), stderr: stderr.slice(-20000), command: 'npx playwright install chromium', cwd }); });
      } catch (err) {
        sendJson(res, err.statusCode || 500, { ok: false, error: err.message || 'Gagal install Playwright.' });
      }
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/automation/browser') {
      try {
        if (!ensureAllowed(res)) return true;
        const raw = await readBody(req, 2 * 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const workspaceDir = getWorkspaceDir ? getWorkspaceDir() : process.cwd();
        const result = await browserAction(payload, { workspaceDir });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, err.statusCode || 500, { ok: false, error: err.message || 'Browser automation gagal.', detail: err.detail || err.stderr || undefined });
      }
      return true;
    }

    return false;
  };
}

module.exports = { createAutomationRoutes };
