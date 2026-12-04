// Slash commands: one for each kind of input, so the learner can say exactly what they mean.
export const COMMANDS = [
  { name: 'read', alias: ['blog', 'post'], args: 'links', hint: 'Read posts in key lines, one after another' },
  { name: 'climb', args: 'links and a goal', hint: 'Build one climb from a set of posts' },
  { name: 'goal', args: 'what to learn', hint: 'Start a climb for a goal' },
  { name: 'notes', args: 'your notes', hint: 'Use your own notes as the material' },
  { name: 'reps', args: '', hint: 'Quick reps on this goal', needsGoal: true },
  { name: 'next', args: '', hint: 'The next step on this goal', needsGoal: true },
  { name: 'progress', args: '', hint: 'Steps and progress' },
  { name: 'resume', args: 'with your resume attached', hint: 'Grade interview answers against your resume', needsGoal: true },
  { name: 'model', args: 'sonnet or haiku', hint: 'Choose the model' },
]

// "/blog https://a.com" -> { name: 'read', rest: 'https://a.com' }; anything else -> null.
export function parseCommand(text) {
  const m = text.match(/^\s*\/([a-z]+)\b\s*([\s\S]*)$/i)
  if (!m) return null
  const word = m[1].toLowerCase()
  const cmd = COMMANDS.find((c) => c.name === word || c.alias?.includes(word))
  return cmd ? { name: cmd.name, rest: m[2].trim() } : null
}

// What the menu offers for what's been typed so far ("/" alone shows them all).
export function matchCommands(text, hasGoal) {
  const m = text.match(/^\/([a-z]*)$/i)
  if (!m) return []
  const q = m[1].toLowerCase()
  return COMMANDS.filter((c) => (hasGoal || !c.needsGoal) && [c.name, ...(c.alias ?? [])].some((n) => n.startsWith(q)))
}
