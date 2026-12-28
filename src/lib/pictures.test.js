import { describe, expect, it } from 'vitest'
import { PICTURE_SPACE, drawPicture, parseCall } from './pictures.js'

describe('pictures from the free FLUX Space', () => {
  it('reads the picture’s address from the finished call', () => {
    const text = 'event: heartbeat\ndata: null\n\nevent: complete\ndata: [{"path": "/tmp/x.webp", "url": "https://space.example/file=/tmp/x.webp"}, 3]\n\n'
    expect(parseCall(text)).toBe('https://space.example/file=/tmp/x.webp')
  })

  it('says when the free pictures have run out, and when the call never finished', () => {
    expect(() => parseCall('event: error\ndata: "You have exceeded your ZeroGPU quota"\n\n')).toThrow('used up its free pictures')
    expect(() => parseCall('event: error\ndata: null\n\n')).toThrow('couldn’t draw this picture')
    expect(() => parseCall('event: heartbeat\ndata: null\n\n')).toThrow('didn’t finish')
  })

  it('asks for a styled picture with no words in it, and reports a refused request', async () => {
    const calls = []
    const fetcher = async (url, init) => { calls.push([url, init]); return { ok: false, status: 429 } }
    await expect(drawPicture('A robot reads a card.', 5, { fetcher })).rejects.toThrow('used up its free pictures')
    expect(calls[0][0]).toBe(`${PICTURE_SPACE}/gradio_api/call/infer`)
    const body = JSON.parse(calls[0][1].body)
    expect(body.data[0]).toMatch(/^A robot reads a card\. Papercraft.*No text/)
    expect(body.data.slice(1)).toEqual([5, false, 832, 640, 4])
  })
})
