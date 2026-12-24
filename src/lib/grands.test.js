import { describe, expect, it } from 'vitest'
import { grandClimb } from './grand.js'
import { CS336, CS336_LECTURES, GRANDS, grandGroups, grandTracks, isGrandStarter, seriesOf } from './grands.js'
import { BKT, MASTERED } from './learner.js'
import { envForConcept } from './planner.js'
import { validateExercise } from './schemas.js'
import { STARTERS } from './starters.js'
import { validTracks } from './storage.js'

describe('CS336 grand climb', () => {
  it('is a featured starter that adds six whole climbs in course order, with no progress', async () => {
    expect(STARTERS).toContain(CS336)
    expect(isGrandStarter(CS336)).toBe(true)
    const tracks = grandTracks(await GRANDS[CS336].load(), 1000)
    expect(validTracks(tracks)).toBe(true)
    expect(tracks.map((t) => t.title.split(' — ')[0])).toEqual(['CS336 1', 'CS336 2', 'CS336 3', 'CS336 4', 'CS336 5', 'CS336 6'])
    expect(tracks.map((t) => t.grand)).toEqual([1, 2, 3, 4, 5, 6].map((order) => ({ id: 'cs336', title: 'CS336', order })))
    expect(tracks.reduce((n, t) => n + t.concepts.length, 0)).toBe(115)
    expect(new Set(tracks.map((t) => t.id)).size).toBe(6)
    for (const t of tracks) {
      expect(t.log).toEqual([])
      expect(t.concepts.every((c) => c.pL === BKT.init && c.attempts === 0 && c.review === null)).toBe(true)
      expect(t.seededReps.length).toBeGreaterThan(0)
    }
  })

  it('has a seeded exercise for every step that passes its workspace schema, so starting needs no model call', async () => {
    const tracks = grandTracks(await GRANDS[CS336].load())
    const bad = []
    for (const t of tracks) for (const c of t.concepts) {
      const ex = t.seeded[c.id]
      if (!ex) { bad.push(`${t.title}: ${c.id} has no exercise`); continue }
      const { env: _env, ...body } = ex
      const res = validateExercise(envForConcept(c, t), body)
      if (!res.ok) bad.push(`${t.title}: ${c.id} ${res.errors.join('; ')}`)
    }
    expect(bad).toEqual([])
  })

  it('groups named grand climbs in course order and leaves other climbs out', () => {
    const c = (pL) => ({ id: String(Math.random()), name: 'x', type: 'concept', prereqs: [], pL, attempts: 0, review: null })
    const t = (id, grand, pL = BKT.init) => ({ id, title: id, concepts: [c(pL)], ...(grand ? { grand } : {}) })
    const tracks = [t('b2', { id: 'b', title: 'B', order: 2 }), t('solo'), t('a1', { id: 'a', title: 'A', order: 1 }, MASTERED), t('b1', { id: 'b', title: 'B', order: 1 }, MASTERED)]
    const groups = grandGroups(tracks)
    expect(groups.map((g) => [g.title, g.tracks.map((x) => x.id)])).toEqual([['B', ['b1', 'b2']], ['A', ['a1']]])
    const g = grandClimb(groups[0].tracks, { inOrder: true })
    expect(g.climbs.map((x) => x.id)).toEqual(['b1', 'b2'])
    expect(g.next.id).toBe('b2')
  })
})

describe('CS336 lectures grand climb', () => {
  it('is a featured starter that adds one climb per lecture, in order, with no progress', async () => {
    expect(STARTERS).toContain(CS336_LECTURES)
    expect(isGrandStarter(CS336_LECTURES)).toBe(true)
    const tracks = grandTracks(await GRANDS[CS336_LECTURES].load(), 1000)
    expect(validTracks(tracks)).toBe(true)
    expect(tracks.map((t) => t.title.split(' — ')[0])).toEqual(Array.from({ length: 18 }, (_, i) => `CS336 Lecture ${i + 1}`))
    expect(tracks.map((t) => t.grand)).toEqual(tracks.map((_, i) => ({ id: 'cs336-lectures', title: 'CS336 Lectures', order: i + 1 })))
    expect(tracks.reduce((n, t) => n + t.concepts.length, 0)).toBe(129)
    expect(tracks.map((t) => seriesOf(t).name)[0]).toBe('Overview and tokenization')
    for (const t of tracks) expect(t.concepts.every((c) => c.pL === BKT.init && c.attempts === 0 && c.review === null)).toBe(true)
  })

  it('has a seeded exercise for every step that passes its workspace schema', async () => {
    const tracks = grandTracks(await GRANDS[CS336_LECTURES].load())
    const bad = []
    for (const t of tracks) for (const c of t.concepts) {
      const ex = t.seeded[c.id]
      if (!ex) { bad.push(`${t.title}: ${c.id} has no exercise`); continue }
      const { env: _env, ...body } = ex
      const res = validateExercise(envForConcept(c, t), body)
      if (!res.ok) bad.push(`${t.title}: ${c.id} ${res.errors.join('; ')}`)
    }
    expect(bad).toEqual([])
  })

  it('ends each recorded lecture with what was said aloud, linked to that moment', async () => {
    const def = await GRANDS[CS336_LECTURES].load()
    for (const c of def.climbs.slice(0, 17)) {
      const last = c.concepts.at(-1)
      expect(last.name).toBe('Said in lecture')
      const cards = c.seeded[last.id].cards
      expect(cards.length).toBeGreaterThanOrEqual(6)
      for (const card of cards) expect(card.back).toMatch(/\[Lecture \d+ at \d+:\d\d\]\(https:\/\/www\.youtube\.com\/watch\?v=[\w-]+&t=\d+s\)/)
    }
  })
})

describe('CS336 step text', () => {
  it('keeps tasks free of bare section numbers, repeated sources and source links on recall cards', async () => {
    const def = await GRANDS[CS336].load()
    const texts = []
    const fronts = []
    for (const c of def.climbs) for (const s of Object.values(c.seeded)) {
      for (const k of ['brief', 'intro', 'problem', 'prompt']) if (s[k]) texts.push(s[k])
      if (s.debug) texts.push(s.debug.brief)
      for (const card of s.cards ?? []) fronts.push(card.front)
    }
    expect(texts.filter((t) => /\*\*Your task\.\*\* (A\d|Lectures?)\b/.test(t))).toEqual([])
    expect(texts.filter((t) => /\*\*Your task\.\*\*[^\n]*\n(CS336 )?A\d/.test(t))).toEqual([])
    expect(texts.filter((t) => /^Source: /m.test(t) && t.includes('**Official source:**'))).toEqual([])
    expect(texts.filter((t) => t.includes('Use the supplied inputs in the notebook'))).toEqual([])
    expect(fronts.filter((f) => f.includes('Official source'))).toEqual([])
  })
})

describe('goals list shelves', async () => {
  const { shelves } = await import('./grands.js')
  const t = (title, extra = {}) => ({ id: title, title, concepts: [], ...extra })
  it('shelves a numbered series in course order and leaves single climbs alone', () => {
    const list = shelves([t('CS336 5 — Reasoning RL'), t('Gradient descent, from scratch'), t('CS336 2 — Systems'), t('Personal notebooks: memory'), t('Personal notebooks: evaluation'), t('Composio — Agent evals')])
    expect(list.map((x) => x.title ?? x.track.title)).toEqual(['CS336', 'Gradient descent, from scratch', 'Personal notebooks', 'Composio — Agent evals'])
    expect(list[0].items.map((x) => x.name)).toEqual(['Systems', 'Reasoning RL'])
    expect(list[2].items.map((x) => x.name)).toEqual(['memory', 'evaluation'])
  })
  it('puts a started grand climb and imported climbs of the same course on one shelf', () => {
    const list = shelves([t('CS336 1 — Transformer', { grand: { id: 'cs336', title: 'CS336', order: 1 } }), t('CS336 3 — Scaling')])
    expect(list).toHaveLength(1)
    expect(list[0].items.map((x) => x.name)).toEqual(['Transformer', 'Scaling'])
  })
  it('keeps the assignments and the lectures on separate shelves', () => {
    const g = (title, id, gt, order) => t(title, { grand: { id, title: gt, order } })
    const list = shelves([g('CS336 Lecture 2 — PyTorch', 'cs336-lectures', 'CS336 Lectures', 2), g('CS336 1 — Transformer', 'cs336', 'CS336', 1), g('CS336 Lecture 1 — Overview', 'cs336-lectures', 'CS336 Lectures', 1), g('CS336 2 — Systems', 'cs336', 'CS336', 2)])
    expect(list.map((x) => x.title)).toEqual(['CS336 Lectures', 'CS336'])
    expect(list[0].items.map((x) => x.name)).toEqual(['Overview', 'PyTorch'])
  })
})
