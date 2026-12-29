import sys, json, re, os, tempfile, urllib.request, base64, datetime
from docx import Document
from docx.shared import Pt, Inches, RGBColor, Cm
from docx.enum.text import WD_ALIGN_PARAGRAPH

payload = json.loads(sys.argv[1])
out = sys.argv[2]
doc = Document()
try:
    section = doc.sections[0]
    section.left_margin = Cm(2.2); section.right_margin = Cm(2.0); section.top_margin = Cm(2.0); section.bottom_margin = Cm(2.0)
except Exception:
    pass
title = (payload.get('title') or 'Laporan').strip()
content = (payload.get('content') or '').replace('\\r\\n','\\n')

p = doc.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
run = p.add_run(title)
run.bold = True; run.font.size = Pt(20); run.font.color.rgb = RGBColor(0x1f,0x4e,0x79)
meta = doc.add_paragraph()
meta.alignment = WD_ALIGN_PARAGRAPH.CENTER
mr = meta.add_run('Dibuat oleh RIA AI  |  ' + datetime.datetime.now().strftime('%d %B %Y %H:%M'))
mr.font.size = Pt(9); mr.font.color.rgb = RGBColor(0x66,0x66,0x66)
doc.add_paragraph('_' * 78)

def add_md_runs(paragraph, text):
    s = str(text or '')
    pattern = re.compile(r'(\\*\\*(.+?)\\*\\*|\\*(.+?)\\*|\x60([^\x60]+)\x60|!\\[([^\\]]*)\\]\\(([^\\)]+)\\)|\\[([^\\]]+)\\]\\(([^\\)]+)\\))')
    pos = 0
    for m in pattern.finditer(s):
        if m.start() > pos:
            paragraph.add_run(s[pos:m.start()])
        if m.group(2) is not None:
            run = paragraph.add_run(m.group(2)); run.bold = True
        elif m.group(3) is not None:
            run = paragraph.add_run(m.group(3)); run.italic = True
        elif m.group(4) is not None:
            run = paragraph.add_run(m.group(4)); run.font.name = 'Consolas'
        elif m.group(6) is not None:
            paragraph.add_run((m.group(5) or 'gambar').strip())
        elif m.group(8) is not None:
            label = (m.group(7) or '').strip()
            url = (m.group(8) or '').strip()
            run = paragraph.add_run(label or url)
            run.font.color.rgb = RGBColor(0x05, 0x63, 0xc1)
            run.underline = True
            if url and url != label:
                paragraph.add_run(f" ({url})")
        pos = m.end()
    if pos < len(s):
        paragraph.add_run(s[pos:])

def fetch_image(src):
    src=(src or '').strip()
    if not src: return None
    if src.startswith('data:image/'):
        try:
            head,b64 = src.split(',',1)
            ext='png'
            if 'jpeg' in head or 'jpg' in head: ext='jpg'
            elif 'gif' in head: ext='gif'
            raw=base64.b64decode(b64)
            fd,p=tempfile.mkstemp(suffix='.'+ext); os.write(fd,raw); os.close(fd); return p
        except Exception: return None
    p=src
    if src.startswith('file:///'): p=src[8:].replace('/','\\')
    def _svg_to_png(src_path=None, src_bytes=None):
        try:
            import cairosvg
            fd2,p2=tempfile.mkstemp(suffix='.png'); os.close(fd2)
            if src_bytes is not None:
                cairosvg.svg2png(bytestring=src_bytes, write_to=p2)
            else:
                cairosvg.svg2png(url=src_path, write_to=p2)
            return p2
        except Exception:
            try:
                from wand.image import Image as WImage
                fd2,p2=tempfile.mkstemp(suffix='.png'); os.close(fd2)
                if src_bytes is not None:
                    with WImage(blob=src_bytes, format='svg') as img:
                        img.format='png'; img.save(filename=p2)
                else:
                    with WImage(filename=src_path) as img:
                        img.format='png'; img.save(filename=p2)
                return p2
            except Exception:
                return None
    if os.path.exists(p) and os.path.isfile(p):
        if p.lower().endswith('.svg'):
            return _svg_to_png(src_path=p) or p
        return p
    if src.startswith('http://') or src.startswith('https://'):
        try:
            req=urllib.request.Request(src, headers={'User-Agent':'Mozilla/5.0'})
            with urllib.request.urlopen(req, timeout=15) as r: raw=r.read(); ct=(r.headers.get('Content-Type') or '').lower()
            is_svg = ('svg' in ct) or src.lower().split('?')[0].endswith('.svg')
            if is_svg:
                p2 = _svg_to_png(src_bytes=raw)
                if p2: return p2
                ext='.svg'
            else:
                ext='.png'
                if 'jpeg' in ct or 'jpg' in ct: ext='.jpg'
                elif 'gif' in ct: ext='.gif'
                elif 'webp' in ct: ext='.webp'
            fd,p=tempfile.mkstemp(suffix=ext); os.write(fd,raw); os.close(fd); return p
        except Exception: return None
    return None

def add_image(src, caption=''):
    p = fetch_image(src)
    if p and os.path.exists(p):
        try:
            doc.add_picture(p, width=Inches(5.9))
            last = doc.paragraphs[-1]; last.alignment = WD_ALIGN_PARAGRAPH.CENTER
            if caption:
                cap = doc.add_paragraph(); cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
                run = cap.add_run(caption); run.italic = True; run.font.size = Pt(9); run.font.color.rgb = RGBColor(0x55,0x55,0x55)
            return
        except Exception: pass
    para = doc.add_paragraph(); run = para.add_run(f"[Gambar tidak bisa dimuat: {src}]"); run.italic = True

def is_table_sep(line): return bool(re.match(r'^\\s*\\|?(\\s*:?-{3,}:?\\s*\\|)+\\s*:?-{3,}:?\\s*\\|?\\s*$', line or ''))
def split_row(line):
    t=(line or '').strip()
    if t.startswith('|'): t=t[1:]
    if t.endswith('|'): t=t[:-1]
    return [c.strip() for c in t.split('|')]

lines = content.split('\\n')
i=0
while i < len(lines):
    line = lines[i].rstrip('\\n')
    if not line.strip(): i += 1; continue
    # fenced code block
    if line.strip().startswith('```'):
        i += 1; code_lines=[]
        while i < len(lines) and not lines[i].strip().startswith('```'):
            code_lines.append(lines[i].rstrip('\\n')); i += 1
        if i < len(lines): i += 1
        for cl in code_lines:
            para = doc.add_paragraph()
            run = para.add_run(cl)
            run.font.name = 'Consolas'; run.font.size = Pt(9)
        continue
    mimg = re.match(r'^\\s*!\\[(.*?)\\]\\((.*?)\\)\\s*$', line)
    if mimg: add_image(mimg.group(2).strip(), mimg.group(1).strip()); i += 1; continue
    # blockquote
    if line.lstrip().startswith('> '):
        bq_lines=[]
        while i < len(lines) and lines[i].lstrip().startswith('> '):
            bq_lines.append(lines[i].lstrip()[2:].strip()); i += 1
        para = doc.add_paragraph()
        para.paragraph_format.left_indent = Cm(1)
        add_md_runs(para, ' '.join(bq_lines))
        continue
    if '|' in line and i+1 < len(lines) and is_table_sep(lines[i+1]):
        headers = split_row(line); i += 2; rows=[]
        while i < len(lines) and '|' in lines[i] and lines[i].strip():
            if is_table_sep(lines[i]): i+=1; continue
            rows.append(split_row(lines[i])); i+=1
        cols = max(1,len(headers))
        table = doc.add_table(rows=1, cols=cols)
        try: table.style = 'Light List Accent 1'
        except Exception: pass
        hdr_cells = table.rows[0].cells
        for ci,h in enumerate(headers):
            hdr_cells[ci].text = ''
            para = hdr_cells[ci].paragraphs[0] if hdr_cells[ci].paragraphs else hdr_cells[ci].add_paragraph()
            add_md_runs(para, h)
            for run in para.runs: run.bold = True
        for r in rows:
            r = (r + ['']*cols)[:cols]
            row_cells = table.add_row().cells
            for ci,cell in enumerate(r):
                row_cells[ci].text = ''
                para = row_cells[ci].paragraphs[0] if row_cells[ci].paragraphs else row_cells[ci].add_paragraph()
                add_md_runs(para, cell)
        doc.add_paragraph(''); continue
    if line.strip() in ('---','***','___'):
        para = doc.add_paragraph()
        para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        run = para.add_run('─' * 50)
        run.font.color.rgb = RGBColor(0x99,0x99,0x99); run.font.size = Pt(8)
        i+=1; continue
    if line.startswith('### '):
        h = doc.add_heading(level=3); add_md_runs(h, line[4:].strip()); i+=1; continue
    if line.startswith('## '):
        h = doc.add_heading(level=2); add_md_runs(h, line[3:].strip()); i+=1; continue
    if line.startswith('# '):
        h = doc.add_heading(level=1); add_md_runs(h, line[2:].strip()); i+=1; continue
    if line.lstrip().startswith('- ') or line.lstrip().startswith('* '):
        while i < len(lines):
            l = lines[i].rstrip()
            if l.lstrip().startswith('- ') or l.lstrip().startswith('* '):
                para=doc.add_paragraph(style='List Bullet'); add_md_runs(para, l.lstrip()[2:].strip()); i+=1
            else: break
        continue
    mnum = re.match(r'^\\s*\\d+\\.\\s+(.*)$', line)
    if mnum:
        while i < len(lines):
            l=lines[i].rstrip(); mnum2=re.match(r'^\\s*\\d+\\.\\s+(.*)$', l)
            if mnum2: para=doc.add_paragraph(style='List Number'); add_md_runs(para, mnum2.group(1).strip()); i+=1
            else: break
        continue
    para_lines=[line.strip()]; i+=1
    while i < len(lines):
        nxt=lines[i].rstrip()
        if (not nxt.strip() or nxt.startswith('#') or nxt.lstrip().startswith('- ') or nxt.lstrip().startswith('* ') or re.match(r'^\\s*\\d+\\.\\s+', nxt) or re.match(r'^\\s*!\\[(.*?)\\]\\((.*?)\\)\\s*$', nxt) or nxt.strip() in ('---','***','___') or ('|' in nxt and i+1 < len(lines) and is_table_sep(lines[i+1]))): break
        para_lines.append(nxt.strip()); i+=1
    para=doc.add_paragraph(); add_md_runs(para, ' '.join(para_lines))

doc.save(out)
print(out)

