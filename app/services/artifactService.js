const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { sanitizeReportContent } = require('./textSanitizer');

function runPy(code, args, cwd, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const dir = path.resolve(cwd || process.cwd());
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const script = path.join(dir, `_artifact_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}.py`);
    fs.writeFileSync(script, code, 'utf8');
    const child = spawn('python', [script, ...args.map(a => String(a))], { cwd: dir, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    let stdout = '', stderr = '', done = false;
    const timer = setTimeout(() => { if (done) return; try { child.kill('SIGKILL'); } catch {} }, Math.min(Math.max(timeoutMs, 1000), 300000));
    child.stdout.on('data', d => { stdout += d.toString('utf8'); if (stdout.length > 200000) stdout = stdout.slice(0, 200000) + '\n...[dipotong]'; });
    child.stderr.on('data', d => { stderr += d.toString('utf8'); if (stderr.length > 200000) stderr = stderr.slice(0, 200000) + '\n...[dipotong]'; });
    child.on('error', err => { if (done) return; done = true; clearTimeout(timer); try { fs.unlinkSync(script); } catch {} reject(err); });
    child.on('close', codeExit => { if (done) return; done = true; clearTimeout(timer); try { fs.unlinkSync(script); } catch {} resolve({ ok: codeExit === 0, exitCode: codeExit, stdout, stderr, scriptPath: script }); });
  });
}

function runPyFile(scriptName, args, cwd, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const dir = path.resolve(cwd || process.cwd());
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const script = path.join(__dirname, 'tools', scriptName);
    if (!fs.existsSync(script)) return reject(Object.assign(new Error('Script tool tidak ditemukan: ' + script), { statusCode: 500 }));
    const child = spawn('python', [script, ...args.map(a => String(a))], { cwd: dir, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    let stdout = '', stderr = '', done = false;
    const timer = setTimeout(() => { if (done) return; try { child.kill('SIGKILL'); } catch {} }, Math.min(Math.max(timeoutMs, 1000), 300000));
    child.stdout.on('data', d => { stdout += d.toString('utf8'); if (stdout.length > 200000) stdout = stdout.slice(0, 200000) + '\n...[dipotong]'; });
    child.stderr.on('data', d => { stderr += d.toString('utf8'); if (stderr.length > 200000) stderr = stderr.slice(0, 200000) + '\n...[dipotong]'; });
    child.on('error', err => { if (done) return; done = true; clearTimeout(timer); reject(err); });
    child.on('close', codeExit => { if (done) return; done = true; clearTimeout(timer); resolve({ ok: codeExit === 0, exitCode: codeExit, stdout, stderr, scriptPath: script }); });
  });
}

function safeName(s) { return String(s || 'proposal').replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'proposal'; }

async function makeDocx({ title, content, outputPath, cwd }) {
  if (!String(content || '').trim()) { const e = new Error('Konten kosong.'); e.statusCode = 400; throw e; }
  const out = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const cleanContent = sanitizeReportContent(String(content || ''));
  const r = await runPyFile('make_docx.py', [JSON.stringify({ title: String(title || 'Laporan'), content: cleanContent }), out], cwd);
  if (!r.ok) { const e = new Error('Gagal membuat DOCX. Pastikan python package "python-docx" terpasang.'); e.statusCode = 500; e.detail = { stdout: r.stdout, stderr: r.stderr }; throw e; }
  return { ok: true, path: out, bytes: fs.existsSync(out) ? fs.statSync(out).size : 0, stdout: r.stdout, stderr: r.stderr };
}

async function makePptx({ title, slides, outputPath, cwd }) {
  const arr = Array.isArray(slides) ? slides : [];
  if (!arr.length) { const e = new Error('Slides kosong.'); e.statusCode = 400; throw e; }
  const out = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const r = await runPyFile('make_pptx.py', [JSON.stringify({ title: String(title || 'Presentasi'), subtitle: '', slides: arr }), out], cwd);
  if (!r.ok) { const e = new Error('Gagal membuat PPTX. Pastikan python package "python-pptx" terpasang.'); e.statusCode = 500; e.detail = { stdout: r.stdout, stderr: r.stderr }; throw e; }
  return { ok: true, path: out, bytes: fs.existsSync(out) ? fs.statSync(out).size : 0, stdout: r.stdout, stderr: r.stderr };
}

async function makeChart({ type = 'bar', title = 'Chart', labels = [], values = [], series = null, outputPath, cwd, xlabel = '', ylabel = '' }) {
  const out = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const r = await runPyFile('make_chart.py', [JSON.stringify({ type, title, labels, values, series, xlabel, ylabel }), out], cwd);
  if (!r.ok) { const e = new Error('Gagal membuat chart. Pastikan matplotlib terpasang.'); e.statusCode = 500; e.detail = { stdout: r.stdout, stderr: r.stderr }; throw e; }
  return { ok: true, path: out, bytes: fs.existsSync(out) ? fs.statSync(out).size : 0, stdout: r.stdout, stderr: r.stderr };
}

async function makeXlsx({ title, sheets, outputPath, cwd }) {
  const arr = Array.isArray(sheets) ? sheets : [];
  if (!arr.length) { const e = new Error('Sheets kosong.'); e.statusCode = 400; throw e; }
  const out = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const r = await runPyFile('make_xlsx.py', [JSON.stringify({ title: String(title || 'Laporan'), sheets: arr }), out], cwd);
  if (!r.ok) { const e = new Error('Gagal membuat XLSX. Pastikan python package "openpyxl" terpasang.'); e.statusCode = 500; e.detail = { stdout: r.stdout, stderr: r.stderr }; throw e; }
  return { ok: true, path: out, bytes: fs.existsSync(out) ? fs.statSync(out).size : 0, stdout: r.stdout, stderr: r.stderr };
}

async function buildProposalBundle({ title, topic, content, slides, chart, sources, outputDir, cwd, webQuery }) {
  const dir = path.resolve(outputDir || path.join(cwd || process.cwd(), 'proposal_' + Date.now().toString(36)));
  fs.mkdirSync(dir, { recursive: true });
  const base = safeName(title || topic || 'proposal');
  const files = [];
  const errors = [];

  const docContent = String(content || '').trim() || `# ${title || topic || 'Proposal'}\n\n${topic ? `Topik: ${topic}\n\n` : ''}${Array.isArray(sources) && sources.length ? '## Sumber\n' + sources.map(s => `- ${s}`).join('\n') : ''}`;
  try {
    const doc = await makeDocx({ title: title || topic || 'Proposal', content: docContent, outputPath: path.join(dir, base + '.docx'), cwd });
    files.push({ type: 'docx', ...doc });
  } catch (e) { errors.push({ type: 'docx', error: e.message }); }

  const slideArr = Array.isArray(slides) && slides.length ? slides : [
    { title: title || topic || 'Proposal', bullets: [topic || 'Ringkasan proposal'] },
    { title: 'Ringkasan', bullets: String(docContent).split(/\n+/).map(s => s.replace(/^[-#*>\s]+/, '').trim()).filter(Boolean).slice(0, 5) }
  ];
  try {
    const ppt = await makePptx({ title: title || topic || 'Proposal', slides: slideArr, outputPath: path.join(dir, base + '.pptx'), cwd });
    files.push({ type: 'pptx', ...ppt });
  } catch (e) { errors.push({ type: 'pptx', error: e.message }); }

  if (chart && (Array.isArray(chart.labels) || Array.isArray(chart.values) || Array.isArray(chart.series))) {
    try {
      const ch = await makeChart({ ...chart, outputPath: chart.outputPath || path.join(dir, base + '_chart.png'), cwd });
      files.push({ type: 'chart', ...ch });
    } catch (e) { errors.push({ type: 'chart', error: e.message }); }
  }

  const meta = { ok: true, outputDir: dir, title: title || topic || 'Proposal', topic: topic || '', webQuery: webQuery || '', files, errors, sources: Array.isArray(sources) ? sources : [] };
  try { fs.writeFileSync(path.join(dir, 'bundle.json'), JSON.stringify(meta, null, 2), 'utf8'); } catch {}
  return meta;
}

module.exports = { makeDocx, makePptx, makeChart, makeXlsx, buildProposalBundle };
