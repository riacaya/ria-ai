const fs = require('fs');
const path = require('path');

function parseSymbolsFromText(text, ext) {
  const lines = String(text || '').split(/\r?\n/);
  const symbols = [];
  const add = (kind, name, line, preview) => { if (name) symbols.push({ kind, name, line, preview: String(preview||'').trim().slice(0,200) }); };
  for (let i=0;i<lines.length;i++) {
    const lineNo=i+1; const line=lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#') && ext !== '.py' && ext !== '.sh') { /* keep cheap */ }
    let m;
    if (['.js','.mjs','.cjs','.ts','.tsx','.jsx'].includes(ext)) {
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) continue;
      m=line.match(/\bexport\s+(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/); if (m) add('function', m[1], lineNo, line);
      m=line.match(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/); if (m) add('function', m[1], lineNo, line);
      m=line.match(/\bexport\s+default\s+class\s+([A-Za-z_$][\w$]*)\b/); if (m) add('class', m[1], lineNo, line);
      m=line.match(/\bclass\s+([A-Za-z_$][\w$]*)\b/); if (m) add('class', m[1], lineNo, line);
      m=line.match(/\binterface\s+([A-Za-z_$][\w$]*)\b/); if (m) add('interface', m[1], lineNo, line);
      m=line.match(/\btype\s+([A-Za-z_$][\w$]*)\s*=/); if (m) add('type', m[1], lineNo, line);
      m=line.match(/\b(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/); if (m) add('function', m[1], lineNo, line);
      m=line.match(/\b(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?function\b/); if (m) add('function', m[1], lineNo, line);
      m=line.match(/^(\s*)(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^;\n]*\)\s*\{/); if (m && !['if','for','while','switch','catch','function','constructor'].includes(m[2])) add('method', m[2], lineNo, line);
    } else if (ext === '.py') {
      if (trimmed.startsWith('#')) continue;
      m=line.match(/^(\s*)def\s+([A-Za-z_][\w]*)\s*\(/); if (m) add(m[1].length ? 'method' : 'function', m[2], lineNo, line);
      m=line.match(/^(\s*)class\s+([A-Za-z_][\w]*)\b/); if (m) add('class', m[2], lineNo, line);
    } else if (ext === '.go') {
      m=line.match(/^\s*func\s+(?:\([^)]+\)\s*)?([A-Za-z_][\w]*)\s*\(/); if (m) add('function', m[1], lineNo, line);
      m=line.match(/^\s*type\s+([A-Za-z_][\w]*)\s+(?:struct|interface)\b/); if (m) add('type', m[1], lineNo, line);
    } else if (ext === '.php') {
      m=line.match(/\bfunction\s+([A-Za-z_][\w]*)\s*\(/); if (m) add('function', m[1], lineNo, line);
      m=line.match(/\bclass\s+([A-Za-z_][\w]*)\b/); if (m) add('class', m[1], lineNo, line);
    } else if (ext === '.css' || ext === '.scss') {
      m=line.match(/^\s*([^{}@][^{}]{0,120})\s*\{/); if (m) add('selector', m[1].trim(), lineNo, line);
    } else if (ext === '.html') {
      m=line.match(/\bid=["']([^"']+)["']/); if (m) add('id', m[1], lineNo, line);
    }
  }
  return symbols;
}

async function readTextSafe(file, maxBytes=300000) {
  try {
    const st = await fs.promises.stat(file);
    if (!st.isFile()) return null;
    const fh = await fs.promises.open(file, 'r');
    try {
      const len = Math.min(st.size, maxBytes);
      const buf = Buffer.alloc(len);
      await fh.read(buf, 0, len, 0);
      if (buf.includes(0)) return null;
      return { text: buf.toString('utf8'), truncated: st.size > maxBytes, size: st.size };
    } finally { await fh.close(); }
  } catch { return null; }
}

async function extractSymbolsFromFile(filePath, maxBytes=200000) {
  const ext = path.extname(filePath).toLowerCase();
  const r = await readTextSafe(filePath, maxBytes);
  if (!r || !r.text) return { ok: true, file: filePath, ext, symbols: [], skipped: true };
  return { ok: true, file: filePath, ext, symbols: parseSymbolsFromText(r.text, ext), truncated: !!r.truncated };
}

module.exports = { parseSymbolsFromText, extractSymbolsFromFile, readTextSafe };
