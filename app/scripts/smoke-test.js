/**
 * Smoke test untuk Ria AI (tanpa dependency eksternal).
 * Jalankan saat server sudah aktif:
 *   node scripts/smoke-test.js
 *
 * Env opsional:
 *   BASE_URL=http://localhost:3080
 */

const fs = require('fs');
const path = require('path');

function resolveBaseUrl() {
  if (process.env.BASE_URL) return String(process.env.BASE_URL).replace(/\/+$/, '');
  try {
    const portFile = path.join(__dirname, '..', 'RiaAI.port');
    if (fs.existsSync(portFile)) {
      const port = String(fs.readFileSync(portFile, 'utf8')).trim();
      if (/^\d+$/.test(port)) return `http://localhost:${port}`;
    }
  } catch {}
  return 'http://localhost:3080';
}

const BASE_URL = resolveBaseUrl();

async function req(path, options = {}) {
  const res = await fetch(BASE_URL + path, options);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { res, text, json, headers: res.headers };
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function main() {
  const results = [];
  const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    const icon = ok ? 'PASS' : 'FAIL';
    console.log(`[${icon}] ${name}${detail ? ' - ' + detail : ''}`);
  };
  const skip = (name, detail = '') => {
    results.push({ name, ok: true, skipped: true, detail });
    console.log(`[SKIP] ${name}${detail ? ' - ' + detail : ''}`);
  };

  let tmpDir = '';
  try {
    // --- basic / static ---
    const home = await req('/');
    check('GET / returns 200', home.res.status === 200, `status=${home.res.status}`);
    check('GET / contains login page', /login/i.test(home.text), 'title/login marker');

    const chat = await req('/chat.html');
    check('GET /chat.html returns 200', chat.res.status === 200, `status=${chat.res.status}`);
    check('GET /chat.html references chat.js module', /src="chat(\.main|\.legacy)?\.js"/.test(chat.text), 'modular script');
    check('GET /chat.html references chat.css', /chat\.css/.test(chat.text), 'modular css');

    // --- status / config / diagnostics ---
    const status = await req('/api/status');
    check('GET /api/status returns 200', status.res.status === 200, `status=${status.res.status}`);
    check('GET /api/status ok=true', !!(status.json && status.json.ok === true), `ok=${status.json && status.json.ok}`);
    check('GET /api/status has models array', !!(status.json && Array.isArray(status.json.models)), `models=${status.json && status.json.models && status.json.models.length}`);
    const py = status.json && status.json.python;
    const pyAvailable = !!(
      (py && typeof py === 'object' && typeof py.available === 'boolean' && py.available) ||
      (py && py.python && typeof py.python.available === 'boolean' && py.python.available) ||
      (py && py.summary && py.summary.pythonAvailable === true) ||
      (status.json && status.json.diagnostics && status.json.diagnostics.pythonAvailable === true)
    );
    const pyMissing = (py && Array.isArray(py.missing)) ? py.missing.length
      : (status.json && status.json.diagnostics && Array.isArray(status.json.diagnostics.missingPythonModules)) ? status.json.diagnostics.missingPythonModules.length
      : '?';
    check('GET /api/status has python capability field', !!(py && typeof py === 'object' && (
      typeof py.available === 'boolean' ||
      (py.python && typeof py.python.available === 'boolean') ||
      (py.summary && typeof py.summary.pythonAvailable === 'boolean')
    )), `available=${pyAvailable} missing=${pyMissing}`);

    const diag = await req('/api/diagnostics');
    check('GET /api/diagnostics returns 200', diag.res.status === 200 && !!(diag.json && diag.json.ok), `status=${diag.res.status}`);
    check('GET /api/diagnostics has python summary', !!(diag.json && diag.json.python && diag.json.python.summary), `missing=${diag.json && diag.json.missing && diag.json.missing.length}`);

    // --- chat endpoint validation (no real model call) ---
    const badChat = await req('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad json' });
    check('POST /api/chat invalid JSON is rejected', badChat.res.status === 400, `status=${badChat.res.status}`);

    const emptyChat = await req('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [] }) });
    check('POST /api/chat empty messages is rejected', emptyChat.res.status === 400, `status=${emptyChat.res.status}`);

    // --- chats safety ---
    const del = await req('/api/chats', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    check('DELETE /api/chats without confirm is rejected', del.res.status === 400, `status=${del.res.status}`);
    check('DELETE /api/chats without confirm returns error', !!(del.json && del.json.error), del.json && del.json.error);

    // --- workspace RW ---
    const ws = await req('/api/workspace');
    check('GET /api/workspace returns 200', ws.res.status === 200 && !!(ws.json && ws.json.workspaceDir), `workspaceDir=${ws.json && ws.json.workspaceDir}`);
    const wsDir = (ws.json && ws.json.workspaceDir) || '';
    tmpDir = wsDir ? (wsDir.replace(/[\\/]+$/, '') + '/_smoke_tmp_' + Date.now().toString(36)) : '';

    if (tmpDir) {
      const write = await req('/api/write-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: tmpDir + '/hello.txt', content: 'hello smoke' }) });
      check('POST /api/write-file creates file', write.res.status === 200 && !!(write.json && write.json.ok), `status=${write.res.status}`);

      const read = await req('/api/read-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: tmpDir + '/hello.txt' }) });
      check('POST /api/read-file reads content', read.res.status === 200 && read.json && read.json.content === 'hello smoke', `content=${read.json && read.json.content}`);

      const append = await req('/api/append-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: tmpDir + '/hello.txt', content: '!' }) });
      check('POST /api/append-file appends', append.res.status === 200 && !!(append.json && append.json.ok), `status=${append.res.status}`);

      const read2 = await req('/api/read-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: tmpDir + '/hello.txt' }) });
      check('POST /api/read-file sees appended content', read2.res.status === 200 && read2.json && read2.json.content === 'hello smoke!', `content=${read2.json && read2.json.content}`);

      const edit = await req('/api/edit-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: tmpDir + '/hello.txt', oldText: 'smoke!', newText: 'ria!' }) });
      check('POST /api/edit-file replaces text', edit.res.status === 200 && !!(edit.json && edit.json.ok), `status=${edit.res.status}`);

      const read3 = await req('/api/read-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: tmpDir + '/hello.txt' }) });
      check('POST /api/edit-file persisted', read3.res.status === 200 && read3.json && read3.json.content === 'hello ria!', `content=${read3.json && read3.json.content}`);

      const list = await req('/api/list-dir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: tmpDir }) });
      check('POST /api/list-dir lists file', list.res.status === 200 && Array.isArray(list.json && list.json.items) && list.json.items.some(i => i.name === 'hello.txt'), `items=${list.json && list.json.items && list.json.items.length}`);

      const search = await req('/api/search-files', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: tmpDir, query: 'hello' }) });
      check('POST /api/search-files finds file', search.res.status === 200 && Array.isArray(search.json && search.json.results) && search.json.results.length >= 1, `results=${search.json && search.json.results && search.json.results.length}`);
    } else {
      skip('workspace RW tests', 'workspaceDir not available');
    }

    // --- run/stream ---
    const run = await req('/api/runs/cmd', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command: 'echo RIA_SMOKE_OK', timeoutMs: 15000 }) });
    check('POST /api/runs/cmd starts run', run.res.status === 200 && !!(run.json && run.json.id), `id=${run.json && run.json.id} status=${run.json && run.json.status}`);

    if (run.json && run.json.id) {
      const runId = run.json.id;
      // poll
      let snap = run.json;
      for (let i = 0; i < 20; i++) {
        if (snap.status !== 'running') break;
        await sleep(300);
        const r = await req('/api/runs/' + encodeURIComponent(runId));
        if (r.json) snap = r.json;
      }
      check('GET /api/runs/:id reaches terminal status', snap.status && snap.status !== 'running', `status=${snap.status}`);
      check('run output contains marker', (snap.stdout || snap.output || '').includes('RIA_SMOKE_OK'), `exit=${snap.exitCode}`);

      // stream endpoint (SSE) - just verify headers and an initial event
      const sseRes = await fetch(BASE_URL + '/api/runs/' + encodeURIComponent(runId) + '/stream');
      const sseCT = (sseRes.headers.get('content-type') || '').toLowerCase();
      const sseText = await sseRes.text();
      check('GET /api/runs/:id/stream returns SSE', sseRes.status === 200 && sseCT.includes('text/event-stream'), `content-type=${sseCT}`);
      check('GET /api/runs/:id/stream contains snapshot event', /event: (snapshot|done)/.test(sseText), 'event present');
    } else {
      skip('run polling/stream tests', 'run did not start');
    }

    // --- sandbox / safety ---
    const settings = await req('/api/settings');
    const sandboxOn = !!(settings.json && settings.json.settings && settings.json.settings.security && settings.json.settings.security.sandbox && !settings.json.settings.security.fullAccess);
    if (sandboxOn) {
      const badCmd = await req('/api/run-cmd', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command: 'shutdown /s -t 0' }) });
      check('sandbox blocks dangerous command', badCmd.res.status === 403, `status=${badCmd.res.status}`);
    } else {
      skip('sandbox blocks dangerous command', 'sandbox/fullAccess mode is not strict');
    }

    // path traversal-ish outside workspace should be blocked when sandbox on (write attempt)
    if (sandboxOn) {
      const outside = await req('/api/write-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: 'C:\\Windows\\ria_smoke_should_not_write.txt', content: 'nope' }) });
      check('sandbox blocks write outside allowed roots', outside.res.status === 403, `status=${outside.res.status}`);
    } else {
      skip('sandbox blocks write outside allowed roots', 'sandbox/fullAccess mode is not strict');
    }

    // --- basic validation ---
    const rf = await req('/api/read-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    check('POST /api/read-file without path is rejected', rf.res.status === 400, `status=${rf.res.status}`);

  } catch (err) {
    check('smoke test execution', false, err && err.stack ? err.stack.split('\n')[0] : (err.message || String(err)));
  } finally {
    // cleanup temp dir
    try {
      if (tmpDir) {
        await req('/api/delete-path', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: tmpDir, recursive: true }) });
        console.log('[CLEANUP] removed ' + tmpDir);
      }
    } catch {}
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}

main();
