import { describe, expect, it } from 'vitest'
import { MAX_CAPTURE, bookmarklet, captureLink, incomingLink, isCapture, isCaptureHash } from './capture.js'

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

  it('puts the page’s link in the window it opens, for sites that cut the tie between tabs', () => {
    const code = decodeURIComponent(bookmarklet('https://trystepwise.vercel.app').slice('javascript:'.length))
    expect(code).toContain("'/#capture='+encodeURIComponent(location.href)")
    // A fresh tab each time: reusing a named window only changes its #hash, which doesn't reload Stepwise.
    expect(code).toContain(",'_blank')")
    expect(isCaptureHash('#capture')).toBe(true)
    expect(isCaptureHash('#capture=https%3A%2F%2Fhuggingface.co%2Fblog%2Fx')).toBe(true)
    expect(isCaptureHash('#captured')).toBe(false)
    expect(captureLink('#capture=https%3A%2F%2Fhuggingface.co%2Fblog%2Fx')).toBe('https://huggingface.co/blog/x')
    expect(captureLink('#capture')).toBe('')
    expect(captureLink('#capture=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1&n=k3')).toBe('https://example.com/a?b=1')
    expect(captureLink('#capture=javascript%3Aalert(1)')).toBe('')
    expect(captureLink('#capture=%E0%A4%A')).toBe('')
  })
})

describe('Pages handed over by address', () => {
  it('reads ?add=', () => {
    expect(incomingLink('?add=https%3A%2F%2Fexample.com%2Fpost')).toEqual({ url: 'https://example.com/post', title: '', search: '' })
  })

  it('reads the Share menu, which on Android puts the link inside the text', () => {
    expect(incomingLink('?share_title=A+post&share_text=Worth+reading+https%3A%2F%2Fexample.com%2Fp%3Fa%3D1&share_url=')).toEqual({ url: 'https://example.com/p?a=1', title: 'A post', search: '' })
    expect(incomingLink('?share_url=https%3A%2F%2Fexample.com%2Fq&share_text=hi').url).toBe('https://example.com/q')
  })

  it('keeps other parameters and ignores pages with none of its own', () => {
    expect(incomingLink('?token=abc&add=https%3A%2F%2Fexample.com')).toEqual({ url: 'https://example.com/', title: '', search: '?token=abc' })
    expect(incomingLink('?token=abc')).toBe(null)
    expect(incomingLink('')).toBe(null)
  })

  it('finds no link when none was shared', () => {
    expect(incomingLink('?share_text=just+words')).toEqual({ url: '', title: '', search: '' })
    expect(incomingLink('?add=javascript%3Aalert(1)')).toEqual({ url: '', title: '', search: '' })
  })
})
