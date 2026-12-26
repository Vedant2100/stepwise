import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import MultiIngest, { Bets, Cards, Guesses, Problems } from './MultiIngest.jsx'
import { DAY, manyItem } from '../lib/many.js'

const check = { setup: 's', ask: 'Which one?', options: ['a', 'b'], answer: 0 }
const ideas = [
  { id: 'k0', claim: 'Agents forget when context fills.', status: 'new', sources: [{ post: 0, quote: 'Agents forget.' }, { post: 1, quote: 'They forget.' }], check },
  { id: 'k1', claim: 'Known already.', status: 'known', sources: [{ post: 1, quote: 'Known.' }], check },
]
const posts = [{ title: 'Post A', url: 'https://a.example' }, { title: 'Post B', url: '' }]

describe('MultiIngest', () => {
  it('opens on the choice of ways for freshly read posts', () => {
    const html = renderToStaticMarkup(<MultiIngest pages={posts.map((p) => ({ ...p, text: 't' }))} tracks={[]} onOneByOne={() => {}} onClose={() => {}} />)
    expect(html).toContain('How do you want to take these in?')
    for (const name of ['Problem first', 'Confidence bets', 'Guess the conclusion', 'Just the new ideas']) expect(html).toContain(name)
    expect(html).toContain('Try this one next')
    expect(html).toContain('one post at a time')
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
    expect(sum).toContain('Just the new ideas')
  })

  it('draws each way, before and after an answer', () => {
    const byId = new Map(ideas.map((x) => [x.id, x]))
    const problem = { setup: 'Your agent loses names.', ask: 'What would you change?', points: [{ idea: 'k0', point: 'The context fills.' }] }
    const before = renderToStaticMarkup(<Problems many={{ work: { problems: [problem] } }} posts={posts} byId={byId} setWork={() => {}} onDone={() => {}} />)
    expect(before).toContain('Try it before you see anything')
    const after = renderToStaticMarkup(<Problems many={{ work: { problems: [problem], attempts: ['x'], grades: [[{ idea: 'k0', hit: false, note: 'Missed the limit.' }]] } }} posts={posts} byId={byId} setWork={() => {}} onDone={() => {}} />)
    expect(after).toContain('You had 0 of 1 points')
    expect(after).toContain('Post A</a> and 1 more')
    const bet = { idea: 'k0', statement: 'Agents always forget.', true: false, why: 'Only when full.' }
    expect(renderToStaticMarkup(<Bets many={{ work: { bets: [bet] } }} posts={posts} byId={byId} setWork={() => {}} onDone={() => {}} />)).toContain('True, sure')
    const lost = renderToStaticMarkup(<Bets many={{ work: { bets: [bet], picks: [{ saidTrue: true, sure: true }] } }} posts={posts} byId={byId} setWork={() => {}} onDone={() => {}} />)
    expect(lost).toContain('comes back first')
    expect(lost).toContain('-2')
    const g = { post: 0, setup: 'Agents keep notes.', ask: 'What should they keep?', answer: 'What they will need again.', ideas: ['k0'] }
    expect(renderToStaticMarkup(<Guesses many={{ work: { guesses: [g] } }} posts={posts} byId={byId} setWork={() => {}} onDone={() => {}} />)).toContain('Your guess, in a line')
    expect(renderToStaticMarkup(<Guesses many={{ work: { guesses: [g], attempts: ['x'], grades: [{ score: 1, gap: 'g' }] } }} posts={posts} byId={byId} setWork={() => {}} onDone={() => {}} />)).toContain('Partly.')
    expect(renderToStaticMarkup(<Cards ideas={[ideas[0]]} posts={posts} onDone={() => {}} />)).toContain('New to you')
  })
})
