import { describe, expect, it } from 'vitest'
import { processingFailed, removeReading, takenInto, filledIn, findPost, isStuck, isUnread, linkTitle, postKey, readingItem, stuckOn, tidyTitle, unreadItem } from './reading.js'
import { validTracks } from './storage.js'

describe('Posts in Reading', () => {
  it('names a bare link by its site and path, and a post on X by its author', () => {
    expect(linkTitle({ title: 'https://www.blog.example/posts/memory/' })).toBe('Memory')
    expect(linkTitle({ title: 'https://x.com/someone/status/2131450862342173006?s=20' })).toBe('X post by @someone')
    expect(linkTitle({ title: 'https://mobile.twitter.com/a_b/status/1' })).toBe('X post by @a_b')
    expect(linkTitle({ title: 'Agents and memory' })).toBe('Agents and memory')
  })


  it('holds back a link whose page can’t be read until its page arrives, and keeps it valid data', () => {
    const link = unreadItem({ title: 'https://x.com/a/status/1', url: 'https://x.com/a/status/1', text: '' })
    const stuck = stuckOn(link, 'X shows it only to signed-in browsers.', 5)
    expect(isStuck(stuck)).toBe(true)
    expect(stuck.reading.stuck).toEqual({ reason: 'X shows it only to signed-in browsers.', at: 5 })
    expect(validTracks([stuck])).toBe(true)
    const filled = filledIn(stuck, { title: 'Agents and memory', text: 'Agents need memory. '.repeat(30) })
    expect(isStuck(filled)).toBe(false)
    expect(filled.reading.stuck).toBeUndefined()
    expect(filled).toMatchObject({ title: 'Agents and memory', reading: { status: 'unread', url: link.reading.url } })
    expect(filled.source.startsWith('Agents need memory.')).toBe(true)
    expect(filledIn({ ...link, title: 'Kept name' }, { title: 'Page title', text: 'x' }).title).toBe('Kept name')
  })


  it('treats the same post at slightly different addresses as one post', () => {
    const k = postKey('https://huggingface.co/blog/smolagents')
    for (const u of ['https://www.huggingface.co/blog/smolagents/', 'https://huggingface.co/blog/smolagents#how', 'https://huggingface.co/blog/smolagents?utm_source=x&ref=feed', 'https://huggingface.co/blog/smolagents?s=20&t=abc']) expect(postKey(u)).toBe(k)
    expect(postKey('https://huggingface.co/blog/other')).not.toBe(k)
    expect(postKey('https://example.com/p?id=2')).not.toBe(postKey('https://example.com/p?id=3'))
    expect(postKey('')).toBe('')
    expect(postKey('javascript:alert(1)')).toBe('')
  })

  it('finds a saved post by its address, not a goal or a batch of posts', () => {
    const read = readingItem({ title: 'Agents', url: 'https://blog.example/agents', text: 'Agents need memory.', ideas: [] })
    const many = { ...readingItem({ title: 'Batch', url: 'https://blog.example/batch', text: 'x', ideas: [] }), reading: { url: 'https://blog.example/batch', many: { ideas: [] } } }
    const goal = { id: 'g', objective: 'https://blog.example/agents', title: 'Goal', source: '', concepts: [], log: [] }
    const tracks = [goal, many, read]
    expect(findPost(tracks, 'https://blog.example/agents/?utm_medium=email')).toBe(read)
    expect(findPost(tracks, 'https://blog.example/batch')).toBe(null)
    expect(findPost(tracks, '')).toBe(null)
  })

  it('saves a post as it arrives, before it is read, as a valid track', () => {
    const item = unreadItem({ title: '', url: 'https://blog.example/new', text: 'Whole post text.' }, 5)
    expect(isUnread(item)).toBe(true)
    expect(item.title).toBe('https://blog.example/new')
    expect(item.source).toBe('Whole post text.')
    expect(item.reading.ideas).toEqual([])
    expect(item.createdAt).toBe(5)
    expect(validTracks([item])).toBe(true)
    expect(isUnread(readingItem({ title: 'A', url: '', text: 'x', ideas: [] }))).toBe(false)
  })
})

describe('linkTitle', () => {
  const t = (title) => linkTitle({ title })
  it('names an unread link from the words at the end of its address', () => {
    expect(t('https://lilianweng.github.io/posts/2021-07-11-diffusion-models/')).toBe('Diffusion models')
    expect(t('https://lilianweng.github.io/posts/2023-06-23-agent/')).toBe('LLM-powered autonomous agents')
    expect(t('https://www.lilianweng.github.io/posts/2023-06-23-agent')).toBe('LLM-powered autonomous agents')
    expect(tidyTitle('Building effective agents | Anthropic', 'https://www.anthropic.com/research/x')).toBe('Building effective agents')
    expect(t('https://medium.com/@a/why-rl-works-3f9a8c7b2e1d')).toBe('Why RL works')
    expect(t('https://blog.example/llm-agents/')).toBe('LLM agents')
    expect(t('https://blog.example/what-is-ai')).toBe('What is AI')
    expect(t('https://distill.pub/2016/augmented-rnns/')).toBe('Augmented RNNs')
    expect(t('https://blog.example/llms-and-gpus')).toBe('LLMs and GPUs')
    expect(t('https://blog.example/serving-apis')).toBe('Serving APIs')
    expect(t('https://blog.example/this-is-us')).toBe('This is us')
    expect(t('https://ja.wikipedia.org/wiki/%E6%A9%9F%E6%A2%B0%E5%AD%A6%E7%BF%92')).toBe('機械学習')
  })
  it('keeps the address when its end is not words', () => {
    expect(t('https://arxiv.org/abs/2401.12345')).toBe('arxiv.org/abs/2401.12345')
    expect(t('https://www.example.com/')).toBe('example.com')
    expect(t('https://example.com/index.html')).toBe('example.com/index.html')
    expect(t('https://example.com/a/%')).toBe('example.com/a/%')
    expect(t('https://example.com/post?id=7#top')).toBe('example.com/post')
  })
  it('keeps the capitals an address already has', () => {
    expect(t('https://en.wikipedia.org/wiki/Andrej_Karpathy')).toBe('Andrej Karpathy')
    expect(t('https://en.wikipedia.org/wiki/BERT_(language_model)')).toBe('BERT (language model)')
    expect(t('https://example.com/PageRank')).toBe('PageRank')
  })
  it('keeps a two-character title in Chinese or Japanese', () => {
    expect(t('https://zh.wikipedia.org/wiki/%E6%9C%BA%E5%99%A8')).toBe('机器')
  })
  it('leaves a real title alone', () => expect(t('Agent memory')).toBe('Agent memory'))
})

describe('tidyTitle', () => {
  it('drops what the site adds around a page title', () => {
    expect(tidyTitle('(1) Why LLMs hallucinate / X', 'https://x.com/a/status/1')).toBe('Why LLMs hallucinate')
    expect(tidyTitle('Agent memory | Letta', 'https://www.letta.com/blog/memory')).toBe('Agent memory')
    expect(tidyTitle('elvis on X: "How agents should be organized"', 'https://x.com/omarsar0/status/2')).toBe('How agents should be organized')
    expect(tidyTitle('Building effective agents | Anthropic', 'https://www.anthropic.com/research/x')).toBe('Building effective agents')
  })
  it('keeps a dash that is part of the title', () => {
    expect(tidyTitle('Attention Is All You Need - Part 2', 'https://blog.example/attn')).toBe('Attention Is All You Need - Part 2')
    expect(tidyTitle('RAG vs fine-tuning – which wins?', 'https://blog.example/rag')).toBe('RAG vs fine-tuning – which wins?')
    expect(tidyTitle('Scaling laws - explained', 'https://blog.example/laws')).toBe('Scaling laws - explained')
    expect(tidyTitle('Self-attention, step by step')).toBe('Self-attention, step by step')
    expect(tidyTitle('elvis on X: "quoted"', 'https://blog.example/x')).toBe('elvis on X: "quoted"')
  })
})

it('can retry a failed page and unlink a deleted session without losing the post', () => {
  const post = unreadItem({ title: 'Interest', url: 'https://example.org/interest', text: '' })
  const failed = processingFailed(post)
  expect(failed.reading.processing.status).toBe('failed')
  const ready = filledIn(failed, { text: 'A complete post.' })
  expect(ready.reading.processing).toBeUndefined()
  const taken = takenInto(ready, 'session')
  expect(taken.reading.processing.status).toBe('processed')
  expect(removeReading([taken, { id: 'session' }], 'session')).toEqual([ready])
})
