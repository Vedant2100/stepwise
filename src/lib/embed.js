import { EMBED_CACHE as KEY } from './storage.js'
let worker = null
let seq = 0


export async function vectorsFor(texts, onProgress) {
  const cache = JSON.parse(localStorage.getItem(KEY) || '{}')
  const keys = texts.map((t) => {
    let h = 5381
    for (let i = 0; i < t.length; i++) h = (Math.imul(h, 33) ^ t.charCodeAt(i)) >>> 0
    return h.toString(36)
  })
  const missing = [...new Set(keys.filter((k) => !cache[k]))]
  if (missing.length) {
    const byKey = new Map(keys.map((k, i) => [k, texts[i]]))
    worker ??= window.__stepwiseEmbedWorker?.() ?? new Worker(new URL('./embed.worker.js', import.meta.url), { type: 'module' })
    const id = ++seq
    const batch = missing.map((k) => byKey.get(k))
    const vecs = await new Promise((resolve, reject) => {
      const on = ({ data }) => {
        if (data.type === 'progress') return onProgress?.(data.loaded / data.total)
        if (data.id !== id) return
        worker.removeEventListener('message', on)
        if (data.error) { console.error('map model failed:', data.error); return reject(new Error('This device couldn’t run the model that places your ideas.')) }
        resolve(batch.map((_, i) => data.data.slice(i * data.dim, (i + 1) * data.dim)))
      }
      worker.addEventListener('message', on)
      worker.postMessage({ id, texts: batch })
    })
    missing.forEach((k, i) => { cache[k] = btoa(String.fromCharCode(...Uint8Array.from(vecs[i], (x) => Math.max(-127, Math.min(127, Math.round(x * 127))) & 255))) })
    // Only a cache: a full device just means the vectors are worked out again next time.
    try { localStorage.setItem(KEY, JSON.stringify(cache)) } catch { /* no room */ }
  }
  return keys.map((k) => Float32Array.from(atob(cache[k]), (c) => ((c.charCodeAt(0) << 24) >> 24) / 127))
}
