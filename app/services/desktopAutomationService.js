const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

function runPython(code, { timeoutMs = 30000, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const py = spawn('python', ['-c', code], { cwd: cwd || process.cwd(), windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    let stdout = '', stderr = '', done = false;
    const timer = setTimeout(() => { if (done) return; done = true; try { py.kill('SIGKILL'); } catch {} reject(Object.assign(new Error('Timeout desktop automation.'), { statusCode: 504 })); }, Math.min(Math.max(timeoutMs || 30000, 1000), 120000));
    py.stdout.on('data', d => { stdout += d.toString('utf8'); if (stdout.length > 200000) stdout = stdout.slice(0, 200000); });
    py.stderr.on('data', d => { stderr += d.toString('utf8'); if (stderr.length > 200000) stderr = stderr.slice(0, 200000); });
    py.on('error', err => { if (done) return; done = true; clearTimeout(timer); reject(Object.assign(new Error('Gagal menjalankan Python: ' + err.message), { statusCode: 500 })); });
    py.on('close', codeExit => { if (done) return; done = true; clearTimeout(timer); resolve({ ok: codeExit === 0, exitCode: codeExit, stdout, stderr }); });
  });
}

function jsonOut(obj) { return JSON.stringify(obj); }

async function desktopAction(payload, { workspaceDir }) {
  const action = String(payload.action || '').trim();
  const timeoutMs = payload.timeoutMs || 30000;
  const b64 = (s) => Buffer.from(String(s ?? ''), 'utf8').toString('base64');
  const arg = (k) => payload[k];

  const common = `
import json, base64, sys
def b64(s):
    try: return base64.b64decode(s).decode('utf-8')
    except: return ''
`;
  let code = '';
  if (action === 'screenshot') {
    const out = String(arg('outputPath') || path.join(workspaceDir, `screenshot_${Date.now()}.png`));
    code = common + `
out = r'''${out.replace(/\\/g,'\\\\')}'''
try:
    import pyautogui
    img = pyautogui.screenshot()
    img.save(out)
    print(json.dumps({"ok":True,"path":out,"width":img.size[0],"height":img.size[1]}))
except Exception as e:
    print(json.dumps({"ok":False,"error":str(e),"hint":"Install: pip install pyautogui pillow"}))
`;
  } else if (action === 'mouse_position') {
    code = common + `
try:
    import pyautogui
    x,y = pyautogui.position()
    print(json.dumps({"ok":True,"x":x,"y":y}))
except Exception as e:
    print(json.dumps({"ok":False,"error":str(e),"hint":"Install: pip install pyautogui"}))
`;
  } else if (action === 'mouse_move') {
    code = common + `
try:
    import pyautogui
    pyautogui.moveTo(int(${Number(arg('x')||0)}), int(${Number(arg('y')||0)}), duration=float(${Number(arg('duration')||0)}))
    x,y=pyautogui.position(); print(json.dumps({"ok":True,"x":x,"y":y}))
except Exception as e:
    print(json.dumps({"ok":False,"error":str(e),"hint":"Install: pip install pyautogui"}))
`;
  } else if (action === 'mouse_click') {
    const button = String(arg('button') || 'left');
    const clicks = Number(arg('clicks') || 1);
    code = common + `
try:
    import pyautogui
    x=${arg('x')==null?'None':'int('+Number(arg('x'))+')'}
    y=${arg('y')==null?'None':'int('+Number(arg('y'))+')'}
    pyautogui.click(x=x,y=y,clicks=int(${clicks}),button=${JSON.stringify(button)})
    px,py=pyautogui.position(); print(json.dumps({"ok":True,"x":px,"y":py,"button":${JSON.stringify(button)},"clicks":int(${clicks})}))
except Exception as e:
    print(json.dumps({"ok":False,"error":str(e),"hint":"Install: pip install pyautogui"}))
`;
  } else if (action === 'mouse_drag') {
    code = common + `
try:
    import pyautogui
    pyautogui.moveTo(int(${Number(arg('x1')||0)}), int(${Number(arg('y1')||0)}))
    pyautogui.dragTo(int(${Number(arg('x2')||0)}), int(${Number(arg('y2')||0)}), duration=float(${Number(arg('duration')||0.3)}), button=${JSON.stringify(String(arg('button')||'left'))})
    x,y=pyautogui.position(); print(json.dumps({"ok":True,"x":x,"y":y}))
except Exception as e:
    print(json.dumps({"ok":False,"error":str(e),"hint":"Install: pip install pyautogui"}))
`;
  } else if (action === 'scroll') {
    code = common + `
try:
    import pyautogui
    pyautogui.scroll(int(${Number(arg('amount')||0)}))
    print(json.dumps({"ok":True,"amount":int(${Number(arg('amount')||0)})}))
except Exception as e:
    print(json.dumps({"ok":False,"error":str(e),"hint":"Install: pip install pyautogui"}))
`;
  } else if (action === 'type_text') {
    const text = String(arg('text') || '');
    code = common + `
try:
    import pyautogui
    text = base64.b64decode(${JSON.stringify(b64(text))}).decode('utf-8')
    pyautogui.write(text, interval=float(${Number(arg('interval')||0.02)})) if text.isascii() else pyautogui.typewrite(text)
    # fallback for unicode: use clipboard paste
    try:
        if not text.isascii():
            import pyperclip, time
            pyperclip.copy(text); pyautogui.hotkey('ctrl','v'); time.sleep(0.05)
    except: pass
    print(json.dumps({"ok":True,"chars":len(text)}))
except Exception as e:
    # unicode fallback via clipboard only
    try:
        import pyperclip, pyautogui, time
        text = base64.b64decode(${JSON.stringify(b64(text))}).decode('utf-8')
        pyperclip.copy(text); pyautogui.hotkey('ctrl','v'); time.sleep(0.05)
        print(json.dumps({"ok":True,"chars":len(text),"mode":"clipboard"}))
    except Exception as e2:
        print(json.dumps({"ok":False,"error":str(e2),"hint":"Install: pip install pyautogui pyperclip"}))
`;
  } else if (action === 'hotkey') {
    const keys = Array.isArray(arg('keys')) ? arg('keys').map(String) : [];
    code = common + `
try:
    import pyautogui
    keys = json.loads(base64.b64decode(${JSON.stringify(b64(JSON.stringify(keys)))}).decode('utf-8'))
    pyautogui.hotkey(*keys)
    print(json.dumps({"ok":True,"keys":keys}))
except Exception as e:
    print(json.dumps({"ok":False,"error":str(e),"hint":"Install: pip install pyautogui"}))
`;
  } else if (action === 'press') {
    const key = String(arg('key') || '');
    code = common + `
try:
    import pyautogui
    pyautogui.press(${JSON.stringify(key)}, presses=int(${Number(arg('presses')||1)}))
    print(json.dumps({"ok":True,"key":${JSON.stringify(key)}}))
except Exception as e:
    print(json.dumps({"ok":False,"error":str(e),"hint":"Install: pip install pyautogui"}))
`;
  } else if (action === 'list_windows') {
    code = `
import json, subprocess
try:
    # Windows fallback without extra deps
    ps = "Get-Process | Where-Object {$_.MainWindowTitle} | Select-Object Id,ProcessName,MainWindowTitle | Sort-Object ProcessName | ConvertTo-Json -Compress"
    r = subprocess.run(['powershell','-NoProfile','-Command',ps], capture_output=True, text=True, timeout=15)
    out = (r.stdout or '').strip()
    data = json.loads(out) if out else []
    if isinstance(data, dict): data=[data]
    print(json.dumps({"ok":True,"windows":data[:200]}))
except Exception as e:
    print(json.dumps({"ok":False,"error":str(e)}))
`;
  } else if (action === 'focus_window') {
    const title = String(arg('title') || '');
    code = common + `
title = base64.b64decode(${JSON.stringify(b64(title))}).decode('utf-8')
try:
    import pygetwindow as gw
    wins = gw.getWindowsWithTitle(title)
    if not wins:
        print(json.dumps({"ok":False,"error":"Window tidak ditemukan","title":title}))
    else:
        w=wins[0]
        try: w.activate()
        except: 
            try: w.minimize(); w.restore()
            except: pass
        print(json.dumps({"ok":True,"title":w.title,"left":w.left,"top":w.top,"width":w.width,"height":w.height}))
except Exception as e:
    # fallback powershell AppActivate
    try:
        import subprocess
        ps = f\"(New-Object -ComObject WScript.Shell).AppActivate('{title.replace(\"'\",\"''\")}')\"
        r=subprocess.run(['powershell','-NoProfile','-Command',ps], capture_output=True, text=True, timeout=10)
        print(json.dumps({"ok":True,"fallback":"AppActivate","result":(r.stdout or '').strip()}))
    except Exception as e2:
        print(json.dumps({"ok":False,"error":str(e2),"hint":"Install: pip install pygetwindow"}))
`;
  } else {
    return { ok:false, error: 'Action tidak dikenal: ' + action, supported:['screenshot','mouse_position','mouse_move','mouse_click','mouse_drag','scroll','type_text','hotkey','press','list_windows','focus_window'] };
  }

  const result = await runPython(code, { timeoutMs, cwd: workspaceDir });
  const out = (result.stdout || '').trim();
  let data = null;
  try { data = JSON.parse(out.split(/\r?\n/).filter(Boolean).pop() || 'null'); } catch {}
  if (data && typeof data === 'object') return data;
  return { ok: result.ok, stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode };
}

module.exports = { desktopAction };
