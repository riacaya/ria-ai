import sys, json, os, tempfile, urllib.request, base64, re
from pptx import Presentation
from pptx.util import Inches, Pt, Cm
from pptx.enum.text import PP_ALIGN
from pptx.dml.color import RGBColor

payload = json.loads(sys.argv[1])
out = sys.argv[2]
prs = Presentation()
title = payload.get('title') or 'Presentasi'
slides = payload.get('slides') or []

def fetch_image(src):
    src=(src or '').strip()
    if not src: return None
    if src.startswith('data:image/'):
        try:
            head,b64 = src.split(',',1); ext='png'
            if 'jpeg' in head or 'jpg' in head: ext='jpg'
            raw=base64.b64decode(b64); fd,p=tempfile.mkstemp(suffix='.'+ext); os.write(fd,raw); os.close(fd); return p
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

def clean_md(s):
    s = str(s or '')
    s = re.sub(r'!\\[([^\\]]*)\\]\\(([^\\)]+)\\)', r'\\1', s)
    s = re.sub(r'\\[([^\\]]+)\\]\\(([^\\)]+)\\)', r'\\1 (\\2)', s)
    s = re.sub(r'\\*\\*(.+?)\\*\\*', r'\\1', s)
    s = re.sub(r'\\*(.+?)\\*', r'\\1', s)
    s = re.sub(r'\x60([^\x60]+)\x60', r'\\1', s)
    s = re.sub(r'^#{1,6}\s+', '', s)
    return s.strip()

# title slide
layout = prs.slide_layouts[0] if len(prs.slide_layouts)>0 else prs.slide_layouts[5]
slide = prs.slides.add_slide(layout)
if slide.shapes.title: slide.shapes.title.text = clean_md(title)
sub = None
if len(slide.placeholders) > 1:
    try: sub = slide.placeholders[1]; sub.text = clean_md(payload.get('subtitle') or 'Dibuat oleh RIA AI')
    except Exception: pass

for item in slides:
    if isinstance(item, str): item = {'title': item[:60], 'bullets':[item]}
    layout = prs.slide_layouts[1] if len(prs.slide_layouts)>1 else prs.slide_layouts[5]
    s = prs.slides.add_slide(layout)
    if s.shapes.title: s.shapes.title.text = clean_md(str(item.get('title') or 'Slide'))
    bullets = item.get('bullets') or item.get('points') or []
    notes = str(item.get('notes') or '')
    image = item.get('image') or item.get('imageUrl') or item.get('image_path')
    table = item.get('table')

    body = None
    for shape in s.placeholders:
        try:
            if shape.placeholder_format.idx == 1: body = shape; break
        except Exception: pass
    if body is None and len(s.placeholders) > 1: body = s.placeholders[1]

    has_image = bool(str(image or '').strip())
    has_table = bool(table and isinstance(table, dict) and (table.get('headers') or []))
    body_width = Inches(5.8) if has_image else Inches(8.6)
    body_height = Inches(2.8) if has_table else Inches(4.8)

    if body is not None and hasattr(body, 'text_frame'):
        try:
            body.left = Inches(0.7); body.top = Inches(1.8)
            body.width = body_width; body.height = body_height
        except Exception: pass
        tf = body.text_frame; tf.clear()
        for i,b in enumerate(bullets):
            para = tf.paragraphs[0] if i==0 else tf.add_paragraph()
            para.text = clean_md(str(b)); para.level = 0; para.font.size = Pt(18)
    elif bullets:
        tx = s.shapes.add_textbox(Inches(0.7), Inches(1.8), body_width, body_height)
        tf = tx.text_frame; tf.clear()
        for i,b in enumerate(bullets):
            para = tf.paragraphs[0] if i==0 else tf.add_paragraph()
            para.text = clean_md(str(b)); para.font.size = Pt(18)

    if has_table:
        headers = table.get('headers') or []
        rows = table.get('rows') or []
        cols = len(headers); rcount = min(len(rows), 6) + 1
        left, top, width, height = Inches(0.7), Inches(4.8), Inches(8.6), Inches(2.0)
        t = s.shapes.add_table(rcount, cols, left, top, width, height).table
        for ci,h in enumerate(headers): t.cell(0,ci).text = clean_md(str(h))
        for ri,row in enumerate(rows[:6], start=1):
            for ci in range(cols):
                val = row[ci] if isinstance(row,(list,tuple)) and ci < len(row) else ''
                t.cell(ri,ci).text = clean_md(str(val))

    if has_image:
        img_path = fetch_image(str(image))
        if img_path:
            try:
                pic_left = Inches(6.7) if not has_table else Inches(6.7)
                pic_top = Inches(1.8)
                pic_width = Inches(2.8)
                s.shapes.add_picture(img_path, pic_left, pic_top, width=pic_width)
            except Exception:
                pass

    if notes:
        try: s.notes_slide.notes_text_frame.text = notes
        except Exception: pass

prs.save(out)
print(out)

