import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { LISTEN_RATE, MAX_SPEAK_CHARS, listen, mulaw, speak, wav } from './voice.js'
import { AUDIO_CACHE, handleVoice } from '../api/voice.js'
import { toMulaw } from '../src/lib/dictation.js'

const memory = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v) }, size: () => m.size } }
const engine = (heard = 'the halving step assumes order') => ({
  speak: vi.fn(async () => ({ samples: new Float32Array([0, 0.5, -0.5, 1, -1, 2]), rate: 24000 })),
  listen: vi.fn(async () => heard),
  warm: vi.fn(async () => {}),
})

describe('voice on the server', () => {
  it('writes 16-bit mono WAV at the voice model’s rate', () => {
    const out = wav(new Float32Array([0, 1, -1, 3]), 24000)
    expect(out.toString('ascii', 0, 4)).toBe('RIFF')
    expect(out.toString('ascii', 8, 12)).toBe('WAVE')
    expect(out.readUInt32LE(24)).toBe(24000)
    expect(out.readUInt16LE(34)).toBe(16)
    expect(out.length).toBe(44 + 8)
    expect([out.readInt16LE(44), out.readInt16LE(46), out.readInt16LE(48), out.readInt16LE(50)]).toEqual([0, 32767, -32767, 32767])
  })

  it('reads the browser’s mu-law speech back within a few percent', () => {
    const x = Float32Array.from({ length: 200 }, (_, i) => 0.8 * Math.sin(i / 9))
    const back = mulaw(Buffer.from(toMulaw(x)))
    expect(back).toHaveLength(200)
    expect(Math.max(...back.map((v, i) => Math.abs(v - x[i])))).toBeLessThan(0.03)
  })

  it('reads a question aloud once, then answers from the cache', async () => {
    const e = engine(), cache = memory()
    const first = await speak('  Why do you want to work here?  ', { engine: e, cache })
    const again = await speak('Why do you want to work here?', { engine: e, cache })
    expect(first).toMatchObject({ status: 200, cached: false })
    expect(again).toMatchObject({ status: 200, cached: true })
    expect(again.audio.equals(first.audio)).toBe(true)
    expect(e.speak).toHaveBeenCalledTimes(1)
    expect(e.speak).toHaveBeenCalledWith('Why do you want to work here?')
  })

  it('refuses empty or very long text', async () => {
    expect((await speak('   ', { engine: engine() })).status).toBe(400)
    expect((await speak('x'.repeat(MAX_SPEAK_CHARS + 1), { engine: engine() })).status).toBe(413)
  })

  it('transcribes speech and refuses pieces that are too long', async () => {
    const e = engine()
    expect(await listen(Buffer.alloc(LISTEN_RATE), { engine: e })).toEqual({ status: 200, data: { text: 'the halving step assumes order' } })
    expect(e.listen.mock.calls[0][0]).toHaveLength(LISTEN_RATE)
    expect((await listen(Buffer.alloc(LISTEN_RATE * 31), { engine: e })).status).toBe(413)
    expect((await listen(null, { engine: e })).status).toBe(400)
  })

  it('routes warm, speak and listen, and rate limits by network', async () => {
    const e = engine()
    expect(await handleVoice({ method: 'GET', action: 'warm' }, { engine: e })).toEqual({ status: 200, data: { ready: true } })
    expect(e.warm).toHaveBeenCalled()
    expect((await handleVoice({ method: 'GET', action: 'speak', text: 'Hello.' }, { engine: e })).audio).toBeInstanceOf(Buffer)
    expect((await handleVoice({ method: 'POST', action: 'listen', body: async () => Buffer.alloc(32) }, { engine: e })).data.text).toBe('the halving step assumes order')
    expect((await handleVoice({ method: 'POST', action: 'speak', text: 'Hello.' }, { engine: e })).status).toBe(405)
    expect((await handleVoice({ method: 'GET', action: 'listen' }, { engine: e })).status).toBe(405)
    expect(AUDIO_CACHE).toMatch(/public.*s-maxage=\d+.*immutable/)
    const busy = await handleVoice({ method: 'GET', action: 'speak', ip: '1.2.3.4', text: 'Hi.' }, { engine: e, rate: async () => 601 })
    expect(busy.status).toBe(429)
  })

  it('keeps the voice function’s vercel.json globs within Vercel’s 256-character limit', () => {
    const fn = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url))).functions['api/voice.js']
    expect(fn.excludeFiles.length).toBeLessThanOrEqual(256)
    expect(fn.includeFiles).toContain('af_heart.bin')
    expect(fn.excludeFiles).not.toMatch(/af_h|\.so\.1[,}]/)
  })
})
