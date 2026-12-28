import { describe, expect, it, vi } from 'vitest'
import { LISTEN_RATE, MAX_SPEAK_CHARS, listen, pcm16, speak, wav } from './voice.js'
import { handleVoice } from '../api/voice.js'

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

  it('reads 16-bit samples back as floats', () => {
    const b = Buffer.alloc(4); b.writeInt16LE(16384, 0); b.writeInt16LE(-32768, 2)
    expect(Array.from(pcm16(b))).toEqual([0.5, -1])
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
    expect(await listen(Buffer.alloc(LISTEN_RATE * 2), { engine: e })).toEqual({ status: 200, data: { text: 'the halving step assumes order' } })
    expect(e.listen.mock.calls[0][0]).toHaveLength(LISTEN_RATE)
    expect((await listen(Buffer.alloc(LISTEN_RATE * 2 * 31), { engine: e })).status).toBe(413)
    expect((await listen(null, { engine: e })).status).toBe(400)
  })

  it('routes warm, speak and listen, and rate limits by network', async () => {
    const e = engine()
    expect(await handleVoice({ method: 'GET', action: 'warm' }, { engine: e })).toEqual({ status: 200, data: { ready: true } })
    expect(e.warm).toHaveBeenCalled()
    expect((await handleVoice({ method: 'POST', action: 'speak', json: { text: 'Hello.' } }, { engine: e })).audio).toBeInstanceOf(Buffer)
    expect((await handleVoice({ method: 'POST', action: 'listen', body: async () => Buffer.alloc(32) }, { engine: e })).data.text).toBe('the halving step assumes order')
    expect((await handleVoice({ method: 'GET', action: 'speak' }, { engine: e })).status).toBe(405)
    const busy = await handleVoice({ method: 'POST', action: 'speak', ip: '1.2.3.4', json: { text: 'Hi.' } }, { engine: e, rate: async () => 601 })
    expect(busy.status).toBe(429)
  })
})
