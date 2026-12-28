import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => { vi.resetModules(); vi.unstubAllGlobals() })

const audioContext = (allowed = () => true) => class {
  currentTime = 0
  destination = {}
  get state() { return allowed() ? 'running' : 'suspended' }
  resume = () => (allowed() ? Promise.resolve() : new Promise(() => {}))
  decodeAudioData = async () => ({ duration: 0.1 })
  createBuffer = () => ({})
  createBufferSource = () => ({ connect() {}, start() {}, stop() {} })
}

function server(spoken, { fail = false } = {}) {
  return vi.fn(async (url, init) => {
    if (url.includes('action=warm')) return new Response('{"ready":true}')
    if (fail) return new Response(JSON.stringify({ error: 'Something went wrong on our side. Try again in a moment.' }), { status: 500 })
    spoken.push(JSON.parse(init.body).text)
    return new Response(new Uint8Array(64))
  })
}

test('a question is read by the server, one sentence at a time, never by the browser voice', async () => {
  const spoken = []
  const speak = vi.fn()
  vi.stubGlobal('fetch', server(spoken))
  vi.stubGlobal('speechSynthesis', { speak })
  vi.stubGlobal('AudioContext', audioContext())
  const { speakAloud, voiceState } = await import('./voice.js')
  await speakAloud('First sentence. Second one?')
  expect(spoken).toEqual(['First sentence.', 'Second one?'])
  expect(voiceState()).toMatchObject({ error: '', waiting: false, blocked: false })
  expect(speak).not.toHaveBeenCalled()
})

test('a failed request says so instead of staying silent', async () => {
  vi.stubGlobal('fetch', server([], { fail: true }))
  vi.stubGlobal('AudioContext', audioContext())
  const { speakAloud, voiceState } = await import('./voice.js')
  await speakAloud('Why do you want to work here?')
  expect(voiceState()).toMatchObject({ error: 'Something went wrong on our side. Try again in a moment.', waiting: false })
})

test('questions fetched ahead play without asking the server again', async () => {
  const spoken = []
  vi.stubGlobal('fetch', server(spoken))
  vi.stubGlobal('AudioContext', audioContext())
  const { prefetchVoice, speakAloud } = await import('./voice.js')
  prefetchVoice(['Tell me about a hard bug.', 'Why this team?'])
  await speakAloud('Why this team?')
  expect(spoken).toEqual(['Tell me about a hard bug.', 'Why this team?'])
})

test('when the browser holds back sound, the question waits and plays on the next click', async () => {
  const spoken = []
  let allowed = false
  vi.stubGlobal('fetch', server(spoken))
  vi.stubGlobal('AudioContext', audioContext(() => allowed))
  const { speakAloud, unlockAudio, voiceState } = await import('./voice.js')
  await speakAloud('Tell me about a hard bug.')
  expect(voiceState().blocked).toBe(true)
  allowed = true
  unlockAudio()
  await vi.waitFor(() => expect(voiceState()).toMatchObject({ blocked: false, waiting: false }))
  expect(spoken).toEqual(['Tell me about a hard bug.'])
})
