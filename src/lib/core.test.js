import { describe, expect, it } from 'vitest'
import { normalizeGrading, splitSteps, workScore } from './work.js'
import { RATE, downsample, makeSegmenter, toMulaw } from './dictation.js'
import { normalizeReps, recallCorrect, repsConcepts, updateQuick } from './reps.js'
import { askHistory } from './ask.js'
import { BKT, MASTERED, recordAttempt, schedule, updateMastery } from './learner.js'
import { TASK_TYPES, envFor, nextStep } from './planner.js'
import { validatePlan } from './plan.js'
import { parseJSON } from './llm.js'

const DAY = 86_400_000
const concept = (id, extra = {}) => ({ id, name: id, type: 'concept', prereqs: [], pL: BKT.init, attempts: 0, review: null, ...extra })

describe('learner model', () => {
  it('raises mastery on correct answers and lowers it on wrong ones, from any starting point', () => {
    for (const p of [0.1, 0.5, 0.9]) {
      expect(updateMastery(p, true)).toBeGreaterThan(p)
      expect(updateMastery(p, false)).toBeLessThan(p)
    }
  })

  it('reaches mastery after a few correct answers and then schedules a review', () => {
    let c = concept('a')
    for (let i = 0; i < 3; i++) c = recordAttempt(c, 90, 0)
    expect(c.pL).toBeGreaterThanOrEqual(MASTERED)
    expect(c.review.due).toBe(DAY)
    expect(c.attempts).toBe(3)
  })

  it('spaces reviews out on success and resets on failure', () => {
    let r = schedule(null, 100, 0)
    r = schedule(r, 100, 0)
    expect(r.interval).toBe(6)
    r = schedule(r, 100, 0)
    expect(r.interval).toBeGreaterThan(6)
    expect(schedule(r, 20, 0)).toMatchObject({ reps: 0, interval: 1 })
  })
})

describe('planner', () => {
  it('maps each task type to one environment', () => {
    expect(TASK_TYPES.map(envFor)).toEqual(['explain', 'work', 'code', 'drill', 'sim', 'readcode', 'sort', 'notebook', 'trace', 'interview', 'absorb'])
  })

  it('only offers concepts whose prerequisites are mastered', () => {
    const cs = [concept('a', { pL: 0.5 }), concept('b', { prereqs: ['a'], pL: 0.05 })]
    expect(nextStep(cs, 0).concept.id).toBe('a')
    cs[0].pL = 0.99
    expect(nextStep(cs, 0).concept.id).toBe('b')
  })

  it('follows the climb in order and retries a missed concept instead of jumping to a fresh one', () => {
    let a = recordAttempt(concept('a'), 12, 0)
    const cs = [a, concept('b')]
    expect(a.pL).toBeLessThan(BKT.init)
    expect(nextStep(cs, 0).concept.id).toBe('a')
  })

  it('after a pass moves on to new concepts, then returns to passed-but-unmastered ones', () => {
    const a = recordAttempt(concept('a'), 85, 0)
    expect(nextStep([a, concept('b')], 0).concept.id).toBe('b')
    expect(nextStep([a, concept('b', { pL: 0.99 })], 0).concept.id).toBe('a')
  })

  it('moves on after three misses in a row, and comes back when nothing else is left', () => {
    let a = concept('a')
    for (let i = 0; i < 3; i++) a = recordAttempt(a, 10, 0)
    expect(nextStep([a, concept('b')], 0).concept.id).toBe('b')
    expect(nextStep([a, concept('b', { pL: 0.99 })], 0).concept.id).toBe('a')
    expect(recordAttempt(a, 90, 0).misses).toBe(0)
  })

  it('puts due reviews first', () => {
    const cs = [concept('a'), concept('b', { pL: 0.99, review: { due: 5 } })]
    expect(nextStep(cs, 10)).toMatchObject({ mode: 'review', concept: { id: 'b' } })
    expect(nextStep(cs, 1)).toMatchObject({ mode: 'learn', concept: { id: 'a' } })
  })

  it('returns null when everything is mastered and nothing is due', () => {
    expect(nextStep([concept('a', { pL: 0.99, review: { due: 100 } })], 0)).toBeNull()
  })
})

describe('plan validation', () => {
  const source = 'Attention computes a weighted sum of values.\nWeights come from a softmax over scaled dot products.'

  it('keeps valid concepts, drops bad types and forward or unknown prerequisites', () => {
    const plan = validatePlan({
      title: 'Attention',
      concepts: [
        { id: 'dot', name: 'Dot products', type: 'concept', prereqs: ['softmax'], quote: 'scaled dot products' },
        { id: 'softmax', name: 'Softmax', type: 'procedure', prereqs: ['dot', 'ghost'], quote: 'not in the text' },
        { id: 'x', name: 'Bad', type: 'vibes' },
      ],
    }, source)
    expect(plan.concepts.map((c) => c.id)).toEqual(['dot', 'softmax'])
    expect(plan.concepts[0].prereqs).toEqual([])
    expect(plan.concepts[1].prereqs).toEqual(['dot'])
    expect(plan.concepts.map((c) => c.grounded)).toEqual([true, false])
  })

  it('marks grounding as not applicable without a source and de-duplicates ids', () => {
    const plan = validatePlan({ concepts: [{ name: 'A', type: 'recall' }, { name: 'A', type: 'recall' }] }, '')
    expect(plan.concepts.map((c) => c.id)).toEqual(['a', 'a-2'])
    expect(plan.concepts[0].grounded).toBeNull()
  })

  it('rejects an empty plan', () => {
    expect(() => validatePlan({ concepts: [] }, '')).toThrow()
  })
})

describe('parseJSON', () => {
  it('extracts JSON wrapped in prose or code fences', () => {
    expect(parseJSON('Here:\n```json\n{"a": {"b": 1}}\n```')).toEqual({ a: { b: 1 } })
    expect(() => parseJSON('no json')).toThrow()
  })
})

describe('router', async () => {
  const { normalizeRoute } = await import('./router.js')
  const tracks = [{ id: 't1' }]

  it('keeps valid choices', () => {
    expect(normalizeRoute({ action: 'switch', env: 'code', trackId: 't1', say: 'ok', suggest: ['progress', 'hack'] }, tracks))
      .toEqual({ action: 'switch', env: 'code', trackId: 't1', say: 'ok', topic: '', suggest: ['progress'] })
  })

  it('turns unknown actions into chat and drops ids and environments that do not exist', () => {
    expect(normalizeRoute({ action: 'hack', env: 'ide', trackId: 'nope' }, tracks))
      .toMatchObject({ action: 'chat', env: null, trackId: null })
    expect(normalizeRoute(null, tracks).action).toBe('chat')
    expect(normalizeRoute({ action: 'toString' }, tracks).action).toBe('chat')
  })
})

describe('local step check', async () => {
  const { sameStep } = await import('./stepcheck.js')
  it('matches up to spacing, case and math delimiters', () => {
    expect(sameStep('$x^2 + 1$', 'x^2+1')).toBe(true)
    expect(sameStep('Quisiera.', 'quisiera')).toBe(true)
    expect(sameStep('x^2', 'x^3')).toBe(false)
    expect(sameStep('  ', '')).toBe(false)
  })
})

describe('simulation sandbox page', async () => {
  const { simPage } = await import('./simframe.js')
  const sim = { params: [{ name: 't', label: 'T', min: 0, max: 1, step: 0.1, value: 0.5 }], compute: 'return {values:[p.t], labels:["</script><b>x"]}' }

  it('blocks network access and cannot be broken out of by the model code', () => {
    const page = simPage(sim, false)
    expect(page).toContain("default-src 'none'")
    expect(page.match(/<\/script>/g)).toHaveLength(1)
  })
  it('draws Markdown slider labels as their plain words, since the frame has no Markdown renderer', () => {
    const page = simPage({ ...sim, params: [{ ...sim.params[0], label: 'Learning rate $\\eta$ (**log**)' }] }, false)
    expect(page).toContain('"label":"Learning rate η (log)"')
  })
})

describe('exercise shape checks', async () => {
  const { VALID } = await import('./exercise.js')
  it('accepts well-formed sort exercises and rejects duplicates or missing buckets', () => {
    expect(VALID.sort({ mode: 'order', prompt: 'p', items: ['a', 'b', 'c'] })).toBe(true)
    expect(VALID.sort({ mode: 'order', prompt: 'p', items: ['a', 'a', 'c'] })).toBe(false)
    expect(VALID.sort({ mode: 'buckets', prompt: 'p', buckets: [{ name: 'x', items: ['a'] }] })).toBe(false)
  })
  it('rejects trace questions whose answer index is out of range', () => {
    expect(VALID.trace({ code: 'x', questions: [{ ask: 'q', choices: ['a', 'b'], answer: 1 }] })).toBe(true)
    expect(VALID.trace({ code: 'x', questions: [{ ask: 'q', choices: ['a', 'b'], answer: 2 }] })).toBe(false)
  })
})

describe('sync merge', async () => {
  const { merge } = await import('./sync.js')
  const t = (id, updatedAt, title = id) => ({ id, title, updatedAt, createdAt: updatedAt })

  it('keeps the newer copy of each objective and everything only one side has', () => {
    const m = merge({ tracks: [t('a', 5, 'old'), t('b', 1)], deleted: [] }, { tracks: [t('a', 9, 'new'), t('c', 2)], deleted: [] })
    expect(m.tracks.map((x) => [x.id, x.title])).toEqual([['a', 'new'], ['c', 'c'], ['b', 'b']])
  })

  it('applies deletions unless the objective changed after it was deleted', () => {
    const m = merge({ tracks: [t('a', 5), t('b', 20)], deleted: [] }, { tracks: [], deleted: [{ id: 'a', at: 10 }, { id: 'b', at: 10 }] })
    expect(m.tracks.map((x) => x.id)).toEqual(['b'])
    expect(m.deleted).toEqual(expect.arrayContaining([{ id: 'a', at: 10 }]))
  })

  it('sends big text apart, so the synced data stays small, and puts it back after a merge', async () => {
    const { strip, heavy, awayOf, restoreAway, withAway } = await import('./sync.js')
    const post = { ...t('p', 5), kind: 'reading', source: 'Agents need memory. '.repeat(2000), pages: [{ url: 'u', text: 'x'.repeat(5000) }] }
    const small = { ...t('s', 5), source: 'short' }
    expect(heavy(post)).toBe(true)
    expect(heavy(small)).toBe(false)
    const wire = strip(post)
    expect(wire).toMatchObject({ id: 'p', source: '', away: true })
    expect(wire.pages).toBeUndefined()
    expect(strip(small)).toBe(small)
    expect(JSON.stringify(wire).length).toBeLessThan(500)
    // The account's copy is newer but stripped: this device's text fills it back in.
    const remote = { tracks: [{ ...wire, updatedAt: 9, title: 'renamed' }], deleted: [] }
    const { data, missing } = restoreAway(merge({ tracks: [post], deleted: [] }, remote), { tracks: [post] })
    expect(missing).toEqual([])
    expect(data.tracks[0]).toMatchObject({ title: 'renamed', source: post.source, pages: post.pages })
    expect(data.tracks[0].away).toBeUndefined()
    // A new device has no copy: the id is fetched, and the fetched text fills it in.
    const fresh = restoreAway(merge({ tracks: [], deleted: [] }, remote), { tracks: [] })
    expect(fresh.missing).toEqual(['p'])
    expect(withAway(fresh.data.tracks[0], awayOf(post))).toMatchObject({ source: post.source, pages: post.pages })
    expect(heavy(fresh.data.tracks[0])).toBe(false)
  })
})

describe('daily climb', async () => {
  const { today } = await import('./daily.js')
  const D = 86_400_000
  const now = new Date(2026, 10, 24, 18).getTime()
  const track = (log, concepts = []) => ({ log, concepts })

  it('sets a goal from due reviews plus one new step, between 3 and 8', () => {
    const due = Array.from({ length: 4 }, () => ({ review: { due: now - 1 } }))
    expect(today([track([], due)], now).goal).toBe(5)
    expect(today([track([])], now).goal).toBe(3)
    expect(today([track([], Array(20).fill({ review: { due: 0 } }))], now).goal).toBe(8)
  })

  it('counts a streak of consecutive days, and today still counts before you practice', () => {
    const at = (daysAgo) => ({ at: now - daysAgo * D, mode: 'learn' })
    expect(today([track([at(1), at(2), at(3), at(5)])], now).streak).toBe(3)
    expect(today([track([at(0), at(1)])], now).streak).toBe(2)
    expect(today([track([at(2)])], now).streak).toBe(0)
    expect(today([track([at(0), at(0)])], now).done).toBe(2)
  })
})

describe('adjusting a climb', async () => {
  const { mergePlan } = await import('./plan.js')
  it('keeps progress on concepts that stay and starts new ones fresh', () => {
    const old = [{ id: 'a', name: 'A', pL: 0.97, attempts: 4, misses: 0, review: { due: 1, interval: 1, ease: 2.5, reps: 1 } }, { id: 'b', name: 'B', pL: 0.4, attempts: 1 }]
    const revised = [{ id: 'a', name: 'A, refocused', type: 'interview', pL: 0.1, attempts: 0, review: null, prereqs: [] }, { id: 'c', name: 'C', type: 'interview', pL: 0.1, attempts: 0, review: null, prereqs: ['a'] }]
    const m = mergePlan(old, revised)
    expect(m[0]).toMatchObject({ id: 'a', name: 'A, refocused', type: 'interview', pL: 0.97, attempts: 4 })
    expect(m[1]).toMatchObject({ id: 'c', pL: 0.1, attempts: 0 })
    expect(m.map((c) => c.id)).toEqual(['a', 'c'])
  })
})

describe('reading lists', async () => {
  const { isReadingList, pickArticles, findUrls } = await import('./readinglist.js')
  const exportFile = `LINK EXPORT
Source: browser storage
Entries: 6

TRAIN

1. Some notebook - Colab
https://colab.research.google.com/github/a/b/c.ipynb

2. A good post
https://example.com/post?utm_source=chatgpt.com

3. Someone on X: "a thread https://t.co/abc123"
https://x.com/someone/status/1

4. Another post
https://blog.example.org/2026/11/01/idea.html

5. A good post
https://example.com/post#intro

6. Research Engineer @ Somewhere
https://jobs.ashbyhq.com/somewhere/123/application`

  it('recognises an export with titles above links as a reading list, not plain notes', () => {
    expect(isReadingList(exportFile)).toBe(true)
    expect(isReadingList('A paragraph of notes that cites https://a.com once.\nMore notes here.\nAnd more.')).toBe(false)
    const syllabus = Array.from({ length: 200 }, (_, i) => (i % 20 === 0 ? `Week ${i / 20}: reading https://arxiv.org/abs/24${i}.0001` : `Lecture notes line ${i} about alignment and evaluation.`)).join('\n')
    expect(isReadingList(syllabus)).toBe(false)
    expect(isReadingList(Array.from({ length: 6 }, (_, i) => `https://blog.example.com/post-${i}`).join('\n'))).toBe(true)
  })

  it('drops duplicates (ignoring tracking and anchors) and links that are not articles, keeping X posts', () => {
    const { articles, skipped } = pickArticles(findUrls(exportFile))
    expect(articles).toEqual(['https://example.com/post?utm_source=chatgpt.com', 'https://x.com/someone/status/1', 'https://blog.example.org/2026/11/01/idea.html'])
    expect(skipped).toBe(3)
  })
})

describe('big picture across posts', async () => {
  const { normalizeMap, bigPictureText } = await import('./readinglist.js')
  const digests = [
    { title: 'A', url: 'https://a.example', summary: 'a', points: [{ point: 'p0', quote: 'heads attend in parallel' }, { point: 'p1', quote: 'softmax makes weights' }] },
    { title: 'B', url: 'https://b.example', summary: 'b', points: [{ point: 'q0', quote: 'many heads look at different things' }] },
  ]
  const raw = {
    themes: [
      { name: 'Attention', ideas: [
        { name: 'Weights', gist: 'Scores become weights.', from: ['0.1'], split: '' },
        { name: 'Parallel heads', gist: 'Heads split the work.', from: ['0.0', '1.0', '1.0', '7.0', '0.9', 'x'], split: 'B says heads specialise; A does not.' },
        { name: 'Invented', gist: 'No backing.', from: ['5.5'] },
      ] },
      { name: 'Empty theme', ideas: [] },
      'an old-style string theme',
    ],
    steps: [{ doc: 1, ideas: ['x'] }],
    links: [{ from: 1, to: 0, why: 'w' }, { from: 0, to: 0 }],
  }

  it('merges ideas across posts using only verified quotes, most-shared first', () => {
    const m = normalizeMap(raw, digests)
    expect(m.themes).toHaveLength(1)
    const [heads, weights] = m.themes[0].ideas
    expect(heads).toMatchObject({ name: 'Parallel heads', posts: 2, split: 'B says heads specialise; A does not.' })
    expect(heads.from).toEqual([{ doc: 0, quote: 'heads attend in parallel' }, { doc: 1, quote: 'many heads look at different things' }])
    expect(weights).toMatchObject({ name: 'Weights', posts: 1 })
    expect(m.steps.map((s) => s.doc)).toEqual([1, 0])
    expect(m.links).toEqual([{ from: 1, to: 0, why: 'w' }])
  })

  it('writes the overview into the planning text with each post’s own words', () => {
    const t = bigPictureText(normalizeMap(raw, digests), digests)
    expect(t).toContain('- Parallel heads: Heads split the work. Posts differ: B says heads specialise; A does not.')
    expect(t).toContain('B: "many heads look at different things"')
    expect(bigPictureText(normalizeMap({}, digests), digests)).toBe('')
  })
})

describe('importing links', async () => {
  const { htmlLinks, htmlText, droppedLinks } = await import('./ingest.js')
  const { isReadingList } = await import('./readinglist.js')
  const bookmarks = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<TITLE>Bookmarks</TITLE><DL><p>
<DT><H3>AI</H3>
<DL><p>
<DT><A HREF="https://a.example/post?x=1&amp;y=2" ADD_DATE="1">Post <b>A</b></A>
<DT><A HREF="https://b.example/b">https://b.example/b</A>
<DT><A HREF="https://a.example/post?x=1&amp;y=2">dupe</A>
<DT><A HREF="javascript:void(0)">bookmarklet</A>
</DL><p>`

  it('turns an exported bookmarks file into a reading list', () => {
    expect(htmlLinks(bookmarks)).toEqual(['Post A - https://a.example/post?x=1&y=2', 'https://b.example/b'])
    expect(htmlText(bookmarks)).toBe('Post A - https://a.example/post?x=1&y=2\nhttps://b.example/b')
    expect(isReadingList(htmlText(bookmarks))).toBe(true)
  })

  it('reads an ordinary saved page as text, not links', () => {
    expect(htmlText('<html><style>p{}</style><p>Attention is <a href="https://x.example">all</a> you need.</p><script>x()</script></html>')).toBe('Attention is all you need.')
  })

  it('takes tabs and links dragged in', () => {
    const data = (types) => ({ getData: (t) => types[t] ?? '' })
    expect(droppedLinks(data({ 'text/uri-list': '# comment\nhttps://a.example\r\nhttps://b.example' }))).toEqual(['https://a.example', 'https://b.example'])
    expect(droppedLinks(data({ 'text/plain': 'see https://c.example and https://c.example' }))).toEqual(['https://c.example'])
    expect(droppedLinks(data({ 'text/plain': 'no links' }))).toEqual([])
  })
})

const testVector = (text) => {
  const v = new Float32Array(256)
  for (const w of text.toLowerCase().match(/[a-z]{3,}/g) ?? []) {
    let h = 7
    for (const ch of w.replace(/s$/, '')) h = (h * 31 + ch.charCodeAt(0)) % 256
    v[h] += 1
  }
  const n = Math.hypot(...v) || 1
  return v.map((x) => x / n)
}
const layoutFor = async (tracks, cache = {}) => {
  const { worldItems } = await import('./earth.js')
  const { place, ideaText } = await import('./semantic.js')
  const items = worldItems(tracks)
  return place(items, items.map((x) => testVector(ideaText(x))), cache)
}

describe('knowledge earth', async () => {
  const { earnedLevel, levelOf, buildWorld, FOG, OUTLINE, GIST, DETAIL, SUMMIT } = await import('./earth.js')
  const { updateQuick } = await import('./reps.js')
  const { BKT } = await import('./learner.js')
  const DAY = 86_400_000
  const c = (id, pL, extra = {}) => ({ id, name: id, summary: `${id} in a line`, prereqs: [], pL, attempts: 0, misses: 0, review: null, ...extra })

  it('earns resolution through the steps Stepwise already has', () => {
    expect(earnedLevel(c('a', BKT.init))).toBe(FOG)
    const predicted = updateQuick(BKT.init, true)
    expect(earnedLevel(c('a', predicted))).toBe(OUTLINE)
    expect(earnedLevel(c('a', updateQuick(predicted, true)))).toBe(GIST)
    expect(earnedLevel(c('a', 0.6), [{ conceptId: 'a', env: 'explain', score: 80 }])).toBe(DETAIL)
    expect(earnedLevel(c('a', 0.97), [{ conceptId: 'a', env: 'absorb', score: 90 }])).toBe(DETAIL)
    expect(earnedLevel(c('a', 0.97), [{ conceptId: 'a', env: 'code', score: 90 }])).toBe(SUMMIT)
    expect(earnedLevel(c('a', 0.97), [{ conceptId: 'a', env: 'code', score: 40 }, { conceptId: 'b', env: 'code', score: 90 }])).toBe(DETAIL)
  })

  it('blurs again as reviews go overdue, but never back to fog', () => {
    const log = [{ conceptId: 'a', env: 'code', score: 90 }]
    const now = 100 * DAY
    const fresh = c('a', 0.97, { review: { due: now + DAY, interval: 6 } })
    expect(levelOf(fresh, log, now)).toEqual({ earned: SUMMIT, level: SUMMIT, fading: false })
    expect(levelOf({ ...fresh, review: { due: now - DAY, interval: 6 } }, log, now)).toMatchObject({ level: DETAIL, fading: true })
    expect(levelOf({ ...fresh, review: { due: now - 7 * DAY, interval: 6 } }, log, now)).toMatchObject({ level: GIST, fading: true })
    expect(levelOf(c('b', 0.6, { review: { due: 0, interval: 1 } }), [], now)).toMatchObject({ level: OUTLINE, fading: true })
  })

  it('shows new posts in fog with their source, and links ideas by their prerequisites', async () => {
    const goal = { id: 'g', title: 'Attention', createdAt: 1, log: [], concepts: [c('x', 0.6), c('y', BKT.init, { prereqs: ['x'] })] }
    const post = { id: 'r', kind: 'reading', title: 'New post', createdAt: 2, concepts: [], log: [], reading: { url: 'https://p.example', ideas: [{ name: 'Idea one', takeaway: 't', excerpt: 'e' }] } }
    const empty = { id: 'e', title: 'Nothing yet', createdAt: 0, log: [], concepts: [] }
    const world = buildWorld([post, goal, empty], await layoutFor([post, goal, empty]))
    expect(world.ideas.map((x) => x.name)).toEqual(['x', 'y', 'Idea one'])
    expect(world.ideas[2]).toMatchObject({ level: FOG, url: 'https://p.example', conceptId: null })
    expect(world.roads.map((r) => [r.from.name, r.to.name])).toEqual([['x', 'y']])
    expect(world.fuzzy.map((x) => x.name)).toEqual(['y', 'Idea one'])
  })

  it('puts a saved link on the map as one point, beside posts like it, keeps it out of the next stops, and leaves a bare address off until its page comes', async () => {
    const unread = (id, title, text, at) => ({ id, kind: 'reading', objective: `https://p.example/${id}`, title, source: text, createdAt: at, concepts: [], log: [], reading: { url: `https://p.example/${id}`, ideas: [], status: 'unread' } })
    const read = { id: 'r', kind: 'reading', title: 'Agent memory', createdAt: 1, concepts: [], log: [], reading: { url: 'https://p.example/r', status: 'read', ideas: [{ name: 'Agent memory writes', takeaway: 'agents write memory notes', excerpt: 'memory agents write notes' }] } }
    const near = unread('a', 'Agent memory notes', 'agents write memory notes and forget old memory', 2)
    const far = unread('b', 'Sourdough baking', 'flour water salt starter bread oven', 3)
    const titleOnly = { ...unread('c', 'https://p.example/c', '', 4) }
    const many = { id: 'm', kind: 'reading', title: '3 posts', createdAt: 5, concepts: [], log: [], source: '', reading: { url: '', ideas: [], status: 'read', many: { ideas: [] } } }
    const tracks = [read, near, far, titleOnly, many]
    const world = buildWorld(tracks, await layoutFor(tracks))
    const links = world.ideas.filter((x) => x.link)
    expect(links.map((x) => x.name)).toEqual(['Agent memory notes', 'Sourdough baking'])
    expect(links[0]).toMatchObject({ id: 'a:link', level: FOG, conceptId: null, card: null, url: 'https://p.example/a' })
    const idea = world.ideas.find((x) => x.name === 'Agent memory writes')
    expect(links[0].island).toBe(idea.island)
    expect(links[1].island).not.toBe(idea.island)
    expect(world.fuzzy.some((x) => x.link)).toBe(false)
    expect(buildWorld(tracks, await layoutFor(tracks), Date.now(), { summit: true }).ideas.find((x) => x.link).level).toBe(FOG)
  })

  it('keeps a link on its island after it is taken in with others', async () => {
    const { takenInto } = await import('./reading.js')
    const item = { id: 'a', kind: 'reading', objective: 'https://p.example/a', title: 'Agent memory notes', source: 'agents write memory notes', createdAt: 1, concepts: [], log: [], reading: { url: 'https://p.example/a', ideas: [], status: 'unread' } }
    const taken = takenInto(item, 'm1')
    expect(taken).toMatchObject({ source: item.source, title: item.title, reading: { url: item.reading.url, status: 'taken', manyId: 'm1' } })
    const places = await layoutFor([item])
    const world = buildWorld([taken], places)
    expect(world.ideas).toHaveLength(1)
    expect(world.ideas[0]).toMatchObject({ id: 'a:link', link: true, taken: true })
  })

  it('names an island of saved links for the word their titles share, never after one of them', async () => {
    const unread = (id, title, at) => ({ id, kind: 'reading', objective: title, title, source: '', createdAt: at, concepts: [], log: [], reading: { url: `https://p.example/${id}`, ideas: [], status: 'unread' } })
    const one = [unread('a', 'Why agents forget memory', 1), unread('b', 'Editable agent memory', 2)]
    const places = { 'a:link': { x: 0, z: 0 }, 'b:link': { x: 1, z: 0 } }
    const world = buildWorld(one, places)
    expect(world.regions.map((r) => r.name)).toEqual(['Memory'])
    expect(world.ideas.every((x) => x.islandName === 'Memory')).toBe(true)
    const odd = [unread('a', 'Sourdough starter', 1), unread('b', 'Rust lifetimes', 2)]
    expect(buildWorld(odd, places).regions.map((r) => r.name)).toEqual(['2 saved links'])
  })
})

describe('learning on the map', async () => {
  const { worldItems, GIST, levelOf } = await import('./earth.js')
  const { remembered } = await import('./reading.js')
  const q = (answer) => ({ setup: '', ask: 'Which?', options: ['a', 'b', 'c'], answer })
  const post = { id: 'r', kind: 'reading', title: 'Memory', createdAt: 1, source: 'text', concepts: [], log: [], reading: { url: 'u', ideas: [{ name: 'Write vs forget', takeaway: 't', excerpt: 'e', gloss: '', predict: q(0), recall: q(1) }, { name: 'No card', takeaway: 't', excerpt: 'e' }] } }

  it('gives a post’s ideas a card, and keeps their ids when the post is remembered', () => {
    const before = worldItems([post])
    expect(before.map((x) => x.id)).toEqual(['r:write-vs-forget-1', 'r:no-card-2'])
    expect(before[0].card).toMatchObject({ idx: 0, excerpt: 'e' })
    expect(before[1].card).toBeNull()
    const results = []
    results[0] = { predicted: true, recalled: true }
    const kept = remembered(post, results)
    const after = worldItems([kept])
    expect(after.map((x) => x.id)).toEqual(before.map((x) => x.id))
    expect(after[0].card).toMatchObject({ idx: 0 })
    expect(levelOf(kept.concepts[0], kept.log).level).toBe(GIST)
    expect(levelOf(kept.concepts[1], kept.log).level).toBe(0)
  })
})

describe('island terrain', async () => {
  const { buildWorld, SUMMIT } = await import('./earth.js')
  const { makeTerrain, landColor } = await import('./terrain.js')
  const c = (id, pL) => ({ id, name: id, prereqs: [], pL, attempts: 1, misses: 0, review: null })
  const tracks = [{ id: 'g', title: 'G', createdAt: 0, log: [{ conceptId: 'top', env: 'code', score: 90 }], concepts: [c('top', 0.97), c('low', 0.1), c('mid', 0.55)] }]
  const world = buildWorld(tracks, { 'g:top': { x: 0, z: 0 }, 'g:low': { x: 6, z: 0 }, 'g:mid': { x: 3, z: 3 } })
  const t = makeTerrain(world)
  const [top, low] = world.ideas

  it('raises mastered ideas into the tallest peaks and keeps the sea around the island', () => {
    expect(top.level).toBe(SUMMIT)
    expect(t.peak(top)).toBeGreaterThan(t.peak(low) + 1)
    expect(t.height(world.regions[0].x + 40, world.regions[0].z).h).toBeLessThan(t.sea)
  })

  it('draws land you have not learned at low resolution and grey, mastered land sharp', () => {
    const wiggle = (x0, z0) => Math.max(...Array.from({ length: 12 }, (_, k) => Math.abs(t.height(x0 + k * 0.05, z0).h - t.height(x0 + k * 0.05 + 0.05, z0).h)))
    expect(wiggle(low.x, low.z)).toBeLessThan(wiggle(top.x - 0.3, top.z))
    expect(landColor(0.6, 0)).not.toEqual(landColor(0.6, SUMMIT))
  })

  it('previews the same land fully mastered without touching real levels', () => {
    const places = { 'g:top': { x: 0, z: 0 }, 'g:low': { x: 6, z: 0 }, 'g:mid': { x: 3, z: 3 } }
    const done = buildWorld(tracks, places, Date.now(), { summit: true })
    expect(done.ideas.every((x) => x.level === SUMMIT && !x.fading)).toBe(true)
    expect(done.ideas.map((x) => [x.x, x.z])).toEqual(world.ideas.map((x) => [x.x, x.z]))
    expect(done.fuzzy).toHaveLength(0)
    expect(buildWorld(tracks, places).ideas[1].level).toBe(low.level)
  })

  it('draws the map without a goal added while it was open, until that goal is placed', () => {
    const added = { id: 'n', title: 'New', createdAt: 1, log: [], concepts: [c('one', 0.1), { ...c('two', 0.1), prereqs: ['one'] }] }
    const w = buildWorld([...tracks, added], { 'g:top': { x: 0, z: 0 }, 'g:low': { x: 6, z: 0 }, 'g:mid': { x: 3, z: 3 } })
    expect(w.ideas.map((x) => x.id)).toEqual(['g:top', 'g:low', 'g:mid'])
    expect(w.roads.every((r) => r.from && r.to)).toBe(true)
  })
})

describe('placing ideas by meaning', async () => {
  const { place, islands, ideaText, cosine, NEAR } = await import('./semantic.js')
  const { buildWorld, worldItems } = await import('./earth.js')
  const c = (id, name, summary, prereqs = []) => ({ id, name, summary, prereqs, pL: 0.1, attempts: 0, misses: 0, review: null })
  const attention = { id: 'a', title: 'Attention', createdAt: 1, log: [], concepts: [c('qk', 'Query key attention scores', 'Attention scores come from query and key dot products'), c('soft', 'Softmax attention weights', 'Softmax turns attention scores into weights', ['qk'])] }
  const cooking = { id: 'b', title: 'Sourdough', createdAt: 2, log: [], concepts: [c('starter', 'Feeding a starter', 'Flour and water keep the yeast culture alive')] }
  const post = { id: 'r', kind: 'reading', title: 'Flash attention post', createdAt: 3, concepts: [], log: [], reading: { url: 'https://p.example', ideas: [{ name: 'Fused softmax attention', takeaway: 'Softmax attention weights and scores computed in tiles', excerpt: '' }] } }

  it('uses a similarity threshold the test vectors respect', () => {
    const [a, b] = worldItems([attention, post]).filter((x) => /softmax/i.test(x.name)).map((x) => testVector(ideaText(x)))
    expect(cosine(a, b)).toBeGreaterThan(NEAR)
  })

  it('lands a new post on the island it relates to, and unrelated goals on a new island', async () => {
    const world = buildWorld([attention, cooking, post], await layoutFor([attention, cooking, post]))
    const islandOf = (name) => world.ideas.find((x) => x.name === name).island
    expect(islandOf('Fused softmax attention')).toBe(islandOf('Softmax attention weights'))
    expect(islandOf('Feeding a starter')).not.toBe(islandOf('Query key attention scores'))
    expect(world.regions.find((r) => r.id === islandOf('Fused softmax attention'))).toMatchObject({ name: 'Attention', tracks: 2 })
  })

  it('never moves land that is already placed', async () => {
    const first = await layoutFor([attention, cooking])
    const again = await layoutFor([attention, cooking, post], first)
    for (const id of Object.keys(first)) expect(again[id]).toEqual(first[id])
  })

  it('puts a related topic on its own island across a strait, and unrelated ones far away', async () => {
    const { RELATED } = await import('./semantic.js')
    const papers = { id: 'p', title: 'PyTorch papers', createdAt: 1, log: [], concepts: [c('dpo', 'DPO loss in PyTorch', 'Direct preference optimization trains the policy model from preference pairs')] }
    const rl = { id: 'l', title: 'LLM RL exercises', createdAt: 2, log: [], concepts: [c('grpo', 'GRPO advantages', 'Group relative advantages train the policy model from preference rewards without a critic')] }
    const bread = { id: 's', title: 'Sourdough', createdAt: 3, log: [], concepts: [c('starter', 'Feeding a starter', 'Flour and water keep the yeast culture alive')] }
    const items = worldItems([papers, rl, bread]).map((x) => testVector(ideaText(x)))
    const s = cosine(items[0], items[1])
    expect(s).toBeGreaterThan(RELATED)
    expect(s).toBeLessThan(NEAR)
    const world = buildWorld([papers, rl, bread], await layoutFor([papers, rl, bread]))
    const at = (name) => world.ideas.find((x) => x.name === name)
    const d = (a, b) => Math.hypot(at(a).x - at(b).x, at(a).z - at(b).z)
    expect(at('GRPO advantages').island).not.toBe(at('DPO loss in PyTorch').island)
    expect(d('GRPO advantages', 'DPO loss in PyTorch')).toBeLessThan(9)
    expect(d('Feeding a starter', 'DPO loss in PyTorch')).toBeGreaterThan(12)
  })

  it('keeps each goal on its own island, even where one shared word scores high', async () => {
    const neet = { id: 'n', title: 'NeetCode 150', createdAt: 1, log: [], concepts: [c('reg', 'Surrounded regions', 'Capture surrounded regions on a board'), c('temp', 'Daily temperatures', 'Days until a warmer temperature', ['reg'])] }
    const city = { id: 'g', title: 'City guide', createdAt: 2, log: [], concepts: [c('geo', 'Geography and regions', 'The regions around the city'), c('clim', 'Climate and temperatures', 'Temperatures through the year', ['geo'])] }
    const world = buildWorld([neet, city], await layoutFor([neet, city]))
    const islandOf = (name) => world.ideas.find((x) => x.name === name).island
    expect(islandOf('Geography and regions')).not.toBe(islandOf('Surrounded regions'))
    expect(islandOf('Climate and temperatures')).toBe(islandOf('Geography and regions'))
    expect(world.regions.map((r) => r.name).sort()).toEqual(['City guide', 'NeetCode 150'])
  })

  it('drops spots given by older rules, so World places everything again once', async () => {
    const { validPlaces, PLACE_V } = await import('./storage.js')
    expect(validPlaces({ a: { x: 1, z: 2 }, b: { x: 3, z: 4, v: PLACE_V } })).toEqual({ b: { x: 3, z: 4, v: PLACE_V } })
    expect(Object.values(await layoutFor([attention])).every((p) => p.v === PLACE_V)).toBe(true)
  })

  it('groups touching land into one island', () => {
    expect(islands([{ x: 0, z: 0 }, { x: 2, z: 0 }, { x: 30, z: 0 }]).map((g) => g.length).sort()).toEqual([1, 2])
    expect(place([], [], {})).toEqual({})
  })
})

describe('interview formats', async () => {
  const { isInterview, interviewFormat, seededPlan, asInterview } = await import('./interviews.js')
  it('spots interview prep and picks the round, technical by default', () => {
    expect(isInterview('Prepare for my Nimble field engineer interview')).toBe(true)
    expect(isInterview('Understand attention')).toBe(false)
    expect(interviewFormat('make it recruiter side only, not technical')).toBe('recruiter')
    expect(interviewFormat('this is way too technical for a recruiter screen')).toBe('recruiter')
    expect(interviewFormat('focus on behavioral questions')).toBe('behavioral')
    expect(interviewFormat('switch to the technical round')).toBe('technical')
    expect(interviewFormat('Prepare for my interview')).toBe(null)
  })
  it('seeds a recruiter screen with the questions recruiters ask, all in the interview room', () => {
    const plan = seededPlan('recruiter')
    expect(plan.concepts.map((c) => c.name)).toContain('Tell me about yourself')
    expect(plan.concepts.map((c) => c.name)).toContain('Walk me through a project')
    expect(plan.concepts.every((c) => c.type === 'interview')).toBe(true)
    expect(asInterview({ title: 't', concepts: [{ id: 'a', type: 'skill' }] }).concepts[0].type).toBe('interview')
    const tech = asInterview({ title: 't', concepts: [{ id: 'a', type: 'skill' }, { id: 'b', type: 'algorithm' }, { id: 'c', type: 'concept' }] }, true)
    expect(tech.concepts.map((c) => c.type)).toEqual(['skill', 'algorithm', 'interview'])
    const meta = asInterview({ title: 't', concepts: [{ id: 'm', name: 'Interview room environment and format' }, { id: 'b', name: 'Your background' }] })
    expect(meta.concepts.map((c) => c.id)).toEqual(['b'])
    expect(interviewFormat('focus on my background and motivation for warehouse fleets')).toBe('recruiter')
  })
})

describe('work it out', () => {
  it('splits an attempt into steps and drops list markers', () => {
    expect(splitSteps('1. write the loss\n\n2) differentiate\n- set to zero')).toEqual(['write the loss', 'differentiate', 'set to zero'])
  })
  it('puts the fork at the first wrong step and leaves later steps unchecked', () => {
    const g = normalizeGrading({ steps: [{ n: 1, grade: 'good' }, { n: 2, grade: 'inaccuracy' }, { n: 3, grade: 'blunder', note: 'sign' }, { n: 4, grade: 'good' }], fork: 1, hint: 'check the sign', fix: 'x = -b', options: [{ step: 'x = -b', verdict: 'best' }], complete: true }, 4)
    expect(g.fork).toBe(2)
    expect(g.steps.map((s) => s.grade)).toEqual(['good', 'inaccuracy', 'blunder', 'unchecked'])
    expect(g.complete).toBe(false)
    expect(g.hint).toBe('check the sign')
  })
  it('reads plain-word grades, and never treats a skipped step as a mistake', () => {
    const g = normalizeGrading({ steps: [{ n: 1, grade: 'good' }, { n: 2, grade: 'Correct' }] }, 3)
    expect(g.fork).toBe(null)
    expect(g.steps.map((s) => s.grade)).toEqual(['good', 'good', 'unchecked'])
    expect(g.complete).toBe(false)
    const ref = normalizeGrading({ steps: [1, 2, 3, 4, 5].map((n) => ({ n, grade: 'good' })), fork: null, complete: true }, 6)
    expect(ref.fork).toBe(null)
    expect(ref.complete).toBe(true)
    expect(normalizeGrading({ steps: [{ n: 1, grade: 'good' }, { n: 2, grade: 'wrong' }] }, 2).fork).toBe(1)
  })
  it('scores unaided steps above hinted ones above shown ones', () => {
    expect(workScore([{ grade: 'good' }, { grade: 'brilliant' }])).toBe(100)
    expect(workScore([{ grade: 'good' }, { grade: 'good', hinted: true }])).toBe(85)
    expect(workScore([{ grade: 'good' }, { grade: 'fixed', reasoned: true }])).toBe(68)
  })
})

describe('dictation on the device', () => {
  const tone = (secs, amp = 0.2) => Float32Array.from({ length: Math.round(secs * RATE) }, (_, i) => amp * Math.sin(i / 5))
  const silence = (secs) => new Float32Array(Math.round(secs * RATE))
  const feed = (seg, audio) => {
    const out = []
    for (let i = 0; i < audio.length; i += 4096) { const p = seg.push(audio.slice(i, i + 4096)); if (p) out.push(p) }
    return out
  }
  it('cuts at a pause once there is enough speech', () => {
    const seg = makeSegmenter()
    const audio = new Float32Array([...tone(4), ...silence(0.8), ...tone(1)])
    const pieces = feed(seg, audio)
    expect(pieces).toHaveLength(1)
    expect(pieces[0].length / RATE).toBeGreaterThan(4)
    expect(seg.flush().length / RATE).toBeGreaterThan(0.9)
  })
  it('cuts long speech without pauses at the maximum length', () => {
    const pieces = feed(makeSegmenter(), tone(25))
    expect(pieces.length).toBe(2)
    expect(pieces.every((p) => p.length / RATE <= 12.3)).toBe(true)
  })
  it('drops pieces that are only silence', () => {
    const seg = makeSegmenter()
    expect(feed(seg, silence(14))).toEqual([])
    expect(seg.flush()).toBeNull()
  })
  it('packs speech as one mu-law byte a sample for the server', () => {
    const out = toMulaw(new Float32Array([0, 0.5, -0.5, 1, -1, 2]))
    expect(out).toBeInstanceOf(Uint8Array)
    expect(Array.from(out)).toEqual([0xff, 0x8f, 0x0f, 0x80, 0x00, 0x80])
  })
  it('downsamples 48 kHz audio to 16 kHz', () => {
    const out = downsample(new Float32Array(48000).fill(0.5), 48000)
    expect(out.length).toBe(16000)
    expect(out[100]).toBeCloseTo(0.5)
  })
})

describe('quick reps', () => {
  const C = (id, pL, extra = {}) => ({ id, name: id, summary: '', prereqs: [], pL, attempts: 0, misses: 0, review: null, ...extra })
  it('covers due reviews first, then what you are learning, then mastered concepts', () => {
    const now = 1000
    const t = { concepts: [C('m', 0.97, { review: { due: 5000 } }), C('l', 0.4), C('d', 0.96, { review: { due: 10 } }), C('x', 0.1, { prereqs: ['l'] })] }
    expect(repsConcepts(t, now).map((c) => c.id)).toEqual(['d', 'l', 'm'])
  })
  it('keeps well-formed items and shuffles options while tracking the answer', () => {
    const raw = { items: [
      { concept: 'a', kind: 'why', prompt: 'Why?', options: ['right', 'wrong', 'also wrong'], answer: 0, why: 'because' },
      { concept: 'a', kind: 'recall', prompt: 'Name it', accept: ['softmax'], why: '' },
      { concept: 'zzz', kind: 'why', prompt: 'x', options: ['a', 'b'], answer: 0 },
      { concept: 'a', kind: 'why', prompt: 'x', options: ['a'], answer: 0 },
      { concept: 'a', kind: 'bug', prompt: 'x', options: ['a', 'b'], answer: 5 },
      { concept: 'a', kind: 'recall', prompt: 'x', accept: [] },
    ] }
    const seq = [0.9, 0.1, 0.5]
    let k = 0
    const items = normalizeReps(raw, [{ id: 'a' }], () => seq[k++ % 3])
    expect(items).toHaveLength(2)
    expect(items[0].options[items[0].answer]).toBe('right')
  })
  it('accepts a recalled answer despite case, punctuation and filler', () => {
    expect(recallCorrect('Softmax!', ['softmax'])).toBe(true)
    expect(recallCorrect('it is the softmax function', ['softmax'])).toBe(true)
    expect(recallCorrect('1/sqrt(d_k)', ['1/sqrt(d_k)'])).toBe(true)
    expect(recallCorrect('relu', ['softmax'])).toBe(false)
    expect(recallCorrect('', ['softmax'])).toBe(false)
  })
  it('moves mastery less than a worked answer does', () => {
    const up = updateQuick(0.5, true)
    expect(up).toBeGreaterThan(0.5)
    expect(up).toBeLessThan(0.8)
    expect(updateQuick(0.5, false)).toBeLessThan(0.5)
  })
})

describe('ask', () => {
  it('sends at most the last five exchanges as alternating turns', () => {
    const thread = Array.from({ length: 7 }, (_, i) => ({ q: `q${i}`, a: `a${i}` }))
    const h = askHistory(thread)
    expect(h).toHaveLength(10)
    expect(h[0]).toEqual({ role: 'user', content: 'q2' })
    expect(h.at(-1)).toEqual({ role: 'assistant', content: 'a6' })
  })
})

describe('demo climbs', async () => {
  const { DEMOS, demoTrack } = await import('./demos.js')
  const { VALID } = await import('./exercise.js')
  const { pastBlock } = await import('./prompts.js')
  const gd = DEMOS['Gradient descent, from scratch']

  it('uses a different workspace for every step', () => {
    const envs = gd.concepts.map((c) => envFor(c.type))
    expect(new Set(envs).size).toBe(gd.concepts.length)
  })

  it('has a valid hand-written exercise for every step', () => {
    for (const c of gd.concepts) expect(VALID[envFor(c.type)](gd.exercises[c.id]), c.id).toBe(true)
  })

  it('passes the same plan checks as a generated climb', () => {
    expect(validatePlan({ title: gd.title, concepts: gd.concepts }, '').concepts).toHaveLength(gd.concepts.length)
  })

  it('starts a fresh track at the first step', () => {
    const t = demoTrack(gd.title, 1)
    expect(nextStep(t.concepts, 1).concept.id).toBe('gd-lr')
    expect(t.concepts.every((c) => c.pL === BKT.init && c.attempts === 0)).toBe(true)
  })

  it('tells the next exercise what went wrong before', () => {
    const track = { log: [{ conceptId: 'a', env: 'work', score: 40, note: 'dropped the 2' }, { conceptId: 'b', env: 'drill', score: 90 }] }
    const block = pastBlock(track, { id: 'a' })
    expect(block).toContain('Work it out: 40/100; went wrong: dropped the 2')
    expect(block).not.toContain('Retrieval drill')
    expect(pastBlock(track, { id: 'c' })).toBe('')
  })
})

describe('ingestion engine', async () => {
  const { normalizeIngest, ingestedTrack } = await import('./ingestion.js')
  const text = 'Attention lets every token look at every other token. Scores are scaled by the square root of the key size. Heads attend to different relationships.'
  const q = { ask: 'Why?', options: ['a', 'b', 'c'], answer: 2 }
  const raw = { title: 'T', ideas: [
    { name: 'All pairs', excerpt: 'Attention lets every token look at every other token.', takeaway: 't1', predict: q, recall: q },
    { name: 'Invented', excerpt: 'This sentence never appears in the post anywhere.', takeaway: 't2', predict: q, recall: q },
    { name: 'Scaling', excerpt: 'Scores are scaled by the square root of the key size.', takeaway: 't3', predict: q, recall: { ...q, answer: 9 } },
    { name: 'Heads', excerpt: 'Heads attend to different relationships.', takeaway: 't4', predict: q, recall: q },
  ] }

  it('keeps only ideas quoted from the post, with valid questions, answers tracked through the shuffle', () => {
    const out = normalizeIngest(raw, text, () => 0.9)
    expect(out.ideas.map((x) => x.name)).toEqual(['All pairs', 'Heads'])
    for (const x of out.ideas) expect(x.predict.options[x.predict.answer]).toBe('c')
  })

  it('keeps links between surviving ideas and only sentences really in the post', async () => {
    const { marksIn } = await import('./ingestion.js')
    const out = normalizeIngest({ ...raw, flow: [{ from: 0, to: 3, label: 'leads to' }, { from: 0, to: 1, label: 'to an invented idea' }], highlights: ['Scores are scaled by the square root of the key size.', 'Never written in this post, not even close.'] }, text)
    expect(out.flow).toEqual([{ from: 'All pairs', to: 'Heads', label: 'leads to' }])
    expect(out.highlights).toHaveLength(1)
    const spans = marksIn(text, out.ideas, out.highlights)
    expect(spans.map((x) => x.idea)).toEqual([0, -1, 1])
  })

  it('keeps the nearest figure in a key line\'s own section in view, with its caption', async () => {
    const { figuresBeside } = await import('./ingestion.js')
    const paras = ['## Planning', 'Key line about planning.', 'Filler.', '![](https://b.example/plan.png)', '_The planning loop._', '![](https://b.example/other.png)', '## Memory', '![](https://b.example/memory.png)', 'Key line about memory.', 'Unrelated.', '## Tools', 'No figure here.']
    expect([...figuresBeside(paras, [1, 8, 11])].sort((a, b) => a - b)).toEqual([3, 4, 7])
    expect(figuresBeside(paras, [9]).has(7)).toBe(true)
    expect(figuresBeside(paras, []).size).toBe(0)
  })

  it('turns the pass into a grounded climb; recalled ideas start higher', () => {
    const { ideas } = normalizeIngest(raw, text)
    const t = ingestedTrack({ title: 'T', url: 'u', text, ideas, results: [{ predicted: true, recalled: true }, { predicted: false, recalled: false }] }, 1)
    expect(t.concepts.map((c) => c.type)).toEqual(['absorb', 'absorb'])
    expect(t.concepts[1].prereqs).toEqual([t.concepts[0].id])
    expect(t.concepts[0].pL).toBeGreaterThan(t.concepts[1].pL)
    expect(t.source).toContain('square root')
  })
})

describe('parseJSON repair', () => {
  it('repairs the slips models make in code-heavy replies', () => {
    const raw = 'Here you go:\n{"tests":[{"name":"edge","code":"assert f("a") == 1"}],\n"hints":["one",]}'
    expect(parseJSON(raw).tests[0].code).toContain('assert f(')
    expect(parseJSON(raw).hints).toEqual(['one'])
    expect(() => parseJSON('no json here')).toThrow('did not return JSON')
  })
})

describe('reading preferences sync', () => {
  it('keeps the newer settings from either device and drops bad values', async () => {
    const { merge } = await import('./sync.js')
    const { validPrefs } = await import('./storage.js')
    const a = { tracks: [], deleted: [], prefs: { at: 5, font: 'garamond', size: 20, theme: 'dark' } }
    const b = { tracks: [], deleted: [], prefs: { at: 9, font: 'dyslexic' } }
    expect(merge(a, b).prefs).toEqual({ at: 9, font: 'dyslexic' })
    expect(merge(b, a).prefs).toEqual({ at: 9, font: 'dyslexic' })
    expect(validPrefs({ at: 1, font: 'comic', size: 90, theme: 'neon' })).toEqual({ at: 1 })
  })
})

describe('a reply cut off at the token limit', () => {
  it('keeps the complete parts instead of failing', async () => {
    const { parseJSON } = await import('./llm.js')
    const out = parseJSON('{"title":"Agents","ideas":[{"name":"Planning","excerpt":"Agents plan."},{"name":"Mem')
    expect(out.title).toBe('Agents')
    expect(out.ideas[0]).toEqual({ name: 'Planning', excerpt: 'Agents plan.' })
  })
})

describe('slash commands', () => {
  it('reads the command and its input, aliases included', async () => {
    const { parseCommand, matchCommands } = await import('./commands.js')
    expect(parseCommand('/blog https://pub.sakana.ai/cmm/')).toEqual({ name: 'read', rest: 'https://pub.sakana.ai/cmm/' })
    expect(parseCommand('/climb a.com b.com get good at RL')).toEqual({ name: 'climb', rest: 'a.com b.com get good at RL' })
    expect(parseCommand('/nope hi')).toBeNull()
    expect(parseCommand('not a command')).toBeNull()
    expect(matchCommands('/', false).map((c) => c.name)).not.toContain('reps')
    expect(matchCommands('/b', true).map((c) => c.name)).toEqual(['read'])
    expect(parseCommand('/distill https://a.com https://b.com')).toEqual({ name: 'overview', rest: 'https://a.com https://b.com' })
    expect(matchCommands('/read x', true)).toEqual([])
  })
})

describe('a recruiter screen for a field role', () => {
  it('asks about work authorization, start date and on-site work, all spoken', async () => {
    const { seededPlan, interviewFormat } = await import('./interviews.js')
    const { STARTERS } = await import('./starters.js')
    const robotics = STARTERS.find((s) => /recruiter/i.test(s))
    expect(interviewFormat(robotics)).toBe('recruiter')
    const names = seededPlan('recruiter', robotics).concepts.map((c) => c.name)
    expect(names.join(' | ')).toMatch(/authorized to work/)
    expect(names.join(' | ')).toMatch(/earliest start date/)
    expect(names.join(' | ')).toMatch(/travel, shifts and on-site/)
    expect(seededPlan('recruiter', 'Recruiter screen for a product manager').concepts.map((c) => c.name).join()).not.toMatch(/shifts/)
  })
  it('keeps interview questions the same whatever the resume, and puts the resume in the grading', async () => {
    const { exercisePrompt, gradeInterviewPrompt } = await import('./prompts.js')
    const c = { name: 'Tell me about yourself', type: 'interview', summary: 's', pL: 0.1, attempts: 0 }
    const t = { objective: 'Recruiter screen', source: '', interview: 'recruiter', concepts: [c], log: [] }
    expect(exercisePrompt('interview', c, { ...t, context: 'MY RESUME' }, 'learn')).toBe(exercisePrompt('interview', c, t, 'learn'))
    expect(gradeInterviewPrompt('q', 'strong', 'a', 60, 50, 'MY RESUME')).toMatch(/MY RESUME/)
  })
  it('offers the source\'s figures and line charts to generated steps', async () => {
    const { exercisePrompt, FIGURE_NOTE } = await import('./prompts.js')
    const c = { id: 'loop', name: 'The agent loop', type: 'concept', summary: 's', pL: 0.1, attempts: 0 }
    const t = (source) => ({ objective: 'Agents', source, concepts: [c], log: [] })
    expect(exercisePrompt('explain', c, t('Plan, act, observe.\n\n![](https://b.example/loop.png)'), 'learn')).toContain(FIGURE_NOTE)
    expect(exercisePrompt('explain', c, t('Plan, act, observe.'), 'learn')).not.toContain(FIGURE_NOTE)
    expect(exercisePrompt('sim', c, t(''), 'learn')).toMatch(/"kind":"line"/)
  })
})

describe('duplicate goals', () => {
  it('drops untouched copies of the same goal and keeps practiced ones', async () => {
    const { dropDuplicateGoals } = await import('./reading.js')
    const g = (id, objective, attempts = 0, createdAt = 1) => ({ id, objective, createdAt, log: [], concepts: [{ attempts }] })
    const kept = dropDuplicateGoals([g('a', 'Gradient descent, from scratch', 0, 2), g('b', 'gradient descent,  from scratch', 3), g('c', 'Gradient descent, from scratch', 0, 1), g('d', 'Other')])
    expect(kept.map((t) => t.id)).toEqual(['b', 'd'])
  })
})

describe('notes sent with links', () => {
  it('keeps 60 words or more as notes, with pasted entities decoded, and ignores a short ask', async () => {
    const { notesFrom } = await import('./readinglist.js')
    const long = `Central Argument &amp; Takeaways: keep raw logs, don&#39;t compress. ${'Search the history at inference time. '.repeat(12)}`
    expect(notesFrom(long)).toMatch(/^Central Argument & Takeaways: keep raw logs, don't compress\./)
    expect(notesFrom('take these in please')).toBe('')
  })
})
