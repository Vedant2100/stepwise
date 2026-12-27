import { describe, expect, it } from 'vitest'
import { MAX_CAPTURE, bookmarklet, isCapture } from './capture.js'

describe('Send to Stepwise', () => {
  it('builds a bookmarklet that only talks to Stepwise’s own origin', () => {
    const b = bookmarklet('https://trystepwise.vercel.app')
    expect(b.startsWith('javascript:')).toBe(true)
    const code = decodeURIComponent(b.slice('javascript:'.length))
    expect(code).toContain('const o="https://trystepwise.vercel.app"')
    expect(code).toContain('e.origin!==o')
    expect(code).toContain('w.postMessage({type:\'stepwise-capture\'')
    expect(() => new Function(code)).not.toThrow()
  })

  it('accepts only a well-formed capture', () => {
    expect(isCapture({ type: 'stepwise-capture', html: '<p>x</p>', url: 'https://x.com/a' })).toBe(true)
    expect(isCapture({ type: 'stepwise-capture', html: '<p>x</p>', url: 'javascript:alert(1)' })).toBe(false)
    expect(isCapture({ type: 'other', html: '<p>x</p>', url: 'https://x.com/a' })).toBe(false)
    expect(isCapture({ type: 'stepwise-capture', html: 'x'.repeat(MAX_CAPTURE + 1), url: 'https://x.com/a' })).toBe(false)
  })
})
