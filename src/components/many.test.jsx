import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import MultiIngest, { Cards, Pick, Progress, Watch } from './MultiIngest.jsx'
import { DAY, introduceIdeas, manyItem } from '../lib/many.js'

const check = { setup: 's', ask: 'Which one?', options: ['a', 'b'], answer: 0 }
const ideas = [
  { id: 'k0', claim: 'Agents forget when context fills.', status: 'new', sources: [{ post: 0, quote: 'Agents forget.' }, { post: 1, quote: 'They forget.' }], check },
  { id: 'k1', claim: 'Known already.', status: 'known', sources: [{ post: 1, quote: 'Known.' }], check },
]
const posts = [{ title: 'Post A', url: 'https://a.example' }, { title: 'Post B', url: '' }]

describe('MultiIngest', () => {
  it('shows each step of making the video, the one under way, and about how long is left', () => {
    const run = { plan: [{ stage: 'read', units: 2 }, { stage: 'merge', units: 1 }, { stage: 'watch', units: 1 }], at: 1, startedAt: 0, done: 0 }
    const html = renderToStaticMarkup(<Progress run={run} posts={posts} now={0} />)
    expect(html).toMatch(/class="done"[^]*Read 2 posts \(2 of 2\)/)
    expect(html).toMatch(/class="now" aria-current="step"[^]*Merge the ideas/)
    expect(html).toContain('Write the video')
    expect(html).toMatch(/About \d+ (seconds|minutes?) left/)
  })

  it('names the step of an island opened on the ideas themselves, and offers comics or a video on it later', () => {
    const run = { plan: [{ stage: 'read', units: 2 }, { stage: 'merge', units: 1 }, { stage: 'cards', units: 1 }], at: 2, startedAt: 0, done: 0 }
    expect(renderToStaticMarkup(<Progress run={run} posts={posts} now={0} />)).toContain('Write each new idea in a sentence')
    const saved = manyItem({ posts, theme: 'agent memory', ideas, mode: 'cards' })
    expect(renderToStaticMarkup(<MultiIngest saved={saved} tracks={[saved]} onClose={() => {}} />)).toContain('Comics or video')
    const video = manyItem({ posts, theme: 'agent memory', ideas, mode: 'watch' })
    expect(renderToStaticMarkup(<MultiIngest saved={video} tracks={[video]} onClose={() => {}} />)).toContain('Ideas by topic')
  })

  it('starts reading fresh posts right away, with one post at a time still on offer', () => {
    const html = renderToStaticMarkup(<MultiIngest pages={posts.map((p) => ({ ...p, text: 't' }))} tracks={[]} onOneByOne={() => {}} onClose={() => {}} />)
    expect(html).toContain('One post at a time')
    expect(html).toContain('role="status"')
  })

  it('offers the illustrated video first, then comics, then the ideas', () => {
    const stats = { watch: { sessions: 0 }, comic: { sessions: 0 }, cards: { sessions: 0 }, bets: { sessions: 2, day: [1, 2], week: [0, 0] } }
    const html = renderToStaticMarkup(<Pick posts={posts} stats={stats} onPick={() => {}} />)
    expect(html.indexOf('Illustrated video')).toBeLessThan(html.indexOf('Comic strips'))
    expect(html.indexOf('Comic strips')).toBeLessThan(html.indexOf('Just the ideas'))
    expect(html).toMatch(/suggested"[^>]*><span><b>Illustrated video/)
    for (const gone of ['Problem first', 'Guess the conclusion']) expect(html).not.toContain(gone)
    expect(html).toContain('<td>Confidence bets</td>')
  })

  it('opens a saved session on its recall check when one is due, and on its chapter otherwise', () => {
    const item = manyItem({ posts, theme: 'memory', ideas, mode: 'cards' }, Date.now() - 2 * DAY)
    const unread = renderToStaticMarkup(<MultiIngest saved={item} tracks={[item]} onClose={() => {}} />)
    expect(unread).toContain('Agents forget when context fills.')
    expect(unread).not.toContain('Recall check')
    expect(unread).toContain('chapter-idea')
    expect(unread).toContain('Remember it')
    expect(unread).toContain('Reading settings')
    expect(unread).toContain('<summary>Post A</summary><blockquote>Agents forget.</blockquote>')
    expect(unread).toContain('<summary>Post B</summary><blockquote>They forget.</blockquote>')
    expect(item.reading.many.checks[0].due).toEqual([])
    item.reading.many = introduceIdeas(item.reading.many, ['k0'], Date.now() - 2 * DAY)
    const due = renderToStaticMarkup(<MultiIngest saved={item} tracks={[item]} onClose={() => {}} />)
    expect(due).toContain('Recall check 1 of 1')
    expect(due).toContain('Which one?')
    const fresh = manyItem({ posts, theme: 'memory', ideas, mode: 'cards' })
    fresh.reading.many = introduceIdeas(fresh.reading.many, ['k0'])
    const sum = renderToStaticMarkup(<MultiIngest saved={fresh} tracks={[fresh]} onClose={() => {}} />)
    expect(sum).toContain('1 new idea')
    expect(sum).toContain('Skipped 1 you already knew.')
    expect(sum).toContain('Just the ideas')
    expect(sum).not.toContain('Practice with worked examples')
    const withPractice = renderToStaticMarkup(<MultiIngest saved={fresh} tracks={[fresh]} onPractice={() => {}} onClose={() => {}} />)
    expect(withPractice).toContain('Practice with worked examples')
  })

  it('draws the ideas and the video with its title, Markdown and opening', () => {
    const byId = new Map(ideas.map((x) => [x.id, x]))
    expect(renderToStaticMarkup(<Cards ideas={[ideas[0]]} posts={posts} onDone={() => {}} />)).toContain('New to you')
    const scene = { title: 'Why early turns vanish', canvas: '$$a^2$$', kind: 'flow', nodes: [{ id: 'a', label: 'Context', row: 0, col: 0 }, { id: 'b', label: 'Old turns', row: 0, col: 1 }], edges: [], lines: [], steps: [{ says: 'It fills.', show: ['a'] }, { says: 'Old ones drop.', show: ['b'] }], ideas: ['k0'] }
    const many = { threads: [], work: { open: 'What should an agent keep?', close: 'Keep what you need.', scenes: [scene], missing: [], seen: 0 } }
    const video = renderToStaticMarkup(<Watch many={many} posts={posts} byId={byId} setWork={() => {}} onDone={() => {}} title="How agents **keep** context" />)
    expect(video).toContain('What should an agent keep?')
    expect(video).toContain('<h2>How agents <strong>keep</strong> context</h2>')
    expect(video).not.toContain('<img')
    expect(video).not.toContain('1 of 3')
  })

  it('keeps per-section spines clean, preserves vague claims beside quotes, and marks cross-links as buttons', () => {
    const q0 = 'Compaction keeps the agent working past the context limit.'
    const q1 = 'External planners require a domain PDDL specification.'
    const q2 = 'Max reasoning effort lifted DeepSWE from 54.2% to 68.4%.'
    const item = manyItem({
      posts,
      theme: 'agents',
      threads: [{ name: 'Memory', link: 'First topic.' }, { name: 'Planning', link: 'Second topic.' }],
      ideas: [
        { id: 'k0', claim: 'Context compaction extends memory.', thread: 0, status: 'new', sources: [{ post: 0, quote: q0 }], check },
        { id: 'k1', claim: 'LLM+P delegates planning to PDDL.', thread: 1, status: 'new', sources: [{ post: 1, quote: q1 }], check },
        { id: 'k2', claim: 'One RL run trains several efforts, and max effort improved a lot on DeepSWE.', thread: 1, status: 'new', sources: [{ post: 0, quote: q2 }], check },
      ],
      tensions: [{ on: 'Internal vs external planning.', sources: [{ post: 0, quote: q0 }, { post: 1, quote: q1 }] }],
      mode: 'cards',
    })
    const html = renderToStaticMarkup(<MultiIngest saved={item} tracks={[item]} onClose={() => {}} />)
    const gutters = [...html.matchAll(/class="(skim-gutter[^"]*)"/g)].map((m) => m[1]).filter((_, i) => [1, 3, 4].includes(i))
    expect(gutters).toEqual(['skim-gutter', 'skim-gutter spine top', 'skim-gutter spine bottom'])
    expect(html).toContain('One RL run trains several efforts, and max effort improved a lot on DeepSWE.')
    expect(html).toContain(`<blockquote>${q2}<cite>Post A</cite></blockquote>`)
    expect(html).toContain('<button type="button" class="chapter-cross">Contrasts with · Context compaction extends memory</button>')
  })
})
