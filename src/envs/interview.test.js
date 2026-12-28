import { afterEach, expect, test, vi } from 'vitest'

vi.mock('../lib/voice.js', () => ({ speakAloud: vi.fn(), stopVoice() {}, unlockAudio() {}, retryVoice() {}, warmVoice() {}, useVoice: () => ({ status: 'idle' }) }))

afterEach(() => vi.clearAllMocks())

test('the voice reads an interview question as plain words while the screen keeps its Markdown', async () => {
  const { speakAloud } = await import('../lib/voice.js')
  const { speak } = await import('./InterviewRoom.jsx')
  speak('How would you cut **p99 latency** of a `GET /search` call that runs $O(n^2)$ work?', true)
  expect(speakAloud).toHaveBeenCalledWith('How would you cut p99 latency of a GET /search call that runs O(n²) work?')
  speak('Tell me about a hard bug.', false)
  expect(speakAloud).toHaveBeenCalledTimes(1)
})

test('a follow-up with Markdown or TeX is still asked; one with a placeholder is not', async () => {
  const { spoken } = await import('./InterviewRoom.jsx')
  expect(spoken('Why did you pick $k = 5$ folds over a [holdout set](https://example.com)?')).toBe('Why did you pick $k = 5$ folds over a [holdout set](https://example.com)?')
  expect(spoken('What did $x^{2}$ cost at scale?')).toBe('What did $x^{2}$ cost at scale?')
  expect(spoken('How did [project] change your team?')).toBe('')
  expect(spoken('What would {company} gain?')).toBe('')
})
