const { spawnSync } = require('child_process');
const path = require('path');

function escHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wrapHtml(title, body, note) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escHtml(title)}</title>
<style>
  body{font-family:Arial,Helvetica,sans-serif;margin:16px;color:#111;background:#fff;line-height:1.45}
  h1,h2,h3{margin:0 0 10px}
  .note{font-size:12px;color:#666;margin-bottom:12px}
  table{border-collapse:collapse;width:100%;margin:10px 0;font-size:13px}
  th,td{border:1px solid #ccc;padding:6px 8px;vertical-align:top;text-align:left}
  th{background:#f3f3f3}
  pre{white-space:pre-wrap;word-break:break-word}
  .slide{border:1px solid #ddd;padding:10px;margin:10px 0;border-radius:6px}
  .sheet-title{margin-top:18px}
</style>
</head>
<body>
  <h2>${escHtml(title)}</h2>
  ${note ? `<div class="note">${escHtml(note)}</div>` : ''}
  ${body}
</body>
</html>`;
}

function runPythonJson(py, args, timeout = 30000) {
  const r = spawnSync('python', ['-c', py, ...args], {
    encoding: 'utf8',
    windowsHide: true,
    timeout,
    maxBuffer: 10 * 1024 * 1024,
  });
  if (r.error) return { ok: false, error: r.error.message };
  const stdout = (r.stdout || '').trim();
  if (!stdout) return { ok: false, error: (r.stderr || '').trim() || 'No output' };
  try {
    const lines = stdout.split(/\r?\n/).filter(Boolean);
    return JSON.parse(lines[lines.length - 1]);
  } catch (e) {
    return { ok: false, error: 'Invalid JSON output', raw: stdout.slice(0, 500) };
  }
}

function previewDocxHtml(filePath) {
  const py = `
import sys, json, html
from docx import Document
p = sys.argv[1]
doc = Document(p)
parts = []
# paragraphs
for para in doc.paragraphs:
    t = (para.text or '').rstrip()
    if not t:
        parts.append('<p></p>')
        continue
    style = (para.style.name or '').lower() if para.style else ''
    esc = html.escape(t)
    if 'heading 1' in style:
        parts.append('<h1>'+esc+'</h1>')
    elif 'heading 2' in style:
        parts.append('<h2>'+esc+'</h2>')
    elif 'heading 3' in style:
        parts.append('<h3>'+esc+'</h3>')
    elif 'list' in style:
        parts.append('<p>• '+esc+'</p>')
    else:
        parts.append('<p>'+esc+'</p>')
# tables
for tbl in doc.tables:
    parts.append('<table>')
    for i, row in enumerate(tbl.rows):
        parts.append('<tr>')
        for cell in row.cells:
            tag = 'th' if i == 0 else 'td'
            parts.append('<'+tag+'>'+html.escape((cell.text or '').strip())+'</'+tag+'>')
        parts.append('</tr>')
    parts.append('</table>')
print(json.dumps({'ok': True, 'html': '\\n'.join(parts)}))
`;
  const out = runPythonJson(py, [filePath]);
  if (out && out.ok && typeof out.html === 'string') {
    return wrapHtml(path.basename(filePath), out.html || '<p>(Kosong)</p>', 'Preview DOCX (konversi sederhana ke HTML).');
  }
  return wrapHtml(path.basename(filePath), `<pre>${escHtml(out && out.error ? out.error : 'Gagal preview DOCX')}</pre>`, 'Preview DOCX gagal.');
}

function previewXlsxHtml(filePath) {
  const py = `
import sys, json, html
from openpyxl import load_workbook
p = sys.argv[1]
wb = load_workbook(p, data_only=True, read_only=False)
parts = []
for name in wb.sheetnames[:10]:
    ws = wb[name]
    parts.append('<h3 class="sheet-title">'+html.escape(str(name))+'</h3>')
    parts.append('<table>')
    max_rows = 200
    max_cols = 30
    rows = list(ws.iter_rows(min_row=1, max_row=max_rows, max_col=max_cols, values_only=True))
    # trim empty trailing cols/rows
    if not rows:
        parts.append('<tr><td>(Sheet kosong)</td></tr></table>')
        continue
    # find last non-empty col
    last_col = 0
    for r in rows[:max_rows]:
        for i, v in enumerate(r, start=1):
            if v is not None and str(v).strip() != '':
                if i > last_col: last_col = i
    if last_col == 0:
        parts.append('<tr><td>(Sheet kosong)</td></tr></table>')
        continue
    for ri, r in enumerate(rows):
        if ri > 0 and all((v is None or str(v).strip()=='') for v in r[:last_col]):
            continue
        parts.append('<tr>')
        for v in r[:last_col]:
            tag = 'th' if ri == 0 else 'td'
            val = '' if v is None else str(v)
            parts.append('<'+tag+'>'+html.escape(val)+'</'+tag+'>')
        parts.append('</tr>')
    parts.append('</table>')
print(json.dumps({'ok': True, 'html': '\\n'.join(parts)}))
`;
  const out = runPythonJson(py, [filePath], 45000);
  if (out && out.ok && typeof out.html === 'string') {
    return wrapHtml(path.basename(filePath), out.html || '<p>(Kosong)</p>', 'Preview Excel (maks 10 sheet, 200 baris, 30 kolom).');
  }
  return wrapHtml(path.basename(filePath), `<pre>${escHtml(out && out.error ? out.error : 'Gagal preview Excel')}</pre>`, 'Preview Excel gagal.');
}

function previewCsvHtml(filePath) {
  const py = `
import sys, json, html, csv
p = sys.argv[1]
rows = []
with open(p, 'r', encoding='utf-8', errors='ignore', newline='') as f:
    reader = csv.reader(f)
    for i, row in enumerate(reader):
        rows.append(row[:30])
        if i >= 300: break
parts=['<table>']
for i,r in enumerate(rows):
    parts.append('<tr>')
    for c in r:
        tag='th' if i==0 else 'td'
        parts.append('<'+tag+'>'+html.escape(c)+'</'+tag+'>')
    parts.append('</tr>')
parts.append('</table>')
print(json.dumps({'ok': True, 'html': ''.join(parts)}))
`;
  const out = runPythonJson(py, [filePath]);
  if (out && out.ok && typeof out.html === 'string') {
    return wrapHtml(path.basename(filePath), out.html || '<p>(Kosong)</p>', 'Preview CSV (maks 300 baris).');
  }
  return wrapHtml(path.basename(filePath), `<pre>${escHtml(out && out.error ? out.error : 'Gagal preview CSV')}</pre>`, 'Preview CSV gagal.');
}

function previewPptxHtml(filePath) {
  // No python-pptx dependency assumed; extract basic text from XML inside pptx (zip)
  const py = `
import sys, json, html, zipfile, re
from xml.etree import ElementTree as ET
p = sys.argv[1]
ns = {'a':'http://schemas.openxmlformats.org/drawingml/2006/main'}
parts = []
with zipfile.ZipFile(p) as z:
    slides = sorted([n for n in z.namelist() if re.match(r'ppt/slides/slide\\d+\\.xml$', n)],
                    key=lambda x: int(re.search(r'(\\d+)', x).group(1)))
    for idx, name in enumerate(slides, start=1):
        xml = z.read(name)
        try:
            root = ET.fromstring(xml)
        except Exception:
            continue
        texts = []
        for t in root.findall('.//a:t', ns):
            if t.text:
                texts.append(t.text)
        # group by lines roughly
        clean = [s.strip() for s in texts if s and s.strip()]
        parts.append('<div class="slide"><h3>Slide '+str(idx)+'</h3>')
        if clean:
            for line in clean[:80]:
                parts.append('<p>'+html.escape(line)+'</p>')
        else:
            parts.append('<p><em>(Tidak ada teks terbaca)</em></p>')
        parts.append('</div>')
        if idx >= 60:
            parts.append('<p><em>...dipotong (maks 60 slide)</em></p>')
            break
print(json.dumps({'ok': True, 'html': ''.join(parts), 'slides': len(slides)}))
`;
  const out = runPythonJson(py, [filePath], 45000);
  if (out && out.ok && typeof out.html === 'string') {
    return wrapHtml(path.basename(filePath), out.html || '<p>(Kosong)</p>', 'Preview PPTX (ekstraksi teks dasar dari slide).');
  }
  return wrapHtml(path.basename(filePath), `<pre>${escHtml(out && out.error ? out.error : 'Gagal preview PPTX')}</pre>`, 'Preview PPTX gagal.');
}

function buildOfficePreviewHtml(filePath, ext) {
  const e = String(ext || '').toLowerCase();
  try {
    if (e === '.docx') return previewDocxHtml(filePath);
    if (e === '.xlsx' || e === '.xls') return previewXlsxHtml(filePath);
    if (e === '.csv') return previewCsvHtml(filePath);
    if (e === '.pptx') return previewPptxHtml(filePath);
  } catch (err) {
    return wrapHtml(path.basename(filePath), `<pre>${escHtml(err.message || String(err))}</pre>`, 'Preview gagal.');
  }
  return wrapHtml(path.basename(filePath), '<p>Format belum didukung untuk preview.</p>', '');
}

module.exports = { buildOfficePreviewHtml };
