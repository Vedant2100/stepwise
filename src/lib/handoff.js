// Role handoff: another app (an application tracker, a placement portal)
// hands Stepwise one role it is helping someone apply for. Stepwise turns it
// into two climbs: one that closes the skill gaps, required skills first, and
// one that practices the interview round.
//
// The package travels in the link's fragment (#prep=...), which browsers never
// send to a server. By default it is meant for Stepwise running on the
// learner's own computer (npx getstepwise), so the hosted site refuses it
// unless the sender sets localOnly to false. The format is in docs/handoff.md.

import { seededPlan } from './interviews.js'
import { BKT } from './learner.js'

export const HANDOFF_PREFIX = '#prep='
export const HANDOFF_VERSION = 1
export const MAX_HANDOFF = 60_000 // characters of encoded package

const STAGES = ['recruiter', 'behavioral', 'technical']
const MAX_SKILLS = 40
const MAX_FACTS = 60
const CONTEXT_MAX = 15_000

const text = (s, max) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const longText = (s, max) => (typeof s === 'string' ? s.trim().slice(0, max) : '')

// Validate and trim a package. Returns { ok, handoff } or { ok: false, error }.
export function normalizeHandoff(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'This is not a role package.' }
  if (raw.v !== HANDOFF_VERSION) return { ok: false, error: `Unsupported role package version (expected ${HANDOFF_VERSION}).` }
  const title = text(raw.role?.title, 200)
  if (!title) return { ok: false, error: 'The role package has no role title.' }
  const seen = new Set()
  const skills = (Array.isArray(raw.skills) ? raw.skills : [])
    .map((s) => ({ name: text(s?.name, 120), required: s?.required !== false, evidenced: s?.evidenced === true }))
    .filter((s) => s.name && !seen.has(s.name.toLowerCase()) && seen.add(s.name.toLowerCase()))
    .slice(0, MAX_SKILLS)
  const facts = (Array.isArray(raw.facts) ? raw.facts : []).map((f) => text(f, 500)).filter(Boolean).slice(0, MAX_FACTS)
  const stage = STAGES.includes(raw.interview?.stage) ? raw.interview.stage : null
  return {
    ok: true,
    handoff: {
      v: HANDOFF_VERSION,
      source: text(raw.source, 60),
      role: { title, company: text(raw.role?.company, 120), summary: longText(raw.role?.summary, 6000), brief: longText(raw.role?.brief, 3000) },
      skills,
      facts,
      interview: stage ? { stage } : null,
      localOnly: raw.localOnly !== false,
    },
  }
}

// base64url of the UTF-8 JSON, the same in the browser and in Node.
export function encodeHandoff(handoff) {
  const bytes = new TextEncoder().encode(JSON.stringify(handoff))
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return HANDOFF_PREFIX + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export const isHandoffHash = (hash = '') => typeof hash === 'string' && hash.startsWith(HANDOFF_PREFIX)

export function decodeHandoff(hash) {
  if (!isHandoffHash(hash)) return { ok: false, error: 'No role package in this link.' }
  const body = hash.slice(HANDOFF_PREFIX.length)
  if (!body || body.length > MAX_HANDOFF || !/^[A-Za-z0-9_-]+$/.test(body)) return { ok: false, error: 'The role package in this link is damaged or too large.' }
  try {
    const bin = atob(body.replace(/-/g, '+').replace(/_/g, '/'))
    const json = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
    return normalizeHandoff(JSON.parse(json))
  } catch {
    return { ok: false, error: 'The role package in this link is damaged or too large.' }
  }
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'skill'
const concept = (id, name, type, summary) => ({ id, name, type, summary, quote: '', grounded: null, prereqs: [], pL: BKT.init, attempts: 0, review: null })
const at = (h) => (h.role.company ? `${h.role.title} at ${h.role.company}` : h.role.title)

// The skills to practice: not yet evidenced, required ones first.
export const gapsOf = (h) => [...h.skills.filter((s) => !s.evidenced && s.required), ...h.skills.filter((s) => !s.evidenced && !s.required)]

export function contextFor(h) {
  const lines = [`Role: ${at(h)}`]
  if (h.role.summary) lines.push(`Role summary:\n${h.role.summary}`)
  if (h.skills.length) lines.push(`Skills the role asks for:\n${h.skills.map((s) => `- ${s.name} (${s.required ? 'required' : 'preferred'}; ${s.evidenced ? 'evidenced' : 'not yet evidenced'})`).join('\n')}`)
  if (h.facts.length) lines.push(`The candidate's verified facts (use only these as claims about the candidate):\n${h.facts.map((f) => `- ${f}`).join('\n')}`)
  if (h.role.brief) lines.push(`About the company:\n${h.role.brief}`)
  return lines.join('\n\n').slice(0, CONTEXT_MAX)
}

// Turn a normalized package into Stepwise tracks (gap climb first, then the
// interview climb). No model call: the steps are planned from the package,
// and each step's exercise is made when the learner opens it.
export function buildPrep(h, { now = Date.now(), uuid = () => crypto.randomUUID() } = {}) {
  const tracks = []
  const gaps = gapsOf(h)
  const ctx = contextFor(h)
  const handoff = { source: h.source, role: h.role.title, company: h.role.company }
  if (gaps.length) {
    const ids = new Set()
    const concepts = gaps.map((s) => {
      let id = slug(s.name)
      while (ids.has(id)) id += '-2'
      ids.add(id)
      return concept(id, s.name, 'concept', `${s.required ? 'Required' : 'Preferred'} for ${at(h)} and not yet shown in your record. Get to where you can use it and explain it with an example.`)
    })
    tracks.push({ id: uuid(), objective: `Close the skill gaps for ${at(h)}`, title: `Gaps for ${h.role.title}`, source: '', concepts, log: [], createdAt: now, context: ctx, handoff })
  }
  const stage = h.interview?.stage ?? 'recruiter'
  let concepts
  if (stage === 'technical') {
    const required = h.skills.filter((s) => s.required).slice(0, 12)
    const asked = required.length ? required : gaps.slice(0, 12)
    concepts = asked.map((s, i) => concept(`q-${i + 1}-${slug(s.name)}`, `How would you use ${s.name} in this role?`, 'interview', `A technical question on ${s.name} for ${at(h)}: explain it out loud and tie it to something you have actually done.`))
    if (!concepts.length) concepts = seededPlan('behavioral').concepts
  } else {
    concepts = seededPlan(stage, `${h.role.title} ${h.role.summary}`).concepts
  }
  tracks.push({ id: uuid(), objective: `${stage[0].toUpperCase()}${stage.slice(1)} interview for ${at(h)}`, title: `${h.role.title}: ${stage} round`, source: '', interview: stage, concepts, log: [], createdAt: now, context: ctx, handoff })
  return tracks
}

// What the confirm card says before anything is added.
export function describePrep(h, tracks) {
  const gap = tracks.find((t) => !t.interview)
  const interview = tracks.find((t) => t.interview)
  return {
    role: at(h),
    source: h.source,
    gaps: gap ? gap.concepts.length : 0,
    stage: interview?.interview ?? null,
    questions: interview ? interview.concepts.length : 0,
  }
}
