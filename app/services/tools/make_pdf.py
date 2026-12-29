import json, os, re, base64, urllib.request, tempfile, sys
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, ListFlowable, ListItem, Preformatted, Table, TableStyle, Image as RLImage
from reportlab.lib.units import cm, mm
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from html import escape

payload = json.loads(sys.stdin.read())
out = payload['out']
title = payload['title']
content = payload['content']
styles = getSampleStyleSheet()
if 'BodySmall' not in styles: styles.add(ParagraphStyle(name='BodySmall', parent=styles['Normal'], fontSize=9.5, leading=13, spaceAfter=6))
if 'BodyJ' not in styles: styles.add(ParagraphStyle(name='BodyJ', parent=styles['Normal'], fontSize=9.5, leading=13, spaceAfter=6, alignment=4))
if 'Title2' not in styles: styles.add(ParagraphStyle(name='Title2', parent=styles['Title'], fontSize=16, leading=20, spaceAfter=10, alignment=TA_CENTER))
if 'H2c' not in styles: styles.add(ParagraphStyle(name='H2c', parent=styles['Heading2'], fontSize=11.5, leading=14, spaceBefore=6, spaceAfter=4))
if 'H3c' not in styles: styles.add(ParagraphStyle(name='H3c', parent=styles['Heading3'], fontSize=10.5, leading=13, spaceBefore=4, spaceAfter=3))
if 'Cell' not in styles: styles.add(ParagraphStyle(name='Cell', parent=styles['Normal'], fontSize=8.5, leading=10.5))
if 'CellH' not in styles: styles.add(ParagraphStyle(name='CellH', parent=styles['Normal'], fontSize=8.5, leading=10.5, textColor=colors.white, fontName='Helvetica-Bold'))
if 'CodeSmall' not in styles: styles.add(ParagraphStyle(name='CodeSmall', parent=styles['Normal'], fontName='Courier', fontSize=8, leading=10, spaceBefore=2, spaceAfter=6, leftIndent=6, backColor=colors.HexColor('#f5f5f5')))
if 'BlockQuote' not in styles: styles.add(ParagraphStyle(name='BlockQuote', parent=styles['BodyJ'], leftIndent=14, textColor=colors.HexColor('#444444'), backColor=colors.HexColor('#fafafa'), spaceBefore=2, spaceAfter=6))

def safe_para(text, style):
    try:
        return Paragraph(md_inline(text), style)
    except Exception:
        return Paragraph(escape(str(text or '')), style)

story=[Paragraph(escape(title), styles['Title2'])]
story.append(Spacer(1, 0.1*cm))

def md_inline(s):
    s = escape(s or '')
    s = re.sub(r'!\[([^\]]*)\]\(([^\)]+)\)', r'[Gambar: \1]', s)
    s = re.sub(r'\[([^\]]+)\]\(([^\)]+)\)', r'<link href="\2" color="blue"><u>\1</u></link>', s)
    s = re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', s)
    s = re.sub(r'(?<!\*)\*([^*]+?)\*(?!\*)', r'<i>\1</i>', s)
    s = re.sub(r'`([^`]+)`', r'<font name="Courier">\1</font>', s)
    return s

def fetch_image(src):
    src = (src or '').strip()
    if not src: return None
    if src.startswith('data:image/'):
        try:
            head, b64 = src.split(',',1)
            ext = 'png'
            if 'jpeg' in head or 'jpg' in head: ext='jpg'
            elif 'gif' in head: ext='gif'
            elif 'webp' in head: ext='webp'
            raw = base64.b64decode(b64)
            fd, p = tempfile.mkstemp(suffix='.'+ext)
            os.write(fd, raw); os.close(fd)
            return p
        except Exception:
            return None
    p = src
    if src.startswith('file:///'):
        p = src[8:].replace('/','\\')
    if re.match(r'^[A-Za-z]:\\', src) or src.startswith('\\\\'):
        p = src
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
            req = urllib.request.Request(src, headers={'User-Agent':'Mozilla/5.0'})
            with urllib.request.urlopen(req, timeout=15) as r:
                raw = r.read()
                ct = (r.headers.get('Content-Type') or '').lower()
            is_svg = ('svg' in ct) or src.lower().split('?')[0].endswith('.svg')
            if is_svg:
                p2 = _svg_to_png(src_bytes=raw)
                if p2: return p2
                ext = '.svg'
            else:
                ext = '.img'
                if 'png' in ct: ext='.png'
                elif 'jpeg' in ct or 'jpg' in ct: ext='.jpg'
                elif 'gif' in ct: ext='.gif'
                elif 'webp' in ct: ext='.webp'
                else:
                    m = re.search(r'\.(png|jpg|jpeg|gif|webp)(?:\?|$)', src, re.I)
                    if m: ext='.'+m.group(1).lower()
            fd, p = tempfile.mkstemp(suffix=ext)
            os.write(fd, raw); os.close(fd)
            return p
        except Exception:
            return None
    return None

def add_image(src, caption=''):
    p = fetch_image(src)
    if not p:
        story.append(Paragraph(f'<i>[Gambar tidak bisa dimuat: {escape(src)[:180]}]</i>', styles['BodySmall']))
        return
    try:
        img = RLImage(p)
        max_w = 16.5*cm
        max_h = 18*cm
        iw, ih = img.imageWidth, img.imageHeight
        if iw <= 0 or ih <= 0: raise ValueError('bad image size')
        scale = min(max_w/iw, max_h/ih, 1.0)
        img.drawWidth = iw*scale
        img.drawHeight = ih*scale
        story.append(img)
        if caption:
            story.append(safe_para(caption, styles['BodySmall']))
        story.append(Spacer(1, 0.15*cm))
    except Exception:
        story.append(Paragraph(f'<i>[Gambar tidak bisa ditampilkan: {escape(src)[:180]}]</i>', styles['BodySmall']))

def is_table_sep(line):
    return bool(re.match(r'^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$', line or ''))

def split_row(line):
    t = (line or '').strip()
    if t.startswith('|'): t=t[1:]
    if t.endswith('|'): t=t[:-1]
    return [c.strip() for c in t.split('|')]

lines = content.replace('\r\n','\n').split('\n')
i = 0
while i < len(lines):
    line = lines[i].rstrip()
    if not line.strip():
        story.append(Spacer(1, 0.15*cm))
        i += 1; continue
    if line.strip().startswith('```'):
        i += 1
        code_lines = []
        while i < len(lines) and not lines[i].strip().startswith('```'):
            code_lines.append(lines[i].rstrip('\n'))
            i += 1
        if i < len(lines): i += 1
        code_text = '\n'.join(code_lines).replace('\t', '    ')
        if not code_text.strip(): code_text = ' '
        for chunk_start in range(0, len(code_text), 3000):
            chunk = code_text[chunk_start:chunk_start+3000]
            story.append(Preformatted(chunk, styles['CodeSmall']))
        story.append(Spacer(1, 0.12*cm))
        continue
    if line.lstrip().startswith('>'):
        bq = []
        while i < len(lines) and lines[i].lstrip().startswith('>'):
            t = lines[i].lstrip()[1:]
            if t.startswith(' '): t = t[1:]
            bq.append(t.strip()); i += 1
        story.append(safe_para(' '.join([x for x in bq if x]), styles['BlockQuote']))
        continue
    if line.strip() in ('---','***','___'):
        story.append(Spacer(1, 0.05*cm))
        story.append(Table([['']], colWidths=[16.5*cm], style=TableStyle([('LINEBELOW',(0,0),(-1,-1),0.6,colors.HexColor('#999999')),('TOPPADDING',(0,0),(-1,-1),0),('BOTTOMPADDING',(0,0),(-1,-1),2)])))
        story.append(Spacer(1, 0.12*cm))
        i += 1; continue
    mimg = re.match(r'^\s*!\[([^\]]*)\]\(([^\)]+)\)\s*$', line)
    if mimg:
        add_image(mimg.group(2).strip(), mimg.group(1).strip())
        i += 1; continue
    if '|' in line and i+1 < len(lines) and is_table_sep(lines[i+1]):
        headers = split_row(line)
        i += 2
        rows = []
        while i < len(lines) and '|' in lines[i] and lines[i].strip():
            if is_table_sep(lines[i]): i += 1; continue
            rows.append(split_row(lines[i])); i += 1
        col_count = max(1, len(headers))
        norm_rows = []
        for r in rows:
            norm_rows.append((r + ['']*col_count)[:col_count])
        data = [[safe_para(c, styles['CellH']) for c in headers]]
        for r in norm_rows:
            data.append([safe_para(c, styles['Cell']) for c in r])
        weights = []
        for ci in range(col_count):
            w = len(str(headers[ci] or ''))
            for r in norm_rows[:20]:
                w = max(w, min(len(str(r[ci] or '')), 40))
            weights.append(max(4, w))
        total = sum(weights) or 1
        col_widths = [(16.5*cm) * (w/total) for w in weights]
        table = Table(data, colWidths=col_widths, repeatRows=1)
        table.setStyle(TableStyle([
            ('BACKGROUND',(0,0),(-1,0),colors.HexColor('#2f5f9b')),
            ('TEXTCOLOR',(0,0),(-1,0),colors.white),
            ('FONTNAME',(0,0),(-1,0),'Helvetica-Bold'),
            ('FONTSIZE',(0,0),(-1,-1),8.5),
            ('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,colors.HexColor('#f5f8fc')]),
            ('GRID',(0,0),(-1,-1),0.35,colors.HexColor('#9ab0cc')),
            ('VALIGN',(0,0),(-1,-1),'TOP'),
            ('LEFTPADDING',(0,0),(-1,-1),3),
            ('RIGHTPADDING',(0,0),(-1,-1),3),
            ('TOPPADDING',(0,0),(-1,-1),3),
            ('BOTTOMPADDING',(0,0),(-1,-1),4),
        ]))
        story.append(table)
        story.append(Spacer(1, 0.2*cm))
        continue
    if line.startswith('#### '):
        story.append(safe_para(line[5:].strip(), styles['H3c'])); i+=1; continue
    if line.startswith('### '):
        story.append(safe_para(line[4:].strip(), styles['H3c'])); i+=1; continue
    if line.startswith('## '):
        story.append(safe_para(line[3:].strip(), styles['H2c'])); i+=1; continue
    if line.startswith('# '):
        story.append(safe_para(line[2:].strip(), styles['H2c'])); i+=1; continue
    if re.match(r'^\s*[-*+]\s+', line):
        items = []
        while i < len(lines):
            l = lines[i].rstrip()
            m = re.match(r'^\s*[-*+]\s+(.*)$', l)
            if m:
                items.append(ListItem(safe_para(m.group(1).strip(), styles['BodySmall']), leftIndent=10))
                i += 1
            else:
                break
        story.append(ListFlowable(items, bulletType='bullet', leftIndent=8))
        continue
    if re.match(r'^\s*\d+[.)]\s+', line):
        items = []
        while i < len(lines):
            l = lines[i].rstrip()
            mnum = re.match(r'^\s*\d+[.)]\s+(.*)$', l)
            if mnum:
                items.append(ListItem(safe_para(mnum.group(1).strip(), styles['BodySmall']), leftIndent=10))
                i += 1
            else:
                break
        story.append(ListFlowable(items, bulletType='1', leftIndent=8))
        continue
    para_lines = [line.strip()]
    i += 1
    while i < len(lines):
        nxt = lines[i].rstrip()
        if (not nxt.strip() or nxt.startswith('#') or re.match(r'^\s*[-*+]\s+', nxt) or nxt.lstrip().startswith('>') or nxt.strip().startswith('```') or re.match(r'^\s*\d+[.)]\s+', nxt) or re.match(r'^\s*!\[([^\]]*)\]\(([^\)]+)\)\s*$', nxt) or nxt.strip() in ('---','***','___') or ('|' in nxt and i+1 < len(lines) and is_table_sep(lines[i+1]))):
            break
        para_lines.append(nxt.strip()); i += 1
    story.append(safe_para(' '.join(para_lines), styles['BodyJ']))

def _footer(canvas, doc):
    canvas.saveState()
    canvas.setFont('Helvetica', 8)
    canvas.setFillColor(colors.HexColor('#666666'))
    canvas.drawRightString(A4[0]-16*mm, 10*mm, f'Halaman {doc.page}')
    canvas.drawString(16*mm, 10*mm, str(title)[:80])
    canvas.restoreState()
doc = SimpleDocTemplate(out, pagesize=A4, leftMargin=1.6*cm,rightMargin=1.6*cm,topMargin=1.5*cm,bottomMargin=1.6*cm)
doc.build(story, onFirstPage=_footer, onLaterPages=_footer)
print(out)
