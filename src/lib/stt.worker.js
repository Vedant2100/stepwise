// Speech-to-text on the learner's own device, for browsers without a working speech service
// (Brave, Android WebView, Electron). Whisper base.en via transformers.js, loaded from its CDN only
// when first needed; the model is cached by the browser after the first download.
const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2'
const MODEL = 'Xenova/whisper-base.en'

let asr = null

function load() {
  asr ??= import(/* @vite-ignore */ LIB).then(({ pipeline, env }) => {
    env.allowLocalModels = false
    return pipeline('automatic-speech-recognition', MODEL, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (p) => {
        if (p.status === 'progress' && p.total) self.postMessage({ type: 'progress', loaded: p.loaded, total: p.total, file: p.file })
      },
    })
  })
  return asr
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') {
      await load()
      self.postMessage({ type: 'ready' })
    } else if (data.type === 'transcribe') {
      const run = await load()
      const out = await run(data.audio, { chunk_length_s: 30 })
      self.postMessage({ type: 'text', id: data.id, text: (out.text || '').trim() })
    }
  } catch (e) {
    asr = null
    self.postMessage({ type: 'error', id: data.id, message: String(e?.message || e) })
  }
}
