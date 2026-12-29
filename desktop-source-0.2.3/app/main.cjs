const { app, BrowserWindow, dialog } = require('electron');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const EXT = path.join(ROOT, 'extension');
const ENGINE = path.join(ROOT, 'local-engine');
const ENGINE_HOST = '127.0.0.1';
const ENGINE_PORT = 8765;
const UI_PORT = 8766;
let uiServer;
let engineProcess = null;

function mime(file) {
  const ext = path.extname(file).toLowerCase();
  return ({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.svg':'image/svg+xml','.txt':'text/plain; charset=utf-8','.wav':'audio/wav','.mp3':'audio/mpeg','.mp4':'video/mp4'})[ext] || 'application/octet-stream';
}
function startUiServer() {
  return new Promise((resolve, reject) => {
    uiServer = http.createServer((req, res) => {
      let pathname;
      try { pathname = decodeURIComponent(new URL(req.url, `http://${ENGINE_HOST}:${UI_PORT}`).pathname); }
      catch { res.writeHead(400); return res.end('Bad request'); }
      const requested = pathname === '/' ? '/sidepanel.html' : pathname;
      const file = path.resolve(EXT, '.' + requested);
      if (!file.startsWith(EXT + path.sep) && file !== path.join(EXT, 'sidepanel.html')) { res.writeHead(403); return res.end('Forbidden'); }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); return res.end('Not found'); }
        res.writeHead(200, {'Content-Type':mime(file),'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});
        res.end(data);
      });
    });
    uiServer.once('error', reject);
    uiServer.listen(UI_PORT, ENGINE_HOST, resolve);
  });
}
async function engineAlreadyRunning() {
  try {
    const r = await fetch(`http://${ENGINE_HOST}:${ENGINE_PORT}/health`, {signal:AbortSignal.timeout(1200)});
    if (!r.ok) return false;
    const j = await r.json();
    return String(j.version || '').startsWith('0.18.');
  } catch { return false; }
}
async function startEngine() {
  if (await engineAlreadyRunning()) { console.log('[ANIMACUAN] Existing compatible Local Engine found.'); return; }
  const engineEnv = { ...process.env, ANIMACUAN_DATA_DIR: path.join(app.getPath('userData'), 'data'), ANIMACUAN_DESKTOP: '1', ELECTRON_RUN_AS_NODE: '1' };
  engineProcess = spawn(process.execPath, [path.join(ENGINE, 'server.mjs')], { cwd: ENGINE, env: engineEnv, windowsHide: true, stdio: 'ignore' });
  engineProcess.once('error', err => console.error('[ANIMACUAN] Local Engine process error:', err));
  // Wait for the HTTP listener to answer before opening the UI.
  for (let i=0; i<40; i++) {
    if (await engineAlreadyRunning()) return;
    await new Promise(r=>setTimeout(r,250));
  }
  throw new Error('Local Engine tidak merespons pada port 8765.');
}
async function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 940, minWidth: 1024, minHeight: 700,
    backgroundColor: '#081426', show: false,
    title: 'ANIMACUAN — Video Narasi',
    webPreferences: { preload: path.join(__dirname,'preload.cjs'), contextIsolation:true, nodeIntegration:false, sandbox:true }
  });
  win.once('ready-to-show',()=>win.show());
  await win.loadURL(`http://${ENGINE_HOST}:${UI_PORT}/sidepanel.html`);
  return win;
}
app.whenReady().then(async()=>{
  try { await startEngine(); await startUiServer(); await createWindow(); }
  catch (e) { console.error(e); dialog.showErrorBox('ANIMACUAN gagal dijalankan', e.message || String(e)); app.quit(); }
});
app.on('window-all-closed',()=>app.quit());
app.on('before-quit',()=>{ try { uiServer?.close(); } catch {} try { engineProcess?.kill(); } catch {} });
