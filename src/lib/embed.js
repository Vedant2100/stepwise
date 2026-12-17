const KEY = 'stepwise.embed'
let worker = null
let seq = 0

const hash = (s) => {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0
  return h.toString(36)
}
const pack = (v) => btoa(String.fromCharCode(...Int8Array.from(v, (x) => Math.max(-127, Math.min(127, Math.round(x * 127)))).map((b) => b & 255)))
const unpack = (s) => Float32Array.from(atob(s), (c) => ((c.charCodeAt(0) << 24) >> 24) / 127)

function embed(texts, onProgress) {
  worker ??= window.__stepwiseEmbedWorker?.() ?? new Worker(new URL('./embed.worker.js', import.meta.url), { type: 'module' })
  const id = ++seq
  return new Promise((resolve, reject) => {
    const on = ({ data }) => {
      if (data.type === 'progress') return onProgress?.(data.loaded / data.total)
      if (data.id !== id) return
      worker.removeEventListener('message', on)
      if (data.error) return reject(new Error(`The map’s language model couldn’t run: ${data.error}`))
      resolve(texts.map((_, i) => data.data.slice(i * data.dim, (i + 1) * data.dim)))
    }
    worker.addEventListener('message', on)
    worker.postMessage({ id, texts })
  })
}

export async function vectorsFor(texts, onProgress) {
  const cache = JSON.parse(localStorage.getItem(KEY) || '{}')
  const keys = texts.map(hash)
  const missing = [...new Set(keys.filter((k) => !cache[k]))]
  if (missing.length) {
    const byKey = new Map(keys.map((k, i) => [k, texts[i]]))
    const vecs = await embed(missing.map((k) => byKey.get(k)), onProgress)
    missing.forEach((k, i) => { cache[k] = pack(vecs[i]) })
    localStorage.setItem(KEY, JSON.stringify(cache))
  }
  return keys.map((k) => unpack(cache[k]))
}
