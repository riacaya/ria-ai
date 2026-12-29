const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const os = require('os');
const { sendJson, readBody } = require('../services/http');

function createChatRoutes(deps) {
  const { loadConfig, ensureChatsDir, listChats, writeChat, readChat, chatFilePath, safeChatId, handleChat, handleStatus, CHATS_DIR, logEvent, getWorkspaceDir } = deps;

  function chatToMarkdown(chat) {
    const title = (chat && chat.title) ? String(chat.title) : 'Chat';
    const msgs = Array.isArray(chat && chat.messages) ? chat.messages : [];
    const lines = ['# ' + title, '', `- Chat ID: ${chat.id || ''}`, `- Dibuat: ${chat.createdAt || ''}`, `- Diperbarui: ${chat.updatedAt || ''}`, ''];
    for (const m of msgs) {
      const role = m && m.role ? String(m.role) : 'unknown';
      const who = role === 'user' ? 'User' : role === 'assistant' ? 'Assistant' : role;
      lines.push('## ' + who);
      lines.push('');
      let content = '';
      if (typeof (m && m.content) === 'string') content = m.content;
      else if (Array.isArray(m && m.content)) content = m.content.map(p => (p && p.type === 'text' ? p.text : (p && p.type ? `[${p.type}]` : ''))).filter(Boolean).join('\n');
      else content = JSON.stringify((m && m.content) || '', null, 2);
      lines.push(content || '');
      lines.push('');
    }
    return lines.join('\n');
  }

  function makeZipFromDir(sourceDir, zipPath) {
    if (process.platform !== 'win32') return { ok: false, error: 'ZIP otomatis saat ini didukung di Windows.' };
    const ps = [
      "$ErrorActionPreference = 'Stop'",
      `$src = ${JSON.stringify(sourceDir)}`,
      `$dst = ${JSON.stringify(zipPath)}`,
      "if (Test-Path -LiteralPath $dst) { Remove-Item -LiteralPath $dst -Force }",
      "Compress-Archive -Path (Join-Path $src '*') -DestinationPath $dst -Force"
    ].join('\n');
    const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 120000, maxBuffer: 2 * 1024 * 1024 });
    if (r.status !== 0) return { ok: false, error: String(r.stderr || r.stdout || 'Gagal membuat ZIP').slice(0, 2000) };
    return { ok: true, path: zipPath };
  }

  function buildBackupZip(extraFiles) {
    const tmpRoot = path.join(os.tmpdir(), 'ria-backup-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8));
    const srcDir = path.join(tmpRoot, 'ria-backup');
    fs.mkdirSync(srcDir, { recursive: true });

    const chatsOut = path.join(srcDir, 'chats');
    fs.mkdirSync(chatsOut, { recursive: true });
    ensureChatsDir();
    for (const f of fs.readdirSync(CHATS_DIR)) {
      const full = path.join(CHATS_DIR, f);
      try {
        const st = fs.statSync(full);
        if (st.isFile() && f.endsWith('.json')) fs.copyFileSync(full, path.join(chatsOut, f));
      } catch {}
    }

    const ts = path.join(CHATS_DIR, 'task-state');
    if (fs.existsSync(ts)) {
      const tsOut = path.join(srcDir, 'task-state');
      fs.mkdirSync(tsOut, { recursive: true });
      for (const f of fs.readdirSync(ts)) {
        if (f.endsWith('.json')) {
          try { fs.copyFileSync(path.join(ts, f), path.join(tsOut, f)); } catch {}
        }
      }
    }

    const manifest = {
      ok: true,
      exportedAt: new Date().toISOString(),
      app: 'RiaAI',
      includes: ['chats', 'task-state', ...(extraFiles && extraFiles['settings.json'] ? ['settings.json'] : [])],
      note: 'Backup berisi chat & task-state. Settings browser disertakan jika dikirim dari UI. API key tidak disertakan.'
    };
    fs.writeFileSync(path.join(srcDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

    if (extraFiles && typeof extraFiles === 'object') {
      for (const [name, value] of Object.entries(extraFiles)) {
        if (!/^[a-zA-Z0-9._-]+$/.test(name)) continue;
        try { fs.writeFileSync(path.join(srcDir, name), typeof value === 'string' ? value : JSON.stringify(value, null, 2), 'utf8'); } catch {}
      }
    }

    const zipPath = path.join(tmpRoot, 'ria-backup.zip');
    const zr = makeZipFromDir(srcDir, zipPath);
    if (!zr.ok || !fs.existsSync(zipPath)) {
      try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
      return { ok: false, error: zr.error || 'Gagal membuat backup ZIP.' };
    }
    const buf = fs.readFileSync(zipPath);
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
    return { ok: true, buf, filename: 'ria-backup-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.zip' };
  }

  return async function handleChatRoutes(req, res, pathname, url) {
    try {
      if (req.method === 'GET' && pathname === '/api/status') {
        handleStatus(req, res);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/chat') {
        await handleChat(req, res);
        return;
      }

      if ((req.method === 'GET' || req.method === 'POST') && pathname === '/api/backup.zip') {
        let extra = null;
        if (req.method === 'POST') {
          const raw = await readBody(req, 5 * 1024 * 1024).catch(() => '{}');
          const payload = JSON.parse(raw || '{}');
          if (payload && payload.settings && typeof payload.settings === 'object') {
            extra = { 'settings.json': payload.settings };
          }
        }
        const out = buildBackupZip(extra);
        if (!out.ok) { sendJson(res, 500, { error: out.error || 'Gagal membuat backup ZIP.' }); return; }
        res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${out.filename}"`, 'Content-Length': out.buf.length });
        res.end(out.buf);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/chats/export-pdf') {
        const raw = await readBody(req, 2 * 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const id = safeChatId(payload.chatId || payload.id);
        if (!id) { sendJson(res, 400, { error: 'chatId tidak valid.' }); return; }
        const chat = readChat(id);
        if (!chat) { sendJson(res, 404, { error: 'Chat tidak ditemukan.' }); return; }
        const { makePdf } = require('../services/runnerService');
        const workspaceDir = (typeof getWorkspaceDir === 'function') ? getWorkspaceDir() : process.cwd();
        const outDir = path.join(workspaceDir, 'exports');
        fs.mkdirSync(outDir, { recursive: true });
        const outPath = path.join(outDir, `chat-${id}.pdf`);
        const md = chatToMarkdown(chat);
        const result = await makePdf({ title: chat.title || ('Chat ' + id), content: md, outputPath: outPath, workspaceDir });
        sendJson(res, 200, { ok: true, ...result, chatId: id, format: 'pdf' });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/chats/export-md') {
        const raw = await readBody(req, 2 * 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const id = safeChatId(payload.chatId || payload.id);
        if (!id) { sendJson(res, 400, { error: 'chatId tidak valid.' }); return; }
        const chat = readChat(id);
        if (!chat) { sendJson(res, 404, { error: 'Chat tidak ditemukan.' }); return; }
        const md = chatToMarkdown(chat);
        const filename = `chat-${id}.md`;
        res.writeHead(200, {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-store',
        });
        res.end(md);
        return;
      }

      if (pathname === '/api/chats' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, chats: listChats() });
        return;
      }

      if (pathname === '/api/chats' && req.method === 'POST') {
        try {
          const raw = await readBody(req, 20 * 1024 * 1024);
          const payload = JSON.parse(raw || '{}');
          const saved = writeChat(payload && typeof payload === 'object' ? payload : {});
          // Jika chat disimpan dengan jawaban assistant terakhir (bukan progres), tandai plan selesai (best-effort).
          try {
            const msgs = Array.isArray(saved && saved.messages) ? saved.messages : [];
            const last = msgs.length ? msgs[msgs.length - 1] : null;
            const isProgress = !!(last && last.role === 'assistant' && (last.meta === 'progress' || /proses/i.test(String(last.meta || ''))));
            if (last && last.role === 'assistant' && !isProgress) {
              const { readState, setPlan } = require('../services/taskStateService');
              const st = readState(CHATS_DIR, saved.id);
              const plan = st && st.state && st.state.plan;
              if (plan && typeof plan === 'object' && String(plan.status || '').toLowerCase() !== 'completed') {
                const steps = Array.isArray(plan.steps) ? plan.steps.map(s => ({ ...(s||{}), status: (String((s||{}).status||'').toLowerCase() === 'skipped' ? 'skipped' : 'done') })) : plan.steps;
                setPlan(CHATS_DIR, saved.id, { ...plan, status: 'completed', steps, completedAt: new Date().toISOString() });
              }
            }
          } catch (_) {}
          sendJson(res, 200, { ok: true, chat: { id: saved.id, title: saved.title, updatedAt: saved.updatedAt, createdAt: saved.createdAt } });
        } catch (err) {
          sendJson(res, 400, { error: err.message || 'Gagal menyimpan chat.' });
        }
        return;
      }

      if (pathname === '/api/chats' && req.method === 'DELETE') {
        try {
          ensureChatsDir();
          const raw = await readBody(req, 64 * 1024).catch(() => '{}');
          let payload = {};
          try { payload = JSON.parse(raw || '{}'); } catch {}
          const confirm = String(payload.confirm || '').trim();
          if (confirm !== 'DELETE_ALL') {
            sendJson(res, 400, { error: 'Konfirmasi tidak valid. Kirim { "confirm": "DELETE_ALL" } untuk menghapus semua history.' });
            return;
          }
          const files = fs.readdirSync(CHATS_DIR).filter((f) => f.endsWith('.json'));
          const trashDir = path.join(CHATS_DIR, '.trash', new Date().toISOString().replace(/[:.]/g, '-'));
          fs.mkdirSync(trashDir, { recursive: true });
          let deleted = 0;
          for (const f of files) {
            try {
              fs.renameSync(path.join(CHATS_DIR, f), path.join(trashDir, f));
              deleted++;
            } catch {
              try { fs.unlinkSync(path.join(CHATS_DIR, f)); deleted++; } catch {}
            }
          }
          logEvent('chats.delete_all', { deleted, trashDir });
          sendJson(res, 200, { ok: true, deleted, trashDir });
        } catch (err) {
          sendJson(res, 400, { error: err.message || 'Gagal menghapus history.' });
        }
        return;
      }

      if (pathname.startsWith('/api/chats/')) {
        const rest = pathname.slice('/api/chats/'.length);
        const parts = rest.split('/').filter(Boolean);
        const id = safeChatId(parts[0]);
        if (!id) {
          sendJson(res, 400, { error: 'ID chat tidak valid.' });
          return;
        }

        if (req.method === 'GET' && parts[1] === 'export') {
          const chat = readChat(id);
          if (!chat) { sendJson(res, 404, { error: 'Chat tidak ditemukan.' }); return; }
          const fmt = String((url && url.searchParams && url.searchParams.get('format')) || 'md').toLowerCase();
          if (fmt === 'json') {
            const body = JSON.stringify(chat, null, 2);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="chat-${id}.json"` });
            res.end(body);
            return;
          }
          const md = chatToMarkdown(chat);
          res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': `attachment; filename="chat-${id}.md"` });
          res.end(md);
          return;
        }

        if (req.method === 'GET') {
          const chat = readChat(id);
          if (!chat) { sendJson(res, 404, { error: 'Chat tidak ditemukan.' }); return; }
          sendJson(res, 200, { ok: true, chat });
          return;
        }
        if (req.method === 'DELETE') {
          const file = chatFilePath(id);
          if (file && fs.existsSync(file)) fs.unlinkSync(file);
          sendJson(res, 200, { ok: true, id });
          return;
        }
        sendJson(res, 405, { error: 'Method not allowed' });
        return;
      }

      return false;
    } catch (err) {
      sendJson(res, err.statusCode || 500, { error: err.message || 'Chat route error.' });
      return true;
    }
  };
}

module.exports = { createChatRoutes };
