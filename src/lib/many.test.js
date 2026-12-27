import { describe, expect, it } from 'vitest'
import { DAY, betScore, byThread, namePosts, postsLabel, familiarity, normalizeWorked, checksFor, dueChecks, knownFrom, manyItem, modeStats, normalizeBets, normalizeGrade, normalizeGuesses, normalizeMerge, normalizeProblems, orderChecks, pooledClaims, recordCheck, suggestMode, teachable, normalizeComic, comicPrompt, shortName, normalizeWatch, watchPrompt, shapeAt, crossing } from './many.js'
import { validTracks } from './storage.js'

const claim = (id, post, quote, weight = 2) => ({ id, post, claim: `claim ${id}`, quote, kind: 'mechanism', weight, scope: '' })
const check = { setup: 's', ask: 'Which?', options: ['a', 'b', 'c'], answer: 1 }

describe('merging posts', () => {
  const claims = [claim('p0.c0.0', 0, 'Agents forget when context fills.'), claim('p1.c0.0', 1, 'Memory must be editable.')]
  it('keeps ideas backed by real claims, with their quotes and status', () => {
    const out = normalizeMerge({ theme: 'agent memory', ideas: [
      { claim: 'Agents forget when context fills', from: ['p0.c0.0', 'p1.c0.0'], status: 'known', check },
      { claim: 'Made up', from: ['p9.c0.0'], status: 'new', check },
      { claim: 'No check', from: ['p1.c0.0'], status: 'new' },
      { claim: 'Editable memory', from: '[p1.c0.0]', status: 'weird', check },
    ] }, claims)
    expect(out.theme).toBe('agent memory')
    expect(out.ideas.map((x) => [x.id, x.status, x.sources.length])).toEqual([['k0', 'known', 2], ['k1', 'new', 1]])
    expect(out.ideas[0].sources[1]).toEqual({ post: 1, quote: 'Memory must be editable.' })
    expect(teachable(out.ideas).map((x) => x.id)).toEqual(['k1'])
  })

  it('groups ideas into threads across posts, and takes nothing from posts set aside', () => {
    const three = [...claims, claim('p2.c0.0', 2, 'Apply by naming the professor.')]
    const out = normalizeMerge({ threads: [{ name: 'What memory needs', link: 'Both posts say memory must change as the agent learns.' }, { name: '' }], aside: [{ post: 2, why: 'an admissions page' }, { post: 9 }], ideas: [
      { claim: 'Forgetting', thread: 0, from: ['p0.c0.0'], check },
      { claim: 'Editing', thread: 7, from: ['p1.c0.0'], check },
      { claim: 'Admissions', thread: 0, from: ['p2.c0.0'], check },
    ] }, three, 3)
    expect(out.threads).toEqual([{ name: 'What memory needs', link: 'Both posts say memory must change as the agent learns.' }])
    expect(out.aside).toEqual([{ post: 2, why: 'an admissions page' }])
    expect(out.ideas.map((x) => [x.claim, x.thread])).toEqual([['Forgetting', 0], ['Editing', null]])
    expect(byThread(out.ideas, out.threads).map((g) => [g.name, g.ideas.map((x) => x.claim)])).toEqual([['What memory needs', ['Forgetting']], ['Also', ['Editing']]])
    expect(normalizeMerge({ ideas: [{ claim: 'x', from: ['p0.c0.0'], check }] }, claims).threads).toEqual([])
    const t = normalizeMerge({ tensions: [{ on: 'P0 says forget, P1 says edit.', from: ['p0.c0.0', 'p1.c0.0'] }, { on: 'One side only', from: ['p0.c0.0'] }, { on: 'Off theme', from: ['p0.c0.0', 'p2.c0.0'] }], aside: [{ post: 2 }], ideas: [] }, three, 3).tensions
    expect(t).toEqual([{ on: 'P0 says forget, P1 says edit.', sources: [{ post: 0, quote: 'Agents forget when context fills.' }, { post: 1, quote: 'Memory must be editable.' }] }])
    expect(postsLabel([{ title: 'A', url: 'u' }, { title: 'Your notes', url: '' }])).toBe('1 post and your notes')
    expect(postsLabel([{ title: 'A', url: 'u' }, { title: 'B', url: 'v' }])).toBe('2 posts')
    expect(namePosts('P0 and P2 agree; P9 does not.', [{ title: 'Dreaming' }, {}, { title: 'Dreams' }])).toBe('“Dreaming” and “Dreams” agree; P9 does not.')
  })

  it('gives each post a fair share of the request budget', () => {
    const long = Array.from({ length: 40 }, (_, i) => ({ ...claim(`c${i}`, 0, 'q'.repeat(300), i % 3 + 1) }))
    const short = [claim('c0', 1, 'Short post claim here.', 3)]
    const pooled = pooledClaims([long, short], 4000)
    expect(pooled.filter((c) => c.post === 0).length).toBeLessThan(40)
    expect(pooled.filter((c) => c.post === 1).map((c) => c.id)).toEqual(['p1.c0'])
  })

  it('knows what the learner already knows from climbs and posts', () => {
    const tracks = [{ kind: 'reading', reading: { ideas: [{ takeaway: 'Retrieval beats rereading' }] }, concepts: [] }, { concepts: [{ name: 'Softmax', summary: 'turns scores into weights', pL: 0.9 }, { name: 'Unlearned', pL: 0.2 }] }]
    expect(knownFrom(tracks)).toEqual(['Retrieval beats rereading', 'Softmax: turns scores into weights'])
  })
})

describe('background and worked examples', () => {
  it('keeps assumed terms that have a primer and a real check', () => {
    const claims = [claim('p0.c0.0', 0, 'Agents forget when context fills.')]
    const out = normalizeMerge({ ideas: [{ claim: 'x', from: ['p0.c0.0'], check }], assumes: [{ term: 'KV cache', primer: 'Stored keys and values.', check }, { term: 'No primer', check }, { term: 'Bad', primer: 'p', check: { ask: 'q', options: ['a'], answer: 3 } }] }, claims)
    expect(out.assumes.map((a) => a.term)).toEqual(['KV cache'])
    expect(normalizeMerge({ ideas: [] }, claims).assumes).toEqual([])
  })

  it('keeps worked examples with real steps, and the learner’s steps only with valid options', () => {
    const ex = normalizeWorked({ examples: [
      { setup: 's', ask: 'Fix it?', result: 'r', steps: [{ text: 'one', idea: 'k0' }, { text: 'two', idea: 'k9', options: ['a', 'b', 'c'], answer: 2 }, { text: 'three', options: ['a'], answer: 0 }] },
      { ask: 'Too short', steps: [{ text: 'only' }] },
    ] }, [{ id: 'k0' }])
    expect(ex).toHaveLength(1)
    expect(ex[0].steps.map((s) => [s.idea, s.answer ?? null])).toEqual([['k0', null], [null, 2], [null, null]])
  })
})

describe('the four ways', () => {
  const ideas = [{ id: 'k0' }, { id: 'k1' }]
  it('problems keep only points on real ideas, and grading lines up with them', () => {
    const ps = normalizeProblems({ problems: [{ setup: 's', ask: 'Fix it?', points: [{ idea: 'k0', point: 'p0' }, { idea: 'k7', point: 'x' }] }, { ask: 'Empty', points: [] }] }, ideas)
    expect(ps).toEqual([{ setup: 's', ask: 'Fix it?', points: [{ idea: 'k0', point: 'p0' }] }])
    expect(normalizeGrade({ points: [{ hit: true, note: 'yes' }] }, ps[0])).toEqual([{ idea: 'k0', hit: true, note: 'yes' }])
    expect(normalizeGrade({}, ps[0])[0].hit).toBe(false)
  })

  it('bets keep one per idea and score like calibrated wagers', () => {
    const bets = normalizeBets({ bets: [{ idea: 'k0', statement: 'Always true', true: false, why: 'only sometimes' }, { idea: 'k0', statement: 'dup', true: true }, { idea: 'k1', statement: 'x', true: 'yes' }] }, ideas)
    expect(bets.map((b) => b.statement)).toEqual(['Always true'])
    expect([betScore(bets[0], false, true), betScore(bets[0], false, false), betScore(bets[0], true, false), betScore(bets[0], true, true)]).toEqual([2, 1, -1, -2])
  })

  it('guesses are one per real post', () => {
    const posts = [{ title: 'A' }, { title: 'B' }]
    const g = normalizeGuesses({ guesses: [{ post: 0, setup: 's', ask: 'What?', answer: 'This.', ideas: ['k0', 'k9'] }, { post: 0, ask: 'dup', answer: 'x' }, { post: 5, ask: 'x', answer: 'y' }] }, posts, ideas)
    expect(g).toEqual([{ post: 0, setup: 's', ask: 'What?', answer: 'This.', ideas: ['k0'] }])
  })
})

describe('recall check', () => {
  const now = 1_000_000
  const ideas = [{ id: 'k0', status: 'new', claim: 'a', sources: [{ post: 0, quote: 'q' }], check }, { id: 'k1', status: 'known', claim: 'b', sources: [{ post: 0, quote: 'q' }], check }, { id: 'k2', status: 'contradicts', claim: 'c', sources: [{ post: 0, quote: 'q' }], check }]

  it('asks every taught idea a day and a week later, and records the answers', () => {
    const item = manyItem({ posts: [{ title: 'P', url: 'https://a.example' }], theme: 'memory', ideas, mode: 'bets' }, now)
    expect(validTracks([item])).toBe(true)
    let s = item.reading.many
    expect(s.checks.map((c) => c.idea)).toEqual(['k0', 'k2'])
    expect(dueChecks(s, now + DAY - 1)).toHaveLength(0)
    expect(dueChecks(s, now + DAY)).toHaveLength(2)
    s = recordCheck(s, 'k0', true, now + DAY)
    s = recordCheck(s, 'k2', false, now + DAY)
    expect(dueChecks(s, now + 2 * DAY)).toHaveLength(0)
    expect(dueChecks(s, now + 7 * DAY)).toHaveLength(2)
    s = recordCheck(s, 'k0', false, now + 7 * DAY)
    const st = modeStats([s, { mode: 'problem', checks: checksFor([{ id: 'k0' }], 'problem', now) }])
    expect(st.bets).toEqual({ sessions: 1, day: [1, 2], week: [0, 1] })
    expect(st.problem.sessions).toBe(1)
    expect(st.cards.sessions).toBe(0)
  })

  it('puts confident misses first', () => {
    const s = { work: { bets: [{ idea: 'k0', true: true }, { idea: 'k2', true: true }], picks: [{ saidTrue: true, sure: true }, { saidTrue: false, sure: true }] } }
    expect(orderChecks(s, [{ idea: 'k0' }, { idea: 'k2' }]).map((c) => c.idea)).toEqual(['k2', 'k0'])
  })

  it('suggests the way used least among those that fit how familiar the topic is', () => {
    expect(suggestMode([])).toBe('problem')
    expect(suggestMode([{ mode: 'problem' }, { mode: 'bets' }])).toBe('guess')
    expect(suggestMode([], 0.25)).toBe('worked')
    expect(suggestMode([{ mode: 'worked' }], 0)).toBe('comic')
    expect(suggestMode([{ mode: 'worked' }, { mode: 'comic' }], 0)).toBe('watch')
    expect(familiarity([true, false, false, false])).toBe(0.25)
    expect(familiarity([])).toBe(1)
  })
})

describe('comic strips', () => {
  const posts = [{ title: 'Is search all you need? | Letta' }, { title: 'The bitter lesson for agent memory' }]
  const ideas = [{ id: 'k0', claim: 'Plain search does as well as memory tools.', sources: [{ post: 0, quote: 'Search is enough.' }] }, { id: 'k1', claim: 'Memory should scale with compute.', sources: [{ post: 1, quote: 'Scale wins.' }] }]
  const tensions = [{ on: 'P0 says search, P1 says rework.', sources: [{ post: 0, quote: 'a' }, { post: 1, quote: 'b' }] }]
  const strip = (idea, extra = {}) => ({ idea, title: 'T', panels: [{ who: 'you', says: 'Why?', prop: 'question', face: 'puzzled' }, { who: 0, says: 'Because.', prop: 'laser', face: 'angry' }], guess: { ask: 'Which?', options: ['a', 'b'], answer: 1 }, last: { who: 1, says: 'This.', prop: 'chart', face: 'glad' }, ...extra })

  it('sends each idea with the lines it rests on, and the disagreements', () => {
    const p = comicPrompt(posts, ideas, tensions)
    expect(p).toContain('[k0] Plain search does as well as memory tools.')
    expect(p).toContain('P0: "Search is enough."')
    expect(p).toContain('[t0] P0 says search, P1 says rework.')
  })

  it('keeps strips with real panels and a valid guess, and lists the ideas left without one', () => {
    const out = normalizeComic({ cast: [{ post: 0, name: 'Letta' }], strips: [
      strip('k0'), strip('k0'), strip('t0'), strip('k7'),
      strip('k1', { guess: { ask: 'x', options: ['a', 'b', 'c', 'd'], answer: 0 } }),
      strip('k1', { panels: [{ who: 5, says: 'no one' }] }),
    ] }, posts, ideas, tensions)
    expect(out.strips.map((s) => s.idea)).toEqual(['k0', 't0'])
    expect(out.strips[0].panels[1]).toEqual({ who: 0, says: 'Because.', prop: 'none', face: 'calm' })
    expect(out.cast).toEqual(['Letta', 'The bitter'])
    expect(out.missing).toEqual(['k1'])
    expect(normalizeComic({}, posts, ideas)).toEqual({ cast: ['Is search all', 'The bitter'], strips: [], missing: ['k0', 'k1'] })
    expect(shortName('Letta')).toBe('Letta')
  })
})

describe('watch it build', () => {
  const ideas = [{ id: 'k0', thread: 0, claim: 'Hand-built memory stalls.', sources: [{ post: 0, quote: 'It stalls.' }] }, { id: 'k1', thread: null, claim: 'Search is enough.', sources: [{ post: 1, quote: 'Search.' }] }]
  it('sends each idea with its group and lines', () => {
    const p = watchPrompt([{ title: 'A' }, { title: 'B' }], ideas, [{ name: 'Scaling' }])
    expect(p).toContain('T0. Scaling')
    expect(p).toContain('[k0] T0 Hand-built memory stalls.')
    expect(p).toContain('[k1] Search is enough.')
  })

  it('keeps scenes with real parts and steps, and lists ideas left without one', () => {
    const out = normalizeWatch({ scenes: [
      { title: 'Lines', kind: 'trend', x: 'compute', y: 'how well it remembers', ideas: ['k0', 'k9'], lines: [{ id: 'h', label: 'Hand-built', shape: 'plateau' }, { id: 'g', label: 'General', shape: 'late' }, { id: 'b', label: 'Bad', shape: 'zigzag' }],
        steps: [{ says: 'First.', show: ['h'] }, { says: 'Then.', show: ['g', 'cross', 'nope'], idea: 'k0' }] },
      { title: 'Boxes', kind: 'flow', nodes: [{ id: 'a', label: 'Store', row: 0, col: 0 }, { id: 'b', label: 'Same cell', row: 0, col: 0 }, { id: 'c', label: 'Search', row: 1, col: 0 }], edges: [{ id: 'e', from: 'a', to: 'c' }, { id: 'x', from: 'a', to: 'b' }], steps: [{ says: 'One.', show: ['a'] }, { says: 'Two.', show: ['c', 'e'] }] },
      { title: 'One step', kind: 'flow', nodes: [{ id: 'a', label: 'x', row: 0, col: 0 }, { id: 'b', label: 'y', row: 0, col: 1 }], steps: [{ says: 'only' }] },
      { title: 'No kind', steps: [{ says: 'a' }, { says: 'b' }] },
    ] }, ideas)
    expect(out.scenes.map((s) => s.title)).toEqual(['Lines', 'Boxes'])
    expect(out.scenes[0].lines.map((l) => l.id)).toEqual(['h', 'g'])
    expect(out.scenes[0].steps[1]).toEqual({ says: 'Then.', show: ['g', 'cross'], idea: 'k0' })
    expect(out.scenes[0].ideas).toEqual(['k0'])
    expect(out.scenes[1].nodes.map((n) => n.id)).toEqual(['a', 'c'])
    expect(out.scenes[1].edges.map((e) => e.id)).toEqual(['e'])
    expect(out.missing).toEqual(['k1'])
  })

  it('draws shapes without numbers, and finds where two lines cross', () => {
    expect(shapeAt('rise', 0)).toBeLessThan(shapeAt('rise', 1))
    expect(shapeAt('peak', 0.5)).toBeGreaterThan(shapeAt('peak', 0))
    const c = crossing('plateau', 'late')
    expect(c.t).toBeGreaterThan(0.5)
    expect(c.t).toBeLessThan(0.9)
    expect(crossing('rise', 'rise')).toBe(null)
  })
})
