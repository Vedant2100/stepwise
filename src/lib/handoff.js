// Role handoff: another app (an application tracker, a placement portal)
// hands Stepwise one role it is helping someone apply for. Stepwise turns it
// into a climb that closes the skill gaps, required skills first, and, when the
// package names an interview round, a climb that practices that round.
//
// The package travels in the link's fragment (#prep=...), which browsers never
// send to a server. Unless the sender sets localOnly to false, only Stepwise
// running on the learner's own computer opens it. The format is in
// docs/handoff.md. A package that breaks the format is refused with the reason;
// nothing is guessed, trimmed or filled in.

import { seededPlan } from './interviews.js'
import { BKT } from './learner.js'

export const HANDOFF_PREFIX = '#prep='
export const HANDOFF_VERSION = 1
export const MAX_HANDOFF = 60_000 // characters of encoded package

export const STAGES = ['recruiter', 'behavioral', 'technical']
export const LIMITS = { title: 200, company: 120, summary: 6000, brief: 3000, source: 60, skill: 120, skills: 40, fact: 500, facts: 60 }
const CONTEXT_MAX = 15_000

const refuse = (error) => ({ ok: false, error })
const isText = (s) => typeof s === 'string' && s.trim() !== ''

// Check one text field: absent is fine unless required; anything else must be
// text within its limit. Returns an error message or null.
function badText(value, field, max, required = false) {
  if (value === undefined) return required ? `The role package has no ${field}.` : null
  if (!isText(value)) return `The role package's ${field} must be text.`
  if (value.trim().length > max) return `The role package's ${field} is longer than ${max} characters.`
  return null
}

// Validate a package. Returns { ok, handoff } or { ok: false, error }.
export function normalizeHandoff(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return refuse('This is not a role package.')
  if (raw.v !== HANDOFF_VERSION) return refuse(`This role package is version ${JSON.stringify(raw.v ?? null)}; Stepwise reads version ${HANDOFF_VERSION}.`)
  const role = raw.role
  if (!role || typeof role !== 'object' || Array.isArray(role)) return refuse('The role package has no role.')
  const textErr = badText(role.title, 'role title', LIMITS.title, true) ?? badText(role.company, 'company', LIMITS.company) ??
    badText(role.summary, 'role summary', LIMITS.summary) ?? badText(role.brief, 'company note', LIMITS.brief) ?? badText(raw.source, 'source', LIMITS.source)
  if (textErr) return refuse(textErr)

  if (raw.skills !== undefined && !Array.isArray(raw.skills)) return refuse('The role package\'s skills must be a list.')
  const skillsIn = raw.skills ?? []
  if (skillsIn.length > LIMITS.skills) return refuse(`The role package lists more than ${LIMITS.skills} skills.`)
  const seen = new Set()
  const skills = []
  for (const [i, s] of skillsIn.entries()) {
    const nameErr = badText(s?.name, `skill ${i + 1} name`, LIMITS.skill, true)
    if (nameErr) return refuse(nameErr)
    if (typeof s.required !== 'boolean' || typeof s.evidenced !== 'boolean') return refuse(`Skill "${s.name.trim()}" needs "required" and "evidenced" set to true or false.`)
    const key = s.name.trim().toLowerCase()
    if (seen.has(key)) return refuse(`The role package lists "${s.name.trim()}" twice.`)
    seen.add(key)
    skills.push({ name: s.name.trim(), required: s.required, evidenced: s.evidenced })
  }

  if (raw.facts !== undefined && !Array.isArray(raw.facts)) return refuse('The role package\'s facts must be a list.')
  const factsIn = raw.facts ?? []
  if (factsIn.length > LIMITS.facts) return refuse(`The role package lists more than ${LIMITS.facts} facts.`)
  for (const [i, f] of factsIn.entries()) {
    const err = badText(f, `fact ${i + 1}`, LIMITS.fact, true)
    if (err) return refuse(err)
  }

  let interview = null
  if (raw.interview !== undefined) {
    if (!STAGES.includes(raw.interview?.stage)) return refuse(`The interview stage must be one of ${STAGES.join(', ')}.`)
    interview = { stage: raw.interview.stage }
    if (interview.stage === 'technical' && !skills.some((s) => s.required)) return refuse('A technical round needs at least one required skill to ask about.')
  }
  if (raw.localOnly !== undefined && typeof raw.localOnly !== 'boolean') return refuse('The role package\'s "localOnly" must be true or false.')

  const handoff = {
    v: HANDOFF_VERSION,
    source: raw.source?.trim() ?? '',
    role: { title: role.title.trim(), company: role.company?.trim() ?? '', summary: role.summary?.trim() ?? '', brief: role.brief?.trim() ?? '' },
    skills,
    facts: factsIn.map((f) => f.trim()),
    interview,
    localOnly: raw.localOnly ?? true,
  }
  if (!gapsOf(handoff).length && !interview) return refuse('The role package has nothing to practice: every skill is already evidenced and it names no interview round.')
  if (contextFor(handoff).length > CONTEXT_MAX) return refuse(`The role package's text adds up to more than ${CONTEXT_MAX.toLocaleString('en-US')} characters. Send fewer facts or a shorter summary.`)
  return { ok: true, handoff }
}

// base64url of the UTF-8 JSON, the same in the browser and in Node.
// The wire form leaves out empty optional fields, so a decoded package passes
// the same checks as the one that was sent.
export function encodeHandoff(h) {
  const role = Object.fromEntries(Object.entries(h.role).filter(([, v]) => v))
  const wire = { v: h.v, ...(h.source && { source: h.source }), role, skills: h.skills, facts: h.facts, ...(h.interview && { interview: h.interview }), localOnly: h.localOnly }
  const bytes = new TextEncoder().encode(JSON.stringify(wire))
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return HANDOFF_PREFIX + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export const isHandoffHash = (hash = '') => typeof hash === 'string' && hash.startsWith(HANDOFF_PREFIX)

export function decodeHandoff(hash) {
  if (!isHandoffHash(hash)) return refuse('No role package in this link.')
  const body = hash.slice(HANDOFF_PREFIX.length)
  if (body.length > MAX_HANDOFF) return refuse(`The role package in this link is longer than ${MAX_HANDOFF.toLocaleString('en-US')} characters.`)
  if (!body || !/^[A-Za-z0-9_-]+$/.test(body)) return refuse('The role package in this link is damaged.')
  let parsed
  try {
    const bin = atob(body.replace(/-/g, '+').replace(/_/g, '/'))
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))))
  } catch {
    return refuse('The role package in this link is damaged.')
  }
  return normalizeHandoff(parsed)
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'skill'
const concept = (id, name, type, summary) => ({ id, name, type, summary, quote: '', grounded: null, prereqs: [], pL: BKT.init, attempts: 0, review: null })
export const roleLabel = (h) => (h.role.company ? `${h.role.title} at ${h.role.company}` : h.role.title)
const uniqueIds = (names) => {
  const used = new Set()
  return names.map((n) => {
    let id = slug(n)
    while (used.has(id)) id += '-2'
    used.add(id)
    return id
  })
}

// The skills to practice: not yet evidenced, required ones first.
export const gapsOf = (h) => [...h.skills.filter((s) => !s.evidenced && s.required), ...h.skills.filter((s) => !s.evidenced && !s.required)]

export function contextFor(h) {
  const lines = [`Role: ${roleLabel(h)}`]
  if (h.role.summary) lines.push(`Role summary:\n${h.role.summary}`)
  if (h.skills.length) lines.push(`Skills the role asks for:\n${h.skills.map((s) => `- ${s.name} (${s.required ? 'required' : 'preferred'}; ${s.evidenced ? 'evidenced' : 'not yet evidenced'})`).join('\n')}`)
  if (h.facts.length) lines.push(`The candidate's verified facts (use only these as claims about the candidate):\n${h.facts.map((f) => `- ${f}`).join('\n')}`)
  if (h.role.brief) lines.push(`About the company:\n${h.role.brief}`)
  return lines.join('\n\n')
}

// Turn a validated package into Stepwise tracks: the gap climb (when there are
// gaps), then the interview climb (when a round is named). No model call: each
// step's exercise is made when the learner opens it.
export function buildPrep(h, { now = Date.now(), uuid = () => crypto.randomUUID() } = {}) {
  const ctx = contextFor(h)
  const handoff = { source: h.source, role: h.role.title, company: h.role.company }
  const tracks = []
  const gaps = gapsOf(h)
  if (gaps.length) {
    const ids = uniqueIds(gaps.map((s) => s.name))
    const concepts = gaps.map((s, i) => concept(ids[i], s.name, 'concept', `${s.required ? 'Required' : 'Preferred'} for ${roleLabel(h)} and not yet shown in your record. Get to where you can use it and explain it with an example.`))
    tracks.push({ id: uuid(), objective: `Close the skill gaps for ${roleLabel(h)}`, title: `Gaps for ${h.role.title}`, source: '', concepts, log: [], createdAt: now, context: ctx, handoff })
  }
  if (h.interview) {
    const { stage } = h.interview
    let concepts
    if (stage === 'technical') {
      const asked = h.skills.filter((s) => s.required)
      const ids = uniqueIds(asked.map((s) => `q-${s.name}`))
      concepts = asked.map((s, i) => concept(ids[i], `How would you use ${s.name} in this role?`, 'interview', `A technical question on ${s.name} for ${roleLabel(h)}: explain it out loud and tie it to something you have actually done.`))
    } else {
      concepts = seededPlan(stage, `${h.role.title} ${h.role.summary}`).concepts
    }
    tracks.push({ id: uuid(), objective: `${stage[0].toUpperCase()}${stage.slice(1)} interview for ${roleLabel(h)}`, title: `${h.role.title}: ${stage} round`, source: '', interview: stage, concepts, log: [], createdAt: now, context: ctx, handoff })
  }
  return tracks
}

// What the confirm window shows before anything is added.
export function describePrep(h, tracks) {
  const gap = tracks.find((t) => !t.interview)
  const interview = tracks.find((t) => t.interview)
  return {
    title: h.role.title,
    company: h.role.company,
    source: h.source,
    gaps: gap ? gap.concepts.map((c) => c.name) : [],
    stage: interview?.interview ?? null,
    questions: interview ? interview.concepts.length : 0,
  }
}
