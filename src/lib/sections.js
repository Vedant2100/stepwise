// A climb's sections, for its outline: an imported repo groups its exercises by the repo's own sections.
// Older imports kept the section only as the start of the step summary ("Linked List, Easy").
// Imports now always record the section, '' for a file at the repo root.
const LEVELS = new Set(['easy', 'medium', 'hard'])
export function sectionOf(c, track) {
  if (typeof c.section === 'string') return c.section
  if (!track?.pack || typeof c.summary !== 'string' || !c.summary.includes(', ')) return ''
  const first = c.summary.split(', ')[0]
  return LEVELS.has(first.toLowerCase()) ? '' : first
}

// The steps in order, run by run of section; null when the climb has fewer than two sections.
export function sectionsOf(track) {
  const out = []
  for (const c of track?.concepts ?? []) {
    const name = sectionOf(c, track)
    if (!name) return null
    if (out.at(-1)?.name === name) out.at(-1).steps.push(c)
    else out.push({ name, steps: [c] })
  }
  return out.length > 1 ? out : null
}

// Markdown's own characters in a name (a repo called my_repo) stay literal.
const literal = (s) => s.replace(/[\\`*_[\]<>~]/g, (ch) => `\\${ch}`)

// One quiet line on where a climb came from, as Markdown; never a link.
export function sourceLine(track) {
  if (!track) return ''
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }
  if (track.pack?.owner && track.pack?.repo) return `${literal(track.pack.owner)}/${literal(track.pack.repo)} on GitHub`
  if (track.pages?.length > 1) return `From ${track.pages.length} posts`
  const url = track.pages?.[0]?.url ?? track.reading?.url
  if (url && host(url)) return `From ${host(url)}`
  if (track.book?.title) return `From ${literal(track.book.title)}`
  return ''
}
