import { describe, expect, it } from 'vitest'
import { findPost, isUnread, postKey, readingItem, unreadItem } from './reading.js'
import { validTracks } from './storage.js'

describe('Posts in Reading', () => {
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
