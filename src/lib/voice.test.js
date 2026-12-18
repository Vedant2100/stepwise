import { afterEach, expect, test, vi } from 'vitest'

const fakeWorker = (reply) => () => {
  const w = { onmessage: null, terminate: vi.fn(), postMessage: (m) => setTimeout(() => w.onmessage({ data: reply(m) }), 0) }
  return w
}

afterEach(() => { vi.resetModules(); vi.unstubAllGlobals() })

test('a voice model that fails to load reports the error and never uses the browser voice', async () => {
  const speak = vi.fn()
  vi.stubGlobal('Worker', class {})
  vi.stubGlobal('speechSynthesis', { speak, cancel() {}, getVoices: () => [] })
  vi.stubGlobal('window', { __stepwiseTtsWorker: fakeWorker(() => ({ type: 'error', message: 'Failed to fetch' })), speechSynthesis: { speak } })
  const { speakAloud, voiceState } = await import('./voice.js')
  await speakAloud('Why do you want to work here?')
  expect(voiceState()).toMatchObject({ status: 'error', error: 'Failed to fetch' })
  expect(speak).not.toHaveBeenCalled()
})

test('speaking waits for the model to load instead of reading with the browser voice', async () => {
  const spoken = []
  vi.stubGlobal('Worker', class {})
  vi.stubGlobal('window', { __stepwiseTtsWorker: fakeWorker((m) => (m.type === 'load' ? { type: 'ready' } : (spoken.push(m.text), { type: 'audio', id: m.id, samples: new Float32Array(10), rate: 24000 }))) })
  const buffer = { copyToChannel() {}, duration: 0.1 }
  vi.stubGlobal('AudioContext', class { currentTime = 0; destination = {}; resume = async () => {}; createBuffer = () => buffer; createBufferSource = () => ({ connect() {}, start() {}, stop() {} }) })
  const { speakAloud, voiceState } = await import('./voice.js')
  await speakAloud('First sentence. Second one?')
  expect(voiceState().status).toBe('ready')
  expect(spoken).toEqual(['First sentence.', 'Second one?'])
})

test('when the browser holds back sound, the question waits and plays on the next click', async () => {
  const spoken = []
  vi.stubGlobal('Worker', class {})
  vi.stubGlobal('window', { __stepwiseTtsWorker: fakeWorker((m) => (m.type === 'load' ? { type: 'ready' } : (spoken.push(m.text), { type: 'audio', id: m.id, samples: new Float32Array(10), rate: 24000 }))) })
  const buffer = { copyToChannel() {}, duration: 0.1 }
  let allowed = false
  vi.stubGlobal('AudioContext', class {
    currentTime = 0
    destination = {}
    get state() { return allowed ? 'running' : 'suspended' }
    resume = () => (allowed ? Promise.resolve() : new Promise(() => {}))
    createBuffer = () => buffer
    createBufferSource = () => ({ connect() {}, start() {}, stop() {} })
  })
  const { speakAloud, unlockAudio, voiceState } = await import('./voice.js')
  await speakAloud('Tell me about a hard bug.')
  expect(voiceState()).toMatchObject({ status: 'ready', blocked: true })
  expect(spoken).toEqual([])
  allowed = true
  unlockAudio()
  await vi.waitFor(() => expect(spoken).toEqual(['Tell me about a hard bug.']))
  expect(voiceState().blocked).toBe(false)
})
