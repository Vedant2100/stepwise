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

// Where a climb came from, as a link for the icon beside its title: the
// repository it was imported from, or the one post it was made from. A climb
// made from several posts, a book or a goal alone has no single source.
const web = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x : null } catch { return null } }
export function sourceLink(track) {
  if (!track) return null
  if (track.pack?.owner && track.pack?.repo) {
    const href = web(track.pack.url)?.href ?? `https://github.com/${encodeURIComponent(track.pack.owner)}/${encodeURIComponent(track.pack.repo)}`
    return { href, label: `${track.pack.owner}/${track.pack.repo} on GitHub` }
  }
  if (track.pages?.length > 1) return null
  const u = web(track.pages?.[0]?.url ?? track.reading?.url)
  return u ? { href: u.href, label: u.hostname.replace(/^www\./, '') } : null
}
