import fs from 'node:fs/promises';

const DEBUG_PORT = Number(process.env.VND_CHROME_DEBUG_PORT || 9229);
const DEBUG_BASE = `http://127.0.0.1:${DEBUG_PORT}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function getPageTargets(createIfMissing = false) {
  const listTargets = async () => {
    const response = await fetch(`${DEBUG_BASE}/json/list`, { signal: AbortSignal.timeout(2500) });
    if (!response.ok) throw new Error('Chrome debugging tidak merespons. Pastikan Chrome VND dibuka oleh aplikasi.');
    const all = await response.json();
    const pages = all.filter(item => item.type === 'page' && item.webSocketDebuggerUrl &&
      /^https:\/\/(gemini\.google\.com|share\.gemini\.google)\//i.test(String(item.url || '')));
    const pageIds = new Set(pages.map(item => item.id));
    // Gemini Canvas preview is hosted in a separate, cross-origin OOPIF.
    // Chrome exposes that document as its own "iframe" target, not as a
    // readable child frame in the page's CDP session.
    const iframes = all.filter(item => item.type === 'iframe' && item.webSocketDebuggerUrl &&
      (pageIds.has(item.openerId) || /googleusercontent\.com|^blob:/i.test(String(item.url || ''))));
    return [...pages, ...iframes];
  };
  let targets = await listTargets();
  if (targets.some(item => item.type === 'page')) return targets;
  if (!createIfMissing) throw new Error('Tab Google Gemini belum terbuka pada profil Chrome VND. Tekan Buka Canvas terlebih dahulu.');
  const versionResponse = await fetch(DEBUG_BASE + '/json/version', { signal: AbortSignal.timeout(2500) });
  const version = await versionResponse.json();
  if (!version.webSocketDebuggerUrl) throw new Error('Chrome DevTools tidak menyediakan kanal browser.');
  const browser = await connectCDP(version.webSocketDebuggerUrl);
  try { await browser.send('Target.createTarget', { url: 'https://share.gemini.google/1p05SGetOek8' }); }
  finally { browser.close(); }
  for (let attempt = 0; attempt < 90; attempt++) {
    await sleep(500);
    targets = await listTargets().catch(() => []);
    if (targets.some(item => item.type === 'page')) return targets;
  }
  throw new Error('Tab Gemini tidak terbuka. Periksa koneksi internet dan login Google pada profil Chrome VND.');
}
async function connectCDP(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Koneksi Chrome DevTools timeout.')), 5000);
    ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Tidak dapat membuka kanal Chrome DevTools.')); }, { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  ws.addEventListener('message', event => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (!message.id || !pending.has(message.id)) return;
    const item = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) item.reject(new Error(message.error.message || 'Chrome DevTools gagal.'));
    else item.resolve(message.result || {});
  });
  return {
    send(method, params = {}, timeoutMs = 12000) {
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
        setTimeout(() => {
          const item = pending.get(id);
          if (item) { pending.delete(id); reject(new Error('Chrome DevTools tidak merespons: ' + method)); }
        }, timeoutMs).unref?.();
      });
    },
    close() { try { ws.close(); } catch {} }
  };
}

function flattenFrames(tree, out = []) {
  if (!tree) return out;
  if (tree.frame) out.push(tree.frame);
  for (const child of tree.childFrames || []) flattenFrames(child, out);
  return out;
}

export async function dispatchCanvasRequest(action, payload = {}) {
  if (!['CHECK_GEMINI_IMAGE_SESSION','OPEN_GEMINI_IMAGE_CANVAS','GENERATE_STORYBOARD_IMAGE','CANCEL_STORYBOARD_IMAGE'].includes(action)) {
    return { ok: false, message: 'Perintah Canvas tidak diizinkan.' };
  }
  let targets;
  try { targets = await getPageTargets(action === 'OPEN_GEMINI_IMAGE_CANVAS'); }
  catch (error) { return { ok: false, message: error.message }; }

  let activeCdp = null;
  let canvasFrame = null;
  const inspected = [];
  try {
    for (let attempt = 0; attempt < 90 && !canvasFrame; attempt++) {
      // Re-fetch targets while waiting: Gemini creates the preview iframe only
      // after the shared Canvas document has finished rendering.
      if (attempt > 0 && attempt % 4 === 0) {
        targets = await getPageTargets(false).catch(() => targets);
      }
      for (const target of targets) {
        let cdp;
        try {
          cdp = await connectCDP(target.webSocketDebuggerUrl);
          await cdp.send('Page.enable');
          await cdp.send('Runtime.enable');
          const tree = await cdp.send('Page.getFrameTree');
          const frames = flattenFrames(tree.frameTree);
          for (const frame of frames) {
            const context = await cdp.send('Page.createIsolatedWorld', {
              frameId: frame.id, worldName: 'VNDCanvasBridge', grantUniveralAccess: false
            }).catch(() => null);
            if (!context?.executionContextId) continue;
            const probe = await cdp.send('Runtime.evaluate', {
              expression: '({title:document.title||"", text:(document.body?.innerText||document.documentElement?.innerText||"").slice(0,30000), href:location.href, ready:document.readyState})',
              contextId: context.executionContextId, returnByValue: true
            }).catch(() => null);
            const info = probe?.result?.value || {};
            const title = String(info.title || '').trim().toLowerCase();
            const body = String(info.text || '').toLowerCase();
            const href = String(info.href || '');
            const isGenerator = title.includes('animacuan image generator') ||
              (body.includes('animacuan') && body.includes('image generator'));
            if (isGenerator) {
              canvasFrame = { frameId: frame.id, contextId: context.executionContextId, info, targetType: target.type, targetUrl: target.url };
              activeCdp = cdp;
              cdp = null;
              break;
            }
            if (inspected.length < 20) inspected.push({
              type: target.type, url: target.url, frameUrl: frame.url || '',
              title: info.title || '', href, text: String(info.text || '').slice(0,220)
            });
          }
        } catch (error) {
          if (inspected.length < 20) inspected.push({ type: target.type, url: target.url, error: error.message });
        } finally {
          if (cdp) cdp.close();
        }
        if (canvasFrame) break;
      }
      if (!canvasFrame) await sleep(500);
    }

    if (!canvasFrame) {
      if (action === 'OPEN_GEMINI_IMAGE_CANVAS') {
        const details = inspected.slice(0,10).map(x =>
          x.error ? x.type + ' ' + x.url + ' [' + x.error + ']' :
          x.type + ' ' + x.url + ' | ' + (x.title || '(tanpa judul)') + ' | ' + (x.text || '')
        ).join(' || ');
        return { ok: false, ready: false, message: 'VND belum menemukan dokumen generator pada target iframe Gemini. Target yang diperiksa: ' + targets.length + '. Detail: ' + (details || 'Chrome belum mengekspos target iframe.') };
      }
      if (action === 'CHECK_GEMINI_IMAGE_SESSION') {
        return { ok: true, ready: false, loggedIn: true, message: 'Dokumen generator pada iframe Gemini belum terdeteksi.' };
      }
      throw new Error('Dokumen generator pada iframe Gemini belum terdeteksi. Buka ulang Canvas lalu coba lagi.');
    }

    const contextId = canvasFrame.contextId;
    const source = await fs.readFile(new URL('./canvas-cdp-injected.js', import.meta.url), 'utf8');
    await activeCdp.send('Runtime.evaluate', { expression: source, contextId, awaitPromise: true, returnByValue: true });
    const expression = `window.__VND_CANVAS_CDP__.dispatch(${JSON.stringify(action)}, ${JSON.stringify(payload || {})})`;
    // Image generation is asynchronous and can take several minutes.
    // Do not use the short 12s default CDP timeout for this awaited promise.
    const result = await activeCdp.send('Runtime.evaluate', {
      expression, contextId, awaitPromise: true, returnByValue: true, userGesture: true
    }, 390000);
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'Eksekusi Canvas gagal.');
    return result.result?.value || { ok: false, message: 'Canvas tidak mengembalikan respons.' };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  } finally {
    if (activeCdp) activeCdp.close();
  }
}
