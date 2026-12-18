const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2'
const MODEL = 'Xenova/all-MiniLM-L6-v2'

let run = null
const load = () => (run ??= import(/* @vite-ignore */ LIB).then(({ pipeline, env }) => {
  env.allowLocalModels = false
  return pipeline('feature-extraction', MODEL, {
    dtype: 'q8',
    device: 'wasm',
    progress_callback: (p) => {
      if (p.status === 'progress' && p.total) self.postMessage({ type: 'progress', loaded: p.loaded, total: p.total })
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
