const { app, BrowserWindow, dialog } = require('electron');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const EXT = path.join(ROOT, 'extension');
const ENGINE = path.join(ROOT, 'local-engine');
const ENGINE_HOST = '127.0.0.1';
const ENGINE_PORT = 8875;
const UI_PORT = 8876;
const STORAGE_ROOT = 'E:\\VIDEO-NARASI-DESKTOP';
const STORAGE_DIRS = ['library\\audio\\music','library\\audio\\sfx','voice-over','renders','projects','history','settings','browser-profile','downloads'];

// VND 0.2.13: dedicated engine/UI ports; Canvas polling runs inside Electron, no extension tab.
// VND uses dedicated ports 8875 (engine) and 8876 (desktop UI).
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  let mainWindow = null;
  let uiServer = null;
  let engineProcess = null;
  let isQuitting = false;

  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  function mime(file) {
    const ext = path.extname(file).toLowerCase();
    return ({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.svg':'image/svg+xml','.txt':'text/plain; charset=utf-8','.wav':'audio/wav','.mp3':'audio/mpeg','.mp4':'video/mp4'})[ext] || 'application/octet-stream';
  }

  function startUiServer() {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        let pathname;
        try { pathname = decodeURIComponent(new URL(req.url, `http://${ENGINE_HOST}:${UI_PORT}`).pathname); }
        catch { res.writeHead(400); return res.end('Bad request'); }

        // Same-origin audio proxy: Chromium was returning ERR_FAILED for large
        // cross-origin WAV fetches even when the Local Engine replied HTTP 200.
        if (pathname === '/audio/file' && req.method === 'GET') {
          const upstream = http.get({
            hostname: ENGINE_HOST,
            port: ENGINE_PORT,
            path: req.url,
            headers: { 'Accept': req.headers.accept || '*/*' }
          }, upstreamRes => {
            const chunks = [];
            let total = 0;
            upstreamRes.on('data', chunk => { chunks.push(chunk); total += chunk.length; });
            upstreamRes.on('end', () => {
              const headers = {
                'Content-Type': upstreamRes.headers['content-type'] || 'application/octet-stream',
                'Content-Length': total,
                'Cache-Control': 'no-store'
              };
              res.writeHead(upstreamRes.statusCode || 502, headers);
              res.end(Buffer.concat(chunks, total));
            });
          });
          upstream.setTimeout(120000, () => upstream.destroy(new Error('Audio proxy timeout.')));
          upstream.on('error', error => {
            if (!res.headersSent) {
              res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
              res.end(JSON.stringify({ ok: false, message: 'Proxy audio VND gagal: ' + error.message }));
            } else res.destroy(error);
          });
          return;
        }

        const requested = pathname === '/' ? '/sidepanel.html' : pathname;
        const file = path.resolve(EXT, '.' + requested);
        if (!file.startsWith(EXT + path.sep) && file !== path.join(EXT, 'sidepanel.html')) { res.writeHead(403); return res.end('Forbidden'); }
        fs.readFile(file, (err, data) => {
          if (err) { res.writeHead(404); return res.end('Not found'); }
          res.writeHead(200, {'Content-Type':mime(file),'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});
          res.end(data);
        });
      });
      server.once('error', reject);
      server.listen(UI_PORT, ENGINE_HOST, () => {
        uiServer = server;
        resolve();
      });
    });
  }

  async function engineAlreadyRunning() {
    try {
      const r = await fetch(`http://${ENGINE_HOST}:${ENGINE_PORT}/health`, {signal:AbortSignal.timeout(1200)});
      if (!r.ok) return false;
      const j = await r.json();
      if (!String(j.version || '').startsWith('0.18.')) return false;
      const canvas = await fetch(`http://${ENGINE_HOST}:${ENGINE_PORT}/canvas/bridge-status`, {signal:AbortSignal.timeout(1200)});
      return canvas.ok;
    } catch { return false; }
  }

  async function prepareStorage() {
    fs.mkdirSync(STORAGE_ROOT, { recursive: true });
    for (const folder of STORAGE_DIRS) fs.mkdirSync(path.join(STORAGE_ROOT, folder), { recursive: true });

    // One-time, non-destructive migration from the previous VND AppData store.
    const legacyData = path.join(app.getPath('userData'), 'data');
    for (const name of ['library', 'projects', 'history', 'voice-over', 'renders']) {
      const source = path.join(legacyData, name);
      const target = path.join(STORAGE_ROOT, name);
      if (fs.existsSync(source)) {
        fs.mkdirSync(target, { recursive: true });
        await fs.promises.cp(source, target, { recursive: true, force: false, errorOnExist: false });
      }
    }

    // Keep existing encrypted Gemini/Soundza credentials available, but make VND's
    // future config independent from ANIMACUAN.
    const oldConfig = path.join(process.env.APPDATA || app.getPath('appData'), 'ANIMACUAN', 'config.json');
    const newConfig = path.join(STORAGE_ROOT, 'settings', 'config.json');
    if (!fs.existsSync(newConfig) && fs.existsSync(oldConfig)) {
      await fs.promises.copyFile(oldConfig, newConfig);
    }
  }

  async function startEngine() {
    await prepareStorage();
    if (await engineAlreadyRunning()) { console.log('[VND] Existing compatible Local Engine found.'); return; }
    const engineEnv = { ...process.env, ANIMACUAN_DATA_DIR: STORAGE_ROOT, VND_LEGACY_DATA_DIR: path.join(app.getPath('userData'), 'data'), VND_CONFIG_DIR: path.join(STORAGE_ROOT, 'settings'), ANIMACUAN_DESKTOP: '1', VND_ENGINE_PORT: String(ENGINE_PORT), ELECTRON_RUN_AS_NODE: '1' };
    engineProcess = spawn(process.execPath, [path.join(ENGINE, 'server.mjs')], { cwd: ENGINE, env: engineEnv, windowsHide: true, stdio: 'ignore' });
    engineProcess.once('error', err => console.error('[VND] Local Engine process error:', err));
    for (let i=0; i<40; i++) {
      if (await engineAlreadyRunning()) return;
      await new Promise(r=>setTimeout(r,250));
    }
    throw new Error('Local Engine VND tidak merespons pada port 8875.');
  }

  let chromeProcess = null;
  let canvasPumpRunning = false;

  function findChrome() {
    const candidates = [
      path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe')
    ];
    return candidates.find(candidate => candidate && fs.existsSync(candidate));
  }

  async function openGeminiCanvas() {
    const chromeExe = findChrome();
    if (!chromeExe) throw new Error('Google Chrome tidak ditemukan.');
    const profile = path.join(STORAGE_ROOT, 'browser-profile');
    fs.mkdirSync(profile, { recursive: true });
    const base = 'http://127.0.0.1:9229';
    const canvasUrl = 'https://share.gemini.google/1p05SGetOek8';
    let running = false;
    try {
      const v = await fetch(base + '/json/version', { signal: AbortSignal.timeout(1200) });
      running = v.ok;
    } catch {}
    if (!running) {
      chromeProcess = spawn(chromeExe, [
        '--remote-debugging-port=9229',
        '--remote-allow-origins=*',
        '--remote-debugging-address=127.0.0.1',
        `--user-data-dir=${profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        canvasUrl
      ], { detached: true, stdio: 'ignore', windowsHide: false });
      chromeProcess.unref();
      for (let n=0; n<40; n++) {
        try { const r=await fetch(base+'/json/version',{signal:AbortSignal.timeout(500)}); if(r.ok){running=true;break;} } catch {}
        await new Promise(resolve=>setTimeout(resolve,250));
      }
      if (!running) throw new Error('Chrome Gemini Canvas tidak berhasil dibuka pada profil VND.');
    } else {
      const list = await fetch(base + '/json/list').then(r=>r.json()).catch(()=>[]);
      const geminiTabs = list.filter(t=>t.type==='page' && /^https:\/\/(gemini\.google\.com|share\.gemini\.google)\//i.test(String(t.url||'')));
      const existing = geminiTabs[0];
      for (const tab of list) {
        const url = String(tab.url || '');
        if (tab.type === 'page' && tab.id && (
          url.includes('/chrome-canvas-bridge.html') ||
          url.startsWith('chrome-extension://') && url.includes('/canvas.html') ||
          geminiTabs.slice(1).some(extra => extra.id === tab.id)
        )) {
          await fetch(base + '/json/close/' + tab.id).catch(()=>{});
        }
      }
      if (existing) {
        await fetch(base + '/json/activate/' + existing.id).catch(()=>{});
      } else {
        const created = await fetch(base + '/json/new?' + encodeURIComponent(canvasUrl), { method:'PUT' });
        if (!created.ok) throw new Error('Chrome aktif, tetapi tab Gemini Canvas baru gagal dibuat.');
      }
    }
    console.log('[VND] Gemini Canvas dibuka pada satu profil Chrome khusus.');
  }

  async function startCanvasQueuePump() {
    if (canvasPumpRunning) return;
    canvasPumpRunning = true;
    while (!isQuitting) {
      try {
        const next = await fetch(`http://${ENGINE_HOST}:${ENGINE_PORT}/canvas/next`, { signal:AbortSignal.timeout(1800), cache:'no-store' });
        const data = await next.json();
        if (data.request?.id) {
          const dispatched = await fetch(`http://${ENGINE_HOST}:${ENGINE_PORT}/canvas/dispatch`, {
            method:'POST', headers:{'Content-Type':'application/json'},
            body:JSON.stringify({id:data.request.id}), signal:AbortSignal.timeout(420000)
          });
          if (!dispatched.ok) console.error('[VND] Canvas dispatch gagal:', await dispatched.text());
        } else {
          await new Promise(resolve=>setTimeout(resolve,450));
        }
      } catch {
        await new Promise(resolve=>setTimeout(resolve,1000));
      }
    }
  }

  async function createWindow() {
    mainWindow = new BrowserWindow({
      width: 430, height: 940, minWidth: 360, minHeight: 650,
      backgroundColor: '#081426', show: false,
      title: 'VIDEO NARASI DESKTOP',
      webPreferences: { preload: path.join(__dirname,'preload.cjs'), contextIsolation:true, nodeIntegration:false, sandbox:true }
    });
    mainWindow.once('ready-to-show',()=>mainWindow.show());
    mainWindow.on('closed',()=>{ mainWindow = null; });
    await mainWindow.loadURL(`http://${ENGINE_HOST}:${UI_PORT}/sidepanel.html`);
  }

  app.on('web-contents-created', (_event, contents) => {
    contents.session.on('will-download', (_downloadEvent, item) => {
      try {
        const original = path.basename(item.getFilename() || 'download');
        const ext = path.extname(original).toLowerCase();
        const folder = ext === '.mp4' ? 'renders' : ['.wav','.mp3','.m4a','.ogg','.flac','.aac','.opus'].includes(ext) ? 'voice-over' : 'downloads';
        const targetDir = path.join(STORAGE_ROOT, folder);
        fs.mkdirSync(targetDir, { recursive: true });
        let target = path.join(targetDir, original || ('VND-' + Date.now()));
        if (fs.existsSync(target)) {
          const parsed = path.parse(target);
          target = path.join(parsed.dir, parsed.name + '-' + Date.now() + parsed.ext);
        }
        item.setSavePath(target);
      } catch (error) {
        console.error('[VND] Tidak dapat mengarahkan unduhan ke folder penyimpanan:', error);
      }
    });
  });

  app.whenReady().then(async()=>{
    try {
      await startEngine();
      await startUiServer();
      await openGeminiCanvas();
      startCanvasQueuePump();
      await createWindow();
    } catch (e) {
      console.error('[VND] Startup failed:', e);
      const message = e && e.code === 'EADDRINUSE'
        ? `Port ${e.port || UI_PORT} sedang dipakai aplikasi lain. Pastikan tidak ada instance VIDEO NARASI DESKTOP yang masih berjalan. Tutup jendela VND yang masih berjalan, lalu buka kembali aplikasi.`
        : (e.message || String(e));
      dialog.showErrorBox('VIDEO NARASI DESKTOP gagal dijalankan', message);
      app.quit();
    }
  });

  app.on('window-all-closed',()=>app.quit());
  app.on('before-quit',()=>{
    if (isQuitting) return;
    isQuitting = true;
    try { uiServer?.close(); } catch {}
    try { engineProcess?.kill(); } catch {}
  });
}
