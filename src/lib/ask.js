// "Ask" inside a workspace: the model sees the exercise, the learner's work on screen and their
// question, and answers with the smallest hint that gets them moving.

const MAX_WORK = 5000

// What the learner has on screen right now: their typed answers, code in the editor, and what the
// workspace shows (graded steps, feedback). Read from the DOM so it works for every workspace.
export function workOnScreen(root) {
  if (!root) return ''
  const typed = [...root.querySelectorAll('textarea, input[type="text"], input:not([type])')]
    .filter((el) => el.value.trim())
    .map((el) => `${el.getAttribute('aria-label') || el.placeholder || 'Answer'}: ${el.value.trim()}`)
  const code = [...root.querySelectorAll('.cm-content')].map((el) => `Code:\n${el.innerText.trim()}`).filter((t) => t.length > 6)
  const shown = (root.innerText || '').replace(/\n{3,}/g, '\n\n').trim()
  return [...typed, ...code, `On screen:\n${shown}`].join('\n\n').slice(0, MAX_WORK)
}

export const askPrompt = ({ concept, env, exercise, work, question }) => `The learner is practising "${concept.name}" in the ${env} workspace and asks you something.
THE EXERCISE (it may include answers they shouldn't see yet): ${JSON.stringify(exercise).slice(0, 4000)}
THEIR WORK SO FAR:
${work || '(nothing yet)'}
THEIR QUESTION: """${question}"""
Answer like a good tutor sitting next to them who can see their screen. Use their actual work: point at the specific line, step or word that matters. Give the smallest hint that gets them moving, not the answer. Only if they plainly ask for the answer, give it, with the reason in one or two sentences. If they ask about something else (a term, why this matters), just answer it. At most four short sentences; markdown and $math$ are fine.
Return: {"answer":"..."}`

// The thread so far, in the shape the model proxy takes (it allows up to 12 messages).
export const askHistory = (thread) =>
  thread.slice(-5).flatMap((t) => [{ role: 'user', content: t.q.slice(0, 600) }, { role: 'assistant', content: t.a.slice(0, 800) }])
