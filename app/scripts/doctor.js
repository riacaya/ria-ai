#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const APP_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(APP_DIR, '..');

function ok(msg) { console.log(`[OK]  ${msg}`); }
function warn(msg) { console.log(`[WARN] ${msg}`); warn.count++; }
function bad(msg) { console.log(`[FAIL] ${msg}`); bad.count++; }
warn.count = 0; bad.count = 0;

function cmd(bin, args = ['--version']) {
  const r = spawnSync(bin, args, { encoding: 'utf8', shell: process.platform === 'win32' });
  if (r.error) return { ok: false, error: r.error.message };
  const out = ((r.stdout || '') + (r.stderr || '')).trim().split(/\r?\n/)[0];
  return { ok: r.status === 0, out, status: r.status };
}

console.log('Ria-AI doctor');
console.log('=============');
console.log(`app:  ${APP_DIR}`);
console.log(`root: ${ROOT_DIR}`);
console.log('');

const nodeMajor = Number(process.versions.node.split('.')[0]);
if (nodeMajor >= 18) ok(`Node.js ${process.version} (>= 18)`);
else bad(`Node.js ${process.version} (butuh >= 18)`);

const npm = cmd('npm.cmd', ['--version']);
if (npm.ok) ok(`npm ${npm.out}`); else warn(`npm tidak ditemukan: ${npm.error || npm.status}`);

const git = cmd('git', ['--version']);
if (git.ok) ok(git.out); else warn('git tidak ditemukan (opsional untuk fitur git)');

const py = cmd('python', ['--version']);
if (py.ok) ok(py.out); else warn('python tidak ditemukan (opsional untuk tools PDF/DOCX/XLSX/PPTX/chart)');

const pkg = path.join(APP_DIR, 'package.json');
if (fs.existsSync(pkg)) ok('app/package.json ada'); else bad('app/package.json tidak ditemukan');

const lock = path.join(APP_DIR, 'package-lock.json');
if (fs.existsSync(lock)) ok('app/package-lock.json ada'); else warn('app/package-lock.json tidak ditemukan');

const nmApp = path.join(APP_DIR, 'node_modules');
const nmRoot = path.join(ROOT_DIR, 'node_modules');
if (fs.existsSync(nmApp) || fs.existsSync(nmRoot)) {
  ok(`node_modules ada (${fs.existsSync(nmApp) ? 'app/node_modules' : 'root/node_modules'})`);
} else {
  warn('node_modules belum ada (jalankan: npm install di folder app)');
}

for (const p of ['public/chat.html', 'public/chat.css', 'public/chat.js', 'server.js']) {
  const full = path.join(APP_DIR, p);
  if (fs.existsSync(full)) ok(`file ada: app/${p}`);
  else bad(`file hilang: app/${p}`);
}

for (const p of [path.join(ROOT_DIR, 'API'), path.join(ROOT_DIR, 'data'), path.join(ROOT_DIR, 'workspace')]) {
  const name = path.basename(p);
  if (fs.existsSync(p)) ok(`folder ada: ${name}/`);
  else warn(`folder belum ada: ${name}/ (akan dibuat saat runtime bila perlu)`);
}

const apiCfg = path.join(ROOT_DIR, 'API', 'api.json');
const apiExample = path.join(ROOT_DIR, 'API', 'api.example.json');
if (fs.existsSync(apiCfg)) ok('API/api.json ada');
else if (fs.existsSync(apiExample)) warn('API/api.json belum ada (salin dari API/api.example.json)');
else warn('API/api.json belum ada');

console.log('');
console.log(`Ringkasan: ${bad.count} fail, ${warn.count} warning`);
process.exit(bad.count > 0 ? 1 : 0);
