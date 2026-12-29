const fs = require('fs');
const path = require('path');
const { resolveKeyForModel } = require('../lib/config');

function extractImageUrlFromChatData(data) {
  const msgObj = data?.choices?.[0]?.message || {};
  const images = Array.isArray(msgObj.images) ? msgObj.images : [];
  const firstImg = images[0]?.image_url?.url || images[0]?.url || null;
  if (firstImg) return firstImg;
  const content = msgObj.content;
  if (Array.isArray(content)) {
    for (const part of content) {
      if (part?.type === 'image_url' && part?.image_url?.url) return part.image_url.url;
      if (part?.type === 'image' && part?.url) return part.url;
      if (part?.type === 'output_image' && part?.image_url) return part.image_url;
    }
  } else if (typeof content === 'string') {
    const mdata = content.match(/data:image\/[^;]+;base64,[A-Za-z0-9+/=]+/);
    if (mdata) return mdata[0];
    const murl = content.match(/https?:\/\/\S+\.(?:png|jpg|jpeg|webp|gif)/i);
    if (murl) return murl[0];
  }
  return null;
}

function normalizeBaseUrl(url) {
  return String(url || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/i, '');
}

function pickFirstConfiguredKey(cfg) {
  const keys = Array.isArray(cfg.keys) ? cfg.keys : [];
  return keys.find(k => k && k.apiKey) || null;
}

async function generateImage({ prompt, model, chatModel, size = '1024x1024', outputPath, cwd, config }) {
  const text = String(prompt || '').trim();
  if (!text) { const e = new Error('Prompt gambar kosong.'); e.statusCode = 400; throw e; }
  const cfg = config || {};

  // Optional dedicated image config (simple same params): { name,url,apiKey,id }
  const dedicated = (cfg.image && typeof cfg.image === 'object') ? cfg.image : null;
  const hasDedicated = !!(dedicated && dedicated.apiKey && (dedicated.url || dedicated.baseUrl) && (dedicated.id || dedicated.imageModel || dedicated.model));

  let keyEntry = null;
  let baseUrl = '';
  let imageModel = '';

  if (hasDedicated) {
    keyEntry = { name: dedicated.name || 'Image', type: 'image', apiKey: dedicated.apiKey, baseUrl: dedicated.url || dedicated.baseUrl || '' };
    baseUrl = normalizeBaseUrl(keyEntry.baseUrl);
    imageModel = String(model || dedicated.id || dedicated.imageModel || dedicated.model || cfg.imageModel || '').trim();
  } else {
    // Resolve API key/baseUrl from the selected chat model/provider context (provider-agnostic).
    const modelContext = String(chatModel || cfg.defaultModel || '').trim();
    let resolved = null;
    try { if (modelContext) resolved = resolveKeyForModel(cfg, modelContext); } catch {}
    if (!resolved || !resolved.keyEntry || !resolved.keyEntry.apiKey) {
      const first = pickFirstConfiguredKey(cfg);
      if (first) resolved = { keyEntry: first, model: modelContext };
    }
    if (!resolved || !resolved.keyEntry || !resolved.keyEntry.apiKey) {
      const e = new Error('API key belum dikonfigurasi.'); e.statusCode = 500; throw e;
    }
    keyEntry = resolved.keyEntry;
    baseUrl = normalizeBaseUrl(cfg.imageBaseUrl || keyEntry.imageBaseUrl || keyEntry.baseUrl);
    imageModel = String(model || cfg.imageModel || keyEntry.imageModel || resolved.model || modelContext || '').trim();
  }

  if (!baseUrl) { const e = new Error('Base URL provider image belum dikonfigurasi.'); e.statusCode = 500; throw e; }
  if (!imageModel) {
    const e = new Error('Model gambar belum diatur. Isi "image" di API/api.json (name,url,apiKey,id) atau isi imageModel pada model/provider yang dipakai.');
    e.statusCode = 400;
    throw e;
  }

  const out = path.resolve(outputPath || path.join(cwd || process.cwd(), `image_${Date.now().toString(36)}.png`));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const genUrl = baseUrl.endsWith('/images/generations') ? baseUrl : (baseUrl + '/images/generations');
  const chatUrl = baseUrl.endsWith('/chat/completions') ? baseUrl : (baseUrl + '/chat/completions');

  let data = null;
  let resp = null;
  let raw = '';
  let lastErr = null;
  const tried = [];

  // 1) OpenAI-compatible /images/generations
  tried.push({ model: imageModel, endpoint: '/images/generations' });
  try {
    const body = { model: imageModel, prompt: text.slice(0, 4000), size, n: 1 };
    resp = await fetch(genUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${keyEntry.apiKey}` },
      body: JSON.stringify(body),
    });
    raw = await resp.text();
    data = null; try { data = JSON.parse(raw); } catch {}
    if (resp.ok && data?.data?.[0]) {
      lastErr = null;
    } else {
      const msg = (data && (data.error?.message || data.error || data.message)) || `Image API error HTTP ${resp.status}`;
      lastErr = { status: resp.status || 502, msg: typeof msg === 'string' ? msg : JSON.stringify(msg), detail: data || raw.slice(0, 500), model: imageModel, endpoint: '/images/generations' };
    }
  } catch (err) {
    lastErr = { status: 502, msg: err && err.message ? err.message : String(err), detail: null, model: imageModel, endpoint: '/images/generations' };
  }

  // 2) Generic fallback: chat completions with image modality (works on providers that support it)
  if (lastErr) {
    tried.push({ model: imageModel, endpoint: '/chat/completions' });
    const body = {
      model: imageModel,
      messages: [{ role: 'user', content: text.slice(0, 4000) }],
      modalities: ['image', 'text'],
      max_tokens: 1024,
    };
    try {
      resp = await fetch(chatUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${keyEntry.apiKey}` },
        body: JSON.stringify(body),
      });
      raw = await resp.text();
      data = null; try { data = JSON.parse(raw); } catch {}
      if (resp.ok) {
        const picked = extractImageUrlFromChatData(data);
        if (picked) {
          data = { data: [{ url: picked }] };
          lastErr = null;
        } else {
          lastErr = { status: 502, msg: `Model "${imageModel}" merespons tanpa gambar. Pastikan model ini mendukung output gambar pada provider "${keyEntry.name || keyEntry.type || ''}".`, detail: data, model: imageModel, endpoint: '/chat/completions' };
        }
      } else {
        const msg = (data && (data.error?.message || data.error || data.message)) || `Image API error HTTP ${resp.status}`;
        lastErr = { status: resp.status || 502, msg: typeof msg === 'string' ? msg : JSON.stringify(msg), detail: data || raw.slice(0, 500), model: imageModel, endpoint: '/chat/completions' };
      }
    } catch (err) {
      lastErr = { status: 502, msg: err && err.message ? err.message : String(err), detail: null, model: imageModel, endpoint: '/chat/completions' };
    }
  }

  if (lastErr) {
    const err = new Error(String(lastErr.msg || 'Gagal generate gambar.'));
    err.statusCode = lastErr.status || 502;
    err.detail = { ...(lastErr.detail && typeof lastErr.detail === 'object' ? lastErr.detail : { raw: lastErr.detail }), tried, model: imageModel, provider: keyEntry.name || keyEntry.type || '', baseUrl };
    throw err;
  }

  const first = data?.data?.[0];
  if (!first) { const e = new Error('Respons image kosong.'); e.statusCode = 502; e.detail = data; throw e; }

  let bytes;
  if (first.b64_json) {
    bytes = Buffer.from(first.b64_json, 'base64');
  } else if (first.url) {
    if (String(first.url).startsWith('data:image/')) {
      const b64 = String(first.url).split(',')[1] || '';
      bytes = Buffer.from(b64, 'base64');
    } else {
      const imgResp = await fetch(first.url);
      if (!imgResp.ok) { const e = new Error('Gagal download image dari URL.'); e.statusCode = 502; throw e; }
      const ab = await imgResp.arrayBuffer();
      bytes = Buffer.from(ab);
    }
  } else {
    const e = new Error('Format respons image tidak dikenali.'); e.statusCode = 502; e.detail = first; throw e;
  }

  fs.writeFileSync(out, bytes);
  return { ok: true, path: out, bytes: bytes.length, model: imageModel, provider: keyEntry.name || keyEntry.type || '', prompt: text, size, revisedPrompt: first.revised_prompt || null };
}

module.exports = { generateImage };
