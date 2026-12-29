const path = require('path');
const { app, BrowserWindow, BrowserView, ipcMain, Menu } = require('electron');

let mainWindow = null;
let browserView = null;
let serverStarted = false;
let browserViewMode = 'desktop';
let browserViewDefaultUA = '';

function startServer() {
  if (serverStarted) return;
  process.env.PORT = process.env.PORT || '3080';
  const { createRiaServer, registerProcessHandlers } = require(path.join(__dirname, '..', 'server.js'));
  registerProcessHandlers();
  const ria = createRiaServer();
  const PORT = Number(process.env.PORT) || 3080;
  const FALLBACK_PORTS = [3080, 3300, 3880, 3456, 12780, 18080].filter((p, i, a) => a.indexOf(p) === i);
  const portCandidates = FALLBACK_PORTS.filter((p) => p !== PORT);
  ria.cleanupTempFiles();
  setInterval(ria.cleanupTempFiles, 6 * 60 * 60 * 1000).unref?.();
  ria.startServer(PORT, portCandidates);
  serverStarted = true;
}

function ensureBrowserView() {
  if (!mainWindow) return null;
  if (browserView) return browserView;
  browserView = new BrowserView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    }
  });
  mainWindow.addBrowserView(browserView);
  browserView.setAutoResize({ width: false, height: false });
  try { browserView.setBounds({ x: 0, y: 0, width: 0, height: 0 }); } catch {}
  try { browserView.webContents.setZoomFactor(0.7); } catch {}

  const thinScrollbarCss = `
    * { scrollbar-width: thin; scrollbar-color: rgba(120,120,120,.55) transparent; }
    *::-webkit-scrollbar { width: 6px !important; height: 6px !important; }
    *::-webkit-scrollbar-track { background: transparent !important; }
    *::-webkit-scrollbar-thumb { background: rgba(120,120,120,.55) !important; border-radius: 999px !important; }
    *::-webkit-scrollbar-thumb:hover { background: rgba(120,120,120,.8) !important; }
    *::-webkit-scrollbar-corner { background: transparent !important; }
  `;
  browserView.webContents.on('dom-ready', () => {
    browserView?.webContents?.insertCSS(thinScrollbarCss).catch(() => {});
  });

  return browserView;
}

function applyBrowserViewMode(mode) {
  if (!browserView) return;
  const next = mode === 'mobile' ? 'mobile' : 'desktop';
  if (next === browserViewMode) return;
  const wc = browserView.webContents;
  if (!browserViewDefaultUA) {
    try { browserViewDefaultUA = String(wc.getUserAgent() || '').replace(/ Electron\/[^\s]+/g, ''); } catch {}
  }
  try {
    if (next === 'mobile') {
      wc.setUserAgent('Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36');
    } else {
      wc.setUserAgent(browserViewDefaultUA || '');
    }
    browserViewMode = next;
    const current = String(wc.getURL() || '');
    if (current && /^https?:/i.test(current)) {
      try { wc.reload(); } catch {}
    }
  } catch {}
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    backgroundColor: '#111111',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    }
  });
  mainWindow.setMenuBarVisibility(false);

  const port = process.env.PORT || '3080';
  mainWindow.loadURL(`http://127.0.0.1:${port}/chat.html`);

  // Shortcut DevTools tetap tersedia walau menu bar disembunyikan.
  mainWindow.webContents.on('before-input-event', (_event, input) => {
    if (!input || input.type !== 'keyDown') return;
    const key = String(input.key || '').toLowerCase();
    if (key === 'f12' || (input.control && input.shift && key === 'i')) {
      mainWindow.webContents.toggleDevTools();
    }
  });

  mainWindow.on('resize', () => {
    // renderer akan kirim bounds terbaru; ini fallback
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    browserView = null;
  });
}

ipcMain.handle('ria-browser-open', async (_evt, payload = {}) => {
  const view = ensureBrowserView();
  if (!view) return { ok: false, error: 'Window belum siap.' };
  const url = String(payload.url || 'https://www.google.com');
  const tryLoad = async () => {
    try {
      await view.webContents.loadURL(url);
      return { ok: true };
    } catch (e) {
      const msg = String(e && e.message || e);
      // ERR_ABORTED (-3) sering terjadi saat navigasi diganti/redirect cepat; abaikan jika URL sudah berubah.
      if (msg.includes('ERR_ABORTED')) return { ok: true, aborted: true };
      return { ok: false, error: msg };
    }
  };
  let r = await tryLoad();
  // Retry sekali untuk error jaringan transient.
  if (!r.ok && /ERR_CONNECTION_CLOSED|ERR_CONNECTION_RESET|ERR_CONNECTION_TIMED_OUT|ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_NAME_NOT_RESOLVED|ERR_TIMED_OUT/i.test(String(r.error || ''))) {
    await new Promise(res => setTimeout(res, 700));
    r = await tryLoad();
  }
  if (!r.ok) return { ok: false, error: r.error, url: (view&&view.webContents&&!view.webContents.isDestroyed()?(()=>{try{return view.webContents.getURL()}catch{return ''}})():'') , title: (view&&view.webContents&&!view.webContents.isDestroyed()?(()=>{try{return view.webContents.getTitle()}catch{return ''}})():'') };
  return { ok: true, url: (view&&view.webContents&&!view.webContents.isDestroyed()?(()=>{try{return view.webContents.getURL()}catch{return ''}})():'') , title: (view&&view.webContents&&!view.webContents.isDestroyed()?(()=>{try{return view.webContents.getTitle()}catch{return ''}})():'') };
});

ipcMain.handle('ria-browser-set-bounds', async (_evt, bounds = {}) => {
  const view = ensureBrowserView();
  if (!view) return { ok: false };
  const x = Math.max(0, Math.round(Number(bounds.x) || 0));
  const y = Math.max(0, Math.round(Number(bounds.y) || 0));
  const width = Math.max(0, Math.round(Number(bounds.width) || 0));
  const height = Math.max(0, Math.round(Number(bounds.height) || 0));
  const mode = bounds && bounds.mode === 'mobile' ? 'mobile' : 'desktop';
  if (width > 50 && height > 50) {
    applyBrowserViewMode(mode);
    view.setBounds({ x, y, width, height });
  } else {
    // sembunyikan dengan mengecilkan bounds
    try { view.setBounds({ x: 0, y: 0, width: 0, height: 0 }); } catch {}
  }
  return { ok: true, mode: browserViewMode };
});

ipcMain.handle('ria-browser-hide', async () => {
  if (browserView && mainWindow) {
    try { mainWindow.removeBrowserView(browserView); } catch {}
    try { browserView.webContents.destroy(); } catch {}
    browserView = null;
  }
  return { ok: true };
});

ipcMain.handle('ria-browser-nav', async (_evt, payload = {}) => {
  const view = ensureBrowserView();
  if (!view) return { ok: false, error: 'Browser view belum siap.' };
  const action = String(payload.action || '');
  try {
    if (action === 'back' && view.webContents.canGoBack()) view.webContents.goBack();
    if (action === 'forward' && view.webContents.canGoForward()) view.webContents.goForward();
    if (action === 'reload') view.webContents.reload();
    if (action === 'goto' && payload.url) await view.webContents.loadURL(String(payload.url));
  } catch (e) {
    const msg = String(e && e.message || e);
    if (!msg.includes('ERR_ABORTED')) return { ok: false, error: msg, url: (view&&view.webContents&&!view.webContents.isDestroyed()?(()=>{try{return view.webContents.getURL()}catch{return ''}})():'') , title: (view&&view.webContents&&!view.webContents.isDestroyed()?(()=>{try{return view.webContents.getTitle()}catch{return ''}})():'') };
  }
  return { ok: true, url: (view&&view.webContents&&!view.webContents.isDestroyed()?(()=>{try{return view.webContents.getURL()}catch{return ''}})():'') , title: (view&&view.webContents&&!view.webContents.isDestroyed()?(()=>{try{return view.webContents.getTitle()}catch{return ''}})():'') };
});

ipcMain.handle('ria-browser-get-state', async () => {
  if (!browserView) return { ok: true, active: false };
  return { ok: true, active: true, url: (browserView&&browserView.webContents&&!browserView.webContents.isDestroyed()?(()=>{try{return browserView.webContents.getURL()}catch{return ''}})():'') , title: (browserView&&browserView.webContents&&!browserView.webContents.isDestroyed()?(()=>{try{return browserView.webContents.getTitle()}catch{return ''}})():'') , zoomFactor: (browserView&&browserView.webContents&&!browserView.webContents.isDestroyed()?(()=>{try{return browserView.webContents.getZoomFactor()}catch{return 1}})():1) };
});

ipcMain.handle('ria-browser-zoom', async (_evt, payload = {}) => {
  if (!browserView) return { ok: false, error: 'Browser view belum siap.' };
  const wc = browserView.webContents;
  const action = String(payload.action || '');
  let factor = wc.getZoomFactor();
  if (action === 'in') factor = Math.min(3, +(factor + 0.1).toFixed(2));
  else if (action === 'out') factor = Math.max(0.5, +(factor - 0.1).toFixed(2));
  else if (action === 'reset') factor = 1;
  wc.setZoomFactor(factor);
  return { ok: true, zoomFactor: factor };
});

app.whenReady().then(() => {
  // Jangan Menu.setApplicationMenu(null) karena ikut menghapus shortcut bawaan (Ctrl+R/F5/dll).
  // Menu bar disembunyikan lewat opsi window.
  startServer();
  // beri waktu server listen
  setTimeout(createWindow, 800);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
