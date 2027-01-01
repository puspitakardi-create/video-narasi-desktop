(() => {
  if (window.__VND_CANVAS_CDP__) return;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const pending = new Map();
  let lastScenes = [];
  let activeId = null;
  let cancelled = false;

  function onAppMessage(event) {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== 'ANIMACUAN_APP') return;
    if (data.type === 'ANIMACUAN_ALL_RESULTS') lastScenes = Array.isArray(data.scenes) ? data.scenes : [];
    if (data.type === 'ANIMACUAN_SCENE_RESULT' || data.type === 'ANIMACUAN_SCENE_ERROR') {
      const entry = pending.get(data.id);
      if (!entry) return;
      pending.delete(data.id);
      activeId = null;
      if (data.type === 'ANIMACUAN_SCENE_ERROR' || data.status === 'error') entry.reject(new Error(data.error || 'Canvas gagal membuat gambar.'));
      else if (typeof data.imageUrl === 'string' && data.imageUrl.startsWith('data:image/')) {
        entry.resolve({ ok:true, dataUrl:data.imageUrl, mimeType:data.imageUrl.slice(5, data.imageUrl.indexOf(';')) || 'image/png', source:'vnd-chrome-cdp', sceneNumber:data.sceneNumber });
      } else entry.reject(new Error('Canvas selesai tetapi data gambar tidak diterima.'));
    }
  }
  window.addEventListener('message', onAppMessage, false);
  function askResults() { window.postMessage({ type:'ANIMACUAN_GET_RESULTS' }, '*'); }
  function isGeneratorDocument() {
    const title = String(document.title || '').trim().toLowerCase();
    const body = String(document.body?.innerText || '').toLowerCase();
    return title === 'animacuan image generator' || (body.includes('animacuan') && body.includes('image generator'));
  }
  async function probe() {
    for (let i=0;i<12;i++) {
      askResults();
      await wait(250);
      if (isGeneratorDocument()) return true;
    }
    return isGeneratorDocument();
  }
  async function dispatch(action, payload = {}) {
    if (action === 'CHECK_GEMINI_IMAGE_SESSION' || action === 'OPEN_GEMINI_IMAGE_CANVAS') {
      const ready = await probe();
      return { ok:true, ready, loggedIn:true, message:ready ? 'Gemini Canvas siap digunakan.' : 'Canvas belum siap. Buka aplikasi ANIMACUAN Image Generator di tab Gemini.' };
    }
    if (action === 'CANCEL_STORYBOARD_IMAGE') {
      cancelled = true;
      if (activeId && pending.has(activeId)) {
        const item = pending.get(activeId);
        pending.delete(activeId);
        item.reject(new Error('Permintaan dibatalkan dari VIDEO NARASI DESKTOP.'));
        activeId = null;
      }
      return { ok:true, message:'Permintaan pembatalan dikirim.' };
    }
    if (action !== 'GENERATE_STORYBOARD_IMAGE') return { ok:false, message:'Aksi Canvas tidak dikenal.' };
    if (pending.size) return { ok:false, message:'Masih ada proses gambar yang berjalan.' };
    if (!await probe()) return { ok:false, message:'Aplikasi Canvas belum siap. Muat ulang tab Gemini dan tunggu Canvas tampil.' };
    const prompt = String(payload.prompt || '').trim();
    if (!prompt) return { ok:false, message:'Prompt gambar kosong.' };
    const id = 'vnd-cdp-' + Date.now() + '-' + Math.random().toString(36).slice(2,9);
    const sceneNumber = Number(payload.sceneNumber) > 0 ? Number(payload.sceneNumber) : lastScenes.length + 1;
    const ratio = ['9:16','16:9','4:3','1:1','3:4'].includes(payload.ratio) ? payload.ratio : '9:16';
    cancelled = false;
    activeId = id;
    const resultPromise = new Promise((resolve,reject) => {
      const timer = setTimeout(() => { pending.delete(id); activeId = null; reject(new Error('Canvas belum mengirim hasil gambar dalam 6 menit. Periksa tab Canvas.')); }, 360000);
      pending.set(id, {
        resolve:value => { clearTimeout(timer); resolve(value); },
        reject:error => { clearTimeout(timer); reject(error); }
      });
    });
    window.postMessage({ type:'ANIMACUAN_ADD_SCENE', id, sceneNumber, prompt, ratio }, '*');
    try {
      const result = await resultPromise;
      if (cancelled) throw new Error('Permintaan dibatalkan.');
      return result;
    } finally {
      pending.delete(id);
      if (activeId === id) activeId = null;
    }
  }
  window.__VND_CANVAS_CDP__ = { dispatch };
})();