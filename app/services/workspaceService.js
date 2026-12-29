const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { runProcess, normalizeIgnore, cacheGet, cacheSet, dirSignature } = require('./scanService');



function inspectBinaryFileSync(resolved, ext, stat) {
  const { spawnSync } = require('child_process');
  const isExeLike = ['.exe', '.dll', '.sys', '.ocx', '.scr', '.drv'].includes(ext);
  const lines = [];
  lines.push('File: ' + resolved);
  lines.push('Size: ' + stat.size + ' bytes');
  lines.push('Modified: ' + stat.mtime.toISOString());
  lines.push('Created: ' + stat.birthtime.toISOString());
  lines.push('Extension: ' + (ext || '(none)'));

  if (isExeLike && process.platform === 'win32') {
    try {
      const ps = spawnSync('powershell.exe', ['-NoProfile', '-Command',
        "$p = $args[0]; $i = Get-Item -LiteralPath $p; $v = $i.VersionInfo; " +
        "$o = [ordered]@{ FileName=$v.OriginalFilename; ProductName=$v.ProductName; ProductVersion=$v.ProductVersion; FileVersion=$v.FileVersion; CompanyName=$v.CompanyName; Description=$v.FileDescription; InternalName=$v.InternalName; Language=$v.Language; Copyright=$v.LegalCopyright }; " +
        "$o | ConvertTo-Json -Compress"
      , resolved], { encoding: 'utf8', windowsHide: true, timeout: 10000, maxBuffer: 1024 * 1024 });
      const out = (ps.stdout || '').trim();
      if (out) {
        const meta = JSON.parse(out);
        lines.push('');
        lines.push('[Version Info]');
        for (const [k, v] of Object.entries(meta || {})) {
          if (v !== null && v !== undefined && String(v).trim() !== '') lines.push(k + ': ' + v);
        }
      }
    } catch {}
  }

  // Deep PE + disassembly + strings via Python
  try {
    const py = "import sys,json\n" +
      "p=sys.argv[1]\n" +
      "res={'pe':{},'imports':[],'exports':[],'sections':[],'pyinstaller':None,'strings':[],'disasm':[]}\n" +
      "try:\n" +
      "    data=open(p,'rb').read()\n" +
      "except Exception as e:\n" +
      "    print(json.dumps({'error':str(e)})); raise SystemExit\n" +
      "is_pe = data[:2]==b'MZ' and len(data)>0x3C\n" +
      "entry_va=None; text_bytes=None; text_va=None; arch='x64'\n" +
      "if is_pe:\n" +
      "    try:\n" +
      "        import pefile\n" +
      "        pe=pefile.PE(p, fast_load=False)\n" +
      "        res['pe']['machine']=hex(pe.FILE_HEADER.Machine)\n" +
      "        res['pe']['timestamp']=int(pe.FILE_HEADER.TimeDateStamp)\n" +
      "        res['pe']['sections']=int(pe.FILE_HEADER.NumberOfSections)\n" +
      "        res['pe']['characteristics']=hex(pe.FILE_HEADER.Characteristics)\n" +
      "        try: res['pe']['subsystem']=int(pe.OPTIONAL_HEADER.Subsystem)\n" +
      "        except Exception: pass\n" +
      "        try: res['pe']['entrypoint']=hex(pe.OPTIONAL_HEADER.AddressOfEntryPoint)\n" +
      "        except Exception: pass\n" +
      "        try: res['pe']['image_base']=hex(pe.OPTIONAL_HEADER.ImageBase)\n" +
      "        except Exception: pass\n" +
      "        try: res['pe']['is_dll']=bool(pe.is_dll())\n" +
      "        except Exception: pass\n" +
      "        try: res['pe']['is_exe']=bool(pe.is_exe())\n" +
      "        except Exception: pass\n" +
      "        machine = pe.FILE_HEADER.Machine\n" +
      "        arch = 'x86' if machine == 0x14c else ('x64' if machine == 0x8664 else 'x64')\n" +
      "        try:\n" +
      "            entry_va = pe.OPTIONAL_HEADER.ImageBase + pe.OPTIONAL_HEADER.AddressOfEntryPoint\n" +
      "        except Exception: entry_va=None\n" +
      "        for sct in pe.sections[:30]:\n" +
      "            try:\n" +
      "                name=sct.Name.rstrip(b'\\x00').decode('utf-8',errors='ignore')\n" +
      "                res['sections'].append({'name':name,'virtual_size':int(sct.Misc_VirtualSize),'raw_size':int(sct.SizeOfRawData),'entropy':round(float(sct.get_entropy()),3)})\n" +
      "                if name == '.text' and text_bytes is None:\n" +
      "                    text_bytes = sct.get_data()[:4096]\n" +
      "                    text_va = pe.OPTIONAL_HEADER.ImageBase + sct.VirtualAddress\n" +
      "            except Exception: pass\n" +
      "        try:\n" +
      "            if hasattr(pe,'DIRECTORY_ENTRY_IMPORT'):\n" +
      "                for entry in pe.DIRECTORY_ENTRY_IMPORT[:40]:\n" +
      "                    dll=entry.dll.decode('utf-8',errors='ignore') if entry.dll else ''\n" +
      "                    funcs=[]\n" +
      "                    for imp in entry.imports[:20]:\n" +
      "                        if imp.name: funcs.append(imp.name.decode('utf-8',errors='ignore'))\n" +
      "                        elif imp.ordinal: funcs.append(f'ordinal:{imp.ordinal}')\n" +
      "                    res['imports'].append({'dll':dll,'count':len(entry.imports),'sample':funcs[:15]})\n" +
      "        except Exception: pass\n" +
      "        try:\n" +
      "            if hasattr(pe,'DIRECTORY_ENTRY_EXPORT'):\n" +
      "                exps=[]\n" +
      "                for exp in pe.DIRECTORY_ENTRY_EXPORT.symbols[:80]:\n" +
      "                    nm=exp.name.decode('utf-8',errors='ignore') if exp.name else f'ordinal:{exp.ordinal}'\n" +
      "                    exps.append(nm)\n" +
      "                res['exports']=exps\n" +
      "        except Exception: pass\n" +
      "        pe.close()\n" +
      "    except Exception as e:\n" +
      "        res['pe']['error']=str(e)\n" +
      "    # PyInstaller detection\n" +
      "    try:\n" +
      "        marker=b'pyinstaller'\n" +
      "        mei=b'MEI\\x0c\\x0b\\x0a\\x0b\\x0e'\n" +
      "        is_pyi = (marker in data.lower()) or (mei in data)\n" +
      "        if is_pyi:\n" +
      "            res['pyinstaller']={'detected':True,'note':'Terdeteksi tanda PyInstaller di binary.'}\n" +
      "    except Exception: pass\n" +
      "    # Disassembly (Capstone)\n" +
      "    try:\n" +
      "        if text_bytes and text_va:\n" +
      "            from capstone import Cs, CS_ARCH_X86, CS_MODE_64, CS_MODE_32\n" +
      "            md = Cs(CS_ARCH_X86, CS_MODE_64 if arch=='x64' else CS_MODE_32)\n" +
      "            count=0\n" +
      "            for ins in md.disasm(text_bytes, text_va):\n" +
      "                res['disasm'].append(f\"0x{ins.address:x}:\\t{ins.mnemonic}\\t{ins.op_str}\")\n" +
      "                count+=1\n" +
      "                if count>=200: break\n" +
      "    except Exception as e:\n" +
      "        res['disasm_error']=str(e)\n" +
      "else:\n" +
      "    res['pe']['signature']='(not PE/MZ)'\n" +
      "# strings\n" +
      "cur=[]; out=[]\n" +
      "for b in data[:2*1024*1024]:\n" +
      "    if 32<=b<=126:\n" +
      "        cur.append(chr(b))\n" +
      "    else:\n" +
      "        if len(cur)>=4:\n" +
      "            s=''.join(cur)\n" +
      "            if any(c.isalpha() for c in s): out.append(s)\n" +
      "            if len(out)>=120: break\n" +
      "        cur=[]\n" +
      "if len(cur)>=4 and len(out)<120:\n" +
      "    s=''.join(cur)\n" +
      "    if any(c.isalpha() for c in s): out.append(s)\n" +
      "res['strings']=out[:120]\n" +
      "print(json.dumps(res))\n";
    const r = spawnSync('python', ['-c', py, resolved], { encoding: 'utf8', windowsHide: true, timeout: 45000, maxBuffer: 8 * 1024 * 1024 });
    const stdout = (r.stdout || '').trim();
    if (stdout) {
      const info = JSON.parse(stdout.split(/\r?\n/).filter(Boolean).pop());
      if (info && info.pe && Object.keys(info.pe).length) {
        lines.push('');
        lines.push('[PE Header]');
        for (const [k, v] of Object.entries(info.pe)) lines.push(k + ': ' + v);
      }
      if (info && Array.isArray(info.sections) && info.sections.length) {
        lines.push('');
        lines.push('[Sections]');
        for (const s of info.sections.slice(0, 30)) lines.push(`${s.name} | vsize=${s.virtual_size} raw=${s.raw_size} entropy=${s.entropy}`);
      }
      if (info && Array.isArray(info.imports) && info.imports.length) {
        lines.push('');
        lines.push('[Imports] (sample)');
        for (const imp of info.imports.slice(0, 30)) {
          lines.push(`- ${imp.dll} (${imp.count})`);
          if (imp.sample && imp.sample.length) lines.push(`  ${imp.sample.slice(0, 15).join(', ')}`);
        }
      }
      if (info && Array.isArray(info.exports) && info.exports.length) {
        lines.push('');
        lines.push('[Exports] (sample)');
        for (const e of info.exports.slice(0, 80)) lines.push(String(e));
      }
      if (info && info.pyinstaller && info.pyinstaller.detected) {
        lines.push('');
        lines.push('[PyInstaller]');
        lines.push(info.pyinstaller.note || 'Detected');
      }
      if (info && Array.isArray(info.disasm) && info.disasm.length) {
        lines.push('');
        lines.push('[Disassembly] (.text, max 200 instructions)');
        for (const d of info.disasm.slice(0, 200)) lines.push(String(d));
      } else if (info && info.disasm_error) {
        lines.push('');
        lines.push('[Disassembly error] ' + String(info.disasm_error));
      }
      if (info && Array.isArray(info.strings) && info.strings.length) {
        lines.push('');
        lines.push('[Strings sample] (max 120, scan 2MB)');
        for (const s of info.strings.slice(0, 120)) lines.push(s);
      }
    }
  } catch {}

  const content = lines.join('\n');
  return { content: content.slice(0, 300000), note: isExeLike ? 'File biner executable (metadata/PE/imports/disassembly/strings).' : 'File biner (metadata/strings).' };
}
function extractOfficeTextSync(resolved, ext, maxChars = 200000) {
  const { spawnSync } = require('child_process');
  let py = '';
  if (ext === '.docx') {
    py = [
      "import sys,json",
      "from docx import Document",
      "p=sys.argv[1]; limit=int(sys.argv[2])",
      "doc=Document(p)",
      "parts=[]",
      "for para in doc.paragraphs:",
      "    t=(para.text or '').strip()",
      "    if t: parts.append(t)",
      "for tbl in doc.tables:",
      "    for row in tbl.rows:",
      "        cells=[(c.text or '').strip() for c in row.cells]",
      "        line=' | '.join([c for c in cells if c])",
      "        if line: parts.append(line)",
      "text='\\\n'.join(parts).strip()",
      "if len(text)>limit: text=text[:limit]+'\\\n...[dipotong]'",
      "print(json.dumps({'ok':True,'text':text}))",
    ].join('\n');
  } else if (ext === '.xlsx' || ext === '.xls') {
    py = [
      "import sys,json",
      "from openpyxl import load_workbook",
      "p=sys.argv[1]; limit=int(sys.argv[2])",
      "wb=load_workbook(p,data_only=True)",
      "parts=[]",
      "for name in wb.sheetnames[:10]:",
      "    ws=wb[name]",
      "    parts.append(f'## Sheet: {name}')",
      "    for ri,row in enumerate(ws.iter_rows(min_row=1,max_row=200,max_col=30,values_only=True), start=1):",
      "        vals=[('' if v is None else str(v)).strip() for v in row]",
      "        if all(v=='' for v in vals): continue",
      "        parts.append(' | '.join(vals).rstrip())",
      "text='\\\n'.join(parts).strip()",
      "if len(text)>limit: text=text[:limit]+'\\\n...[dipotong]'",
      "print(json.dumps({'ok':True,'text':text}))",
    ].join('\n');
  } else if (ext === '.pptx') {
    py = [
      "import sys,json,zipfile,re",
      "from xml.etree import ElementTree as ET",
      "p=sys.argv[1]; limit=int(sys.argv[2])",
      "ns={'a':'http://schemas.openxmlformats.org/drawingml/2006/main'}",
      "parts=[]",
      "with zipfile.ZipFile(p) as z:",
      "    slides=sorted([n for n in z.namelist() if re.match(r'ppt/slides/slide\\d+\\.xml$',n)], key=lambda x:int(re.search(r'(\\d+)',x).group(1)))",
      "    for idx,name in enumerate(slides, start=1):",
      "        try:",
      "            root=ET.fromstring(z.read(name))",
      "        except Exception:",
      "            continue",
      "        parts.append(f'## Slide {idx}')",
      "        for t in root.findall('.//a:t', ns):",
      "            if t.text and t.text.strip(): parts.append(t.text.strip())",
      "text='\\\n'.join(parts).strip()",
      "if len(text)>limit: text=text[:limit]+'\\\n...[dipotong]'",
      "print(json.dumps({'ok':True,'text':text}))",
    ].join('\n');
  } else if (ext === '.csv') {
    py = [
      "import sys,json,csv",
      "p=sys.argv[1]; limit=int(sys.argv[2])",
      "parts=[]",
      "with open(p,'r',encoding='utf-8',errors='ignore',newline='') as f:",
      "    for i,row in enumerate(csv.reader(f)):",
      "        parts.append(' | '.join(row[:30]))",
      "        if i>=500: break",
      "text='\\\n'.join(parts).strip()",
      "if len(text)>limit: text=text[:limit]+'\\\n...[dipotong]'",
      "print(json.dumps({'ok':True,'text':text}))",
    ].join('\n');
  } else {
    return null;
  }
  const r = spawnSync('python', ['-c', py, resolved, String(maxChars)], { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 6 * 1024 * 1024 });
  if (r.error) return null;
  const stdout = (r.stdout || '').trim();
  if (!stdout) return null;
  try {
    const lines = stdout.split(/\r?\n/).filter(Boolean);
    return JSON.parse(lines[lines.length - 1]);
  } catch { return null; }
}
function extractPdfTextSync(resolved, maxChars = 200000) {
  const { spawnSync } = require('child_process');
  const py = [
    "import sys, json",
    "p = sys.argv[1]",
    "limit = int(sys.argv[2])",
    "text = ''",
    "pages = None",
    "# Try PyMuPDF (fitz) first - usually best for layout/text PDFs",
    "try:",
    "    import fitz",
    "    doc = fitz.open(p)",
    "    pages = len(doc)",
    "    parts=[]",
    "    total=0",
    "    for page in doc:",
    "        t = page.get_text() or ''",
    "        if t:",
    "            parts.append(t)",
    "            total += len(t)",
    "        if total >= limit:",
    "            break",
    "    text = '\\\n'.join(parts).strip()",
    "except Exception:",
    "    text = ''",
    "# Fallback: pypdf",
    "if not text.strip():",
    "    try:",
    "        from pypdf import PdfReader",
    "        reader = PdfReader(p)",
    "        pages = len(reader.pages)",
    "        parts=[]",
    "        total=0",
    "        for page in reader.pages:",
    "            try:",
    "                t = page.extract_text() or ''",
    "            except Exception:",
    "                t = ''",
    "            if t:",
    "                parts.append(t)",
    "                total += len(t)",
    "            if total >= limit:",
    "                break",
    "        text = '\\\n'.join(parts).strip()",
    "    except Exception:",
    "        pass",
    "# Fallback: pdfplumber",
    "if not text.strip():",
    "    try:",
    "        import pdfplumber",
    "        with pdfplumber.open(p) as pdf:",
    "            pages = len(pdf.pages)",
    "            parts=[]",
    "            total=0",
    "            for page in pdf.pages:",
    "                try:",
    "                    t = page.extract_text() or ''",
    "                except Exception:",
    "                    t = ''",
    "                if t:",
    "                    parts.append(t)",
    "                    total += len(t)",
    "                if total >= limit:",
    "                    break",
    "            text = '\\\n'.join(parts).strip()",
    "    except Exception:",
    "        pass",
    "if len(text) > limit:",
    "    text = text[:limit] + '\\\n...[dipotong]'",
    "print(json.dumps({'ok': True, 'pages': pages, 'text': text}))",
  ].join('\n');
  const r = spawnSync('python', ['-c', py, resolved, String(maxChars)], { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 6 * 1024 * 1024 });
  if (r.error) return null;
  const stdout = (r.stdout || '').trim();
  if (!stdout) return null;
  try {
    // take last JSON line in case of warnings
    const lines = stdout.split(/\r?\n/).filter(Boolean);
    const out = JSON.parse(lines[lines.length - 1]);
    if (out && out.ok) return out;
  } catch {}
  return null;
}

function readFileOrDir({ inputPath, maxBytes = 200000 }) {
  if (!inputPath || !String(inputPath).trim()) {
    const err = new Error('Path file kosong.'); err.statusCode = 400; throw err;
  }
  const resolved = path.resolve(String(inputPath).trim());
  if (!fs.existsSync(resolved)) {
    const err = new Error('File tidak ditemukan: ' + resolved); err.statusCode = 404; throw err;
  }
  const stat = fs.statSync(resolved);
  if (stat.isDirectory()) {
    const items = fs.readdirSync(resolved).slice(0, 200).map((name) => {
      const p = path.join(resolved, name);
      const st = fs.statSync(p);
      return { name, type: st.isDirectory() ? 'dir' : 'file', size: st.size };
    });
    return { ok: true, path: resolved, type: 'dir', items };
  }
  const limit = Math.min(Math.max(Number(maxBytes) || 200000, 1000), 2000000);
  const ext = path.extname(resolved).toLowerCase();

  if (ext === '.pdf') {
    const extracted = extractPdfTextSync(resolved, limit);
    if (extracted && typeof extracted.text === 'string' && extracted.text.trim()) {
      return { ok: true, path: resolved, type: 'file', binary: false, format: 'pdf', pages: extracted.pages || null, size: stat.size, content: extracted.text };
    }
    return { ok: true, path: resolved, type: 'file', binary: true, format: 'pdf', size: stat.size, note: 'PDF terdeteksi, tapi teks tidak bisa diekstrak (mungkin scan/gambar).' };
  }

  if (['.docx', '.xlsx', '.xls', '.pptx', '.csv'].includes(ext)) {
    const extracted = extractOfficeTextSync(resolved, ext, limit);
    if (extracted && typeof extracted.text === 'string' && extracted.text.trim()) {
      return { ok: true, path: resolved, type: 'file', binary: false, format: ext.replace('.', ''), size: stat.size, content: extracted.text };
    }
    return { ok: true, path: resolved, type: 'file', binary: true, format: ext.replace('.', ''), size: stat.size, note: 'File office terdeteksi, tapi teks tidak bisa diekstrak.' };
  }

  const buf = fs.readFileSync(resolved);
  const sliced = buf.slice(0, limit);
  const isProbablyText = !sliced.includes(0);
  if (!isProbablyText) {
    const binInfo = inspectBinaryFileSync(resolved, ext, stat);
    if (binInfo && binInfo.content) {
      return { ok: true, path: resolved, type: 'file', binary: true, format: ext.replace('.', '') || 'binary', size: stat.size, content: binInfo.content, note: binInfo.note || 'File biner (ringkasan metadata/strings).' };
    }
    return { ok: true, path: resolved, type: 'file', binary: true, size: stat.size, note: 'File biner (tidak ditampilkan sebagai teks).' };
  }
  return { ok: true, path: resolved, type: 'file', binary: false, size: stat.size, content: sliced.toString('utf8') };
}

function writeFile({ inputPath, content }) {
  const resolved = path.resolve(String(inputPath || '').trim());
  if (!resolved) { const err = new Error('Path kosong.'); err.statusCode = 400; throw err; }
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, String(content ?? ''), 'utf8');
  const stat = fs.statSync(resolved);
  return { ok: true, path: resolved, bytes: stat.size };
}

function editFile({ inputPath, oldText, newText }) {
  const resolved = path.resolve(String(inputPath || '').trim());
  if (!resolved) { const err = new Error('Path kosong.'); err.statusCode = 400; throw err; }
  if (!fs.existsSync(resolved)) { const err = new Error('File tidak ditemukan: ' + resolved); err.statusCode = 404; throw err; }
  const content = fs.readFileSync(resolved, 'utf8');
  const needle = String(oldText ?? '');
  if (!needle) { const err = new Error('oldText kosong.'); err.statusCode = 400; throw err; }
  if (!content.includes(needle)) {
    const err = new Error('oldText tidak ditemukan di file.'); err.statusCode = 400; throw err;
  }
  const updated = content.replace(needle, String(newText ?? ''));
  fs.writeFileSync(resolved, updated, 'utf8');
  return { ok: true, path: resolved, replaced: updated !== content };
}

function decodeCursor(cursor) {
  try {
    if (cursor === undefined || cursor === null || cursor === '') return null;
    const raw = Buffer.from(String(cursor), 'base64').toString('utf8');
    const obj = JSON.parse(raw);
    const o = Number(obj && obj.o);
    return Number.isFinite(o) && o >= 0 ? Math.floor(o) : null;
  } catch { return null; }
}
function encodeCursor(offset) {
  const o = Number(offset);
  if (!Number.isFinite(o) || o < 0) return null;
  return Buffer.from(JSON.stringify({ o: Math.floor(o) }), 'utf8').toString('base64');
}

async function listDir({ inputPath, workspaceDir, limit = 400, offset = 0, cursor = null }) {
  const resolved = path.resolve((inputPath && String(inputPath).trim()) ? String(inputPath).trim() : workspaceDir);
  let stat;
  try { stat = await fs.promises.stat(resolved); } catch (e) {
    const err = new Error('Folder tidak ditemukan: ' + resolved); err.statusCode = 404; throw err;
  }
  if (!stat.isDirectory()) {
    const err = new Error('Bukan folder: ' + resolved); err.statusCode = 400; throw err;
  }
  const max = Math.min(Math.max(Number(limit) || 400, 1), 2000);
  const off0 = decodeCursor(cursor);
  const off = Math.max(Number(off0 ?? offset) || 0, 0);
  const sig = `${stat.mtimeMs}|${stat.size}`;
  const cacheKey = `listDir:${resolved}:${off}:${max}:${sig}`;
  const cached = cacheGet(cacheKey);
  if (cached) return { ...cached, cached: true };

  const entries = await fs.promises.readdir(resolved, { withFileTypes: true });
  const total = entries.length;
  const sliced = entries.slice(off, off + max);
  const items = await Promise.all(sliced.map(async (ent) => {
    const pth = path.join(resolved, ent.name);
    try {
      const st = await fs.promises.stat(pth);
      return { name: ent.name, type: st.isDirectory() ? 'dir' : 'file', size: st.size, path: pth, mtimeMs: st.mtimeMs || 0 };
    } catch {
      return { name: ent.name, type: ent.isDirectory() ? 'dir' : 'file', size: 0, path: pth, mtimeMs: 0 };
    }
  }));
  items.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : (a.type === 'dir' ? -1 : 1)));
  const parent = path.dirname(resolved);
  const nextOffset = (off + sliced.length < total) ? (off + sliced.length) : null;
  const result = { ok: true, path: resolved, parent: parent && parent !== resolved ? parent : null, items, total, offset: off, limit: max, truncated: nextOffset !== null, nextOffset, nextCursor: encodeCursor(nextOffset) };
  cacheSet(cacheKey, result);
  return result;
}

async function searchFiles({ rootPath, query, limit = 50, offset = 0, cursor = null, maxDepth = 8, maxFiles = 5000, timeBudgetMs = 8000 }) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) { const err = new Error('Query kosong.'); err.statusCode = 400; throw err; }
  const root = path.resolve(rootPath);
  const maxResults = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const off0 = decodeCursor(cursor);
  const off = Math.max(Number(off0 ?? offset) || 0, 0);
  const want = maxResults + off;
  const results = [];
  let scanned = 0;
  let truncated = false;
  const startedAt = Date.now();

  const { walkWorkspace } = require('./walker');
  const w = await walkWorkspace({ rootPath: root, maxDepth, maxFiles, timeBudgetMs, includeDirs: true });
  scanned = w.scannedFiles + w.scannedDirs;
  truncated = !!w.truncated;
  for (const item of w.items) {
    const nameLower = String(item.name || '').toLowerCase();
    if (nameLower.includes(q)) {
      results.push({ type: item.type, path: item.path, name: item.name, relPath: item.rel });
      if (results.length >= want + 1) { truncated = true; break; }
    }
  }

  const paged = results.slice(off, off + maxResults);
  const nextOffset = (off + paged.length < results.length) ? (off + paged.length) : null;
  return { ok: true, root, query: q, results: paged, scanned, truncated: truncated || nextOffset !== null, elapsedMs: Date.now() - startedAt, limit: maxResults, offset: off, totalMatched: results.length, nextOffset, nextCursor: encodeCursor(nextOffset) };
}

function openPath({ inputPath }) {
  if (!inputPath || !String(inputPath).trim()) {
    const err = new Error('Path kosong.'); err.statusCode = 400; throw err;
  }
  const resolved = path.resolve(String(inputPath).trim());
  const ext = path.extname(resolved).toLowerCase();

  // Jalankan script langsung agar tidak kena prompt "Open with" / tidak cuma dibuka di Notepad.
  if (ext === '.ps1') {
    const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', resolved], {
      cwd: path.dirname(resolved),
      windowsHide: false,
      detached: true,
      stdio: 'ignore',
      env: { ...process.env }
    });
    child.unref();
    return { ok: true, path: resolved, openedWith: 'powershell.exe' };
  }

  if (ext === '.cmd' || ext === '.bat') {
    const child = spawn('cmd.exe', ['/c', resolved], {
      cwd: path.dirname(resolved),
      windowsHide: false,
      detached: true,
      stdio: 'ignore',
      env: { ...process.env }
    });
    child.unref();
    return { ok: true, path: resolved, openedWith: 'cmd.exe' };
  }

  const child = spawn('explorer.exe', [resolved], { windowsHide: true, detached: true, stdio: 'ignore' });
  child.unref();
  return { ok: true, path: resolved, openedWith: 'explorer.exe' };
}



function mkdirp({ inputPath }) {
  if (!inputPath || !String(inputPath).trim()) { const err = new Error('Path kosong.'); err.statusCode = 400; throw err; }
  const resolved = path.resolve(String(inputPath).trim());
  fs.mkdirSync(resolved, { recursive: true });
  return { ok: true, path: resolved };
}

function deletePath({ inputPath, recursive = false }) {
  if (!inputPath || !String(inputPath).trim()) { const err = new Error('Path kosong.'); err.statusCode = 400; throw err; }
  const resolved = path.resolve(String(inputPath).trim());
  if (!fs.existsSync(resolved)) { const err = new Error('Path tidak ditemukan: ' + resolved); err.statusCode = 404; throw err; }
  fs.rmSync(resolved, { recursive: Boolean(recursive), force: false });
  return { ok: true, path: resolved };
}

function movePath({ from, to }) {
  if (!from || !to) { const err = new Error('from/to wajib diisi.'); err.statusCode = 400; throw err; }
  const src = path.resolve(String(from).trim());
  const dst = path.resolve(String(to).trim());
  if (!fs.existsSync(src)) { const err = new Error('Sumber tidak ditemukan: ' + src); err.statusCode = 404; throw err; }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.renameSync(src, dst);
  return { ok: true, from: src, to: dst };
}

function copyPath({ from, to, recursive = true }) {
  if (!from || !to) { const err = new Error('from/to wajib diisi.'); err.statusCode = 400; throw err; }
  const src = path.resolve(String(from).trim());
  const dst = path.resolve(String(to).trim());
  if (!fs.existsSync(src)) { const err = new Error('Sumber tidak ditemukan: ' + src); err.statusCode = 404; throw err; }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.cpSync(src, dst, { recursive: Boolean(recursive), force: false, errorOnExist: false });
  return { ok: true, from: src, to: dst };
}

function appendFile({ inputPath, content }) {
  if (!inputPath || !String(inputPath).trim()) { const err = new Error('Path kosong.'); err.statusCode = 400; throw err; }
  const resolved = path.resolve(String(inputPath).trim());
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.appendFileSync(resolved, String(content || ''), 'utf8');
  return { ok: true, path: resolved, bytes: Buffer.byteLength(String(content || ''), 'utf8') };
}

async function searchText({ rootPath, query, limit = 50, offset = 0, cursor = null, fileGlob = '', timeBudgetMs = 15000 }) {
  const q = String(query || '').trim();
  if (!q) { const err = new Error('Query kosong.'); err.statusCode = 400; throw err; }
  const root = path.resolve(rootPath);
  const maxResults = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const off0 = decodeCursor(cursor);
  const off = Math.max(Number(off0 ?? offset) || 0, 0);
  const want = maxResults + off;
  const glob = String(fileGlob || '').trim() || '*.*';
  const results = [];

  const pack = (engine, extra = {}) => {
    const paged = results.slice(off, off + maxResults);
    const nextOffset = (off + paged.length < results.length) ? (off + paged.length) : null;
    return { ok:true, root, query:q, engine, results:paged, truncated: results.length >= want || nextOffset !== null || !!extra.truncated, offset: off, limit: maxResults, nextOffset, nextCursor: encodeCursor(nextOffset), ...extra };
  };

  // Prefer git grep (fast, respects ignore)
  try {
    const args = ['-C', root, 'grep', '-n', '-I', '--max-count', '3', '-e', q];
    if (glob && glob !== '*.*') args.push('--', glob);
    const r = await runProcess('git', args, { cwd: root, timeoutMs: Math.min(timeBudgetMs, 12000), maxBuffer: 4 * 1024 * 1024 });
    if (r.stdout) {
      const lines = String(r.stdout).split(/\r?\n/);
      for (const line of lines) {
        if (results.length >= want) break;
        const m = line.match(/^([^:]+):(\d+):(.*)$/);
        if (!m) continue;
        const rel = m[1].replace(/\\/g, '/');
        const full = path.isAbsolute(m[1]) ? m[1] : path.join(root, m[1]);
        results.push({ path: full, relPath: rel, line: Number(m[2]), preview: String(m[3] || '').trim().slice(0, 300) });
      }
      if (results.length) return pack('git-grep');
    }
  } catch {}

  // Fallback: ripgrep if available
  try {
    const args = ['--line-number', '--no-heading', '--color', 'never', '--max-count', '3', '--hidden'];
    for (const d of normalizeIgnore()) args.push('--glob', '!' + d + '/**');
    if (glob && glob !== '*.*') args.push('--glob', glob);
    args.push('--', q, root);
    const r = await runProcess('rg', args, { cwd: root, timeoutMs: Math.min(timeBudgetMs, 12000), maxBuffer: 4 * 1024 * 1024 });
    if (r.stdout) {
      const lines = String(r.stdout).split(/\r?\n/);
      for (const line of lines) {
        if (results.length >= want) break;
        const m = line.match(/^(.*?):(\d+):(.*)$/);
        if (!m) continue;
        const full = path.isAbsolute(m[1]) ? m[1] : path.join(root, m[1]);
        results.push({ path: full, relPath: path.relative(root, full).replace(/\\/g, '/'), line: Number(m[2]), preview: String(m[3] || '').trim().slice(0, 300) });
      }
      if (results.length || r.code === 0 || r.code === 1) return pack('rg');
    }
  } catch {}

  // Safe fallback: filename search only (no full content read)
  const fallback = await searchFiles({ rootPath: root, query: q, limit: maxResults, offset: off, maxDepth: 6, maxFiles: 3000, timeBudgetMs: Math.min(timeBudgetMs, 8000) });
  return { ok:true, root, query:q, engine:'filename-fallback', results: (fallback.results||[]).map(r => ({ path: r.path, relPath: path.relative(root, r.path).replace(/\\/g,'/'), line: null, preview: r.type === 'dir' ? '[dir match]' : '[filename match]' })), truncated: !!fallback.truncated, note: 'Text search engine unavailable; returned filename matches only.', offset: off, limit: maxResults, nextOffset: fallback.nextOffset || null, nextCursor: encodeCursor(fallback.nextOffset || null) };
}

module.exports = { readFileOrDir, listDir, writeFile, editFile, searchFiles, searchText, openPath, mkdirp, deletePath, movePath, copyPath, appendFile };

