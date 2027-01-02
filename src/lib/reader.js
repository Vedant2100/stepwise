import { byThread, namePosts, teachable } from './many.js'
import { plain } from './plain.js'

const capitalize = (s) => s.replace(/^([a-z])/, (c) => c.toUpperCase())
const predicate = /\s+(?:can|will|may|must|should|is|are|was|were|has|have|does|do|did|means|gives|keeps|makes|lets?|uses|reuses|requires|improves|reduces|increases|helps|depends|becomes|allows|follows|gained|became|raises|force|claims)\b/i

// Older sessions have claims but no headings. Prefer titles already written
// for the same idea. Otherwise use an intact subject or section heading.
function heading(x, many, section, names) {
  if (x.name?.trim()) return x.name.trim()
  const strip = many.work?.strips?.find((s) => s.idea === x.id)
  const scene = many.work?.scenes?.find((s) => s.ideas?.length === 1 && s.ideas[0] === x.id)
  if (strip?.title || scene?.title) return strip?.title || scene.title
  const claim = plain(x.claim).replace(/[.!。]$/u, '')
  if (claim && claim.length <= 42) return claim
  const topic = claim.replace(/^(?:In|With|For|On) [^,]{1,40},\s+/, '')
  const clause = topic.split(/[:;,]/, 1)[0]
  const label = capitalize(topic === claim && clause.length <= 42 ? clause : clause.split(predicate, 1)[0])
  // A specific name or acronym is often more useful than a repeated subject.
  const terms = claim.match(/\b(?:[a-z]+ [A-Z]{2,}s\b|[A-Z][\w+.-]*[A-Z][\w+-]*\b\+?)/g) ?? []
  const named = terms.find((word) => word.length >= 3 && !names.has(word))
  const scope = claim.match(/^(?:On|With|For) ([^,]{1,40}),\s+/)?.[1]
  if (scope && !names.has(capitalize(scope))) return capitalize(scope)
  const usable = label && label.length <= 42 && !/^(it|they|this|that|there|these|those)$/i.test(label)
  if (usable && !names.has(label) && !(named && /^One /.test(label))) return label
  if (named) return capitalize(named)
  // Keep the subject and its qualification together for repeated labels.
  const comparison = clause.length <= 68 && clause !== label && clause
  if (usable && names.has(label) && comparison) return capitalize(comparison)
  if (usable) return label
  const title = many.posts?.[x.sources?.[0]?.post]?.title
  return title && title.length <= 42 ? title : section || 'Idea'
}

// Quotes stay verbatim, including the figures and qualifications that can
// disappear in a short claim. Never turn a quiz setup into factual evidence.
function evidence(x) {
  const distinct = (x.sources ?? []).filter((s) => s.quote?.trim() && plain(s.quote) !== plain(x.claim))
  const detailed = distinct.find((s) => /\d+(?:\.\d+)?%|\bfrom \d+(?:\.\d+)? to \d/i.test(s.quote))
  return detailed ?? distinct[0]
}

const passage = (s) => JSON.stringify([s.post, s.quote])
function connections(many, ideas) {
  const flow = []
  const byId = new Map(ideas.map((x) => [x.id, x.name]))
  const names = new Set(byId.values())
  const resolve = (ref) => byId.get(ref) ?? (names.has(ref) ? ref : null)
  for (const { from, to, label } of many.flow ?? []) {
    const a = resolve(from), b = resolve(to)
    if (a && b && a !== b && label) flow.push({ from: a, to: b, label })
  }

  // A thread alone says nothing about direction or causation. Draw a
  // contrast only if the cited passages identify exactly two distinct ideas.
  const owners = new Map()
  ideas.forEach((x, index) => {
    for (const s of x.sources) {
      const key = passage(s)
      if (!owners.has(key)) owners.set(key, new Set())
      owners.get(key).add(index)
    }
  })
  for (const tension of many.tensions ?? []) {
    const sides = (tension.sources ?? []).map((s) => owners.get(passage(s)))
    if (sides.some((side) => side?.size !== 1)) continue
    const indices = new Set(sides.map(([index]) => index))
    if (indices.size !== 2) continue
    const from = ideas[Math.min(...indices)].name, to = ideas[Math.max(...indices)].name
    if (!flow.some((l) => l.from === from && l.to === to)) flow.push({ from, to, label: 'Contrasts with' })
  }
  return flow
}

// Convert a saved distillation on demand. Keep local ids intact for recall
// and post indices intact for source attribution, regardless of reading order.
export function chapterFor(many) {
  const ideas = [], sections = []
  const names = new Set()
  const posts = many.posts ?? []
  for (const group of byThread(teachable(many.ideas), many.threads)) {
    const indices = []
    for (const x of group.ideas) {
      const base = heading(x, many, group.name, names)
      let name = base
      for (let n = 2; names.has(name); n++) name = base + ' (' + n + ')'
      names.add(name)
      const explanation = x.explanation?.trim()
      const source = explanation ? null : evidence(x)
      indices.push(ideas.length)
      ideas.push({
        ...x, name, para: ideas.length, takeaway: x.claim,
        sources: x.sources ?? [], excerpt: source?.quote ?? x.sources?.[0]?.quote ?? '',
        explanation: explanation || source?.quote || '',
        explanationIsQuote: Boolean(source), explanationSource: source ?? null,
        connection: namePosts(x.connection ?? '', posts),
      })
    }
    sections.push({ name: group.name, link: namePosts(group.link ?? '', posts), indices })
  }
  return { ideas, flow: connections(many, ideas), sections }
}
