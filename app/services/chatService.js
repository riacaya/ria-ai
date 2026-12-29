const { sendJson, readBody } = require('./http');
const { buildWebContext } = require('./web');
const { getAvailableModels, resolveKeyForModel } = require('../lib/config');
const { getPythonCapabilities, getPythonCapabilitiesCached, refreshPythonCapabilitiesAsync } = require('./capabilityService');
const { defaultLogger } = require('../lib/logger');
const log = defaultLogger;

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const PORT = Number(process.env.PORT) || 3080;

async function fetchWithTimeout(url, options = {}, timeoutMs = 120000, externalSignal) {
  const ms = Math.min(Math.max(Number(timeoutMs) || 120000, 1000), 300000);
  const controller = new AbortController();
  const onAbort = () => {
    try { controller.abort(externalSignal?.reason || new Error('Request aborted')); } catch { try { controller.abort(); } catch {} }
  };
  if (externalSignal) {
    if (externalSignal.aborted) onAbort();
    else externalSignal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => {
    try { controller.abort(new Error('Request timeout')); } catch { try { controller.abort(); } catch {} }
  }, ms);
  try {
    return await fetch(url, { ...(options || {}), signal: controller.signal });
  } finally {
    clearTimeout(timer);
    try { externalSignal?.removeEventListener?.('abort', onAbort); } catch {}
  }
}

/** Port efektif request (server bisa fallback ke port lain selain 3080). */
function portOf(req) {
  try {
    const host = String((req && req.headers && req.headers.host) || '');
    const m = host.match(/:(\d+)$/);
    if (m) return Number(m[1]);
    const addr = req && req.socket && req.socket.localPort;
    if (addr) return addr;
  } catch {}
  return PORT;
}

function createChatHandlers({ loadConfig, localApiToken }) {
  async function handleChat(req, res) {
    const cfg = loadConfig();
    if (cfg.error) {
      sendJson(res, 500, { error: `Gagal membaca config API: ${cfg.error}` });
      return;
    }
  
    const hasKey = cfg.keys.some((k) => Boolean(k.apiKey));
    if (!hasKey) {
      sendJson(res, 500, {
        error: `API key tidak ditemukan. Pastikan file ada di: ${cfg.sourcePath || '(API/api.json atau API/openrouter_api_key.txt)'}`,
      });
      return;
    }
  
    let payload;
    let rawBody = '';
    try {
      rawBody = await readBody(req, 15 * 1024 * 1024);
      const cleaned = String(rawBody || '').replace(/^\uFEFF/, '').trim();
      payload = JSON.parse(cleaned || '{}');
    } catch (err) {
      const isTooLarge = err && err.message === 'Payload terlalu besar';
      const msg = isTooLarge
        ? 'Payload terlalu besar (maks 15MB).'
        : 'Body JSON tidak valid.';
      try { console.error(JSON.stringify({ ts: new Date().toISOString(), event: 'chat.bad_json', error: err && err.message, bodyLength: (rawBody || '').length, bodyHead: String(rawBody || '').slice(0, 120) })); } catch {}
      sendJson(res, 400, { error: msg });
      return;
    }
  
    const messages = Array.isArray(payload.messages) ? payload.messages : null;
    if (!messages || messages.length === 0) {
      sendJson(res, 400, { error: 'Field "messages" wajib diisi.' });
      return;
    }

    const reqAbort = new AbortController();
    const onReqClose = () => {
      if (!res.writableEnded) {
        try { reqAbort.abort(new Error('Client disconnected')); } catch { try { reqAbort.abort(); } catch {} }
      }
    };
    req.on('aborted', onReqClose);
    res.on('close', onReqClose);
  
    const cleanMessages = messages
      .filter((m) => m && typeof m === 'object')
      .map((m) => {
        const role = typeof m.role === 'string' ? m.role : 'user';
        const content = m.content;
        const out = { role };
  
        if (typeof content === 'string') {
          out.content = content;
        } else if (Array.isArray(content)) {
          const parts = content
            .filter((p) => p && typeof p === 'object')
            .map((p) => {
              if (p.type === 'text') {
                return { type: 'text', text: typeof p.text === 'string' ? p.text : String(p.text ?? '') };
              }
              if (p.type === 'image_url') {
                const url = typeof p.image_url === 'string'
                  ? p.image_url
                  : (p.image_url && typeof p.image_url.url === 'string' ? p.image_url.url : '');
                if (!url) return null;
                return { type: 'image_url', image_url: { url } };
              }
              if (p.type === 'input_audio') {
                const ia = p.input_audio && typeof p.input_audio === 'object' ? p.input_audio : null;
                const data = ia && typeof ia.data === 'string' ? ia.data : '';
                const format = ia && typeof ia.format === 'string' ? ia.format : '';
                if (!data || !format) return null;
                return { type: 'input_audio', input_audio: { data, format } };
              }
              if (p.type === 'file') {
                const f = p.file && typeof p.file === 'object' ? p.file : null;
                const filename = f && typeof f.filename === 'string' ? f.filename : 'file';
                const fileData = f && (typeof f.file_data === 'string' ? f.file_data : (typeof f.fileData === 'string' ? f.fileData : ''));
                if (!fileData) return null;
                return { type: 'file', file: { filename, file_data: fileData } };
              }
              return null;
            })
            .filter(Boolean);
          out.content = parts;
        } else if (content == null && Array.isArray(m.tool_calls)) {
          out.content = null;
        } else {
          out.content = String(content ?? '');
        }
  
        // Preserve tool-calling fields for native agent loop
        if (Array.isArray(m.tool_calls)) out.tool_calls = normalizeToolCallsForHistory(m.tool_calls, `msg_${Math.random().toString(36).slice(2,8)}`);
        if (typeof m.tool_call_id === 'string') out.tool_call_id = m.tool_call_id;
        if (typeof m.name === 'string' && role === 'tool') out.name = m.name;
        return out;
      })
      .filter((m) => {
        if (m.role === 'tool') return typeof m.tool_call_id === 'string' && m.tool_call_id.trim().length > 0;
        if (Array.isArray(m.tool_calls)) return true;
        if (typeof m.content === 'string') return m.content.trim().length > 0;
        if (Array.isArray(m.content)) return m.content.length > 0;
        return false;
      });
  
    if (cleanMessages.length === 0) {
      sendJson(res, 400, { error: 'Pesan tidak boleh kosong.' });
      return;
    }
  
    const rawModel = typeof payload.model === 'string' && payload.model.trim()
      ? payload.model.trim()
      : cfg.defaultModel;
    const resolved = resolveKeyForModel(cfg, rawModel);
    const keyEntry = resolved && resolved.keyEntry;
    const model = (resolved && resolved.model) || (rawModel.includes('||') ? rawModel.split('||', 2)[0].trim() : rawModel);
    if (!keyEntry || !keyEntry.apiKey) {
      sendJson(res, 500, { error: 'Tidak ada API key yang cocok untuk model ini.' });
      return;
    }
  
    try { log.info('chat.request', { model: payload.model || cfg.defaultModel, stream: payload.stream === true, web: payload.web === true, mode: payload.mode || payload.profile || payload.tokenMode || 'hemat', messages: Array.isArray(payload.messages)?payload.messages.length:0, tools: Array.isArray(payload.tools)?payload.tools.length:0, lastUserChars: (()=>{ const ms=Array.isArray(payload.messages)?payload.messages:[]; for(let i=ms.length-1;i>=0;i--){ const m=ms[i]; if(m&&m.role==='user') return String(typeof m.content==='string'?m.content:JSON.stringify(m.content||'')).length; } return 0; })() }); } catch {}
    const wantStream = payload.stream === true;
  
    function sse(event, data) {
      try {
        res.write(`event: ${event}\n`);
        res.write(`data: ${JSON.stringify(data)}\n\n`);
      } catch {}
    }
  
    if (wantStream) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
    }
  
    let finalMessages = cleanMessages;
    let webSources = null;
    if (payload.web === true) {
      const lastUser = [...cleanMessages].reverse().find((m) => m.role === 'user');
      const query = lastUser && typeof lastUser.content === 'string'
        ? lastUser.content
        : (lastUser && Array.isArray(lastUser.content) ? (lastUser.content.find(p => p.type === 'text')?.text || '') : '');
      if (query && query.trim()) {
        try {
          const web = await buildWebContext(query.trim(), (p) => { if (wantStream) sse('progress', p); });
          webSources = web.results;
          finalMessages = [
            { role: 'system', content: web.context },
            ...cleanMessages,
          ];
        } catch (err) {
          webSources = [{ title: 'Search error', url: '', snippet: err.message }];
          if (wantStream) sse('progress', { type: 'error', message: 'Pencarian web gagal: ' + err.message });
        }
      }
    }
  
    const mode = String(payload.mode || payload.profile || payload.tokenMode || 'hemat').toLowerCase();
    const isComplex = ['kompleks','complex','coding','analisis','analysis'].includes(mode);
    const maxTokens = Number.isFinite(payload.max_tokens)
      ? Math.min(Math.max(Math.floor(payload.max_tokens), 1), 8192)
      : (isComplex ? 3200 : 1600);

    function compactText(s, maxChars) {
      const t = String(s || '');
      if (t.length <= maxChars) return t;
      return t.slice(0, maxChars) + '\n[...dipotong untuk hemat token...]';
    }

    function normalizeToolCallsForHistory(toolCalls, fallbackPrefix = 'toolcall') {
      if (!Array.isArray(toolCalls)) return undefined;
      return toolCalls.map((tc, i) => {
        if (!tc || typeof tc !== 'object') return tc;
        const fn = (tc.function && typeof tc.function === 'object') ? { ...tc.function } : { name: '', arguments: '{}' };
        let args = typeof fn.arguments === 'string' ? fn.arguments : JSON.stringify(fn.arguments ?? {});
        try { JSON.parse(args); } catch { args = '{}'; }
        const id = (typeof tc.id === 'string' && tc.id.trim()) ? tc.id : `${fallbackPrefix}_${i}`;
        const name = typeof fn.name === 'string' ? fn.name : '';
        return { ...tc, id, type: tc.type || 'function', function: { ...fn, name, arguments: args } };
      });
    }

    function repairToolCallPairs(msgs) {
      const arr = Array.isArray(msgs) ? msgs.filter(m => m && typeof m === 'object') : [];
      const out = [];
      for (let i = 0; i < arr.length; i++) {
        const m = arr[i];
        if (m.role === 'assistant' && Array.isArray(m.tool_calls) && m.tool_calls.length) {
          const normalizedCalls = normalizeToolCallsForHistory(m.tool_calls, `hist_${i}`);
          const ids = new Set(normalizedCalls.map(tc => tc && tc.id).filter(Boolean));
          const group = [];
          let j = i + 1;
          while (j < arr.length && arr[j] && arr[j].role === 'tool') {
            group.push(arr[j]);
            j++;
          }
          const matchedIds = new Set(group.map(g => g.tool_call_id).filter(id => ids.has(id)));
          const allMatched = normalizedCalls.length > 0 && normalizedCalls.every(tc => matchedIds.has(tc.id));
          if (allMatched) {
            // keep only tool messages that belong to this assistant tool_call batch, in order
            out.push({ ...m, tool_calls: normalizedCalls, content: (m.content == null ? null : m.content) });
            for (const tc of normalizedCalls) {
              const found = group.find(g => g.tool_call_id === tc.id);
              if (found) out.push(found);
            }
            // keep any extra tool messages that are not part of this group? skip to avoid orphan/dup
            i = j - 1;
            continue;
          }
          // incomplete/broken group: drop assistant tool_calls and its adjacent tool results
          i = j - 1;
          continue;
        }
        if (m.role === 'tool') {
          // orphan tool message without a valid preceding assistant tool_calls group
          continue;
        }
        out.push(m);
      }
      return out;
    }

    function compactMessagesForModel(msgs, opts = {}) {
      const maxMessages = Number(opts.maxMessages) || 18;
      const maxContentChars = Number(opts.maxContentChars) || 6000;
      const maxToolChars = Number(opts.maxToolChars) || 2500;
      const arr = Array.isArray(msgs) ? msgs : [];
      const system = [];
      const nonSystem = [];
      for (const m of arr) {
        if (!m || typeof m !== 'object') continue;
        if (m.role === 'system') system.push(m);
        else nonSystem.push(m);
      }

      // Keep last messages, then repair cut boundaries so tool_call pairs stay valid.
      let tail = nonSystem.slice(-maxMessages);
      tail = repairToolCallPairs(tail);

      // If trimming removed everything useful, keep a minimal safe tail from repaired full history.
      if (!tail.length && nonSystem.length) {
        tail = repairToolCallPairs(nonSystem).slice(-Math.min(maxMessages, 12));
      }

      const lastUserMax = Number(opts.lastUserMaxChars) || (maxContentChars >= 12000 ? 20000 : 12000);
      const out = [...system, ...tail].map((m, idx, all) => {
        const isLastUser = m.role === 'user' && idx === all.length - 1;
        const copy = { ...m };
        if (typeof copy.content === 'string') {
          const limit = isLastUser ? lastUserMax : (copy.role === 'tool' ? maxToolChars : maxContentChars);
          copy.content = compactText(copy.content, limit);
        } else if (Array.isArray(copy.content)) {
          // keep images/files; trim long text parts
          copy.content = copy.content.map((p) => {
            if (!p || typeof p !== 'object') return p;
            if (p.type === 'text' && typeof p.text === 'string') {
              return { ...p, text: compactText(p.text, isLastUser ? Math.min(lastUserMax, 16000) : Math.min(maxContentChars, 6000)) };
            }
            return p;
          });
        }
        // Jangan korup JSON argumen tool_call. Kalau terlalu besar, ringkas aman via parse ulang.
        if (Array.isArray(copy.tool_calls)) {
          copy.tool_calls = copy.tool_calls.map((tc) => {
            if (!tc || typeof tc !== 'object') return tc;
            const fn = tc.function && typeof tc.function === 'object' ? { ...tc.function } : null;
            const maxArgChars = Number(opts.maxToolArgChars) || 4000;
            if (fn && typeof fn.arguments === 'string' && fn.arguments.length > maxArgChars) {
              try {
                const obj = JSON.parse(fn.arguments);
                for (const k of Object.keys(obj || {})) {
                  if (typeof obj[k] === 'string' && obj[k].length > 1200) obj[k] = obj[k].slice(0, 1200) + '...[dipotong]';
                }
                fn.arguments = JSON.stringify(obj);
              } catch {
                fn.arguments = '{}';
              }
            }
            return fn ? { ...tc, function: fn } : tc;
          });
        }
        return copy;
      });

      // Hard cap total chars to avoid token blowup
      const maxTotalChars = Number(opts.maxTotalChars) || 28000;
      let total = 0;
      for (const m of out) total += typeof m.content === 'string' ? m.content.length : JSON.stringify(m.content || '').length;
      if (total > maxTotalChars) {
        const sys = out.filter(m => m.role === 'system');
        let rest = repairToolCallPairs(out.filter(m => m.role !== 'system'));
        while (rest.length > 4) {
          let t = 0; for (const m of sys) t += typeof m.content === 'string' ? m.content.length : JSON.stringify(m.content || '').length;
          for (const m of rest) t += typeof m.content === 'string' ? m.content.length : JSON.stringify(m.content || '').length;
          if (t <= maxTotalChars) break;
          rest.shift();
          rest = repairToolCallPairs(rest);
        }
        return [...sys, ...rest];
      }
      return repairToolCallPairs(out);
    }
  
    const baseSystem = {
      role: 'system',
      content: 'Kamu adalah asisten AI Ria AI. Jawab dalam bahasa Indonesia secara jelas, akurat, ringkas tapi lengkap. Jangan mengarang fakta; jika belum pasti, katakan. Jika pakai file/web/tool, sebutkan sumber/file. Bedakan fakta dan asumsi. Jika diminta buat PDF/laporan, langsung buat dengan tool yang ada dan format rapi (Judul, Ringkasan Eksekutif, Poin Kunci, Pembahasan, Kesimpulan/Rekomendasi) kecuali diminta lain.',
    };
    const hasBase = finalMessages.some((m) => m && m.role === 'system' && String(m.content || '').includes('Kamu adalah asisten AI Ria AI.'));
    const messagesForModel = compactMessagesForModel(hasBase ? finalMessages : [baseSystem, ...finalMessages], isComplex ? {
      // Standar analisa/koding kompleks: budget sangat longgar tapi tetap ada batas.
      maxMessages: payload.web ? 30 : 60,
      maxContentChars: payload.web ? 12000 : 20000,
      maxToolChars: payload.web ? 8000 : 12000,
      maxToolArgChars: 12000,
      lastUserMaxChars: 24000,
      maxTotalChars: payload.web ? 80000 : 120000,
    } : {
      maxMessages: payload.web ? 12 : 18,
      maxContentChars: payload.web ? 4500 : 6000,
      maxToolChars: 2200,
      maxTotalChars: payload.web ? 22000 : 28000,
    });

    const requestBody = {
      model,
      messages: messagesForModel,
      temperature: typeof payload.temperature === 'number' ? payload.temperature : (payload.web === true ? 0.2 : 0.3),
      max_tokens: maxTokens,
      stream: wantStream,
    };
    if (Array.isArray(payload.tools) && payload.tools.length) requestBody.tools = payload.tools;
    if (payload.tool_choice) requestBody.tool_choice = payload.tool_choice;
  
    const baseUrl = keyEntry.baseUrl || OPENROUTER_URL;
  
    try {
      const doCall = async (body) => {
        const up = await fetchWithTimeout(baseUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${keyEntry.apiKey}`,
            'HTTP-Referer': `http://localhost:${PORT}`,
            'X-Title': 'Ria AI Chatroom',
          },
          body: JSON.stringify(body),
        }, 120000, reqAbort.signal);
        const text = await up.text();
        let data;
        try { data = JSON.parse(text); } catch { data = null; }
        return { up, text, data };
      };

      if (!wantStream) {
        let { up: up1, text: text1, data } = await doCall(requestBody);
        if (!data) {
          sendJson(res, 502, { error: 'Respons dari provider/model API bukan JSON.', detail: String(text1 || '').slice(0, 500) });
          return;
        }
        if (!up1.ok) {
          const rawMessage = data?.error?.message || data?.message || 'Permintaan ke model API gagal.';
          let message = rawMessage;
          if (up1.status === 402) {
            message = `Payment required / quota billing habis (402). ${rawMessage} Cek saldo/quota API key provider atau ganti model.`;
          } else if (up1.status === 401) {
            message = `Akses API ditolak (401). ${rawMessage} Cek API key.`;
          } else if (up1.status === 429) {
            message = `Rate limit / quota sementara (429). ${rawMessage} Coba lagi atau ganti model.`;
          }
          sendJson(res, up1.status, { error: message, detail: data?.error || data, status: up1.status, model: data?.model || model });
          return;
        }

        const parseChoice = (d) => {
          const choice = d?.choices?.[0];
          const msg = choice?.message;
          let reply = '';
          if (typeof msg?.content === 'string') reply = msg.content;
          else if (Array.isArray(msg?.content)) reply = msg.content.map((part) => (typeof part === 'string' ? part : (part && typeof part.text === 'string' ? part.text : ''))).join('');
          else if (msg?.content != null) reply = String(msg.content);
          if (!reply && typeof choice?.text === 'string') reply = choice.text;
          if (!reply && typeof msg?.reasoning === 'string') reply = msg.reasoning;
          const toolCalls = Array.isArray(msg?.tool_calls) ? msg.tool_calls : null;
          return { choice, msg, reply, toolCalls };
        };

        const hasBrokenToolArgs = (toolCalls) => {
          if (!Array.isArray(toolCalls) || !toolCalls.length) return false;
          return toolCalls.some((tc) => {
            const args = tc && tc.function ? tc.function.arguments : undefined;
            if (typeof args !== 'string') return false;
            try { JSON.parse(args || '{}'); return false; } catch { return true; }
          });
        };

        let parsed = parseChoice(data);
        const normalizeParsedToolCalls = () => {
          if (Array.isArray(parsed.toolCalls)) {
            parsed.toolCalls = normalizeToolCallsForHistory(parsed.toolCalls, `call_${Date.now().toString(36)}`);
          }
          if (parsed.msg && Array.isArray(parsed.msg.tool_calls)) {
            parsed.msg.tool_calls = normalizeToolCallsForHistory(parsed.msg.tool_calls, `call_${Date.now().toString(36)}`);
          }
        };
        normalizeParsedToolCalls();
        if (!parsed.reply && typeof parsed.msg?.refusal === 'string') {
          sendJson(res, 502, { error: `Model menolak permintaan: ${parsed.msg.refusal}`, model: data?.model || model });
          return;
        }

        const shouldRetryLength = () => {
          const finish = parsed.choice?.finish_reason ? String(parsed.choice.finish_reason) : '';
          if (finish !== 'length') return false;
          if (!parsed.toolCalls || !parsed.toolCalls.length) return true;
          // Tool call ada tapi argumen JSON terpotong -> retry
          return hasBrokenToolArgs(parsed.toolCalls);
        };

        if (((!parsed.reply || !parsed.reply.trim()) && !parsed.toolCalls) || shouldRetryLength()) {
          const finish = parsed.choice?.finish_reason ? String(parsed.choice.finish_reason) : '';
          if (finish === 'length') {
            const retryMessages = [...requestBody.messages, { role: 'user', content: 'Respons sebelumnya terpotong (finish_reason:length). Jika memanggil tool, buat argumen singkat/padat dan pecah pekerjaan jadi beberapa langkah. Jangan menulis penjelasan panjang. Lanjutkan sekarang.' }];
            const retryBody = { ...requestBody, messages: retryMessages, max_tokens: Math.min(8192, Math.max(Number(requestBody.max_tokens) || 2048, 4096)) };
            const retried = await doCall(retryBody);
            if (retried.data && retried.up.ok) {
              data = retried.data;
              parsed = parseChoice(data);
              normalizeParsedToolCalls();
            }
          }
        }

        // Retry sekali lagi jika masih kosong / tool args masih rusak
        if (((!parsed.reply || !parsed.reply.trim()) && !parsed.toolCalls) || (String(parsed.choice?.finish_reason || '') === 'length' && hasBrokenToolArgs(parsed.toolCalls))) {
          const finish = parsed.choice?.finish_reason ? String(parsed.choice.finish_reason) : '';
          if (finish === 'length') {
            const retryMessages = [...requestBody.messages, { role: 'user', content: 'Respons terpotong lagi. Panggil SATU tool saja dengan argumen paling minimal (pecah konten besar jadi langkah kecil). Jangan tulis teks panjang.' }];
            const retryBody = { ...requestBody, messages: retryMessages, max_tokens: 8192 };
            const retried = await doCall(retryBody);
            if (retried.data && retried.up.ok) {
              data = retried.data;
              parsed = parseChoice(data);
              normalizeParsedToolCalls();
            }
          }
        }

        if ((!parsed.reply || !parsed.reply.trim()) && !parsed.toolCalls) {
          const finish = parsed.choice?.finish_reason ? ` (finish_reason: ${parsed.choice.finish_reason})` : '';
          sendJson(res, 502, {
            error: `Respons AI kosong${finish}. Model: ${data?.model || model}. Coba ulang / naikkan max_tokens / ganti model.`,
            model: data?.model || model,
          });
          return;
        }

        if (String(parsed.choice?.finish_reason || '') === 'length' && hasBrokenToolArgs(parsed.toolCalls)) {
          sendJson(res, 502, {
            error: `Respons tool_call terpotong (finish_reason: length). Model: ${data?.model || model}. Coba lagi dengan argumen tool lebih kecil / pecah langkah.`,
            model: data?.model || model,
          });
          return;
        }

        try { log.info('chat.response', { model: data?.model || model, finish_reason: parsed.choice?.finish_reason || null, replyChars: String(parsed.reply||'').length, toolCalls: Array.isArray(parsed.toolCalls)?parsed.toolCalls.length:0, toolNames: Array.isArray(parsed.toolCalls)?parsed.toolCalls.map(tc=>tc?.function?.name||tc?.name).filter(Boolean).slice(0,10):[] }); } catch {}
        sendJson(res, 200, {
          reply: parsed.reply || '',
          model: data?.model || model,
          usage: data?.usage || null,
          sources: webSources,
          tool_calls: parsed.toolCalls,
          raw_message: parsed.toolCalls ? parsed.msg : undefined,
        });
        return;
      }
  
      // STREAM mode
      const upstream = await fetchWithTimeout(baseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${keyEntry.apiKey}`,
          'HTTP-Referer': `http://localhost:${PORT}`,
          'X-Title': 'Ria AI Chatroom',
        },
        body: JSON.stringify(requestBody),
      }, 180000, reqAbort.signal);
      const ct = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!upstream.ok || !ct.includes('text/event-stream')) {
        const text = await upstream.text();
        let data = null;
        try { data = JSON.parse(text); } catch {}
        const rawMessage = data?.error?.message || data?.message || (upstream.ok ? 'Upstream tidak mengirim stream SSE.' : 'Permintaan ke model API gagal.');
        const errCode = String((data && data.error && (data.error.code || data.error.type)) || data?.code || data?.type || '').trim();
        const errCodeLabel = errCode ? ` [${errCode}]` : '';
        let message = rawMessage;
        if (upstream.status === 402) {
          message = `Payment required / quota billing habis (402)${errCodeLabel}. ${rawMessage} Cek saldo/quota API key provider atau ganti model.`;
        } else if (upstream.status === 401) {
          message = `Akses API ditolak (401)${errCodeLabel}. ${rawMessage} Cek API key.`;
        } else if (upstream.status === 403) {
          const hint = /ip_blocked|access_denied|forbidden/i.test(errCode + ' ' + rawMessage)
            ? 'Kemungkinan IP/lokasi diblokir provider, key tidak diizinkan untuk endpoint ini, atau akses model dibatasi.'
            : 'Cek izin API key/model/endpoint.';
          message = `Akses ditolak provider (403)${errCodeLabel}. ${rawMessage} ${hint}`;
        } else if (upstream.status === 429) {
          message = `Rate limit / quota sementara (429)${errCodeLabel}. ${rawMessage} Coba lagi atau ganti model.`;
        } else if (upstream.status >= 500) {
          message = `Error provider (${upstream.status})${errCodeLabel}. ${rawMessage} Coba lagi atau ganti model.`;
        } else if (!upstream.ok) {
          message = `Permintaan ke model API gagal (${upstream.status})${errCodeLabel}. ${rawMessage}`;
        }
        try { log.warn('chat.stream_upstream_error', { model, status: upstream.status, ct, message: String(message||'').slice(0,500) }); } catch {}
            sse('error', { error: message, detail: data?.error || data || text.slice(0, 500), status: upstream.status, model: data?.model || model });
        res.end();
        return;
      }

      let full = '';
      let fullReasoning = '';
      let modelUsed = model;
      let buffer = '';
      let finishReason = '';
      const toolCallsAcc = [];
      const decoder = new TextDecoder();

      const mergeToolCallDelta = (deltaToolCalls) => {
        if (!Array.isArray(deltaToolCalls)) return;
        for (const tc of deltaToolCalls) {
          const idx = Number.isFinite(tc?.index) ? tc.index : toolCallsAcc.length;
          if (!toolCallsAcc[idx]) toolCallsAcc[idx] = { id: tc?.id || ('tool_' + idx), type: tc?.type || 'function', function: { name: '', arguments: '' } };
          const dst = toolCallsAcc[idx];
          if (tc?.id) dst.id = tc.id;
          if (tc?.type) dst.type = tc.type;
          if (tc?.function?.name) dst.function.name += String(tc.function.name);
          if (typeof tc?.function?.arguments === 'string') dst.function.arguments += tc.function.arguments;
        }
      };
      const hasBrokenStreamToolArgs = () => {
        const tcs = toolCallsAcc.filter(Boolean);
        if (!tcs.length) return false;
        return tcs.some((tc) => {
          const args = tc?.function?.arguments;
          if (typeof args !== 'string' || !args.trim()) return true;
          try { JSON.parse(args); return false; } catch { return true; }
        });
      };

      for await (const chunk of upstream.body) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const dataStr = line.slice(5).trim();
          if (!dataStr) continue;
          if (dataStr === '[DONE]') continue;
          let evt;
          try { evt = JSON.parse(dataStr); } catch { continue; }
          if (evt?.model) modelUsed = evt.model;
          const choice = evt?.choices?.[0];
          if (choice?.finish_reason) finishReason = String(choice.finish_reason);
          const delta = choice?.delta;
          const piece = typeof delta?.content === 'string' ? delta.content : '';
          if (piece) {
            full += piece;
            sse('delta', { text: piece });
          } else {
            const reasoningPiece = (typeof delta?.reasoning_content === 'string') ? delta.reasoning_content
              : (typeof delta?.reasoning === 'string') ? delta.reasoning
              : (typeof delta?.thinking === 'string') ? delta.thinking
              : '';
            if (reasoningPiece) fullReasoning += reasoningPiece;
          }
          // Some providers send both content and reasoning; capture reasoning too when present.
          if (piece) {
            const reasoningPiece = (typeof delta?.reasoning_content === 'string') ? delta.reasoning_content
              : (typeof delta?.reasoning === 'string') ? delta.reasoning
              : '';
            if (reasoningPiece) fullReasoning += reasoningPiece;
          }
          if (Array.isArray(delta?.tool_calls)) mergeToolCallDelta(delta.tool_calls);
          const errMsg = evt?.error?.message;
          if (errMsg) {
            sse('error', { error: errMsg });
          }
        }
      }

      const finalToolCalls = toolCallsAcc.filter(Boolean).map((tc, i) => {
        const fn = tc.function || { name: '', arguments: '{}' };
        let args = typeof fn.arguments === 'string' ? fn.arguments : JSON.stringify(fn.arguments ?? {});
        try { JSON.parse(args); } catch { args = '{}'; }
        return {
          ...tc,
          id: (typeof tc.id === 'string' && tc.id.trim()) ? tc.id : `toolcall_stream_${Date.now().toString(36)}_${i}`,
          type: tc.type || 'function',
          function: { ...fn, name: typeof fn.name === 'string' ? fn.name : '', arguments: args },
        };
      });

      if (finishReason === 'length' && (hasBrokenStreamToolArgs() || (!full && !finalToolCalls.length))) {
        sse('error', { error: `Respons model terpotong (finish_reason:length).${finalToolCalls.length ? ' Tool call tidak lengkap.' : ''} Coba ulang dengan max_tokens lebih besar / pecah langkah.`, model: modelUsed, finish_reason: finishReason });
        res.end();
        return;
      }

      if (!full && fullReasoning && !finalToolCalls.length) {
        // Fallback: beberapa model (reasoning-only) mengembalikan teks di reasoning/reasoning_content.
        full = fullReasoning;
      }

      if (!full && !finalToolCalls.length) {
        sse('error', { error: `Respons AI kosong. Model: ${modelUsed}. Coba model lain.` , model: modelUsed, finish_reason: finishReason || null });
        res.end();
        return;
      }

      try { log.info('chat.stream_done', { model: modelUsed, finish_reason: finishReason || null, replyChars: String(full||'').length, toolCalls: finalToolCalls.length, toolNames: finalToolCalls.map(tc=>tc?.function?.name).filter(Boolean).slice(0,10) }); } catch {}
      const donePayload = { reply: full, model: modelUsed, sources: webSources, finish_reason: finishReason || null };
      if (finalToolCalls.length) {
        donePayload.tool_calls = finalToolCalls;
        donePayload.raw_message = { role: 'assistant', content: full || null, tool_calls: finalToolCalls };
      }
      sse('done', donePayload);
      res.end();
    } catch (err) {
      const isTimeout = !!(err && (
        err.name === 'AbortError' ||
        err.name === 'TimeoutError' ||
        err.code === 'ETIMEDOUT' ||
        (err.name !== 'ReferenceError' && err.name !== 'TypeError' && /\btimeout\b/i.test(String(err.message || '')))
      ));
      const detail = err && err.message ? String(err.message) : String(err);
      try {
        log.error('chat.upstream_exception', {
          model,
          wantStream: !!wantStream,
          isTimeout,
          error: detail,
          stack: err && err.stack ? String(err.stack).split('\n').slice(0, 6).join(' | ') : undefined,
          hint: isTimeout ? 'Upstream model lambat/timeout. Coba ulang, kecilkan konteks, atau ganti model.' : 'Cek koneksi/API key/model upstream.',
        });
      } catch {}
      if (wantStream) {
        try { sse('error', { error: isTimeout ? 'Koneksi ke model API timeout.' : 'Gagal menghubungi model API.', detail }); res.end(); } catch {}
      } else {
        sendJson(res, isTimeout ? 504 : 502, {
          error: isTimeout ? 'Koneksi ke model API timeout.' : 'Gagal menghubungi model API.',
          detail,
        });
      }
    }
  }
  
  function handleStatus(req, res) {
    const cfg = loadConfig();
    const models = getAvailableModels(cfg);
    const hasKey = cfg.keys.some((k) => Boolean(k.apiKey));
    let python = getPythonCapabilitiesCached();
    if (python && (python.pending || python.stale)) {
      // compute in background (non-blocking) so server stays responsive
      refreshPythonCapabilitiesAsync().catch(() => {});
    }
    sendJson(res, 200, {
      ok: true,
      localApiToken: localApiToken || '',
      keyConfigured: hasKey,
      keyPath: cfg.sourcePath || '',
      defaultModel: cfg.defaultModel,
      models,
      configError: cfg.error || null,
      python,
      diagnostics: {
        pythonAvailable: python?.summary?.pythonAvailable,
        missingPythonModules: python?.missing || [],
        hints: python?.hints || [],
      },
    });
  }
  
  return { handleChat, handleStatus };
}

module.exports = { createChatHandlers };

