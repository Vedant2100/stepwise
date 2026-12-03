// Dictation for the interview room. Uses the browser's speech service where it works (Chrome, Safari),
// restarting it when it times out on silence. Where it doesn't (Brave, the Android app, Firefox) or it
// fails, records the microphone and transcribes on this device with Whisper (see stt.worker.js).

export const RATE = 16000
const PREF = 'stepwise.stt'
const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)

export const canDictate = () => Boolean(SR || navigator.mediaDevices?.getUserMedia)
const preferLocal = () => !SR || Boolean(navigator.brave) || localStorage.getItem(PREF) === 'local'
const join = (a, b) => [a.trim(), b.trim()].filter(Boolean).join(' ')

// Cut the recording at pauses, so each piece is transcribed while the learner keeps talking.
export function makeSegmenter({ min = 3, max = 12, pause = 0.5, threshold = 0.01 } = {}) {
  let chunks = [], length = 0, quiet = 0, voiced = false
  const take = () => {
    const out = new Float32Array(length)
    let at = 0
    for (const c of chunks) { out.set(c, at); at += c.length }
    const keep = voiced && length >= 0.3 * RATE
    chunks = []; length = 0; quiet = 0; voiced = false
    return keep ? out : null
  }
  return {
    push(chunk) {
      let sum = 0
      for (let i = 0; i < chunk.length; i++) sum += chunk[i] * chunk[i]
      if (Math.sqrt(sum / chunk.length) < threshold) quiet += chunk.length
      else { quiet = 0; voiced = true }
      chunks.push(chunk)
      length += chunk.length
      return (length >= min * RATE && quiet >= pause * RATE) || length >= max * RATE ? take() : null
    },
    flush: take,
  }
}

// Microphone audio arrives at the device's rate (often 48 kHz); Whisper wants 16 kHz.
export function downsample(input, fromRate) {
  if (fromRate === RATE) return input
  const ratio = fromRate / RATE
  const out = new Float32Array(Math.floor(input.length / ratio))
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio), end = Math.min(input.length, Math.floor((i + 1) * ratio))
    let sum = 0
    for (let j = start; j < end; j++) sum += input[j]
    out[i] = sum / Math.max(1, end - start)
  }
  return out
}

let worker = null
const getWorker = () => {
  worker ??= window.__stepwiseSttWorker?.() ?? new Worker(new URL('./stt.worker.js', import.meta.url), { type: 'module' })
  return worker
}

// onText(everything dictated since start), onStatus(short line or ''), onError(message).
export function createDictation({ lang, onText, onStatus, onError }) {
  let engine = null

  function browserEngine() {
    let want = true, said = '', session = '', heard = false, fails = 0, rec = null, done = null
    const begin = () => {
      rec = new SR()
      rec.continuous = true
      rec.interimResults = true
      rec.lang = lang
      rec.onresult = (e) => {
        heard = true
        fails = 0
        let finals = '', interim = ''
        for (let k = 0; k < e.results.length; k++) (e.results[k].isFinal ? (finals += e.results[k][0].transcript) : (interim += e.results[k][0].transcript))
        session = finals
        onText(join(said, finals + interim))
      }
      rec.onerror = (e) => {
        if (e.error === 'not-allowed') { want = false; onError('The microphone is blocked, so type your answer instead.') }
        else if (['network', 'service-not-allowed', 'language-not-supported'].includes(e.error) && !heard) { want = false; switchToDevice() }
        else if (e.error !== 'no-speech' && e.error !== 'aborted') fails++
      }
      rec.onend = () => {
        said = join(said, session)
        session = ''
        if (engine !== self) return
        if (want && fails < 3) return begin()
        if (want) { want = false; switchToDevice() }
        onStatus('')
        done?.(said)
      }
      rec.start()
    }
    const self = {
      stop: () => new Promise((resolve) => {
        want = false
        done = resolve
        rec?.stop()
        setTimeout(() => resolve(join(said, session)), 1500)
      }),
    }
    // The browser's service doesn't work here: remember that, and carry on with what was said.
    function switchToDevice() {
      localStorage.setItem(PREF, 'local')
      engine = deviceEngine(join(said, session))
    }
    onStatus('Listening')
    begin()
    return self
  }

  function deviceEngine(prefix = '') {
    let text = prefix, stopped = false, pending = 0, id = 0, settle = null
    let stream = null, ctx = null, node = null
    const seg = makeSegmenter()
    const w = getWorker()
    const send = (audio) => { pending++; w.postMessage({ type: 'transcribe', id: ++id, audio }, [audio.buffer]) }
    const settled = () => { if (stopped && pending === 0) { onStatus(''); settle?.(text) } }
    w.onmessage = ({ data }) => {
      if (data.type === 'progress') onStatus(`Getting speech recognition ready (one-time download, ${Math.round((data.loaded / data.total) * 100)}%)`)
      else if (data.type === 'ready') onStatus(stopped ? 'Writing down your answer…' : 'Listening')
      else if (data.type === 'text') { pending--; text = join(text, data.text); onText(text); settled() }
      else if (data.type === 'error') { pending = Math.max(0, pending - 1); onError('Speech recognition couldn’t start on this device. Type your answer instead.'); settled() }
    }
    w.postMessage({ type: 'load' })
    onStatus('Listening')
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then((s) => {
      if (stopped) return s.getTracks().forEach((t) => t.stop())
      stream = s
      ctx = new AudioContext()
      const source = ctx.createMediaStreamSource(s)
      node = ctx.createScriptProcessor(4096, 1, 1)
      node.onaudioprocess = (e) => {
        const piece = seg.push(downsample(new Float32Array(e.inputBuffer.getChannelData(0)), ctx.sampleRate))
        if (piece) send(piece)
      }
      source.connect(node)
      node.connect(ctx.destination)
    }, () => onError('The microphone is blocked, so type your answer instead.'))
    return {
      stop: () => new Promise((resolve) => {
        stopped = true
        settle = resolve
        const rest = seg.flush()
        if (rest) send(rest)
        node?.disconnect()
        ctx?.close()
        stream?.getTracks().forEach((t) => t.stop())
        if (pending) onStatus('Writing down your answer…')
        settled()
        setTimeout(() => resolve(text), 60000)
      }),
    }
  }

  return {
    start() { engine = preferLocal() ? deviceEngine() : browserEngine() },
    stop: () => (engine ? engine.stop() : Promise.resolve('')),
  }
}
