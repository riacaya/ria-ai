const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { sanitizeReportContent } = require('./textSanitizer');

function runPython({ code, timeoutMs = 30000, workspaceDir }) {
  return new Promise((resolve, reject) => {
    if (!code || !String(code).trim()) return reject(Object.assign(new Error('Kode Python kosong.'), { statusCode: 400 }));
    if (!fs.existsSync(workspaceDir)) fs.mkdirSync(workspaceDir, { recursive: true });
    const ts = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    const scriptPath = path.join(workspaceDir, `run_${ts}.py`);
    fs.writeFileSync(scriptPath, String(code), 'utf8');

    const safeTimeout = Math.min(Math.max(Number(timeoutMs) || 30000, 1000), 120000);
    const py = spawn('python', [scriptPath], {
      cwd: workspaceDir,
      windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    });

    let stdout = '';
    let stderr = '';
    let done = false;
    const killTimer = setTimeout(() => {
      if (done) return;
      try { py.kill('SIGKILL'); } catch {}
    }, safeTimeout);

    py.stdout.on('data', (d) => { stdout += d.toString('utf8'); if (stdout.length > 200000) stdout = stdout.slice(0, 200000) + '\n...[dipotong]'; });
    py.stderr.on('data', (d) => { stderr += d.toString('utf8'); if (stderr.length > 200000) stderr = stderr.slice(0, 200000) + '\n...[dipotong]'; });
    const cleanupScript = () => {
      try { if (scriptPath && fs.existsSync(scriptPath) && path.basename(scriptPath).startsWith('run_')) fs.unlinkSync(scriptPath); } catch {}
    };
    py.on('error', (err) => {
      if (done) return;
      done = true;
      clearTimeout(killTimer);
      cleanupScript();
      reject(Object.assign(new Error('Gagal menjalankan Python: ' + err.message), { statusCode: 500 }));
    });
    py.on('close', (codeExit) => {
      if (done) return;
      done = true;
      clearTimeout(killTimer);
      cleanupScript();
      resolve({ ok: true, exitCode: codeExit, stdout, stderr, scriptPath, workspaceDir });
    });
  });
}

function convertOfficeToPdfWithCom({ inputPath, outputPath, app }) {
  return new Promise((resolve) => {
    const script = [
      'import sys, os, traceback',
      'inp = sys.argv[1]',
      'out = sys.argv[2]',
      'app_name = sys.argv[3]',
      'try:',
      '    import pythoncom',
      "    pythoncom.CoInitialize()",
      '    import win32com.client',
      "    if app_name == 'word':",
      "        word = win32com.client.DispatchEx('Word.Application')",
      '        word.Visible = False',
      '        doc = word.Documents.Open(inp)',
      '        # 17 = wdExportFormatPDF',
      '        doc.ExportAsFixedFormat(out, ExportFormat=17)',
      '        doc.Close(False)',
      '        word.Quit()',
      "    elif app_name == 'excel':",
      "        xl = win32com.client.DispatchEx('Excel.Application')",
      '        xl.Visible = False',
      "        wb = xl.Workbooks.Open(inp)",
      '        # 0 = xlTypePDF',
      "        wb.ExportAsFixedFormat(0, out)",
      '        wb.Close(False)',
      '        xl.Quit()',
      "    elif app_name == 'ppt':",
      "        pp = win32com.client.DispatchEx('PowerPoint.Application')",
      "        pres = pp.Presentations.Open(inp, WithWindow=False)",
      '        # 32 = ppSaveAsPDF',
      '        pres.SaveAs(out, 32)',
      '        pres.Close()',
      '        pp.Quit()',
      '    else:',
      "        raise RuntimeError('unknown app')",
      "    print(out)",
      'except Exception:',
      '    traceback.print_exc()',
      '    sys.exit(1)',
    ].join('\n');
    const dir = path.dirname(path.resolve(outputPath));
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, `_com_pdf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,6)}.py`);
    fs.writeFileSync(tmp, script, 'utf8');
    const child = spawn('python', [tmp, path.resolve(inputPath), path.resolve(outputPath), String(app)], { cwd: dir, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    let stdout=''; let stderr=''; let done=false;
    const timer = setTimeout(() => { if (done) return; done=true; try{child.kill('SIGKILL');}catch{} try{fs.unlinkSync(tmp);}catch{} resolve({ ok:false, stderr:'timeout' }); }, 120000);
    child.stdout.on('data', d => { stdout += d.toString('utf8'); });
    child.stderr.on('data', d => { stderr += d.toString('utf8'); });
    child.on('error', err => { if(done) return; done=true; clearTimeout(timer); try{fs.unlinkSync(tmp);}catch{} resolve({ ok:false, stderr: err.message }); });
    child.on('close', code => { if(done) return; done=true; clearTimeout(timer); try{fs.unlinkSync(tmp);}catch{} resolve({ ok: code === 0 && fs.existsSync(path.resolve(outputPath)), stdout, stderr }); });
  });
}

async function makePdf({ title, content, contentPath, outputPath, workspaceDir }) {
  let rawContent = String(content || '');
  if (!rawContent.trim() && contentPath) {
    const cp = path.resolve(String(contentPath));
    if (!fs.existsSync(cp)) throw Object.assign(new Error('contentPath tidak ditemukan: ' + cp), { statusCode: 400 });
    rawContent = fs.readFileSync(cp, 'utf8');
  }
  if (!String(rawContent || '').trim()) throw Object.assign(new Error('Konten kosong. Isi content atau contentPath.'), { statusCode: 400 });
  const safeTitle = String(title || 'Laporan').slice(0, 200);
  const safeContent = sanitizeReportContent(String(rawContent || '')).slice(0, 500000);
  const resolved = path.resolve(outputPath);
  if (!fs.existsSync(workspaceDir)) fs.mkdirSync(workspaceDir, { recursive: true });

  // Prefer Word COM: generate DOCX then export to PDF (much cleaner layout)
  try {
    const { makeDocx } = require('./artifactService');
    const tmpDocx = resolved.replace(/\.pdf$/i, '') + '.__tmp.docx';
    const docxRes = await makeDocx({ title: safeTitle, content: safeContent, outputPath: tmpDocx, cwd: workspaceDir });
    if (docxRes && docxRes.ok && fs.existsSync(tmpDocx)) {
      const conv = await convertOfficeToPdfWithCom({ inputPath: tmpDocx, outputPath: resolved, app: 'word' });
      try { fs.unlinkSync(tmpDocx); } catch {}
      if (conv && conv.ok && fs.existsSync(resolved)) {
        return { ok: true, path: resolved, bytes: fs.statSync(resolved).size, engine: 'word-com' };
      }
    } else {
      try { if (fs.existsSync(tmpDocx)) fs.unlinkSync(tmpDocx); } catch {}
    }
  } catch (_) {
    // fallback to reportlab below
  }

  // Fallback: ReportLab renderer (script dipisah agar mudah di-upgrade)
  return await new Promise((resolve, reject) => {
    const scriptPath = path.join(__dirname, 'tools', 'make_pdf.py');
    if (!fs.existsSync(scriptPath)) {
      return reject(Object.assign(new Error('Script PDF tidak ditemukan: ' + scriptPath), { statusCode: 500 }));
    }
    const child = spawn('python', [scriptPath], { cwd: workspaceDir, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    let stdout = ''; let stderr = ''; let done = false;
    const killTimer = setTimeout(() => { if (done) return; try { child.kill('SIGKILL'); } catch {} }, 120000);
    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
    child.on('error', (err) => { if (done) return; done = true; clearTimeout(killTimer); reject(Object.assign(new Error(err.message), { statusCode: 500 })); });
    child.on('close', (code) => {
      if (done) return; done = true; clearTimeout(killTimer);
      if (code !== 0) return reject(Object.assign(new Error('Gagal membuat PDF'), { statusCode: 500, detail: { stderr, stdout } }));
      resolve({ ok: true, path: resolved, bytes: fs.existsSync(resolved) ? fs.statSync(resolved).size : 0, engine: 'reportlab' });
    });
    try {
      child.stdin.write(JSON.stringify({ title: safeTitle, content: safeContent, out: resolved }));
      child.stdin.end();
    } catch (e) {
      if (!done) { done = true; clearTimeout(killTimer); try { child.kill('SIGKILL'); } catch {} reject(Object.assign(new Error('Gagal mengirim payload ke script PDF: ' + e.message), { statusCode: 500 })); }
    }
  });
}

function runCommand({ command, cwd, timeoutMs = 30000, sandbox, isDangerousCommand, assertPathAllowed }) {
  return new Promise((resolve, reject) => {
    if (!command || !String(command).trim()) return reject(Object.assign(new Error('Command kosong.'), { statusCode: 400 }));
    if (sandbox.sandbox && isDangerousCommand(command)) return reject(Object.assign(new Error('Command diblokir oleh sandbox.'), { statusCode: 403 }));
    const resolvedCwd = path.resolve(cwd);
    assertPathAllowed(resolvedCwd, sandbox, 'CWD');
    const safeTimeout = Math.min(Math.max(Number(timeoutMs) || 30000, 1000), 120000);
    const shell = process.platform === 'win32' ? 'powershell.exe' : 'bash';
    const args = process.platform === 'win32' ? ['-NoProfile', '-Command', command] : ['-lc', command];
    const child = spawn(shell, args, { cwd: resolvedCwd, windowsHide: true, env: { ...process.env } });
    let stdout = ''; let stderr = ''; let done = false;
    const killTimer = setTimeout(() => { if (done) return; try { child.kill('SIGKILL'); } catch {} }, safeTimeout);
    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); if (stdout.length > 200000) stdout = stdout.slice(0, 200000) + '\n...[dipotong]'; });
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); if (stderr.length > 200000) stderr = stderr.slice(0, 200000) + '\n...[dipotong]'; });
    child.on('error', (err) => { if (done) return; done = true; clearTimeout(killTimer); reject(Object.assign(new Error('Gagal menjalankan command: ' + err.message), { statusCode: 500 })); });
    child.on('close', (codeExit) => { if (done) return; done = true; clearTimeout(killTimer); resolve({ ok: true, exitCode: codeExit, stdout, stderr, cwd: resolvedCwd }); });
  });
}

module.exports = { runPython, makePdf, runCommand };
