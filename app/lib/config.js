const fs = require('fs');

const path = require('path');



const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

const DEFAULT_MODEL_FALLBACK = process.env.OPENROUTER_MODEL || 'openrouter/auto';



function cleanKey(raw) {

  if (!raw) return '';

  let key = String(raw).trim();

  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {

    key = key.slice(1, -1).trim();

  }

  key = key.replace(/^Bearer\s+/i, '').trim();

  const eq = key.match(/^[A-Z0-9_]*API_KEY\s*=\s*(.+)$/i);

  if (eq) key = eq[1].trim();

  const match = key.match(/sk-or-v1-[A-Za-z0-9_-]+/);

  if (match) return match[0];

  if (/^[A-Za-z0-9_\-\.]+$/.test(key)) return key;

  return key;

}



function normalizeModelId(m) {

  if (typeof m === 'string') return m.trim();

  if (m && typeof m === 'object') return String(m.id || m.model || m.name || m.value || '').trim();

  return '';

}



function normalizeModelEntry(m) {

  if (typeof m === 'string') {

    const id = m.trim();

    return id ? { id, label: id } : null;

  }

  if (m && typeof m === 'object') {

    const id = String(m.id || m.model || m.value || m.name || '').trim();

    if (!id) return null;

    const label = String(m.label || m.name || id).trim();

    return { id, label };

  }

  return null;

}



function pushKey(cfg, item) {

  if (!item || !item.apiKey) return;

  cfg.keys.push({

    name: String(item.name || 'Provider').trim() || 'Provider',

    type: String(item.type || (String(item.baseUrl || '').toLowerCase().includes('tokenaas') ? 'tokenaas' : 'openrouter')).trim().toLowerCase(),

    apiKey: item.apiKey,

    baseUrl: String(item.baseUrl || OPENROUTER_URL).trim() || OPENROUTER_URL,

    imageModel: String(item.imageModel || '').trim(),

    supportsVision: item.supportsVision === true,

    models: Array.isArray(item.models) && item.models.length ? item.models : [],

  });

}



function normalizeConfig(raw, sourcePath) {

  const cfg = {

    sourcePath,

    defaultModel: DEFAULT_MODEL_FALLBACK,

    imageModel: '',

    image: null, // optional simple image config: {name,url,apiKey,id}

    keys: [],

    security: {

      sandbox: true,

      allowedRoots: [process.cwd()],

    },

    error: null,

  };



  if (!raw) return cfg;



  // Plain text config = single API key

  if (typeof raw === 'string') {

    const apiKey = cleanKey(raw);

    if (apiKey) pushKey(cfg, { name: 'OpenRouter', type: 'openrouter', apiKey, baseUrl: OPENROUTER_URL, models: [{ id: cfg.defaultModel, label: cfg.defaultModel }] });

    return cfg;

  }



  if (typeof raw !== 'object') return cfg;



  const defaultModel = String(raw.defaultModel || raw.default || raw.model || '').trim();

  if (defaultModel) cfg.defaultModel = defaultModel;

  cfg.imageModel = String(raw.imageModel || '').trim();

  if (raw.image && typeof raw.image === 'object' && !Array.isArray(raw.image)) {

    const img = raw.image;

    const apiKey = cleanKey(img.apiKey || img.key || '');

    const url = String(img.url || img.baseUrl || '').trim();

    const id = String(img.id || img.model || '').trim();

    const name = String(img.name || 'Image').trim();

    if (apiKey && (url || id)) cfg.image = { name, url, apiKey, id, imageModel: String(img.imageModel || id || '').trim() };

  }



  if (raw.security && typeof raw.security === 'object') {

    if (typeof raw.security.sandbox === 'boolean') cfg.security.sandbox = raw.security.sandbox;

    if (Array.isArray(raw.security.allowedRoots) && raw.security.allowedRoots.length) {

      cfg.security.allowedRoots = raw.security.allowedRoots.map((p) => path.resolve(String(p)));

    }

  }



  // SIMPLE FORMAT (preferred):

  // { "default": "model-id", "models": [ { "name": "...", "url": "...", "apiKey": "...", "id": "..." } ] }

  if (Array.isArray(raw.models)) {

    for (const item of raw.models) {

      if (!item || typeof item !== 'object') continue;

      // Flat simple model entry: has id/model and (url/baseUrl/apiKey/key)

      const id = normalizeModelId(item.id || item.model || item.value);

      const url = String(item.url || item.baseUrl || '').trim();

      const apiKey = cleanKey(item.apiKey || item.key || item.token || '');

      const name = String(item.name || item.label || item.provider || id || 'Provider').trim();

      const hasSimpleShape = !!(id || url || apiKey || item.name);



      // If this looks like a flat entry (simple schema), treat as one model+provider entry.

      if (hasSimpleShape && (id || apiKey || url)) {

        if (!apiKey) continue;

        const modelEntry = id ? { id, label: String(item.label || name || id).trim() } : null;

        pushKey(cfg, {

          name,

          type: String(item.type || (url.toLowerCase().includes('tokenaas') ? 'tokenaas' : (url.toLowerCase().includes('openrouter') ? 'openrouter' : 'openai'))).trim().toLowerCase(),

          apiKey,

          baseUrl: url || OPENROUTER_URL,

          imageModel: String(item.imageModel || '').trim(),

          supportsVision: item.supportsVision === true,

          models: modelEntry ? [modelEntry] : [],

        });

        continue;

      }

    }

  }



  // LEGACY FORMAT: { keys: [ { name,type,apiKey,baseUrl,models:[...] } ] }

  const legacyLists = [];

  if (Array.isArray(raw.keys)) legacyLists.push(...raw.keys);

  if (raw.openrouter && typeof raw.openrouter === 'object') legacyLists.push({ name: 'OpenRouter', type: 'openrouter', ...raw.openrouter });

  if (Array.isArray(raw.providers)) legacyLists.push(...raw.providers);



  for (const item of legacyLists) {

    if (!item || typeof item !== 'object') continue;

    const apiKey = cleanKey(item.apiKey || item.key || item.token || '');

    if (!apiKey) continue;

    const baseUrl = String(item.baseUrl || item.url || OPENROUTER_URL).trim() || OPENROUTER_URL;

    const type = String(item.type || item.provider || (baseUrl.toLowerCase().includes('tokenaas') ? 'tokenaas' : (baseUrl.toLowerCase().includes('openrouter') ? 'openrouter' : 'openai'))).trim().toLowerCase();

    const name = String(item.name || (type === 'tokenaas' ? 'TokenAAS' : 'Provider')).trim();

    const models = Array.isArray(item.models)

      ? item.models.map(normalizeModelEntry).filter(Boolean)

      : (item.id || item.model ? [normalizeModelEntry({ id: item.id || item.model, label: item.label || item.name })].filter(Boolean) : []);

    pushKey(cfg, { name, type, apiKey, baseUrl, imageModel: String(item.imageModel || '').trim(), supportsVision: item.supportsVision === true, models });

  }



  // Direct single-key fallback

  if (cfg.keys.length === 0) {

    const direct = cleanKey(raw.apiKey || raw.openrouter_api_key || raw.OPENROUTER_API_KEY || '');

    if (direct) {

      pushKey(cfg, { name: 'OpenRouter', type: 'openrouter', apiKey: direct, baseUrl: OPENROUTER_URL, models: [{ id: cfg.defaultModel, label: cfg.defaultModel }] });

    }

  }



  if (cfg.keys.length === 0) {

    cfg.error = 'API key tidak ditemukan di config.';

  }



  // If defaultModel wasn't set, use first model id
  if ((!raw.defaultModel && !raw.default && !raw.model) && cfg.keys.length) {
    const firstModel = (cfg.keys[0].models && cfg.keys[0].models[0] && (cfg.keys[0].models[0].id || cfg.keys[0].models[0])) || '';
    if (firstModel) cfg.defaultModel = String(firstModel);
  }

  // Ensure defaultModel is actually registered; otherwise fall back to first registered model.
  const registered = [];
  for (const k of (cfg.keys || [])) {
    for (const m of (k.models || [])) {
      const id = (m && typeof m === 'object') ? String(m.id || m.name || m.value || '').trim() : String(m || '').trim();
      if (id) registered.push(id);
    }
  }
  if (registered.length && !registered.includes(String(cfg.defaultModel || '').trim())) {
    cfg.defaultModel = registered[0];
  }

  return cfg;
}



function loadConfig(configPaths) {

  const paths = (Array.isArray(configPaths) ? configPaths : []).filter(Boolean);

  for (const p of paths) {

    try {

      if (!fs.existsSync(p)) continue;

      const rawText = fs.readFileSync(p, 'utf8');

      if (!rawText.trim()) continue;

      if (p.toLowerCase().endsWith('.json')) {

        const parsed = JSON.parse(rawText);

        const cfg = normalizeConfig(parsed, p);

        if (cfg.keys.length > 0) return cfg;

      } else {

        const cfg = normalizeConfig(rawText, p);

        if (cfg.keys.length > 0) return cfg;

      }

    } catch (err) {

      return {

        sourcePath: p,

        defaultModel: DEFAULT_MODEL_FALLBACK,

        imageModel: '',

        keys: [],

        security: { sandbox: true, allowedRoots: [process.cwd()] },

        error: `Gagal membaca config: ${err.message}`,

      };

    }

  }

  return {

    sourcePath: '',

    defaultModel: DEFAULT_MODEL_FALLBACK,

    imageModel: '',

    keys: [],

    security: { sandbox: true, allowedRoots: [process.cwd()] },

    error: 'File config tidak ditemukan. Isi API/api.json.',

  };

}



function getAvailableModels(cfg) {

  const out = [];

  for (const k of (cfg.keys || [])) {

    const models = k.models && k.models.length ? k.models : [cfg.defaultModel];

    for (const m of models) {

      const id = (m && typeof m === 'object') ? String(m.id || m.name || m.value || '').trim() : String(m || '').trim();

      if (!id) continue;

      const customLabel = (m && typeof m === 'object') ? String(m.label || m.name || '').trim() : '';

      const label = (cfg.keys.length > 1 || (customLabel && customLabel !== id))

        ? (customLabel && customLabel !== id ? customLabel : (id + ' (' + (k.name || 'provider') + ')'))

        : id;

      out.push({

        id,

        value: `${id}||${k.name || ''}`,

        label,

        provider: k.name,

        baseUrl: k.baseUrl,

        supportsVision: k.supportsVision === true,

      });

    }

  }

  return out;

}



function resolveKeyForModel(cfg, model) {
  const rawModel = String(model || cfg.defaultModel || DEFAULT_MODEL_FALLBACK);
  let requestedModel = rawModel;
  let requestedProvider = '';
  if (rawModel.includes('||')) {
    const parts = rawModel.split('||');
    requestedModel = (parts[0] || '').trim() || rawModel;
    requestedProvider = (parts.slice(1).join('||') || '').trim();
  }

  const modelId = requestedModel;
  const providerHint = (requestedProvider || '').trim().toLowerCase();

  if (providerHint) {
    const exactProvider = (cfg.keys || []).find((k) => String(k.name || '').trim().toLowerCase() === providerHint);
    if (exactProvider) return { keyEntry: exactProvider, model: modelId };
  }
  for (const k of (cfg.keys || [])) {
    const models = (k.models || []).map((m) => {
      if (typeof m === 'string') return m;
      if (m && typeof m === 'object') return String(m.id || m.name || m.value || '');
      return '';
    }).filter(Boolean);
    if (models.includes(modelId)) return { keyEntry: k, model: modelId };
  }
  // fallback by provider hint keywords
  if (providerHint === 'tokenaas') {
    const ta = (cfg.keys || []).find((k) => k.type === 'tokenaas' || String(k.name || '').toLowerCase().includes('tokenaas'));
    if (ta) return { keyEntry: ta, model: modelId };
  }
  if (providerHint === 'openrouter' || providerHint === 'op') {
    const op = (cfg.keys || []).find((k) => k.type === 'openrouter' || String(k.name || '').toLowerCase().includes('openrouter'));
    if (op) return { keyEntry: op, model: modelId };
  }

  // Fallback aman: jangan diam-diam pakai key pertama untuk model tak terdaftar.
  // Pakai defaultModel yang tervalidasi + key pemiliknya.
  const fallbackModel = String(cfg.defaultModel || '').trim();
  if (fallbackModel) {
    for (const k of (cfg.keys || [])) {
      const models = (k.models || []).map((m) => {
        if (typeof m === 'string') return m;
        if (m && typeof m === 'object') return String(m.id || m.name || m.value || '');
        return '';
      }).filter(Boolean);
      if (models.includes(fallbackModel)) return { keyEntry: k, model: fallbackModel, requestedModel: modelId, fallback: true };
    }
  }
  return { keyEntry: (cfg.keys || [])[0] || null, model: fallbackModel || modelId, requestedModel: modelId, fallback: true };
}

module.exports = {

  OPENROUTER_URL,

  DEFAULT_MODEL_FALLBACK,

  cleanKey,

  normalizeConfig,

  loadConfig,

  getAvailableModels,

  resolveKeyForModel,

};

