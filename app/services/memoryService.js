const fs = require('fs');
const path = require('path');

function memPath(baseDir) {
  const dir = path.join(baseDir || process.cwd(), 'data');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'project-memory.json');
}

async function loadMemory(baseDir) {
  try { return JSON.parse(await fs.promises.readFile(memPath(baseDir), 'utf8')); }
  catch { return { version: 1, updatedAt: null, items: [] }; }
}

async function saveMemory(baseDir, data) {
  const p = memPath(baseDir);
  const tmp = p + '.tmp';
  const out = { version: 1, updatedAt: new Date().toISOString(), items: Array.isArray(data.items) ? data.items : [] };
  await fs.promises.writeFile(tmp, JSON.stringify(out, null, 2), 'utf8');
  await fs.promises.rename(tmp, p);
  return out;
}

async function addMemory(baseDir, item) {
  const mem = await loadMemory(baseDir);
  const entry = {
    id: 'mem_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2,7),
    at: new Date().toISOString(),
    type: String(item.type || 'note').slice(0, 40),
    project: String(item.project || '').slice(0, 500),
    text: String(item.text || '').slice(0, 4000),
    tags: Array.isArray(item.tags) ? item.tags.slice(0, 20).map(t=>String(t).slice(0,40)) : [],
  };
  if (!entry.text) throw Object.assign(new Error('text kosong'), { statusCode: 400 });
  mem.items.push(entry);
  if (mem.items.length > 200) mem.items = mem.items.slice(-200);
  return { ok: true, item: entry, memory: await saveMemory(baseDir, mem) };
}

async function listMemory(baseDir, { q = '', project = '', limit = 50 } = {}) {
  const mem = await loadMemory(baseDir);
  const qq = String(q||'').toLowerCase();
  const pp = String(project||'').toLowerCase();
  let items = mem.items || [];
  if (pp) items = items.filter(i => String(i.project||'').toLowerCase().includes(pp));
  if (qq) items = items.filter(i => (String(i.text||'')+' '+String(i.type||'')+' '+(i.tags||[]).join(' ')).toLowerCase().includes(qq));
  const lim = Math.min(Math.max(Number(limit)||50,1),200);
  return { ok:true, updatedAt: mem.updatedAt, count: items.length, items: items.slice(-lim).reverse() };
}

module.exports = { loadMemory, saveMemory, addMemory, listMemory, memPath };
