const LIB = 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js'
const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX'

let tts = null
const files = new Map()

function progress(p) {
  if (p.status !== 'progress' || !p.total) return
  files.set(p.file, [p.loaded, p.total])
  let loaded = 0, total = 0
  for (const [l, t] of files.values()) { loaded += l; total += t }
  self.postMessage({ type: 'progress', loaded, total })
}

const load = () => (tts ??= import(/* @vite-ignore */ LIB)
  .then(({ KokoroTTS }) => KokoroTTS.from_pretrained(MODEL, { dtype: 'q8', device: 'wasm', progress_callback: progress }))
  .catch((e) => { tts = null; throw e }))

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') {
      await load()
      self.postMessage({ type: 'ready' })
    } else if (data.type === 'speak') {
      const out = await (await load()).generate(data.text, { voice: 'af_heart' })
      self.postMessage({ type: 'audio', id: data.id, samples: out.audio, rate: out.sampling_rate }, [out.audio.buffer])
    }
  } catch (e) {
    self.postMessage({ type: 'error', id: data.id, message: String(e?.message ?? e) })
  }
}
