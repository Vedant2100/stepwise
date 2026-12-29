export const RATE = 16000
const PREF = 'stepwise.stt'
const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)

export const canDictate = () => Boolean(SR || navigator.mediaDevices?.getUserMedia)
const join = (a, b) => [a.trim(), b.trim()].filter(Boolean).join(' ')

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

// 16 kHz float samples as 8-bit mu-law (G.711), half the bytes of 16-bit
// samples; the server's speech model hears no difference.
export function toMulaw(samples) {
  const out = new Uint8Array(samples.length)
  for (let i = 0; i < samples.length; i++) {
    let x = Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767)
    const sign = x < 0 ? 0x80 : 0
    if (sign) x = -x
    x = Math.min(x, 32635) + 0x84
    let exp = 7
    for (let mask = 0x4000; (x & mask) === 0 && exp > 0; mask >>= 1) exp--
    out[i] = ~(sign | (exp << 4) | ((x >> (exp + 3)) & 0x0f)) & 0xff
  }
  return out
}

// Pieces go to the server one at a time, so the words come back in order.
async function transcribe(samples) {
  const res = await fetch('/api/voice?action=listen', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: toMulaw(samples).buffer })
  const data = await res.json().catch(() => null)
  if (!res.ok || typeof data?.text !== 'string') throw new Error(data?.error || 'Voice input stopped working.')
  return data.text
}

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
        else if (['network', 'service-not-allowed', 'language-not-supported'].includes(e.error) && !heard) { want = false; switchToServer() }
        else if (e.error !== 'no-speech' && e.error !== 'aborted') fails++
      }
      rec.onend = () => {
        said = join(said, session)
        session = ''
        if (engine !== self) return
        if (want && fails < 3) return begin()
        if (want) { want = false; switchToServer() }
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
    function switchToServer() {
      localStorage.setItem(PREF, 'server')
      engine = serverEngine(join(said, session))
    }
    onStatus('Listening')
    begin()
    return self
  }

  function serverEngine(prefix = '') {
    let text = prefix, stopped = false, pending = 0, settle = null, chain = Promise.resolve()
    let stream = null, ctx = null, node = null
    const seg = makeSegmenter()
    const settled = () => { if (stopped && pending === 0) { onStatus(''); settle?.(text) } }
    const halt = () => {
      stopped = true
      node?.disconnect()
      ctx?.close().catch(() => {})
      stream?.getTracks().forEach((t) => t.stop())
      node = ctx = stream = null
    }
    let failed = false
    const send = (audio) => {
      pending++
      chain = chain.then(() => (failed ? null : transcribe(audio))).then(
        (heard) => { if (heard) { text = join(text, heard); onText(text) } },
        () => { failed = true; halt(); onError('Voice input stopped working. Type the rest of your answer.') },
      ).finally(() => { pending--; settled() })
    }
    onStatus('Listening')
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then((s) => {
      if (stopped) return s.getTracks().forEach((t) => t.stop())
      stream = s
      ctx = new AudioContext()
      const rate = ctx.sampleRate
      const source = ctx.createMediaStreamSource(s)
      node = ctx.createScriptProcessor(4096, 1, 1)
      // Read the rate once: a last audio chunk can arrive just after stopping clears the context.
      node.onaudioprocess = (e) => {
        if (stopped) return
        const piece = seg.push(downsample(new Float32Array(e.inputBuffer.getChannelData(0)), rate))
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
        halt()
        if (pending) onStatus('Writing down your answer…')
        settled()
        setTimeout(() => resolve(text), 60000)
      }),
    }
  }

  return {
    start() { engine = !SR || navigator.brave || localStorage.getItem(PREF) ? serverEngine() : browserEngine() },
    stop: () => (engine ? engine.stop() : Promise.resolve('')),
  }
}
