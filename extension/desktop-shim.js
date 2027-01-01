/* ANIMACUAN Desktop compatibility layer.
 * Implements only the Chrome Extension APIs used by the current renderer.
 * Browser-only actions (Gemini Canvas automation / ChatGPT Web) return an
 * explicit unsupported result rather than pretending to run.
 */
(() => {
  'use strict';

  const chromeRoot = window.chrome || (window.chrome = {});
  const listeners = new Set();
  const storageListeners = new Set();
  const STORAGE_KEY = 'animacuan.desktop.storage.v1';

  function readAll() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); }
    catch { return {}; }
  }
  function writeAll(value) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); return true; }
    catch { return false; }
  }
  function callbackResult(callback, value, error = null) {
    if (typeof callback !== 'function') return;
    runtime.lastError = error ? { message: error } : null;
    try { callback(value); }
    finally { runtime.lastError = null; }
  }

  const runtime = chromeRoot.runtime || (chromeRoot.runtime = {});
  runtime.lastError = null;
  runtime.getURL = (path = '') => new URL(String(path).replace(/^\//, ''), `${location.origin}/`).href;
  runtime.sendMessage = (message, callback) => {
    const target = message?.target;
    let response;
    if (target === 'ANIMACUAN_IMAGE_ENGINE') {
      response = { ok: false, success: false, error: 'Pembuatan gambar storyboard otomatis melalui Gemini Canvas belum tersedia pada aplikasi desktop.', message: 'Pembuatan gambar storyboard otomatis melalui Gemini Canvas belum tersedia pada aplikasi desktop.' };
    } else if (target === 'ANIMACUAN_CHATGPT' || String(message?.action || '').includes('CHATGPT')) {
      response = { ok: false, success: false, error: 'ChatGPT Web fallback belum tersedia pada aplikasi desktop. Gunakan provider Gemini.', message: 'ChatGPT Web fallback belum tersedia pada aplikasi desktop. Gunakan provider Gemini.' };
    } else {
      response = { ok: false, success: false, error: 'Aksi Chrome Extension ini belum dipindahkan ke aplikasi desktop.', message: 'Aksi Chrome Extension ini belum dipindahkan ke aplikasi desktop.' };
    }
    queueMicrotask(() => callbackResult(callback, response));
    return Promise.resolve(response);
  };
  runtime.onMessage = runtime.onMessage || {
    addListener(fn) { if (typeof fn === 'function') listeners.add(fn); },
    removeListener(fn) { listeners.delete(fn); },
    hasListener(fn) { return listeners.has(fn); }
  };

  const local = chromeRoot.storage?.local || {};
  local.get = (keys, callback) => {
    const all = readAll();
    let result = {};
    if (keys == null) result = all;
    else if (typeof keys === 'string') result[keys] = all[keys];
    else if (Array.isArray(keys)) for (const key of keys) result[key] = all[key];
    else if (typeof keys === 'object') {
      for (const [key, fallback] of Object.entries(keys)) result[key] = all[key] === undefined ? fallback : all[key];
    }
    if (typeof callback === 'function') queueMicrotask(() => callback(result));
    return Promise.resolve(result);
  };
  local.set = (items, callback) => {
    const all = readAll();
    const changes = {};
    for (const [key, value] of Object.entries(items || {})) {
      changes[key] = { oldValue: all[key], newValue: value };
      all[key] = value;
    }
    const ok = writeAll(all);
    if (ok) for (const fn of storageListeners) { try { fn(changes, 'local'); } catch (e) { console.error(e); } }
    if (typeof callback === 'function') queueMicrotask(() => callback());
    return ok ? Promise.resolve() : Promise.reject(new Error('Penyimpanan lokal gagal.'));
  };
  local.remove = (keys, callback) => {
    const all = readAll();
    const changes = {};
    for (const key of (Array.isArray(keys) ? keys : [keys])) {
      if (Object.prototype.hasOwnProperty.call(all, key)) {
        changes[key] = { oldValue: all[key] };
        delete all[key];
      }
    }
    const ok = writeAll(all);
    if (ok) for (const fn of storageListeners) { try { fn(changes, 'local'); } catch (e) { console.error(e); } }
    if (typeof callback === 'function') queueMicrotask(() => callback());
    return ok ? Promise.resolve() : Promise.reject(new Error('Penyimpanan lokal gagal.'));
  };
  local.clear = callback => {
    const old = readAll();
    const changes = Object.fromEntries(Object.entries(old).map(([key, value]) => [key, { oldValue: value }]));
    const ok = writeAll({});
    if (ok) for (const fn of storageListeners) { try { fn(changes, 'local'); } catch (e) { console.error(e); } }
    if (typeof callback === 'function') queueMicrotask(() => callback());
    return ok ? Promise.resolve() : Promise.reject(new Error('Penyimpanan lokal gagal.'));
  };
  const storage = chromeRoot.storage || (chromeRoot.storage = {});
  storage.local = local;
  storage.onChanged = storage.onChanged || {
    addListener(fn) { if (typeof fn === 'function') storageListeners.add(fn); },
    removeListener(fn) { storageListeners.delete(fn); },
    hasListener(fn) { return storageListeners.has(fn); }
  };
})();
