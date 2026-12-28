import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import MultiIngest, { Cards, Pick, Watch, Worked } from './MultiIngest.jsx'
import { DAY, manyItem } from '../lib/many.js'

const check = { setup: 's', ask: 'Which one?', options: ['a', 'b'], answer: 0 }
const ideas = [
  { id: 'k0', claim: 'Agents forget when context fills.', status: 'new', sources: [{ post: 0, quote: 'Agents forget.' }, { post: 1, quote: 'They forget.' }], check },
  { id: 'k1', claim: 'Known already.', status: 'known', sources: [{ post: 1, quote: 'Known.' }], check },
]
const posts = [{ title: 'Post A', url: 'https://a.example' }, { title: 'Post B', url: '' }]

describe('MultiIngest', () => {
  it('starts reading fresh posts right away, with one post at a time still on offer', () => {
    const html = renderToStaticMarkup(<MultiIngest pages={posts.map((p) => ({ ...p, text: 't' }))} tracks={[]} onOneByOne={() => {}} onClose={() => {}} />)
    expect(html).toContain('One post at a time')
    expect(html).toContain('role="status"')
  })

  it('offers the illustrated video first, then comics, then the ideas, with a worked example after each', () => {
    const stats = { watch: { sessions: 0 }, comic: { sessions: 0 }, cards: { sessions: 0 }, bets: { sessions: 2, day: [1, 2], week: [0, 0] } }
    const html = renderToStaticMarkup(<Pick posts={posts} stats={stats} onPick={() => {}} />)
    expect(html.indexOf('Illustrated video')).toBeLessThan(html.indexOf('Comic strips'))
    expect(html.indexOf('Comic strips')).toBeLessThan(html.indexOf('Just the ideas'))
    expect(html).toMatch(/suggested"><span><b>Illustrated video/)
    expect(html).toContain('A worked example follows each way.')
    for (const gone of ['Problem first', 'Guess the conclusion']) expect(html).not.toContain(gone)
    expect(html).toContain('<td>Confidence bets</td>')
  })

  it('opens a saved session on its recall check when one is due, and on its summary otherwise', () => {
    const item = manyItem({ posts, theme: 'memory', ideas, mode: 'cards' }, Date.now() - 2 * DAY)
    const due = renderToStaticMarkup(<MultiIngest saved={item} tracks={[item]} onClose={() => {}} />)
    expect(due).toContain('Recall check 1 of 1')
    expect(due).toContain('Which one?')
    const fresh = manyItem({ posts, theme: 'memory', ideas, mode: 'cards' })
    const sum = renderToStaticMarkup(<MultiIngest saved={fresh} tracks={[fresh]} onClose={() => {}} />)
    expect(sum).toContain('1 new idea')
    expect(sum).toContain('Skipped 1 you already knew.')
    expect(sum).toContain('Just the ideas')
  })

  it('draws the ideas, the worked example page and the video with its picture and opening', () => {
    const byId = new Map(ideas.map((x) => [x.id, x]))
    expect(renderToStaticMarkup(<Cards ideas={[ideas[0]]} posts={posts} onDone={() => {}} />)).toContain('New to you')
    const ex = { setup: 'An agent forgets names.', ask: 'Fix it?', result: 'It remembers.', steps: [{ text: 'Notice the context fills.', idea: 'k0' }, { text: 'Write notes.', idea: 'k0', options: ['Write notes.', 'Buy more GPUs.'], answer: 0 }] }
    const page = renderToStaticMarkup(<Worked work={{ examples: [ex] }} posts={posts} byId={byId} setWork={() => {}} onDone={() => {}} />)
    expect(page).toContain('class="worked-page"')
    expect(page).toContain('Worked out for you')
    const scene = { title: 'Why early turns vanish', picture: 'A robot drops old pages.', kind: 'flow', nodes: [{ id: 'a', label: 'Context', row: 0, col: 0 }, { id: 'b', label: 'Old turns', row: 0, col: 1 }], edges: [], lines: [], steps: [{ says: 'It fills.', show: ['a'] }, { says: 'Old ones drop.', show: ['b'] }], ideas: ['k0'] }
    const many = { threads: [], work: { open: 'What should an agent keep?', close: 'Keep what you need.', scenes: [scene], missing: [], seen: 0, pictures: ['data:image/jpeg;base64,AAAA'] } }
    const video = renderToStaticMarkup(<Watch many={many} posts={posts} byId={byId} setWork={() => {}} onDone={() => {}} />)
    expect(video).toContain('1 of 3')
    expect(video).toContain('What should an agent keep?')
    expect(video).toContain('src="data:image/jpeg;base64,AAAA"')
  })
})
