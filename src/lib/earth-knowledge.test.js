import { describe, expect, it } from 'vitest'
import { buildWorld, worldItems, islandDocs, FOG, OUTLINE, GIST, DETAIL } from './earth.js'
import { islandOf } from './islands.js'
import { place, ideaText } from './semantic.js'
import { DAY, introduceIdeas, manyItem, recordCheck } from './many.js'

const posts = [
  { title: 'Memory notes', url: 'https://blog.example/notes' },
  { title: 'Editing memory', url: 'https://blog.example/edit' },
]
const links = posts.map((post, i) => ({
  id: 'p' + i, kind: 'reading', title: post.title, createdAt: i,
  source: 'An agent can keep editable notes.', reading: { url: post.url, ideas: [], status: 'taken' },
}))
const islands = { list: [{ id: 'memory', name: 'Memory', links: ['p0', 'p1'] }] }
const idea = {
  id: 'k0', claim: 'Agents can edit their notes.', status: 'new', sources: [{ post: 0, quote: 'An agent can keep editable notes.' }],
  check: { ask: 'What can be edited?', options: ['Notes', 'Nothing'], answer: 0 },
}
const other = { ...idea, id: 'k1', claim: 'Memory can be external.' }
function layout(tracks, cache = {}, groups = islands) {
  const items = worldItems(tracks)
  return place(items, items.map(() => [1]), cache, islandOf(groups))
}

describe('consolidated ideas on World', () => {
  it('places one point per claim on the source island while keeping sessions out of document clustering', () => {
    const first = manyItem({ posts, ideas: [idea], mode: 'cards' }, 10)
    const second = manyItem({ posts, ideas: [{ ...idea, id: 'k5', sources: [{ post: 1, quote: 'Agents edit their memory.' }] }], mode: 'cards' }, 20)
    second.reading.many = introduceIdeas(second.reading.many, ['k5'], 20)
    const tracks = [...links, second, first]
    expect(islandDocs(tracks).map((d) => d.trackId)).toEqual(['p0', 'p1'])
    const places = layout(tracks)
    const world = buildWorld(tracks, places, 21, { islands })
    expect(world.regions).toHaveLength(1)
    expect(world.ideas.filter((x) => x.link)).toHaveLength(2)
    const points = world.ideas.filter((x) => x.ideaId)
    expect(points).toHaveLength(1)
    expect(points[0]).toMatchObject({ islandName: 'Memory', trackId: first.id, ideaId: 'k0', level: OUTLINE, ready: false })
    expect(points[0].sources.map((s) => s.url)).toEqual(posts.map((p) => p.url))
    expect(places[points[0].id].isle).toBe('memory')
    expect(layout([...links, second], places)[points[0].id]).toBe(places[points[0].id])
  })

  it('keeps a location through refresh, prioritizes due recall without exposing the claim and reflects answers', () => {
    const session = manyItem({ posts, ideas: [idea], mode: 'cards' }, 10)
    const places = layout([session])
    const initial = buildWorld([session], places, 10 * DAY)
    expect(initial.fuzzy[0]).toMatchObject({ level: FOG, ready: true, fading: false, name: idea.claim })
    const id = initial.fuzzy[0].id
    session.reading.many = introduceIdeas(session.reading.many, ['k0'], 20)
    expect(buildWorld([session], places, DAY).fuzzy).toEqual([])
    const refreshed = manyItem({ posts, ideas: [{ ...other, id: 'k0' }, { ...idea, id: 'k1' }], mode: 'cards', previous: session }, 100)
    const next = layout([refreshed], places)
    expect(next[id]).toBe(places[id])
    const draw = (at) => buildWorld([refreshed], next, at)
    const review = draw(DAY + 20).fuzzy[0]
    expect(review).toMatchObject({ id, trackId: session.id, ideaId: 'k1', fading: true, reviewDue: true, ready: false })
    expect(review.name).not.toContain('notes')
    expect(ideaText(review)).toBe(idea.claim)
    refreshed.reading.many = recordCheck(refreshed.reading.many, 'k1', true, 2 * DAY)
    expect(draw(2 * DAY).ideas.find((x) => x.id === id)).toMatchObject({ level: GIST, reviewDue: false })
    expect(draw(2 * DAY).fuzzy.map((x) => x.name)).toEqual([other.claim])
    expect(draw(8 * DAY).fuzzy[0]).toMatchObject({ id, level: OUTLINE, earned: GIST, fading: true })
    refreshed.reading.many = recordCheck(refreshed.reading.many, 'k1', true, 8 * DAY)
    expect(draw(9 * DAY).ideas.find((x) => x.id === id)).toMatchObject({ level: DETAIL, due: null })
  })

  it('supports older sessions, including a saved island with no track IDs or matching post URLs', () => {
    const old = manyItem({ posts: [], ideas: [{ ...idea, sources: [] }], mode: 'cards' }, 10)
    old.island = 'memory'
    delete old.reading.many.ideas[0].knowledgeId
    old.reading.many.checks[0].due = [10, 20]
    const tracks = [...links, old]
    const places = layout(tracks)
    const before = buildWorld(tracks, places, 100, { islands })
    expect(before.fuzzy[0]).toMatchObject({ ready: true, fading: false, islandName: 'Memory' })
    old.reading.many.checks[0].results = [{ ok: false, at: 15 }]
    const after = buildWorld(tracks, places, 100, { islands })
    expect(after.fuzzy[0]).toMatchObject({ id: before.fuzzy[0].id, ready: false, fading: true, missed: true })
  })
})
