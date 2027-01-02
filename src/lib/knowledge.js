// k0, k1, ... are local to a session's questions and illustrations. Give the
// underlying claim the same short key on every device, even for old sessions.
// Keep signs, numbers, internal punctuation and word order significant.
const normalize = (s) => (s ?? '').normalize('NFC').toLowerCase().trim().replace(/\s+/gu, ' ').replace(/[.!。]+$/u, '')
export function knowledgeId(idea) {
  if (idea.knowledgeId) return idea.knowledgeId
  let h = 14695981039346656037n
  for (const ch of normalize(idea.claim)) h = BigInt.asUintN(64, (h ^ BigInt(ch.codePointAt(0))) * 1099511628211n)
  return 'idea-' + h.toString(36)
}

// Only tolerate minor wording changes when the same passage of the same
// article supports both versions. A shared quote alone can support two claims.
function anchors(idea, posts) {
  const words = normalize(idea.claim)
    .replace(/\breutiliz(e|es|ed|ing)\b/g, (_, end) => 'reus' + end)
    .replace(/\b(make|makes|made) use of\b/g, (_, verb) => ({ make: 'use', makes: 'uses', made: 'used' })[verb])
    .replace(/\b(in order to)\b/g, 'to')
    .split(' ').filter((word) => !['a', 'an', 'the'].includes(word))
  if (words.length < 3) return []
  return (idea.sources ?? []).flatMap(({ post, quote }) => {
    const url = posts[post]?.url
    return url && quote ? [JSON.stringify([url, normalize(quote), words])] : []
  })
}

function identities(sessions) {
  const byClaim = new Map(), byPassage = new Map()
  for (const s of sessions) {
    for (const x of s.ideas) {
      const id = knowledgeId(x)
      byClaim.set(normalize(x.claim), id)
      for (const key of anchors(x, s.posts)) byPassage.set(key, id)
    }
  }
  return (x, posts) => {
    const keys = anchors(x, posts)
    const id = byClaim.get(normalize(x.claim)) ?? keys.map(key => byPassage.get(key)).find(Boolean) ?? knowledgeId(x)
    byClaim.set(normalize(x.claim), id)
    for (const key of keys) byPassage.set(key, id)
    return id
  }
}

// Old sessions scheduled a quiz at generation, even if the learner never
// opened it. Only a real answer proves exposure in those sessions.
export const introduced = (check) => Boolean(check?.introducedAt != null || check?.results?.length)

// Derive retries from the latest result so older missed checks recover too.
// Keep the original day/week slots intact for cross-device comparisons.
export function nextCheckAt(check) {
  if (!introduced(check)) return null
  const last = check.results.at(-1)
  return check.due[check.results.length] ?? (last?.ok === false ? last.at + 86_400_000 : null)
}

// Two devices may answer the same review. Keep one result per review slot
// (the latest answer), and the schedule of the first introduction.
function combine(a, b) {
  if (!a || a === b) return b
  const first = a.due[0] <= b.due[0] ? a : b
  const results = Array.from({ length: Math.max(a.results.length, b.results.length) }, (_, i) => {
    const x = a.results[i], y = b.results[i]
    if (!x || !y) return x ?? y
    if (x.at === y.at) return !x.ok || y.ok ? x : y
    return x.at > y.at ? x : y
  }).filter(Boolean)
  return results.every((r, i) => first.results[i] === r) ? first : { ...first, results }
}

function progressOf(tracks) {
  const progress = new Map()
  for (const track of tracks) {
    const s = track?.reading?.many
    if (!Array.isArray(s?.ideas)) continue
    const ids = new Map(s.ideas.map((x) => [x.id, knowledgeId(x)]))
    for (const c of s.checks ?? []) {
      const key = ids.get(c.idea)
      if (key && introduced(c)) progress.set(key, combine(progress.get(key), c))
    }
  }
  return progress
}

function applyProgress(track, progress) {
  const s = track?.reading?.many
  if (!Array.isArray(s?.ideas) || !progress.size) return track
  const checks = new Map((s.checks ?? []).map((c) => [c.idea, c]))
  let changed = false
  for (const x of s.ideas) {
    const prior = progress.get(knowledgeId(x))
    if (!prior) continue
    const current = checks.get(x.id)
    const merged = introduced(current) ? combine(current, prior) : prior
    if (current === merged) continue
    checks.set(x.id, { ...merged, idea: x.id })
    changed = true
  }
  if (!changed) return track
  return { ...track, reading: { ...track.reading, many: { ...s, checks: [...checks.values()] } } }
}

// Only share learning history. Never copy other sessions' posts, quotes or media.
export const mergeLearning = (target, other) => applyProgress(target, progressOf([other]))

export function syncLearning(tracks) {
  const progress = progressOf(tracks)
  const updated = tracks.map((t) => applyProgress(t, progress))
  return updated.some((t, i) => t !== tracks[i]) ? updated : tracks
}

function unionQuotes(a, b) {
  const quotes = new Map()
  for (const s of [...a, ...b]) quotes.set(s.post + ':' + normalize(s.quote), s)
  return [...quotes.values()]
}

// Keep earlier teaching copy when a refresh only supplies a claim. It must
// still have its original evidence, including both sides of a comparison.
function retainTeaching(match, prior, renumber = s => s) {
  if (!match.name && prior.name) match.name = prior.name
  if (!match.explanation && prior.explanation) match.explanation = prior.explanation
  if (!match.connection && prior.connection && prior.relation) {
    match.connection = renumber(prior.connection)
    match.relation = prior.relation
  }
}

// Media is generated before the item is saved. A repeated claim may already
// have two local ids in a script or its list of fallback cards.
function renameMedia(work, aliases) {
  if (!aliases.size) return work
  const fix = (id) => aliases.get(id) ?? id
  const patch = (item) => item.idea ? { ...item, idea: fix(item.idea) } : item
  const result = { ...work }
  if (work.strips) result.strips = work.strips.map(patch)
  if (work.scenes) result.scenes = work.scenes.map((s) => ({ ...s, ideas: s.ideas.map(fix), steps: s.steps.map(patch) }))
  if (work.missing) result.missing = [...new Set(work.missing.map(fix))]
  return result
}

// A refresh can be just the next batch of articles. Keep the incoming indices
// intact (illustrations use them), then remap old evidence to the joined list.
export function consolidate(fresh, previous, tracks, retainedUrls) {
  const old = previous?.reading?.many
  const identify = identities([...tracks.map((t) => t.reading?.many).filter(Boolean), ...(old ? [old] : [])])
  const posts = fresh.posts.map((p) => ({ title: p.title, url: p.url ?? '', ...(p.trackId && { trackId: p.trackId }), ...(p.referenceOnly && { referenceOnly: true }) }))
  const byKey = new Map(), aliases = new Map()
  for (const x of fresh.ideas) {
    const key = identify(x, posts)
    const match = byKey.get(key)
    if (match) {
      aliases.set(x.id, match.id)
      retainTeaching(match, x)
      match.sources = unionQuotes(match.sources, x.sources)
      if (match.status === 'known') match.status = x.status
    } else byKey.set(key, { ...x, knowledgeId: key })
  }
  const ideas = [...byKey.values()]
  const many = { ...fresh, posts, ideas, work: renameMedia(fresh.work, aliases) }
  if (fresh.posts.some((p) => p.pdf) || old?.private) many.private = true
  if (!old) return many

  const live = retainedUrls && new Set(retainedUrls)
  const byTrack = new Map(posts.map((p, i) => [p.trackId, i]))
  const byUrl = new Map(posts.map((p, i) => [p.url, i]))
  const remap = old.posts.map((p) => {
    if (live && !live.has(p.url)) return -1
    const index = (p.trackId ? byTrack.get(p.trackId) : undefined) ?? (p.url ? byUrl.get(p.url) : undefined)
    if (index == null) return posts.push(p) - 1
    if (!posts[index].trackId && p.trackId) posts[index].trackId = p.trackId
    return index
  })
  const sourcesOf = (x) => x.sources.map((s) => ({ ...s, post: remap[s.post] })).filter((s) => s.post >= 0)
  const renumber = (s) => s?.replace(/\bP(\d+)\b/g, (word, n) => remap[n] >= 0 ? 'P' + remap[n] : word)
  const threadIds = new Map()
  const threadFor = (i) => {
    if (!old.threads?.[i]) return null
    const thread = old.threads[i]
    if (!threadIds.has(i)) threadIds.set(i, many.threads.push({ ...thread, link: remap.includes(-1) ? '' : renumber(thread.link) }) - 1)
    return threadIds.get(i)
  }
  many.threads = [...fresh.threads]
  const used = new Set(ideas.map((x) => x.id))
  let next = 0
  for (const x of old.ideas) {
    const key = knowledgeId(x)
    const match = byKey.get(key)
    const sources = sourcesOf(x)
    if (match) {
      match.sources = unionQuotes(match.sources, sources)
      if (sources.length === x.sources.length) {
        retainTeaching(match, x, renumber)
        if (match.thread == null) match.thread = threadFor(x.thread)
      }
      // A new suggestion to skip a claim cannot cancel its pending review.
      if (match.status === 'known' && x.status !== 'known') match.status = x.status
    } else if (sources.length) {
      let id = x.id
      while (used.has(id)) id = 'k' + next++
      used.add(id)
      const kept = { ...x, id, knowledgeId: key, sources, thread: threadFor(x.thread) }
      if (kept.connection) kept.connection = renumber(kept.connection)
      if (sources.length !== x.sources.length) {
        delete kept.explanation
        delete kept.name
        delete kept.connection
        delete kept.relation
      }
      byKey.set(key, kept)
      ideas.push(kept)
    }
  }
  many.aside = [...fresh.aside, ...(old.aside ?? []).map((a) => ({ ...a, post: remap[a.post] })).filter((a) => a.post >= fresh.posts.length)]
  many.tensions = fresh.tensions.map((t) => ({ ...t }))
  for (const t of old.tensions ?? []) {
    const sources = sourcesOf(t)
    if (sources.length !== t.sources.length || new Set(sources.map((s) => s.post)).size < 2) continue
    const on = renumber(t.on)
    const match = many.tensions.find((x) => x.on === on)
    if (match) match.sources = unionQuotes(match.sources, sources)
    else many.tensions.push({ ...t, on, sources })
  }
  return many
}

export function inheritLearning(track, tracks, previous) {
  return applyProgress(track, progressOf(previous ? [...tracks, previous] : tracks))
}
