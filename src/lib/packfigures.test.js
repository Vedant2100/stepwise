import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { packFigure } from './packfigures.js'

describe('figures for the featured packs', () => {
  const rie = { owner: 'Vedant2100', repo: 'research-implementation-engine' }
  const neet = { owner: 'neetcode-gh', repo: 'leetcode' }
  it('gives each RIE assignment its architecture diagram, and files exist', () => {
    for (const id of ['vit', 'nanogpt', 'llama', 'moe', 'mamba', 'samba', 'dpo']) {
      const md = packFigure(rie, { id: `scripts/assignments/${id}.py` })
      const src = md.match(/^!\[[^\]]+\]\((\/figures\/[\w/-]+\.svg)\)$/)?.[1]
      expect(src).toBeTruthy()
      expect(existsSync(`public${src}`)).toBe(true)
    }
  })
  it('shows NeetCode\'s binary search figure only in that section, and nothing elsewhere', () => {
    expect(packFigure(neet, { id: 'python/0704-binary-search.py', section: 'Binary Search' })).toMatch(/binary-search\.svg\)$/)
    expect(packFigure(neet, { id: 'python/0001-two-sum.py', section: 'Arrays & Hashing' })).toBe('')
    expect(packFigure({ owner: 'someone', repo: 'else' }, { id: 'scripts/assignments/vit.py' })).toBe('')
  })
})
