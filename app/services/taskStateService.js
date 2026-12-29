const fs = require('fs');
const path = require('path');

function dir(chatsDir) { const d = path.join(chatsDir, 'task-state'); fs.mkdirSync(d, { recursive: true }); return d; }
function file(chatsDir, chatId) { const safe = String(chatId || '').replace(/[^a-zA-Z0-9_-]/g,''); if(!safe) return null; return path.join(dir(chatsDir), safe + '.json'); }
function readState(chatsDir, chatId) {
  const f = file(chatsDir, chatId);
  if (!f || !fs.existsSync(f)) return { ok:true, chatId, exists:false, state:{ plan:null, checkpoints:[], updatedAt:null } };
  try { const state = JSON.parse(fs.readFileSync(f,'utf8')); return { ok:true, chatId, exists:true, state }; }
  catch { return { ok:true, chatId, exists:false, state:{ plan:null, checkpoints:[], updatedAt:null } }; }
}
function writeState(chatsDir, chatId, patch) {
  const f = file(chatsDir, chatId);
  if (!f) { const err = new Error('chatId tidak valid.'); err.statusCode=400; throw err; }
  const cur = readState(chatsDir, chatId).state || { plan:null, checkpoints:[] };
  const next = { ...cur, ...patch, updatedAt: new Date().toISOString() };
  if (!Array.isArray(next.checkpoints)) next.checkpoints = [];
  fs.writeFileSync(f, JSON.stringify(next, null, 2), 'utf8');
  return { ok:true, chatId, state: next };
}

function normalizePlanSteps(plan) {
  if (!plan || typeof plan !== 'object') return plan;
  const steps = Array.isArray(plan.steps) ? plan.steps : null;
  if (!steps) return plan;
  const normalized = steps.map((s, idx) => {
    if (typeof s === 'string') return { step: s, status: 'pending', order: idx + 1 };
    const o = (s && typeof s === 'object') ? { ...s } : { step: String(s ?? '') };
    if (!o.step && o.text) o.step = o.text;
    if (!o.status) o.status = 'pending';
    if (!o.order) o.order = idx + 1;
    return o;
  });
  return { ...plan, steps: normalized };
}

function normalizePlanStatus(plan) {
  if (!plan || typeof plan !== 'object') return plan;
  const out = { ...plan };
  const steps = Array.isArray(out.steps) ? out.steps : [];
  const status = String(out.status || '').toLowerCase();
  if (status === 'done' || status === 'completed' || status === 'selesai') {
    out.status = 'completed';
    out.steps = steps.map(s => ({ ...s, status: (String(s.status||'').toLowerCase() === 'skipped' ? 'skipped' : 'done') }));
    return out;
  }
  if (steps.length) {
    const hasInProgress = steps.some(s => String(s.status||'').toLowerCase() === 'in_progress');
    const hasPending = steps.some(s => ['pending','todo',''].includes(String(s.status||'').toLowerCase()));
    const allDone = steps.every(s => ['done','completed','skipped'].includes(String(s.status||'').toLowerCase()));
    if (allDone) out.status = 'completed';
    else if (hasInProgress || (!hasInProgress && hasPending && steps.some(s => ['done','completed'].includes(String(s.status||'').toLowerCase())))) out.status = 'active';
    else if (!status) out.status = 'active';
  } else if (!status) {
    out.status = out.goal ? 'active' : (out.status || 'active');
  }
  return out;
}

function setPlan(chatsDir, chatId, plan) {
  const cur = readState(chatsDir, chatId).state || { plan:null, checkpoints:[] };
  const incoming = (plan && typeof plan === 'object') ? plan : { text: String(plan || '') };
  const prev = (cur.plan && typeof cur.plan === 'object') ? cur.plan : {};
  // Merge agar update_plan tidak menghapus field plan yang sudah ada.
  let merged = { ...prev, ...incoming };
  // Jika update_plan mengirim steps parsial berbentuk status map/index, coba terapkan ke steps lama.
  if (incoming && !Array.isArray(incoming.steps) && Array.isArray(prev.steps) && incoming.stepUpdates && typeof incoming.stepUpdates === 'object') {
    merged.steps = prev.steps.map((s, idx) => {
      const keyNum = String(idx + 1);
      const keyName = String(s.step || s.text || '');
      const u = incoming.stepUpdates[keyNum] ?? incoming.stepUpdates[keyName];
      if (!u) return s;
      if (typeof u === 'string') return { ...s, status: u };
      if (u && typeof u === 'object') return { ...s, ...u };
      return s;
    });
    delete merged.stepUpdates;
  }
  merged = normalizePlanSteps(merged);
  merged = normalizePlanStatus(merged);
  merged.updatedAt = new Date().toISOString();
  return writeState(chatsDir, chatId, { plan: merged });
}

function touchPlanProgress(plan, checkpoint) {
  if (!plan || typeof plan !== 'object' || !Array.isArray(plan.steps) || plan.steps.length === 0) return plan;
  const next = { ...plan, steps: plan.steps.map(s => ({ ...s })) };
  const steps = next.steps;
  const cp = (checkpoint && typeof checkpoint === 'object') ? checkpoint : {};
  const summary = String(cp.summary || cp.note || '').toLowerCase();
  const doneList = Array.isArray(cp.done) ? cp.done.map(x => String(x).toLowerCase()) : [];

  // Heuristik ringan: kalau checkpoint menyebut step "selesai/done", tandai.
  for (const s of steps) {
    const label = String(s.step || s.text || '').toLowerCase().trim();
    if (!label) continue;
    const mentionedDone = doneList.some(d => label && (d.includes(label) || label.includes(d)));
    const summaryDone = summary && (summary.includes('selesai ' + label) || summary.includes('done: ' + label));
    if ((mentionedDone || summaryDone) && !['done','completed','skipped'].includes(String(s.status||'').toLowerCase())) {
      s.status = 'done';
    }
  }

  // Heuristik progres: checkpoint baru = langkah in_progress saat ini dianggap selesai, lanjut ke berikutnya.
  const inProgressIdx = steps.findIndex(s => String(s.status||'').toLowerCase() === 'in_progress');
  if (inProgressIdx >= 0) {
    const label = String(steps[inProgressIdx].step || steps[inProgressIdx].text || '').toLowerCase();
    const looksFinal = /final|jawaban|laporan|ringkasan|selesai/.test(label);
    const hasPendingAfter = steps.slice(inProgressIdx + 1).some(s => ['pending','todo',''].includes(String(s.status||'').toLowerCase()));
    if (!looksFinal || hasPendingAfter) {
      steps[inProgressIdx].status = 'done';
      const nextPending = steps.find((s, i) => i > inProgressIdx && ['pending','todo',''].includes(String(s.status||'').toLowerCase()));
      if (nextPending) nextPending.status = 'in_progress';
    }
  } else {
    const firstPending = steps.find(s => ['pending','todo',''].includes(String(s.status||'').toLowerCase()));
    if (firstPending) firstPending.status = 'in_progress';
  }

  // Jika checkpoint menandakan final/selesai semua.
  if (/selesai|final|completed|done semua|tugas selesai/.test(summary)) {
    const pendingLeft = steps.some(s => ['pending','todo','in_progress',''].includes(String(s.status||'').toLowerCase()));
    if (!pendingLeft) next.status = 'completed';
  }

  return normalizePlanStatus(next);
}

function addCheckpoint(chatsDir, chatId, checkpoint) {
  const cur = readState(chatsDir, chatId).state || { plan:null, checkpoints:[] };
  const cp = { id: 'cp_' + Date.now().toString(36), at: new Date().toISOString(), ...(checkpoint&&typeof checkpoint==='object'?checkpoint:{ note:String(checkpoint||'') }) };
  const checkpoints = [...(cur.checkpoints||[]), cp].slice(-50);
  const plan = touchPlanProgress(cur.plan, cp);
  return writeState(chatsDir, chatId, { checkpoints, lastCheckpoint: cp, plan });
}
module.exports = { readState, writeState, setPlan, addCheckpoint };
