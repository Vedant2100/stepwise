const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2'
const MODEL = 'Xenova/all-MiniLM-L6-v2'

let run = null
const files = new Map()
let shown = 0
const load = () => (run ??= import(/* @vite-ignore */ LIB).then(({ pipeline, env }) => {
  env.allowLocalModels = false
  return pipeline('feature-extraction', MODEL, {
    dtype: 'q8',
    device: 'wasm',
    // The model comes in several files; report one total so the bar fills once instead of restarting per file.
    progress_callback: (p) => {
      if (p.status !== 'progress' || !p.total) return
      files.set(p.file, [p.loaded, p.total])
      let loaded = 0, total = 0
      for (const [l, t] of files.values()) { loaded += l; total += t }
      shown = Math.max(shown, loaded / total)
      self.postMessage({ type: 'progress', loaded: shown, total: 1 })
    },
  })
}))

self.onmessage = async ({ data }) => {
  try {
    const embed = await load()
    const out = await embed(data.texts, { pooling: 'mean', normalize: true })
    self.postMessage({ id: data.id, dim: out.dims.at(-1), data: out.data })
  } catch (e) {
    self.postMessage({ id: data.id, error: String(e?.message ?? e) })
  }
}
