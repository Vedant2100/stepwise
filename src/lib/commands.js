export const COMMANDS = [
  { name: 'read', alias: ['blog', 'post'], args: 'links', hint: 'Read posts in key lines, one after another' },
  { name: 'overview', alias: ['distill'], args: 'links', hint: 'The big picture across many posts, merged by idea' },
  { name: 'climb', args: 'links and a goal', hint: 'Build one climb from a set of posts' },
  { name: 'goal', args: 'what to learn', hint: 'Start a climb for a goal' },
  { name: 'notes', args: 'your notes', hint: 'Use your own notes as the material' },
  { name: 'import', args: 'a GitHub link', hint: 'Import coding exercises from a GitHub repository' },
  { name: 'reps', args: '', hint: 'Quick reps on this goal', needsGoal: true },
  { name: 'next', args: '', hint: 'The next step on this goal', needsGoal: true },
  { name: 'progress', args: '', hint: 'Steps and progress' },
  { name: 'resume', args: 'with your resume attached', hint: 'Grade interview answers against your resume', needsGoal: true },
]

export function parseCommand(text) {
  const m = text.match(/^\s*\/([a-z]+)\b\s*([\s\S]*)$/i)
  if (!m) return null
  const word = m[1].toLowerCase()
  const cmd = COMMANDS.find((c) => c.name === word || c.alias?.includes(word))
  return cmd ? { name: cmd.name, rest: m[2].trim() } : null
}

export function matchCommands(text, hasGoal) {
  const m = text.match(/^\/([a-z]*)$/i)
  if (!m) return []
  const q = m[1].toLowerCase()
  return COMMANDS.filter((c) => (hasGoal || !c.needsGoal) && [c.name, ...(c.alias ?? [])].some((n) => n.startsWith(q)))
}
