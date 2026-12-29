(function () {
      // Guard: harus login dulu (panel login membuka app AI).
      if (localStorage.getItem('ria_ai_logged_in') !== '1') {
        window.location.replace('/');
        return;
      }

      const username = localStorage.getItem('ria_ai_username') || 'Pengguna';
      const userBadge = document.getElementById('userBadge');
      const headerModel = document.getElementById('headerModel');
      const messagesEl = document.getElementById('messages');
      const emptyState = document.getElementById('emptyState');
      const messageInput = document.getElementById('messageInput');
      const sendBtn = document.getElementById('sendBtn');
      const typingEl = document.getElementById('typing');
      const typingTextEl = document.getElementById('typingText');
      function setTypingText(t){ if (typingTextEl) typingTextEl.textContent = t; else if (typingEl) typingEl.textContent = t; }
      function getTypingText(){ return typingTextEl ? (typingTextEl.textContent||'') : (typingEl ? (typingEl.textContent||'') : ''); }
      const errorBanner = document.getElementById('errorBanner');
      const statusDot = document.getElementById('statusDot');
      const modelInput = document.getElementById('modelInput');
      const logoutBtn = document.getElementById('logoutBtn');
      const clearBtn = document.getElementById('clearBtn');
      const settingsBtn = document.getElementById('settingsBtn');
      const settingsPanel = document.getElementById('settingsPanel');
      const settingsBackdrop = document.getElementById('settingsBackdrop');
      const settingsClose = document.getElementById('settingsClose');
      const menuBtn = document.getElementById('menuBtn');
      const sidebarBackdrop = document.getElementById('sidebarBackdrop');
      const sidebarEl = document.querySelector('.sidebar');
      const mobileStatusDot = document.getElementById('mobileStatusDot');
      const rightPanelOpenBtn = document.getElementById('rightPanelOpenBtn');
      const rightPanelBtnMobile = document.getElementById('rightPanelBtnMobile');
      const rightPanel = document.getElementById('rightPanel');
      const rightResizeHandle = document.getElementById('rightResizeHandle');
      const leftResizeHandle = document.getElementById('leftResizeHandle');
      const rightPanelClose = document.getElementById('rightPanelClose');
      const wsTabsEl = document.getElementById('wsTabs');
      const wsContent = document.getElementById('wsContent');

      // Browser-like workspace tabs
      let wsTabs = [];
      let activeWsTabId = null;
      if (window.riaDesktop && window.riaDesktop.isDesktop && window.riaDesktop.browserHide) { window.riaDesktop.browserHide().catch(()=>{}); }
      let wsTabSeq = 1;
      const MAX_WS_TABS = 8;

      function enforceWsTabLimit(keepId = null) {
        while (wsTabs.length > MAX_WS_TABS) {
          const idx = wsTabs.findIndex((t) => t.id !== keepId && t.id !== activeWsTabId && !t.pinned);
          if (idx === -1) break;
          const [removed] = wsTabs.splice(idx, 1);
          if (!removed) break;
          if (typeof _webPreviewTabId !== 'undefined' && removed.id === _webPreviewTabId) _webPreviewTabId = null;
          if (typeof _filePreviewTabId !== 'undefined' && removed.id === _filePreviewTabId) _filePreviewTabId = null;
          if (typeof _pyTabId !== 'undefined' && removed.id === _pyTabId) _pyTabId = null;
        }
      }

            function wsIconFor(type) {
        if (type === 'folder') return '📁';
        if (type === 'web') return '🌐';
        if (type === 'file') return '📄';
        if (type === 'python') return '🐍';
        if (type === 'process') return '▶';
        if (type === 'task') return '☑';
        if (type === 'diff') return '±';
        if (type === 'pdf') return '📕';
        return '•';
      }
      function esc(s){ return String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
      function getActiveWsTab(){ return wsTabs.find(t=>t.id===activeWsTabId) || null; }
      function setActiveWsTab(id){ activeWsTabId = id; renderWsTabs(); renderWsContent(); }

      function closeWsTab(id, force){
        const idx = wsTabs.findIndex(t=>t.id===id);
        if (idx === -1) return;
        const tab = wsTabs[idx];
        if (tab && tab.pinned && !force) {
          // Tab folder kerja permanen: jangan ditutup, cukup aktifkan.
          setActiveWsTab(tab.id);
          return;
        }
        const wasActive = activeWsTabId === id;
        try { clearTimeout(tab && tab._autoCloseTimer); } catch {}
        wsTabs.splice(idx,1);
        if (!wsTabs.length) { activeWsTabId = null; renderWsTabs(); renderWsContent(); return; }
        if (wasActive) activeWsTabId = wsTabs[Math.max(0, idx-1)].id;
        renderWsTabs(); renderWsContent();
      }
      function scheduleAutoCloseTab(id, delayMs, force){
        const tab = wsTabs.find(t=>t.id===id);
        if (!tab || tab.pinned || !tab.transient) return;
        if (tab._autoCloseTimer && !force) return; // sudah terjadwal
        clearTimeout(tab._autoCloseTimer);
        tab._autoCloseTimer = setTimeout(() => {
          const t = wsTabs.find(x=>x.id===id);
          if (!t || t.pinned || !t.transient) return;
          // Jangan ganggu kalau tab masih proses berjalan.
          if (t.type === 'process' && t.run && t.run.status === 'running') { t._autoCloseTimer = null; return; }
          closeWsTab(id, true);
        }, Math.max(0, delayMs || 0));
      }
      setInterval(() => {
        try {
          (wsTabs || []).forEach(t => {
            if (!t || t.pinned || !t.transient) return;
            if (t.type === 'process') {
              const st = t.run && t.run.status;
              if (st && st !== 'running') scheduleAutoCloseTab(t.id, 1500);
            }
          });
        } catch {}
      }, 2000);
      function renderWsTabs(){
        if (!wsTabsEl) return;
        wsTabsEl.innerHTML = '';
        for (const t of wsTabs) {
          const btn = document.createElement('button');
          btn.type='button';
          btn.className = 'ws-tab' + (t.id === activeWsTabId ? ' active' : '');
          const icon = document.createElement('span'); icon.className='ws-tab-icon'; icon.textContent = wsIconFor(t.type) || t.icon || '•';
          const label = document.createElement('span'); label.className='ws-tab-title'; label.textContent = t.title || t.address || 'Tab';
          btn.appendChild(icon); btn.appendChild(label);
          btn.title = t.address || t.title || '';
          btn.addEventListener('click', () => setActiveWsTab(t.id));
          {
            const close = document.createElement('button');
            close.type='button'; close.className='ws-tab-close'; close.textContent='×';
            close.addEventListener('click', (e)=>{ e.stopPropagation(); closeWsTab(t.id, true); });
            btn.appendChild(close);
          }
          wsTabsEl.appendChild(btn);
        }
      }


      function getLastBrowserUrl() {
        try { return localStorage.getItem('ria_last_browser_url') || ''; } catch { return ''; }
      }
      function setLastBrowserUrl(url) {
        try { if (url && /^https?:/i.test(String(url))) localStorage.setItem('ria_last_browser_url', String(url)); } catch {}
      }

      async function loadFolderIntoTab(tab, dirPath) {
        tab.loading = true; tab.error = ''; renderWsContent();
        try {
          const target = String(dirPath || tab.address || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
          const res = await fetch('/api/folder?path=' + encodeURIComponent(target));
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
          tab.type = 'folder';
          tab.address = data.path || target;
          tab.title = (data.path || target).split(/[\\/]/).filter(Boolean).pop() || data.path || 'Folder';
          tab.icon = wsIconFor('folder');
          tab.items = Array.isArray(data.items) ? data.items : [];
          tab.treeRoots = tab.items;
          tab.parent = data.parent || null;
        } catch (e) {
          tab.error = e && e.message ? e.message : String(e);
        } finally {
          tab.loading = false;
          renderWsTabs(); renderWsContent();
        }
      }

      async function loadFileIntoTab(tab, filePath, opts = {}) {
        const activate = opts.activate !== false;
        tab.loading = true; tab.error = ''; if (activate && activeWsTabId === tab.id) renderWsContent();
        try {
          const data = await readPcFile(filePath);
          if (!data) { tab.error = 'Dibatalkan.'; return; }
          tab.type = 'file';
          tab.address = data.path || filePath;
          tab.title = (data.path || filePath).split(/[\\/]/).pop() || 'File';
          tab.icon = wsIconFor('file');
          tab.content = typeof data.content === 'string' ? data.content : JSON.stringify(data, null, 2);
        } catch (e) {
          tab.error = e && e.message ? e.message : String(e);
        } finally {
          tab.loading = false;
          if (activate && activeWsTabId === tab.id) renderWsContent();
          renderWsTabs();
        }
      }

      function openFileTab(filePath, opts = {}) {
        const p = String(filePath || '').trim();
        if (!p) return null;
        const activate = opts.activate !== false;
        const lower = p.toLowerCase();
        if (/\.(html?|xhtml)$/i.test(lower)) {
          const fileUrl = 'file:///' + p.replace(/\\/g, '/').replace(/^file:\/\/+/, '');
          return openWebTab(fileUrl, p.split(/[\\/]/).pop() || 'HTML', '', { activate });
        }
        const existing = wsTabs.find(x => x.type === 'file' && String(x.address || '').toLowerCase() === p.toLowerCase());
        if (existing) { if (activate) setActiveWsTab(existing.id); openRightPanel(); if (!activate) { renderWsTabs(); } return existing; }
        const tab = createWsTab({ type: 'file', title: p.split(/[\\/]/).pop() || 'File', address: p, transient: false }, activate);
        openRightPanel();
        loadFileIntoTab(tab, p, { activate });
        return tab;
      }

      async function browserApi(action, payload = {}) {
        const res = await fetch('/api/automation/browser', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ action, ...payload }) });
        const data = await res.json().catch(()=>({}));
        if (!res.ok || data.ok === false) throw new Error(data.error || ('HTTP '+res.status));
        return data;
      }

      async function browserTabLaunch(tab, targetUrl) {
        tab.loading = true; tab.error=''; tab.browserStatus=''; renderWsContent();
        try {
          const data = await browserApi('launch', { url: targetUrl || tab.address || 'about:blank', headless: true });
          tab.address = data.url || targetUrl || tab.address || '';
          tab.title = (data.title || data.url || 'Browser').slice(0,28);
          tab.icon = wsIconFor('web');
          tab.browserStatus = '';
          setLastBrowserUrl(tab.address);
        } catch (e) {
          tab.error = e.message || String(e);
          tab.browserStatus = 'Gagal launch: ' + (e.message || e);
        } finally {
          tab.loading = false;
          renderWsTabs(); renderWsContent();
        }
      }

      async function browserTabScreenshot(tab) {
        tab.loading = true; tab.error=''; tab.browserStatus=''; renderWsContent();
        try {
          const data = await browserApi('screenshot', { fullPage: false });
          tab.screenshotPath = data.path || '';
          tab.screenshotAt = Date.now();
          if (data.url) { tab.address = data.url; setLastBrowserUrl(tab.address); }
          tab.browserStatus = '';
        } catch (e) {
          tab.error = e.message || String(e);
          tab.browserStatus = 'Gagal screenshot: ' + (e.message || e);
        } finally {
          tab.loading = false;
          renderWsTabs(); renderWsContent();
        }
      }

      async function loadWebIntoTab(tab, url, opts = {}) {
        const activate = opts.activate !== false;
        tab.loading = true; tab.error=''; tab.browserStatus=''; if (activate && activeWsTabId===tab.id) renderWsContent();
        try {
          // Desktop shell: gunakan BrowserView asli (native), bukan screenshot Playwright.
          if (window.riaDesktop && window.riaDesktop.isDesktop) {
            tab.type = 'web';
            tab.address = url;
            tab.title = String(url).slice(0, 28);
            tab.icon = wsIconFor('web');
            setLastBrowserUrl(url);
            tab.loading = false;
            tab._pendingDesktopUrl = url;
            renderWsTabs(); renderWsContent();
            return;
          }

          let data;
          try {
            data = await browserApi('goto', { url });
          } catch (e) {
            const msg = String(e && e.message || e);
            if (/belum diluncurkan|belum diaktifkan|not launched|no page/i.test(msg)) {
              data = await browserApi('launch', { url, headless: true });
            } else {
              throw e;
            }
          }
          tab.type = 'web';
          tab.address = data.url || url;
          tab.title = (data.title || data.url || url).slice(0, 28);
          tab.icon = wsIconFor('web');
          tab.browserStatus = '';
          setLastBrowserUrl(tab.address);
          try {
            const shot = await browserApi('screenshot', { fullPage: false });
            tab.screenshotPath = shot.path || '';
            tab.screenshotAt = Date.now();
            if (shot.url) { tab.address = shot.url; setLastBrowserUrl(tab.address); }
          } catch {}
        } catch (e) {
          tab.error = e && e.message ? e.message : String(e);
          tab.address = url;
          tab.title = 'Browser';
          tab.browserStatus = 'Error: ' + (e && e.message ? e.message : e);
        } finally {
          tab.loading = false;
          renderWsTabs(); if (activate && activeWsTabId===tab.id) renderWsContent();
        }
      }

      function openWebTab(url, title, content, opts = {}) {
        const activate = opts.activate !== false;
        const tab = createWsTab({ type: 'web', title: title || 'Browser', address: url || '', content: content || '', transient: false }, activate);
        try { openRightPanel(); } catch {}
        renderWsTabs(); if (activate) renderWsContent();
        const isDesktopShell = !!(window.riaDesktop && window.riaDesktop.isDesktop);
        if (!isDesktopShell && url && /^(https?|file):\/\//i.test(String(url))) {
          loadWebIntoTab(tab, String(url), { activate }).catch(() => {});
        }
        return tab;
      }

      function renderWsContent(){
        if (!wsContent) return;
        const tab = getActiveWsTab();
        const _prevScrollTop = wsContent.scrollTop || 0;
        const _prevTabId = wsContent.dataset.renderedTabId || '';
        const _wsOpenbar = document.getElementById('wsSmartInput')?.closest('.ws-openbar');
        if (_wsOpenbar) _wsOpenbar.style.display = 'none';
        // hide desktop embedded browser when leaving web tab
        try {
          const isDesktopShell = !!(window.riaDesktop && window.riaDesktop.isDesktop);
          const showEmbed = isDesktopShell && tab && tab.type === 'web' && /^https?:\/\//i.test(String(tab.address||''));
          if (isDesktopShell && !showEmbed && window.__riaBrowserEmbedActive && window.riaDesktop.browserHide) {
            window.__riaBrowserEmbedActive = false;
            window.__riaBrowserEmbedSync = null;
            try { window.__riaBrowserEmbedRO && window.__riaBrowserEmbedRO.disconnect(); } catch {}
            window.__riaBrowserEmbedRO = null;
            if (window.__riaBrowserEmbedResizeHandler) window.removeEventListener('resize', window.__riaBrowserEmbedResizeHandler);
            if (window.__riaBrowserEmbedMouseUpHandler) document.removeEventListener('mouseup', window.__riaBrowserEmbedMouseUpHandler);
            window.__riaBrowserEmbedResizeHandler = null;
            window.__riaBrowserEmbedMouseUpHandler = null;
            window.riaDesktop.browserHide().catch(()=>{});
          }
        } catch {}
        if (!tab) {
          wsContent.innerHTML = '<div class="ws-empty" style="padding:18px;min-height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;">'
            + '<div style="width:min(520px,100%);">'
            + '<input id="wsSmartInputCenter" class="rp-input" type="text" spellcheck="false" autocomplete="off" placeholder="Buka URL atau path file/folder" style="width:100%;min-width:0;" />'
            + '</div>'
            + '<div style="display:flex;gap:10px;justify-content:center;align-items:center;flex-wrap:wrap;">'
            + '<button id="wsEmptyFolder" class="rp-icon-btn" type="button" title="Folder" aria-label="Folder" style="width:30px;height:30px;min-width:30px;">'
            + '<svg viewBox="0 0 24 24" aria-hidden="true" style="width:16px;height:16px;stroke:currentColor;fill:none;stroke-width:1.8;"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg>'
            + '</button>'
            + '<button id="wsEmptyBrowser" class="rp-icon-btn" type="button" title="Browser" aria-label="Browser" style="width:30px;height:30px;min-width:30px;">'
            + '<svg viewBox="0 0 24 24" aria-hidden="true" style="width:16px;height:16px;stroke:currentColor;fill:none;stroke-width:1.8;"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/></svg>'
            + '</button>'
            + '<button id="wsEmptyTerminal" class="rp-icon-btn" type="button" title="Terminal" aria-label="Terminal" style="width:30px;height:30px;min-width:30px;">'
            + '<svg viewBox="0 0 24 24" aria-hidden="true" style="width:16px;height:16px;stroke:currentColor;fill:none;stroke-width:1.8;"><path d="M4 17l6-5-6-5"/><path d="M12 19h8"/></svg>'
            + '</button>'
            + '</div>'
            + '</div>';
          const inp = wsContent.querySelector('#wsSmartInputCenter');
          if (inp) {
            inp.addEventListener('focus', () => { inp.value=''; });
            inp.addEventListener('click', () => { inp.value=''; });
            inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const v = inp.value; inp.value=''; openSmartInputValue(v); } });
          }
          const bf = wsContent.querySelector('#wsEmptyFolder');
          const bb = wsContent.querySelector('#wsEmptyBrowser');
          const bt = wsContent.querySelector('#wsEmptyTerminal');
          if (bf) bf.addEventListener('click', () => { const ws=(window.__riaWorkspaceDir||'D:\\ai\\workspace'); const t=createWsTab({type:'folder', title:'Workspace', address:ws, transient:false}, true); loadFolderIntoTab(t, ws); openRightPanel(); });
          if (bb) bb.addEventListener('click', () => { const last=(getLastBrowserUrl && getLastBrowserUrl()) || 'https://www.google.com'; openWebTab(last, 'Browser', ''); });
          if (bt) bt.addEventListener('click', () => { openTerminalTab(window.__riaWorkspaceDir||'D:\\ai\\workspace'); });
          if(wsContent){ const _tid=(getActiveWsTab()||{}).id||''; wsContent.dataset.renderedTabId=_tid; if(_prevTabId && _tid===_prevTabId) wsContent.scrollTop=_prevScrollTop; } return;
        }
        if (tab.loading) { wsContent.innerHTML = '<div class="ws-empty">Memuat...</div>'; return; }
        if (tab.error) { wsContent.innerHTML = '<div class="ws-empty">Error: ' + esc(tab.error) + '</div>'; return; }

        if (tab.type === 'folder') {
          const roots = Array.isArray(tab.treeRoots) ? tab.treeRoots : (Array.isArray(tab.items) ? tab.items : []);
          const pane = document.createElement('div'); pane.className = 'ws-pane';
          const nav = document.createElement('div');
          nav.style.cssText = 'display:flex;gap:6px;align-items:center;margin-bottom:8px;';
          const upBtn = document.createElement('button'); upBtn.className='ws-nav-btn'; upBtn.type='button'; upBtn.title='Naik'; upBtn.textContent='↑'; upBtn.style.width='28px'; upBtn.style.height='28px'; upBtn.style.minWidth='28px'; upBtn.style.padding='0';
          const refreshBtn = document.createElement('button'); refreshBtn.className='ws-nav-btn'; refreshBtn.type='button'; refreshBtn.title='Refresh'; refreshBtn.textContent='↻'; refreshBtn.style.width='28px'; refreshBtn.style.height='28px'; refreshBtn.style.minWidth='28px'; refreshBtn.style.padding='0';
          const pathEl = document.createElement('div'); pathEl.style.cssText='flex:1;min-width:0;font-size:11px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'; pathEl.textContent = String(tab.address || '');
          upBtn.addEventListener('click', ()=>{ if (tab.parent) loadFolderIntoTab(tab, tab.parent); });
          refreshBtn.addEventListener('click', ()=>{ loadFolderIntoTab(tab, tab.address || (window.__riaWorkspaceDir||'D:\\ai\\workspace')); });
          nav.appendChild(upBtn); nav.appendChild(refreshBtn); nav.appendChild(pathEl);
          pane.appendChild(nav);
          const tree = document.createElement('div'); tree.className = 'folder-tree';
          if (!roots.length) {
            const empty = document.createElement('div'); empty.className='ws-empty'; empty.textContent='Folder kosong.'; tree.appendChild(empty);
          }

          function renderNodes(nodes, container, depth) {
            for (const it of nodes) {
              const row = document.createElement('div');
              row.className = 'tree-item ' + (it.type === 'dir' ? 'is-dir' : 'is-file');
              row.style.paddingLeft = (8 + depth * 14) + 'px';
              row.dataset.path = String(it.path || '');
              row.dataset.type = String(it.type || '');

              const caret = document.createElement('span');
              caret.className = 'tree-caret';
              caret.textContent = it.type === 'dir' ? (it._expanded ? '▾' : '▸') : '';
              row.appendChild(caret);

              const name = String(it.name || '');
              const lower = name.toLowerCase();
              const isImg = /\.(svg|png|jpe?g|gif|webp|bmp)$/i.test(lower);
              if (it.type !== 'dir' && isImg) {
                const img = document.createElement('img');
                img.src = '/api/file-preview?path=' + encodeURIComponent(it.path || '');
                img.alt = ''; img.loading='lazy';
                img.style.width='18px'; img.style.height='18px'; img.style.objectFit='contain'; img.style.borderRadius='3px';
                img.onerror = () => { img.style.display='none'; };
                row.appendChild(img);
              } else {
                const icon = document.createElement('span');
                icon.className = 'tree-icon';
                icon.textContent = it.type === 'dir' ? (it._expanded ? '📂' : '📁') : '📄';
                row.appendChild(icon);
              }

              const label = document.createElement('span');
              label.className = 'tree-name';
              label.textContent = name;
              row.appendChild(label);

              if (it.type !== 'dir' && it.size) {
                const size = document.createElement('span');
                size.className = 'tree-size';
                size.textContent = String(it.size);
                row.appendChild(size);
              }

              row.addEventListener('click', async (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (it.type === 'dir') {
                  it._expanded = !it._expanded;
                  if (it._expanded && !Array.isArray(it._children) && !it._loading) {
                    it._loading = true;
                    renderWsContent();
                    try {
                      const res = await fetch('/api/folder?path=' + encodeURIComponent(it.path || ''));
                      const data = await res.json().catch(() => ({}));
                      if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
                      it._children = Array.isArray(data.items) ? data.items : [];
                    } catch (err) {
                      it._children = [];
                      it._error = err && err.message ? err.message : String(err);
                    } finally {
                      it._loading = false;
                    }
                  }
                  renderWsContent();
                  return;
                }
                openFileTab(it.path);
              });

              container.appendChild(row);

              if (it.type === 'dir' && it._expanded) {
                const childWrap = document.createElement('div');
                childWrap.className = 'tree-children';
                if (it._loading) {
                  const loading = document.createElement('div');
                  loading.className = 'tree-muted'; loading.style.paddingLeft = (28 + depth * 14) + 'px';
                  loading.textContent = 'Memuat...';
                  childWrap.appendChild(loading);
                } else if (it._error) {
                  const err = document.createElement('div');
                  err.className = 'tree-muted'; err.style.paddingLeft = (28 + depth * 14) + 'px';
                  err.textContent = 'Error: ' + it._error;
                  childWrap.appendChild(err);
                } else if (Array.isArray(it._children) && it._children.length) {
                  renderNodes(it._children, childWrap, depth + 1);
                } else {
                  const empty = document.createElement('div');
                  empty.className = 'tree-muted'; empty.style.paddingLeft = (28 + depth * 14) + 'px';
                  empty.textContent = '(kosong)';
                  childWrap.appendChild(empty);
                }
                container.appendChild(childWrap);
              }
            }
          }

          renderNodes(roots, tree, 0);
          pane.appendChild(tree);
          wsContent.innerHTML = '';
          wsContent.appendChild(pane);
          if(wsContent){ const _tid=(getActiveWsTab()||{}).id||''; wsContent.dataset.renderedTabId=_tid; if(_prevTabId && _tid===_prevTabId) wsContent.scrollTop=_prevScrollTop; } return;
        }

        if (tab.type === 'web') {
          const url = String(tab.address || '');
          const isHttp = /^https?:\/\//i.test(url);
          const isFileUrl = /^file:\/\//i.test(url);

          // Hasil web search (text preview) tetap ditampilkan sebagai teks, bukan browser screenshot.
          if (!isHttp && !isFileUrl) {
            const body = document.createElement('div');
            body.className = 'ws-pane';
            const pre = document.createElement('pre');
            pre.className = 'rp-output';
            pre.style.whiteSpace = 'pre-wrap';
            pre.style.margin = '0';
            appendLinkifiedText(pre, String(tab.content || '(kosong)'));
            body.appendChild(pre);
            wsContent.innerHTML = '';
            wsContent.appendChild(body);
            return;
          }

          const isDesktopShell = !!(window.riaDesktop && window.riaDesktop.isDesktop);
          const localFilePath = isFileUrl ? decodeURIComponent(url.replace(/^file:\/\/+/, '')).replace(/\//g, '\\') : '';
          if (isFileUrl && !isDesktopShell && localFilePath) {
            const body = document.createElement('div');
            body.className = 'ws-pane';
            body.style.height = '100%';
            body.style.padding = '0';
            body.innerHTML = ''
              + '<div style="display:flex;flex-direction:column;height:100%;min-height:0;">'
              + '  <div style="padding:6px 8px;border-bottom:1px solid var(--border);display:flex;gap:6px;align-items:center;">'
              + '    <div style="display:flex;gap:4px;align-items:center;min-width:0;flex:1;">'
              + '      <button type="button" class="ws-nav-btn" id="wsBrowserRefreshBtn" title="Refresh" aria-label="Refresh" style="width:28px;height:28px;min-width:28px;padding:0;">&#8635;</button>'
              + '      <input id="wsBrowserUrlInput" class="rp-input" type="text" value="'+esc(url||'')+'" placeholder="Path/URL..." style="flex:1;min-width:0;height:28px;font-size:12px;" />'
              + '      <button type="button" class="ws-nav-btn" id="wsBrowserGoBtn" title="Go" aria-label="Go" style="width:28px;height:28px;min-width:28px;padding:0;">&#10140;</button>'
              + '    </div>'
              + '    <div style="display:flex;gap:4px;align-items:center;flex:0 0 auto;">'
              + '      <a href="/api/file-preview?path='+encodeURIComponent(localFilePath)+'" target="_blank" rel="noopener noreferrer" class="ws-nav-btn" title="Buka eksternal" aria-label="Buka eksternal" style="text-decoration:none;width:28px;height:28px;min-width:28px;padding:0;display:inline-flex;align-items:center;justify-content:center;"><svg viewBox="0 0 24 24" aria-hidden="true" style="width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:1.8;"><path d="M14 3h7v7"/><path d="M10 14L21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/></svg></a>'
              + '    </div>'
              + '  </div>'
              + '  <div style="flex:1;min-height:0;background:#fff;">'
              + '    <iframe src="/api/file-preview?path='+encodeURIComponent(localFilePath)+'" style="width:100%;height:100%;border:0;background:#fff;"></iframe>'
              + '  </div>'
              + '</div>';
            wsContent.innerHTML = ''; wsContent.appendChild(body);
            const urlInput = body.querySelector('#wsBrowserUrlInput');
            const goBtn = body.querySelector('#wsBrowserGoBtn');
            const refreshBtnNav = body.querySelector('#wsBrowserRefreshBtn');
            const goTo = () => { const v = String(urlInput?.value||'').trim(); if(!v) return; openSmartInputValue(v); };
            if (goBtn) goBtn.addEventListener('click', goTo);
            if (urlInput) urlInput.addEventListener('keydown', (e)=>{ if(e.key==='Enter'){ e.preventDefault(); goTo(); } });
            if (refreshBtnNav) refreshBtnNav.addEventListener('click', ()=>{ renderWsContent(); });
            return;
          }
          const shot = tab.screenshotPath ? ('/api/file-preview?path=' + encodeURIComponent(tab.screenshotPath) + '&t=' + encodeURIComponent(String(tab.screenshotAt||''))) : '';
          const body = document.createElement('div');
          body.className = 'ws-pane';
          body.style.height = '100%';
          body.style.padding = '0';
          body.innerHTML = ''
            + '<div style="display:flex;flex-direction:column;height:100%;min-height:0;">'
            + '  <div style="padding:6px 8px;border-bottom:1px solid var(--border);display:flex;gap:6px;align-items:center;">'
            + '    <div style="display:flex;gap:4px;align-items:center;min-width:0;flex:1;">'
            + '      <button type="button" class="ws-nav-btn" id="wsBrowserBackBtn" title="Back" aria-label="Back" style="width:28px;height:28px;min-width:28px;padding:0;">&#8592;</button>'
            + '      <button type="button" class="ws-nav-btn" id="wsBrowserRefreshBtn" title="Refresh" aria-label="Refresh" style="width:28px;height:28px;min-width:28px;padding:0;">&#8635;</button>'
            + '      <input id="wsBrowserUrlInput" class="rp-input" type="text" value="'+esc(url||'')+'" placeholder="Masukkan URL..." style="flex:1;min-width:0;height:28px;font-size:12px;" />'
            + '      <button type="button" class="ws-nav-btn" id="wsBrowserGoBtn" title="Go" aria-label="Go" style="width:28px;height:28px;min-width:28px;padding:0;">&#10140;</button>'
            + (isDesktopShell ? '' : '      <button type="button" class="ws-nav-btn" id="wsBrowserLaunchBtn" title="Launch browser" aria-label="Launch browser" style="width:28px;height:28px;min-width:28px;padding:0;"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l10 7-10 7z"/></svg></button>')
            + (isDesktopShell ? '' : '      <button type="button" class="ws-nav-btn" id="wsBrowserShotBtn" title="Screenshot" aria-label="Screenshot" style="width:28px;height:28px;min-width:28px;padding:0;"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h3l2-2h6l2 2h3v12H4z"/><circle cx="12" cy="13" r="3"/></svg></button>')
            + '    </div>'
            + '    <div style="display:flex;gap:4px;align-items:center;flex:0 0 auto;">'
            + (isDesktopShell ? '      <button type="button" class="ws-nav-btn" id="wsBrowserZoomOutBtn" title="Perkecil tampilan" aria-label="Perkecil tampilan" style="font-size:16px;line-height:1;width:28px;height:28px;min-width:28px;padding:0;">-</button>' : '')
            + (isDesktopShell ? '      <span id="wsBrowserZoomLabel" style="min-width:42px;text-align:center;font-size:11px;color:var(--muted);">70%</span>' : '')
            + (isDesktopShell ? '      <button type="button" class="ws-nav-btn" id="wsBrowserZoomInBtn" title="Perbesar tampilan" aria-label="Perbesar tampilan" style="font-size:16px;line-height:1;width:28px;height:28px;min-width:28px;padding:0;">+</button>' : '')
            + '      <a href="'+esc(url||'#')+'" target="_blank" rel="noopener noreferrer" class="ws-nav-btn" id="wsBrowserExternalBtn" title="Buka eksternal" aria-label="Buka eksternal" style="text-decoration:none;width:28px;height:28px;min-width:28px;padding:0;display:inline-flex;align-items:center;justify-content:center;"><svg viewBox="0 0 24 24" aria-hidden="true" style="width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:1.8;"><path d="M14 3h7v7"/><path d="M10 14L21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/></svg></a>'
            + '    </div>'
            + '  </div>'
            + (isDesktopShell ? '' : '  <div style="padding:6px 8px;border-bottom:1px solid var(--border);display:flex;gap:6px;align-items:center;">'
            + '    <input id="wsBrowserTypeInput" class="rp-input" type="text" placeholder="Ketik ke browser..." style="flex:1;min-width:0;height:28px;font-size:12px;" />'
            + '    <button type="button" class="ws-nav-btn" id="wsBrowserTypeBtn" title="Kirim teks" aria-label="Kirim teks"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 2 11 13"/><path d="M22 2 15 22 11 13 2 9z"/></svg></button>'
            + '    <button type="button" class="ws-nav-btn" id="wsBrowserEnterBtn" title="Enter" aria-label="Enter"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 10l-4 4 4 4"/><path d="M5 14h11a4 4 0 0 0 4-4V4"/></svg></button>'
            + '  </div>')
            + (tab.browserStatus ? '  <div style="padding:6px 8px;border-bottom:1px solid var(--border);font-size:11px;color:var(--muted);">'+esc(tab.browserStatus)+'</div>' : '')
            + '  <div id="wsBrowserViewport" style="flex:1;min-height:0;overflow:auto;background:#111;display:flex;align-items:flex-start;justify-content:center;padding:8px;position:relative;">'
            + (isDesktopShell
                ? '<div id="wsBrowserEmbedHost" style="position:absolute;inset:0;background:#fff;"></div><div style="position:absolute;left:8px;bottom:8px;font-size:11px;color:#666;background:rgba(255,255,255,.85);padding:4px 6px;border-radius:6px;">Browser internal (desktop shell)</div>'
                : (shot ? '<img id="wsBrowserShotImg" src="'+esc(shot)+'" alt="Browser screenshot" style="max-width:100%;height:auto;display:block;border:1px solid var(--border);background:#fff;cursor:crosshair;" />'
                   : '<div style="color:var(--muted);font-size:12px;padding:24px;text-align:center;max-width:520px;">Belum ada screenshot.<br/>Klik <b>Go</b> pada address bar untuk membuka URL, lalu klik screenshot untuk interaksi.</div>'))
            + '  </div>'
            + '</div>';
          wsContent.innerHTML = '';
          wsContent.appendChild(body);


          // nav controls
          const urlInput = body.querySelector('#wsBrowserUrlInput');
          const backBtn = body.querySelector('#wsBrowserBackBtn');
          const refreshBtnNav = body.querySelector('#wsBrowserRefreshBtn');
          const goBtn = body.querySelector('#wsBrowserGoBtn');
          const goToUrl = async () => {
            const next = String(urlInput?.value || '').trim();
            if (!next) return;
            const targetUrl = /^https?:\/\//i.test(next) ? next : (/^[\w.-]+\.[a-z]{2,}([\/:?#].*)?$/i.test(next) ? ('https://' + next) : next);
            tab.address = targetUrl;
            const ext = body.querySelector('#wsBrowserExternalBtn'); if (ext) ext.href = targetUrl;
            if (isDesktopShell && window.riaDesktop && window.riaDesktop.browserOpen) {
              try { await window.riaDesktop.browserOpen({ url: targetUrl }); } catch (e) { tab.browserStatus = 'Gagal buka URL: ' + (e.message||e); renderWsContent(); }
            } else {
              await loadWebIntoTab(tab, targetUrl);
            }
          };
          if (goBtn) goBtn.addEventListener('click', goToUrl);
          if (urlInput) urlInput.addEventListener('keydown', (e)=>{ if(e.key==='Enter'){ e.preventDefault(); goToUrl(); } });
          if (refreshBtnNav) refreshBtnNav.addEventListener('click', async ()=>{
            const targetUrl = String(urlInput?.value || tab.address || '').trim();
            if (!targetUrl) return;
            if (isDesktopShell && window.riaDesktop && window.riaDesktop.browserOpen) {
              try { await window.riaDesktop.browserOpen({ url: targetUrl }); } catch {}
            } else {
              await loadWebIntoTab(tab, targetUrl);
            }
          });
          if (backBtn) backBtn.addEventListener('click', async ()=>{
            if (isDesktopShell && window.riaDesktop && window.riaDesktop.browserBack) {
              try { await window.riaDesktop.browserBack(); } catch {}
            } else {
              // no history for screenshot mode
            }
          });
          if (isDesktopShell) {
            const host = body.querySelector('#wsBrowserEmbedHost');
            let lastBoundsKey = '';
            let syncTimer = null;
            const syncBoundsNow = async () => {
              if (!host || !window.riaDesktop || !window.__riaBrowserEmbedActive) return;
              const r = host.getBoundingClientRect();
              const b = { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) };
              const mode = b.width > 0 && b.width < 760 ? 'mobile' : 'desktop';
              const key = b.width < 50 || b.height < 50 ? 'hidden' : `${mode}:${b.x},${b.y},${b.width},${b.height}`;
              if (key === lastBoundsKey) return;
              lastBoundsKey = key;
              const bounds = (b.width < 50 || b.height < 50)
                ? { x: 0, y: 0, width: 0, height: 0, mode }
                : { ...b, mode };
              try { await window.riaDesktop.browserSetBounds(bounds); } catch {}
            };
            const syncBounds = () => {
              if (syncTimer) clearTimeout(syncTimer);
              syncTimer = setTimeout(() => { syncBoundsNow().catch(()=>{}); }, 60);
            };
            window.__riaBrowserEmbedSync = syncBounds;
            window.__riaBrowserEmbedActive = true;
            try { window.__riaBrowserEmbedRO && window.__riaBrowserEmbedRO.disconnect(); } catch {}
            window.__riaBrowserEmbedRO = null;
            if (window.__riaBrowserEmbedResizeHandler) window.removeEventListener('resize', window.__riaBrowserEmbedResizeHandler);
            if (window.__riaBrowserEmbedMouseUpHandler) document.removeEventListener('mouseup', window.__riaBrowserEmbedMouseUpHandler);
            window.__riaBrowserEmbedResizeHandler = syncBounds;
            window.__riaBrowserEmbedMouseUpHandler = syncBounds;

            const zoomOutBtn = body.querySelector('#wsBrowserZoomOutBtn');
            const zoomInBtn = body.querySelector('#wsBrowserZoomInBtn');
            const zoomLabel = body.querySelector('#wsBrowserZoomLabel');
            const setZoomLabel = (factor) => { if (zoomLabel) zoomLabel.textContent = Math.round((Number(factor) || 1) * 100) + '%'; };
            if (zoomOutBtn) zoomOutBtn.addEventListener('click', async () => {
              try { const r = await window.riaDesktop.browserZoom({ action: 'out' }); if (r && r.zoomFactor) setZoomLabel(r.zoomFactor); } catch {}
            });
            if (zoomInBtn) zoomInBtn.addEventListener('click', async () => {
              try { const r = await window.riaDesktop.browserZoom({ action: 'in' }); if (r && r.zoomFactor) setZoomLabel(r.zoomFactor); } catch {}
            });
            try {
              window.riaDesktop.browserGetState()
                .then((st) => { if (st && st.zoomFactor) setZoomLabel(st.zoomFactor); })
                .catch(() => {});
            } catch {}

            const mount = async () => {
              try {
                await syncBoundsNow();
                // jangan reload URL yang sama berulang-ulang (penyebab macet/kedip)
                const state = await window.riaDesktop.browserGetState().catch(()=>null);
                const currentUrl = state && state.url ? String(state.url) : '';
                if (url && currentUrl !== String(url)) {
                  const openRes = await window.riaDesktop.browserOpen({ url });
                  if (openRes && openRes.ok === false) {
                    const msg = String(openRes.error || 'Gagal membuka URL');
                    tab.browserStatus = 'Gagal membuka browser internal desktop: ' + msg;
                    console.warn(msg);
                  } else {
                    tab.browserStatus = '';
                  }
                }
                setTimeout(syncBounds, 120);
                setTimeout(syncBounds, 500);
              } catch (e) {
                const msg = String(e && e.message ? e.message : e);
                if (!/ERR_ABORTED|\(-3\)/i.test(msg)) {
                  tab.browserStatus = 'Gagal membuka browser internal desktop: ' + msg;
                  console.warn(msg);
                }
              }
            };
            setTimeout(mount, 60);
            requestAnimationFrame(() => { syncBounds(); });
            window.addEventListener('resize', window.__riaBrowserEmbedResizeHandler);
            if (window.ResizeObserver && host) {
              try { const ro = new ResizeObserver(() => { syncBounds(); }); ro.observe(host); window.__riaBrowserEmbedRO = ro; } catch {}
            }
            document.addEventListener('mouseup', window.__riaBrowserEmbedMouseUpHandler);
            return;
          }

          // fallback mode (web app): screenshot + remote control
          if (window.riaDesktop && window.__riaBrowserEmbedActive) { try { window.riaDesktop.browserHide(); } catch {} window.__riaBrowserEmbedActive = false; }
          const launchBtn = body.querySelector('#wsBrowserLaunchBtn');
          const shotBtn = body.querySelector('#wsBrowserShotBtn');
          if (launchBtn) launchBtn.addEventListener('click', async () => { await browserTabLaunch(tab); });
          if (shotBtn) shotBtn.addEventListener('click', async () => { await browserTabScreenshot(tab); });
          const shotImg = body.querySelector('#wsBrowserShotImg');
          const viewport = body.querySelector('#wsBrowserViewport');
          async function refreshShotSoon(delay=700){ setTimeout(async ()=>{ try { await browserTabScreenshot(tab); } catch {} }, delay); }
          if (shotImg) shotImg.addEventListener('click', async (e) => {
            try {
              const rect = shotImg.getBoundingClientRect();
              const scaleX = (shotImg.naturalWidth || rect.width) / rect.width;
              const scaleY = (shotImg.naturalHeight || rect.height) / rect.height;
              const x = Math.round((e.clientX - rect.left) * scaleX);
              const y = Math.round((e.clientY - rect.top) * scaleY);
              await browserApi('click', { x, y });
              refreshShotSoon(700);
            } catch (err) {
              tab.browserStatus = 'Gagal klik: ' + (err.message || err);
              if (activeWsTabId === tab.id) { renderWsTabs(); renderWsContent(); }
            }
          });
          if (viewport) viewport.addEventListener('wheel', async (e) => {
            try {
              e.preventDefault();
              const dy = Math.max(-800, Math.min(800, Math.round(e.deltaY)));
              await browserApi('scroll', { dy, dx: Math.round(e.deltaX || 0) });
              refreshShotSoon(350);
            } catch {}
          }, { passive: false });
          const typeInput = body.querySelector('#wsBrowserTypeInput');
          const typeBtn = body.querySelector('#wsBrowserTypeBtn');
          const enterBtn = body.querySelector('#wsBrowserEnterBtn');
          async function sendTyped(submit=false){
            const text = typeInput ? typeInput.value : '';
            try {
              if (text) await browserApi('type', { text });
              if (submit) await browserApi('press', { key: 'Enter' });
              if (typeInput) typeInput.value = '';
              refreshShotSoon(500);
            } catch (err) {
              tab.browserStatus = 'Gagal ketik: ' + (err.message || err);
              if (activeWsTabId === tab.id) { renderWsTabs(); renderWsContent(); }
            }
          }
          if (typeBtn) typeBtn.addEventListener('click', ()=>{ sendTyped(false); });
          if (enterBtn) enterBtn.addEventListener('click', ()=>{ sendTyped(true); });
          if (typeInput) typeInput.addEventListener('keydown', (e)=>{ if(e.key==='Enter'){ e.preventDefault(); sendTyped(true); } });
          if(wsContent){ const _tid=(getActiveWsTab()||{}).id||''; wsContent.dataset.renderedTabId=_tid; if(_prevTabId && _tid===_prevTabId) wsContent.scrollTop=_prevScrollTop; } return;
        }

        if (tab.type === 'file') {
          wsContent.innerHTML = '';
          const pane = document.createElement('div'); pane.className='ws-pane';
          const filePath = String(tab.address || '');
          const lower = filePath.toLowerCase();
          const isImg = /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(lower);
          const isPdf = /\.pdf$/i.test(lower);
          const head = document.createElement('div'); head.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;';
          const title = document.createElement('div'); title.style.cssText='font-size:12px;font-weight:700;color:var(--text);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'; title.textContent = filePath || tab.title || 'File';
          const actions = document.createElement('div'); actions.style.cssText='display:flex;gap:6px;flex:0 0 auto;';
          const refresh = document.createElement('button'); refresh.className='ws-nav-btn'; refresh.type='button'; refresh.title='Refresh'; refresh.setAttribute('aria-label','Refresh'); refresh.style.width='28px'; refresh.style.height='28px'; refresh.style.minWidth='28px'; refresh.style.padding='0'; refresh.innerHTML='&#8635;';
          refresh.addEventListener('click', ()=>{ if (tab.address) loadFileIntoTab(tab, tab.address); });
          actions.appendChild(refresh);
          head.appendChild(title); head.appendChild(actions);
          pane.appendChild(head);

          if (isImg) {
            const wrap = document.createElement('div');
            wrap.style.cssText = 'display:flex;justify-content:center;align-items:flex-start;padding:8px;min-height:220px;';
            const img = document.createElement('img');
            img.src = '/api/file-preview?path=' + encodeURIComponent(filePath);
            img.alt = filePath.split(/[\\/]/).pop() || 'image';
            img.style.maxWidth = '100%';
            img.style.height = 'auto';
            img.style.display = 'block';
            img.style.borderRadius = '8px';
            img.onerror = () => { wrap.innerHTML = '<div class="ws-empty">Gagal memuat gambar.</div>'; };
            wrap.appendChild(img);
            pane.appendChild(wrap);
          } else if (isPdf) {
            const frame = document.createElement('iframe');
            frame.src = '/api/file-preview?path=' + encodeURIComponent(filePath);
            frame.style.width = '100%';
            frame.style.minHeight = '420px';
            frame.style.border = '1px solid rgba(255,255,255,.08)';
            frame.style.borderRadius = '8px';
            pane.appendChild(frame);
          } else {
            const pre = document.createElement('pre'); pre.className='rp-output'; pre.style.minHeight='220px'; pre.style.whiteSpace='pre-wrap';
            pre.textContent = String(tab.content || '(kosong)');
            pane.appendChild(pre);
          }
          wsContent.appendChild(pane);
          if(wsContent){ const _tid=(getActiveWsTab()||{}).id||''; wsContent.dataset.renderedTabId=_tid; if(_prevTabId && _tid===_prevTabId) wsContent.scrollTop=_prevScrollTop; } return;
        }

        if (tab.type === 'python') {
          wsContent.innerHTML = '';
          const pane = document.createElement('div'); pane.className='ws-pane';
          const meta = document.createElement('div'); meta.style.cssText='font-size:11px;color:var(--muted);margin-bottom:8px;'; meta.textContent = tab.address || 'Python';
          const code = document.createElement('pre'); code.className='rp-output'; code.style.minHeight='120px'; code.style.whiteSpace='pre-wrap'; code.textContent = String(tab.code || '');
          const out = document.createElement('pre'); out.className='rp-output'; out.style.minHeight='120px'; out.style.whiteSpace='pre-wrap'; out.textContent = String(tab.output || '');
          pane.appendChild(meta); pane.appendChild(code); pane.appendChild(out);
          wsContent.appendChild(pane);
          if(wsContent){ const _tid=(getActiveWsTab()||{}).id||''; wsContent.dataset.renderedTabId=_tid; if(_prevTabId && _tid===_prevTabId) wsContent.scrollTop=_prevScrollTop; } return;
        }

        if (tab.type === 'diff') {
          wsContent.innerHTML = '';
          const pane = document.createElement('div'); pane.className='ws-pane';
          const head = document.createElement('div'); head.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;';
          const title = document.createElement('div'); title.style.cssText='font-size:12px;font-weight:700;color:var(--text);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
          title.textContent = tab.title || 'Diff';
          const meta = document.createElement('div'); meta.style.cssText='font-size:11px;color:var(--muted);margin-bottom:8px;word-break:break-all;';
          meta.textContent = String(tab.address || (tab.meta && tab.meta.path) || '');
          head.appendChild(title);
          const pre = document.createElement('pre'); pre.className='rp-output'; pre.style.minHeight='220px'; pre.style.whiteSpace='pre-wrap'; pre.style.fontSize='11px'; pre.style.lineHeight='1.5';
          const lines = String(tab.content || '(no diff)').split('\n');
          pre.innerHTML = lines.map(line => {
            const esc = line.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
            if (line.startsWith('+') && !line.startsWith('+++')) return '<div style="background:rgba(46,160,67,.18);color:#7ee787;">'+esc+'</div>';
            if (line.startsWith('-') && !line.startsWith('---')) return '<div style="background:rgba(248,81,73,.18);color:#ffa198;">'+esc+'</div>';
            if (line.startsWith('@@')) return '<div style="color:#a5d6ff;">'+esc+'</div>';
            return '<div>'+esc+'</div>';
          }).join('');
          pane.appendChild(head); if (meta.textContent) pane.appendChild(meta); pane.appendChild(pre);
          wsContent.appendChild(pane);
          if(wsContent){ const _tid=(getActiveWsTab()||{}).id||''; wsContent.dataset.renderedTabId=_tid; if(_prevTabId && _tid===_prevTabId) wsContent.scrollTop=_prevScrollTop; } return;
        }

        if (tab.type === 'process') {
          wsContent.innerHTML = '';
          const pane = document.createElement('div'); pane.className='ws-pane';
          const isTerminal = (tab.kind === 'terminal' || !tab.runId);
          const cmdRow = document.createElement('div'); cmdRow.style.cssText='display:flex;gap:8px;margin-bottom:8px;';
          const cmdInput = document.createElement('input'); cmdInput.className='rp-input'; cmdInput.type='text'; cmdInput.placeholder='Perintah terminal (shell interaktif)...'; cmdInput.style.flex='1'; cmdInput.style.minWidth='0'; cmdInput.value = tab._cmdDraft || '';
          const runBtn = document.createElement('button'); runBtn.className='rp-btn'; runBtn.type='button'; runBtn.textContent='Run';
          cmdRow.appendChild(cmdInput); cmdRow.appendChild(runBtn);
          const meta = document.createElement('div'); meta.style.cssText='font-size:11px;color:var(--muted);white-space:pre-wrap;word-break:break-word;';
          const row = document.createElement('div'); row.className='rp-row';
          const cancelBtn = document.createElement('button'); cancelBtn.className='rp-btn rp-btn-secondary'; cancelBtn.type='button'; cancelBtn.textContent='Cancel';
          const refreshBtn = document.createElement('button'); refreshBtn.className='rp-btn rp-btn-secondary'; refreshBtn.type='button'; refreshBtn.textContent='Refresh';
          const resetBtn = document.createElement('button'); resetBtn.className='rp-btn rp-btn-secondary'; resetBtn.type='button'; resetBtn.textContent='New Session';
          const out = document.createElement('pre'); out.className='rp-output'; out.style.minHeight='220px'; out.textContent = tab.output || (isTerminal ? '(terminal siap)' : 'Menunggu output...');
          function renderSnap(snap){
            if (!snap) return;
            tab.run = snap;
            tab.runId = snap.id || tab.runId;
            tab.title = (snap.kind || 'proses') + ':' + (snap.status || '');
            const lines = [];
            lines.push('status: ' + (snap.status||''));
            if (snap.kind) lines.push('kind: ' + snap.kind);
            if (snap.pid) lines.push('pid: ' + snap.pid);
            if (snap.cwd) lines.push('cwd: ' + snap.cwd);
            if (snap.command) lines.push('command: ' + snap.command);
            if (snap.startedAt) lines.push('started: ' + new Date(snap.startedAt).toLocaleString());
            if (snap.endedAt) lines.push('ended: ' + new Date(snap.endedAt).toLocaleString());
            lines.push('duration: ' + Math.max(0, ((snap.durationMs||0)/1000)).toFixed(1) + 's');
            if (snap.exitCode !== null && snap.exitCode !== undefined) lines.push('exitCode: ' + snap.exitCode);
            meta.textContent = lines.join('\n');
            out.textContent = formatRunOutput(snap) || '(belum ada output)';
            tab.output = out.textContent;
            cancelBtn.disabled = snap.status !== 'running';
            renderWsTabs();
          }
          cancelBtn.addEventListener('click', async ()=>{
            if (!tab.runId) return;
            cancelBtn.disabled = true;
            try { await fetch('/api/runs/' + encodeURIComponent(tab.runId) + '/cancel', { method:'POST' }); } catch {}
          });
          refreshBtn.addEventListener('click', async ()=>{
            if (!tab.runId) return;
            try { const r = await fetch('/api/runs/' + encodeURIComponent(tab.runId)); const d = await r.json(); if (d && d.id) renderSnap(d); } catch {}
          });
          row.appendChild(cancelBtn); row.appendChild(refreshBtn); row.appendChild(resetBtn);
          pane.appendChild(cmdRow);
          pane.appendChild(meta); pane.appendChild(row); pane.appendChild(out);
          wsContent.appendChild(pane);

          async function ensureTerminalSession() {
            if (tab.shellSessionId) return tab.shellSessionId;
            meta.textContent = 'Memulai shell session...';
            const res = await fetch('/api/dev/shell/start', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ cwd: String(tab.address || window.__riaWorkspaceDir || 'D:\\ai\\workspace') }) });
            const data = await res.json().catch(()=> ({}));
            if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
            tab.shellSessionId = data.sessionId || data.id || null;
            tab.title = 'Terminal';
            meta.textContent = 'Shell session: ' + (tab.shellSessionId || '-') + '\nCWD: ' + String(tab.address || window.__riaWorkspaceDir || 'D:\\ai\\workspace');
            return tab.shellSessionId;
          }

          const runCmd = async () => {
            const command = String(cmdInput.value || '').trim();
            if (!command) return;
            tab._cmdDraft = '';
            runBtn.disabled = true;
            try {
              await ensureTerminalSession();
              const prev = String(tab.output && tab.output !== '(terminal siap)' ? tab.output + '\n\n' : '');
              out.textContent = prev + '> ' + command + '\n...';
              const res = await fetch('/api/dev/shell/run', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ sessionId: tab.shellSessionId, command, timeoutMs: 120000 }) });
              const data = await res.json().catch(()=> ({}));
              if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
              const parts = [];
              parts.push('> ' + command);
              if (data.stdout) parts.push(String(data.stdout));
              if (data.stderr) parts.push('[stderr]\n' + String(data.stderr));
              if (data.exitCode !== undefined && data.exitCode !== null) parts.push('[exit ' + data.exitCode + ']');
              if (data.error) parts.push('[error] ' + String(data.error));
              tab.output = prev + parts.join('\n');
              tab.run = { status: data.error ? 'error' : 'done', kind: 'terminal', command, stdout: data.stdout, stderr: data.stderr, exitCode: data.exitCode, cwd: data.cwd || tab.address };
              out.textContent = tab.output || '(no output)';
              cmdInput.value = '';
            } catch (e) {
              const prev = String(tab.output && tab.output !== '(terminal siap)' ? tab.output + '\n\n' : '');
              tab.output = prev + '> ' + command + '\n[error] ' + (e && e.message ? e.message : String(e));
              out.textContent = tab.output;
            } finally {
              runBtn.disabled = false;
              cmdInput.focus();
            }
          };

          resetBtn.addEventListener('click', async () => {
            try { if (tab.shellSessionId) await fetch('/api/dev/shell/close', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ sessionId: tab.shellSessionId }) }); } catch {}
            tab.shellSessionId = null;
            tab.output = '(session baru siap)';
            tab.run = null; tab.runId = null;
            renderWsContent();
          });
          cancelBtn.addEventListener('click', async ()=>{ /* no per-command cancel for shell session; keep for process runs */
            if (!tab.runId) return;
            cancelBtn.disabled = true;
            try { await fetch('/api/runs/' + encodeURIComponent(tab.runId) + '/cancel', { method:'POST' }); } catch {}
          });
          refreshBtn.addEventListener('click', async ()=>{
            if (!tab.runId) { out.textContent = tab.output || '(terminal siap)'; return; }
            try { const r = await fetch('/api/runs/' + encodeURIComponent(tab.runId)); const d = await r.json(); if (d && d.id) renderSnap(d); } catch {}
          });
          runBtn.addEventListener('click', runCmd);
          cmdInput.addEventListener('keydown', (e)=>{ if(e.key==='Enter'){ e.preventDefault(); runCmd(); } });

          // For non-shell process tabs, keep old polling behavior
          if (!isTerminal && tab.runId) { renderSnap(tab.run || { status:'starting', kind:tab.kind || 'process', command:tab.address||'' }); subscribeRun(tab.runId, renderSnap); }
          else {
            if (isTerminal && !tab.shellSessionId) {
              // lazy start session so it's ready
              ensureTerminalSession().then(()=>{ meta.textContent = 'Shell session: ' + (tab.shellSessionId || '-') + '\nCWD: ' + String(tab.address || window.__riaWorkspaceDir || 'D:\\ai\\workspace'); }).catch((e)=>{ meta.textContent = 'Gagal start session: ' + (e.message||e); });
            } else {
              meta.textContent = tab.shellSessionId ? ('Shell session: ' + tab.shellSessionId + '\nCWD: ' + String(tab.address || window.__riaWorkspaceDir || 'D:\\ai\\workspace')) : '';
            }
            out.textContent = tab.output || '(terminal siap)';
          }
          if(wsContent){ const _tid=(getActiveWsTab()||{}).id||''; wsContent.dataset.renderedTabId=_tid; if(_prevTabId && _tid===_prevTabId) wsContent.scrollTop=_prevScrollTop; } return;
        }

        wsContent.innerHTML = '<div class="ws-empty">Tipe tab tidak didukung.</div>';
      }


      // Compatibility shims for old code paths
      let _webPreviewTabId = null;
      const webPreview = {
        _wsShimType: 'web',
        get textContent(){ const t = wsTabs.find(x=>x.id===_webPreviewTabId); return t ? (t.content||'') : ''; },
        set textContent(v){
          let t = wsTabs.find(x=>x.id===_webPreviewTabId);
          if (!t) { t = createWsTab({type:'web', title:'Web Search', address:'web://search', content:String(v||''), transient:false}, true); _webPreviewTabId = t.id; }
          else { t.content = String(v||''); t.type='web'; t.title='Web Search'; t.address='web://search'; t.transient = false; t.autoCloseMs = null; if(activeWsTabId===t.id) renderWsContent(); renderWsTabs(); }
        }
      };
      // filePreview shim
      let _filePreviewTabId = null;
      const filePreview = {
        set textContent(v){
          let t = wsTabs.find(x=>x.id===_filePreviewTabId);
          if (!t) { t = createWsTab({type:'file', title:'File', address:'file://preview', content:String(v||''), transient:true, autoCloseMs:12000}, true); _filePreviewTabId = t.id; }
          else { t.content = String(v||''); t.type='file'; t.transient = true; if(activeWsTabId===t.id) renderWsContent(); renderWsTabs(); scheduleAutoCloseTab(t.id, 12000); }
        },
        get textContent(){ const t = wsTabs.find(x=>x.id===_filePreviewTabId); return t ? (t.content||'') : ''; }
      };
      // python shims
      let _pyTabId = null;
      const pythonCodeInput = { get value(){ const t=wsTabs.find(x=>x.id===_pyTabId); return t?(t.code||''):''; }, set value(v){ let t=wsTabs.find(x=>x.id===_pyTabId); if(!t){ t=openPythonTab(String(v||''),''); _pyTabId=t.id;} else { t.code=String(v||''); if(activeWsTabId===t.id) renderWsContent(); } } };
      const pythonOutput = { set textContent(v){ let t=wsTabs.find(x=>x.id===_pyTabId); if(!t){ t=openPythonTab('',String(v||'')); _pyTabId=t.id;} else { t.output=String(v||''); if(activeWsTabId===t.id) renderWsContent(); } }, get textContent(){ const t=wsTabs.find(x=>x.id===_pyTabId); return t?(t.output||''):''; } };

      function createWsTab(opts, activate=true){
        const tab = {
          id: 'ws_' + (wsTabSeq++),
          type: opts.type || 'folder',
          title: opts.title || 'Tab',
          icon: opts.icon || wsIconFor(opts.type || 'folder'),
          address: opts.address || '',
          content: opts.content || '',
          code: opts.code || '',
          output: opts.output || '',
          items: opts.items || [],
          parent: opts.parent || null,
          loading: false,
          error: '',
          pinned: !!opts.pinned,
          transient: !!opts.transient,
          autoCloseMs: Number(opts.autoCloseMs || 0) || 0,
        };
        enforceWsTabLimit(activeWsTabId);
        wsTabs.push(tab);
        if (activate) activeWsTabId = tab.id;
        enforceWsTabLimit(tab.id);
        renderWsTabs(); renderWsContent();
        if (tab.transient && !tab.pinned && tab.autoCloseMs > 0) scheduleAutoCloseTab(tab.id, tab.autoCloseMs);
        return tab;
      }
      const attachBtn = document.getElementById('attachBtn');
      const imgGenBtn = document.getElementById('imgGenBtn');
      const agentBtn = null;
      const agentModeDefaultEl = document.getElementById('agentModeDefault');
      const tokenModeSelectEl = document.getElementById('tokenModeSelect');
      const forcePlanModeEl = document.getElementById('forcePlanMode');
      const fileInput = document.getElementById('fileInput');
      const attachmentsEl = document.getElementById('attachments');
      const newChatBtn = document.getElementById('newChatBtn');
      const chatListEl = document.getElementById('chatList');

      userBadge.textContent = username;
      function updateHeaderModel() {
        const v = (modelInput && modelInput.value ? modelInput.value : ((typeof defaultModel !== 'undefined' && defaultModel) ? defaultModel : '')).trim();
        if (headerModel) headerModel.textContent = v ? ('Model: ' + v) : '';
      }

      /** @type {{role: 'user'|'assistant', content: any}[]} */
      let conversation = [];
      let isSending = false;
      let activeChatAbort = null;
      let defaultModel = 'openrouter/auto';
      try { updateHeaderModel(); } catch {}
      /** @type {{id:string,name:string,type:string,dataUrl?:string,text?:string}[]} */
      let pendingAttachments = [];
      let currentChatId = '';
      let currentChatTitle = 'Chat baru';
      let imageMode = localStorage.getItem('ria_ai_image_default') === '1';
      let agentMode = true; try { localStorage.setItem('ria_ai_agent_default', '1'); } catch {}
      let tokenMode = (localStorage.getItem('ria_token_mode') === 'kompleks') ? 'kompleks' : 'hemat';
      let forcePlanMode = localStorage.getItem('ria_ai_force_plan') === '1';
      let agentStop = false;

      // ---- Persist UI settings to server so they survive restart/port changes ----
      const UI_PREF_KEYS = [
        'ria_ai_model','ria_ai_image_default','ria_token_mode','ria_ai_force_plan','ria_theme','ria_ai_lang',
        'ria_sidebar_collapsed','ria_left_panel_width','ria_right_panel_width','ria_last_chat_id','ria_last_browser_url',
        'ria_agent_unlimited','ria_agent_max_steps','ria_agent_max_tools','ria_ai_logged_in','ria_ai_username','ria_ai_token'
      ];
      let _uiPrefSaveTimer = null;
      let _uiPrefsApplying = false;
      function collectUiPrefs() {
        const ui = {};
        for (const k of UI_PREF_KEYS) {
          try { const v = localStorage.getItem(k); if (v !== null && v !== undefined) ui[k] = v; } catch {}
        }
        return ui;
      }
      function scheduleSaveUiPrefs() {
        if (_uiPrefsApplying) return;
        try { if (_uiPrefSaveTimer) clearTimeout(_uiPrefSaveTimer); } catch {}
        _uiPrefSaveTimer = setTimeout(async () => {
          try {
            await fetch('/api/settings', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ui: collectUiPrefs() })
            });
          } catch {}
        }, 500);
      }
      try {
        const _origSetItem = localStorage.setItem.bind(localStorage);
        localStorage.setItem = function(k, v) {
          _origSetItem(k, v);
          if (!_uiPrefsApplying && UI_PREF_KEYS.includes(k)) scheduleSaveUiPrefs();
        };
      } catch {}
      function applyUiPrefs(ui) {
        if (!ui || typeof ui !== 'object') return;
        _uiPrefsApplying = true;
        try {
          for (const [k,v] of Object.entries(ui)) {
            if (!UI_PREF_KEYS.includes(k)) continue;
            try { if (v === null || v === undefined) continue; localStorage.setItem(k, String(v)); } catch {}
          }
          try { imageMode = localStorage.getItem('ria_ai_image_default') === '1'; } catch {}
          try { tokenMode = (localStorage.getItem('ria_token_mode') === 'kompleks') ? 'kompleks' : 'hemat'; } catch {}
          try { forcePlanMode = localStorage.getItem('ria_ai_force_plan') === '1'; } catch {}
          try { if (typeof applyTheme === 'function') applyTheme(localStorage.getItem('ria_theme') || 'senja'); } catch {}
          try { if (typeof setLanguage === 'function') setLanguage(getLang()); } catch {}
          try { if (tokenModeSelectEl) tokenModeSelectEl.value = tokenMode; } catch {}
          try { if (forcePlanModeEl) forcePlanModeEl.checked = !!forcePlanMode; } catch {}
          try { if (typeof syncModeUI === 'function') syncModeUI(); } catch {}
          try {
            const savedModel = localStorage.getItem('ria_ai_model') || '';
            if (savedModel && modelInput) {
              const has = Array.from(modelInput.options || []).some(o => o.value === savedModel);
              if (has) modelInput.value = savedModel;
              else if (!modelInput.value) modelInput.value = savedModel;
              try { updateHeaderModel(); } catch {}
            }
          } catch {}
          try { if (typeof applySidebarCollapsed === 'function') applySidebarCollapsed(localStorage.getItem('ria_sidebar_collapsed') === '1'); } catch {}
          try { if (typeof setAgentControls === 'function') setAgentControls(); } catch {}
        } finally {
          _uiPrefsApplying = false;
        }
      }
      async function loadUiPrefsFromServer() {
        try {
          const r = await fetch('/api/settings', { cache: 'no-store' });
          const data = await r.json().catch(() => ({}));
          const ui = data && data.settings && data.settings.ui;
          if (ui && typeof ui === 'object') applyUiPrefs(ui);
        } catch {}
      }

      function showError(message) {
        errorBanner.textContent = message;
        errorBanner.classList.toggle('show', Boolean(message));
      }

      function setStatus(state) {
        // state: 'ok' | 'err' | 'loading'
        const cls = state === 'ok' ? 'dot ok' : (state === 'err' ? 'dot err' : 'dot');
        const title = state === 'ok' ? 'Terhubung' : (state === 'err' ? 'Tidak terhubung / API key tidak terjangkau' : 'Memeriksa...');
        statusDot.className = cls;
        statusDot.title = title;
        if (mobileStatusDot) { mobileStatusDot.className = cls; mobileStatusDot.title = title; }
      }

      function openSidebar(){ sidebarEl.classList.add('open'); sidebarBackdrop.classList.add('show'); }
      function closeSidebar(){ sidebarEl.classList.remove('open'); sidebarBackdrop.classList.remove('show'); }

      function scrollToBottom() {
        messagesEl.scrollTop = messagesEl.scrollHeight;
      }

      async function openLocalPath(p) {
        try {
          const ok = await ensurePermission('file', 'Buka di Explorer: ' + p);
          if (!ok) return;
          await fetch('/api/open-path', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: p })
          });
        } catch (e) {}
      }

      function trimLinkToken(token) {
        let t = String(token || '');
        let trail = '';
        while (t.length > 1) {
          const ch = t[t.length - 1];
          if (/[)\].,;:!?\}'\">]/.test(ch)) {
            // keep closing paren if URL contains opening paren and parens are balanced-ish
            if (ch === ')') {
              const opens = (t.match(/\(/g) || []).length;
              const closes = (t.match(/\)/g) || []).length;
              if (opens >= closes) break;
            }
            trail = ch + trail;
            t = t.slice(0, -1);
          } else {
            break;
          }
        }
        return { token: t, trail };
      }

      function setLinkifiedText(el, text) {
        if (!el) return;
        if (el && el._wsShimType === 'web') {
          let t = wsTabs.find(x=>x.id===_webPreviewTabId);
          if (!t) { t = createWsTab({type:'web', title:'Web Search', address:'web://search', content:String(text||''), transient:false}, true); _webPreviewTabId = t.id; }
          else { t.content = String(text||''); t.title = 'Web Search'; t.address = 'web://search'; t.type='web'; t.transient = false; t.autoCloseMs = null; }
          // render linkified text preview (bukan browser screenshot)
          if (activeWsTabId === t.id) { wsContent.innerHTML=''; const pane=document.createElement('div'); pane.className='ws-pane'; const pre=document.createElement('pre'); pre.className='rp-output'; pre.style.whiteSpace='pre-wrap'; pre.style.margin='0'; appendLinkifiedText(pre, String(text||'')); pane.appendChild(pre); wsContent.appendChild(pane); }
          renderWsTabs();
          openRightPanel();
          return;
        }
        el.innerHTML = '';
        appendLinkifiedText(el, String(text || ''));
      }

      async function openUrlInWorkspace(url) {
        const link = String(url || '').trim();
        if (!link) return;
        openRightPanel();
        openWebTab(link, link, '');
      }

      function appendLinkifiedText(container, text) {
        const s = String(text || '');
        const re = /(https?:\/\/[^\s<>"']+|file:\/\/\/[^\s<>"']+|[A-Za-z]:\\[^\s<>"'*?|]+|\\\\[^\s<>"'*?|]+)/g;
        let last = 0;
        let m;
        while ((m = re.exec(s)) !== null) {
          if (m.index > last) container.appendChild(document.createTextNode(s.slice(last, m.index)));
          const raw = m[0];
          const trimmed = trimLinkToken(raw);
          const token = trimmed.token;
          const isImageUrl = /^https?:\/\//i.test(token) && /\.(png|jpe?g|gif|webp|bmp|svg)(\?.*)?$/i.test(token);
          if (isImageUrl) {
            const wrap = document.createElement('div');
            wrap.style.width = 'min(420px, 100%)';
            wrap.style.aspectRatio = '4 / 3';
            wrap.style.margin = '8px 0';
            wrap.style.border = '1px solid var(--border)';
            wrap.style.borderRadius = '10px';
            wrap.style.background = 'color-mix(in srgb, var(--bg-soft) 80%, transparent)';
            wrap.style.display = 'flex';
            wrap.style.alignItems = 'center';
            wrap.style.justifyContent = 'center';
            wrap.style.overflow = 'hidden';
            const img = document.createElement('img');
            img.src = token;
            img.alt = 'image';
            img.loading = 'lazy';
            img.style.width = '100%';
            img.style.height = '100%';
            img.style.objectFit = 'contain';
            img.style.display = 'block';
            img.style.cursor = 'pointer';
            img.title = token;
            img.addEventListener('click', function(){ openUrlInWorkspace(token); });
            img.onerror = function(){ const a=document.createElement('a'); a.className='chat-link'; a.href=token; a.textContent=token; a.style.color='#4ea1ff'; a.addEventListener('click', function(e){ e.preventDefault(); openUrlInWorkspace(token); }); wrap.replaceWith(a); };
            wrap.appendChild(img);
            container.appendChild(wrap);
          } else {
            const isWeb = /^https?:\/\//i.test(token);
            const isFileUrl = /^file:\/\/\//i.test(token);
            const a = document.createElement('a');
            a.className = 'chat-link';
            a.textContent = token;
            a.style.color = isWeb ? '#4ea1ff' : '#57d38c'; // URL biru, path file hijau
            a.style.textDecoration = 'underline';
            a.style.wordBreak = 'break-all';
            if (isWeb) {
              a.href = token;
              a.title = 'Buka URL';
              a.addEventListener('click', function (e) {
                e.preventDefault();
                openUrlInWorkspace(token);
              });
            } else {
              const localPath = isFileUrl ? decodeURIComponent(token.replace(/^file:\/\/\//i, '').replace(/\//g, '\\')) : token;
              let fileHref = '#';
              try {
                const parts = localPath.replace(/\\/g, '/').split('/');
                const encoded = parts.map((p, i) => (i === 0 && /^[A-Za-z]:$/.test(p)) ? p : encodeURIComponent(p)).join('/');
                if (/^[A-Za-z]:\\/.test(localPath)) fileHref = 'file:///' + encoded;
                else if (/^\\\\/.test(localPath)) fileHref = 'file:' + encoded; // UNC: //server/share/...
                else fileHref = 'file:///' + encoded;
              } catch { fileHref = '#'; }
              a.href = fileHref;
              a.title = localPath;
              a.addEventListener('click', function (e) {
                e.preventDefault();
                openLocalPath(localPath);
              });
            }
            container.appendChild(a);
          }
          if (trimmed.trail) container.appendChild(document.createTextNode(trimmed.trail));
          last = re.lastIndex;
        }
        if (last < s.length) container.appendChild(document.createTextNode(s.slice(last)));
        if (!container.childNodes.length) container.appendChild(document.createTextNode(s));
      }

      function resolvePreviewSrc(src) {
        const v = String(src || '').trim();
        if (!v) return '';
        if (/^https?:\/\//i.test(v) || /^data:image\//i.test(v)) return v;
        // Already a same-origin API/preview URL (don't double-wrap)
        if (/^\/api\//i.test(v)) return v;
        // Local filesystem path -> serve via file-preview
        if (/^[a-zA-Z]:[\\/]/.test(v) || v.startsWith('\\\\')) return '/api/file-preview?path=' + encodeURIComponent(v);
        // Absolute unix-like path (but not /api/...)
        if (v.startsWith('/')) return '/api/file-preview?path=' + encodeURIComponent(v);
        return v;
      }

      function appendFormattedText(container, text) {
        const s = String(text || '');
        const re = /(!\[([^\]]*)\]\(([^\s)]+)\)|\*\*([\s\S]+?)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*([^*\n]+)\*)/g;
        let last = 0;
        let m;
        while ((m = re.exec(s)) !== null) {
          if (m.index > last) appendLinkifiedText(container, s.slice(last, m.index));
          if (m[2] !== undefined && m[3] !== undefined) {
            const wrap = document.createElement('div');
            wrap.style.width = 'min(420px, 100%)';
            wrap.style.aspectRatio = '4 / 3';
            wrap.style.margin = '8px 0';
            wrap.style.border = '1px solid var(--border)';
            wrap.style.borderRadius = '10px';
            wrap.style.background = 'color-mix(in srgb, var(--bg-soft) 80%, transparent)';
            wrap.style.display = 'flex';
            wrap.style.alignItems = 'center';
            wrap.style.justifyContent = 'center';
            wrap.style.overflow = 'hidden';
            const img = document.createElement('img');
            const _imgSrc = resolvePreviewSrc(m[3]);
            img.src = _imgSrc;
            img.alt = m[2] || 'image';
            img.loading = 'lazy';
            img.referrerPolicy = 'no-referrer';
            img.style.width = '100%';
            img.style.height = '100%';
            img.style.objectFit = 'contain';
            img.style.display = 'block';
            img.title = _imgSrc;
            img.onerror = function(){
              const a=document.createElement('a');
              a.className='chat-link';
              a.href=_imgSrc;
              a.textContent=(m[2] || _imgSrc) + ' (buka gambar)';
              a.style.color = /^https?:\/\//i.test(_imgSrc) ? '#4ea1ff' : '#57d38c';
              a.style.textDecoration='underline';
              a.addEventListener('click', function(e){
                e.preventDefault();
                if (/^https?:\/\//i.test(_imgSrc)) openUrlInWorkspace(_imgSrc);
                else if (/^\/api\//i.test(_imgSrc)) window.open(_imgSrc, '_blank');
                else openLocalPath(m[3]);
              });
              wrap.replaceWith(a);
            };
            wrap.appendChild(img);
            container.appendChild(wrap);
          } else if (m[4] !== undefined) {
            const el = document.createElement('strong');
            appendLinkifiedText(el, m[4]);
            container.appendChild(el);
          } else if (m[5] !== undefined) {
            const codeText = String(m[5] || '');
            const looksLikeLink = /^(https?:\/\/[^\s<>"']+|file:\/\/\/[^\s<>"']+|[A-Za-z]:\\[^\s<>"'*?|]+|\\\\[^\s<>"'*?|]+)$/.test(codeText.trim());
            if (looksLikeLink) {
              appendLinkifiedText(container, codeText.trim());
            } else {
              const el = document.createElement('code');
              el.className = 'inline-code';
              el.textContent = codeText;
              container.appendChild(el);
            }
          } else if (m[6] !== undefined && m[7] !== undefined) {
            const _u = String(m[7] || '');
            const _isWeb = /^https?:\/\//i.test(_u);
            const _isDl = /[?&]download=1(?:&|$)/i.test(_u);
            const _imgExt = /\.(png|jpe?g|gif|webp|bmp|svg)(?:[?#].*)?$/i;
            const _pathParam = (() => { try { return decodeURIComponent((_u.match(/[?&]path=([^&]+)/i)||[])[1] || ''); } catch { return ((_u.match(/[?&]path=([^&]+)/i)||[])[1] || ''); } })();
            const _isPreviewImg = !_isDl && (/^\/api\/file-preview\?/i.test(_u) && _imgExt.test(_pathParam));
            const _isDirectImg = !_isDl && _imgExt.test(_u) && (_isWeb || /^\/api\/file-preview\?/i.test(_u));
            if (_isPreviewImg || _isDirectImg) {
              const wrap = document.createElement('div');
              wrap.style.margin = '8px 0';
              const img = document.createElement('img');
              img.src = _isWeb ? _u : _u; // relative /api/... works same-origin
              img.alt = m[6] || 'image';
              img.loading = 'lazy';
              img.style.maxWidth = '100%';
              img.style.height = 'auto';
              img.style.display = 'block';
              img.style.border = '1px solid var(--border,#ddd)';
              img.style.borderRadius = '8px';
              img.style.background = '#fff';
              img.onerror = function(){
                const a=document.createElement('a'); a.className='chat-link'; a.href=_u; a.textContent=(m[6]||_u)+' (buka gambar)';
                a.style.color=_isWeb?'#4ea1ff':'#57d38c'; a.style.textDecoration='underline';
                a.addEventListener('click', function(e){ e.preventDefault(); if(_isWeb) openUrlInWorkspace(_u); else window.open(_u,'_blank'); });
                wrap.replaceWith(a);
              };
              wrap.appendChild(img);
              const cap = document.createElement('div');
              const a = document.createElement('a');
              a.className='chat-link'; a.href=_u; a.textContent=m[6]||'Buka gambar';
              a.style.fontSize='12px'; a.style.color=_isWeb?'#4ea1ff':'#57d38c';
              a.addEventListener('click', function(e){ e.preventDefault(); if(_isWeb) openUrlInWorkspace(_u); else window.open(_u,'_blank'); });
              cap.style.marginTop='4px'; cap.appendChild(a);
              const sep = document.createElement('span'); sep.textContent=' · '; sep.style.fontSize='12px'; sep.style.color='var(--muted,#666)'; cap.appendChild(sep);
              const dl = document.createElement('a'); dl.className='chat-link'; dl.textContent='Download';
              const dlHref = /^\/api\/file-preview\?/i.test(_u) ? (_u + (_u.includes('?') ? '&' : '?') + 'download=1').replace(/([?&])download=1(&download=1)+/,'$1download=1') : _u;
              dl.href = dlHref; dl.style.fontSize='12px'; dl.style.color='#57d38c';
              dl.addEventListener('click', function(e){ e.preventDefault(); window.open(dlHref,'_blank'); });
              cap.appendChild(dl);
              wrap.appendChild(cap);
              container.appendChild(wrap);
            } else {
              const a = document.createElement('a');
              a.className = 'chat-link';
              a.textContent = m[6];
              a.href = _u;
              const _isApi = /^\/api\//i.test(_u);
              a.style.color = (_isWeb || _isApi) ? '#4ea1ff' : '#57d38c';
              a.style.textDecoration = 'underline';
              a.style.wordBreak = 'break-all';
              a.addEventListener('click', function (e) {
                e.preventDefault();
                if (_isWeb) openUrlInWorkspace(_u);
                else if (_isApi) window.open(_u, '_blank');
                else openLocalPath(_u.replace(/^file:\/\/\//i,'').replace(/\//g,'\\'));
              });
              container.appendChild(a);
            }
          } else if (m[8] !== undefined) {
            const el = document.createElement('em');
            appendLinkifiedText(el, m[8]);
            container.appendChild(el);
          }
          last = re.lastIndex;
        }
        if (last < s.length) appendLinkifiedText(container, s.slice(last));
        if (!container.childNodes.length) appendLinkifiedText(container, s);
      }

      function parseSegments(text) {
        const src = String(text || '');
        const parts = [];
        const re = /```([a-zA-Z0-9_+.-]*)\n?([\s\S]*?)```/g;
        let last = 0;
        let m;
        while ((m = re.exec(src)) !== null) {
          if (m.index > last) parts.push({ type: 'text', content: src.slice(last, m.index) });
          parts.push({ type: 'code', lang: (m[1] || '').trim().toLowerCase(), content: m[2].replace(/\n$/, '') });
          last = re.lastIndex;
        }
        if (last < src.length) parts.push({ type: 'text', content: src.slice(last) });
        if (parts.length === 0) parts.push({ type: 'text', content: src });
        return parts;
      }

      function extForLang(lang) {
        const map = {
          svg: 'svg', html: 'html', htm: 'html', css: 'css', js: 'js', javascript: 'js',
          ts: 'ts', typescript: 'ts', json: 'json', xml: 'xml', py: 'py', python: 'py',
          md: 'md', markdown: 'md', txt: 'txt', sh: 'sh', bash: 'sh', bat: 'bat',
          yml: 'yml', yaml: 'yml', sql: 'sql', csv: 'csv'
        };
        return map[lang] || (lang ? lang.replace(/[^a-z0-9]/g, '') || 'txt' : 'txt');
      }

      function mimeForExt(ext) {
        const map = {
          svg: 'image/svg+xml', html: 'text/html', css: 'text/css', js: 'application/javascript',
          ts: 'text/plain', json: 'application/json', xml: 'application/xml', py: 'text/x-python',
          md: 'text/markdown', txt: 'text/plain', sh: 'text/plain', bat: 'text/plain',
          yml: 'text/yaml', sql: 'text/plain', csv: 'text/csv'
        };
        return map[ext] || 'text/plain';
      }

      function downloadText(filename, content, mime) {
        const blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }

      async function startProcessRun({ kind, code, command, script, cwd, elevated, timeoutMs }) {
        const k = String(kind || '').toLowerCase();
        const url = k === 'python' ? '/api/runs/python' : (k === 'ps1' ? '/api/runs/ps1' : '/api/runs/cmd');
        const body = k === 'python'
          ? { code, cwd, timeoutMs }
          : (k === 'ps1' ? { script, cwd, elevated: !!elevated, timeoutMs } : { command, cwd, elevated: !!elevated, timeoutMs });
        const res = await fetch(url, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
        const data = await res.json().catch(()=> ({}));
        if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
        return data.run || data;
      }

      async function waitForRun(runId, timeoutMs = 10 * 60 * 1000) {
        const started = Date.now();
        let last = null;
        while (Date.now() - started < timeoutMs) {
          const res = await fetch('/api/runs/' + encodeURIComponent(runId));
          const data = await res.json().catch(()=> ({}));
          if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
          const run = data.run || data;
          last = run;
          if (run && run.status && run.status !== 'running') return run;
          await new Promise(r => setTimeout(r, 800));
        }
        return last || { id: runId, status: 'timeout', error: 'Timeout menunggu proses selesai.' };
      }

      function formatRunOutput(run) {
        if (!run || typeof run !== 'object') return String(run ?? '');
        if (run.error && !run.stdout && !run.stderr) return String(run.error);
        const parts = [];
        if (run.stdout) parts.push(String(run.stdout));
        if (run.stderr) parts.push((parts.length ? '\n[stderr]\n' : '[stderr]\n') + String(run.stderr));
        if (run.error) parts.push((parts.length ? '\n[error]\n' : '[error]\n') + String(run.error));
        if (parts.length === 0) {
          const meta = [];
          if (run.status) meta.push('status=' + run.status);
          if (run.exitCode !== undefined && run.exitCode !== null) meta.push('exitCode=' + run.exitCode);
          return meta.length ? ('(' + meta.join(', ') + ')') : '(no output)';
        }
        const meta = [];
        if (run.status) meta.push('status=' + run.status);
        if (run.exitCode !== undefined && run.exitCode !== null) meta.push('exitCode=' + run.exitCode);
        if (meta.length) parts.push('\n[' + meta.join(', ') + ']');
        return parts.join('');
      }

      function openTerminalTab(cwd) {
        const tab = createWsTab({ type:'process', title:'Terminal', address:String(cwd||window.__riaWorkspaceDir||'D:\\ai\\workspace'), kind:'terminal', transient:false, run:null, runId:null, output:'' }, true);
        openRightPanel(); renderWsTabs(); renderWsContent();
        return tab;
      }


      function _toolPathArg(args){ return String((args&& (args.path||args.file||args.filePath||args.cwd))||'').trim(); }
      function makeSimpleDiff(oldText, newText){
        const o=String(oldText||'').replace(/\r\n/g,'\n').split('\n');
        const n=String(newText||'').replace(/\r\n/g,'\n').split('\n');
        const m=o.length, k=n.length;
        // guard huge diffs
        if (m*k > 250000) {
          const out=[]; for(const l of o.slice(0,200)) out.push('-'+l); for(const l of n.slice(0,200)) out.push('+'+l); return out.join('\n');
        }
        const dp=Array(m+1).fill(null).map(()=>Array(k+1).fill(0));
        for(let i=m-1;i>=0;i--) for(let j=k-1;j>=0;j--) dp[i][j]=o[i]===n[j]?dp[i+1][j+1]+1:Math.max(dp[i+1][j],dp[i][j+1]);
        const out=[]; let i=0,j=0;
        while(i<m && j<k){ if(o[i]===n[j]){ out.push(' '+o[i]); i++; j++; } else if(dp[i+1][j]>=dp[i][j+1]){ out.push('-'+o[i++]); } else { out.push('+'+n[j++]); } }
        while(i<m) out.push('-'+o[i++]);
        while(j<k) out.push('+'+n[j++]);
        return out.join('\n').slice(0, 30000);
      }
      function openDiffTab(title, diffText, meta, opts = {}){
        const activate = opts.activate !== false;
        const keyTitle = String(title||'Diff').slice(0,60);
        const keyPath = String((meta&&meta.path)||'');
        const existing = wsTabs.find(x=>x.type==='diff' && x.title===keyTitle && String((x.meta&&x.meta.path)||'')===keyPath);
        if (existing) { existing.content = String(diffText||''); existing.meta = meta||{}; if (activate) setActiveWsTab(existing.id); openRightPanel(); renderWsTabs(); if (activate || activeWsTabId===existing.id) renderWsContent(); return existing; }
        const tab = createWsTab({ type:'diff', title:keyTitle, address:keyPath, content:String(diffText||''), meta: meta||{}, transient:false }, activate);
        openRightPanel(); renderWsTabs(); if (activate) renderWsContent();
        return tab;
      }
      function _openPanelForTool(name, args, result){
        try{
          const a=args||{}; const r=(result&&typeof result==='object')?result:{};
          const p = (v)=>String(v||'').trim();
          const path = p(a.path||a.file||a.filePath||r.path||r.file||r.filePath);
          const hasActive = !!getActiveWsTab();
          const activate = true; // tab baru otomatis terlihat
          const activateDiff = true;
          if ((name==='read_file'||name==='read_file_range'||name==='file_info'||name==='render_file'||name==='write_file'||name==='append_file'||name==='download_file'||name==='mkdir') && path) { openFileTab(path, { activate }); return; }
          if (name==='edit_file' && path) { openFileTab(path, { activate:false }); openDiffTab('Diff: ' + (path.split(/[\\\/]/).pop()||path), makeSimpleDiff(String(a.oldText??''), String(a.newText??'')), {path, tool:name}, { activate: true }); return; }
          if (name==='apply_patch' || name==='patch_and_verify') {
            const diffText = String((r.diff&& (r.diff.summary||r.diff.stdout))||r.stdout||r.patch||a.patch||'').trim();
            if (diffText) openDiffTab('Patch: ' + (p(a.cwd||r.cwd||'').split(/[\\\/]/).filter(Boolean).pop()||'workspace'), diffText, {path:p(a.cwd||r.cwd||''), tool:name}, { activate: activateDiff || activate });
            return;
          }
          if (name==='git_diff') { const t=String(r.stdout||r.diff||r.output||'').trim(); if(t) openDiffTab('Git Diff', t, {path:p(a.cwd||''), tool:name}, { activate: activateDiff || activate }); return; }
          if (name==='list_dir' || name==='search_files' || name==='search_text') { const dir=p(a.path||a.cwd||(window.__riaWorkspaceDir||'D:\\ai\\workspace')); if(dir){ const existing = wsTabs.find(x=>x.type==='folder' && String(x.address||'').toLowerCase()===dir.toLowerCase()); if(existing){ if(activate) setActiveWsTab(existing.id); else { /* keep */ } openRightPanel(); renderWsTabs(); if(activate) renderWsContent(); } else { const t=createWsTab({type:'folder', title:(dir.split(/[\\\/]/).filter(Boolean).pop()||'Folder'), address:dir, transient:false}, activate); loadFolderIntoTab(t, dir); openRightPanel(); } } return; }
          if (name==='web_search') { const q=p(a.query); if(q){ openWebTab('https://www.google.com/search?q='+encodeURIComponent(q), 'Google: '+q, '', { activate }); openRightPanel(); } return; }
          if (name==='fetch_url' || name==='browser_open') { const u=p(a.url||r.url); if(u){ openWebTab(u, u, '', { activate }); openRightPanel(); } return; }
          if (name==='browser_snapshot') { const shot=p(r.screenshotPath||r.path||r.file); if(shot) openFileTab(shot, { activate }); return; }
          if ((name==='generate_image' || name==='render_image') && (p(r.path)||p(r.outputPath)||p(a.outputPath))) { openFileTab(p(r.path)||p(r.outputPath)||p(a.outputPath), { activate }); return; }
        }catch(e){ console.warn('openPanelForTool failed', e); }
      }
      function openProcessTab(runInfo) {
        try {
          // Best-effort: buka panel kanan / tab Python jika ada, agar output terlihat.
          if (typeof switchWorkspaceTab === 'function') {
            // Tidak semua build punya tab proses; fallback ke python.
            try { switchWorkspaceTab('python'); } catch {}
          }
          if (typeof setActiveWorkspaceTab === 'function') {
            try { setActiveWorkspaceTab('python'); } catch {}
          }
          const panel = document.getElementById('pythonOutput') || document.getElementById('processOutput');
          if (panel && panel.scrollIntoView) panel.scrollIntoView({ block: 'nearest' });
        } catch {}
        return runInfo;
      }

      async function runPythonCode(code) {
        const ok = await ensurePermission('python', 'Kode Python akan dijalankan di workspace. Lanjutkan?');
        if (!ok) return;
        showError('');
        renderMessage('user', '[Run Python]\n' + (code.length > 300 ? code.slice(0,300) + '\n...' : code));
        setSending(true);
        try {
          const runInfo = await startProcessRun({ kind:'python', code, cwd: (window.__riaWorkspaceDir || 'D:\\ai\\workspace')  , timeoutMs: 300000 });
          openProcessTab(runInfo);
          const data = await waitForRun(runInfo.id);
          if (!data) throw new Error('Run tidak ditemukan.');
          if (data.error) throw new Error(data.error);
          const out = formatRunOutput(data);
          renderMessage('assistant', '```text\n' + out + '\n```');
        } catch (err) {
          showError('Gagal menjalankan Python: ' + (err.message || err));
        } finally {
          setSending(false);
          messageInput.focus();
        }
      }

      async function readPcFile(filePath) {
        const ok = await ensurePermission('file', 'Baca file: ' + filePath);
        if (!ok) return null;
        const res = await fetch('/api/read-file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: filePath })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
        return data;
      }

      async function copyText(text, btn) {
        const showCopied = () => {
          if (!btn) return;
          const old = btn.textContent;
          btn.textContent = '✓';
          btn.classList.add('copied');
          setTimeout(() => { btn.textContent = old; btn.classList.remove('copied'); }, 900);
        };
        try {
          await navigator.clipboard.writeText(text);
          showCopied();
        } catch (err) {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.left = '-9999px';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
          showCopied();
        }
      }

      function renderMarkdownBlocks(container, text) {
        const src = String(text || '').replace(/\r\n/g, '\n');
        const lines = src.split('\n');
        const root = document.createElement('div');
        root.className = 'md';
        let i = 0;

        function isTableSep(line) {
          return /^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(line || '');
        }
        function splitTableRow(line) {
          let t = String(line || '').trim();
          if (t.startsWith('|')) t = t.slice(1);
          if (t.endsWith('|')) t = t.slice(0, -1);
          return t.split('|').map(x => x.trim());
        }
        function flushPara(buf) {
          if (!buf.length) return;
          const p = document.createElement('p');
          buf.forEach((line, idx) => {
            appendFormattedText(p, line);
            if (idx < buf.length - 1) p.appendChild(document.createElement('br'));
          });
          root.appendChild(p);
          buf.length = 0;
        }

        let para = [];
        while (i < lines.length) {
          const line = lines[i];
          if (!line.trim()) { flushPara(para); i++; continue; }

          const h = line.match(/^(#{1,4})\s+(.*)$/);
          if (h) { flushPara(para); const el = document.createElement('h' + h[1].length); appendFormattedText(el, h[2]); root.appendChild(el); i++; continue; }

          if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { flushPara(para); root.appendChild(document.createElement('hr')); i++; continue; }

          if (/^\s*>\s?/.test(line)) {
            flushPara(para);
            const bq = document.createElement('blockquote');
            const buf = [];
            while (i < lines.length && /^\s*>\s?/.test(lines[i])) { buf.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
            buf.forEach((l, idx) => { appendFormattedText(bq, l); if (idx < buf.length - 1) bq.appendChild(document.createElement('br')); });
            root.appendChild(bq);
            continue;
          }


          if ((/^\s*[-*]\s+/.test(line))) {
            flushPara(para);
            const ul = document.createElement('ul');
            while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
              const li = document.createElement('li');
              appendFormattedText(li, lines[i].replace(/^\s*[-*]\s+/, ''));
              ul.appendChild(li); i++;
            }
            root.appendChild(ul); continue;
          }

          if (/^\s*\d+\.\s+/.test(line)) {
            flushPara(para);
            const ol = document.createElement('ol');
            while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
              const li = document.createElement('li');
              appendFormattedText(li, lines[i].replace(/^\s*\d+\.\s+/, ''));
              ol.appendChild(li); i++;
            }
            root.appendChild(ol); continue;
          }

          // table
          if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
            flushPara(para);
            const headers = splitTableRow(line);
            i += 2;
            const rows = [];
            while (i < lines.length && lines[i].includes('|') && lines[i].trim()) { rows.push(splitTableRow(lines[i])); i++; }
            const wrap = document.createElement('div'); wrap.className = 'table-wrap';
            const table = document.createElement('table');
            const thead = document.createElement('thead'); const trh = document.createElement('tr');
            headers.forEach(hc => { const th = document.createElement('th'); appendFormattedText(th, hc); trh.appendChild(th); });
            thead.appendChild(trh); table.appendChild(thead);
            const tbody = document.createElement('tbody');
            rows.forEach(r => { const tr = document.createElement('tr'); headers.forEach((_, ci) => { const td = document.createElement('td'); appendFormattedText(td, r[ci] || ''); tr.appendChild(td); }); tbody.appendChild(tr); });
            table.appendChild(tbody); wrap.appendChild(table); root.appendChild(wrap);
            continue;
          }

          para.push(line);
          i++;
        }
        flushPara(para);
        container.appendChild(root);
      }

      function renderSvgBlock(container, svgText) {
        const raw = String(svgText || '').trim();
        const wrap = document.createElement('div');
        wrap.className = 'svg-render-block';
        wrap.style.border = '1px solid var(--border,#ddd)';
        wrap.style.borderRadius = '10px';
        wrap.style.padding = '10px';
        wrap.style.margin = '8px 0';
        wrap.style.background = 'var(--panel,#fff)';
        wrap.style.overflow = 'auto';
        const head = document.createElement('div');
        head.style.display = 'flex'; head.style.justifyContent = 'space-between'; head.style.alignItems = 'center'; head.style.gap = '8px'; head.style.marginBottom = '8px';
        const label = document.createElement('div'); label.textContent = 'SVG Preview'; label.style.fontWeight='700'; label.style.fontSize='12px';
        const actions = document.createElement('div'); actions.style.display='flex'; actions.style.gap='6px';
        const btnDl = document.createElement('button'); btnDl.className='btn btn-xs'; btnDl.type='button'; btnDl.textContent='Simpan SVG';
        const btnPng = document.createElement('button'); btnPng.className='btn btn-xs'; btnPng.type='button'; btnPng.textContent='Buka di panel';
        actions.appendChild(btnDl); actions.appendChild(btnPng);
        head.appendChild(label); head.appendChild(actions); wrap.appendChild(head);
        const frame = document.createElement('div');
        frame.style.maxWidth='100%'; frame.style.display='flex'; frame.style.justifyContent='center';
        const img = document.createElement('img');
        img.alt = 'SVG preview';
        img.style.maxWidth='100%'; img.style.height='auto'; img.style.display='block';
        const blob = new Blob([raw], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        img.src = url;
        img.onload = () => { try { URL.revokeObjectURL(url); } catch {} };
        frame.appendChild(img);
        wrap.appendChild(frame);
        btnDl.addEventListener('click', () => {
          try {
            const a = document.createElement('a');
            const b = new Blob([raw], { type: 'image/svg+xml;charset=utf-8' });
            const u = URL.createObjectURL(b);
            a.href = u; a.download = 'image_' + Date.now().toString(36) + '.svg';
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(()=>URL.revokeObjectURL(u), 1000);
          } catch (e) { showError('Gagal simpan SVG: ' + (e.message||e)); }
        });
        btnPng.addEventListener('click', async () => {
          try {
            const name = 'image_' + Date.now().toString(36) + '.svg';
            const outPath = String((window.__riaWorkspaceDir || 'D:\\ai\\workspace')) + '\\' + name;
            const res = await fetch('/api/write-file', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path: outPath, content: raw }) });
            const data = await res.json().catch(()=>({}));
            if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
            try { openFileTab(outPath); } catch {}
          } catch (e) { showError('Gagal buka SVG: ' + (e.message||e)); }
        });
        container.appendChild(wrap);
      }

      function renderChartBlock(container, specText, lang) {
        let spec;
        try { spec = JSON.parse(String(specText || '').trim()); } catch (e) {
          const pre = document.createElement('pre'); pre.className='rp-output'; pre.textContent = 'Chart JSON tidak valid: ' + e.message; container.appendChild(pre); return;
        }
        const type = String(spec.type || lang || 'bar').toLowerCase();
        const title = String(spec.title || '');
        const labels = Array.isArray(spec.labels) ? spec.labels.map(String) : [];
        const values = Array.isArray(spec.values) ? spec.values.map(v=>Number(v)||0) : [];
        const series = Array.isArray(spec.series) ? spec.series : (values.length ? [{name: spec.label || 'Value', values}] : []);
        const colors = ['#4f8cff','#22c55e','#f59e0b','#ef4444','#a78bfa','#06b6d4','#f97316','#10b981'];
        const w = 760, h = 360, pad = {l:50,r:20,t:40,b:50};
        const iw = w-pad.l-pad.r, ih = h-pad.t-pad.b;
        const allVals = series.flatMap(s=>Array.isArray(s.values)?s.values.map(v=>Number(v)||0):[]);
        const maxV = Math.max(1, ...allVals, 0);
        const wrap = document.createElement('div');
        wrap.style.border='1px solid var(--border)'; wrap.style.borderRadius='10px'; wrap.style.padding='10px'; wrap.style.margin='8px 0'; wrap.style.background='var(--panel,#fff)'; wrap.style.overflow='auto';
        if (title) { const t=document.createElement('div'); t.style.fontWeight='700'; t.style.marginBottom='8px'; t.textContent=title; wrap.appendChild(t); }
        const svgNS='http://www.w3.org/2000/svg';
        const svg=document.createElementNS(svgNS,'svg'); svg.setAttribute('viewBox',`0 0 ${w} ${h}`); svg.setAttribute('width','100%'); svg.style.maxWidth='100%'; svg.style.display='block';
        const bg=document.createElementNS(svgNS,'rect'); bg.setAttribute('x','0'); bg.setAttribute('y','0'); bg.setAttribute('width',w); bg.setAttribute('height',h); bg.setAttribute('fill','transparent'); svg.appendChild(bg);
        // axes
        for(let i=0;i<=4;i++){
          const y=pad.t+ih-(ih*i/4); const val=(maxV*i/4);
          const ln=document.createElementNS(svgNS,'line'); ln.setAttribute('x1',pad.l); ln.setAttribute('x2',w-pad.r); ln.setAttribute('y1',y); ln.setAttribute('y2',y); ln.setAttribute('stroke','currentColor'); ln.setAttribute('opacity','0.15'); svg.appendChild(ln);
          const tx=document.createElementNS(svgNS,'text'); tx.setAttribute('x',pad.l-8); tx.setAttribute('y',y+4); tx.setAttribute('text-anchor','end'); tx.setAttribute('font-size','11'); tx.setAttribute('fill','currentColor'); tx.textContent = (Math.round(val*100)/100).toString(); svg.appendChild(tx);
        }
        const n = Math.max(labels.length, ...series.map(s=>(s.values||[]).length), 1);
        if (type === 'pie') {
          const total = allVals.reduce((a,b)=>a+b,0) || 1; let ang=-Math.PI/2; const cx=220, cy=180, r=130;
          series[0] && (series[0].values||[]).forEach((v,i)=>{
            const val=Number(v)||0; const a2=ang + (val/total)*Math.PI*2; const x1=cx+r*Math.cos(ang), y1=cy+r*Math.sin(ang); const x2=cx+r*Math.cos(a2), y2=cy+r*Math.sin(a2); const large=(a2-ang)>Math.PI?1:0;
            const path=document.createElementNS(svgNS,'path'); path.setAttribute('d',`M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`); path.setAttribute('fill',colors[i%colors.length]); path.setAttribute('opacity','0.9'); svg.appendChild(path); ang=a2;
          });
          (labels.length?labels:(series[0]?.values||[]).map((_,i)=>'Item '+(i+1))).forEach((lb,i)=>{
            const y=40+i*20; const rect=document.createElementNS(svgNS,'rect'); rect.setAttribute('x',420); rect.setAttribute('y',y-10); rect.setAttribute('width',12); rect.setAttribute('height',12); rect.setAttribute('fill',colors[i%colors.length]); svg.appendChild(rect);
            const tx=document.createElementNS(svgNS,'text'); tx.setAttribute('x',438); tx.setAttribute('y',y); tx.setAttribute('font-size','12'); tx.setAttribute('fill','currentColor'); tx.textContent = lb + ' (' + ((series[0].values||[])[i] ?? '') + ')'; svg.appendChild(tx);
          });
        } else if (type === 'line') {
          series.forEach((ser,si)=>{
            const vals=(ser.values||[]).map(v=>Number(v)||0);
            let d=''; vals.forEach((v,i)=>{ const x=pad.l + (i*(iw/Math.max(1,n-1))); const y=pad.t+ih-(v/maxV)*ih; d += (i?' L ':'M ')+x+' '+y; });
            const path=document.createElementNS(svgNS,'path'); path.setAttribute('d',d); path.setAttribute('fill','none'); path.setAttribute('stroke',colors[si%colors.length]); path.setAttribute('stroke-width','2.5'); svg.appendChild(path);
            vals.forEach((v,i)=>{ const x=pad.l + (i*(iw/Math.max(1,n-1))); const y=pad.t+ih-(v/maxV)*ih; const c=document.createElementNS(svgNS,'circle'); c.setAttribute('cx',x); c.setAttribute('cy',y); c.setAttribute('r','3'); c.setAttribute('fill',colors[si%colors.length]); svg.appendChild(c); });
          });
          for(let i=0;i<n;i++){ const x=pad.l + (i*(iw/Math.max(1,n-1))); const tx=document.createElementNS(svgNS,'text'); tx.setAttribute('x',x); tx.setAttribute('y',h-18); tx.setAttribute('text-anchor','middle'); tx.setAttribute('font-size','11'); tx.setAttribute('fill','currentColor'); tx.textContent = labels[i] || String(i+1); svg.appendChild(tx); }
        } else { // bar
          const groupW = iw/n; const barW = Math.max(8, (groupW*0.7)/Math.max(1,series.length));
          series.forEach((ser,si)=>{
            const vals=(ser.values||[]).map(v=>Number(v)||0);
            vals.forEach((v,i)=>{ const bh=(v/maxV)*ih; const x=pad.l + i*groupW + (groupW*0.15) + si*barW; const y=pad.t+ih-bh; const rect=document.createElementNS(svgNS,'rect'); rect.setAttribute('x',x); rect.setAttribute('y',y); rect.setAttribute('width',barW-2); rect.setAttribute('height',Math.max(0,bh)); rect.setAttribute('fill',colors[si%colors.length]); rect.setAttribute('rx','2'); svg.appendChild(rect); });
          });
          for(let i=0;i<n;i++){ const x=pad.l + i*groupW + groupW/2; const tx=document.createElementNS(svgNS,'text'); tx.setAttribute('x',x); tx.setAttribute('y',h-18); tx.setAttribute('text-anchor','middle'); tx.setAttribute('font-size','11'); tx.setAttribute('fill','currentColor'); tx.textContent = labels[i] || String(i+1); svg.appendChild(tx); }
        }
        // legend for bar/line
        if (type !== 'pie' && series.length > 1) {
          series.forEach((ser,si)=>{ const x=pad.l + si*140; const rect=document.createElementNS(svgNS,'rect'); rect.setAttribute('x',x); rect.setAttribute('y',8); rect.setAttribute('width',12); rect.setAttribute('height',12); rect.setAttribute('fill',colors[si%colors.length]); svg.appendChild(rect); const tx=document.createElementNS(svgNS,'text'); tx.setAttribute('x',x+18); tx.setAttribute('y',18); tx.setAttribute('font-size','12'); tx.setAttribute('fill','currentColor'); tx.textContent=ser.name||('Series '+(si+1)); svg.appendChild(tx); });
        }
        wrap.appendChild(svg);
        container.appendChild(wrap);
      }

      function syncAssistantWorkToWorkspace(text) {
        const py = extractPythonCode(text);
        if (py) {
          try { openRightPanel(); openPythonTab(py, ''); } catch {}
        }
      }

      function renderMessageContent(contentEl, content) {
        contentEl.innerHTML = '';
        const segments = parseSegments(content);
        let codeIndex = 0;
        for (const seg of segments) {
          if (seg.type === 'code') {
            const langLower = String(seg.lang||'').toLowerCase();
            if (['chart','bar','line','pie'].includes(langLower)) {
              renderChartBlock(contentEl, seg.content, langLower);
              continue;
            }
            if (langLower === 'svg' || (langLower === 'xml' && /<svg[\s>]/i.test(seg.content||'')) || (!langLower && /^\s*<svg[\s>]/i.test(seg.content||''))) {
              renderSvgBlock(contentEl, seg.content);
              continue;
            }
            codeIndex++;
            const ext = extForLang(seg.lang);
            const fileName = (seg.lang ? seg.lang : 'code') + '_' + codeIndex + '.' + ext;
            const block = document.createElement('div');
            block.className = 'code-block';

            const head = document.createElement('div');
            head.className = 'code-head';

            const left = document.createElement('div');
            left.className = 'code-head-left';
            const toggle = document.createElement('span');
            toggle.className = 'code-toggle';
            toggle.textContent = '▾';
            left.appendChild(toggle);
            const label = document.createElement('span');
            label.className = 'code-lang';
            label.textContent = seg.lang || 'code';
            left.appendChild(label);
            head.appendChild(left);

            const actions = document.createElement('div');
            actions.className = 'code-actions';

            const copyBtn = document.createElement('button');
            copyBtn.type = 'button';
            copyBtn.className = 'code-btn';
            copyBtn.title = 'Copy';
            copyBtn.setAttribute('aria-label', 'Copy');
            copyBtn.textContent = '⧉';
            copyBtn.addEventListener('click', function (e) { e.stopPropagation(); copyText(seg.content, copyBtn); });
            actions.appendChild(copyBtn);

            if (seg.lang === 'python' || seg.lang === 'py') {
              const runBtn = document.createElement('button');
              runBtn.type = 'button';
              runBtn.className = 'code-btn';
              runBtn.title = 'Run';
              runBtn.setAttribute('aria-label', 'Run');
              runBtn.textContent = '▶';
              runBtn.addEventListener('click', function (e) { e.stopPropagation(); runPythonCode(seg.content); });
              actions.appendChild(runBtn);
            }

            const dlBtn = document.createElement('button');
            dlBtn.type = 'button';
            dlBtn.className = 'code-btn';
            dlBtn.title = 'Download';
            dlBtn.setAttribute('aria-label', 'Download');
            dlBtn.textContent = '↓';
            dlBtn.addEventListener('click', function (e) {
              e.stopPropagation();
              downloadText(fileName, seg.content, mimeForExt(ext));
            });
            actions.appendChild(dlBtn);

            head.appendChild(actions);
            head.addEventListener('click', function () {
              const collapsed = block.classList.toggle('collapsed');
              toggle.textContent = collapsed ? '▸' : '▾';
            });
            block.appendChild(head);

            const pre = document.createElement('pre');
            const code = document.createElement('code');
            code.textContent = seg.content;
            pre.appendChild(code);
            block.appendChild(pre);
            contentEl.appendChild(block);

          } else {
            const text = seg.content;
            if (!text) continue;
            renderMarkdownBlocks(contentEl, text);
          }
        }
      }

      let activeProcContainer = null;
      function ensureProcContainer() {
        if (activeProcContainer && activeProcContainer.isConnected) return activeProcContainer;
        emptyState.style.display = 'none';
        const wrap = document.createElement('div');
        wrap.className = 'proc-block';
        const head = document.createElement('div');
        head.className = 'proc-head';
        const caret = document.createElement('span'); caret.className='proc-caret'; caret.textContent='▾';
        const title = document.createElement('span'); title.textContent='Trace';
        const status = document.createElement('span'); status.style.marginLeft='auto'; status.style.fontSize='11px'; status.style.color='var(--text)'; status.style.opacity='.75'; status.textContent='';
        head.appendChild(caret); head.appendChild(title); head.appendChild(status);
        const body = document.createElement('div'); body.className='proc-body';
        head.addEventListener('click', () => { const col = wrap.classList.toggle('collapsed'); caret.textContent = col ? '▸' : '▾'; });
        wrap.appendChild(head); wrap.appendChild(body);
        messagesEl.appendChild(wrap);
        activeProcContainer = { wrap, body, statusEl: status, caret, n: 0, isConnected: true };
        return activeProcContainer;
      }
      function updateAgentStepLabel(steps, tools, running){
        const el = document.getElementById('agentStepLabel');
        if (!el) return;
        const s = Number(steps||0);
        const pCount = Number(tools||0);
        el.textContent = 'step ' + s + ' · ' + pCount + ' tools';
        el.title = 'Langkah: ' + s + ' | Proses/Tool: ' + pCount;
        el.classList.toggle('active', !!running || s>0 || pCount>0);
      }
      function setProcStatus(text) {
        try { const pc = ensureProcContainer(); if (pc && pc.statusEl) pc.statusEl.textContent = text || ''; } catch {}
      }
      function isProcessMeta(meta) {
        const m = String(meta||'').toLowerCase();
        return m.includes('rencana agent') || m.includes('agent tool') || m.includes('hasil tool') || m.includes('cek target') || m.includes('proses');
      }
      // Deteksi proses yang dilewati (skipped/guard) - tidak perlu ditampilkan
      function isSkippedProcess(meta, content) {
        const m = String(meta||'').toLowerCase();
        const c = String(content||'').toLowerCase();
        return m.includes('guard') || m.includes('dilewati') || m.includes('skipped') || 
               c.includes('dilewati') || c.includes('skipped');
      }
      // Mapping tool name ke deskripsi user-friendly (bahasa Indonesia)
      const TOOL_DESCRIPTIONS = {
        'list_dir': '📁 Memindai isi folder',
        'read_file': '📄 Membaca file',
        'write_file': '✏️ Menulis file baru',
        'append_file': '📝 Menambahkan isi ke file',
        'edit_file': '✏️ Mengedit isi file',
        'search_files': '🔎 Mencari file',
        'search_text': '🔎 Mencari teks dalam kode',
        'mkdir': '📁 Membuat folder',
        'delete_path': '🗑️ Menghapus file/folder',
        'move_path': '📦 Memindahkan file/folder',
        'copy_path': '📋 Menyalin file/folder',
        'run_python': '🐍 Menjalankan Python',
        'run_cmd': '⚙️ Menjalankan perintah CMD',
        'run_ps1': '⚙️ Menjalankan PowerShell',
        'desktop_automation': '🖱️ Automasi desktop',
        'browser_automation': '🌐 Automasi browser',
        'start_app': '🚀 Membuka aplikasi',
        'get_project_context': '📊 Memindai struktur project',
        'get_project_map': '🗺️ Membuat peta project',
        'repo_map': '🧭 Membuat repo map ringkas',
        'project_index': '🧭 Index project (scan/cache)',
        'list_symbols': '🔎 Scan simbol kode',
        'find_definition': '🧭 Cari definisi simbol',
        'find_references': '🔗 Cari referensi simbol',
        'validate_file': '✅ Validasi file',
        'format_file': '🧹 Format file',
        'run_task': '🧪 Menjalankan task (lint/test/build)',
        'verify_project': '✅ Verifikasi project (check/lint/test/build)',
        'shell_session_start': '🖥️ Mulai shell session',
        'shell_session_run': '🖥️ Jalankan command session',
        'shell_session_list': '🖥️ List shell session',
        'shell_session_close': '🖥️ Tutup shell session',
        'web_search': '🌐 Mencari di web',
        'fetch_url': '🌐 Membaca halaman web',
        'run_tests': '🧪 Menjalankan tes',
        'run_lint': '🔍 Menjalankan linter',
        'run_build': '🔨 Menjalankan build',
        'get_diagnostics': '🔍 Mengecek diagnostik',
        'make_pdf': '📕 Membuat laporan PDF',
        'make_docx': '📝 Membuat dokumen Word',
        'make_pptx': '📊 Membuat presentasi',
        'make_xlsx': '📊 Membuat spreadsheet Excel',
        'make_chart': '📈 Membuat grafik',
        'generate_image': '🎨 Membuat gambar',
        'git_status': '🔀 Mengecek status Git',
        'git_diff': '🔀 Melihat perubahan Git',
        'git_log': '🔀 Melihat riwayat commit Git',
        'git_branch': '🔀 Melihat branch Git',
        'git_checkout': '🔀 Beralih branch Git',
        'git_commit': '🔀 Commit perubahan Git',
        'git_add': '🔀 Stage file ke Git',
        'git_restore': '🔀 Restore file Git',
        'apply_patch': '🔧 Menerapkan patch kode',
        'patch_and_verify': '🩺 Patch + verifikasi',
        'create_plan': '📋 Membuat rencana kerja',
        'update_plan': '📋 Memperbarui rencana kerja',
        'get_plan': '📋 Melihat rencana kerja',
        'task_checkpoint': '📌 Menyimpan checkpoint tugas',
        'resume_task': '📌 Melanjutkan tugas',
        'system_info': '💻 Mengecek info sistem',
        'list_processes': '⚙️ Melihat proses berjalan',
        'kill_process': '⚙️ Menghentikan proses'
      };
      // Ekstrak nama tool dari meta string atau content JSON
      function extractToolName(meta, content) {
        const m = String(meta || '');
        const hasilMatch = m.match(/hasil tool(?:\s*#\d+)?\s*:\s*(\S+)/i);
        if (hasilMatch) return hasilMatch[1];
        try {
          const c = String(content || '');
          const jsonMatch = c.match(/```json\s*\n?([\s\S]*?)```/);
          if (jsonMatch) {
            const obj = JSON.parse(jsonMatch[1]);
            if (obj.tool) return obj.tool;
          }
        } catch {}
        return null;
      }
      // Generate deskripsi user-friendly dari meta + content
      function describeToolAction(meta, content) {
        const m = String(meta || '').toLowerCase();
        const toolName = extractToolName(meta, content);
        if (m.includes('rencana agent')) return '📋 Menyusun rencana kerja';
        if (m.includes('cek target')) return '🎯 Mengecek kelengkapan target';
        if (m.includes('cek verifikasi')) return '✅ Verifikasi perubahan kode';
        if (m.includes('guard')) return '🛡️ Tool call berulang dilewati';
        if (m.includes('agent tool')) {
          if (toolName && TOOL_DESCRIPTIONS[toolName]) return TOOL_DESCRIPTIONS[toolName];
          if (toolName) return '🔧 Menjalankan: ' + toolName;
          return '🔧 Menjalankan tool...';
        }
        if (m.includes('hasil tool')) {
          if (toolName && TOOL_DESCRIPTIONS[toolName]) return '✅ Selesai: ' + TOOL_DESCRIPTIONS[toolName].replace(/^[^\s]+\s/, '');
          if (toolName) return '✅ Hasil: ' + toolName;
          return '✅ Hasil tool diterima';
        }
        if (m.includes('proses')) {
          if (!toolName) return '⏳ Memproses...';
        }
        return meta || 'Proses';
      }
      function renderProcessItem(meta, content) {
        const pc = ensureProcContainer();
        pc.n += 1; if (pc.statusEl) pc.statusEl.textContent = String(pc.n) + ' langkah';
        const item = document.createElement('div'); item.className='proc-item';
        const head = document.createElement('div'); head.className='proc-item-head';
        const caret = document.createElement('span'); caret.className='proc-caret'; caret.textContent='▸';
        const desc = describeToolAction(meta, content);
        const t = document.createElement('span'); t.className='proc-item-title'; t.textContent = desc;
        head.appendChild(caret); head.appendChild(t);
        const body = document.createElement('div'); body.className='proc-item-body';
        const inner = document.createElement('div'); inner.className='content';
        renderMessageContent(inner, content);
        body.appendChild(inner);
        head.addEventListener('click', ()=>{ const open=item.classList.toggle('open'); caret.textContent = open ? '▾' : '▸'; });
        item.appendChild(head); item.appendChild(body);
        pc.body.appendChild(item);
        scrollToBottom();
        return { wrap: item, contentEl: inner, metaEl: null };
      }

      function renderMessage(role, content, meta) {
        if (role === 'assistant' && isProcessMeta(meta)) {
          // Jangan tampilkan proses yang dilewati (skipped/guard)
          if (isSkippedProcess(meta, content)) {
            return null;
          }
          return renderProcessItem(meta, content);
        }
        emptyState.style.display = 'none';
        const wrap = document.createElement('div');
        wrap.className = 'msg ' + (role === 'user' ? 'user' : 'assistant');

        const contentEl = document.createElement('div');

        // Add image preview for user messages with images
        if (role === 'user' && typeof content === 'string') {
          const imageMatches = content.match(/!\[.*?\]\((data:image\/[^;]+;base64,[A-Za-z0-9+/=]+)\)/g);
          if (imageMatches) {
            for (const match of imageMatches) {
              const urlMatch = match.match(/\((data:image\/[^;]+;base64,[A-Za-z0-9+/=]+)\)/);
              if (urlMatch && urlMatch[1]) {
                const imgContainer = document.createElement('div');
                imgContainer.className = 'user-image-preview';
                const img = document.createElement('img');
                img.src = urlMatch[1];
                img.alt = 'Uploaded image';
                imgContainer.appendChild(img);
                contentEl.appendChild(imgContainer);
              }
            }
          }
        }
        contentEl.className = 'content';
        renderMessageContent(contentEl, content);
        wrap.appendChild(contentEl);

        // Model label dipindah ke header (di bawah nama user)
        const metaEl = null;

        messagesEl.appendChild(wrap);
        scrollToBottom();
        return { wrap, contentEl, metaEl };
      }

      // Check if current model supports vision
      function getCurrentModelSupportsVision() {
        const currentModelValue = modelInput ? modelInput.value : '';
        if (!currentModelValue) return false;
        
        // Extract model ID from value (format: "modelId||providerName")
        const modelId = currentModelValue.split('||')[0].trim();
        
        // Check if model ID contains vision-capable keywords
        const visionKeywords = ['vision', 'gpt-4o', 'gpt-4-vision', 'claude-3', 'gemini', 'llava', 'qwen-vl', 'internvl'];
        const modelIdLower = modelId.toLowerCase();
        
        // Check against known vision models
        for (const keyword of visionKeywords) {
          if (modelIdLower.includes(keyword)) return true;
        }
        
        // Check if model is in the models list with supportsVision flag
        try {
          const statusData = window.__riaStatusData;
          if (statusData && Array.isArray(statusData.models)) {
            const modelInfo = statusData.models.find(m => {
              const mId = (m.value || m.id || '').split('||')[0].trim();
              return mId === modelId;
            });
            if (modelInfo && modelInfo.supportsVision === true) return true;
          }
        } catch (e) {}
        
        return false;
      }

      const sendBtnIdleHtml = sendBtn ? sendBtn.innerHTML : '';
      function setSending(state) {
        isSending = state;
        messageInput.disabled = state;
        attachBtn.disabled = state;
        sendBtn.disabled = false;
        sendBtn.style.opacity = '';
        sendBtn.title = state ? 'Hentikan' : 'Kirim';
        sendBtn.setAttribute('aria-label', state ? 'Hentikan' : 'Kirim');
        sendBtn.dataset.mode = state ? 'stop' : 'send';
        if (sendBtn) {
          sendBtn.innerHTML = state
            ? '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5"></rect></svg>'
            : sendBtnIdleHtml;
        }
        typingEl.classList.toggle('show', state);
        if (!state) {
          activeChatAbort = null;
        }
      }

      function getCustomModels() {
        try {
          const raw = JSON.parse(localStorage.getItem('ria_ai_custom_models') || '[]');
          if (!Array.isArray(raw)) return [];
          return raw.map(x => String(x || '').trim()).filter(Boolean);
        } catch { return []; }
      }
      function saveCustomModels(list) {
        const uniq = [];
        for (const m of (Array.isArray(list) ? list : [])) {
          const v = String(m || '').trim();
          if (v && !uniq.includes(v)) uniq.push(v);
        }
        localStorage.setItem('ria_ai_custom_models', JSON.stringify(uniq));
        return uniq;
      }
      function isCustomModel(id) {
        const v = String(id || '').trim();
        return getCustomModels().includes(v);
      }
      function setModelOptions(models, selected) {
        modelInput.innerHTML = '';
        const base = Array.isArray(models) && models.length ? models.slice() : [{ id: selected || defaultModel, label: selected || defaultModel }];
        const seen = new Set(base.map(m => String((m && (m.value || m.id)) || '')));
        for (const cm of getCustomModels()) {
          if (!seen.has(cm)) {
            base.push({ id: cm, label: cm + ' (custom)' });
            seen.add(cm);
          }
        }
        const list = base;
        for (const m of list) {
          const opt = document.createElement('option');
          opt.value = m.value || m.id;
          opt.textContent = m.label || m.id;
          modelInput.appendChild(opt);
        }
        const savedModelPref = localStorage.getItem('ria_ai_model') || '';
        const opts = Array.from(modelInput.options);
        const findMatch = (v) => {
          if (!v) return null;
          let m = opts.find(o => o.value === v); if (m) return m;
          const idPart = String(v).split('||')[0].trim();
          if (idPart) m = opts.find(o => o.value === idPart || o.value.startsWith(idPart + '||')); if (m) return m;
          return null;
        };
        const selMatch = findMatch(selected);
        if (selMatch) modelInput.value = selMatch.value;
        const savedMatch = findMatch(savedModelPref);
        if (savedMatch) modelInput.value = savedMatch.value;
        if (!modelInput.value && list[0]) modelInput.value = list[0].value || list[0].id;
        try { updateHeaderModel(); } catch {}
        try { updateModelManageHint(); } catch {}
      }
      function updateModelManageHint() {
        const hint = document.getElementById('modelManageHint');
        const delBtn = document.getElementById('deleteModelBtn');
        const cur = (modelInput && modelInput.value) ? modelInput.value : '';
        const custom = isCustomModel(cur);
        if (hint) hint.textContent = custom ? 'Model custom bisa dihapus.' : 'Model bawaan/config tidak dihapus dari sini.';
        if (delBtn) { delBtn.disabled = !custom; delBtn.style.opacity = custom ? '' : '0.55'; }
      }

      // Token lokal untuk endpoint sensitif (CSRF-hardening). Diisi dari /api/status.
      window.__RIA_LOCAL_TOKEN = window.__RIA_LOCAL_TOKEN || '';
      (function initRiaLocalTokenFetch(){
        if (window.__riaFetchPatched) return;
        window.__riaFetchPatched = true;
        const _origFetch = window.fetch.bind(window);
        window.fetch = function(input, init){
          try {
            const url = typeof input === 'string' ? input : (input && input.url) || '';
            const isApi = typeof url === 'string' && (url.startsWith('/api/') || url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost'));
            if (isApi && window.__RIA_LOCAL_TOKEN) {
              const next = Object.assign({}, init || {});
              const hdr = new Headers((init && init.headers) || (typeof input !== 'string' && input && input.headers) || undefined);
              if (!hdr.has('X-Ria-Token')) hdr.set('X-Ria-Token', String(window.__RIA_LOCAL_TOKEN));
              next.headers = hdr;
              return _origFetch(input, next);
            }
          } catch {}
          return _origFetch(input, init);
        };
      })();

      async function loadStatus() {
        setStatus('loading');
        try {
          const res = await fetch('/api/status', { cache: 'no-store' });
          const data = await res.json();
          window.__riaStatusData = data;
          if (data && data.localApiToken) window.__RIA_LOCAL_TOKEN = String(data.localApiToken);
          defaultModel = data.defaultModel || 'openrouter/auto';
          const savedModel = localStorage.getItem('ria_ai_model') || '';
          const selected = modelInput.value || savedModel || defaultModel;
          setModelOptions(data.models, selected);

          if (data.keyConfigured) {
            setStatus('ok');
          } else {
            setStatus('err');
            showError('API key tidak ditemukan. Pastikan file key ada di: ' + (data.keyPath || ''));
          }
          if (data.configError) {
            showError('Config error: ' + data.configError);
            setStatus('err');
          }
        } catch (err) {
          setModelOptions([], modelInput.value || defaultModel);
          setStatus('err');
        }
      }

      function makeId() {
        return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      }

      function renderAttachments() {
        attachmentsEl.innerHTML = '';
        attachmentsEl.classList.toggle('show', pendingAttachments.length > 0);
        for (const att of pendingAttachments) {
          const chip = document.createElement('div');
          chip.className = 'att-chip';

          if (att.type.startsWith('image/') && att.dataUrl) {
            const img = document.createElement('img');
            img.src = att.dataUrl;
            img.alt = att.name;
            chip.appendChild(img);
          } else {
            const icon = document.createElement('span');
            icon.textContent = 'FILE';
            icon.style.fontSize = '9px';
            icon.style.color = '#9aa0b5';
            chip.appendChild(icon);
          }

          const name = document.createElement('span');
          name.className = 'att-name';
          name.textContent = att.name;
          chip.appendChild(name);

          const remove = document.createElement('button');
          remove.type = 'button';
          remove.className = 'att-remove';
          remove.textContent = 'x';
          remove.title = 'Hapus';
          remove.addEventListener('click', function () {
            pendingAttachments = pendingAttachments.filter((x) => x.id !== att.id);
            renderAttachments();
          });
          chip.appendChild(remove);

          attachmentsEl.appendChild(chip);
        }
      }

      function readFileAsDataURL(file) {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(reader.error || new Error('Gagal membaca file'));
          reader.readAsDataURL(file);
        });
      }

      // === Kompresi gambar otomatis sebelum upload ===
      // Kompres gambar jika ukuran > threshold atau dimensi terlalu besar
      const IMAGE_COMPRESS_MAX_WIDTH = 1920;   // Max width setelah resize
      const IMAGE_COMPRESS_MAX_HEIGHT = 1920;  // Max height setelah resize
      const IMAGE_COMPRESS_QUALITY = 0.85;      // Kualitas JPEG (0-1)
      const IMAGE_COMPRESS_THRESHOLD = 500 * 1024; // 500KB - kompres jika lebih besar

      async function compressImage(file) {
        // Jika file sudah kecil, tidak perlu kompres
        if (file.size <= IMAGE_COMPRESS_THRESHOLD) {
          return { dataUrl: await readFileAsDataURL(file), compressed: false, originalSize: file.size, finalSize: file.size };
        }

        return new Promise((resolve, reject) => {
          const img = new Image();
          const objectUrl = URL.createObjectURL(file);

          img.onload = () => {
            URL.revokeObjectURL(objectUrl);

            // Hitung dimensi baru (maintain aspect ratio)
            let { width, height } = img;
            let resized = false;

            if (width > IMAGE_COMPRESS_MAX_WIDTH || height > IMAGE_COMPRESS_MAX_HEIGHT) {
              const ratio = Math.min(IMAGE_COMPRESS_MAX_WIDTH / width, IMAGE_COMPRESS_MAX_HEIGHT / height);
              width = Math.round(width * ratio);
              height = Math.round(height * ratio);
              resized = true;
            }

            // Buat canvas dan gambar
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');

            // Gunakan smoothing untuk kualitas lebih baik
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, width, height);

            // Tentukan format output
            const isPNG = file.type === 'image/png';
            const outputType = isPNG ? 'image/png' : 'image/jpeg';
            const quality = isPNG ? undefined : IMAGE_COMPRESS_QUALITY;

            canvas.toBlob((blob) => {
              if (!blob) {
                reject(new Error('Gagal mengompres gambar'));
                return;
              }

              // Jika hasil kompresi malah lebih besar, gunakan original
              if (blob.size >= file.size) {
                readFileAsDataURL(file).then(dataUrl => {
                  resolve({ dataUrl, compressed: false, originalSize: file.size, finalSize: file.size });
                }).catch(reject);
                return;
              }

              // Konversi blob ke dataUrl
              const reader = new FileReader();
              reader.onload = () => {
                resolve({
                  dataUrl: String(reader.result || ''),
                  compressed: true,
                  originalSize: file.size,
                  finalSize: blob.size,
                  resized
                });
              };
              reader.onerror = () => reject(reader.error || new Error('Gagal membaca hasil kompresi'));
              reader.readAsDataURL(blob);
            }, outputType, quality);
          };

          img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('Gagal memuat gambar untuk kompresi'));
          };

          img.src = objectUrl;
        });
      }

      // Helper: format ukuran file untuk notifikasi
      function formatFileSize(bytes) {
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
      }

      function readFileAsText(file) {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(reader.error || new Error('Gagal membaca file'));
          reader.readAsText(file);
        });
      }

      let pdfJsReady = null;
      async function ensurePdfJs() {
        if (window.pdfjsLib) return window.pdfjsLib;
        if (pdfJsReady) return pdfJsReady;
        pdfJsReady = new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
          script.onload = () => {
            try {
              window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
            } catch (_) {}
            resolve(window.pdfjsLib);
          };
          script.onerror = () => reject(new Error('Gagal memuat PDF reader'));
          document.head.appendChild(script);
        });
        return pdfJsReady;
      }

      function dataUrlToBase64(dataUrl) {
        const idx = String(dataUrl || '').indexOf(',');
        return idx >= 0 ? String(dataUrl).slice(idx + 1) : String(dataUrl || '');
      }

      async function extractPdfText(dataUrl, maxPages = 12) {
        const pdfjsLib = await ensurePdfJs();
        const base64 = dataUrlToBase64(dataUrl);
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
        const pages = Math.min(pdf.numPages, maxPages);
        let out = '';
        for (let p = 1; p <= pages; p++) {
          const page = await pdf.getPage(p);
          const content = await page.getTextContent();
          const strings = content.items.map((it) => it.str).filter(Boolean);
          out += strings.join(' ') + '\n';
          if (out.length > 20000) break;
        }
        if (pdf.numPages > pages) out += `\n[... ${pdf.numPages - pages} halaman lagi tidak diekstrak]`;
        return out.trim().slice(0, 20000);
      }

      async function addFiles(fileList) {
        const files = Array.from(fileList || []);
        for (const file of files) {
          if (file.size > 8 * 1024 * 1024) {
            showError('File terlalu besar (maks 8MB): ' + file.name);
            continue;
          }
          const isImage = file.type.startsWith('image/');
          const isAudio = file.type.startsWith('audio/');
          const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
          const isTextLike = file.type.startsWith('text/') || /\.(txt|md|json|csv|js|py|html|css|xml|log)$/i.test(file.name);
          try {
            if (isImage) {
              // Kompresi gambar otomatis
              const result = await compressImage(file);
              pendingAttachments.push({ 
                id: makeId(), 
                name: file.name, 
                type: file.type || 'image/*', 
                dataUrl: result.dataUrl,
                compressed: result.compressed,
                originalSize: result.originalSize,
                finalSize: result.finalSize
              });
              if (result.compressed) {
                console.log(`[Ria AI] Gambar dikompres: ${file.name} (${formatFileSize(result.originalSize)} → ${formatFileSize(result.finalSize)})`);
              }
            } else if (isAudio) {
              const dataUrl = await readFileAsDataURL(file);
              pendingAttachments.push({ id: makeId(), name: file.name, type: file.type || 'audio/mpeg', dataUrl });
            } else if (isPdf) {
              const dataUrl = await readFileAsDataURL(file);
              let extractedText = '';
              try {
                extractedText = await extractPdfText(dataUrl);
              } catch (e) {
                // Jika ekstraksi gagal, tetap kirim sebagai file attachment.
              }
              pendingAttachments.push({
                id: makeId(),
                name: file.name,
                type: 'application/pdf',
                dataUrl,
                text: extractedText || undefined,
              });
            } else if (isTextLike) {
              const text = await readFileAsText(file);
              pendingAttachments.push({ id: makeId(), name: file.name, type: file.type || 'text/plain', text: text.slice(0, 20000) });
            } else {
              const dataUrl = await readFileAsDataURL(file);
              pendingAttachments.push({ id: makeId(), name: file.name, type: file.type || 'application/octet-stream', dataUrl });
            }
          } catch (err) {
            showError('Gagal membaca file: ' + file.name);
          }
        }
        renderAttachments();

        // Check if uploading images and warn if model doesn't support vision
        const hasImages = Array.from(fileList || []).some(f => f.type.startsWith('image/'));
        if (hasImages && !getCurrentModelSupportsVision()) {
          const modelName = modelInput ? (modelInput.options[modelInput.selectedIndex]?.text || modelInput.value) : 'model ini';
          showError(`Peringatan: ${modelName} mungkin tidak mendukung analisis gambar. Gambar tetap akan dikirim tapi mungkin tidak diproses.`);
          setTimeout(() => showError(''), 5000);
        }
      }

      function buildUserContent(text) {
        if (pendingAttachments.length === 0) return text;

        const parts = [];
        const textParts = [];
        if (text) textParts.push(text);

        for (const att of pendingAttachments) {
          if (att.type.startsWith('image/') && att.dataUrl) {
            parts.push({ type: 'image_url', image_url: { url: att.dataUrl } });
          } else if (att.type.startsWith('audio/') && att.dataUrl) {
            // Format OpenRouter/OpenAI: input_audio.data = base64 mentah
            const format = (att.name.split('.').pop() || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp3';
            parts.push({ type: 'input_audio', input_audio: { data: dataUrlToBase64(att.dataUrl), format } });
            textParts.push('\n[Lampiran audio: ' + att.name + ']');
          } else if ((att.type === 'application/pdf' || /\.pdf$/i.test(att.name)) && att.dataUrl) {
            if (typeof att.text === 'string' && att.text.trim()) {
              // Lebih kompatibel: kirim teks hasil ekstraksi PDF.
              textParts.push('\n[Isi PDF: ' + att.name + ']\n' + att.text);
            } else {
              // Fallback: coba kirim sebagai file (dukungan tergantung model/provider).
              parts.push({ type: 'file', file: { filename: att.name, file_data: att.dataUrl } });
              textParts.push('\n[Lampiran PDF: ' + att.name + ']');
            }
          } else if (typeof att.text === 'string') {
            textParts.push('\n[File: ' + att.name + ']\n' + att.text);
          } else if (att.dataUrl) {
            textParts.push('\n[Lampiran: ' + att.name + ']');
          }
        }

        const finalText = textParts.join('\n').trim();
        if (parts.length === 0) return finalText;
        const content = [];
        if (finalText) content.push({ type: 'text', text: finalText });
        content.push(...parts);
        return content;
      }

      function buildDisplayText(text) {
        if (pendingAttachments.length === 0) return text;
        const names = pendingAttachments.map((a) => '[' + a.name + ']').join(' ');
        return (text ? text + '\n' : '') + names;
      }

      function makeChatId() {
        return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
      }

      function titleFromConversation() {
        const firstUser = conversation.find((m) => m && m.role === 'user');
        if (!firstUser) return 'Chat baru';
        let text = '';
        if (typeof firstUser.content === 'string') text = firstUser.content;
        else if (Array.isArray(firstUser.content)) {
          const t = firstUser.content.find((p) => p && p.type === 'text' && typeof p.text === 'string');
          text = t ? t.text : '';
          if (!text) text = '[Lampiran]';
        }
        text = String(text || '').replace(/\s+/g, ' ').trim();
        if (!text) return 'Chat baru';
        return text.length > 40 ? text.slice(0, 40) + '...' : text;
      }

      function renderMessagesFromConversation() {
        messagesEl.innerHTML = '';
        if (!conversation.length) {
          messagesEl.appendChild(emptyState);
          emptyState.style.display = 'block';
          return;
        }
        emptyState.style.display = 'none';
        for (const m of conversation) {
          if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue;
          let display = '';
          if (typeof m.content === 'string') display = m.content;
          else if (Array.isArray(m.content)) {
            const texts = [];
            const names = [];
            for (const p of m.content) {
              if (p && p.type === 'text' && typeof p.text === 'string') texts.push(p.text);
              if (p && p.type === 'image_url') names.push('[gambar]');
              if (p && p.type === 'input_audio') names.push('[audio]');
              if (p && p.type === 'file' && p.file && p.file.filename) names.push('[' + p.file.filename + ']');
            }
            display = texts.join('\n').trim();
            if (names.length && !display.includes('[')) display = (display ? display + '\n' : '') + names.join(' ');
          } else {
            display = String(m.content || '');
          }
          renderMessage(m.role, display, m.model ? ('Model: ' + m.model) : '');
        }
      }

      async function loadChatList() {
        try {
          const res = await fetch('/api/chats', { cache: 'no-store' });
          const data = await res.json();
          const items = Array.isArray(data.chats) ? data.chats : [];
          chatListEl.innerHTML = '';
          if (!items.length) {
            const empty = document.createElement('div');
            empty.className = 'chat-empty';
            empty.textContent = 'Belum ada chat.';
            chatListEl.appendChild(empty);
            return;
          }
          for (const item of items) {
            const row = document.createElement('div');
            row.className = 'chat-item' + (item.id === currentChatId ? ' active' : '');
            row.title = item.title || 'Chat baru';

            const title = document.createElement('div');
            title.className = 'chat-item-title';
            title.textContent = item.title || 'Chat baru';
            row.appendChild(title);

            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'chat-del';
            del.textContent = '×';
            del.title = 'Hapus chat';
            del.addEventListener('click', async function (e) {
              e.stopPropagation();
              await deleteChat(item.id);
            });
            row.appendChild(del);

            row.addEventListener('click', function () { loadChat(item.id); });
            chatListEl.appendChild(row);
          }
        } catch (err) {
          chatListEl.innerHTML = '<div class="chat-empty">Gagal memuat daftar chat.</div>';
        }
      }

      let _lastChatSaveAt = 0;
      let _chatSaveInFlight = null;
      async function saveCurrentChat(options) {
        const opts = options || {};
        if (!currentChatId) currentChatId = makeChatId();
        currentChatTitle = titleFromConversation();
        try { localStorage.setItem('ria_last_chat_id', currentChatId); } catch {}
        const doSave = async () => {
          try {
            await fetch('/api/chats', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                id: currentChatId,
                title: currentChatTitle,
                model: modelInput.value.trim() || defaultModel,
                messages: conversation,
              }),
            });
            _lastChatSaveAt = Date.now();
            try { await ensureTaskStateForChat(currentChatId); } catch {}
            if (opts.refreshList !== false) await loadChatList();
          } catch (err) {
            // simpan gagal (server mungkin mati) - abaikan agar chat tetap bisa dipakai
          }
        };
        // Hindari tumpuk request save paralel; tunggu yang berjalan lalu lakukan 1x save terakhir.
        if (_chatSaveInFlight) {
          try { await _chatSaveInFlight; } catch {}
          if (!opts.force) return;
        }
        _chatSaveInFlight = doSave();
        try { await _chatSaveInFlight; } finally { _chatSaveInFlight = null; }
      }
      async function saveCurrentChatThrottled(minMs) {
        const waitMs = Math.max(1000, Number(minMs || 5000) || 5000);
        if (Date.now() - _lastChatSaveAt < waitMs) return;
        await saveCurrentChat({ refreshList: false });
      }

      async function loadChat(id) {
        if (!id || isSending) return;
        try {
          const res = await fetch('/api/chats/' + encodeURIComponent(id), { cache: 'no-store' });
          const data = await res.json();
          if (!res.ok || !data.chat) throw new Error(data.error || 'Gagal memuat chat');
          currentChatId = data.chat.id;
          currentChatTitle = data.chat.title || 'Chat baru';
          try { localStorage.setItem('ria_last_chat_id', currentChatId); } catch {}
          conversation = Array.isArray(data.chat.messages) ? data.chat.messages : [];
          renderMessagesFromConversation();
          showError('');
          try { await ensureTaskStateForChat(currentChatId); } catch {}
          await loadChatList();
          closeSidebar();
        } catch (err) {
          showError('Gagal memuat chat: ' + (err.message || err));
        }
      }

      async function deleteChat(id) {
        if (!id) return;
        try {
          await fetch('/api/chats/' + encodeURIComponent(id), { method: 'DELETE' });
          if (id === currentChatId) {
            startNewChat(false);
          }
          await loadChatList();
        } catch (err) {
          showError('Gagal menghapus chat: ' + (err.message || err));
        }
      }

      function startNewChat(refreshList) {
        currentChatId = '';
        currentChatTitle = 'Chat baru';
        try { localStorage.removeItem('ria_last_chat_id'); } catch {}
        conversation = [];
        pendingAttachments = [];
        renderAttachments();
        messagesEl.innerHTML = '';
        messagesEl.appendChild(emptyState);
        emptyState.style.display = 'block';
        showError('');
        if (refreshList !== false) loadChatList();
        messageInput.focus();
      }

      const AGENT_SYSTEM_PROMPT = (window.RIA_AGENT_CONFIG && window.RIA_AGENT_CONFIG.systemPrompt) ? window.RIA_AGENT_CONFIG.systemPrompt : `Kamu adalah AI agent lokal di app Ria AI.

Aturan utama:
- Jawab bahasa yang sama dengan user, jelas dan akurat.
- DEFAULT: SELALU pakai plan + tool. TOOLS SELALU TERSEDIA. Jangan bilang "tanpa tool"/"mode tanpa tool"/minta pindah mode.
- Gunakan tool untuk verifikasi, ambil bukti, baca/tulis file, jalankan command/python, dan riset web bila relevan.
- Jangan mengulang tool call yang sama. Jika hasil sudah cukup, berhenti dan beri jawaban final.
- Jangan mengarang hasil tool/file/command.
- Semua permintaan diperlakukan penting; tetap efisien, tapi jangan lewati langkah verifikasi/tool yang dibutuhkan.`;

      function parseJsonObject(text) {
            const rawText = String(text || '').trim();
            if (!rawText) return null;
            const tryParse = (x) => { try { const o = JSON.parse(x); return (o && typeof o === 'object') ? o : null; } catch { return null; } };
            let obj = tryParse(rawText);
            if (obj) return obj;
            const m = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
            if (m) { obj = tryParse(m[1].trim()); if (obj) return obj; }
            const i = rawText.indexOf('{');
            const j = rawText.lastIndexOf('}');
            if (i !== -1 && j > i) { obj = tryParse(rawText.slice(i, j + 1)); if (obj) return obj; }
            return null;
          }

          function maybeAutoPreviewToolResult(name, args, result) {
            try {
              const p = String((result && (result.path || result.outputPath || result.file || result.savedTo)) || (args && (args.outputPath || args.path)) || '').trim();
              if (!p) return;
              const ext = (p.split('.').pop() || '').toLowerCase();
              const ok = ['svg','png','jpg','jpeg','gif','webp','bmp','pdf','html','htm','mp4','webm','mp3','wav','ogg'].includes(ext);
              if (!ok) return;
              const existsOk = !result || result.ok === true || result.success === true || result.path || result.outputPath || result.bytes;
              if (!existsOk || result.error) return;
              const previewUrl = '/api/file-preview?path=' + encodeURIComponent(p);
              const dlUrl = previewUrl + '&download=1';
              const base = p.split(/[\\/]/).pop() || 'file';
              const isImg = ['svg','png','jpg','jpeg','gif','webp','bmp'].includes(ext);
              const md = (isImg ? `![${base}](${previewUrl})\n\n` : `**File:** ${base}\n\n`) + `[Download ${base}](${dlUrl})\n\n` + '`' + p + '`';
              if (typeof renderMessage === 'function') renderMessage('assistant', md, 'Proses: preview file');
            } catch {}
          }

          function parseToolCall(text) {
            const raw0 = String(text || '').trim();
            // Normalisasi format DSML/token aneh (mis. <｜DSML｜ invoke ...>).
            const raw = raw0
              .replace(/[<＜]\s*[^A-Za-z0-9_\/\s>]{0,3}\s*DSML\s*[^A-Za-z0-9_\/\s>]{0,3}\s*/gi, '<')
              .replace(/[<＜]\s*\/\s*[^A-Za-z0-9_\/\s>]{0,3}\s*DSML\s*[^A-Za-z0-9_\/\s>]{0,3}\s*/gi, '</')
              .replace(/[^A-Za-z0-9_\/\s<]{0,3}\s*DSML\s*[^A-Za-z0-9_\/\s<]{0,3}\s*[>＞]/gi, '>')
              .replace(/[^A-Za-z0-9_\/\s<]{0,3}\s*DSML\s*[^A-Za-z0-9_\/\s<]{0,3}\s*/gi, '');

            const obj = parseJsonObject(raw);
            if (obj && typeof obj.tool === 'string') return { tool: obj.tool, args: (obj.args && typeof obj.args === 'object') ? obj.args : Object.fromEntries(Object.entries(obj).filter(([k])=>!['tool','args'].includes(k))) };
            if (obj && typeof obj.name === 'string' && (obj.arguments || obj.args || obj.parameters)) {
              const a = obj.arguments || obj.args || obj.parameters;
              return { tool: obj.name, args: (typeof a === 'string' ? (parseJsonObject(a) || {}) : (a || {})) };
            }
            // Fallback: "tool_name:" diikuti JSON args
            const namedJson = raw.match(/^\s*([a-zA-Z0-9_]+)\s*:\s*(\{[\s\S]*\})\s*$/);
            if (namedJson) {
              const maybeArgs = parseJsonObject(namedJson[2]);
              if (maybeArgs && typeof maybeArgs === 'object') return { tool: namedJson[1], args: maybeArgs };
            }

            // Fallback: beberapa model mengeluarkan format pseudo-XML/DSML, contoh:
            // <invoke name="web_search"><parameter name="query" ...>...</parameter></invoke>
            try {
              const invokeRe = /<\s*invoke\b[^>]*\bname\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\s*\/\s*invoke\s*>/i;
              const m = raw.match(invokeRe);
              if (m) {
                const tool = String(m[1] || '').trim();
                const body = m[2] || '';
                const args = {};
                const paramRe = /<\s*parameter\b[^>]*\bname\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\s*\/\s*parameter\s*>/gi;
                let pm;
                while ((pm = paramRe.exec(body)) !== null) {
                  const k = String(pm[1] || '').trim();
                  let v = String(pm[2] || '').trim();
                  // coba parse JSON literal bila ada
                  if ((v.startsWith('{') && v.endsWith('}')) || (v.startsWith('[') && v.endsWith(']')) || ((v.startsWith('"') && v.endsWith('"')))) {
                    try { v = JSON.parse(v); } catch {}
                  } else if (v === 'true') v = true;
                  else if (v === 'false') v = false;
                  else if (/^-?\d+(\.\d+)?$/.test(v)) v = Number(v);
                  if (k) args[k] = v;
                }
                if (tool) return { tool, args };
              }

              // Fallback longgar: tangkap invoke/parameter meski format aneh
              const toolName = (raw.match(/<\s*invoke\b[^>]*\bname\s*=\s*"([^"]+)"/i) || [,''])[1];
              if (toolName) {
                const args = {};
                const looseParamRe = /<\s*parameter\b[^>]*\bname\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)(?=<\s*\/\s*parameter\s*>|<\s*parameter\b|<\s*\/\s*invoke\s*>|$)/gi;
                let pm;
                while ((pm = looseParamRe.exec(raw)) !== null) {
                  const k = String(pm[1] || '').trim();
                  let v = String(pm[2] || '').trim();
                  if (!k) continue;
                  if ((v.startsWith('{') && v.endsWith('}')) || (v.startsWith('[') && v.endsWith(']')) || ((v.startsWith('"') && v.endsWith('"')))) {
                    try { v = JSON.parse(v); } catch {}
                  } else if (v === 'true') v = true;
                  else if (v === 'false') v = false;
                  else if (/^-?\d+(\.\d+)?$/.test(v)) v = Number(v);
                  args[k] = v;
                }
                return { tool: String(toolName).trim(), args };
              }
            } catch {}
            return null;
          }

          window.__riaAgentToolCtx = window.__riaAgentToolCtx || { groups:null, nativeTools:null, refresh:null };
          async function runAgentTool(name, args) {
            args = args || {};
            // Auto-aktifkan grup jika model memanggil tool yang ada di katalog tapi belum aktif.
            try {
              const _groups = getToolGroups();
              for (const [g,set] of Object.entries(_groups)) {
                if (set.has(name) && window.__riaAgentToolCtx.groups && !window.__riaAgentToolCtx.groups.has(g)) {
                  window.__riaAgentToolCtx.groups.add(g);
                  if (typeof window.__riaAgentToolCtx.refresh === 'function') window.__riaAgentToolCtx.refresh();
                  break;
                }
              }
            } catch {}
            if (name === 'list_tool_groups') {
              const groups = getToolGroups();
              const active = Array.from(window.__riaAgentToolCtx.groups || []);
              const all = getAllAgentTools().map(t=>t?.function?.name).filter(Boolean);
              const out = {};
              for (const [g,set] of Object.entries(groups)) out[g] = Array.from(set);
              return { ok:true, activeGroups: active, groups: out, totalTools: all.length, note:'Gunakan enable_tool_group untuk mengaktifkan schema grup tambahan.' };
            }
            if (name === 'enable_tool_group') {
              const g = String(args.group || '').trim().toLowerCase();
              const groups = getToolGroups();
              if (!groups[g]) return { ok:false, error:'Grup tidak dikenal.', availableGroups:Object.keys(groups) };
              if (window.__riaAgentToolCtx.groups) window.__riaAgentToolCtx.groups.add(g); else window.__riaAgentToolCtx.groups = new Set([g]);
              if (typeof window.__riaAgentToolCtx.refresh === 'function') window.__riaAgentToolCtx.refresh();
              const active = Array.from(window.__riaAgentToolCtx.groups || []);
              const selectedToolCount = Array.isArray(window.__riaAgentToolCtx.nativeTools) ? window.__riaAgentToolCtx.nativeTools.length : 0;
              return { ok:true, enabledGroup:g, activeGroups:active, selectedToolCount, note:'Grup diaktifkan. Schema tool grup ini tersedia untuk langkah berikutnya.' };
            }
            if (name === 'get_tool_result') {
              const id = String(args.id ?? args.toolCount ?? '').trim();
              const rt = (typeof window !== 'undefined' && window.__riaAgentRuntime) ? window.__riaAgentRuntime : null;
              if (rt && typeof rt.getFullResult === 'function') return rt.getFullResult(id, args.offset || 0, args.maxChars || 6000);
              const store = (typeof window !== 'undefined' && window.__riaAgentFullResults) ? window.__riaAgentFullResults : {};
              const order = (typeof window !== 'undefined' && Array.isArray(window.__riaAgentFullResultOrder)) ? window.__riaAgentFullResultOrder : [];
              if (!id) return { error: 'id hasil wajib diisi.', available_ids: order.slice(-20) };
              const raw = store[id];
              if (typeof raw !== 'string') return { error: 'Hasil tidak ditemukan / sudah tidak disimpan.', id, available_ids: order.slice(-20) };
              const start = Math.max(0, parseInt(args.offset || 0, 10) || 0);
              const maxChars = Math.min(12000, Math.max(500, parseInt(args.maxChars || 6000, 10) || 6000));
              const slice = raw.slice(start, start + maxChars);
              return { id, offset: start, maxChars, totalChars: raw.length, truncated: (start + slice.length) < raw.length, content: slice };
            }
            if (name === 'list_dir') {
              const p = String(args.path || '').trim() || 'D:\\ai\\workspace';
              const ok = await ensurePermission('file', 'List folder: ' + p);
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/list-dir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: p, limit: args.limit, offset: args.offset, cursor: args.cursor }) });
              return await res.json().catch(() => ({}));
            }
            if (name === 'file_info') {
              const p = String(args.path || '').trim();
              if (!p) return { error: 'Path wajib diisi.' };
              const res = await fetch('/api/file-info', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path: p }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'read_file') {
              const p = String(args.path || '').trim();
              const data = await readPcFile(p);
              if (!data) return { error: 'Izin ditolak / gagal.' };
              return data;
            }
            if (name === 'read_file_range') {
              const p = String(args.path || '').trim();
              if (!p) return { error: 'Path wajib diisi.' };
              const res = await fetch('/api/read-file-range', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path: p, startLine: args.startLine, endLine: args.endLine, maxChars: args.maxChars }) });
              const data = await res.json().catch(()=> ({}));
              if (data && data.error) return data;
              return data;
            }
            if (name === 'download_file') {
              const fileUrl = String(args.url || '').trim();
              const outPath = String(args.outputPath || args.path || '').trim() || ((window.__riaWorkspaceDir || 'D:\\ai\\workspace') + '\\download_' + Date.now());
              const ok = await ensurePermission('file', 'Download file:\nURL: ' + fileUrl + '\nKe: ' + outPath);
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/download-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: fileUrl, outputPath: outPath }) });
              return await res.json().catch(() => ({}));
            }
            if (name === 'render_image') {
              const inputPath = String(args.inputPath || args.path || '').trim();
              const outputPath = String(args.outputPath || '').trim();
              const ok = await ensurePermission('file', 'Render image:\nDari: ' + inputPath + '\nKe: ' + outputPath);
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/render-image', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ inputPath, outputPath, width: args.width, height: args.height, scale: args.scale }) });
              return await res.json().catch(() => ({}));
            }
            if (name === 'render_file') {
              const p = String(args.path || args.inputPath || '').trim();
              if (!p) return { error: 'Path wajib diisi.' };
              // Fallback aman: baca file sebagai teks/info (render khusus belum tersedia).
              const data = await readPcFile(p);
              if (!data) return { error: 'Izin ditolak / gagal.' };
              return { ok:true, note:'render_file fallback: isi file dibaca sebagai teks.', ...data };
            }
            if (name === 'write_file') {
              const p = String(args.path || '').trim();
              const content = String(args.content ?? '');
              const ok = await ensurePermission('file', 'Tulis file: ' + p);
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/write-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: p, content }) });
              const data = await res.json().catch(() => ({}));
              try { filePreview.textContent = 'Ditulis: ' + (data.path || p) + '\nBytes: ' + (data.bytes ?? ''); } catch {}
              return data;
            }
            if (name === 'edit_file') {
              const p = String(args.path || '').trim();
              const ok = await ensurePermission('file', 'Edit file: ' + p);
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/edit-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: p, oldText: String(args.oldText ?? ''), newText: String(args.newText ?? '') }) });
              return await res.json().catch(() => ({}));
            }
            if (name === 'search_files') {
              const p = String(args.path || '').trim() || 'D:\\ai\\workspace';
              const query = String(args.query || '').trim();
              const ok = await ensurePermission('file', 'Cari file di: ' + p + '\nQuery: ' + query);
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/search-files', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: p, query, limit: args.limit || 50, offset: args.offset, cursor: args.cursor, maxDepth: args.maxDepth, maxFiles: args.maxFiles, timeBudgetMs: args.timeBudgetMs }) });
              return await res.json().catch(() => ({}));
            }
            if (name === 'search_text') {
              const p = String(args.path || '').trim() || (window.__riaWorkspaceDir || 'D:\\ai\\workspace');
              const query = String(args.query || '').trim();
              const ok = await ensurePermission('file', 'Cari teks di: ' + p + '\nQuery: ' + query);
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/search-text', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: p, query, limit: args.limit || 50, offset: args.offset, cursor: args.cursor, fileGlob: args.fileGlob || '', timeBudgetMs: args.timeBudgetMs }) });
              return await res.json().catch(() => ({}));
            }
            if (name === 'run_python') {
              const code = String(args.code || '');
              const ok = await ensurePermission('python', 'Jalankan Python (agent).');
              if (!ok) return { error: 'Izin ditolak.' };
              try {
                const runInfo = await startProcessRun({ kind:'python', code, cwd: (window.__riaWorkspaceDir || 'D:\\ai\\workspace'), timeoutMs: Number(args.timeoutMs) || 300000 });
                try { pythonCodeInput.value = code; pythonOutput.textContent = 'Menjalankan...'; } catch {}
                openProcessTab(runInfo);
                const data = await waitForRun(runInfo.id);
                const snap = data || { error: 'Run tidak ditemukan.' };
                try { pythonCodeInput.value = code; pythonOutput.textContent = formatRunOutput(snap); } catch {}
                return snap;
              } catch (e) {
                return { error: e.message || String(e) };
              }
            }
            if (name === 'run_cmd') {
              const command = String(args.command || '');
              const cwd = String(args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const elevated = args.elevated === true;
              const ok = await ensurePermission('python', (elevated ? '[ADMIN/UAC] ' : '') + 'Jalankan command:\n' + command);
              if (!ok) return { error: 'Izin ditolak.' };
              try {
                const runInfo = await startProcessRun({ kind:'cmd', command, cwd, elevated });
                openProcessTab(runInfo);
                const data = await waitForRun(runInfo.id);
                return data || { error: 'Run tidak ditemukan.' };
              } catch (e) {
                return { error: e.message || String(e) };
              }
            }
            if (name === 'run_ps1') {
              const script = String(args.script || args.command || '');
              const cwd = String(args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const elevated = args.elevated === true;
              const ok = await ensurePermission('python', (elevated ? '[ADMIN/UAC] ' : '') + 'Jalankan PowerShell:\n' + script.slice(0,200));
              if (!ok) return { error: 'Izin ditolak.' };
              try {
                const runInfo = await startProcessRun({ kind:'ps1', script, cwd, elevated });
                openProcessTab(runInfo);
                const data = await waitForRun(runInfo.id);
                return data || { error: 'Run tidak ditemukan.' };
              } catch (e) {
                return { error: e.message || String(e) };
              }
            }
            if (name === 'git_status') {
              const cwd = String(args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const res = await fetch('/api/git/status', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ cwd }) });
              return await res.json().catch(()=>({}));
            }
            if (name === 'git_diff') {
              const cwd = String(args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const res = await fetch('/api/git/diff', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ cwd, staged: !!args.staged, path: args.path || '' }) });
              return await res.json().catch(()=>({}));
            }
            if (name === 'git_log') {
              const cwd = String(args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const res = await fetch('/api/git/log', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ cwd, maxCount: args.maxCount || 20 }) });
              return await res.json().catch(()=>({}));
            }
            if (name === 'git_branch') {
              const cwd = String(args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const res = await fetch('/api/git/branch', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ cwd }) });
              return await res.json().catch(()=>({}));
            }
            if (name === 'git_checkout') {
              const cwd = String(args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const ok = await ensurePermission('python', 'Git checkout/switch branch: ' + String(args.branch||''));
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/git/checkout', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ cwd, branch: args.branch, create: !!args.create }) });
              return await res.json().catch(()=>({}));
            }
            if (name === 'git_restore') {
              const cwd = String(args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const ok = await ensurePermission('python', 'Git restore path: ' + String(args.path||''));
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/git/restore', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ cwd, path: args.path, staged: !!args.staged }) });
              return await res.json().catch(()=>({}));
            }
            if (name === 'git_commit') {
              const cwd = String(args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const ok = await ensurePermission('python', 'Git commit: ' + String(args.message||''));
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/git/commit', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ cwd, message: args.message, addAll: !!args.addAll }) });
              return await res.json().catch(()=>({}));
            }
            if (name === 'git_add') {
              const cwd = String(args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const ok = await ensurePermission('python', 'Git add: ' + JSON.stringify(args.paths||[]));
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/git/add', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ cwd, paths: args.paths || [] }) });
              return await res.json().catch(()=>({}));
            }
            if (name === 'apply_patch') {
              const cwd = String(args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const isCheck = !!args.check;
              const patchText = String(args.patch||'');
              if (!isCheck) {
                // dry-run preview first
                const previewRes = await fetch('/api/git/apply-patch', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ cwd, patch: patchText, check: true }) });
                const preview = await previewRes.json().catch(()=>({}));
                const previewMsg = (preview && preview.ok) ? 'Dry-run OK. Patch bisa diterapkan.' : ('Dry-run gagal:\n' + JSON.stringify(preview).slice(0,1000));
                const ok = await ensurePermission('python', 'Apply patch (ubah file) di: ' + cwd + '\n\nPreview:\n' + previewMsg);
                if (!ok) return { error: 'Izin ditolak.', preview };
              }
              const res = await fetch('/api/git/apply-patch', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ cwd, patch: patchText, check: isCheck }) });
              return await res.json().catch(()=>({}));
            }
            if (name === 'patch_and_verify') {
              const cwd = String(args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const patchText = String(args.patch || '');
              const kinds = Array.isArray(args.kinds) ? args.kinds : undefined;
              const previewRes = await fetch('/api/git/apply-patch', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ cwd, patch: patchText, check: true }) });
              const preview = await previewRes.json().catch(()=>({}));
              if (!preview || preview.ok === false) {
                return { ok:false, stage:'dry_run', preview, error: 'Dry-run patch gagal. Perbaiki patch dulu.' };
              }
              const ok = await ensurePermission('python', 'Apply patch lalu verifikasi di: ' + cwd + '\n\nDry-run OK. Lanjut apply + verify?');
              if (!ok) return { ok:false, stage:'permission', preview, error:'Izin ditolak.' };
              const applied = await (await fetch('/api/git/apply-patch', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ cwd, patch: patchText, check: false }) })).json().catch(()=>({}));
              if (!applied || applied.ok === false) {
                return { ok:false, stage:'apply', preview, applied, error: 'Patch gagal diterapkan.' };
              }
              const diff = await (await fetch('/api/git/diff', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ cwd }) })).json().catch(()=>({}));
              const verify = await (await fetch('/api/dev/verify', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ cwd, kinds, timeoutMs: args.timeoutMs || 120000, stopOnFail: !!args.stopOnFail }) })).json().catch(()=>({}));
              return {
                ok: !!(verify && verify.ok),
                stage: (verify && verify.ok) ? 'verified' : 'verify_failed',
                preview: { ok: !!preview.ok },
                applied: { ok: !!applied.ok },
                diff: { ok: !!diff.ok, summary: String(diff.stdout || diff.diff || '').slice(0, 4000) },
                verify
              };
            }
            if (name === 'run_tests' || name === 'run_lint' || name === 'run_build' || name === 'get_diagnostics') {
              const command = String(args.command || '');
              const cwd = String(args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const ok = await ensurePermission('python', (name + ': ' + command).slice(0, 300));
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/checks/run', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ kind: name, command, cwd, timeoutMs: args.timeoutMs || 120000 }) });
              return await res.json().catch(()=>({}));
            }
            if (name === 'create_plan' || name === 'update_plan') {
              const chatId = currentChatId || '';
              if (!chatId) return { error: 'Belum ada chat aktif. Kirim pesan dulu agar chat tersimpan.' };
              const plan = { goal: args.goal || '', steps: Array.isArray(args.steps)?args.steps:[], status: args.status || (name==='create_plan'?'active':'updated'), notes: args.notes || '' };
              const res = await fetch('/api/task/plan/set', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ chatId, plan }) });
              return await res.json().catch(()=>({}));
            }
            if (name === 'get_plan' || name === 'resume_task') {
              const chatId = currentChatId || '';
              if (!chatId) return { error: 'Belum ada chat aktif.' };
              const res = await fetch('/api/task/resume?chatId=' + encodeURIComponent(chatId));
              return await res.json().catch(()=>({}));
            }
            if (name === 'task_checkpoint') {
              const chatId = currentChatId || '';
              if (!chatId) return { error: 'Belum ada chat aktif.' };
              const checkpoint = { summary: args.summary || '', done: Array.isArray(args.done)?args.done:[], next: Array.isArray(args.next)?args.next:[], files: Array.isArray(args.files)?args.files:[] };
              const res = await fetch('/api/task/checkpoint', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ chatId, checkpoint }) });
              return await res.json().catch(()=>({}));
            }
            if (name === 'make_docx') {
              const ok = await ensurePermission('python', 'Buat DOCX: ' + String(args.outputPath||''));
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/make-docx', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ title: args.title, content: args.content, outputPath: args.outputPath }) });
              return await res.json().catch(()=>({}));
            }
            if (name === 'make_pptx') {
              const ok = await ensurePermission('python', 'Buat PPTX: ' + String(args.outputPath||''));
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/make-pptx', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ title: args.title, slides: args.slides, outputPath: args.outputPath }) });
              return await res.json().catch(()=>({}));
            }
            if (name === 'make_chart') {
              const ok = await ensurePermission('python', 'Buat chart: ' + String(args.outputPath||''));
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/make-chart', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ type: args.type, title: args.title, labels: args.labels, values: args.values, series: args.series, outputPath: args.outputPath, xlabel: args.xlabel, ylabel: args.ylabel }) });
              return await res.json().catch(()=>({}));
            }

            if (name === 'make_xlsx') {
              const ok = await ensurePermission('python', 'Buat Excel/XLSX: ' + String(args.outputPath||''));
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/make-xlsx', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ title: args.title, sheets: args.sheets, outputPath: args.outputPath }) });
              return await res.json().catch(()=>({}));
            }
            if (name === 'generate_image') {
              const ok = await ensurePermission('file', 'Generate image: ' + String(args.prompt||'').slice(0,120));
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/generate-image', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ prompt: args.prompt, outputPath: args.outputPath, size: args.size, model: args.model, chatModel: (typeof getModel === 'function' ? getModel() : '') }) });
              const data = await res.json().catch(()=> ({}));
              try {
                if (data && data.path) {
                  addWebSearch(`Gambar dibuat:\n${data.path}\nPrompt: ${String(args.prompt||'')}`);
                  openFileTab(data.path);
                }
              } catch {}
              return data;
            }
            if (name === 'build_proposal_bundle') {
              const ok = await ensurePermission('python', 'Buat proposal bundle di: ' + String(args.outputDir||'(default workspace)'));
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/build-proposal', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(args) });
              return await res.json().catch(()=>({}));
            }
            if (name === 'fetch_url') {
              const url = String(args.url || '');
              const res = await fetch('/api/fetch-url', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
              return await res.json().catch(() => ({}));
            }
            if (name === 'web_search') {
              const query = String(args.query || '');
              const res = await fetch('/api/web-search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
              const data = await res.json().catch(() => ({}));
              try {
                if (data && Array.isArray(data.results)) {
                  const lines = ['Hasil web search (agent):', 'Query: ' + query, ''];
                  data.results.forEach((r, i) => { lines.push('[' + (i+1) + '] ' + (r.title || '')); if (r.url) lines.push(r.url); if (r.snippet) lines.push(r.snippet); lines.push(''); });
                  setLinkifiedText(webPreview, lines.join('\n'));
                  openRightPanel();
                  document.querySelectorAll('.rtab').forEach(b=>b.classList.toggle('active', b.getAttribute('data-rtab')==='web'));
                  document.querySelectorAll('.rtab-pane').forEach(p=>p.classList.toggle('active', p.id==='rtab-web'));
                }
              } catch {}
              return data;
            }
            if (name === 'make_pdf') {
              const title = String(args.title || 'Laporan');
              const content = String(args.content || '');
              const contentPath = String(args.contentPath || args.content_path || args.inputPath || '');
              const outputPath = String(args.outputPath || 'D:\\ai\\workspace\\laporan.pdf');
              const ok = await ensurePermission('file', 'Buat PDF: ' + outputPath);
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/make-pdf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, content, contentPath, outputPath }) });
              const data = await res.json().catch(() => ({}));
              try { if (data && data.path) { filePreview.textContent = 'PDF dibuat: ' + data.path + ' (' + (data.bytes||0) + ' bytes)'; } } catch {}
              return data;
            }
            if (name === 'run_ps1') {
              const script = String(args.script || '');
              const cwd = String(args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const elevated = args.elevated === true;
              const ok = await ensurePermission('python', (elevated ? '[ADMIN/UAC] ' : '') + 'Jalankan PowerShell script:\n' + script.slice(0,200));
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/run-ps1', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ script, scriptPath: args.scriptPath || '', cwd, timeoutMs: args.timeoutMs || 30000, elevated }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'start_app') {
              const command = String(args.command || '');
              const ok = await ensurePermission('python', 'Jalankan aplikasi/proses:\n' + command + ' ' + ((args.args||[]).join(' ')));
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/start-app', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ command, args: Array.isArray(args.args)?args.args:[], cwd: args.cwd || '', shell: !!args.shell }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'desktop_automation') {
              const a = args || {};
              const detail = `Desktop automation: ${String(a.action||'')}` + (a.x!=null?` x=${a.x}`:'') + (a.y!=null?` y=${a.y}`:'') + (a.text?` text=${String(a.text).slice(0,80)}`:'') + (a.keys?` keys=${JSON.stringify(a.keys)}`:'') + (a.title?` title=${String(a.title).slice(0,80)}`:'');
              const ok = await ensurePermission('automation', detail);
              if (!ok) return { error: 'Izin ditolak oleh user.' };
              const res = await fetch('/api/automation/desktop', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(a) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'browser_automation') {
              const a = args || {};
              const detail = `Browser automation: ${String(a.action||'')}` + (a.url?` url=${String(a.url).slice(0,120)}`:'') + (a.selector?` selector=${String(a.selector).slice(0,120)}`:'') + (a.text?` text=${String(a.text).slice(0,80)}`:'');
              const ok = await ensurePermission('automation', detail);
              if (!ok) return { error: 'Izin ditolak oleh user.' };
              const res = await fetch('/api/automation/browser', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(a) });
              const data = await res.json().catch(()=> ({}));
              // tampilkan ke panel Browser Internal (jangan buka Chrome eksternal)
              try {
                if (data && data.ok !== false) {
                  let tab = wsTabs.find(x => x.type === 'web');
                  if (!tab) tab = createWsTab({ type:'web', title:'Browser', address: (data.url || a.url || getLastBrowserUrl() || 'https://www.google.com'), transient:false, pinned:false }, false);
                  tab.type = 'web';
                  if (data.url) tab.address = data.url;
                  else if (a.url && (a.action === 'goto' || a.action === 'launch')) tab.address = a.url;
                  if (data.title) tab.title = String(data.title).slice(0, 28);
                  if (data.path && a.action === 'screenshot') { tab.screenshotPath = data.path; tab.screenshotAt = Date.now(); }
                  activeWsTabId = tab.id;
                  openRightPanel();
                  renderWsTabs(); renderWsContent();
                  // untuk aksi yang mengubah tampilan, ambil screenshot agar panel ikut update
                  if (!tab._shotPending && ['launch','goto','click','fill','type','press','scroll','connect_cdp'].includes(String(a.action||''))) {
                    tab._shotPending = true;
                    setTimeout(async () => {
                      try {
                        const shot = await browserApi('screenshot', { fullPage: false });
                        if (shot && shot.path) { tab.screenshotPath = shot.path; tab.screenshotAt = Date.now(); if (shot.url) tab.address = shot.url; }
                      } catch {}
                      tab._shotPending = false;
                      if (activeWsTabId === tab.id) { renderWsTabs(); renderWsContent(); }
                    }, 500);
                  }
                }
              } catch {}
              return data;
            }
            if (name === 'list_symbols') {
              const p = String(args.path || args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const res = await fetch('/api/dev/symbols', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path:p, query: args.query||'', maxFiles: args.maxFiles||200, maxResults: args.maxResults||200 }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'find_definition') {
              const p = String(args.path || args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const res = await fetch('/api/dev/definition', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path:p, symbol: args.symbol || args.name || args.query || '', maxFiles: args.maxFiles||250, maxResults: args.maxResults||100 }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'find_references') {
              const p = String(args.path || args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const res = await fetch('/api/dev/references', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path:p, symbol: args.symbol || args.name || args.query || '', maxFiles: args.maxFiles||250, maxResults: args.maxResults||200 }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'validate_file') {
              const p = String(args.path || '').trim();
              const res = await fetch('/api/dev/validate', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path:p }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'format_file') {
              const p = String(args.path || '').trim();
              const ok = await ensurePermission('file', 'Format file: ' + p);
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/dev/format', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path:p, write: args.write !== false }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'get_project_map') {
              const p = String(args.path || args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const res = await fetch('/api/dev/project-map', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path:p, maxDepth: args.maxDepth || 4, maxEntries: args.maxEntries || 400, timeBudgetMs: args.timeBudgetMs }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'project_index') {
              const p = String(args.path || args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const action = String(args.action || 'get').toLowerCase();
              if (action === 'build' || action === 'refresh' || action === 'rebuild') {
                const res = await fetch('/api/project-index', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path:p, maxFiles: args.maxFiles, maxDepth: args.maxDepth, timeBudgetMs: args.timeBudgetMs, incremental: args.incremental }) });
                return await res.json().catch(()=> ({}));
              }
              const q = new URLSearchParams({ path: p });
              if (args.query) q.set('q', String(args.query));
              if (args.ext) q.set('ext', String(args.ext));
              if (args.limit) q.set('limit', String(args.limit));
              if (args.offset) q.set('offset', String(args.offset));
              const res = await fetch('/api/project-index?' + q.toString());
              return await res.json().catch(()=> ({}));
            }
            if (name === 'repo_map') {
              const p = String(args.path || args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const res = await fetch('/api/repo-map', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path:p, maxFiles: args.maxFiles, maxDepth: args.maxDepth, timeBudgetMs: args.timeBudgetMs }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'run_task') {
              const cwd = String(args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const command = String(args.command || '');
              const kind = String(args.kind || args.task || 'custom');
              const ok = await ensurePermission('python', 'Run task (' + kind + '): ' + (command || '(auto-detect)') + '\nCWD: ' + cwd);
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/dev/run-task', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ kind, command, cwd, timeoutMs: args.timeoutMs || 120000 }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'verify_project') {
              const cwd = String(args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const kinds = Array.isArray(args.kinds) ? args.kinds : undefined;
              const ok = await ensurePermission('python', 'Verifikasi project (' + (kinds ? kinds.join(',') : 'check,lint,test,build') + ')\nCWD: ' + cwd);
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/dev/verify', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ cwd, kinds, timeoutMs: args.timeoutMs || 120000, stopOnFail: !!args.stopOnFail }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'shell_session_start') {
              const cwd = String(args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const ok = await ensurePermission('python', 'Mulai shell session di: ' + cwd);
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/dev/shell/start', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ cwd }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'shell_session_run') {
              const command = String(args.command || '');
              const ok = await ensurePermission('python', 'Shell session command:\n' + command.slice(0,300));
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/dev/shell/run', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ sessionId: args.sessionId || args.id, command, timeoutMs: args.timeoutMs || 120000 }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'shell_session_list') {
              const res = await fetch('/api/dev/shell/list');
              return await res.json().catch(()=> ({}));
            }
            if (name === 'shell_session_close') {
              const res = await fetch('/api/dev/shell/close', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ sessionId: args.sessionId || args.id }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'get_project_context') {
              const cwd = String(args.cwd || (window.__riaWorkspaceDir || 'D:\\ai\\workspace'));
              const res = await fetch('/api/project-context', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ cwd, maxFiles: args.maxFiles || 120, maxDepth: args.maxDepth || 3, timeBudgetMs: args.timeBudgetMs }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'system_info') {
              const res = await fetch('/api/system-info');
              return await res.json().catch(()=> ({}));
            }
            if (name === 'list_processes') {
              const res = await fetch('/api/list-processes', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ filter: String(args.filter||'') }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'kill_process') {
              const pid = Number(args.pid);
              const ok = await ensurePermission('python', 'Hentikan proses PID: ' + pid);
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/kill-process', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ pid, force: args.force !== false }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'mkdir') {
              const p = String(args.path || '').trim();
              const ok = await ensurePermission('file', 'Buat folder: ' + p);
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/mkdir', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path: p }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'delete_path') {
              const p = String(args.path || '').trim();
              const ok = await ensurePermission('file', 'Hapus path: ' + p + (args.recursive ? ' (recursive)' : ''));
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/delete-path', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path: p, recursive: !!args.recursive }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'move_path') {
              const from = String(args.from || '').trim();
              const to = String(args.to || '').trim();
              const ok = await ensurePermission('file', 'Pindahkan: ' + from + ' -> ' + to);
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/move-path', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ from, to }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'copy_path') {
              const from = String(args.from || '').trim();
              const to = String(args.to || '').trim();
              const ok = await ensurePermission('file', 'Salin: ' + from + ' -> ' + to);
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/copy-path', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ from, to, recursive: args.recursive !== false }) });
              return await res.json().catch(()=> ({}));
            }
            if (name === 'append_file') {
              const p = String(args.path || '').trim();
              const content = String(args.content ?? '');
              const ok = await ensurePermission('file', 'Append file: ' + p);
              if (!ok) return { error: 'Izin ditolak.' };
              const res = await fetch('/api/append-file', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path: p, content }) });
              return await res.json().catch(()=> ({}));
            }
            // Alias ringan untuk nama tool yang sering salah
            const alias = {
              read_file_lines: 'read_file_range',
              read_range: 'read_file_range',
              list_files: 'list_dir',
              ls: 'list_dir',
              search: 'search_text',
              grep: 'search_text',
              run_command: 'run_cmd',
              run_shell: 'run_cmd',
              cmd: 'run_cmd',
              powershell: 'run_ps1',
              python: 'run_python',
              write: 'write_file',
              read: 'read_file',
              open_file: 'read_file'
            };
            const mapped = alias[String(name || '').trim()];
            if (mapped && typeof mapped === 'string') {
              return { error: 'Tool tidak dikenal: ' + name, suggestion: `Gunakan tool '${mapped}' (alias).`, alias: mapped };
            }
            return { error: 'Tool tidak dikenal: ' + name, hint: 'Gunakan nama tool yang tersedia (contoh: read_file, read_file_range, list_dir, search_text, run_cmd, run_python, task_checkpoint, update_plan).' };
          }

          function getAllAgentTools(){
            return (window.RIA_AGENT_CONFIG && Array.isArray(window.RIA_AGENT_CONFIG.tools)) ? window.RIA_AGENT_CONFIG.tools : [];
          }
          function getToolGroups(){
            return {
              core: new Set(['list_dir','file_info','read_file','read_file_range','write_file','append_file','edit_file','mkdir','move_path','copy_path','delete_path','search_files','search_text','run_cmd','run_python','run_task','get_tool_result','create_plan','update_plan','get_plan','task_checkpoint','resume_task','get_project_context','get_project_map']),
              web: new Set(['fetch_url','web_search','browser_automation']),
              desktop: new Set(['desktop_automation','start_app','system_info','list_processes','kill_process']),
              git: new Set(['git_status','git_diff','git_log','git_branch','git_add','git_commit','git_checkout','git_restore']),
              docs: new Set(['render_file','render_image','make_pdf','make_docx','make_pptx','make_chart','make_xlsx','download_file','generate_image','build_proposal_bundle']),
              coding: new Set(['repo_map','project_index','list_symbols','find_definition','find_references','validate_file','format_file','apply_patch','patch_and_verify','verify_project','run_tests','run_lint','run_build','get_diagnostics','shell_session_start','shell_session_run','shell_session_list','shell_session_close'])
            };
          }
          function detectToolGroups(text, mode){
            const t = String(text||'').toLowerCase();
            const active = new Set(['core']);
            const add = (g)=>active.add(g);
            if (/(https?:\/\/|www\.|web|browser|url|link|cari di internet|search online|scrap|situs)/i.test(t)) add('web');
            if (/(desktop|klik|mouse|keyboard|window app|aplikasi desktop|otomasi desktop|screenshot layar)/i.test(t)) add('desktop');
            if (/\bgit\b|commit|branch|diff|repo\b|pull request|merge/.test(t)) add('git');
            if (/(pdf|docx|pptx|xlsx|excel|word|powerpoint|chart|grafik|gambar|image|dokumen|proposal)/i.test(t)) add('docs');
            if (/(bug|error|fix|coding|code|refactor|lint|test|build|compile|typescript|javascript|python|fungsi|class|symbol|patch|project|scan app|audit)/i.test(t)) add('coding');
            if ((mode||'').toLowerCase()==='kompleks') { add('coding'); }
            return active;
          }
          function buildToolCatalogText(allTools){
            const groups = getToolGroups();
            const byName = new Map();
            allTools.forEach(t=>{ const fn=t&&t.function; if(fn&&fn.name) byName.set(fn.name, fn.description||''); });
            const lines = [];
            lines.push('KATALOG TOOL RIA AI (semua tool tersedia; schema penuh mungkin dikirim bertahap untuk hemat token):');
            for (const [g, names] of Object.entries(groups)){
              const arr = Array.from(names).filter(n=>byName.has(n));
              if (!arr.length) continue;
              lines.push(`- [${g}] ${arr.join(', ')}`);
            }
            // any uncategorized
            const known = new Set(Object.values(groups).flatMap(s=>Array.from(s)));
            const other = allTools.map(t=>t?.function?.name).filter(n=>n && !known.has(n));
            if (other.length) lines.push(`- [other] ${other.join(', ')}`);
            lines.push('Jika butuh tool yang belum ada schema-nya di langkah ini, tetap sebutkan nama tool yang tepat; sistem bisa mengaktifkan grupnya. Untuk lihat grup: gunakan tool list_tool_groups. Untuk mengaktifkan grup: enable_tool_group.');
            return lines.join('\n');
          }
          function selectToolsForPrompt(userText, mode, enabledGroups){
            const all = getAllAgentTools();
            const groups = getToolGroups();
            const active = new Set(enabledGroups && enabledGroups.size ? Array.from(enabledGroups) : Array.from(detectToolGroups(userText, mode)));
            active.add('core');
            const names = new Set();
            for (const g of active){ const set = groups[g]; if(set) set.forEach(n=>names.add(n)); }
            const selected = all.filter(t => names.has(t?.function?.name));
            // always include meta tools
            const meta = [
              {type:'function',function:{name:'list_tool_groups',description:'Lihat grup tool yang tersedia/aktif dan daftar nama tool per grup.',parameters:{type:'object',properties:{},additionalProperties:false}}},
              {type:'function',function:{name:'enable_tool_group',description:'Aktifkan grup tool tambahan agar schema-nya tersedia di langkah berikutnya.',parameters:{type:'object',properties:{group:{type:'string',description:'Nama grup: core, web, desktop, git, docs, coding'}},required:['group'],additionalProperties:false}}}
            ];
            const have = new Set(selected.map(t=>t?.function?.name));
            meta.forEach(m=>{ if(!have.has(m.function.name)) selected.push(m); });
            return { tools: selected, activeGroups: active, allCount: all.length, selectedCount: selected.length };
          }

          async function buildAgentPlan(model, userText) {
            const planPrompt = `Buat rencana kerja eksekusi dalam JSON saja (tanpa markdown).
Schema:
{
      "goal":"tujuan akhir",
      "question":"pertanyaan/persoalan user",
      "analysis":"analisis singkat masalah",
      "steps":[{"id":1,"action":"...","tool_hint":"(opsional nama tool/none)","done_when":"..."}],
      "required_data":["..."],
      "targets":["..."],
      "done_criteria":["..."]
}
Aturan:
- Isi spesifik sesuai permintaan user, bahasa Indonesia.
- Gunakan konteks percakapan sebelumnya jika permintaan merujuk ke pesan sebelumnya.
- Plan harus bisa dieksekusi langkah demi langkah oleh agent.
- Selalu buat plan singkat (minimal 2-3 langkah) untuk semua permintaan.
- Jangan menambah field lain.
- tool_hint isi nama tool yang tersedia di app ini (atau "none"). Jangan mengarang nama tool.`;
            const recentCtx = conversation.filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string').slice(-6).map(m => ({role:m.role, content:String(m.content).slice(0,1500)}));
            const _planSel = selectToolsForPrompt(userText, tokenMode, detectToolGroups(userText, tokenMode));
            const _allTools = _planSel.tools;
            const res = await fetch('/api/chat', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ model, temperature: 0.1, messages: [{role:'system',content:'Kamu perencana tugas. Balas JSON valid saja. Gunakan konteks percakapan. Gunakan nama tool yang tersedia di app. Jangan menambah teks di luar JSON.\n\n'+buildToolCatalogText(getAllAgentTools())}, ...recentCtx, {role:'user',content: planPrompt + "\n\nPermintaan user:\n" + userText}], stream:false, mode: tokenMode, tools: _allTools, tool_choice: 'auto' })
            });
            const data = await res.json().catch(()=>({}));
            const raw = (data && typeof data.reply === 'string') ? data.reply.trim() : '';
            const obj = parseJsonObject(raw);
            if (obj) return obj;
            return { goal: userText, question: userText, analysis: 'Analisis permintaan dan tentukan langkah tool.', steps: [{id:1,action:'Buat/cek rencana dan konteks',tool_hint:'get_project_context',done_when:'konteks jelas'},{id:2,action:'Kumpulkan data/bukti yang dibutuhkan (file/web/command)',tool_hint:'sesuai kebutuhan',done_when:'data cukup'},{id:3,action:'Eksekusi dengan tool dan verifikasi hasil',tool_hint:'sesuai kebutuhan',done_when:'hasil terverifikasi'},{id:4,action:'Susun jawaban final berdasarkan bukti',tool_hint:'none',done_when:'target terpenuhi'}], required_data: [], targets: ['Jawaban sesuai permintaan'], done_criteria: ['Pertanyaan user terjawab jelas dengan bukti'] };
          }

          function renderPlanBlock(plan) {
            const lines = [];
            lines.push('Tujuan: ' + (plan.goal || '-'));
            if (plan.question) lines.push('Pertanyaan: ' + plan.question);
            if (plan.analysis) lines.push('Analisis: ' + plan.analysis);
            if (Array.isArray(plan.steps) && plan.steps.length) {
              lines.push('Langkah:');
              plan.steps.forEach((s, i) => {
                if (typeof s === 'string') { lines.push((i+1)+'. '+s); return; }
                const id = s.id || (i+1);
                const action = s.action || s.step || '-';
                const hint = s.tool_hint ? ' [tool: '+s.tool_hint+']' : '';
                const done = s.done_when ? ' (selesai jika: '+s.done_when+')' : '';
                lines.push(id + '. ' + action + hint + done);
              });
            }
            if (Array.isArray(plan.instructions) && plan.instructions.length) { lines.push('Instruksi:'); plan.instructions.forEach((x,i)=>lines.push((i+1)+'. '+x)); }
            if (Array.isArray(plan.required_data) && plan.required_data.length) { lines.push('Data dibutuhkan:'); plan.required_data.forEach(x=>lines.push('- '+x)); }
            if (Array.isArray(plan.targets) && plan.targets.length) { lines.push('Target:'); plan.targets.forEach(x=>lines.push('- '+x)); }
            if (Array.isArray(plan.done_criteria) && plan.done_criteria.length) { lines.push('Kriteria selesai:'); plan.done_criteria.forEach(x=>lines.push('- '+x)); }
            return '```plan\n' + lines.join('\n') + '\n```';
          }

          async function verifyAgentDone(model, plan, draftReply) {
            const prompt = `Evaluasi apakah draft jawaban sudah memenuhi target.
Balas JSON saja:
{"done":true/false,"missing":["..."],"next_action":"instruksi singkat langkah berikutnya jika belum selesai"}
Kriteria selesai: semua target/kriteria rencana terpenuhi atau dijelaskan jelas jika data tidak ditemukan.`;
            const _evalSel = selectToolsForPrompt(String(draftReply||''), tokenMode, new Set(['core','coding']));
            const _allTools2 = _evalSel.tools;
            const res = await fetch('/api/chat', {
              method:'POST', headers:{'Content-Type':'application/json'},
              body: JSON.stringify({ model, temperature: 0.1, messages:[{role:'system',content:'Kamu evaluator ketat. Balas JSON valid saja. Tandai done=false jika ada klaim penting tanpa bukti/sumber, target belum terpenuhi, atau data penting belum dicek.\n\n'+buildToolCatalogText(getAllAgentTools())},{role:'user',content: prompt + "\n\nRencana:\n" + JSON.stringify(plan) + "\n\nDraft jawaban:\n" + String(draftReply||'').slice(0,12000)}], stream:false, mode: tokenMode, tools: _allTools2, tool_choice: 'auto' })
            });
            const data = await res.json().catch(()=>({}));
            const raw = (data && typeof data.reply === 'string') ? data.reply.trim() : '';
            const obj = parseJsonObject(raw);
            if (obj && typeof obj.done === 'boolean') return obj;
            return { done: true, missing: [], next_action: '' };
          }

          function isSimpleAgentPrompt(text) {
            // Tool-first: semua permintaan diproses lewat plan + tool.
            return false;
          }

          async function sendAgentMessage(initialText, displayText, userContent) {
            activeProcContainer = null;
            const typingEl = document.getElementById('typing');
            const prevTyping = getTypingText() || '';
            const contextInfo = `Konteks lokal:
- OS: Windows
- Folder app: D:\ai
- Workspace: ${(window.__riaWorkspaceDir || 'D:\\ai\\workspace')}
- Waktu: ${new Date().toLocaleString()}`;
            const promptText = typeof initialText === 'string' ? initialText : (typeof userContent === 'string' ? userContent : '');
            const allAgentTools = getAllAgentTools();
            const enabledToolGroups = detectToolGroups(promptText || '', tokenMode);
            let _toolSel = selectToolsForPrompt(promptText || '', tokenMode, enabledToolGroups);
            let nativeTools = _toolSel.tools;
            const toolCatalogText = buildToolCatalogText(allAgentTools);
            function refreshNativeTools(){
              _toolSel = selectToolsForPrompt(promptText || '', tokenMode, enabledToolGroups);
              nativeTools = _toolSel.tools;
              window.__riaAgentToolCtx.nativeTools = nativeTools;
            }
            // expose to runAgentTool (scope-safe)
            window.__riaAgentToolCtx.groups = enabledToolGroups;
            window.__riaAgentToolCtx.nativeTools = nativeTools;
            window.__riaAgentToolCtx.refresh = refreshNativeTools;

            const model = modelInput.value.trim() || defaultModel;
            const userText = typeof userContent === 'string' ? userContent : initialText;

            let resumeContext = '';
            let _hasExistingPlan = false;
            try {
              if (currentChatId) {
                const _rr = await fetch('/api/task/resume?chatId=' + encodeURIComponent(currentChatId));
                const _rd = await _rr.json().catch(()=>null);
                if (_rd && _rd.ok && _rd.state && (_rd.state.plan || (Array.isArray(_rd.state.checkpoints) && _rd.state.checkpoints.length))) {
                  const _st = _rd.state;
                  _hasExistingPlan = !!(_st.plan && (_st.plan.goal || (Array.isArray(_st.plan.steps) && _st.plan.steps.length)));
                  const _cps = Array.isArray(_st.checkpoints) ? _st.checkpoints.slice(-2) : [];
                  resumeContext = '\n\n[RESUME_STATE]\n' + JSON.stringify({ plan: _st.plan || null, checkpoints: _cps }).slice(0, 6000)
                    + '\nJika user meminta lanjut/continue, lanjutkan dari RESUME_STATE ini. Tool tetap tersedia; gunakan seperlunya (termasuk get_plan/resume_task bila perlu detail). Jangan ulangi langkah yang sudah selesai.';
                }
              }
            } catch {}
            try {
              if (currentChatId && !_hasExistingPlan) {
                const autoPlan = { goal: String(promptText||'').slice(0,200), steps: [
                  {step:'Pahami permintaan & konteks', status:'in_progress'},
                  {step:'Kumpulkan bukti (baca/scan/tool)', status:'pending'},
                  {step:'Analisis temuan', status:'pending'},
                  {step:'Susun jawaban final + rekomendasi', status:'pending'}
                ], status:'active', notes:'Auto-plan awal (akan diperbarui oleh agent bila perlu).' };
                fetch('/api/task/plan/set', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({chatId: currentChatId, plan:autoPlan})}).catch(()=>{});
              }
            } catch {}

            const forcePlanInstruction = (typeof forcePlanMode !== 'undefined' && forcePlanMode)
              ? '\n\nMode Plan WAJIB (aktif dari pengaturan):\n- Untuk tugas kompleks/multi-langkah/analisa/koding/debugging/perubahan file, mulai dengan create_plan (goal/target, scope, langkah 1..n, kriteria selesai) sebelum eksekusi panjang.\n- Update plan saat progres penting.\n- Untuk pertanyaan sederhana, boleh jawab langsung tanpa create_plan.'
              : '';

            const agentMessages = [
              { role: 'system', content: AGENT_SYSTEM_PROMPT + '\n\n' + contextInfo + resumeContext + forcePlanInstruction + '\n\nCatatan runtime:\n- Semua tool Ria AI tersedia untukmu. Untuk hemat token, schema tool yang dikirim bisa bertahap (core dulu, grup lain aktif sesuai kebutuhan).\n- Katalog tool lengkap ada di bawah; gunakan itu sebagai sumber kebenaran nama tool.\n- Jika butuh grup tool lain, panggil tool `enable_tool_group` (web/desktop/git/docs/coding) lalu lanjutkan.\n- Kamu tetap boleh memanggil nama tool yang ada di katalog; sistem akan mengenalinya.\n- Jika [RESUME_STATE] ada dan user minta lanjut, lanjutkan dari state itu (jangan ulang langkah yang sudah selesai).\n- Jangan mengulang tool dengan argumen/hasil sama; jika tidak ada progres, ganti strategi atau simpulkan dari bukti yang ada.\n- Saat butuh bukti/aksi (file, command, web, verifikasi), gunakan tool dulu; jangan menebak.\n\n' + toolCatalogText },
              ...conversation.filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string').slice(-40),
              { role: 'user', content: userText }
            ];

            let steps = 0;
            let toolCount = 0;
            let noProgressCount = 0;
            let apiFailCount = 0;
            let emptyReplyCount = 0;
            setProcStatus('(mulai...)'); updateAgentStepLabel(0,0,true);
            const seenToolCalls = new Set();
            const seenResultSigs = new Set();
            const webResultCache = new Map(); // key -> result (web_search/fetch_url) untuk hindari fetch ulang
            let webSearchCount = 0;
            const agentState = { task: String((typeof initialText==='string'?initialText:(displayText||''))||'').slice(0,500), status:'running', completed:[], last_tool:'', last_result_summary:'', errors:[], next_action:'mulai', fullResults: {}, fullResultOrder: [], resultSummaries: [] };
            try { window.__riaAgentFullResults = agentState.fullResults; window.__riaAgentFullResultOrder = agentState.fullResultOrder; } catch {}
            let agentRuntime = null;
            function pushAgentState(note){
              const st = { status: agentState.status, step: steps, toolCount, completed: agentState.completed.slice(-6), last_tool: agentState.last_tool, last_result_summary: String(agentState.last_result_summary||'').slice(0,400), errors: agentState.errors.slice(-3), next_action: agentState.next_action || note || 'lanjut' };
              agentMessages.push({ role:'user', content:'[WORKING_STATE] ' + JSON.stringify(st) + '\nGunakan state ini. Jangan ulangi langkah yang sudah selesai. Jika data cukup, jawab final.' });
            }
            async function saveAgentCheckpoint(reason){
              try {
                if (!currentChatId) return;
                const checkpoint = {
                  summary: String(agentState.last_result_summary || '').slice(0, 1200),
                  done: Array.isArray(agentState.completed) ? agentState.completed.slice(-20) : [],
                  next: [String(reason || 'lanjutkan'), String(agentState.next_action || '').slice(0, 300)].filter(Boolean),
                  errors: Array.isArray(agentState.errors) ? agentState.errors.slice(-5) : [],
                  at: new Date().toISOString()
                };
                await fetch('/api/task/checkpoint', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ chatId: currentChatId, checkpoint }) });
              } catch {}
            }
            function compactToolResultForModel(name, args, result, rawText, id) {
              const text = String(rawText || '');
              const max = tokenMode === 'hemat' ? 2200 : 6000;
              const base = { tool: name, id_hasil: String(id), ok: result && typeof result === 'object' ? (result.ok !== false && !result.error) : true };
              if (result && typeof result === 'object' && result.error) base.error = String(result.error).slice(0, 400);
              try {
                if (result && typeof result === 'object') {
                  if (Array.isArray(result.results)) {
                    base.count = result.results.length;
                    base.totalMatched = result.totalMatched ?? result.total ?? undefined;
                    base.truncated = !!result.truncated;
                    base.nextCursor = result.nextCursor || undefined;
                    base.nextOffset = result.nextOffset ?? undefined;
                    base.root = result.root || result.path || undefined;
                    base.items = result.results.slice(0, 20).map(it => {
                      if (!it || typeof it !== 'object') return it;
                      const o = {};
                      if (it.path) o.path = it.path;
                      if (it.relPath) o.relPath = it.relPath;
                      if (it.name) o.name = it.name;
                      if (it.type) o.type = it.type;
                      if (it.line != null) o.line = it.line;
                      if (it.preview) o.preview = String(it.preview).slice(0, 160);
                      if (it.kind) o.kind = it.kind;
                      if (it.symbol) o.symbol = it.symbol;
                      return o;
                    });
                    return JSON.stringify(base);
                  }
                  if (Array.isArray(result.items)) {
                    base.count = result.items.length;
                    base.total = result.total ?? undefined;
                    base.truncated = !!result.truncated;
                    base.nextCursor = result.nextCursor || undefined;
                    base.nextOffset = result.nextOffset ?? undefined;
                    base.path = result.path || result.root || undefined;
                    base.items = result.items.slice(0, 30).map(it => {
                      if (!it || typeof it !== 'object') return it;
                      return { name: it.name, type: it.type, path: it.path || it.rel, size: it.size, line: it.line, kind: it.kind };
                    });
                    return JSON.stringify(base);
                  }
                  if (Array.isArray(result.entries)) {
                    base.count = result.entries.length;
                    base.truncated = !!result.truncated;
                    base.root = result.root || undefined;
                    base.entries = result.entries.slice(0, 60);
                    if (result.keyFiles) base.keyFiles = result.keyFiles;
                    return JSON.stringify(base);
                  }
                  if (name === 'verify_project' || Array.isArray(result.steps)) {
                    base.summary = result.summary || undefined;
                    base.steps = (result.steps || []).slice(0, 10).map(s => ({ kind: s.kind, ok: s.ok, exitCode: s.exitCode, command: String(s.command||'').slice(0,160), durationMs: s.durationMs, error: s.error ? String(s.error).slice(0,200) : null, stdoutTail: String(s.stdoutTail||s.stdout||'').slice(-800), stderrTail: String(s.stderrTail||s.stderr||'').slice(-800) }));
                    return JSON.stringify(base);
                  }
                  if (typeof result.content === 'string' && result.content.length > max) {
                    base.path = result.path || undefined;
                    base.totalChars = result.content.length;
                    base.truncated = true;
                    base.content = result.content.slice(0, max) + "\n...[dipotong; id_hasil=" + id + " gunakan get_tool_result/read_file_range]";
                    return JSON.stringify(base);
                  }
                }
              } catch {}
              if (text.length <= max) return text;
              return text.slice(0, max) + "\n...[dipotong " + (text.length - max) + " chars; id_hasil=" + id + " gunakan get_tool_result(id)/read_file_range]";
            }
            function summarizeToolResult(name, args, rawText) {
              let a = '';
              try { a = JSON.stringify(args || {}); } catch { a = String(args || ''); }
              a = a.replace(/\s+/g, ' ').slice(0, 180);
              let r = String(rawText || '').replace(/\s+/g, ' ').trim();
              const dataHeavy = new Set(['read_file','read_file_range','fetch_url','web_search','search_text','search_files','run_python','run_cmd','run_ps1','browser_snapshot','browser_extract','make_pdf','make_docx','make_xlsx','make_pptx','write_file','edit_file','git_diff','apply_patch','patch_and_verify']);
              const limit = dataHeavy.has(String(name||'')) ? 1800 : 700;
              if (r.length > limit) r = r.slice(0, limit) + '...[dipotong; id_hasil=' + String(toolCount) + ']';
              return { id: String(toolCount), tool: name, args: a, result: r };
            }

            function buildEvidenceDigest(limitChars) {
              const max = Math.max(1000, Number(limitChars) || 12000);
              const lines = [];
              lines.push('TUJUAN: ' + String(agentState.task || '').slice(0, 400));
              lines.push('STATUS: steps=' + steps + ', toolCalls=' + toolCount + ', completed=' + (agentState.completed || []).slice(-12).join(', '));
              if (agentState.errors && agentState.errors.length) lines.push('ERROR/LOOP: ' + agentState.errors.slice(-6).join(' | '));
              lines.push('BUKTI TOOL (ringkas, gunakan get_tool_result(id) bila perlu detail):');
              const items = Array.isArray(agentState.resultSummaries) ? agentState.resultSummaries.slice(-40) : [];
              for (const it of items) {
                lines.push('- #' + it.id + ' ' + it.tool + '(' + it.args + ') => ' + it.result);
              }
              let out = lines.join('\n');
              if (out.length > max) out = out.slice(0, max) + '\n...[digest dipotong; detail lengkap tersedia via get_tool_result(id_hasil)]';
              return out;
            }
            function compactAgentMessages(){
              const maxKeep = simplePrompt ? 6 : (tokenMode === 'hemat' ? 8 : 28);
              if (agentMessages.length <= maxKeep + 2) return;
              const system = agentMessages[0];
              const task = agentMessages[1];
              let lastState = null;
              for (let i=agentMessages.length-1;i>=2;i--){ const m=agentMessages[i]; if(m&&m.role==='user'&&typeof m.content==='string'&&m.content.startsWith('[WORKING_STATE]')){ lastState=m; break; } }

              function repairToolPairs(arr){
                const src = Array.isArray(arr) ? arr.filter(Boolean) : [];
                const out = [];
                for (let i=0;i<src.length;i++){
                  const m = src[i];
                  if (m && m.role === 'assistant' && Array.isArray(m.tool_calls) && m.tool_calls.length) {
                    const ids = new Set(m.tool_calls.map(tc => tc && tc.id).filter(Boolean));
                    const group = [];
                    let j = i + 1;
                    while (j < src.length && src[j] && src[j].role === 'tool') { group.push(src[j]); j++; }
                    const matched = new Set(group.map(g => g.tool_call_id).filter(id => ids.has(id)));
                    const ok = ids.size > 0 && Array.from(ids).every(id => matched.has(id));
                    if (ok) {
                      out.push(m);
                      for (const tc of m.tool_calls) {
                        const g = group.find(x => x.tool_call_id === tc.id);
                        if (g) out.push(g);
                      }
                      i = j - 1;
                      continue;
                    }
                    // drop broken/incomplete tool-call group
                    i = j - 1;
                    continue;
                  }
                  if (m && m.role === 'tool') continue; // orphan tool
                  out.push(m);
                }
                return out;
              }

              let tail = agentMessages.slice(-maxKeep);
              // Jangan mulai dari tool yatim / pertengahan grup tool.
              while (tail.length && tail[0] && tail[0].role === 'tool') tail.shift();
              tail = repairToolPairs(tail);

              const rebuilt=[system,task].filter(Boolean);
              if(lastState && !tail.includes(lastState) && !rebuilt.includes(lastState)) rebuilt.push(lastState);
              for(const m of tail){ if(m && !rebuilt.includes(m)) rebuilt.push(m); }
              const repaired = repairToolPairs(rebuilt);
              agentMessages.length=0; agentMessages.push(...(repaired.length ? repaired : rebuilt));
            }
            const _agentLimits = (typeof getAgentLimits === 'function') ? getAgentLimits() : { maxSteps: 18, maxTools: 40, unlimited: false };
            // promptText sudah didefinisikan di atas (untuk seleksi tool grup)
            const simplePrompt = false; // semua chat selalu agent+tools; model memutuskan perlu pakai tool atau tidak
            let MAX_STEPS = _agentLimits.maxSteps;
            let MAX_TOOL_CALLS = _agentLimits.maxTools;
            if (simplePrompt && !_agentLimits.unlimited) {
              MAX_STEPS = Math.min(MAX_STEPS, (tokenMode === 'hemat' ? 4 : 6));
              MAX_TOOL_CALLS = Math.min(MAX_TOOL_CALLS, (tokenMode === 'hemat' ? 2 : 4));
            } else if (!_agentLimits.unlimited && tokenMode === 'hemat') {
              MAX_STEPS = Math.min(MAX_STEPS, 8);
              MAX_TOOL_CALLS = Math.min(MAX_TOOL_CALLS, 12);
            } else if (!_agentLimits.unlimited) {
              // Seimbang/kompleks: cukup untuk akurat, tapi cegah loop ~100 langkah.
              MAX_STEPS = Math.min(MAX_STEPS, (tokenMode === 'kompleks' ? 24 : 18));
              MAX_TOOL_CALLS = Math.min(MAX_TOOL_CALLS, (tokenMode === 'kompleks' ? 44 : 32));
            } else {
              // mode "unlimited" tetap dibatasi agar aman
              MAX_STEPS = 36;
              MAX_TOOL_CALLS = 72;
            }
            agentRuntime = (window.RiaAgentRuntime && typeof window.RiaAgentRuntime.createAgentRuntime === 'function')
              ? window.RiaAgentRuntime.createAgentRuntime({ tokenMode, simplePrompt, unlimited: !!(_agentLimits && _agentLimits.unlimited), maxSteps: MAX_STEPS, maxTools: MAX_TOOL_CALLS, config: (window.RIA_AGENT_CONFIG || {}) })
              : null;
            try {
              if (agentRuntime) {
                window.__riaAgentRuntime = agentRuntime;
                agentRuntime.state.fullResults = agentState.fullResults;
                agentRuntime.state.fullResultOrder = agentState.fullResultOrder;
                agentRuntime.state.maxSteps = MAX_STEPS;
                agentRuntime.state.maxTools = MAX_TOOL_CALLS;
              }
            } catch {}
            agentStop = false;
            let simpleNudgeUsed = false;
            let verificationUsed = false;
            let budgetWarnUsed = false;
            while (true) {
              if (agentStop) { conversation.push({role:'assistant', content:'Agent dihentikan.', model: model}); renderMessage('assistant', 'Agent dihentikan.', 'Proses: agent'); try { await saveCurrentChat({ refreshList: false }); } catch {} if (typingEl) setTypingText(prevTyping || 'AI sedang mengetik...'); return; }
              steps++;
              if (!budgetWarnUsed && !verificationUsed && !simplePrompt && (steps >= MAX_STEPS - 1 || toolCount >= MAX_TOOL_CALLS - 3)) {
                budgetWarnUsed = true;
                agentMessages.push({ role:'user', content:'[BUDGET_WARNING] Sisa langkah/tool sedikit. Prioritaskan bukti penting yang belum ada, hindari eksplorasi ulang, lalu siapkan jawaban final terstruktur.' });
              }
              if ((steps > MAX_STEPS || toolCount >= MAX_TOOL_CALLS) && !verificationUsed && !simplePrompt) {
                // 1 langkah verifikasi ekstra sebelum finalisasi paksa (untuk akurasi).
                verificationUsed = true;
                MAX_STEPS = Math.max(MAX_STEPS, steps); // izinkan langkah ini
                MAX_TOOL_CALLS = Math.max(MAX_TOOL_CALLS, toolCount + 1); // izinkan maks 1 tool verifikasi
                agentState.status = 'verifying';
                agentState.next_action = 'verifikasi singkat lalu jawab final';
                agentMessages.push({ role: 'user', content: 'Batas proses hampir tercapai. Kamu boleh melakukan MAKSIMAL 1 tool call verifikasi cepat (prioritas: get_tool_result/read_file/search_text/fetch_url). Jangan mulai eksplorasi baru. Setelah verifikasi, berikan jawaban final.' });
                setProcStatus('(verifikasi akhir: 1 langkah)'); try{updateAgentStepLabel(steps, toolCount, true);}catch{}
                if (typingEl) setTypingText('Verifikasi akhir sebelum finalisasi...');
                // lanjut ke loop normal untuk 1 kesempatan verifikasi
              } else if (steps > MAX_STEPS || toolCount >= MAX_TOOL_CALLS) {
                setProcStatus('(finalisasi: proses ' + toolCount + ')'); try{updateAgentStepLabel(steps, toolCount, true);}catch{}
                if (typingEl) setTypingText('Menyusun jawaban final...');
                const evidenceDigest = buildEvidenceDigest(tokenMode === 'hemat' ? 10000 : 18000);
                agentMessages.push({ role: 'user', content: 'Batas langkah/proses runtime tercapai. Hentikan penggunaan tool dan berikan jawaban final terbaik sekarang berdasarkan data yang sudah ada. Jelaskan singkat jika ada yang belum sempat diverifikasi.\n\n[EVIDENCE_DIGEST]\n' + evidenceDigest });
                try {
                  const finMessages = [
                    { role: 'system', content: 'Kamu asisten analisis/coding. Jawab dalam bahasa Indonesia. Jangan panggil tool. Jangan mengarang fakta. Gunakan EVIDENCE_DIGEST sebagai sumber utama; jika ada data penting yang terpotong, sebutkan id_hasil-nya agar bisa diambil ulang. Sebutkan yang sudah dicek, temuan, risiko, rekomendasi prioritas, dan yang belum terverifikasi.' },
                    { role: 'user', content: 'Tugas user:\n' + userText },
                    { role: 'user', content: '[EVIDENCE_DIGEST]\n' + evidenceDigest + '\n\nBuat jawaban final yang terstruktur dan akurat berdasarkan bukti di atas.' }
                  ];
                  const finRes = await fetch('/api/chat', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ model, messages: finMessages, stream:false, max_tokens: (tokenMode === 'hemat' ? 2048 : 8192), temperature: 0.2, mode: tokenMode, tools: nativeTools, tool_choice: 'auto' }) });
                  const finData = await finRes.json().catch(()=>({}));
                  const finReply = (finRes.ok && finData && typeof finData.reply === 'string') ? finData.reply.trim() : '';
                  if (finReply) { conversation.push({ role:'assistant', content: finReply, model: finData.model || model }); renderMessage('assistant', finReply, (finData.model ? ('Model: ' + finData.model + ' | ') : '') + 'Final (batas langkah)'); try { syncAssistantWorkToWorkspace(finReply); } catch {} try { agentState.next_action = 'Lanjutkan dari checkpoint terakhir (batas langkah tercapai).'; await saveAgentCheckpoint('Batas langkah tercapai - final paksa.'); } catch {} saveCurrentChat(); if (typingEl) setTypingText(prevTyping || 'AI sedang mengetik...'); return; }
                } catch (e) { /* lanjut ke ringkasan fallback */ }
                break;
              }
              const statusText = _agentLimits.unlimited ? ('(langkah ' + steps + ', proses ' + toolCount + ' tanpa batas)') : ('(langkah ' + steps + '/' + MAX_STEPS + ', proses ' + toolCount + '/' + MAX_TOOL_CALLS + ')');
              setProcStatus(statusText); try{updateAgentStepLabel(steps, toolCount, true);}catch{}
              if (typingEl) setTypingText('Agent bekerja...');

              compactAgentMessages();
              let agentMaxTokens = (tokenMode === 'hemat' ? 4096 : 8192);
              let payload = { model, messages: agentMessages, stream: false, max_tokens: agentMaxTokens, temperature: 0.2, mode: tokenMode, tools: nativeTools, tool_choice: 'auto' };
              let res = null;
              let data = {};
              let apiErr = '';
              for (let attempt = 0; attempt < 3; attempt++) {
                try {
                  res = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) , signal: activeChatAbort?.signal });
                  data = await res.json().catch(() => ({}));
                  const errText = String((data && data.error) || '');
                  if (!res.ok && /finish_reason\s*[:=]?\s*length|terpotong/i.test(errText)) {
                    agentMessages.push({ role:'user', content:'Respons sebelumnya terpotong. Lanjutkan dari bagian yang belum selesai. Jika pakai tool, pakai argumen ringkas atau pecah jadi beberapa langkah kecil.' });
                    agentMaxTokens = Math.min(12288, Math.max(agentMaxTokens, 8192));
                    payload = { model, messages: agentMessages, stream: false, max_tokens: agentMaxTokens, temperature: 0.2, mode: tokenMode, tools: nativeTools, tool_choice: 'auto' };
                    res = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) , signal: activeChatAbort?.signal });
                    data = await res.json().catch(() => ({}));
                  }
                  if (res.ok) { apiErr = ''; break; }
                  apiErr = (data && data.error) || ('HTTP ' + res.status);
                  const m = String(apiErr).match(/can only afford\s*(\d+)/i);
                  if (m) {
                    const afford = Math.max(256, parseInt(m[1], 10) - 32);
                    if (afford < agentMaxTokens) {
                      agentMaxTokens = afford;
                      payload = { ...payload, max_tokens: agentMaxTokens, mode: tokenMode };
                      if (attempt < 2) {
                        if (typingEl) setTypingText('Menyesuaikan max_tokens (' + agentMaxTokens + ') lalu mencoba lagi...');
                        await new Promise(r => setTimeout(r, 400));
                        continue;
                      }
                    }
                  }
                  const statusCode = (res && typeof res.status === 'number') ? res.status : 0;
                  const transientHttp = statusCode === 0 || statusCode === 408 || statusCode === 409 || statusCode === 425 || statusCode === 429 || statusCode >= 500;
                  if (!transientHttp) break; // 4xx non-transien: jangan buang token untuk retry
                } catch (e) {
                  apiErr = e.message || String(e);
                  data = {};
                  res = { ok: false, status: 0 };
                }
                if (attempt < 2) {
                  if (typingEl) setTypingText('Kendala koneksi/model, mencoba lagi (' + (attempt + 2) + '/3)...');
                  await new Promise(r => setTimeout(r, 1200 * (attempt + 1)));
                }
              }
              if (apiErr) {
                const tokenLimitErr = /prompt tokens limit exceeded|context length exceeded|too many tokens|maximum context length|token limit|reduce the length/i.test(String(apiErr));
                if (tokenLimitErr && !agentState._tokenLimitRecoveryCount) agentState._tokenLimitRecoveryCount = 0;
                if (tokenLimitErr && agentState._tokenLimitRecoveryCount < 2) {
                  agentState._tokenLimitRecoveryCount++;
                  // Hard compact: keep system + last user + small tail to fit small-context models
                  const sys = agentMessages.filter(m => m.role === 'system').slice(0, 1);
                  const nonSys = agentMessages.filter(m => m.role !== 'system');
                  const lastUser = [...nonSys].reverse().find(m => m.role === 'user');
                  const tail = nonSys.slice(-2);
                  const compacted = [...sys];
                  if (lastUser && !tail.includes(lastUser)) compacted.push({ role: 'user', content: String(lastUser.content || '').slice(0, 2000) });
                  for (const m of tail) {
                    if (m.role === 'tool') compacted.push({ role: 'tool', tool_call_id: m.tool_call_id, name: m.name, content: String(m.content || '').slice(0, 800) });
                    else if (m.role === 'assistant' && m.tool_calls) compacted.push({ role: 'assistant', content: String(m.content || '').slice(0, 500), tool_calls: m.tool_calls });
                    else compacted.push({ role: m.role, content: String(m.content || '').slice(0, 1200) });
                  }
                  agentMessages.splice(0, agentMessages.length, ...compacted);
                  agentMaxTokens = Math.min(agentMaxTokens || 1200, 700);
                  renderMessage('assistant', '```text\nLimit token prompt model terlampaui. Mencoba ulang dengan konteks diperkecil...\n```', 'Proses: peringatan');
                  apiErr = null;
                  apiFailCount = 0;
                  continue;
                }
                apiFailCount++;
                renderMessage('assistant', '```text\nError API (percobaan gagal): ' + String(apiErr).slice(0, 500) + '\n```', 'Proses: peringatan');
                if (apiFailCount >= 3) {
                  renderMessage('assistant', 'Agent berhenti karena error API berulang: ' + String(apiErr).slice(0, 300), 'Proses: agent');
                  if (typingEl) setTypingText(prevTyping || 'AI sedang mengetik...');
                  return;
                }
                agentMessages.push({ role: 'user', content: 'Terjadi error API: ' + String(apiErr).slice(0, 400) + '. Lanjutkan dari langkah terakhir yang belum selesai. Jangan ulangi langkah yang sudah berhasil. Jika sudah cukup, beri jawaban final.' });
                continue;
              }
              apiFailCount = 0;
              const reply = (data && typeof data.reply === 'string') ? data.reply : '';
              const toolCalls = Array.isArray(data.tool_calls) ? data.tool_calls : null;

              // (dinonaktifkan) semua permintaan tetap boleh pakai tool.
              if (simplePrompt && toolCalls && toolCalls.length) {
                const allowedSimpleTools = new Set(['search_web']);
                const names = toolCalls.map(tc => (tc.function?.name || tc.name || ''));
                const allAllowed = names.length > 0 && names.every(n => allowedSimpleTools.has(n));
                const tooMany = toolCount >= (tokenMode === 'hemat' ? 1 : 2) || steps >= (tokenMode === 'hemat' ? 2 : 3);
                if (!allAllowed || tooMany) {
                  if (!simpleNudgeUsed) {
                    simpleNudgeUsed = true;
                    if (reply && String(reply).trim()) {
                      agentMessages.push({ role: 'assistant', content: String(reply) });
                    }
                    agentMessages.push({ role: 'user', content: 'Lanjutkan. Gunakan tool jika memang dibutuhkan untuk bukti/aksi; kalau tidak perlu, jawab langsung dengan jelas.' });
                    if (typingEl) setTypingText('Melanjutkan proses...');
                    continue;
                  }
                  if (reply && String(reply).trim()) {
                    conversation.push({ role:'assistant', content: reply, model: data.model || model });
                    renderMessage('assistant', reply, (data.model ? ('Model: ' + data.model) : ''));
                    try { syncAssistantWorkToWorkspace(reply); } catch {}
                    saveCurrentChat();
                    if (typingEl) setTypingText(prevTyping || 'AI sedang mengetik...');
                    return;
                  }
                  agentMessages.push({ role: 'user', content: 'Lanjutkan pakai tool yang relevan, lalu beri jawaban final.' });
                  continue;
                }
              }

              if (toolCalls && toolCalls.length) {
                emptyReplyCount = 0;
                // Tampilkan teks assistant (jika ada) agar progres agent tetap terlihat di chat.
                if (reply && String(reply).trim()) {
                  const _progressText = String(reply).trim();
                  // hindari render JSON tool-call mentah sebagai "jawaban"
                  if (!parseToolCall(_progressText)) {
                    renderMessage('assistant', _progressText, (data.model ? ('Model: ' + data.model + ' | ') : '') + 'Agent (proses)');
                    // Simpan progres ke conversation agar tidak hilang saat crash/refresh (update pesan progres terakhir).
                    const _lastConv = conversation[conversation.length - 1];
                    if (_lastConv && _lastConv.role === 'assistant' && _lastConv.meta === 'progress') {
                      _lastConv.content = _progressText;
                      _lastConv.model = (data.model || model);
                    } else {
                      conversation.push({ role: 'assistant', content: _progressText, model: (data.model || model), meta: 'progress' });
                    }
                    try { await saveCurrentChatThrottled(4000); } catch {}
                  }
                }
                const rawToolCalls = (data.raw_message && Array.isArray(data.raw_message.tool_calls)) ? data.raw_message.tool_calls : toolCalls;
                const execToolCalls = Array.isArray(toolCalls) && toolCalls.length ? toolCalls : rawToolCalls;
                const safeToolCalls = rawToolCalls.map((tc, i) => {
                  const fn = tc.function || {};
                  let args = fn.arguments;
                  if (typeof args !== 'string') {
                    try { args = JSON.stringify(args ?? {}); } catch { args = '{}'; }
                  } else {
                    try { JSON.parse(args); } catch { args = '{}'; }
                  }
                  const src = (execToolCalls[i] && execToolCalls[i].id) ? execToolCalls[i] : tc;
                  const id = (typeof src.id === 'string' && src.id.trim())
                    ? src.id
                    : ('toolcall_' + steps + '_' + i + '_' + String(fn.name || tc.name || 'tool').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40));
                  return { ...tc, id, type: tc.type || 'function', function: { ...fn, arguments: args } };
                });
                const assistantMsg = { role: 'assistant', tool_calls: safeToolCalls };
                if (typeof reply === 'string' && reply.trim()) assistantMsg.content = reply;
                else assistantMsg.content = null;
                agentMessages.push(assistantMsg);

                const pushToolResult = (toolCallId, contentObj) => {
                  const truncateToolResult = (obj) => {
            try {
              let s = typeof obj === 'string' ? obj : JSON.stringify(obj);
              const max = 12000;
              if (s.length <= max) return s;
              const id = String(toolCallId || ('tool_' + Date.now()));
              try {
                window.__riaAgentFullResults = window.__riaAgentFullResults || {};
                window.__riaAgentFullResultOrder = Array.isArray(window.__riaAgentFullResultOrder) ? window.__riaAgentFullResultOrder : [];
                window.__riaAgentFullResults[id] = s;
                window.__riaAgentFullResultOrder.push(id);
                while (window.__riaAgentFullResultOrder.length > 40) {
                  const old = window.__riaAgentFullResultOrder.shift();
                  if (old) delete window.__riaAgentFullResults[old];
                }
              } catch {}
              const head = s.slice(0, max);
              return head + `\n...[tool_result truncated ${s.length - max} chars; id_hasil=${id} gunakan get_tool_result(id) / read_file_range untuk detail]`;
            } catch { return '{"ok":false,"error":"tool_result_serialize_failed"}'; }
          };
          agentMessages.push({ role: 'tool', tool_call_id: String(toolCallId || ''), content: truncateToolResult(contentObj) });
                };

                for (let i = 0; i < execToolCalls.length; i++) {
                  const tc = execToolCalls[i] || {};
                  const safeTc = safeToolCalls[i] || safeToolCalls[safeToolCalls.length - 1] || {};
                  const toolCallId = safeTc.id || tc.id || ('toolcall_' + steps + '_' + i);
                  if (agentStop) {
                    // Jangan tinggalkan assistant(tool_calls) tanpa tool result.
                    for (let j = i; j < execToolCalls.length; j++) {
                      const stc = safeToolCalls[j] || {};
                      const id = stc.id || (execToolCalls[j] && execToolCalls[j].id) || ('toolcall_' + steps + '_' + j);
                      pushToolResult(id, { stopped: true, reason: 'agent_stopped_before_tool_execution' });
                    }
                    renderMessage('assistant', 'Agent dihentikan.', 'Proses: agent');
                    if (typingEl) setTypingText(prevTyping || 'AI sedang mengetik...');
                    return;
                  }
                  const name = tc.function?.name || tc.name || safeTc.function?.name || '';
                  let args = {};
                  let argParseError = '';
                  try {
                    args = typeof tc.function?.arguments === 'string' ? JSON.parse(tc.function.arguments || '{}') : (tc.function?.arguments || tc.args || {});
                  } catch (e) {
                    args = {};
                    argParseError = (e && e.message) ? e.message : String(e);
                  }
                  toolCount++;
                  const callSig = name + ':' + JSON.stringify(args || {}).slice(0,500);
                  if (!argParseError && seenToolCalls.has(callSig)) {
                    // Untuk web tool, kembalikan cache jika ada agar model tidak fetch ulang.
                    const cacheKey = (name === 'web_search')
                      ? ('web_search::' + String(args?.query || '').trim().toLowerCase())
                      : (name === 'fetch_url')
                        ? ('fetch_url::' + String(args?.url || '').trim())
                        : '';
                    if (cacheKey && webResultCache.has(cacheKey)) {
                      if (typingEl) setTypingText('Memakai cache tool: ' + name + '...');
                      pushToolResult(toolCallId, { cached: true, reason: 'duplicate_tool_call_use_cache', name, result: webResultCache.get(cacheKey) });
                    } else {
                      if (typingEl) setTypingText('Melewati tool duplikat: ' + name + '...');
                      pushToolResult(toolCallId, { skipped: true, reason: 'duplicate_tool_call', name, args });
                    }
                    continue;
                  }
                  if (!argParseError) seenToolCalls.add(callSig);
                  const _toolStepUi = renderMessage('assistant', '```json\n' + JSON.stringify({ tool: name, args: argParseError ? { _parse_error: argParseError } : args }, null, 2) + '\n```', 'Agent tool (native) #' + toolCount);
                  try { if (_toolStepUi && _toolStepUi.wrap) { _toolStepUi.wrap.classList.add('tool-running'); _toolStepUi.wrap.dataset.toolName = name; } } catch {}
                  setProcStatus(_agentLimits.unlimited ? ('(langkah ' + steps + ', proses ' + toolCount + ' tanpa batas)') : ('(langkah ' + steps + '/' + MAX_STEPS + ', proses ' + toolCount + '/' + MAX_TOOL_CALLS + ')'));
                  if (typingEl) setTypingText('Menjalankan tool: ' + name + '...');
                  let result;
                  if (argParseError) {
                    result = { error: 'Argumen tool terpotong/tidak valid JSON. Ulangi panggil tool yang sama dengan argumen lebih kecil/padat, atau pecah jadi beberapa langkah.', detail: argParseError, tool: name };
                  } else {
                    const cacheKey = (name === 'web_search')
                      ? ('web_search::' + String(args?.query || '').trim().toLowerCase())
                      : (name === 'fetch_url')
                        ? ('fetch_url::' + String(args?.url || '').trim())
                        : '';

                    if (cacheKey && webResultCache.has(cacheKey)) {
                      result = { cached: true, note: 'Hasil diambil dari cache sesi (tidak fetch ulang).', ...(typeof webResultCache.get(cacheKey) === 'object' && webResultCache.get(cacheKey) !== null ? webResultCache.get(cacheKey) : { value: webResultCache.get(cacheKey) }) };
                    }

                    if (!result && name === 'web_search') {
                      webSearchCount++;
                      if (webSearchCount > 3) {
                        result = { error: 'Batas pencarian web tercapai untuk tugas ini. Gunakan hasil web yang sudah ada (cache/hasil sebelumnya) lalu jawab final / buat file yang diminta.', note: 'Jangan ulangi web_search lagi.' };
                      }
                    }
                    if (!result) {
                      const __toolSig = name + '::' + (()=>{ try { return JSON.stringify(args||{}); } catch { return String(args||''); } })();
                      agentState.toolSigCounts = agentState.toolSigCounts || {};
                      agentState.toolSigCounts[__toolSig] = (agentState.toolSigCounts[__toolSig] || 0) + 1;
                      if (agentState.toolSigCounts[__toolSig] >= 2) {
                        result = { error: 'Loop tool terdeteksi: tool+args sama dipanggil berulang (' + name + '). Hentikan pengulangan dan simpulkan dari hasil yang sudah ada.', repeated: true, tool: name, count: agentState.toolSigCounts[__toolSig] };
                        agentState.errors.push('loop tool berulang:' + name);
                        noProgressCount = 99;
                      } else {
                        try { result = await runAgentTool(name, args); } catch (e) { result = { error: e.message || String(e) }; }
                        if (cacheKey && result && !result.error) webResultCache.set(cacheKey, result);
                      }
                    }
                  }
                  // Agent-driven panel (1) + status update (3)
                  try { const _isErr = !!(result && typeof result === 'object' && result.error && !result.path && !result.stdout && !result.diff); if (!_isErr) _openPanelForTool(name, args, result); } catch (e) { console.warn('panel hook error', e); }
                  try {
                    if (_toolStepUi && _toolStepUi.wrap) {
                      const ok = !(result && typeof result === 'object' && (result.error || result.ok === false));
                      _toolStepUi.wrap.classList.toggle('tool-ok', ok);
                      _toolStepUi.wrap.classList.toggle('tool-error', !ok);
                      _toolStepUi.wrap.classList.remove('tool-running');
                      const titleEl = _toolStepUi.wrap.querySelector('.proc-item-title');
                      if (titleEl) {
                        const base = titleEl.textContent || describeToolAction('Agent tool', JSON.stringify({tool:name}));
                        const mark = ok ? 'OK' : 'ERR';
                        titleEl.textContent = (ok ? '✅ ' : '⚠️ ') + base.replace(/^[✅⚠️⏳]s*/,'');
                        titleEl.title = (titleEl.title || base) + ' [' + mark + ']';
                      }
                      // add quick-open hint
                      const pathArg = String((args&& (args.path||args.url||args.query||args.cwd))||'').trim();
                      if (pathArg) {
                        let hint = _toolStepUi.wrap.querySelector('.tool-step-hint');
                        if (!hint) { hint = document.createElement('div'); hint.className='tool-step-hint'; hint.style.cssText='font-size:10px;color:var(--muted);padding:2px 8px 6px 24px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;'; _toolStepUi.wrap.appendChild(hint); }
                        hint.textContent = pathArg;
                        hint.title = pathArg + ' (klik untuk buka di panel)';
                        hint.onclick = (ev) => { ev.stopPropagation(); try { _openPanelForTool(name, args, result); openRightPanel(); } catch {} };
                      }
                    }
                  } catch {}
                  const _maxResultChars = tokenMode === 'hemat' ? 2000 : 10000;
                  const _rawResult = JSON.stringify(result);
                  const _storeKey = String(toolCount);
                  try {
                    agentState.fullResults[_storeKey] = _rawResult.slice(0, 200000);
                    agentState.fullResultOrder.push(_storeKey);
                    while (agentState.fullResultOrder.length > 30) {
                      const _old = agentState.fullResultOrder.shift();
                      if (_old) delete agentState.fullResults[_old];
                    }
                    window.__riaAgentFullResults = window.__riaAgentFullResults || {};
                    window.__riaAgentFullResultOrder = Array.isArray(window.__riaAgentFullResultOrder) ? window.__riaAgentFullResultOrder : [];
                    window.__riaAgentFullResults[_storeKey] = _rawResult;
                    window.__riaAgentFullResultOrder.push(_storeKey);
                    while (window.__riaAgentFullResultOrder.length > 40) {
                      const _old2 = window.__riaAgentFullResultOrder.shift();
                      if (_old2) delete window.__riaAgentFullResults[_old2];
                    }
                  } catch {}
                  const resultText = compactToolResultForModel(name, args, result, _rawResult, _storeKey);
                  try { agentState.resultSummaries.push(summarizeToolResult(name, args, _rawResult)); if (agentState.resultSummaries.length > 40) agentState.resultSummaries = agentState.resultSummaries.slice(-40); } catch {}
                  renderMessage('assistant', '```text\n' + resultText + '\n```', 'Hasil tool #' + toolCount + ': ' + name);
                  try { maybeAutoPreviewToolResult(name, args, result); } catch {}
                  const _truncateToolResult = (obj) => { try { let s = typeof obj === 'string' ? obj : JSON.stringify(obj); const max = 12000; if (s.length <= max) return s; return s.slice(0, max) + `\n...[tool_result truncated ${s.length - max} chars; id_hasil=${String(toolCallId||'')} gunakan get_tool_result(id) / read_file_range untuk detail]`;  } catch { return '{"ok":false,"error":"tool_result_serialize_failed"}'; } };
          agentMessages.push({ role: 'tool', tool_call_id: String(toolCallId), content: _truncateToolResult(resultText) });
                  agentState.last_tool = name;
                  agentState.last_result_summary = (name + ': ' + resultText).slice(0, 400);
                  if (!agentState.completed.includes(name)) agentState.completed.push(name);
                  agentState.next_action = 'evaluasi hasil dan lanjutkan seperlunya';
                  const rsig = name + '::' + resultText.slice(0, 500);
                  if (seenResultSigs.has(rsig)) { noProgressCount++; agentState.errors.push('hasil tool berulang:' + name); }
                  else { seenResultSigs.add(rsig); noProgressCount = Math.max(0, noProgressCount - 1); }
                  if (noProgressCount >= 2) { agentMessages.push({ role:'user', content:'Terdeteksi loop/hasil berulang tanpa progres. Jangan ulangi tool yang sama. Gunakan hasil yang sudah ada dan berikan jawaban final sekarang.' }); agentState.next_action='jawab final'; }
                  if (toolCount % 3 === 0) { pushAgentState('checkpoint'); try { saveAgentCheckpoint('checkpoint otomatis (progres berkala)'); } catch {} }
                  try { await saveCurrentChatThrottled(4000); } catch {}
                }
                continue;
              }

              if (!reply) {
                emptyReplyCount++;
                if (emptyReplyCount >= 3) {
                  const _emptyMsg = 'Agent berhenti: model berulang kali memberi respons kosong.';
                  conversation.push({role:'assistant', content:_emptyMsg, model:model});
                  renderMessage('assistant', _emptyMsg, 'Proses: agent');
                  try { await saveCurrentChat({ refreshList: false }); } catch {}
                  if (typingEl) setTypingText(prevTyping || 'AI sedang mengetik...');
                  return;
                }
                agentMessages.push({ role: 'user', content: 'Respons sebelumnya kosong. Lanjutkan dari langkah terakhir. Jika tugas sudah selesai, berikan jawaban final singkat. Jika belum, panggil tool yang diperlukan.' });
                continue;
              }
              emptyReplyCount = 0;

              const toolCall = parseToolCall(reply);
              if (!toolCall) {
                conversation.push({ role: 'assistant', content: reply, model: data.model || model });
                renderMessage('assistant', reply, data.model ? ('Model: ' + data.model) : '');
                try { syncAssistantWorkToWorkspace(reply); } catch {}
                saveCurrentChat();
                if (typingEl) setTypingText(prevTyping || 'AI sedang mengetik...');
                return;
              }

              // Guard sederhana juga berlaku untuk tool-call tekstual (format DSML/JSON).
              if (simplePrompt) {
                if (!simpleNudgeUsed) {
                  simpleNudgeUsed = true;
                  agentMessages.push({ role: 'assistant', content: reply || '' });
                  agentMessages.push({ role: 'user', content: 'Lanjutkan. Gunakan tool jika memang dibutuhkan untuk bukti/aksi; kalau tidak perlu, jawab langsung dengan jelas.' });
                  if (typingEl) setTypingText('Melanjutkan proses...');
                  continue;
                }
              }

              toolCount++;
              renderMessage('assistant', '```json\n' + JSON.stringify(toolCall, null, 2) + '\n```', 'Agent tool #' + toolCount);
              agentMessages.push({ role: 'assistant', content: reply });
              if (typingEl) setTypingText('Menjalankan tool: ' + toolCall.tool + '...');
              let result;
              {
                const _name = toolCall.tool;
                const _args = toolCall.args || {};
                const cacheKey = (_name === 'web_search')
                  ? ('web_search::' + String(_args?.query || '').trim().toLowerCase())
                  : (_name === 'fetch_url')
                    ? ('fetch_url::' + String(_args?.url || '').trim())
                    : '';
                if (cacheKey && webResultCache.has(cacheKey)) {
                  result = { cached: true, note: 'Hasil diambil dari cache sesi (tidak fetch ulang).', ...(typeof webResultCache.get(cacheKey) === 'object' && webResultCache.get(cacheKey) !== null ? webResultCache.get(cacheKey) : { value: webResultCache.get(cacheKey) }) };
                }
                if (!result && _name === 'web_search') {
                  webSearchCount++;
                  if (webSearchCount > 3) result = { error: 'Batas pencarian web tercapai untuk tugas ini. Gunakan hasil web yang sudah ada (cache/hasil sebelumnya) lalu jawab final / buat file yang diminta.', note: 'Jangan ulangi web_search lagi.' };
                }
                if (!result) {
                  const __toolSig = _name + '::' + (()=>{ try { return JSON.stringify(_args||{}); } catch { return String(_args||''); } })();
                  agentState.toolSigCounts = agentState.toolSigCounts || {};
                  agentState.toolSigCounts[__toolSig] = (agentState.toolSigCounts[__toolSig] || 0) + 1;
                  if (agentState.toolSigCounts[__toolSig] >= 2) {
                    result = { error: 'Loop tool terdeteksi: tool+args sama dipanggil berulang (' + _name + '). Hentikan pengulangan dan simpulkan dari hasil yang sudah ada.', repeated: true, tool: _name, count: agentState.toolSigCounts[__toolSig] };
                    agentState.errors.push('loop tool berulang:' + _name);
                    noProgressCount = 99;
                  } else {
                    try { result = await runAgentTool(_name, _args); } catch (e) { result = { error: e.message || String(e) }; }
                    if (cacheKey && result && !result.error) webResultCache.set(cacheKey, result);
                  }
                }
              }
              const _maxResultChars2 = tokenMode === 'hemat' ? 2000 : 10000;
              const _rawResult2 = JSON.stringify(result);
              const resultText = _rawResult2.length > _maxResultChars2
                ? (_rawResult2.slice(0, _maxResultChars2) + '...[dipotong ' + (_rawResult2.length - _maxResultChars2) + ' char; id_hasil=' + toolCount + ' gunakan tool get_tool_result untuk detail]')
                : _rawResult2;
              try {
                const _storeKey = String(toolCount);
                agentState.fullResults[_storeKey] = _rawResult2.slice(0, 200000);
                agentState.fullResultOrder.push(_storeKey);
                while (agentState.fullResultOrder.length > 30) {
                  const _old = agentState.fullResultOrder.shift();
                  if (_old) delete agentState.fullResults[_old];
                }
              } catch {}
              try { agentState.resultSummaries.push(summarizeToolResult(toolCall.tool, toolCall.args || {}, _rawResult2)); if (agentState.resultSummaries.length > 40) agentState.resultSummaries = agentState.resultSummaries.slice(-40); } catch {}
              renderMessage('assistant', '```text\n' + resultText + '\n```', 'Hasil tool #' + toolCount + ': ' + toolCall.tool);
              try { maybeAutoPreviewToolResult(toolCall.tool, toolCall.args || {}, result); } catch {}
              agentMessages.push({ role: 'user', content: 'Hasil tool ' + toolCall.tool + ':\n' + resultText + '\n\nLanjutkan. Jika tugas sudah selesai, jawab final (bukan JSON tool).' });
              agentState.last_tool = toolCall.tool;
              agentState.last_result_summary = (toolCall.tool + ': ' + resultText).slice(0, 400);
              if (!agentState.completed.includes(toolCall.tool)) agentState.completed.push(toolCall.tool);
              const rsig = toolCall.tool + '::' + resultText.slice(0, 500);
              if (seenResultSigs.has(rsig)) { noProgressCount++; agentState.errors.push('hasil tool berulang:' + toolCall.tool); }
              else { seenResultSigs.add(rsig); noProgressCount = Math.max(0, noProgressCount - 1); }
              if (noProgressCount >= 2) { agentMessages.push({ role:'user', content:'Terdeteksi loop/hasil berulang tanpa progres. Jangan ulangi tool yang sama. Berikan jawaban final sekarang.' }); }
              if (toolCount % 3 === 0) { pushAgentState('checkpoint'); try { saveAgentCheckpoint('checkpoint otomatis (progres berkala)'); } catch {} }
            }

            // fallback ringkasan ketika loop keluar karena batas/langkah
            try {
              agentState.next_action = 'Lanjutkan dari checkpoint terakhir (batas langkah tercapai).';
              try { await saveAgentCheckpoint('Batas langkah tercapai - lanjutkan dari plan/checkpoint terakhir.'); } catch {}
              if (typingEl) setTypingText('Menyusun ringkasan akhir...');
              const evidenceDigest = (typeof buildEvidenceDigest === 'function') ? buildEvidenceDigest(tokenMode === 'hemat' ? 12000 : 18000) : '';
              const compact = [];
              compact.push({ role: 'system', content: 'Kamu asisten analisis/coding. Jawab dalam bahasa Indonesia. Jangan panggil tool. Jangan mengarang fakta. Buat laporan akhir yang rapi dari bukti yang tersedia. Sebutkan apa yang sudah dicek, temuan, risiko, rekomendasi prioritas, dan yang belum terverifikasi. Sertakan path file/URL sumber bila ada.' });
              compact.push({ role: 'user', content: 'Tugas user:\n' + userText });
              if (evidenceDigest) compact.push({ role: 'user', content: '[EVIDENCE_DIGEST]\n' + evidenceDigest });
              for (const m of agentMessages) {
                if (!m || typeof m.content !== 'string') continue;
                if (m.role === 'tool') compact.push({ role: 'user', content: ('Hasil tool:\n' + m.content).slice(0, 3000) });
                else if (m.role === 'assistant' && m.content && !parseToolCall(m.content)) compact.push({ role: 'assistant', content: m.content.slice(0, 2500) });
              }
              compact.push({ role: 'user', content: 'Batas langkah tercapai. Jangan panggil tool lagi. Buat laporan akhir langsung berdasarkan bukti di atas. Jangan mengarang. Jika tugas belum selesai, tambahkan bagian "Status" (sudah selesai/belum), "Yang sudah dikerjakan", "Yang belum", dan "Cara lanjut" (jelas: user bisa ketik \"lanjut\" untuk melanjutkan dari plan/checkpoint). ' });
              let reply2 = '';
              let err2 = '';
              for (let attempt = 0; attempt < 2 && !reply2; attempt++) {
                const res2 = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, messages: compact, stream: false, max_tokens: (tokenMode === 'hemat' ? 2048 : 8192), temperature: 0.2, mode: tokenMode, tools: nativeTools, tool_choice: 'auto' }) });
                const data2 = await res2.json().catch(() => ({}));
                if (!res2.ok) { err2 = (data2 && data2.error) || ('HTTP ' + res2.status); continue; }
                reply2 = (data2 && typeof data2.reply === 'string') ? data2.reply.trim() : '';
                if (reply2) {
                  conversation.push({ role: 'assistant', content: reply2, model: data2.model || model });
                  renderMessage('assistant', reply2, (data2.model ? ('Model: ' + data2.model) : ''));
                  try { syncAssistantWorkToWorkspace(reply2); } catch {}
                  saveCurrentChat();
                  break;
                }
                err2 = 'respons kosong';
              }
              if (!reply2) {
                renderMessage('assistant', 'Agent berhenti: batas langkah tercapai dan gagal membuat ringkasan akhir. (' + (err2 || 'unknown') + ')', 'Proses: agent');
              }
            } catch (e) {
              renderMessage('assistant', 'Agent berhenti: batas langkah tercapai. ' + (e.message || ''), 'Proses: agent');
            }
            if (typingEl) setTypingText(prevTyping || 'AI sedang mengetik...');
          }



      async function generateImageMessage(prompt, displayText) {
        const text = String(prompt || '').trim();
        if (!text) return;
        showError('');
        renderMessage('user', displayText || text);
        messageInput.value = '';
        messageInput.style.height = '42px';
        pendingAttachments = [];
        renderAttachments();
        const ok = await ensurePermission('file', 'Generate gambar dari prompt:\n' + text.slice(0, 200));
        if (!ok) { renderMessage('assistant', 'Generate gambar dibatalkan.'); return; }
        setSending(true);
        try {
          const res = await fetch('/api/generate-image', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              prompt: text,
              outputPath: (window.__riaWorkspaceDir || 'D:\\ai\\workspace') + '\\image_' + Date.now().toString(36) + '.png',
              chatModel: (typeof getModel === 'function' ? getModel() : (modelInput && modelInput.value ? modelInput.value.trim() : ''))
            })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
          const imgPath = data && data.path ? String(data.path) : '';
          const preview = imgPath ? ('\n\n![' + (text.slice(0, 60).replace(/[\[\]]/g,'')) + '](/api/file-preview?path=' + encodeURIComponent(imgPath) + ')') : '';
          const reply = 'Gambar dibuat.' + (imgPath ? ('\nPath: ' + imgPath) : '') + '\n\nPrompt: ' + text + (data.revisedPrompt ? ('\n\nRevised prompt: ' + data.revisedPrompt) : '') + preview;
          renderMessage('assistant', reply);
          if (imgPath) { try { openFileTab(imgPath); } catch {} }
        } catch (err) {
          showError('Gagal generate gambar: ' + (err.message || err));
          renderMessage('assistant', 'Gagal generate gambar: ' + (err.message || err));
        } finally {
          setSending(false);
        }
      }

      async function sendMessage() {
        const text = messageInput.value.trim();
        if ((!text && pendingAttachments.length === 0) || isSending) return;
        agentStop = false;
        try { activeChatAbort?.abort(); } catch {}
        activeChatAbort = new AbortController();

        // Perintah lokal: /read <path>
        if (text.toLowerCase().startsWith('/read ')) {
          const filePath = text.slice(6).trim();
          if (!filePath) return;
          showError('');
          renderMessage('user', text);
          messageInput.value = '';
          try {
            const data = await readPcFile(filePath);
            if (!data) { renderMessage('assistant', 'Permintaan baca file dibatalkan.'); return; }
            if (data.type === 'dir') {
              const list = (data.items || []).map(it => `${it.type === 'dir' ? '[DIR]' : '[FILE]'} ${it.name}`).join('\n');
              renderMessage('assistant', '```text\n' + (list || '(folder kosong)') + '\n```');
            } else if (data.binary) {
              renderMessage('assistant', `File biner: ${data.path} (${data.size} bytes)`);
            } else {
              renderMessage('assistant', '```text\n' + (data.content || '') + '\n```');
            }
          } catch (err) {
            showError('Gagal membaca file: ' + (err.message || err));
          }
          return;
        }

        // Perintah lokal: /image <prompt>
        if (text.toLowerCase().startsWith('/image ') || text.toLowerCase().startsWith('/img ')) {
          const prompt = text.replace(/^\/(image|img)\s+/i, '').trim();
          if (!prompt) return;
          await generateImageMessage(prompt, text);
          return;
        }

        // Deteksi kebutuhan generate gambar otomatis (mirip auto-web):
        // - mode gambar ON (manual) => langsung generate
        // - user minta gambar secara eksplisit => auto-generate (kecuali mode agent aktif, biar agent yang pakai tool generate_image)
        const lowerTextRaw = text.toLowerCase();
        const hasImageAttachment = pendingAttachments.some(a => a && ((a.type || '').startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(a.name || '')));
        const explicitImageAsk = /(buat(kan)?\s+(sebuah\s+)?(gambar|ilustrasi|foto|poster|logo|ikon|icon|wallpaper|cover|banner)|bikin(kan)?\s+(sebuah\s+)?(gambar|ilustrasi|foto|poster|logo|ikon|icon)|generate\s+(an?\s+)?(image|picture|photo|illustration|logo|icon|poster)|create\s+(an?\s+)?(image|picture|photo|illustration|logo|icon|poster)|draw\s+(an?\s+)?(image|picture|illustration|logo|icon)|gambarkan\s+|jadikan\s+gambar|tolong\s+(buatkan|bikinkan)\s+gambar|hasilkan\s+gambar)/i.test(text);
        const imageAnalyzeAsk = /(jelaskan|analisis|analisa|baca|apa isi|deskripsikan|apa yang ada di|terjemahkan|extract|ekstrak)\s+.*(gambar|foto|image|screenshot)|\b(ocr|caption)\b/i.test(text);
        const wantsSvgOrCodeImage = /\b(svg|vector|vektor|kode\s+svg|xml)\b/i.test(text);
        const wantsImageAuto = explicitImageAsk && !imageAnalyzeAsk && !hasImageAttachment && !wantsSvgOrCodeImage;
        // Mode Gambar aktif: jangan paksa generate raster via API eksternal.
        // Biarkan agent/model membuat gambar (prioritas SVG/teks yang bisa dirender app),
        // atau pakai tool generate_image kalau benar-benar perlu raster.
        const forceExternalImage = (!imageMode && wantsImageAuto && !agentMode);
        if (forceExternalImage) {
          if (!text) return;
          await generateImageMessage(text, text);
          return;
        }

        showError('');
        const displayText = buildDisplayText(text);
        const imageModeHint = (imageMode && !wantsSvgOrCodeImage)
          ? '\n\n[Instruksi Mode Gambar aktif: buat output gambar. Prioritas 1: hasilkan SVG (kode SVG lengkap) agar bisa langsung dirender app; simpan juga ke file .svg via write_file jika perlu, lalu render ke PNG via render_image bila cocok. Prioritas 2: jika user minta foto/raster realistis, gunakan tool generate_image. Jangan hanya menjelaskan—hasilkan gambarnya.]'
          : '';
        const content = buildUserContent(text + imageModeHint);

        renderMessage('user', displayText);
        conversation.push({ role: 'user', content: content });
        messageInput.value = '';
        messageInput.style.height = '42px';
        pendingAttachments = [];
        renderAttachments();
        setSending(true);
        saveCurrentChat();
        const typingEl = document.getElementById('typing');
        const prevTyping = getTypingText() || '';

        try {
          await sendAgentMessage(text, displayText, content);
          return;

        } catch (err) {
          showError('Gagal mendapatkan balasan AI: ' + (err.message || err));
          if (conversation.length && conversation[conversation.length - 1].role === 'user') {
            conversation.pop();
          }
        } finally {
          if (typingEl) setTypingText(prevTyping || 'AI sedang mengetik...');
          setSending(false);
          messageInput.focus();
        }
      }

      attachBtn.addEventListener('click', function () {
        fileInput.click();
      });


      // === Paste gambar dari clipboard (Ctrl+V) ===
      document.addEventListener('paste', async function (e) {
        // Jangan handle paste jika fokus di input lain (seperti settings)
        const activeEl = document.activeElement;
        if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA') && activeEl !== messageInput) {
          return;
        }

        const items = (e.clipboardData || window.clipboardData)?.items;
        if (!items) return;

        const imageFiles = [];
        for (const item of items) {
          if (item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) imageFiles.push(file);
          }
        }

        if (imageFiles.length === 0) return; // Tidak ada gambar, biarkan paste teks berjalan normal

        // Cegah paste default untuk gambar
        e.preventDefault();

        // Cek apakah model mendukung vision
        const supportsVision = getCurrentModelSupportsVision();
        if (!supportsVision) {
          const modelName = modelInput ? (modelInput.options[modelInput.selectedIndex]?.text || modelInput.value) : 'model ini';
          showError(`Peringatan: ${modelName} mungkin tidak mendukung analisis gambar. Gambar tetap akan dikirim tapi mungkin tidak diproses.`);
          setTimeout(() => showError(''), 5000);
        }

        for (const file of imageFiles) {
          try {
            // Kompresi gambar otomatis
            const result = await compressImage(file);
            const fileName = 'paste-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.png';
            pendingAttachments.push({
              id: makeId(),
              name: fileName,
              type: file.type || 'image/png',
              dataUrl: result.dataUrl,
              compressed: result.compressed,
              originalSize: result.originalSize,
              finalSize: result.finalSize
            });

            if (result.compressed) {
              const saved = result.originalSize - result.finalSize;
              const savedPercent = ((saved / result.originalSize) * 100).toFixed(0);
              console.log(`[Ria AI] Gambar paste dikompres: ${fileName} (${formatFileSize(result.originalSize)} → ${formatFileSize(result.finalSize)}, hemat ${savedPercent}%)`);
            }
          } catch (err) {
            showError('Gagal membaca gambar dari clipboard');
          }
        }

        renderAttachments();
        messageInput.focus();
      });

      function syncModeUI() {
        if (imgGenBtn) {
          imgGenBtn.classList.toggle('active', imageMode);
          imgGenBtn.title = imageMode ? 'Mode gambar: AKTIF' : 'Mode gambar';
          imgGenBtn.setAttribute('aria-pressed', imageMode ? 'true' : 'false');
        }
        agentMode = true;
        if (tokenModeSelectEl) tokenModeSelectEl.value = tokenMode;
        messageInput.placeholder = imageMode
          ? 'Deskripsikan gambar yang ingin dibuat...'
          : 'Minta AI mengerjakan tugas (agent/tool)...';
      }

      if (imgGenBtn) imgGenBtn.addEventListener('click', function () {
        imageMode = !imageMode;
        localStorage.setItem('ria_ai_image_default', imageMode ? '1' : '0');
        syncModeUI();
      });
      if (agentModeDefaultEl) {
        agentModeDefaultEl.checked = true;
        agentModeDefaultEl.disabled = true;
        agentMode = true;
        localStorage.setItem('ria_ai_agent_default', '1');
        agentModeDefaultEl.addEventListener('change', function () {
          agentMode = true;
          agentModeDefaultEl.checked = true;
          localStorage.setItem('ria_ai_agent_default', '1');
          syncModeUI();
        });
      }
      if (tokenModeSelectEl) tokenModeSelectEl.addEventListener('change', function () {
        tokenMode = (tokenModeSelectEl.value === 'kompleks') ? 'kompleks' : 'hemat';
        localStorage.setItem('ria_token_mode', tokenMode);
      });

      if (forcePlanModeEl) {
        forcePlanModeEl.checked = !!forcePlanMode;
        forcePlanModeEl.addEventListener('change', function () {
          forcePlanMode = !!forcePlanModeEl.checked;
          try { localStorage.setItem('ria_ai_force_plan', forcePlanMode ? '1' : '0'); } catch {}
        });
      }

      syncModeUI();

      fileInput.addEventListener('change', async function () {
        await addFiles(fileInput.files);
        fileInput.value = '';
      });

      modelInput.addEventListener('change', function () {
        localStorage.setItem('ria_ai_model', modelInput.value || '');
        updateHeaderModel();
        try { updateModelManageHint(); } catch {}
        try { syncApiModelSelectToActive(); } catch {}
      });

      // Log tab sync
      (function initSettingsLog(){
        const out = document.getElementById('logOutput');
        const btn = document.getElementById('logRefreshBtn');
        const autoEl = document.getElementById('logAutoRefresh');
        const statusEl = document.getElementById('logStatus');
        if (!out) return;
        let timer = null;
        let loading = false;
        let lastMtime = null;

        async function loadLogs(force){
          if (loading) return;
          loading = true;
          try {
            const res = await fetch('/api/logs?tail=300', { cache: 'no-store' });
            const data = await res.json().catch(()=>({}));
            if (!res.ok || !data.ok) throw new Error((data && data.error) || 'Gagal membaca log');
            const nextMtime = data.mtime || null;
            const changed = force || nextMtime !== lastMtime;
            if (changed) {
              const nearBottom = (out.scrollTop + out.clientHeight) >= (out.scrollHeight - 40);
              out.textContent = data.content || '(log kosong)';
              if (nearBottom || lastMtime === null) out.scrollTop = out.scrollHeight;
              lastMtime = nextMtime;
            }
            const t = new Date();
            const hh = String(t.getHours()).padStart(2,'0');
            const mm = String(t.getMinutes()).padStart(2,'0');
            const ss = String(t.getSeconds()).padStart(2,'0');
            if (statusEl) statusEl.textContent = `Update ${hh}:${mm}:${ss} • ${Math.round((data.size||0)/1024)} KB`;
          } catch (e) {
            if (statusEl) statusEl.textContent = `Error: ${e.message || e}`;
          } finally {
            loading = false;
          }
        }

        function isLogTabActive(){
          const pane = document.querySelector('.settings-tab-pane[data-settings-pane="log"]');
          return !!(pane && !pane.hidden);
        }
        function syncTimer(){
          const shouldRun = isLogTabActive() && (!autoEl || autoEl.checked);
          if (shouldRun && !timer) {
            loadLogs(true);
            timer = setInterval(()=>{ if (isLogTabActive() && (!autoEl || autoEl.checked)) loadLogs(false); }, 2000);
          } else if (!shouldRun && timer) {
            clearInterval(timer); timer = null;
          }
        }

        if (btn) btn.addEventListener('click', ()=>loadLogs(true));
        const saveAsBtn = document.getElementById('logSaveAsBtn');
        if (saveAsBtn) saveAsBtn.addEventListener('click', async () => {
          try {
            const text = out ? String(out.textContent || '') : '';
            const d = new Date();
            const pad = (n) => String(n).padStart(2, '0');
            const stamp = `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
            const suggestedName = `riaai-log-${stamp}.txt`;

            if (window.showSaveFilePicker) {
              const handle = await window.showSaveFilePicker({
                suggestedName,
                types: [{ description: 'Text / Log', accept: { 'text/plain': ['.txt', '.log'] } }]
              });
              const writable = await handle.createWritable();
              await writable.write(text);
              await writable.close();
              if (statusEl) statusEl.textContent = `Log disimpan: ${handle.name || suggestedName}`;
              return;
            }

            const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = suggestedName;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            if (statusEl) statusEl.textContent = `Disimpan sebagai ${suggestedName}`;
          } catch (e) {
            if (e && e.name === 'AbortError') return; // user cancel dialog
            if (statusEl) statusEl.textContent = `Gagal save: ${e.message || e}`;
          }
        });
        if (autoEl) autoEl.addEventListener('change', syncTimer);
        window.addEventListener('settings-tab-changed', (e)=>{
          if (e && e.detail && e.detail.tab === 'log') { loadLogs(true); syncTimer(); }
          else syncTimer();
        });
        const settingsPanel = document.getElementById('settingsPanel');
        if (settingsPanel) {
          const obs = new MutationObserver(()=>{ if (!settingsPanel.hidden) syncTimer(); else { if (timer) { clearInterval(timer); timer=null; } } });
          obs.observe(settingsPanel, { attributes: true, attributeFilter: ['hidden'] });
        }
      })();

      // Saat app ditutup, minta server lokal berhenti (dengan grace period; dibatalkan jika ada request baru, mis. refresh).
      window.addEventListener('pagehide', (e) => {
        try {
          if (e && e.persisted) return;
          const payload = JSON.stringify({ reason: 'pagehide', delayMs: 4000 });
          const tok = encodeURIComponent(String(window.__RIA_LOCAL_TOKEN || ''));
          const url = '/api/shutdown' + (tok ? ('?token=' + tok) : '');
          if (navigator.sendBeacon) {
            const blob = new Blob([payload], { type: 'application/json' });
            navigator.sendBeacon(url, blob);
          } else {
            fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true }).catch(() => {});
          }
        } catch {}
      });

      // Skill/Tools tab: render otomatis dari window.RIA_AGENT_CONFIG.tools
      (function renderSkillTools(){
        const listEl = document.getElementById('skillToolList');
        const countEl = document.getElementById('skillToolCount');
        if (!listEl) return;
        const tools = (window.RIA_AGENT_CONFIG && Array.isArray(window.RIA_AGENT_CONFIG.tools)) ? window.RIA_AGENT_CONFIG.tools : [];
        const groups = [
          { label: 'File & Folder', names: new Set(['list_dir','file_info','read_file','read_file_range','write_file','append_file','edit_file','mkdir','delete_path','move_path','copy_path','search_files','search_text']) },
          { label: 'Coding / Project', names: new Set(['get_project_context','get_project_map','repo_map','project_index','list_symbols','find_definition','find_references','validate_file','format_file','apply_patch','patch_and_verify']) },
          { label: 'Eksekusi / Sistem', names: new Set(['run_python','run_cmd','run_ps1','run_task','shell_session_start','shell_session_run','shell_session_list','shell_session_close','start_app','system_info','list_processes','kill_process']) },
          { label: 'Web & Browser', names: new Set(['fetch_url','web_search','browser_automation']) },
          { label: 'Desktop Automation', names: new Set(['desktop_automation']) },
          { label: 'Dokumen / Output', names: new Set(['render_file','render_image','make_pdf','make_docx','make_pptx','make_chart','make_xlsx','download_file','generate_image','build_proposal_bundle']) },
          { label: 'Git', names: new Set(['git_status','git_diff','git_log','git_branch','git_add','git_commit','git_checkout','git_restore']) },
          { label: 'Cek / Build / Test', names: new Set(['verify_project','run_tests','run_lint','run_build','get_diagnostics']) },
          { label: 'Plan / Task / Resume', names: new Set(['create_plan','update_plan','get_plan','task_checkpoint','resume_task','task_update','task_list','task_get','get_tool_result']) },
        ];
        const byName = new Map();
        tools.forEach(t => { const fn = t && t.function ? t.function : {}; if (fn.name) byName.set(fn.name, fn); });
        const used = new Set();
        function esc(s){ return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
        function renderGroup(label, items){
          if (!items.length) return '';
          const rows = items.map(fn => `<div class="guide-item"><strong>${esc(fn.name)}</strong><span>${esc(fn.description || '-')}</span></div>`).join('');
          return `<div class="setting-group"><div class="setting-label">${esc(label)} <span class="setting-hint" style="font-weight:400">(${items.length})</span></div><div class="guide-list skill-guide-list">${rows}</div></div>`;
        }
        let html = '';
        groups.forEach(g => {
          const items = [];
          g.names.forEach(name => { const fn = byName.get(name); if (fn) { items.push(fn); used.add(name); } });
          html += renderGroup(g.label, items);
        });
        const others = [];
        tools.forEach(t => { const fn = t && t.function ? t.function : {}; if (fn.name && !used.has(fn.name)) others.push(fn); });
        html += renderGroup('Lainnya (otomatis)', others);
        listEl.innerHTML = html || '<div class="setting-group"><div class="setting-hint">Tidak ada tool terdeteksi.</div></div>';
        if (countEl) countEl.textContent = `Total: ${tools.length} tool terdeteksi. Daftar ini otomatis mengikuti agent-config.js.`;
      })();

      loadStatus();

      const addModelBtn = document.getElementById('addModelBtn');
      const newModelInput = document.getElementById('newModelInput');
      const deleteModelBtn = document.getElementById('deleteModelBtn');
      if (addModelBtn) addModelBtn.addEventListener('click', function () {
        const v = String((newModelInput && newModelInput.value) || '').trim();
        const hint = document.getElementById('modelManageHint');
        if (!v) { if (hint) hint.textContent = 'Isi ID model dulu (contoh: openai/gpt-4.1-mini).'; if (newModelInput) newModelInput.focus(); return; }
        const list = getCustomModels();
        if (!list.includes(v)) list.push(v);
        saveCustomModels(list);
        if (newModelInput) newModelInput.value = '';
        localStorage.setItem('ria_ai_model', v);
        setModelOptions(Array.from(modelInput.options).map(o => ({ id:o.value, label:o.textContent })), v);
        if (hint) hint.textContent = 'Model ditambahkan: ' + v;
        loadStatus().catch(()=>{});
      });
      if (newModelInput) newModelInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); if (addModelBtn) addModelBtn.click(); }
      });
      if (deleteModelBtn) deleteModelBtn.addEventListener('click', function () {
        const cur = String((modelInput && modelInput.value) || '').trim();
        const hint = document.getElementById('modelManageHint');
        if (!cur || !isCustomModel(cur)) { if (hint) hint.textContent = 'Pilih model custom dulu untuk dihapus.'; return; }
        const list = getCustomModels().filter(m => m !== cur);
        saveCustomModels(list);
        const fallback = (modelInput.options && modelInput.options.length) ? Array.from(modelInput.options).map(o=>o.value).find(v => v && v !== cur) : '';
        localStorage.setItem('ria_ai_model', fallback || '');
        setModelOptions(Array.from(modelInput.options).map(o => ({ id:o.value, label:o.textContent })).filter(o=>o.id!==cur), fallback || '');
        if (hint) hint.textContent = 'Model dihapus: ' + cur;
        loadStatus().catch(()=>{});
      });

      sendBtn.addEventListener('click', () => {
        if (isSending) {
          agentStop = true;
          try { activeChatAbort?.abort(); } catch {}
          return;
        }
        sendMessage();
      });

      messageInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          sendMessage();
        }
      });

      messageInput.addEventListener('input', function () {
        this.style.height = '42px';
        this.style.height = Math.min(this.scrollHeight, 160) + 'px';
      });

      logoutBtn.addEventListener('click', function () {
        const token = localStorage.getItem('ria_ai_token') || '';
        localStorage.removeItem('ria_ai_logged_in');
        localStorage.removeItem('ria_ai_username');
        localStorage.removeItem('ria_ai_token');
        try {
          fetch('/api/auth/logout', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token })
          }).catch(() => {});
        } catch {}
        window.location.href = '/';
      });

      newChatBtn.addEventListener('click', function () {
        startNewChat();
        closeSidebar();
      });

      async function deleteAllChatsHistory() {
        if (!confirm('Hapus semua history chat? Semua riwayat akan dipindahkan ke folder trash.')) return;
        try {
          const res = await fetch('/api/chats', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ confirm: 'DELETE_ALL' })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok) {
            alert((data && data.error) || 'Gagal menghapus history.');
            return;
          }
        } catch (e) {
          alert('Gagal menghapus history: ' + (e.message || e));
          return;
        }
        startNewChat(false);
        await loadChatList();
        closeSettings();
      }

      function setBackupExportStatus(msg, isErr) {
        const el = document.getElementById('backupExportStatus');
        if (!el) return;
        el.textContent = msg || '';
        el.style.color = isErr ? '#d46a6a' : '';
      }

      function collectBrowserSettingsForBackup() {
        const keys = [
          'ria_theme','ria_chat_model','ria_chat_runtime','ria_chat_web','ria_chat_think','ria_chat_agent','ria_chat_token_mode','ria_chat_policy_accepted','ria_workspace_dir','ria_agent_cfg','ria_logs_tab','ria_max_steps','ria_max_tools','ria_show_reasoning','ria_image_include_chat','ria_allow_commands','ria_folder_scope','ria_sandbox_mode','ria_mode','ria_tone','ria_api_base','ria_api_default_model','ria_lang'
        ];
        const out = { exportedAt: new Date().toISOString(), localStorage: {}, note: 'Backup settings browser (localStorage). Tidak termasuk API key server.' };
        for (const k of keys) {
          try {
            const v = localStorage.getItem(k);
            if (v !== null) out.localStorage[k] = v;
          } catch {}
        }
        // also capture any ria_* keys not listed
        try {
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k || !k.startsWith('ria_')) continue;
            if (out.localStorage[k] === undefined) out.localStorage[k] = localStorage.getItem(k);
          }
        } catch {}
        return out;
      }

      async function downloadBlobResponse(res, fallbackName) {
        const blob = await res.blob();
        const cd = String(res.headers.get('content-disposition') || '');
        const m = cd.match(/filename="([^"]+)"/i);
        const name = (m && m[1]) || fallbackName || 'download.bin';
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return name;
      }

      async function backupAllChatsAndSettings() {
        try {
          setBackupExportStatus('Membuat backup ZIP...');
          const settings = collectBrowserSettingsForBackup();
          const res = await fetch('/api/backup.zip', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ settings })
          });
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            throw new Error((data && data.error) || ('HTTP ' + res.status));
          }
          const name = await downloadBlobResponse(res, 'ria-backup.zip');
          setBackupExportStatus('Backup selesai: ' + name);
        } catch (e) {
          setBackupExportStatus('Gagal backup: ' + (e && e.message ? e.message : e), true);
        }
      }

      async function exportCurrentChat(format) {
        const chatId = currentChatId || '';
        if (!chatId) { setBackupExportStatus('Belum ada chat aktif untuk diexport.', true); return; }
        try {
          setBackupExportStatus('Menyiapkan export ' + String(format).toUpperCase() + '...');
          if (format === 'pdf') {
            const res = await fetch('/api/chats/export-pdf', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ chatId })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.ok) throw new Error((data && data.error) || ('HTTP ' + res.status));
            setBackupExportStatus('PDF dibuat: ' + (data.path || 'OK'));
            // open preview/download link if available
            if (data.path) {
              const link = '/api/file-preview?path=' + encodeURIComponent(data.path) + '&download=1';
              const a = document.createElement('a'); a.href = link; a.download = ''; document.body.appendChild(a); a.click(); a.remove();
            }
            return;
          }
          const res = await fetch('/api/chats/' + encodeURIComponent(chatId) + '/export?format=' + encodeURIComponent(format));
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            throw new Error((data && data.error) || ('HTTP ' + res.status));
          }
          const name = await downloadBlobResponse(res, 'chat-' + chatId + '.' + (format === 'json' ? 'json' : 'md'));
          setBackupExportStatus('Export selesai: ' + name);
        } catch (e) {
          setBackupExportStatus('Gagal export: ' + (e && e.message ? e.message : e), true);
        }
      }

      if (clearBtn) clearBtn.addEventListener('click', deleteAllChatsHistory);
      const clearHistorySidebarBtn = document.getElementById('clearHistorySidebarBtn');
      if (clearHistorySidebarBtn) clearHistorySidebarBtn.addEventListener('click', deleteAllChatsHistory);
      const backupAllBtn = document.getElementById('backupAllBtn');
      if (backupAllBtn) backupAllBtn.addEventListener('click', backupAllChatsAndSettings);
      const exportChatMdBtn = document.getElementById('exportChatMdBtn');
      if (exportChatMdBtn) exportChatMdBtn.addEventListener('click', () => exportCurrentChat('md'));
      const exportChatJsonBtn = document.getElementById('exportChatJsonBtn');
      if (exportChatJsonBtn) exportChatJsonBtn.addEventListener('click', () => exportCurrentChat('json'));
      const exportChatPdfBtn = document.getElementById('exportChatPdfBtn');
      if (exportChatPdfBtn) exportChatPdfBtn.addEventListener('click', () => exportCurrentChat('pdf'));

      function applyTheme(theme) {
        const t = ['senja', 'dark', 'elegan'].includes(theme) ? theme : 'senja';
        document.documentElement.setAttribute('data-theme', t);
        localStorage.setItem('ria_theme', t);
        const sel = document.getElementById('themeSelect');
        if (sel && sel.value !== t) sel.value = t;
      }

      function openSettings() {
        if (settingsPanel) settingsPanel.hidden = false;
        try { loadApiConfig(); } catch {}
        try {
          if (window.__riaBrowserEmbedActive && window.riaDesktop && window.riaDesktop.browserSetBounds) {
            window.__riaBrowserHiddenBySettings = true;
            window.riaDesktop.browserSetBounds({ x: 0, y: 0, width: 0, height: 0, mode: 'desktop' }).catch(() => {});
          }
        } catch {}
      }
      function closeSettings() {
        if (settingsPanel) settingsPanel.hidden = true;
        try {
          if (window.__riaBrowserHiddenBySettings && window.__riaBrowserEmbedActive) {
            window.__riaBrowserHiddenBySettings = false;
            if (typeof window.__riaBrowserEmbedSync === 'function') window.__riaBrowserEmbedSync();
          } else {
            window.__riaBrowserHiddenBySettings = false;
          }
        } catch {}
      }

      settingsBtn.addEventListener('click', function(){ closeSidebar(); openSettings(); });
      if (settingsClose) settingsClose.addEventListener('click', closeSettings);
      // API config (api.json) editor - simple flat model structure
      let apiConfigState = { default: 'openrouter/auto', models: [] };
      let apiSelectedIndex = 0;
      function apiCfgEl(id){ return document.getElementById(id); }
      function apiCfgStatus(msg, isErr){ const el=apiCfgEl('apiCfgStatus'); if(!el) return; el.textContent=msg||''; el.style.color=isErr?'#d46a6a':'var(--muted)'; }
      function apiEnsureShape(){
        if (!apiConfigState || typeof apiConfigState !== 'object') apiConfigState = { default: '', models: [] };
        if (!Array.isArray(apiConfigState.models)) apiConfigState.models = [];
        if (!apiConfigState.models.length) {
          apiConfigState.models = [{ name: 'Model', url: 'https://openrouter.ai/api/v1/chat/completions', apiKey: '', id: '' }];
        }
        apiConfigState.models = apiConfigState.models.map((m, i) => ({
          name: String((m && m.name) || (m && m.label) || (m && m.id) || ('Model ' + (i+1))).trim(),
          url: String((m && (m.url || m.baseUrl)) || '').trim(),
          apiKey: String((m && (m.apiKey || m.key)) || '').trim(),
          id: String((m && (m.id || m.model)) || '').trim(),
          imageModel: String((m && m.imageModel) || '').trim(),
        }));
        if (apiSelectedIndex >= apiConfigState.models.length) apiSelectedIndex = Math.max(0, apiConfigState.models.length - 1);
        if (apiSelectedIndex < 0) apiSelectedIndex = 0;
        // Default selalu mengikuti model pertama agar tidak crash saat edit/hapus.
        apiConfigState.default = String((apiConfigState.models[0] && apiConfigState.models[0].id) || '').trim();
      }
      function apiCurrent(){ apiEnsureShape(); return apiConfigState.models[apiSelectedIndex]; }
      function apiRenderSelect(){
        apiEnsureShape();
        const sel = apiCfgEl('apiModelSelect');
        if (!sel) return;
        const cur = apiSelectedIndex;
        sel.innerHTML = '';
        apiConfigState.models.forEach((m, i) => {
          const opt = document.createElement('option');
          opt.value = String(i);
          const label = (m.name && m.name !== m.id) ? (m.name + ' (' + m.id + ')') : (m.id || m.name || ('Model ' + (i+1)));
          opt.textContent = label;
          sel.appendChild(opt);
        });
        sel.value = String(Math.min(cur, apiConfigState.models.length - 1));
      }
      function apiRenderForm(){
        apiEnsureShape();
        const m = apiCurrent();
        const set = (id, val) => { const el = apiCfgEl(id); if (el) el.value = val || ''; };
        set('apiFieldName', m.name);
        set('apiFieldBaseUrl', m.url);
        set('apiFieldApiKey', m.apiKey);
        set('apiFieldModelId', m.id);
        set('apiFieldImageModel', m.imageModel);
        set('apiCfgDefaultModel', apiConfigState.default);
        const defEl = apiCfgEl('apiCfgDefaultModel');
        if (defEl) { defEl.readOnly = true; defEl.title = 'Default otomatis mengikuti model pertama di daftar.'; }
      }
      function apiCollectForm(){
        apiEnsureShape();
        const m = apiCurrent();
        const get = (id) => { const el = apiCfgEl(id); return el ? String(el.value || '').trim() : ''; };
        m.name = get('apiFieldName') || m.name || 'Model';
        m.url = get('apiFieldBaseUrl');
        m.apiKey = get('apiFieldApiKey');
        m.id = get('apiFieldModelId');
        m.imageModel = get('apiFieldImageModel');
        // Default dikunci ke model pertama (aman saat edit/hapus).
        apiConfigState.default = String((apiConfigState.models[0] && apiConfigState.models[0].id) || '').trim();
        const defEl = apiCfgEl('apiCfgDefaultModel');
        if (defEl) { defEl.value = apiConfigState.default; defEl.readOnly = true; }
      }
      function apiSyncSidebarModels(){
        const sel = document.getElementById('modelInput');
        if (!sel) return;
        const savedPref = localStorage.getItem('ria_ai_model') || '';
        const cur = savedPref || sel.value || '';
        sel.innerHTML = '';
        apiConfigState.models.forEach((m) => {
          if (!m.id) return;
          const opt = document.createElement('option');
          opt.value = m.id + '||' + (m.name || '');
          opt.textContent = (m.name && m.name !== m.id) ? (m.name + ' (' + m.id + ')') : (m.id || m.name);
          sel.appendChild(opt);
        });
        const opts = Array.from(sel.options);
        const findMatch = (v) => {
          if (!v) return null;
          // exact
          let m = opts.find(o => o.value === v); if (m) return m;
          // saved as plain id, option is id||name
          m = opts.find(o => o.value.startsWith(v + '||') || o.value === v); if (m) return m;
          // saved as id||name, match by id prefix
          const idPart = String(v).split('||')[0].trim();
          if (idPart) m = opts.find(o => o.value.startsWith(idPart + '||') || o.value === idPart); if (m) return m;
          return null;
        };
        const matched = findMatch(cur);
        if (matched) sel.value = matched.value;
        else if (opts.length) {
          const def = apiConfigState.default || '';
          const defMatch = findMatch(def);
          sel.value = defMatch ? defMatch.value : opts[0].value;
        }
        try { localStorage.setItem('ria_ai_model', sel.value || ''); } catch {}
        try { if (typeof updateModelManageHint === 'function') updateModelManageHint(); } catch {}
        try { if (typeof updateHeaderModel === 'function') updateHeaderModel(); } catch {}
      }
      function syncApiModelSelectToActive(){
        const sel = apiCfgEl('apiModelSelect');
        if (!sel || !Array.isArray(apiConfigState.models)) return;
        const active = String(localStorage.getItem('ria_ai_model') || (modelInput && modelInput.value) || '').trim();
        const activeId = active.split('||')[0].trim();
        let idx = -1;
        if (activeId) idx = apiConfigState.models.findIndex(m => String(m.id||'').trim() === activeId);
        if (idx < 0 && active) idx = apiConfigState.models.findIndex(m => (String(m.id||'').trim() + '||' + String(m.name||'').trim()) === active);
        if (idx >= 0) {
          apiSelectedIndex = idx;
          if (sel.value !== String(idx)) sel.value = String(idx);
          apiRenderForm();
        }
      }
      function setActiveModelFromConfigIndex(idx){
        apiEnsureShape();
        const m = apiConfigState.models[idx];
        if (!m || !m.id) return;
        const val = m.id + '||' + (m.name || '');
        try { localStorage.setItem('ria_ai_model', val); } catch {}
        // update sidebar modelInput
        if (modelInput) {
          const opts = Array.from(modelInput.options || []);
          let match = opts.find(o => o.value === val);
          if (!match) match = opts.find(o => o.value === m.id || String(o.value||'').startsWith(m.id + '||'));
          if (match) modelInput.value = match.value;
          else {
            // rebuild options from config state to keep consistent
            apiSyncSidebarModels();
            const opts2 = Array.from(modelInput.options || []);
            match = opts2.find(o => o.value === val) || opts2.find(o => String(o.value||'').startsWith(m.id + '||'));
            if (match) modelInput.value = match.value;
          }
        }
        try { updateHeaderModel(); } catch {}
        try { updateModelManageHint(); } catch {}
      }
      function apiRenderAll(){ apiRenderSelect(); apiRenderForm(); apiSyncSidebarModels(); try { syncApiModelSelectToActive(); } catch {} }

      async function loadApiConfig(){
        try {
          apiCfgStatus('Memuat config...');
          const res = await fetch('/api/config', { cache:'no-store' });
          const data = await res.json().catch(()=>({}));
          if (!res.ok || !data.ok) throw new Error(data.error || ('HTTP '+res.status));
          const cfg = data.config || {};
          if (Array.isArray(cfg.models)) {
            apiConfigState = { default: String(cfg.default || cfg.defaultModel || 'openrouter/auto'), models: cfg.models };
          } else if (Array.isArray(cfg.keys)) {
            const flat = [];
            cfg.keys.forEach(k => {
              const models = Array.isArray(k.models) && k.models.length ? k.models : [{id:'',label:k.name||''}];
              models.forEach(m => {
                const id = typeof m === 'string' ? m : String((m&& (m.id||m.model)) || '');
                const label = typeof m === 'object' && m ? String(m.label || m.name || id) : id;
                flat.push({ name: label || k.name || id, url: k.baseUrl || k.url || '', apiKey: k.apiKey || '', id, imageModel: (m&&m.imageModel) || k.imageModel || '' });
              });
            });
            apiConfigState = { default: String(cfg.defaultModel || cfg.default || 'openrouter/auto'), models: flat };
          } else {
            apiConfigState = { default: 'openrouter/auto', models: [] };
          }
          apiEnsureShape();
          const pth = apiCfgEl('apiCfgPath'); if (pth) { pth.textContent = data.path || ''; pth.title = data.path || ''; }
          apiRenderAll();
          apiCfgStatus('Config dimuat.');
        } catch (err) {
          apiCfgStatus('Gagal memuat config: ' + ((err && err.message) ? err.message : err) + ' (pastikan server Ria AI aktif)', true);
        }
      }

      async function saveApiConfig(){
        try {
          apiCollectForm();
          apiEnsureShape();
          apiCfgStatus('Menyimpan...');
          const payload = { config: { default: String(apiConfigState.default || '').trim(), models: apiConfigState.models } };
          const res = await fetch('/api/config', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(payload) });
          const data = await res.json().catch(()=>({}));
          if (!res.ok || !data.ok) throw new Error(data.error || ('HTTP '+res.status));
          const cfg = data.config || payload.config;
          apiConfigState = { default: String(cfg.default || cfg.defaultModel || apiConfigState.default || ''), models: Array.isArray(cfg.models) ? cfg.models : apiConfigState.models };
          apiEnsureShape();
          const pth = apiCfgEl('apiCfgPath'); if (pth) { pth.textContent = data.path || ''; pth.title = data.path || ''; }
          apiRenderAll();
          apiCfgStatus('Tersimpan ke api.json.');
          try { loadStatus(); } catch {}
        } catch (err) {
          apiCfgStatus('Gagal menyimpan: ' + ((err && err.message) ? err.message : err) + ' (pastikan server Ria AI aktif)', true);
        }
      }

      (function bindApiConfig(){
        const addBtn = apiCfgEl('apiCfgAddModel');
        const delBtn = apiCfgEl('apiCfgDeleteModel');
        const reloadBtn = apiCfgEl('apiCfgReload');
        const saveBtn = apiCfgEl('apiCfgSave');
        const sel = apiCfgEl('apiModelSelect');
        if (sel) sel.addEventListener('change', () => {
          apiCollectForm();
          apiSelectedIndex = parseInt(sel.value || '0', 10) || 0;
          apiRenderForm();
          try { setActiveModelFromConfigIndex(apiSelectedIndex); } catch {}
        });
        if (addBtn) addBtn.addEventListener('click', async () => {
          apiCollectForm();
          apiConfigState.models.push({ name: 'Model Baru', url: 'https://openrouter.ai/api/v1/chat/completions', apiKey: '', id: '', imageModel: '' });
          apiSelectedIndex = apiConfigState.models.length - 1;
          apiRenderAll();
          apiCfgStatus('Model baru ditambahkan. Isi lalu klik Simpan.');
          const nameEl = apiCfgEl('apiFieldName'); if (nameEl) { nameEl.focus(); nameEl.select(); }
        });
        if (delBtn) delBtn.addEventListener('click', async () => {
          apiCollectForm();
          apiEnsureShape();
          if (apiConfigState.models.length <= 1) { apiCfgStatus('Minimal harus ada 1 model.', true); return; }
          const removed = apiConfigState.models.splice(apiSelectedIndex, 1)[0];
          apiSelectedIndex = Math.max(0, apiSelectedIndex - 1);
          apiEnsureShape();
          try {
            apiCfgStatus('Menghapus...');
            const payload = { config: { default: String(apiConfigState.default || '').trim(), models: apiConfigState.models } };
            const res = await fetch('/api/config', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(payload) });
            const data = await res.json().catch(()=>({}));
            if (!res.ok || !data.ok) throw new Error(data.error || ('HTTP '+res.status));
            const cfg = data.config || payload.config;
            apiConfigState = { default: String(cfg.default || cfg.defaultModel || apiConfigState.default || ''), models: Array.isArray(cfg.models) ? cfg.models : apiConfigState.models };
            apiEnsureShape();
            apiRenderAll();
            apiCfgStatus('Model "' + ((removed && (removed.name || removed.id)) || '') + '" dihapus dan disimpan.');
            try { loadStatus(); } catch {}
          } catch (err) {
            apiCfgStatus('Gagal hapus: ' + ((err && err.message) ? err.message : err) + ' (pastikan server Ria AI aktif)', true);
          }
        });
        if (reloadBtn) reloadBtn.addEventListener('click', loadApiConfig);
        if (saveBtn) saveBtn.addEventListener('click', saveApiConfig);
      })();

      // settings tabs
      (function(){
        const tabs = Array.from(document.querySelectorAll('.settings-tab[data-settings-tab]'));
        const panes = Array.from(document.querySelectorAll('.settings-tab-pane[data-settings-pane]'));
        const paneTitleEl = document.getElementById('settingsPaneTitle');
        const paneSubEl = document.getElementById('settingsPaneSub');
        const paneIconEl = document.getElementById('settingsPaneIcon');
        const meta = {
          api: { title: 'API & Model', sub: 'Atur koneksi model dan kunci API' },
          mode: { title: 'Mode', sub: 'Atur perilaku respons dan mode kerja agent' },
          tampilan: { title: 'Tampilan', sub: 'Atur tema dan tampilan aplikasi' },
          workspace: { title: 'Workspace', sub: 'Atur folder kerja dan file project' },
          log: { title: 'Log', sub: 'Pantau log aplikasi dan proses' },
          skill: { title: 'Skill', sub: 'Lihat kemampuan dan tool yang tersedia' },
          guide: { title: 'Panduan', sub: 'Bantuan singkat cara penggunaan' },
          about: { title: 'About', sub: 'Informasi aplikasi Ria AI' }
        };
        function activate(name){
          tabs.forEach(btn=>{
            const on = btn.getAttribute('data-settings-tab')===name;
            btn.classList.toggle('active', on);
            btn.style.background = on ? 'var(--bg-soft)' : '';
            btn.style.borderColor = on ? 'var(--text)' : '';
          });
          panes.forEach(p=>{
            const on = p.getAttribute('data-settings-pane')===name;
            p.hidden = !on;
            p.style.display = on ? 'grid' : 'none';
          });
          const activeBtn = tabs.find(b => b.getAttribute('data-settings-tab') === name) || tabs[0];
          const m = meta[name] || { title: (activeBtn?.textContent || 'Pengaturan').trim(), sub: '' };
          if (paneTitleEl) paneTitleEl.textContent = m.title;
          if (paneSubEl) paneSubEl.textContent = m.sub;
          if (paneIconEl) {
            const icon = activeBtn ? activeBtn.querySelector('.settings-tab-icon svg') : null;
            if (icon) paneIconEl.innerHTML = icon.outerHTML;
          }
          if (name === 'api') { try { loadApiConfig(); } catch {} }
        }
        const _origActivate = activate;
        activate = function(name){
          _origActivate(name);
          window.dispatchEvent(new CustomEvent('settings-tab-changed', { detail: { tab: name } }));
        };
        tabs.forEach(btn=>btn.addEventListener('click', ()=>activate(btn.getAttribute('data-settings-tab')||'api')));
        activate('api');
      })();
      if (settingsBackdrop) settingsBackdrop.addEventListener('click', closeSettings);
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && settingsPanel && !settingsPanel.hidden) closeSettings();
      });
      const themeSelect = document.getElementById('themeSelect');
      if (themeSelect) {
        themeSelect.addEventListener('change', function () {
          applyTheme(themeSelect.value);
        });
      }


      const agentUnlimitedEl = document.getElementById('agentUnlimited');
      function getAgentLimits(){
        const unlimited = localStorage.getItem('ria_agent_unlimited') === '1';
        if (unlimited) return { maxSteps: Infinity, maxTools: Infinity, unlimited: true };
        const s = parseInt(localStorage.getItem('ria_agent_max_steps') || '18', 10);
        const p = parseInt(localStorage.getItem('ria_agent_max_tools') || '40', 10);
        return {
          maxSteps: Number.isFinite(s) && s > 0 ? Math.min(100, s) : 18,
          maxTools: Number.isFinite(p) && p > 0 ? Math.min(200, p) : 40,
          unlimited: false,
        };
      }
      function loadAgentLimitSettings(){
        const unlimited = localStorage.getItem('ria_agent_unlimited') === '1';
        if (agentUnlimitedEl) agentUnlimitedEl.checked = unlimited;
      }
      function saveAgentLimitSettings(){
        const unlimited = !!(agentUnlimitedEl && agentUnlimitedEl.checked);
        localStorage.setItem('ria_agent_unlimited', unlimited ? '1' : '0');
      }
      if (agentUnlimitedEl) agentUnlimitedEl.addEventListener('change', saveAgentLimitSettings);

      async function ensurePermission(kind, detail){
        // Gate utama automasi ada di setting (Allow Desktop & Browser Automation).
        // Jika sudah dicentang, jangan munculkan konfirmasi berulang.
        if (kind === 'automation') {
          if (allowDesktopAutomationEl && allowDesktopAutomationEl.checked) return true;
          const msg = 'Automasi desktop/browser belum diaktifkan di Pengaturan.\nAktifkan dulu di Pengaturan > Akses PC.\n\nAksi: ' + String(detail || '').slice(0, 400);
          try { alert(msg); } catch {}
          return false;
        }
        return true;
      }

      applyTheme(localStorage.getItem('ria_theme') || 'senja');
      loadAgentLimitSettings();

      const resetSettingsBtn = document.getElementById('resetSettingsBtn');
      if (resetSettingsBtn) resetSettingsBtn.addEventListener('click', async () => {
        const ok = confirm(getLang()==='en' ? 'Reset all settings to default? (Chat history will not be deleted)' : 'Reset semua pengaturan ke default? (Riwayat chat tidak dihapus)');
        if (!ok) return;
        const keys = [
          'ria_ai_theme_v1','ria_theme','ria_ai_lang','ria_ai_web_default_v2','ria_ai_agent_default','ria_ai_agent_default_v1','ria_token_mode','ria_ai_force_plan',
          'ria_agent_max_steps','ria_agent_max_tools','ria_agent_unlimited','ria_ai_model','ria_right_panel_width'
        ];
        keys.forEach(k => { try { localStorage.removeItem(k); } catch {} });
        try {
          await fetch('/api/settings', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ security:{ sandbox:true, fullAccess:false, allowedRoots:["D:/ai"] }, workspaceDir:"D:/ai/workspace" }) });
        } catch {}
        // apply defaults to UI
        try { applyTheme('senja'); } catch {}
        try { applyLanguage('id'); } catch {}

        try { if (agentModeDefaultEl) { agentModeDefaultEl.checked=true; agentMode=true; localStorage.setItem('ria_ai_agent_default','1'); } } catch {}
        try { if (tokenModeSelectEl) { tokenModeSelectEl.value='hemat'; tokenMode='hemat'; localStorage.setItem('ria_token_mode','hemat'); } } catch {}
        try { if (forcePlanModeEl) { forcePlanModeEl.checked=false; forcePlanMode=false; localStorage.setItem('ria_ai_force_plan','0'); } } catch {}
        try { if (typeof syncModeUI === 'function') syncModeUI(); } catch {}
        try { if (agentUnlimitedEl) agentUnlimitedEl.checked=false; localStorage.setItem('ria_agent_unlimited','0'); localStorage.setItem('ria_agent_max_steps','18'); localStorage.setItem('ria_agent_max_tools','40'); } catch {}
        try { localStorage.removeItem('ria_ai_model'); } catch {}
        try { await loadAppSettings(); } catch {}
        alert(getLang()==='en' ? 'Settings reset to default.' : 'Pengaturan dikembalikan ke default.');
      });
      function applyRightPanelWidth(px){
        const min = 260;
        const max = Math.min(window.innerWidth * 0.6, 760);
        const w = Math.max(min, Math.min(max, px));
        document.documentElement.style.setProperty('--right-panel-width', w + 'px');
        localStorage.setItem('ria_right_panel_width', String(Math.round(w)));
      }
      function syncRightPanelBtn(){
        const open = rightPanel && rightPanel.classList.contains('open');
        if (rightPanelOpenBtn) rightPanelOpenBtn.style.visibility = open ? 'hidden' : 'visible';
        if (rightResizeHandle) rightResizeHandle.classList.toggle('show', !!open);
      }
      function syncDesktopBrowserEmbedVisibility(){
        try {
          if (!(window.riaDesktop && window.riaDesktop.isDesktop)) return;
          const open = rightPanel.classList.contains('open');
          const tab = getActiveWsTab();
          const showEmbed = open && tab && tab.type === 'web' && /^https?:\/\//i.test(String(tab.address||''));
          if (!showEmbed) {
            window.__riaBrowserEmbedActive = false;
            window.__riaBrowserEmbedSync = null;
            try { window.__riaBrowserEmbedRO && window.__riaBrowserEmbedRO.disconnect(); } catch {}
            window.__riaBrowserEmbedRO = null;
            if (window.__riaBrowserEmbedResizeHandler) window.removeEventListener('resize', window.__riaBrowserEmbedResizeHandler);
            if (window.__riaBrowserEmbedMouseUpHandler) document.removeEventListener('mouseup', window.__riaBrowserEmbedMouseUpHandler);
            window.__riaBrowserEmbedResizeHandler = null;
            window.__riaBrowserEmbedMouseUpHandler = null;
            if (window.riaDesktop.browserHide) window.riaDesktop.browserHide().catch(()=>{});
            return;
          }
          // Jangan re-render (bisa loop/freeze). Cukup sync bounds atau mount sekali.
          if (typeof window.__riaBrowserEmbedSync === 'function') {
            window.__riaBrowserEmbedSync();
          } else {
            renderWsTabs(); renderWsContent();
          }
        } catch {}
      }
      function openRightPanel(){ rightPanel.classList.add('open'); syncRightPanelBtn(); setTimeout(syncDesktopBrowserEmbedVisibility, 60); }
      function closeRightPanel(){ rightPanel.classList.remove('open'); syncRightPanelBtn(); syncDesktopBrowserEmbedVisibility(); }
      function toggleRightPanel(){ rightPanel.classList.toggle('open'); syncRightPanelBtn(); setTimeout(syncDesktopBrowserEmbedVisibility, 60); }

      const sidebarCollapseBtn = document.getElementById('sidebarCollapseBtn');
      function applySidebarCollapsed(collapsed) {
        if (!sidebarEl) return;
        const isMobile = window.matchMedia('(max-width: 900px)').matches;
        const isCollapsed = !!collapsed && !isMobile;
        sidebarEl.classList.toggle('collapsed', isCollapsed);
        if (leftResizeHandle) {
          leftResizeHandle.classList.toggle('show', !isMobile); // tetap tampil sebagai garis pemisah
          leftResizeHandle.style.cursor = isCollapsed ? 'default' : 'col-resize';
          leftResizeHandle.dataset.locked = isCollapsed ? '1' : '0';
        }
        localStorage.setItem('ria_sidebar_collapsed', collapsed ? '1' : '0');
      }
      if (sidebarCollapseBtn) sidebarCollapseBtn.addEventListener('click', function (e) {
        if (!e.target.closest('.mi')) return;
        const isMobile = window.matchMedia('(max-width: 900px)').matches;
        if (isMobile) { openSidebar(); return; }
        const next = !sidebarEl.classList.contains('collapsed');
        applySidebarCollapsed(next);
      });
      applySidebarCollapsed(localStorage.getItem('ria_sidebar_collapsed') === '1');
      window.addEventListener('resize', () => applySidebarCollapsed(localStorage.getItem('ria_sidebar_collapsed') === '1'));

      // Icon actions while sidebar is collapsed
      const sidebarModelIcon = document.getElementById('sidebarModelIcon');
      const sidebarWorkspaceIcon = document.getElementById('sidebarWorkspaceIcon');
      const sidebarHistoryIcon = document.getElementById('sidebarHistoryIcon');
      function isSidebarCollapsed() { return !!(sidebarEl && sidebarEl.classList.contains('collapsed')); }
      if (sidebarModelIcon) sidebarModelIcon.addEventListener('click', function (e) {
        if (!isSidebarCollapsed()) return;
        e.preventDefault(); e.stopPropagation();
        const sel = document.getElementById('modelInput');
        const wrap = sidebarModelIcon.closest('.side-group-model')?.querySelector('.field-inline');
        if (!sel) return;
        // show as temporary popover (field-inline is hidden in collapsed mode)
        if (wrap) {
          const r = sidebarModelIcon.getBoundingClientRect();
          wrap.style.setProperty('display','block','important');
          wrap.style.position = 'fixed';
          wrap.style.left = (r.right + 8) + 'px';
          wrap.style.top = (r.top - 4) + 'px';
          wrap.style.zIndex = '9999';
          wrap.style.width = '240px';
          wrap.style.background = 'var(--panel, #1a1a1a)';
          wrap.style.padding = '6px';
          wrap.style.border = '1px solid var(--border,#333)';
          wrap.style.borderRadius = '10px';
          wrap.style.boxShadow = '0 8px 24px rgba(0,0,0,.35)';
          const cleanup = () => {
            wrap.style.removeProperty('display');
            wrap.style.position = '';
            wrap.style.left = '';
            wrap.style.top = '';
            wrap.style.zIndex = '';
            wrap.style.width = '';
            wrap.style.background = '';
            wrap.style.padding = '';
            wrap.style.border = '';
            wrap.style.borderRadius = '';
            wrap.style.boxShadow = '';
            sel.removeEventListener('change', cleanup);
            sel.removeEventListener('blur', delayedCleanup);
            document.removeEventListener('mousedown', outside);
          };
          const delayedCleanup = () => setTimeout(cleanup, 150);
          const outside = (ev) => { if (!wrap.contains(ev.target) && !sidebarModelIcon.contains(ev.target)) cleanup(); };
          sel.addEventListener('change', cleanup, { once: true });
          sel.addEventListener('blur', delayedCleanup, { once: true });
          setTimeout(() => document.addEventListener('mousedown', outside, { once: true }), 0);
        }
        if (typeof sel.showPicker === 'function') { try { sel.showPicker(); return; } catch {} }
        sel.focus();
      });
      if (sidebarWorkspaceIcon) sidebarWorkspaceIcon.addEventListener('click', function (e) {
        if (!isSidebarCollapsed()) return;
        e.preventDefault(); e.stopPropagation();
        const btn = document.getElementById('pickWorkspaceBtn');
        if (btn) btn.click();
      });
      if (sidebarHistoryIcon) sidebarHistoryIcon.addEventListener('click', function (e) {
        if (!isSidebarCollapsed()) return;
        e.preventDefault(); e.stopPropagation();
        applySidebarCollapsed(false);
      });

      if (menuBtn) menuBtn.addEventListener('click', openSidebar);
      if (sidebarBackdrop) sidebarBackdrop.addEventListener('click', closeSidebar);
      if (rightPanelOpenBtn) rightPanelOpenBtn.addEventListener('click', toggleRightPanel);
      if (rightPanelBtnMobile) rightPanelBtnMobile.addEventListener('click', toggleRightPanel);
      if (rightPanelClose) rightPanelClose.addEventListener('click', closeRightPanel);
      const wsNewEmptyTabBtn = document.getElementById('wsNewEmptyTabBtn');
      if (wsNewEmptyTabBtn) wsNewEmptyTabBtn.addEventListener('click', () => {
        activeWsTabId = null;
        renderWsTabs(); renderWsContent();
        try { (document.getElementById('wsSmartInputCenter') || document.getElementById('wsSmartInput'))?.focus(); } catch {}
      });

      // Smart open (URL / path / text) - used by centered empty-state input
      function openSmartInputValue(rawVal) {
        const raw = String(rawVal || '').trim();
        if (!raw) return;
        // URL
        if (/^https?:\/\//i.test(raw)) { openWebTab(raw, raw, ''); openRightPanel(); return; }
        // File/folder path heuristics
        const isWinPath = /^[a-zA-Z]:[\\/]/.test(raw) || raw.startsWith('\\\\');
        const isUnixPath = raw.startsWith('/') || raw.startsWith('./') || raw.startsWith('../') || raw.startsWith('~/');
        const hasSep = raw.includes('\\') || raw.includes('/');
        const hasExt = /\.[a-zA-Z0-9]{1,10}$/.test(raw);
        const looksPath = isWinPath || isUnixPath || (hasSep && !/\s/.test(raw.trim())) || hasExt;
        if (looksPath) {
          const looksFile = hasExt && !raw.endsWith('\\') && !raw.endsWith('/');
          if (looksFile) { openFileTab(raw); }
          else { const t = createWsTab({type:'folder', title: raw.split(/[\\/]/).filter(Boolean).pop() || 'Folder', address: raw}, true); loadFolderIntoTab(t, raw); }
          openRightPanel();
          return;
        }
        // Plain text -> search on Google in browser tab
        const q = encodeURIComponent(raw);
        openWebTab('https://www.google.com/search?q=' + q, 'Google: ' + raw, '');
        openRightPanel();
      }


      function applyLeftPanelWidth(px){
        const min = 180;
        const max = Math.min(window.innerWidth * 0.4, 420);
        const w = Math.max(min, Math.min(max, px));
        document.documentElement.style.setProperty('--left-panel-width', w + 'px');
        localStorage.setItem('ria_left_panel_width', String(Math.round(w)));
      }

      // Left panel resize
      (function(){
        const saved = Number(localStorage.getItem('ria_left_panel_width') || 252);
        if (saved) applyLeftPanelWidth(saved);
        if (!leftResizeHandle || !sidebarEl) return;
        let dragging = false;
        const onMove = (clientX) => {
          const rect = sidebarEl.getBoundingClientRect();
          const w = clientX - rect.left;
          applyLeftPanelWidth(w);
        };
        leftResizeHandle.addEventListener('mousedown', (e)=>{ if (leftResizeHandle.dataset.locked === '1') return; dragging=true; leftResizeHandle.classList.add('dragging'); document.body.style.cursor='col-resize'; e.preventDefault(); });
        window.addEventListener('mousemove', (e)=>{ if(!dragging) return; onMove(e.clientX); });
        window.addEventListener('mouseup', ()=>{ if(!dragging) return; dragging=false; leftResizeHandle.classList.remove('dragging'); document.body.style.cursor=''; });
        leftResizeHandle.addEventListener('touchstart', ()=>{ if (leftResizeHandle.dataset.locked === '1') return; dragging=true; leftResizeHandle.classList.add('dragging'); }, {passive:true});
        window.addEventListener('touchmove', (e)=>{ if(!dragging) return; const t=e.touches[0]; if(t) onMove(t.clientX); }, {passive:true});
        window.addEventListener('touchend', ()=>{ dragging=false; leftResizeHandle.classList.remove('dragging'); });
      })();

      // Right panel resize
      (function(){
        const saved = Number(localStorage.getItem('ria_right_panel_width') || 340);
        if (saved) applyRightPanelWidth(saved);
        if (!rightResizeHandle || !rightPanel) return;
        let dragging = false;
        const onMove = (clientX) => {
          const rect = rightPanel.getBoundingClientRect();
          const w = rect.right - clientX;
          applyRightPanelWidth(w);
        };
        rightResizeHandle.addEventListener('mousedown', (e)=>{ dragging=true; rightResizeHandle.classList.add('dragging'); document.body.style.cursor='col-resize'; e.preventDefault(); });
        window.addEventListener('mousemove', (e)=>{ if(!dragging) return; onMove(e.clientX); });
        window.addEventListener('mouseup', ()=>{ if(!dragging) return; dragging=false; rightResizeHandle.classList.remove('dragging'); document.body.style.cursor=''; });
        rightResizeHandle.addEventListener('touchstart', ()=>{ dragging=true; rightResizeHandle.classList.add('dragging'); }, {passive:true});
        window.addEventListener('touchmove', (e)=>{ if(!dragging) return; const t=e.touches[0]; if(t) onMove(t.clientX); }, {passive:true});
        window.addEventListener('touchend', ()=>{ dragging=false; rightResizeHandle.classList.remove('dragging'); });
      })();

      // i18n (UI only)
      const I18N = {
        id: {
          newChat: 'Chat Baru', workspace: 'Workspace', history: 'History', logout: 'Logout',
          settingsTitle: 'Pengaturan', settingsSub: 'Atur tampilan dan mode', back: 'Kembali', save: 'Simpan',
          theme: 'Tema', mode: 'Mode', language: 'Bahasa / Language', langHint: 'Mengubah bahasa tampilan aplikasi.',
          webDefault: 'Web search default aktif', agentDefault: 'Otomatis pakai rencana & tool',
          modeHint: 'AI selalu menyusun rencana dan menjalankan tool sampai tugas selesai. Tool yang tidak dibutuhkan akan dilewati secara efisien.',
          permTitle: 'Izin AI (File & Python)', permHint: 'Kalau "Tanya dulu", AI minta izin dan kamu klik OK. Kalau "Akses penuh", langsung dieksekusi.',
          pcAccess: 'Akses PC (Sandbox)', pcAccessCheck: 'Izinkan akses PC penuh (di luar folder app)',
          pcAccessHint: 'Jika aktif, sandbox path dimatikan dan AI bisa akses path di PC (sesuai izin aksi). Jika mati, akses dibatasi ke allowed roots.',
          resetTitle: 'Reset', resetHint: 'Mengembalikan pengaturan UI ke default (riwayat chat tidak dihapus).', resetBtn: 'Reset pengaturan ke default',
          danger: 'Zona Bahaya', dangerHint: 'Menghapus semua riwayat chat. Perlu konfirmasi.', deleteAll: 'Hapus semua riwayat chat',
          close: 'Tutup', typing: 'AI sedang mengetik...', chatPlaceholder: 'Ketik pesan...',
          send: 'Kirim', openPanel: 'Buka bilah kanan', closePanel: 'Tutup bilah kanan',
          explorer: 'Explorer', newTab: 'Tab baru', webOff: 'Mode web aktif', webOn: 'Aktifkan mode web',
          thinking: 'Sedang berpikir...', planning: 'Menyusun rencana kerja...', askFirst: 'Tanya dulu', fullAccess: 'Akses penuh',
          workspacePickTitle: 'Pilih folder kerja'
        },
        en: {
          newChat: 'New Chat', workspace: 'Workspace', history: 'History', logout: 'Logout',
          settingsTitle: 'Settings', settingsSub: 'Customize appearance and mode', back: 'Back', save: 'Save',
          theme: 'Theme', mode: 'Mode', language: 'Language', langHint: 'Changes the app display language.',
          webDefault: 'Web search enabled by default', agentDefault: 'Automatically use plan & tools',
          modeHint: 'AI always makes a plan and uses tools until the task is done. Unneeded tools are skipped efficiently.',
          permTitle: 'AI Permissions (Files & Python)', permHint: 'If "Ask first", AI asks for permission and you click OK. If "Full access", it runs directly.',
          pcAccess: 'PC Access (Sandbox)', pcAccessCheck: 'Allow full PC access (outside app folder)',
          pcAccessHint: 'When enabled, path sandbox is disabled and AI can access PC paths (subject to action permission). When off, access is limited to allowed roots.',
          resetTitle: 'Reset', resetHint: 'Resets UI settings to default (chat history is not deleted).', resetBtn: 'Reset settings to default',
          danger: 'Danger Zone', dangerHint: 'Deletes all chat history. Confirmation required.', deleteAll: 'Delete all chat history',
          close: 'Close', typing: 'AI is typing...', chatPlaceholder: 'Type a message...',
          send: 'Send', openPanel: 'Open right panel', closePanel: 'Close right panel',
          explorer: 'Explorer', newTab: 'New tab', webOff: 'Web mode active', webOn: 'Enable web mode',
          thinking: 'Thinking...', planning: 'Planning...', askFirst: 'Ask first', fullAccess: 'Full access',
          workspacePickTitle: 'Select workspace folder'
        }
      };
      function getLang() { return localStorage.getItem('ria_ai_lang') === 'en' ? 'en' : 'id'; }
      function t(key) { const lang = getLang(); return (I18N[lang] && I18N[lang][key]) || (I18N.id[key] || key); }
      function applyLanguage(lang) {
        localStorage.setItem('ria_ai_lang', lang);
        document.documentElement.lang = lang === 'en' ? 'en' : 'id';
        const setText = (sel, val) => { const el = document.querySelector(sel); if (el) el.textContent = val; };
        const setTextId = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
        const newChatBtn = document.getElementById('newChatBtn'); if (newChatBtn) { const spans=newChatBtn.querySelectorAll('span'); if(spans.length>1) spans[1].textContent=t('newChat'); else newChatBtn.textContent=t('newChat'); }
        const wsLabel = document.querySelector('.side-label span:nth-child(2)');
        // workspace label is first such span
        const labels = Array.from(document.querySelectorAll('.side-label'));
        labels.forEach(l => { const spans = l.querySelectorAll('span'); if (spans.length>=2){ const txt = spans[1].textContent.trim(); if(txt==='Workspace' || txt==='Workspace') spans[1].textContent=t('workspace'); if(txt==='History' || txt==='Riwayat') spans[1].textContent=t('history'); } });
        const logoutBtnEl = document.getElementById('logoutBtn'); if (logoutBtnEl) { const spans=logoutBtnEl.querySelectorAll('span'); if(spans.length>1) spans[1].textContent=t('logout'); else logoutBtnEl.textContent=t('logout'); }
        setText('.settings-title', t('settingsTitle'));
        setText('.settings-sub', t('settingsSub'));
        // settingsClose keeps X icon
        setTextId('backToApp', t('back'));
        setTextId('saveApiBtn', t('save'));
        const settingLabels = Array.from(document.querySelectorAll('.setting-label'));
        settingLabels.forEach(el => {
          const v = el.textContent.trim();
          if (v === 'Tema' || v === 'Theme') el.textContent = t('theme');
          if (v === 'Mode') el.textContent = t('mode');
          if (v === 'Bahasa / Language' || v === 'Language') el.textContent = t('language');
          if (v === 'Izin AI (File & Python)' || v === 'AI Permissions (Files & Python)') el.textContent = t('permTitle');
          if (v === 'Akses PC (Sandbox)' || v === 'PC Access (Sandbox)') el.textContent = t('pcAccess');
          if (v === 'Reset') el.textContent = t('resetTitle');
          if (v === 'Zona Bahaya' || v === 'Danger Zone') el.textContent = t('danger');
        });
        const hints = Array.from(document.querySelectorAll('.setting-hint'));
        hints.forEach(el => {
          const v = el.textContent.trim();
          if (v.includes('Mengubah bahasa tampilan') || v.includes('Changes the app display language')) el.textContent = t('langHint');
          if (v.includes('Mode Agent (loop) menjalankan tool') || v.includes('Agent (loop) mode runs tools')) el.textContent = t('modeHint');
          if (v.includes('Kalau "Tanya dulu"') || v.includes('If "Ask first"')) el.textContent = t('permHint');
          if (v.includes('Jika aktif, sandbox path dimatikan') || v.includes('When enabled, path sandbox is disabled')) el.textContent = t('pcAccessHint');
          if (v.includes('Mengembalikan pengaturan UI ke default') || v.includes('Resets UI settings to default')) el.textContent = t('resetHint');
          if (v.includes('Menghapus semua riwayat chat') || v.includes('Deletes all chat history')) el.textContent = t('dangerHint');
        });

        const agentLbl = document.getElementById('agentModeDefault')?.parentElement;
        if (agentLbl) agentLbl.lastChild.textContent = ' ' + t('agentDefault');
        const pcLbl = document.getElementById('pcFullAccess')?.parentElement;
        if (pcLbl) pcLbl.lastChild.textContent = ' ' + t('pcAccessCheck');
        const resetBtn = document.getElementById('resetSettingsBtn'); if (resetBtn) resetBtn.textContent = t('resetBtn');
        const delBtn = document.getElementById('deleteAllChatsBtn'); if (delBtn) delBtn.textContent = t('deleteAll');
        const delSide = document.getElementById('clearHistorySidebarBtn'); if (delSide) delSide.textContent = t('deleteAll');
        const prompt = document.getElementById('prompt'); if (prompt) prompt.placeholder = t('chatPlaceholder');
        const sendBtnEl = document.getElementById('sendBtn'); if (sendBtnEl) { sendBtnEl.title = t('send'); sendBtnEl.setAttribute('aria-label', t('send')); }
        const typing = document.getElementById('typing'); if (typing) { const cur = getTypingText(); if (cur.includes('mengetik') || cur.toLowerCase().includes('typing')) setTypingText(t('typing')); }
        const openPanelBtn = document.getElementById('openPanelBtn'); if (openPanelBtn) openPanelBtn.title = t('openPanel');
        const panelTitle = document.querySelector('.right-head .panel-title'); if (panelTitle) panelTitle.textContent = t('explorer');
        const webSearchBtn = document.getElementById('webSearchBtn'); if (webSearchBtn) webSearchBtn.title = 'Web search (agent/tool otomatis saat perlu)';
      }
      const appLangEl = document.getElementById('appLang');
      if (appLangEl) {
        appLangEl.value = getLang();
        appLangEl.addEventListener('change', () => applyLanguage(appLangEl.value));
      }
      // apply initial
      applyLanguage(getLang());

      // Settings + workspace
      const workspaceCurrentEl = document.getElementById('workspaceCurrent');
      const workspaceCurrentSettingsEl = document.getElementById('workspaceCurrentSettings');
      const pickWorkspaceBtn = document.getElementById('pickWorkspaceBtn');
      const pickWorkspaceBtnSettings = document.getElementById('pickWorkspaceBtnSettings');
      const pcFullAccessEl = document.getElementById('pcFullAccess');
      const pcAccessStatusEl = document.getElementById('pcAccessStatus');
      const allowAdminActionsEl = document.getElementById('allowAdminActions');
      const adminActionsStatusEl = document.getElementById('adminActionsStatus');
      const allowDesktopAutomationEl = document.getElementById('allowDesktopAutomation');
      const desktopAutomationStatusEl = document.getElementById('desktopAutomationStatus');
      function setWorkspaceCurrentText(v) {
        const val = v || '-';
        if (workspaceCurrentEl) workspaceCurrentEl.textContent = val;
        if (workspaceCurrentSettingsEl) workspaceCurrentSettingsEl.textContent = val;
        if (v && String(v).trim() && String(v).trim() !== '-') {
          window.__riaWorkspaceDir = String(v).trim();
        }
      }

      async function loadAppSettings() {
        try {
          const res = await fetch('/api/settings');
          const data = await res.json();
          if (data && data.settings) {
            setWorkspaceCurrentText(data.settings.workspaceDir || '-');
            if (pcFullAccessEl) pcFullAccessEl.checked = !!(data.settings.security && data.settings.security.fullAccess);
            if (pcAccessStatusEl) pcAccessStatusEl.textContent = (data.settings.security && data.settings.security.fullAccess) ? 'Mode: akses PC penuh aktif.' : 'Mode: sandbox aktif (dibatasi allowed roots).';
            if (allowAdminActionsEl) allowAdminActionsEl.checked = !!(data.settings.security && data.settings.security.allowAdminActions);
            if (adminActionsStatusEl) adminActionsStatusEl.textContent = (data.settings.security && data.settings.security.allowAdminActions) ? 'Mode admin aktif (UAC akan diminta saat elevated).' : 'Mode admin nonaktif.';
            if (allowDesktopAutomationEl) allowDesktopAutomationEl.checked = !!(data.settings.security && data.settings.security.allowDesktopAutomation);
            if (desktopAutomationStatusEl) desktopAutomationStatusEl.textContent = (data.settings.security && data.settings.security.allowDesktopAutomation) ? 'Automasi desktop & browser aktif.' : 'Automasi desktop & browser nonaktif.';
            return data.settings;
          }
        } catch {}
        return null;
      }

      async function saveAppSettings(patch) {
        const res = await fetch('/api/settings', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(patch||{}) });
        const data = await res.json().catch(()=>({}));
        if (!res.ok || !data.ok) throw new Error((data && data.error) || 'Gagal menyimpan settings');
        setWorkspaceCurrentText(data.settings.workspaceDir || '-');
        if (pcFullAccessEl) pcFullAccessEl.checked = !!(data.settings.security && data.settings.security.fullAccess);
        if (pcAccessStatusEl) pcAccessStatusEl.textContent = (data.settings.security && data.settings.security.fullAccess) ? 'Mode: akses PC penuh aktif.' : 'Mode: sandbox aktif (dibatasi allowed roots).';
        if (allowAdminActionsEl) allowAdminActionsEl.checked = !!(data.settings.security && data.settings.security.allowAdminActions);
        if (adminActionsStatusEl) adminActionsStatusEl.textContent = (data.settings.security && data.settings.security.allowAdminActions) ? 'Mode admin aktif (UAC akan diminta saat elevated).' : 'Mode admin nonaktif.';
        if (allowDesktopAutomationEl) allowDesktopAutomationEl.checked = !!(data.settings.security && data.settings.security.allowDesktopAutomation);
        if (desktopAutomationStatusEl) desktopAutomationStatusEl.textContent = (data.settings.security && data.settings.security.allowDesktopAutomation) ? 'Automasi desktop & browser aktif.' : 'Automasi desktop & browser nonaktif.';
        return data.settings;
      }

      if (pcFullAccessEl) {
        pcFullAccessEl.addEventListener('change', async () => {
          try { await saveAppSettings({ security: { fullAccess: pcFullAccessEl.checked, sandbox: !pcFullAccessEl.checked } }); }
          catch (e) { alert(e.message || String(e)); loadAppSettings(); }
        });
      }

      if (allowAdminActionsEl) {
        allowAdminActionsEl.addEventListener('change', async () => {
          try { await saveAppSettings({ security: { allowAdminActions: allowAdminActionsEl.checked } }); }
          catch (e) { alert(e.message || String(e)); loadAppSettings(); }
        });
      }

      if (allowDesktopAutomationEl) {
        allowDesktopAutomationEl.addEventListener('change', async () => {
          try { await saveAppSettings({ security: { allowDesktopAutomation: allowDesktopAutomationEl.checked } }); }
          catch (e) { alert(e.message || String(e)); loadAppSettings(); }
        });
      }

      const installPlaywrightBtn = document.getElementById('installPlaywrightBtn');
      const installPlaywrightStatus = document.getElementById('installPlaywrightStatus');
      if (installPlaywrightBtn) {
        installPlaywrightBtn.addEventListener('click', async () => {
          if (installPlaywrightBtn.disabled) return;
          installPlaywrightBtn.disabled = true;
          if (installPlaywrightStatus) installPlaywrightStatus.textContent = 'Menginstall Playwright Chromium... (bisa beberapa menit)';
          try {
            const res = await fetch('/api/automation/browser/install', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({}) });
            const data = await res.json().catch(()=> ({}));
            if (!res.ok || !data.ok) throw new Error((data && data.error) || 'Gagal install Playwright');
            if (installPlaywrightStatus) installPlaywrightStatus.textContent = 'Playwright Chromium terinstall.';
          } catch (e) {
            if (installPlaywrightStatus) installPlaywrightStatus.textContent = 'Gagal: ' + (e && e.message ? e.message : e);
          } finally {
            installPlaywrightBtn.disabled = false;
          }
        });
      }

      const clearCookiesBtn = document.getElementById('clearCookiesBtn');
      const clearCookiesStatus = document.getElementById('clearCookiesStatus');
      if (clearCookiesBtn) {
        clearCookiesBtn.addEventListener('click', () => {
          try {
            const cookies = document.cookie ? document.cookie.split(';') : [];
            let count = 0;
            cookies.forEach((c) => {
              const eq = c.indexOf('=');
              const name = (eq > -1 ? c.slice(0, eq) : c).trim();
              if (!name) return;
              document.cookie = name + '=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/';
              document.cookie = name + '=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=' + (location.pathname || '/');
              count++;
            });
            // Also clear local/session storage? No, user asked for cookies.
            if (clearCookiesStatus) clearCookiesStatus.textContent = count ? `Cookies dibersihkan (${count}).` : 'Tidak ada cookie.';
          } catch (e) {
            if (clearCookiesStatus) clearCookiesStatus.textContent = 'Gagal membersihkan cookies.';
          }
        });
      }

      const cleanTrashBtn = document.getElementById('cleanTrashBtn');
      const cleanTrashStatus = document.getElementById('cleanTrashStatus');
      if (cleanTrashBtn) {
        cleanTrashBtn.addEventListener('click', async () => {
          const ok = confirm('Bersihkan isi folder .trash dan task-state?\n\n.trash = chat terhapus\ntask-state = checkpoint/resume task\n\nTindakan ini tidak bisa dibatalkan.');
          if (!ok) return;
          cleanTrashBtn.disabled = true;
          if (cleanTrashStatus) cleanTrashStatus.textContent = 'Membersihkan...';
          try {
            const res = await fetch('/api/maintenance/clean', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ targets: ['trash','task-state'] }) });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || data.error) throw new Error(data.error || ('HTTP ' + res.status));
            const parts = (data.cleaned || []).map(c => {
              const n = (Number(c.files||0) + Number(c.dirs||0));
              return c.target + ': ' + n + ' item' + (c.missing ? ' (folder belum ada)' : '');
            });
            const errCount = (data.errors || []).length;
            if (cleanTrashStatus) cleanTrashStatus.textContent = (parts.join(' | ') || 'Selesai.') + (errCount ? (' | error: ' + errCount) : '');
          } catch (e) {
            if (cleanTrashStatus) cleanTrashStatus.textContent = 'Gagal: ' + (e && e.message ? e.message : e);
          } finally {
            cleanTrashBtn.disabled = false;
          }
        });
      }

      async function selectWorkspacePath(path) {
        const res = await fetch('/api/workspace/select', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path }) });
        const data = await res.json().catch(()=>({}));
        if (!res.ok || !data.ok) throw new Error((data && data.error) || 'Gagal memilih workspace');
        setWorkspaceCurrentText(data.workspaceDir || path);
        return data.workspaceDir || path;
      }

      async function handlePickWorkspace() {
        const currentText = (workspaceCurrentEl && workspaceCurrentEl.textContent && workspaceCurrentEl.textContent !== '-')
          ? workspaceCurrentEl.textContent
          : ((workspaceCurrentSettingsEl && workspaceCurrentSettingsEl.textContent && workspaceCurrentSettingsEl.textContent !== '-') ? workspaceCurrentSettingsEl.textContent : (window.__riaWorkspaceDir || ''));
        try {
          const res = await fetch('/api/pick-folder', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ initialDir: currentText }) });
          const data = await res.json().catch(()=>({}));
          if (!res.ok) throw new Error((data && data.error) || 'Gagal membuka dialog folder');
          if (data.cancelled || !data.path) return;
          const ws = await selectWorkspacePath(data.path);
          const t = (wsTabs.find(x => x.pinned && x.type === 'folder')) || createWsTab({type:'folder', title:'Workspace', address:ws, pinned:true, transient:false}, true);
          t.pinned = true; t.transient = false; t.address = ws; t.title = 'Workspace';
          activeWsTabId = t.id;
          loadFolderIntoTab(t, ws);
        } catch (e) { alert(e.message || String(e)); }
      }
      if (pickWorkspaceBtn) pickWorkspaceBtn.addEventListener('click', handlePickWorkspace);
      if (pickWorkspaceBtnSettings) pickWorkspaceBtnSettings.addEventListener('click', handlePickWorkspace);


      // Tidak ada tab default; biarkan kosong jika belum ada tab
      syncRightPanelBtn();
      (async () => {
        try { await loadUiPrefsFromServer(); } catch {}
        try {
          const settings = await loadAppSettings();
          let ws = (settings && settings.workspaceDir) ? settings.workspaceDir : 'D:\\ai\\workspace';
          try { const r = await fetch('/api/workspace'); const d = await r.json(); if (d && d.workspaceDir) ws = d.workspaceDir; } catch {}
          window.__riaWorkspaceDir = ws;
          setWorkspaceCurrentText(ws);
          renderWsTabs(); renderWsContent();
        } catch {}

        try { loadStatus(); } catch {}
        try { await loadChatList(); } catch {}
        try {
          const lastId = localStorage.getItem('ria_last_chat_id');
          if (lastId) await loadChat(lastId);
        } catch {}
        try { applyUiPrefs(collectUiPrefs()); } catch {}
        try { messageInput.focus(); } catch {}
      })();
    })();










