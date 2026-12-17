import { lexVector } from './semantic.js'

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

function readCache() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} }
}
function writeCache(c) {
  try { localStorage.setItem(KEY, JSON.stringify(c)) } catch { /* storage full: embeddings are recomputed next time */ }
}

export const lexical = (texts) => texts.map(lexVector)

function modelEmbed(texts) {
  if (window.__stepwiseNoEmbedModel) return Promise.reject(new Error('off'))
  worker ??= new Worker(new URL('./embed.worker.js', import.meta.url), { type: 'module' })
  const id = ++seq
  return new Promise((resolve, reject) => {
    const on = ({ data }) => {
      if (data.id !== id) return
      worker.removeEventListener('message', on)
      if (data.error) return reject(new Error(data.error))
      resolve(texts.map((_, i) => data.data.slice(i * data.dim, (i + 1) * data.dim)))
    }
    worker.addEventListener('message', on)
    worker.postMessage({ id, texts })
  })
}

export async function semanticVectors(texts) {
  const cache = readCache()
  const keys = texts.map(hash)
  const missing = [...new Set(keys.filter((k) => !cache[k]))]
  if (missing.length) {
    const byKey = new Map(keys.map((k, i) => [k, texts[i]]))
    const vecs = await modelEmbed(missing.map((k) => byKey.get(k)))
    missing.forEach((k, i) => { cache[k] = pack(vecs[i]) })
    writeCache(cache)
  }
  return keys.map((k) => unpack(cache[k]))
}
