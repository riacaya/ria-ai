const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const SCAN_DIRS = ['.', 'lib', 'routes', 'services', 'scripts', 'public', 'desktop', 'tests'];
const SKIP_DIRS = new Set(['node_modules', '.git', 'scratch', 'logs']);
const exts = new Set(['.js', '.mjs', '.cjs']);

function walk(dir, out) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith('.') && e.name !== '.stylelintrc.json') {
      // skip hidden except explicit files (none relevant)
    }
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name) || e.name.startsWith('.')) continue;
      walk(full, out);
    } else if (e.isFile()) {
      if (exts.has(path.extname(e.name))) out.push(full);
    }
  }
}

const files = [];
for (const rel of SCAN_DIRS) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) continue;
  const st = fs.statSync(full);
  if (st.isDirectory()) walk(full, files);
  else if (st.isFile() && exts.has(path.extname(full))) files.push(full);
}

// de-dupe and sort
const uniq = [...new Set(files.map(f => path.normalize(f)))].sort();
const rels = uniq.map(f => path.relative(root, f));

let failed = 0;
for (const rel of rels) {
  const full = path.join(root, rel);
  const r = spawnSync(process.execPath, ['--check', full], { stdio: 'pipe', encoding: 'utf8' });
  if (r.status !== 0) {
    failed++;
    process.stderr.write(`SYNTAX ERROR: ${rel}\n`);
    if (r.stderr) process.stderr.write(String(r.stderr).trim() + '\n');
  }
}

if (failed) {
  console.error(`Syntax check failed: ${failed} file(s)`);
  process.exit(1);
}
console.log(`Syntax check OK (${rels.length} files)`);
