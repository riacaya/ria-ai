const fs = require('fs');
const path = require('path');
const { sendJson, readBody } = require('../services/http');
const { buildWebContext, fetchPageText } = require('../services/web');
const { runPython, makePdf, runCommand } = require('../services/runnerService');
const { readFileOrDir, listDir, writeFile, editFile, searchFiles, searchText, openPath } = require('../services/workspaceService');
const { buildOfficePreviewHtml } = require('../services/officePreviewService');
const { makeDocx, makePptx, makeChart, makeXlsx, buildProposalBundle } = require('../services/artifactService');
const { generateImage } = require('../services/imageService');

function createWorkspaceRoutes(deps) {
  const { loadConfig, getSecurity, assertPathAllowed, isDangerousCommand, ensureWorkspaceDir, getWorkspaceDir } = deps;
  const WORKSPACE_DIR = () => (typeof getWorkspaceDir === 'function' ? getWorkspaceDir() : (deps.WORKSPACE_DIR || process.cwd()));

  return async function handleWorkspaceRoutes(req, res, pathname, url) {
    if (req.method === 'POST' && (pathname === '/api/python-run' || pathname === '/api/run-python')) {
      try {
        const raw = await readBody(req, 2 * 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const code = typeof payload.code === 'string' ? payload.code : '';
        ensureWorkspaceDir();
        const result = await runPython({ code, timeoutMs: payload.timeoutMs, workspaceDir: WORKSPACE_DIR() });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal menjalankan Python.' });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/read-file') {
      try {
        const raw = await readBody(req, 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const inputPath = String(payload.path || '').trim();
        if (!inputPath) { sendJson(res, 400, { error: 'Path file kosong.' }); return; }
        const target = path.resolve(inputPath);
        // baca diizinkan lintas folder (read-only)
        const result = readFileOrDir({ inputPath: target, maxBytes: payload.maxBytes });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal membaca file.' });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/read-file-range') {
      try {
        const raw = await readBody(req, 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const inputPath = String(payload.path || '').trim();
        if (!inputPath) { sendJson(res, 400, { ok:false, error: 'Path file kosong.' }); return; }
        const target = path.resolve(inputPath);
        const maxBytes = Number(payload.maxBytes || 2 * 1024 * 1024);
        const base = readFileOrDir({ inputPath: target, maxBytes });
        if (!base || !base.ok) { sendJson(res, 200, base); return; }
        if (base.type === 'dir') {
          sendJson(res, 200, { ...base, warning: 'read_file_range hanya untuk file; hasil berupa listing direktori.' });
          return;
        }
        const content = String(base.content || '');
        const lines = content.split(/\r?\n/);
        const totalLines = lines.length;
        const startLine = Math.max(1, Number(payload.startLine || 1) || 1);
        const endLineRaw = Number(payload.endLine || (startLine + 200 - 1));
        const endLine = Math.max(startLine, Math.min(totalLines, Number.isFinite(endLineRaw) ? endLineRaw : (startLine + 200 - 1)));
        const maxChars = Math.max(200, Math.min(200000, Number(payload.maxChars || 20000) || 20000));
        let out = lines.slice(startLine - 1, endLine).join('\n');
        let truncatedByChars = false;
        if (out.length > maxChars) { out = out.slice(0, maxChars) + '\n...[dipotong maxChars]'; truncatedByChars = true; }
        sendJson(res, 200, {
          ok: true,
          tool: 'read_file_range',
          path: base.path || target,
          startLine,
          endLine,
          totalLines,
          totalChars: content.length,
          returnedChars: out.length,
          truncated: !!base.truncated || truncatedByChars || endLine < totalLines,
          content: out,
        });
      } catch (err) {
        sendJson(res, err.statusCode || 400, { ok:false, error: err.message || 'Gagal membaca rentang file.' });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/file-info') {
      try {
        const raw = await readBody(req, 256 * 1024);
        const payload = JSON.parse(raw || '{}');
        const inputPath = String(payload.path || '').trim();
        if (!inputPath) { sendJson(res, 400, { ok:false, error: 'Path file kosong.' }); return; }
        const target = path.resolve(inputPath);
        const stat = fs.statSync(target);
        const ext = path.extname(target).toLowerCase();
        sendJson(res, 200, {
          ok: true,
          path: target,
          exists: true,
          isFile: stat.isFile(),
          isDirectory: stat.isDirectory(),
          size: stat.size,
          ext,
          modified: stat.mtime ? stat.mtime.toISOString() : null,
          created: stat.birthtime ? stat.birthtime.toISOString() : null,
          previewUrl: '/api/file-preview?path=' + encodeURIComponent(target),
          downloadUrl: '/api/file-preview?path=' + encodeURIComponent(target) + '&download=1'
        });
      } catch (err) {
        sendJson(res, err.statusCode || 400, { ok:false, error: err.message || 'Gagal mengambil info file.', exists:false });
      }
      return;
    }

    if (req.method === 'GET' && pathname === '/api/workspace') {
      ensureWorkspaceDir();
      sendJson(res, 200, { ok: true, workspaceDir: WORKSPACE_DIR() });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/fetch-url') {
      try {
        const raw = await readBody(req, 256 * 1024);
        const payload = JSON.parse(raw || '{}');
        const url = typeof payload.url === 'string' ? payload.url.trim() : '';
        if (!/^https?:\/\//i.test(url)) {
          sendJson(res, 400, { error: 'URL tidak valid (harus http/https).' });
          return;
        }
        const data = await (require('../services/web').fetchPageData ? require('../services/web').fetchPageData(url, 12000) : Promise.resolve({ text: await fetchPageText(url, 12000), images: [] }));
        sendJson(res, 200, { ok: true, url, text: data.text || '', images: data.images || [], finalUrl: data.finalUrl || url });
      } catch (err) {
        sendJson(res, 400, { error: err.message || 'Gagal mengambil URL.' });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/web-search') {
      try {
        const raw = await readBody(req, 64 * 1024);
        const payload = JSON.parse(raw || '{}');
        const query = typeof payload.query === 'string' ? payload.query.trim() : '';
        if (!query) { sendJson(res, 400, { error: 'Query kosong.' }); return; }
        const web = await buildWebContext(query, null);
        sendJson(res, 200, { ok: true, query, results: web.results, context: web.context });
      } catch (err) {
        sendJson(res, 400, { error: err.message || 'Gagal mencari web.' });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/make-docx') {
      try {
        const raw = await readBody(req, 2 * 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const title = String(payload.title || 'Laporan').slice(0, 200);
        const content = String(payload.content || '').slice(0, 300000);
        const outputPath = String(payload.outputPath || path.join(WORKSPACE_DIR(), 'laporan.docx'));
        const resolved = path.resolve(outputPath);
        const sec = getSecurity(loadConfig());
        assertPathAllowed(resolved, sec, 'Path DOCX');
        const result = await makeDocx({ title, content, outputPath: resolved, cwd: WORKSPACE_DIR() });
        sendJson(res, 200, result);
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal membuat DOCX.', detail: err.detail }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/make-pptx') {
      try {
        const raw = await readBody(req, 2 * 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const title = String(payload.title || 'Presentasi').slice(0, 200);
        const slides = Array.isArray(payload.slides) ? payload.slides : [];
        const outputPath = String(payload.outputPath || path.join(WORKSPACE_DIR(), 'presentasi.pptx'));
        const resolved = path.resolve(outputPath);
        const sec = getSecurity(loadConfig());
        assertPathAllowed(resolved, sec, 'Path PPTX');
        const result = await makePptx({ title, slides, outputPath: resolved, cwd: WORKSPACE_DIR() });
        sendJson(res, 200, result);
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal membuat PPTX.', detail: err.detail }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/make-chart') {
      try {
        const raw = await readBody(req, 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const outputPath = String(payload.outputPath || path.join(WORKSPACE_DIR(), 'chart.png'));
        const resolved = path.resolve(outputPath);
        const sec = getSecurity(loadConfig());
        assertPathAllowed(resolved, sec, 'Path chart');
        const result = await makeChart({ type: payload.type, title: payload.title, labels: payload.labels, values: payload.values, series: payload.series, outputPath: resolved, cwd: WORKSPACE_DIR(), xlabel: payload.xlabel, ylabel: payload.ylabel });
        sendJson(res, 200, result);
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal membuat chart.', detail: err.detail }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/make-xlsx') {
      try {
        const raw = await readBody(req, 2 * 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const title = String(payload.title || 'Laporan').slice(0, 200);
        const sheets = Array.isArray(payload.sheets) ? payload.sheets : [];
        const outputPath = String(payload.outputPath || path.join(WORKSPACE_DIR(), 'laporan.xlsx'));
        const resolved = path.resolve(outputPath);
        const sec = getSecurity(loadConfig());
        assertPathAllowed(resolved, sec, 'Path XLSX');
        const result = await makeXlsx({ title, sheets, outputPath: resolved, cwd: WORKSPACE_DIR() });
        sendJson(res, 200, result);
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal membuat Excel/XLSX.', detail: err.detail }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/generate-image') {
      try {
        const raw = await readBody(req, 256 * 1024);
        const payload = JSON.parse(raw || '{}');
        const prompt = String(payload.prompt || '').trim();
        const size = String(payload.size || '1024x1024');
        const outputPath = String(payload.outputPath || path.join(WORKSPACE_DIR(), `image_${Date.now().toString(36)}.png`));
        const resolved = path.resolve(outputPath);
        const sec = getSecurity(loadConfig());
        assertPathAllowed(resolved, sec, 'Path image');
        const result = await generateImage({ prompt, model: payload.model, chatModel: payload.chatModel, size, outputPath: resolved, cwd: WORKSPACE_DIR(), config: loadConfig() });
        sendJson(res, 200, result);
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal generate image.', detail: err.detail }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/build-proposal') {
      try {
        const raw = await readBody(req, 2 * 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const outDir = String(payload.outputDir || path.join(WORKSPACE_DIR(), 'proposal_' + Date.now().toString(36)));
        const resolved = path.resolve(outDir);
        const sec = getSecurity(loadConfig());
        assertPathAllowed(resolved, sec, 'Output proposal');
        const result = await buildProposalBundle({
          title: payload.title,
          topic: payload.topic,
          content: payload.content,
          slides: payload.slides,
          chart: payload.chart,
          sources: payload.sources,
          outputDir: resolved,
          cwd: WORKSPACE_DIR(),
          webQuery: payload.webQuery,
        });
        sendJson(res, 200, result);
      } catch (err) { sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal membuat proposal bundle.', detail: err.detail }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/make-pdf') {
      try {
        const raw = await readBody(req, 2 * 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const title = String(payload.title || 'Laporan').slice(0, 200);
        const content = String(payload.content || '').slice(0, 200000);
        const contentPath = String(payload.contentPath || payload.content_path || '').trim();
        const outputPath = String(payload.outputPath || path.join(WORKSPACE_DIR(), 'laporan.pdf'));
        if (!content.trim() && !contentPath) { sendJson(res, 400, { error: 'Konten kosong. Isi content atau contentPath.' }); return; }
        const resolved = path.resolve(outputPath);
        const sec = getSecurity(loadConfig());
        assertPathAllowed(resolved, sec, 'Path PDF');
        if (contentPath) assertPathAllowed(path.resolve(contentPath), sec, 'Path content PDF');
        ensureWorkspaceDir();
        const result = await makePdf({ title, content, contentPath: contentPath ? path.resolve(contentPath) : '', outputPath: resolved, workspaceDir: WORKSPACE_DIR() });
        sendJson(res, 200, result);
      } catch (err) {
        const detail = err.detail || undefined;
        sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal membuat PDF.', ...(detail ? detail : {}) });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/open-path') {
      try {
        const raw = await readBody(req, 64 * 1024);
        const payload = JSON.parse(raw || '{}');
        const inputPath = String(payload.path || '').trim();
        if (!inputPath) { sendJson(res, 400, { error: 'Path kosong.' }); return; }
        const target = path.resolve(inputPath);
        // open path diizinkan (aksi user eksplisit)
        const result = openPath({ inputPath: target });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal membuka path.' });
      }
      return;
    }

    if (req.method === 'GET' && pathname === '/api/folder') {
      try {
        const rawPath = (url.searchParams.get('path') || '').trim();
        const target = rawPath ? path.resolve(rawPath) : WORKSPACE_DIR();
        // list folder diizinkan lintas folder (read-only)
        const result = await listDir({ inputPath: target, workspaceDir: WORKSPACE_DIR() });
        const parent = path.dirname(result.path);
        result.parent = (parent && parent !== result.path) ? parent : null;
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal membaca folder.' });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/list-dir') {
      try {
        const raw = await readBody(req, 64 * 1024);
        const payload = JSON.parse(raw || '{}');
        const target = (payload.path && String(payload.path).trim()) ? path.resolve(String(payload.path).trim()) : WORKSPACE_DIR();
        // list folder diizinkan lintas folder (read-only)
        const result = await listDir({ inputPath: target, workspaceDir: WORKSPACE_DIR(), limit: payload.limit, offset: payload.offset, cursor: payload.cursor });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal membaca folder.' });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/write-file') {
      try {
        const raw = await readBody(req, 2 * 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const inputPath = typeof payload.path === 'string' ? payload.path.trim() : '';
        const content = typeof payload.content === 'string' ? payload.content : '';
        if (!inputPath) { sendJson(res, 400, { error: 'Path kosong.' }); return; }
        const resolved = path.resolve(inputPath);
        const sec = getSecurity(loadConfig());
        assertPathAllowed(resolved, sec, 'Path tulis');
        const result = writeFile({ inputPath: resolved, content });
        if (result && typeof result === 'object') {
          result.previewUrl = '/api/file-preview?path=' + encodeURIComponent(resolved);
          result.downloadUrl = '/api/file-preview?path=' + encodeURIComponent(resolved) + '&download=1';
        }
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal menulis file.' });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/edit-file') {
      try {
        const raw = await readBody(req, 2 * 1024 * 1024);
        const payload = JSON.parse(raw || '{}');
        const inputPath = typeof payload.path === 'string' ? payload.path.trim() : '';
        if (!inputPath) { sendJson(res, 400, { error: 'Path kosong.' }); return; }
        const oldText = typeof payload.oldText === 'string' ? payload.oldText : '';
        const newText = typeof payload.newText === 'string' ? payload.newText : '';
        const resolved = path.resolve(inputPath);
        const sec = getSecurity(loadConfig());
        assertPathAllowed(resolved, sec, 'Path edit');
        const result = editFile({ inputPath: resolved, oldText, newText });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal mengedit file.' });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/search-files') {
      try {
        const raw = await readBody(req, 128 * 1024);
        const payload = JSON.parse(raw || '{}');
        const root = (typeof payload.path === 'string' && payload.path.trim()) ? payload.path.trim() : WORKSPACE_DIR();
        // search diizinkan lintas folder (read-only)
        const query = String(payload.query || '').trim();
        const limit = Number(payload.limit) || 50;
        const result = await searchFiles({ rootPath: root, query, limit, offset: payload.offset, cursor: payload.cursor, maxDepth: payload.maxDepth, maxFiles: payload.maxFiles, timeBudgetMs: payload.timeBudgetMs });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal mencari file.' });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/search-text') {
      try {
        const raw = await readBody(req, 128 * 1024);
        const payload = JSON.parse(raw || '{}');
        const root = (typeof payload.path === 'string' && payload.path.trim()) ? payload.path.trim() : WORKSPACE_DIR();
        const query = String(payload.query || '').trim();
        const limit = Number(payload.limit) || 50;
        const fileGlob = String(payload.fileGlob || payload.glob || '').trim();
        const result = await searchText({ rootPath: root, query, limit, offset: payload.offset, cursor: payload.cursor, fileGlob, timeBudgetMs: payload.timeBudgetMs });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal mencari teks.' });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/run-cmd') {
      try {
        const raw = await readBody(req, 256 * 1024);
        const payload = JSON.parse(raw || '{}');
        const command = typeof payload.command === 'string' ? payload.command : '';
        const cwd = (typeof payload.cwd === 'string' && payload.cwd.trim()) ? payload.cwd.trim() : WORKSPACE_DIR();
        const cfg = loadConfig();
        const sec = getSecurity(cfg);
        const result = await runCommand({
          command,
          cwd,
          timeoutMs: payload.timeoutMs,
          sandbox: sec,
          isDangerousCommand,
          assertPathAllowed,
        });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal menjalankan command.' });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/render-image') {
      try {
        const raw = await readBody(req);
        const payload = raw ? JSON.parse(raw) : {};
        const inputPath = String(payload.inputPath || payload.path || '').trim();
        const outputPath = String(payload.outputPath || '').trim();
        const width = payload.width ? parseInt(payload.width, 10) : null;
        const height = payload.height ? parseInt(payload.height, 10) : null;
        const scale = payload.scale ? Number(payload.scale) : null;
        if (!inputPath) { sendJson(res, 400, { error: 'inputPath wajib diisi.' }); return; }
        if (!outputPath) { sendJson(res, 400, { error: 'outputPath wajib diisi.' }); return; }
        const resolvedIn = path.resolve(inputPath);
        const resolvedOut = path.resolve(outputPath);
        const sec = getSecurity(loadConfig());
        assertPathAllowed(resolvedIn, sec, 'Path input render-image');
        assertPathAllowed(resolvedOut, sec, 'Path output render-image');
        if (!fs.existsSync(resolvedIn)) { sendJson(res, 404, { error: 'File input tidak ditemukan: ' + resolvedIn }); return; }
        const { spawn } = require('child_process');
        const py = `
import sys, os, json
inp = sys.argv[1]
out = sys.argv[2]
w = int(sys.argv[3]) if sys.argv[3] not in ('', 'None') else None
h = int(sys.argv[4]) if sys.argv[4] not in ('', 'None') else None
scale = float(sys.argv[5]) if sys.argv[5] not in ('', 'None') else None
ext = os.path.splitext(out)[1].lower()
in_ext = os.path.splitext(inp)[1].lower()
os.makedirs(os.path.dirname(out) or '.', exist_ok=True)
if in_ext == '.svg' and ext in ('.png', '.jpg', '.jpeg', '.webp', '.pdf'):
    try:
        import cairosvg
        kw = {}
        if w: kw['output_width'] = w
        if h: kw['output_height'] = h
        if scale: kw['scale'] = scale
        if ext == '.png':
            cairosvg.svg2png(url=inp, write_to=out, **kw)
        elif ext == '.pdf':
            cairosvg.svg2pdf(url=inp, write_to=out, **kw)
        else:
            # render to png then convert
            tmp = out + '.__tmp__.png'
            cairosvg.svg2png(url=inp, write_to=tmp, **kw)
            from PIL import Image
            im = Image.open(tmp).convert('RGBA' if ext=='.webp' else 'RGB')
            im.save(out)
            try: os.remove(tmp)
            except: pass
        print(json.dumps({'ok':True,'path':out,'bytes':os.path.getsize(out),'engine':'cairosvg'}))
        sys.exit(0)
    except Exception as e:
        cairosvg_err = str(e)
    # fallback: Pillow cannot render svg directly; try wand
    try:
        from wand.image import Image as WImage
        with WImage(filename=inp) as img:
            if w or h:
                img.resize(w or img.width, h or img.height)
            img.format = ext.lstrip('.').upper()
            img.save(filename=out)
        print(json.dumps({'ok':True,'path':out,'bytes':os.path.getsize(out),'engine':'wand'}))
        sys.exit(0)
    except Exception as e:
        wand_err = str(e)
    print(json.dumps({'ok':False,'error':'Gagal render SVG. Install salah satu: pip install cairosvg (disarankan) atau wand+ImageMagick.','detail':{'cairosvg':cairosvg_err,'wand':wand_err}}))
    sys.exit(2)
else:
    from PIL import Image
    im = Image.open(inp)
    if w or h:
        # keep aspect when one side missing
        ow, oh = im.size
        if w and not h: h = max(1, int(oh * (w/ow)))
        if h and not w: w = max(1, int(ow * (h/oh)))
        im = im.resize((w,h), Image.LANCZOS)
    if ext in ('.jpg','.jpeg') and im.mode in ('RGBA','LA','P'):
        bg = Image.new('RGB', im.size, (255,255,255))
        if im.mode == 'P': im = im.convert('RGBA')
        bg.paste(im, mask=im.split()[-1] if im.mode.endswith('A') else None)
        im = bg
    im.save(out)
    print(json.dumps({'ok':True,'path':out,'bytes':os.path.getsize(out),'engine':'pillow','size':list(im.size)}))
`;
        const args = ['-c', py, resolvedIn, resolvedOut, String(width ?? ''), String(height ?? ''), String(scale ?? '')];
        const out = await new Promise((resolve) => {
          const child = spawn('python', args, { windowsHide: true });
          let stdout = '', stderr = '';
          child.stdout.on('data', d => stdout += d.toString());
          child.stderr.on('data', d => stderr += d.toString());
          child.on('error', err => resolve({ code: -1, stdout, stderr: err.message }));
          child.on('close', code => resolve({ code, stdout, stderr }));
        });
        let data = null;
        try { data = JSON.parse((out.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || 'null'); } catch {}
        if (out.code === 0 && data && data.ok) { data.previewUrl = '/api/file-preview?path=' + encodeURIComponent(data.path || resolvedOut); data.downloadUrl = '/api/file-preview?path=' + encodeURIComponent(data.path || resolvedOut) + '&download=1'; return sendJson(res, 200, data); }
        return sendJson(res, 500, { error: (data && data.error) || 'Gagal render image.', detail: (data && data.detail) || out.stderr || out.stdout });
      } catch (err) { sendJson(res, err.statusCode || 500, { error: err.message }); }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/download-file') {
      try {
        const raw = await readBody(req);
        const payload = raw ? JSON.parse(raw) : {};
        const fileUrl = String(payload.url || '').trim();
        const outputPath = String(payload.outputPath || payload.path || '').trim();
        if (!fileUrl) { sendJson(res, 400, { error: 'url wajib diisi.' }); return; }
        if (!outputPath) { sendJson(res, 400, { error: 'outputPath wajib diisi.' }); return; }
        if (!/^https?:\/\//i.test(fileUrl)) { sendJson(res, 400, { error: 'URL harus http/https.' }); return; }
        const resolved = path.resolve(outputPath);
        assertPathAllowed(resolved, getSecurity(loadConfig()), 'Path download-file');
        const resp = await fetch(fileUrl, { headers: { 'User-Agent': 'Mozilla/5.0' }, redirect: 'follow' });
        if (!resp.ok) { sendJson(res, 502, { error: 'Gagal download: HTTP ' + resp.status }); return; }
        const maxBytes = 20 * 1024 * 1024;
        const ab = await resp.arrayBuffer();
        if (ab.byteLength > maxBytes) { sendJson(res, 413, { error: 'File terlalu besar (maks 20MB).' }); return; }
        const buf = Buffer.from(ab);
        fs.mkdirSync(path.dirname(resolved), { recursive: true });
        fs.writeFileSync(resolved, buf);
        sendJson(res, 200, { ok: true, path: resolved, bytes: buf.length, contentType: resp.headers.get('content-type') || '', previewUrl: '/api/file-preview?path=' + encodeURIComponent(resolved), downloadUrl: '/api/file-preview?path=' + encodeURIComponent(resolved) + '&download=1' });
      } catch (err) { sendJson(res, err.statusCode || 500, { error: err.message }); }
      return;
    }

    if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/api/file-preview') {
      try {
        const inputPath = String((url && url.searchParams && url.searchParams.get('path')) || '').trim();
        if (!inputPath) { sendJson(res, 400, { error: 'Path kosong.' }); return; }
        const resolved = path.resolve(inputPath);
        // preview/read-only diizinkan lintas folder
        const fs = require('fs');
        if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
          sendJson(res, 404, { error: 'File tidak ditemukan: ' + resolved });
          return;
        }
        const ext = path.extname(resolved).toLowerCase();

        // Office-like formats: convert to HTML preview (browser-like)
        const officeExts = new Set(['.docx', '.xlsx', '.xls', '.pptx', '.csv']);
        if (officeExts.has(ext)) {
          const html = buildOfficePreviewHtml(resolved, ext);
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(html);
          return;
        }

        const types = {
          '.pdf': 'application/pdf',
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.gif': 'image/gif',
          '.webp': 'image/webp',
          '.svg': 'image/svg+xml',
          '.bmp': 'image/bmp',
          '.txt': 'text/plain; charset=utf-8',
          '.md': 'text/markdown; charset=utf-8',
          '.json': 'application/json; charset=utf-8',
          '.html': 'text/html; charset=utf-8',
          '.htm': 'text/html; charset=utf-8',
          '.csv': 'text/csv; charset=utf-8',
          '.xml': 'application/xml; charset=utf-8',
          '.mp4': 'video/mp4',
          '.webm': 'video/webm',
          '.mp3': 'audio/mpeg',
          '.wav': 'audio/wav',
        };
        const contentType = types[ext] || 'application/octet-stream';
        const stat = fs.statSync(resolved);
        const wantDownload = String((url && url.searchParams && url.searchParams.get('download')) || '') === '1';
        const fileName = path.basename(resolved).replace(/[^a-zA-Z0-9._-]/g, '_');
        const total = stat.size;
        const range = String(req.headers.range || '');

        if (range && /^bytes=\d*-\d*$/.test(range)) {
          const m = range.match(/^bytes=(\d*)-(\d*)$/);
          let start = m[1] === '' ? NaN : parseInt(m[1], 10);
          let end = m[2] === '' ? NaN : parseInt(m[2], 10);
          if (Number.isNaN(start) && !Number.isNaN(end)) { // suffix bytes
            start = Math.max(0, total - end);
            end = total - 1;
          } else {
            if (Number.isNaN(start)) start = 0;
            if (Number.isNaN(end) || end >= total) end = total - 1;
          }
          if (start > end || start >= total) {
            res.writeHead(416, { 'Content-Range': `bytes */${total}`, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
            res.end();
            return;
          }
          res.writeHead(206, {
            'Content-Type': contentType,
            'Content-Length': (end - start + 1),
            'Content-Range': `bytes ${start}-${end}/${total}`,
            'Accept-Ranges': 'bytes',
            'Content-Disposition': (wantDownload ? 'attachment' : 'inline') + `; filename="${fileName}"`,
            'Cache-Control': 'no-store',
          });
          if (req.method === 'HEAD') { res.end(); return; }
          fs.createReadStream(resolved, { start, end }).pipe(res);
          return;
        }

        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': total,
          'Accept-Ranges': 'bytes',
          'Content-Disposition': (wantDownload ? 'attachment' : 'inline') + `; filename="${fileName}"`,
          'Cache-Control': 'no-store',
        });
        if (req.method === 'HEAD') { res.end(); return; }
        fs.createReadStream(resolved).pipe(res);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message || 'Gagal preview file.' });
      }
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }

    return false;
  };
}

module.exports = { createWorkspaceRoutes };


