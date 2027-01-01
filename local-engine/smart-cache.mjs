import { createHash } from 'node:crypto';

// ============================================================
// ANIMACUAN SMART CACHE ENGINE
// Version 1.0.0
// In-memory cache: no plaintext story files on disk.
// ============================================================

const DEFAULT_TTL = 12 * 60 * 60 * 1000;
const MAX_ENTRIES = 40;
const MAX_CACHE_BYTES = 30 * 1024 * 1024;
const MAX_RESULT_BYTES = 2 * 1024 * 1024;

const cache = new Map();
const pending = new Map();

let totalCacheBytes = 0;
let cacheHits = 0;
let cacheMisses = 0;
let deduplicatedRequests = 0;

function hashKey(value) {
  return createHash('sha256')
    .update(String(value))
    .digest('hex');
}

function removeEntry(key) {
  const entry = cache.get(key);

  if (!entry) return;

  totalCacheBytes -= entry.bytes;
  cache.delete(key);
}

function cleanExpired() {
  const now = Date.now();

  for (const [key, entry] of cache.entries()) {
    if (entry.expiresAt <= now) {
      removeEntry(key);
    }
  }
}

function enforceLimits() {
  cleanExpired();

  while (
    cache.size > MAX_ENTRIES ||
    totalCacheBytes > MAX_CACHE_BYTES
  ) {
    const oldestKey = cache.keys().next().value;

    if (!oldestKey) break;

    removeEntry(oldestKey);
  }
}

function getCached(key) {
  const entry = cache.get(key);

  if (!entry) return null;

  if (entry.expiresAt <= Date.now()) {
    removeEntry(key);
    return null;
  }

  // Move entry to the newest position (LRU).
  cache.delete(key);
  cache.set(key, entry);

  return entry.value;
}

function saveCached(key, value, ttl) {
  if (typeof value !== 'string') return;

  const bytes = Buffer.byteLength(value, 'utf8');

  if (bytes > MAX_RESULT_BYTES) return;

  removeEntry(key);

  cache.set(key, {
    value,
    bytes,
    createdAt: Date.now(),
    expiresAt: Date.now() + ttl
  });

  totalCacheBytes += bytes;

  enforceLimits();
}

/**
 * Return an existing result when the same request
 * has already been completed.
 *
 * Identical requests running simultaneously share
 * one Gemini operation.
 */
export async function getOrCreate(
  keyMaterial,
  factory,
  options = {}
) {
  if (typeof factory !== 'function') {
    throw new Error('Cache factory harus berupa fungsi.');
  }

  const ttl = Math.max(
    1000,
    Number(options.ttl) || DEFAULT_TTL
  );

  const key = hashKey(keyMaterial);

  const cached = getCached(key);

  if (cached !== null) {
    cacheHits++;
    return cached;
  }

  if (pending.has(key)) {
    deduplicatedRequests++;
    return pending.get(key);
  }

  cacheMisses++;

  const task = (async () => {
    try {
      const result = await factory();

      // Only successful string results are cached.
      if (typeof result === 'string') {
        saveCached(key, result, ttl);
      }

      return result;
    } finally {
      pending.delete(key);
    }
  })();

  pending.set(key, task);

  return task;
}

export function getCacheStats() {
  cleanExpired();

  return {
    entries: cache.size,
    pending: pending.size,
    memoryBytes: totalCacheBytes,
    memoryMB: Number(
      (totalCacheBytes / 1024 / 1024).toFixed(2)
    ),
    hits: cacheHits,
    misses: cacheMisses,
    deduplicatedRequests,
    ttlHours: DEFAULT_TTL / 3600000,
    maxEntries: MAX_ENTRIES,
    maxMemoryMB: MAX_CACHE_BYTES / 1024 / 1024
  };
}

export function clearCache() {
  cache.clear();

  totalCacheBytes = 0;

  return true;
}
