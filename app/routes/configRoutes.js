const fs = require('fs');
const path = require('path');
const { sendJson, readBody } = require('../services/http');

function maskApiKey(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '****';
  return s.slice(0, 4) + '...' + s.slice(-4);
}

function isMaskedApiKey(value) {
  const s = String(value || '').trim();
  if (!s) return false;
  return s.includes('...') || s === '****' || /^\*+$/.test(s);
}

function toSimpleModels(config) {
  const out = [];
  if (Array.isArray(config.models)) {
    for (const m of config.models) {
      if (!m || typeof m !== 'object') continue;
      const entry = {
        name: String(m.name || m.label || m.id || 'Model').trim(),
        url: String(m.url || m.baseUrl || '').trim(),
        apiKey: String(m.apiKey || m.key || '').trim(),
        id: String(m.id || m.model || '').trim(),
      };
      if (m.imageModel) entry.imageModel = String(m.imageModel).trim();
      if (entry.apiKey || entry.id || entry.url) out.push(entry);
    }
  }
  if (!out.length && Array.isArray(config.keys)) {
    for (const k of config.keys) {
      if (!k || typeof k !== 'object') continue;
      const base = {
        url: String(k.baseUrl || k.url || '').trim(),
        apiKey: String(k.apiKey || k.key || '').trim(),
      };
      const models = Array.isArray(k.models) && k.models.length ? k.models : [{ id: k.defaultModel || '', label: k.name || '' }];
      for (const m of models) {
        const id = typeof m === 'string' ? m : String((m && (m.id || m.model || m.value)) || '').trim();
        const label = typeof m === 'object' && m ? String(m.label || m.name || id).trim() : String(id).trim();
        const entry = { name: label || String(k.name || 'Model').trim(), url: base.url, apiKey: base.apiKey, id: String(id || '').trim() };
        if (k.imageModel) entry.imageModel = String(k.imageModel).trim();
        if (m && typeof m === 'object' && m.imageModel) entry.imageModel = String(m.imageModel).trim();
        if (entry.apiKey || entry.id || entry.url) out.push(entry);
      }
    }
  }
  return out;
}

function createConfigRoutes(deps) {
  const { configPaths, logEvent } = deps;
  const configPath = (Array.isArray(configPaths) && configPaths.find(p => String(p).toLowerCase().endsWith('.json'))) || path.join(__dirname, '..', '..', 'API', 'api.json');

  function readConfigRaw() {
    if (!fs.existsSync(configPath)) {
      return { default: 'openrouter/auto', models: [] };
    }
    try {
      const raw = fs.readFileSync(configPath, 'utf8');
      if (!raw.trim()) return { default: 'openrouter/auto', models: [] };
      return JSON.parse(raw);
    } catch (err) {
      // Fallback ke backup jika file utama korup (atomic write seharusnya mencegah ini).
      const bak = configPath + '.bak';
      if (fs.existsSync(bak)) {
        try {
          const rawBak = fs.readFileSync(bak, 'utf8');
          if (rawBak.trim()) return JSON.parse(rawBak);
        } catch {}
      }
      throw err;
    }
  }

  function writeConfigAtomic(targetPath, dataObj) {
    const dir = path.dirname(targetPath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = targetPath + '.tmp';
    const bak = targetPath + '.bak';
    const payload = JSON.stringify(dataObj, null, 2) + '\n';
    fs.writeFileSync(tmp, payload, 'utf8');
    // Simpan backup versi lama (best-effort) sebelum replace.
    try {
      if (fs.existsSync(targetPath)) fs.copyFileSync(targetPath, bak);
    } catch {}
    fs.renameSync(tmp, targetPath);
  }

  return async function handleConfigRoutes(req, res, pathname) {
    if (pathname !== '/api/config') return false;

    if (req.method === 'GET') {
      try {
        const config = readConfigRaw();
        // Provide legacy "keys" view for older UI compatibility.
        if (!Array.isArray(config.keys) && Array.isArray(config.models)) {
          config.keys = config.models.map((m) => ({
            name: String(m.name || '').trim(),
            type: String(m.url || '').includes('tokenaas') ? 'TokenAAS' : (String(m.url || '').includes('openrouter') ? 'openrouter' : 'openai'),
            apiKey: String(m.apiKey || '').trim(),
            baseUrl: String(m.url || '').trim(),
            defaultModel: String(m.id || '').trim(),
            imageModel: String(m.imageModel || '').trim(),
            models: [{ id: String(m.id || '').trim(), label: String(m.name || m.id || '').trim() }],
          }));
        }
        if (!config.defaultModel && config.default) config.defaultModel = config.default;

        // Mask API keys agar tidak bocor ke UI/log browser. Path juga disembunyikan.
        const safe = JSON.parse(JSON.stringify(config));
        if (Array.isArray(safe.models)) {
          safe.models = safe.models.map((m) => {
            const hasApiKey = !!String(m?.apiKey || '').trim();
            return { ...m, apiKey: maskApiKey(m?.apiKey), hasApiKey };
          });
        }
        if (Array.isArray(safe.keys)) {
          safe.keys = safe.keys.map((k) => {
            const hasApiKey = !!String(k?.apiKey || '').trim();
            return { ...k, apiKey: maskApiKey(k?.apiKey), hasApiKey };
          });
        }
        if (safe.image && typeof safe.image === 'object' && !Array.isArray(safe.image)) {
          safe.image = { ...safe.image, apiKey: maskApiKey(safe.image.apiKey), hasApiKey: !!String(safe.image.apiKey || '').trim() };
        }
        sendJson(res, 200, { ok: true, config: safe });
      } catch (err) {
        sendJson(res, 500, { ok: false, error: err.message || 'Gagal membaca config.' });
      }
      return true;
    }

    if (req.method === 'POST') {
      try {
        const raw = await readBody(req, 2 * 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const config = payload && typeof payload.config === 'object' ? payload.config : payload;
        if (!config || typeof config !== 'object' || Array.isArray(config)) {
          sendJson(res, 400, { ok: false, error: 'Config tidak valid.' });
          return true;
        }

        const existing = readConfigRaw();
        const existingModels = toSimpleModels(existing);
        const existingImage = (existing && typeof existing.image === 'object' && !Array.isArray(existing.image)) ? existing.image : null;

        const simpleModels = toSimpleModels(config).map((m, idx) => {
          const incomingKey = String(m.apiKey || '').trim();
          if (incomingKey && !isMaskedApiKey(incomingKey)) return m;
          // Pertahankan key lama jika user tidak mengganti (masked/empty).
          const match = existingModels.find((e) => String(e.id || '').trim() === String(m.id || '').trim() && String(e.url || '').trim() === String(m.url || '').trim())
            || existingModels.find((e) => String(e.id || '').trim() === String(m.id || '').trim())
            || existingModels[idx];
          return { ...m, apiKey: String((match && match.apiKey) || '').trim() };
        });

        let defaultModel = String(config.default || config.defaultModel || '').trim();
        const ids = simpleModels.map((m) => String(m.id || '').trim()).filter(Boolean);
        if (!defaultModel || (ids.length && !ids.includes(defaultModel))) {
          defaultModel = ids[0] || 'openrouter/auto';
        }
        const out = { default: defaultModel, models: simpleModels };
        if (config.image && typeof config.image === 'object' && !Array.isArray(config.image)) {
          const img = config.image;
          const image = {
            name: String(img.name || 'Image').trim(),
            url: String(img.url || img.baseUrl || '').trim(),
            apiKey: String(img.apiKey || img.key || '').trim(),
            id: String(img.id || img.model || '').trim(),
          };
          if (isMaskedApiKey(image.apiKey) || !image.apiKey) {
            image.apiKey = String((existingImage && (existingImage.apiKey || existingImage.key)) || '').trim();
          }
          if (image.url || image.apiKey || image.id) out.image = image;
        }

        writeConfigAtomic(configPath, out);
        try { if (typeof logEvent === 'function') logEvent('config.save', { models: simpleModels.length }); } catch {}

        // Kembalikan versi masked (jangan bocorkan key/path).
        const safe = JSON.parse(JSON.stringify(out));
        safe.models = (safe.models || []).map((m) => ({ ...m, apiKey: maskApiKey(m.apiKey), hasApiKey: !!String(m.apiKey || '').trim() }));
        if (safe.image && typeof safe.image === 'object') {
          safe.image = { ...safe.image, apiKey: maskApiKey(safe.image.apiKey), hasApiKey: !!String(safe.image.apiKey || '').trim() };
        }
        sendJson(res, 200, { ok: true, config: safe });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message || 'Gagal menyimpan config.' });
      }
      return true;
    }

    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return true;
  };
}

module.exports = { createConfigRoutes };

