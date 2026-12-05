import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import Composer from './components/Composer.jsx'
import FeedItem, { Avatar } from './components/FeedItem.jsx'
import { applyReadFont, applyTextSize } from './components/TypeMenu.jsx'
import HomeStart from './components/HomeStart.jsx'
import { withIngestResults } from './lib/ingestion.js'
import { addedTo, dropDuplicateGoals, isGoal, isReading, readingItem, remembered } from './lib/reading.js'
import { ProgressSheet } from './components/Progress.jsx'
import NowCard from './components/NowCard.jsx'
import { updateQuick } from './lib/reps.js'
import { STARTERS, isLinkStarter } from './lib/starters.js'
import { parseCommand } from './lib/commands.js'
import { DEMOS, demoTrack } from './lib/demos.js'
import Sidebar from './components/Sidebar.jsx'
import TopBar, { KeysSheet } from './components/TopBar.jsx'
import { HistoryIcon, MapIcon, ShareIcon } from './components/Icons.jsx'
import Workspace from './components/Workspace.jsx'
import { buildMap, loadBooks, mapText, saveBook } from './lib/book.js'
import { PENDING_KEY, copyClimb, fetchClimb, sendStat } from './lib/share.js'
import { makeExercise, verified } from './lib/exercise.js'
import { BKT, PASS, STUCK, isMastered, recordAttempt } from './lib/learner.js'
import { ACCESS_KEY, ask, stopAll } from './lib/llm.js'
import { mergePlan, validatePlan } from './lib/plan.js'
import { ENVIRONMENTS, envFor, nextReviewAt, nextStep } from './lib/planner.js'
import { adjustPrompt, planPrompt, readPastePrompt, system } from './lib/prompts.js'
import { URL_RE, readLink } from './lib/ingest.js'
import { MAX_LINKS, findUrls, isReadingList, pickArticles, readList } from './lib/readinglist.js'

// Links with a goal in words become a planned climb; links on their own are taken in, post by post.
const wantsGoal = (text, urls) => !isReadingList(text) && urls.reduce((t, u) => t.replace(u, ''), text).replace(/\s+/g, ' ').trim().split(' ').length >= 3
import { today } from './lib/daily.js'
import { INTERVIEW_NOTE, TECHNICAL_NOTE, asInterview, interviewFormat, isInterview, seededPlan } from './lib/interviews.js'
import { normalizeRoute, routePrompt, routeSystem } from './lib/router.js'
import { load, save } from './lib/storage.js'
import useAccount from './lib/useAccount.js'

// Screens most visits never open load on first use, keeping the first download small.
const later = (load) => { const C = lazy(load); return function Later(props) { return <Suspense fallback={null}><C {...props} /></Suspense> } }
const HistorySheet = later(() => import('./components/HistorySheet.jsx'))
const DemoVideo = later(() => import('./components/DemoVideo.jsx'))
const IngestFlow = later(() => import('./components/IngestFlow.jsx'))
const QuickReps = later(() => import('./components/QuickReps.jsx'))
const AccountScreen = later(() => import('./components/AccountScreen.jsx'))
const SettingsScreen = later(() => import('./components/Settings.jsx'))
const ShareDialog = later(() => import('./components/ShareDialog.jsx'))
const ClimbsSheet = later(() => import('./components/ClimbsPage.jsx'))
const Summit = later(() => import('./components/Summit.jsx'))

const SOURCE_MAX = 15_000
const PASTE_AS_SOURCE = 800
let seq = 0
const item = (kind, props) => ({ id: ++seq, kind, ...props })
const listJoin = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

export default function App() {
  const [data, setData] = useState(load)
  // The feed is the session's log, shown under History. The main screen only shows what came back since your last action.
  const [feed, setFeed] = useState([])
  const [since, setSince] = useState(0)
  const [adding, setAdding] = useState(false) // "+ New goal": the first-run screen again, with the ready-made climbs
  const mark = () => { setSince(seq); setAdding(false) }
  const [historyOpen, setHistoryOpen] = useState(false)
  const [progressOpen, setProgressOpen] = useState(false)
  const [ingesting, setIngesting] = useState(null) // { pages, at, trackId }: posts being taken in, one after another
  const [watching, setWatching] = useState(() => location.hash === '#demo')
  const closeVideo = useCallback(() => { setWatching(false); if (location.hash === '#demo') history.replaceState(null, '', location.pathname + location.search) }, [])
  const closeProgress = useCallback(() => setProgressOpen(false), [])
  const [climbsOpen, setClimbsOpen] = useState(false)
  const [summit, setSummit] = useState(null)
  const closeSummit = useCallback(() => setSummit(null), [])
  const closeClimbs = useCallback(() => setClimbsOpen(false), [])
  const [repsFor, setRepsFor] = useState(null) // track id while Quick reps is open
  const closeHistory = useCallback(() => setHistoryOpen(false), [])
  const [busy, setBusy] = useState('')
  const [source, setSource] = useState(null)
  const pending = useRef(null)
  const retry = useRef(null)
  const [activeId, setActiveId] = useState(data.tracks.find(isGoal)?.id ?? null)
  const [openWs, setOpenWs] = useState(null)
  const [sideOpen, setSideOpen] = useState(false)
  const [closing, setClosing] = useState(null)
  const retire = (id) => {
    setClosing(id)
    setTimeout(() => setClosing((c) => (c === id ? null : c)), 400)
  }
  const [barHidden, setBarHidden] = useState(() => localStorage.getItem('stepwise.barHidden') === '1')
  useEffect(() => localStorage.setItem('stepwise.barHidden', barHidden ? '1' : '0'), [barHidden])
  // A climb copied from the Climbs page reports once when you master all of it.
  useEffect(() => {
    const done = data.tracks.filter((t) => t.sharedId && !t.finishSent && t.concepts.length && t.concepts.every(isMastered))
    if (!done.length) return
    done.forEach((t) => sendStat(t.sharedId, 'finish'))
    changeTracks((ts) => ts.map((t) => (done.some((d) => d.id === t.id) ? { ...t, finishSent: true } : t)))
  }, [data.tracks])

  // Clear out copies of a goal left by earlier double taps (once, after data loads or syncs in).
  useEffect(() => {
    const kept = dropDuplicateGoals(data.tracks)
    if (kept.length !== data.tracks.length) changeTracks(() => kept)
  }, [data.tracks])

  useEffect(() => {
    if (!sideOpen) return
    const esc = (e) => e.key === 'Escape' && setSideOpen(false)
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [sideOpen])
  // Home: back to the main screen from anywhere, with every sheet and panel closed.
  // A workspace opens out of whatever was tapped to open it: remember where that was.
  useEffect(() => {
    const from = (e) => {
      const el = e.target.closest?.('.now-card, .climb-hero, .pg-step, .ready button, .step-list button, .feed .msg, .staircase')
      if (!el) return
      const r = el.getBoundingClientRect()
      document.documentElement.style.setProperty('--ws-from', `inset(${Math.max(0, r.top)}px ${Math.max(0, innerWidth - r.right)}px ${Math.max(0, innerHeight - r.bottom)}px ${Math.max(0, r.left)}px round 16px)`)
    }
    window.addEventListener('pointerdown', from, true)
    return () => window.removeEventListener('pointerdown', from, true)
  }, [])

  // Keyboard: single keys for the bar, off while typing or inside a workspace, reader or reps.
  const [keysOpen, setKeysOpen] = useState(false)
  useEffect(() => {
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return
      if (openWs || ingesting || repsFor || watching || authOpen || summit) return
      const k = e.key
      const act = {
        '\\': () => setBarHidden((h) => !h),
        g: () => setSideOpen((o) => !o),
        n: () => newObjective(),
        p: () => { if (progressOpen) setProgressOpen(false); else if (goals.length) { setSideOpen(false); setProgressOpen(true) } },
        c: () => { const open = !climbsOpen; closeSheets(); setClimbsOpen(open) },
        h: () => goHome(),
        ',': () => { if (settingsOpen) setSettingsOpen(false); else { setSideOpen(false); setSettingsOpen('top') } },
        d: () => setPrefs({ theme: dark ? 'light' : 'dark' }),
        '/': () => window.dispatchEvent(new CustomEvent('stepwise:compose', { detail: '/' })),
        '?': () => setKeysOpen((o) => !o),
      }[k.length === 1 ? k.toLowerCase() : k]
      if (!act) return
      e.preventDefault()
      act()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Anything chosen from the bar closes whatever sheet is open first; choosing the open one again closes it.
  const closeSheets = () => { setSideOpen(false); setSettingsOpen(false); setProgressOpen(false); setHistoryOpen(false); setKeysOpen(false); setAuthOpen(false); setClimbsOpen(false) }

  // Home: every sheet, panel and overlay closed, on the home screen (your goals to continue, then the ready-made climbs).
  const goHome = () => { setSideOpen(false); setOpenWs(null); setProgressOpen(false); setHistoryOpen(false); setSettingsOpen(false); setRepsFor(null); setIngesting(null); setWatching(false); setSince(seq); setAdding('home') }
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const [theme, setTheme] = useState(() => localStorage.getItem('stepwise.theme') ?? '')
  // The old "Liquid glass" look was retired with the redesign.
  useEffect(() => localStorage.removeItem('stepwise.look'), [])
  const dark = theme ? theme === 'dark' : systemDark
  const dataRef = useRef(data)
  const account = useAccount(data, dataRef, setData)
  const [authOpen, setAuthOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const closeSettings = useCallback(() => setSettingsOpen(false), [])
  const closeAuth = useCallback(() => setAuthOpen(false), [])
  const [sharing, setSharing] = useState(null)
  const closeShare = useCallback(() => setSharing(null), [])

  useEffect(() => {
    dataRef.current = data
    save(data)
  }, [data])
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e) => setSystemDark(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  // Colour, text size and reading font live in data.prefs, so they sync with the account.
  const setPrefs = useCallback((p) => {
    const next = { ...dataRef.current, prefs: { ...dataRef.current.prefs, ...p, at: Date.now() } }
    dataRef.current = next
    setData(next)
  }, [])
  useEffect(() => {
    const set = (e) => setPrefs(e.detail)
    window.addEventListener('stepwise:set-prefs', set)
    return () => window.removeEventListener('stepwise:set-prefs', set)
  }, [setPrefs])
  const prefs = data.prefs
  useEffect(() => {
    if (prefs?.theme !== undefined) setTheme(prefs.theme)
    applyTextSize(prefs?.size ?? null)
    applyReadFont(prefs?.font)
    try { localStorage.setItem('stepwise.prefs', JSON.stringify(prefs ?? {})) } catch { /* private mode */ }
    window.dispatchEvent(new CustomEvent('stepwise:prefs', { detail: prefs ?? {} }))
  }, [prefs])
  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme
    else delete document.documentElement.dataset.theme
    localStorage.setItem('stepwise.theme', theme)
  }, [theme])

  const push = (...items) => setFeed((f) => [...f, ...items])
  const say = (text, extra) => push(item('t', { text, ...extra }))
  const patch = (id, changes) => setFeed((f) => f.map((x) => (x.id === id ? { ...x, ...changes } : x)))
  const goalsNow = () => dataRef.current.tracks.filter(isGoal)

  function changeTracks(fn) {
    const before = dataRef.current
    const now = Date.now()
    const prev = new Map(before.tracks.map((t) => [t.id, t]))
    const after = fn(before.tracks).map((t) => (prev.get(t.id) === t ? t : { ...t, updatedAt: now }))
    const kept = new Set(after.map((t) => t.id))
    const removed = before.tracks.filter((t) => !kept.has(t.id)).map((t) => ({ id: t.id, at: now }))
    const next = { ...before, tracks: after, deleted: [...before.deleted, ...removed].slice(-500) }
    dataRef.current = next
    setData(next)
  }
  function needCode(again) {
    retry.current = again
    setFeed((f) => {
      const last = f[f.length - 1]
      return last?.kind === 'access' ? [...f.slice(0, -1), { ...last, done: false, wrong: true }] : [...f, item('access')]
    })
  }
  function unlock(id, code) {
    localStorage.setItem(ACCESS_KEY, code)
    patch(id, { done: true })
    const again = retry.current
    retry.current = null
    again?.()
  }
  const openExercise = () => [...feed].reverse().find((x) => x.kind === 'exercise' && !x.done)

  async function run(label, fn) {
    setBusy(label)
    try {
      await fn()
    } catch (e) {
      if (e.status === 401) needCode(() => run(label, fn))
      else say(e.message, { err: !e.stopped })
    }
    setBusy('')
  }

  // A long document: map it (cheap, once), plan from the map, keep the full text on this device.
  async function learnBook(objective, src) {
    await run('Mapping', async () => {
      const name = src.name || 'Your document'
      const map = await buildMap(name, src.text, ask, (f) => setBusy(`Mapping ${name}, ${Math.round(f * 100)}%`))
      setBusy('Planning')
      const source = mapText(name, map)
      const plan = await planFor(objective.replace(/\s+/g, ' ').trim(), source, '', null)
      const id = crypto.randomUUID()
      await saveBook(id, src.text)
      const track = { id, objective: objective.replace(/\s+/g, ' ').trim(), source, book: { title: name, chars: src.text.length, map }, ...plan, log: [], createdAt: Date.now() }
      changeTracks((ts) => [track, ...ts])
      setActiveId(track.id)
      push(item('plan', { trackId: track.id }))
      await start(track, nextStep(track.concepts, Date.now()))
    })
  }

  async function planFor(objective, text, context, interview) {
    const plan = validatePlan(await ask(system({ source: text, context }), planPrompt(objective, text, context) + (interview ? TECHNICAL_NOTE + INTERVIEW_NOTE : ''), { variant: 0 }), text)
    return interview ? asInterview(plan, interview === 'technical') : plan
  }

  async function learn(objective, src, context = '') {
    if (src?.long) return learnBook(objective, src)
    const text = (src?.text ?? '').slice(0, SOURCE_MAX)
    const have = !text && !context && sameGoal(objective)
    if (have) { setActiveId(have.id); setAdding(false); return say('You already have this goal, so I opened it.') }
    await run('Planning', async () => {
      objective = objective.replace(/\s+/g, ' ').trim()
      const interview = isInterview(objective) ? (interviewFormat(objective) ?? 'technical') : null
      const plan = interview && interview !== 'technical'
        ? seededPlan(interview, objective)
        : await planFor(objective, text, context, interview)
      const track = { id: crypto.randomUUID(), objective, source: text, ...(interview && { interview }), ...(context && { context }), ...(src?.pages && { pages: src.pages, map: src.map }), ...plan, log: [], createdAt: Date.now() }
      changeTracks((ts) => [track, ...ts])
      setActiveId(track.id)
      if (interview && !context) say('Your questions are ready. Add your resume with + and send /resume, and the feedback on each answer will check it against your real experience.')
      setSource(null)
      push(item('plan', { trackId: track.id }))
      await start(track, nextStep(track.concepts, Date.now()))
    })
  }

  // Full texts of long documents live on this device; load them so steps get their passages.
  useEffect(() => { loadBooks(data.tracks.filter((t) => t.book).map((t) => t.id)) }, [data.tracks.length]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const raw = localStorage.getItem(PENDING_KEY)
    if (!raw) return
    localStorage.removeItem(PENDING_KEY)
    let snap
    try { snap = JSON.parse(raw) } catch { return }
    startShared(snap)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Starts a copy of a shared or published climb, or opens the copy you already have.
  function startShared(snap) {
    const have = dataRef.current.tracks.find((t) => t.objective === snap.objective && t.title === snap.title)
    if (have) {
      setActiveId(have.id)
      return say(`You already have **${have.title}**.`)
    }
    const track = copyClimb(snap)
    if (track.sharedId) sendStat(track.sharedId, 'start')
    run('Thinking', async () => {
      changeTracks((ts) => [track, ...ts])
      setActiveId(track.id)
      push(item('plan', { trackId: track.id }))
      await start(track, nextStep(track.concepts, Date.now()))
    })
  }

  function startListed(id) {
    setClimbsOpen(false)
    run('Thinking', async () => startShared({ ...(await fetchClimb(id)), id }))
  }

  async function adjust(change) {
    const track = goalsNow().find((t) => t.id === activeId) ?? goalsNow()[0]
    if (!track) return learn(change, null)
    const open = openExercise()
    if (open) { retire(open.id); patch(open.id, { done: 'skipped' }) }
    await run('Reworking the climb', async () => {
      const format = track.interview || isInterview(track.objective) ? interviewFormat(change) : null
      let plan
      if (format === 'recruiter' || format === 'behavioral') plan = seededPlan(format, `${track.objective} ${change}`)
      else if (format === 'technical') plan = await planFor(track.objective, track.source, track.context, 'technical')
      else {
        plan = validatePlan(await ask(system(track), adjustPrompt(track, change) + (track.interview ? INTERVIEW_NOTE : '')), track.source)
        if (track.interview) plan = asInterview(plan, track.interview === 'technical')
      }
      const updated = { ...track, ...(format && { interview: format }), title: plan.title, concepts: mergePlan(track.concepts, plan.concepts) }
      const had = new Set(track.concepts.map((c) => c.id))
      const has = new Set(updated.concepts.map((c) => c.id))
      const diff = { added: updated.concepts.filter((c) => !had.has(c.id)).map((c) => c.name), removed: track.concepts.filter((c) => !has.has(c.id)).map((c) => c.name) }
      changeTracks((ts) => ts.map((t) => (t.id === track.id ? updated : t)))
      push(item('plan', { trackId: track.id, revised: true, diff }))
      await start(updated, nextStep(updated.concepts, Date.now()))
    })
  }

  function pickNext(focusId) {
    const now = Date.now()
    const tracks = goalsNow()
    const focused = tracks.find((t) => t.id === focusId)
    const order = focused ? [focused, ...tracks.filter((t) => t !== focused)] : tracks
    for (const t of order) {
      const s = nextStep(t.concepts, now)
      if (s?.mode === 'review') return { track: t, step: s }
    }
    for (const t of order) {
      const s = nextStep(t.concepts, now)
      if (s) return { track: t, step: s }
    }
    return null
  }

  // `replaces`: the workspace that stays open (showing a loading state) until this one is ready, then swaps in place.
  async function start(track, step, env = envFor(step.concept.type), replaces = null) {
    setBusy(`Building ${ENVIRONMENTS[env].label.toLowerCase()} for “${step.concept.name}”`)
    // A demo climb's first exercise for each step is hand-written, so it opens instantly with no model call.
    const seeded = track.seeded?.[step.concept.id]
    const exercise = seeded && env === envFor(step.concept.type) && !step.concept.attempts
      ? await verified(env, seeded)
      : await makeExercise(env, step.concept, track, step.mode)
    const it = item('exercise', { trackId: track.id, conceptId: step.concept.id, mode: step.mode, env, exercise, started: Date.now(), swap: Boolean(replaces) })
    push(it)
    if (replaces) patch(replaces.id, { done: replaces.why })
    setOpenWs(it.id)
  }

  async function next(focusId = activeId) {
    mark()
    const open = openExercise()
    if (open) { retire(open.id); patch(open.id, { done: 'skipped' }) }
    const pick = pickNext(focusId)
    if (!pick) {
      const all = goalsNow().flatMap((t) => t.concepts)
      const when = nextReviewAt(all)
      return say(all.length ? `Everything is mastered. Next review: ${fmtDate(when)}. Give me something new to learn.` : 'Give me something to learn first.')
    }
    setActiveId(pick.track.id)
    await run('Thinking', () => start(pick.track, pick.step))
  }

  async function switchEnv(env) {
    const open = openExercise()
    if (!open) return say('There’s no exercise open to switch.')
    const track = dataRef.current.tracks.find((t) => t.id === open.trackId)
    const concept = track.concepts.find((c) => c.id === open.conceptId)
    await run('Thinking', () => start(track, { concept, mode: open.mode }, env, { id: open.id, why: 'switched' }))
  }

  function finish(it, score, note = '') {
    const now = Date.now()
    const track = dataRef.current.tracks.find((t) => t.id === it.trackId)
    const before = track.concepts.find((c) => c.id === it.conceptId)
    const after = recordAttempt(before, score, now)
    const updated = {
      ...track,
      concepts: track.concepts.map((c) => (c.id === after.id ? after : c)),
      log: [...track.log, { conceptId: it.conceptId, env: it.env, defaultEnv: envFor(before.type), mode: it.mode, score, at: now, ms: now - it.started, ...(note && { note: String(note).slice(0, 400) }) }],
    }
    const summit = updated.concepts.every(isMastered) && !track.concepts.every(isMastered) && !track.summitAt
    if (summit) updated.summitAt = now
    const dayBefore = today(goalsNow(), now)
    changeTracks((ts) => ts.map((t) => (t.id === track.id ? updated : t)))
    if (summit) setSummit(updated.id)
    const dayAfter = today(goalsNow(), now)
    const dayDone = dayBefore.done < dayBefore.goal && dayAfter.done >= dayBefore.goal
    retire(it.id)
    patch(it.id, { done: 'finished', score })
    setOpenWs(null)
    mark()
    const unlocked = updated.concepts.filter((c) => !isMastered(c) && c.prereqs.includes(after.id) && c.prereqs.every((p) => isMastered(updated.concepts.find((x) => x.id === p))))
    const mastered = isMastered(after) && !isMastered(before)
    say(
      `**${score}/100** on ${before.name}.` +
        (mastered ? ` Review on ${fmtDate(after.review.due)}.` : '') +
        (score < PASS && after.misses < STUCK ? ' Another try next, from a new angle.' : '') +
        (after.misses >= STUCK ? ' Moving on for now; it comes back later.' : ''),
      {
        gain: { from: Math.round(before.pL * 100), to: Math.round(after.pL * 100) },
        badges: [
          ...(mastered ? [{ kind: 'mastered', text: `Mastered ${before.name}` }] : []),
          ...unlocked.map((c) => ({ kind: 'unlocked', text: `Unlocked ${c.name}` })),
          ...(dayDone ? [{ kind: 'mastered', text: `Today’s climb done. ${dayAfter.streak}-day streak` }] : []),
        ],
      },
    )
  }

  // Starts a climb over: every step back to the beginning, its history and reviews cleared.
  function reset(trackId) {
    changeTracks((ts) => ts.map((t) => (t.id === trackId ? { ...t, log: [], concepts: t.concepts.map((c) => ({ ...c, pL: BKT.init, attempts: 0, misses: 0, review: null })) } : t)))
    setFeed((f) => f.map((x) => (x.trackId === trackId && x.kind === 'exercise' && !x.done ? { ...x, done: 'skipped' } : x)))
    setOpenWs(null)
    say('Progress reset.')
  }

  function remove(trackId) {
    changeTracks((ts) => ts.filter((t) => t.id !== trackId))
    setFeed((f) => f.map((x) => (x.trackId === trackId && x.kind === 'exercise' && !x.done ? { ...x, done: 'skipped' } : x)))
    say('Deleted.')
  }

  async function readingList(urls, again) {
    let list
    setBusy(`Reading ${Math.min(urls.length, MAX_LINKS)} links`)
    try {
      list = await readList(urls)
    } catch (e) {
      setBusy('')
      if (e.status === 401) needCode(again)
      else say(e.message, { err: !e.stopped })
      return null
    }
    setBusy('')
    const read = list.pages.length
    const tried = read + list.failed.length
    say(
      `Read ${read} of ${tried} posts.` +
        (list.failed.length ? ` Couldn’t open: ${list.failed.join(', ')}.` : '') +
        (list.notArticles ? ` Skipped ${list.notArticles} link${list.notArticles > 1 ? 's' : ''} that aren’t articles (notebooks, social posts, videos, job listings, logins).` : '') +
        (list.skipped ? ` I read the first ${MAX_LINKS} articles; ${list.skipped} more are in your list. Send them separately to read those too.` : ''),
    )
    push(item('map', { map: list.map }))
    return list
  }

  // Open each link and take the posts in one after another in the reader.
  async function readPages(urls, again) {
    setBusy(`Reading ${Math.min(urls.length, MAX_LINKS)} link${urls.length > 1 ? 's' : ''}`)
    const { articles } = pickArticles(urls)
    const tried = (articles.length ? articles : urls).slice(0, MAX_LINKS)
    const got = await Promise.allSettled(tried.map((u) => readLink(u).then((pg) => ({ title: pg.title, url: u, text: pg.text.slice(0, SOURCE_MAX) }))))
    setBusy('')
    if (got.some((r) => r.status === 'rejected' && r.reason?.status === 401)) return needCode(again)
    const pages = got.flatMap((r) => (r.status === 'fulfilled' && r.value.text?.trim() ? [r.value] : []))
    const failed = tried.filter((_, k) => got[k].status === 'rejected')
    if (!pages.length) return say(`${tried.length > 1 ? 'None of those links' : 'That link'} could be opened. ${tried.length > 1 ? 'They' : 'It'} may need a login or block automated access.`, { err: true })
    if (failed.length || urls.length > tried.length) say(`Taking in ${pages.length} post${pages.length > 1 ? 's' : ''}.${failed.length ? ` Couldn’t open: ${failed.join(', ')}.` : ''}${urls.length > tried.length ? ` Skipped ${urls.length - tried.length} that aren’t articles or are past the first ${MAX_LINKS}.` : ''}`)
    return startIngest(pages)
  }

  // Slash commands say exactly what kind of input this is, so nothing is guessed.
  async function runCommand({ name, rest }, again) {
    const urls = findUrls(rest)
    const words = urls.reduce((t, u) => t.replace(u, ''), rest).replace(/\s+/g, ' ').trim()
    if (name === 'read') return urls.length ? readPages(urls, again) : say('Paste one or more links after /read.')
    if (name === 'climb') {
      if (!urls.length) return say('Paste the links after /climb, and say what you want to be able to do with them.')
      const list = await readingList(urls, again)
      if (!list) return
      if (words.split(' ').length >= 3) return learn(words, list)
      setSource(list)
      return say('What do you want to be able to do with these posts?')
    }
    if (name === 'goal') return rest ? learn(rest, source ?? null) : say('Say what you want to learn after /goal.')
    if (name === 'notes') {
      if (!rest && source) return say(`Got ${source.name} as your notes. What do you want to be able to do with it?`)
      if (!rest) return say('Paste your notes after /notes, or attach a file with + first.')
      setSource({ name: 'Your notes', text: rest.slice(0, SOURCE_MAX) })
      return say('Got your notes. What do you want to be able to do with them?')
    }
    if (name === 'reps') return activeId ? setRepsFor(activeId) : say('Start a goal first.')
    if (name === 'next') return activeId ? next() : say('Start a goal first.')
    if (name === 'progress') return setProgressOpen(true)
    if (name === 'resume') {
      const track = data.tracks.find((t) => t.id === activeId)
      const resume = rest.length > 200 ? { name: 'Your resume', text: rest } : source
      if (!track?.interview) return say('Open an interview climb first, then send /resume with your resume attached.')
      if (!resume) return say('Attach your resume with + (PDF, Word or text), then send /resume.')
      changeTracks((ts) => ts.map((t) => (t.id === track.id ? { ...t, context: resume.text.slice(0, SOURCE_MAX) } : t)))
      setSource(null)
      return say('Got your resume. The questions stay the same; the feedback on each answer now checks it against your real experience.')
    }
  }

  async function send(text, resent) {
    const again = () => send(text, true)
    if (!resent) mark()
    const cmd = parseCommand(text)
    if (cmd && ['reps', 'next', 'progress'].includes(cmd.name) && !cmd.rest) return runCommand(cmd, again)
    if (!resent) push(item('me', { text: text.length > 400 ? `${text.slice(0, 400)}… (${text.length.toLocaleString()} characters)` : text }))
    if (cmd) { pending.current = null; return runCommand(cmd, again) }
    const waiting = pending.current
    if (waiting) {
      pending.current = null
      const skip = /^\s*(go|skip|plan|continue|without|no)\b/i.test(text) && !source
      const more = [source?.text, skip ? '' : text].filter(Boolean).join('\n\n')
      return learn(waiting.objective, null, [waiting.context, more].filter(Boolean).join('\n\n').slice(0, SOURCE_MAX))
    }
    if (source && !source.pages && isReadingList(source.text)) {
      const list = await readingList(findUrls(source.text), again)
      if (!list) return
      setSource(null)
      return learn(text, list)
    }
    const urls = source ? [] : findUrls(text)
    if (urls.length >= 2 && !wantsGoal(text, urls)) return readPages(urls, again)
    if (urls.length >= 2) {
      const list = await readingList(urls, again)
      if (!list) return
      const rest = urls.reduce((t, u) => t.replace(u, ''), text).replace(/\s+/g, ' ').trim()
      if (!isReadingList(text) && rest.split(' ').length >= 3) return learn(rest, list)
      setSource(list)
      return say('What do you want to be able to do with these posts?')
    }
    const link = !source && findUrls(text).length === 1 && text.match(URL_RE)
    if (link) {
      let page
      setBusy('Reading the link')
      try {
        page = await readLink(link[0])
      } catch (e) {
        setBusy('')
        return e.status === 401 ? needCode(again) : say(e.message, { err: true })
      }
      setBusy('')
      const doc = { name: page.title, text: page.text.slice(0, SOURCE_MAX) }
      const rest = text.replace(link[0], '').trim()
      if (rest.split(/\s+/).length >= 3) return learn(rest, doc)
      // No goal given: the point is to take the post in, so walk through it idea by idea.
      return startIngest([{ title: page.title, url: link[0], text: page.text.slice(0, SOURCE_MAX) }])
    }
    if (!source && text.length > PASTE_AS_SOURCE) {
      let read
      setBusy('Reading')
      try {
        read = await ask(system(), readPastePrompt(text), { model: 'haiku' })
      } catch (e) {
        setBusy('')
        return e.status === 401 ? needCode(again) : say(e.message, { err: !e.stopped })
      }
      setBusy('')
      if (read.kind !== 'request' || !read.objective) {
        setSource({ name: 'Pasted text', text: text.slice(0, SOURCE_MAX) })
        return say('Got it, I’ll treat that as source material and teach only what it supports. What do you want to be able to do with it?')
      }
      const missing = (Array.isArray(read.missing) ? read.missing : []).filter((m) => typeof m === 'string' && m.trim()).slice(0, 5)
      if (missing.length) {
        pending.current = { objective: read.objective, context: text }
        return say(`Goal: **${read.objective}**\n\nYour message mentions ${listJoin(missing)}, but ${missing.length > 1 ? 'they aren’t' : 'it isn’t'} here. Paste or attach ${missing.length > 1 ? 'them' : 'it'} so the plan fits you, or say “go” to plan without.`)
      }
      return learn(read.objective, null, text)
    }

    if (source) return learn(text, source)

    let r
    setBusy('Thinking')
    try {
      const open = openExercise()
      const current = open && { ...open, concept: dataRef.current.tracks.find((t) => t.id === open.trackId).concepts.find((c) => c.id === open.conceptId) }
      const history = feed
        .filter((x) => (x.kind === 'me' || x.kind === 't') && x.text && !x.err)
        .slice(-8)
        .map((x) => ({ role: x.kind === 'me' ? 'user' : 'assistant', content: x.text.slice(0, 600) }))
      r = normalizeRoute(await ask(routeSystem(goalsNow(), current), routePrompt(text), { model: 'haiku' }, history), goalsNow())
    } catch (e) {
      setBusy('')
      return e.status === 401 ? needCode(again) : say(e.message, { err: !e.stopped })
    }
    setBusy('')
    if (r.say || r.suggest.length) say(r.say, { suggest: r.suggest })
    if (r.action === 'learn') return learn(r.topic || text, null)
    if (r.action === 'adjust') return adjust(r.topic || text)
    if (r.action === 'next' || r.action === 'skip') return next()
    if (r.action === 'focus') return next(r.trackId ?? activeId)
    if (r.action === 'switch' && r.env) return switchEnv(r.env)
    if (r.action === 'progress') return setProgressOpen(true)
    if (r.action === 'delete' && r.trackId) return push(item('confirmDelete', { trackId: r.trackId }))
  }

  async function practice(track, concept) {
    setSideOpen(false)
    setActiveId(track.id)
    mark()
    const open = openExercise()
    const step = { concept, mode: isMastered(concept) ? 'review' : 'learn' }
    // From inside a workspace, the new step replaces it in place; from the main screen, it opens fresh.
    if (open && openWs === open.id) return run('Thinking', () => start(track, step, undefined, { id: open.id, why: 'skipped' }))
    if (open) { retire(open.id); patch(open.id, { done: 'skipped' }) }
    await run('Thinking', () => start(track, step))
  }

  // One goal per objective: asking again (a starter, a typed goal, a double tap) opens the one you have.
  const norm = (s = '') => s.toLowerCase().replace(/\s+/g, ' ').trim()
  const sameGoal = (objective) => dataRef.current.tracks.find((t) => isGoal(t) && norm(t.objective) === norm(objective))
  function startStarter(s) {
    mark()
    const have = sameGoal(s)
    if (have) { setActiveId(have.id); setAdding(false); return }
    if (DEMOS[s]) {
      const track = demoTrack(s)
      return run('Thinking', async () => {
        changeTracks((ts) => [track, ...ts])
        setActiveId(track.id)
        push(item('plan', { trackId: track.id }))
        await start(track, nextStep(track.concepts, Date.now()))
      })
    }
    if (isLinkStarter(s)) return send(s)
    push(item('me', { text: s }))
    learn(s)
  }

  // A finished set of quick reps nudges mastery (a tap is weaker evidence than a worked answer),
  // brings a missed mastered concept back for review, and counts toward today.
  // Reading and goals are kept apart. Every post you open is filed under Reading as soon as its
  // ideas are found. It becomes practice only if you choose: Remember it (a guess-first pass that
  // turns it into its own climb, saved as you go) or Add to a goal (its ideas join that climb).
  const ingestRun = useRef(null)
  function startIngest(pages) {
    ingestRun.current = { ids: [], read: 0, remembered: 0, added: 0 }
    setIngesting({ pages, at: 0 })
  }
  function openReading(item) {
    setSideOpen(false)
    ingestRun.current = { ids: [item.id], read: 0, remembered: 0, added: 0 }
    setIngesting({ pages: [{ title: item.title, url: item.reading.url, text: item.source, saved: item.reading }], at: 0 })
  }
  const ingestId = () => ingestRun.current?.ids[ingesting?.at]
  function ingestReady(post) {
    const run = ingestRun.current
    if (run.ids[ingesting.at]) return
    const item = readingItem(post)
    run.ids[ingesting.at] = item.id
    run.read += 1
    changeTracks((ts) => [item, ...ts])
  }
  function saveGlosses(ideas, glosses) {
    const id = ingestId()
    changeTracks((ts) => ts.map((t) => (t.id === id && t.reading ? { ...t, reading: { ...t.reading, ideas, glosses } } : t)))
  }
  function rememberPost() {
    const id = ingestId()
    const item = dataRef.current.tracks.find((t) => t.id === id)
    if (!item || !isReading(item)) return
    changeTracks((ts) => ts.map((t) => (t.id === id ? remembered(t) : t)))
    setActiveId(id)
    ingestRun.current.remembered += 1
  }
  function addToGoal(goalId) {
    const item = dataRef.current.tracks.find((t) => t.id === ingestId())
    const goal = dataRef.current.tracks.find((t) => t.id === goalId)
    if (!item || !goal || !isReading(item)) return null
    const out = addedTo(goal, item)
    changeTracks((ts) => ts.map((t) => (t.id === goal.id ? out.goal : t.id === item.id ? out.item : t)))
    ingestRun.current.added += 1
    return goal.title
  }
  function ingestProgress(ideas, results) {
    const id = ingestId()
    changeTracks((ts) => ts.map((t) => (t.id === id && isGoal(t) ? withIngestResults(t, ideas, results) : t)))
  }
  function ingestDone(done) {
    const id = ingestId()
    const score = Math.round((done.results.filter((r) => r?.recalled).length / done.ideas.length) * 100)
    changeTracks((ts) => ts.map((t) => (t.id === id && isGoal(t) ? { ...t, log: [...t.log, { conceptId: t.concepts[0].id, env: 'ingest', defaultEnv: 'ingest', mode: 'ingest', score, at: Date.now(), ms: 0 }] } : t)))
  }
  function closeIngest(reason) {
    const run = ingestRun.current
    const { pages, at } = ingesting
    if (reason === 'next' && at + 1 < pages.length) return setIngesting({ ...ingesting, at: at + 1 })
    setIngesting(null)
    if (!run?.read && !run?.remembered && !run?.added) return
    const parts = [run.read && `${run.read} post${run.read > 1 ? 's' : ''} filed under Reading`, run.remembered && `${run.remembered} turned into a climb`, run.added && `${run.added} added to a goal`].filter(Boolean)
    say(`${parts.join(', ')}.`.replace(/^./, (c) => c.toUpperCase()))
  }

  function finishReps(trackId, results) {
    const now = Date.now()
    changeTracks((ts) => ts.map((t) => {
      if (t.id !== trackId) return t
      const byConcept = new Map()
      for (const r of results) byConcept.set(r.concept, [...(byConcept.get(r.concept) ?? []), r])
      const concepts = t.concepts.map((c) => {
        const rs = byConcept.get(c.id)
        if (!rs) return c
        const pL = rs.reduce((p, r) => updateQuick(p, r.correct), c.pL)
        const missed = rs.some((r) => !r.correct)
        return { ...c, pL, review: missed && c.review ? { ...c.review, due: now } : c.review }
      })
      const log = [...byConcept].map(([conceptId, rs]) => ({ conceptId, env: 'reps', defaultEnv: 'reps', mode: 'reps', score: Math.round((rs.filter((r) => r.correct).length / rs.length) * 100), at: now, ms: 0 }))
      return { ...t, concepts, log: [...t.log, ...log] }
    }))
  }

  function newObjective() {
    setSideOpen(false)
    mark()
    setAdding('home')
    setTimeout(() => document.querySelector('.composer textarea')?.focus())
  }

  // URLs: every screen has its own, so it can be linked, refreshed and reached with Back.
  // /goal/:id, /goal/:id/step/:conceptId, /goal/:id/reps, /read/:id, /new, /progress, /history, /settings.
  const openEx = openWs ? feed.find((x) => x.id === openWs) : null
  const readId = ingesting ? ingestId() : null
  const path = settingsOpen ? '/settings'
    : historyOpen ? '/history'
      : ingesting ? (readId ? `/read/${readId}` : '/read')
        : repsFor ? `/goal/${repsFor}/reps`
          : openEx ? `/goal/${openEx.trackId}/step/${encodeURIComponent(openEx.conceptId)}`
            : progressOpen ? '/progress'
              : climbsOpen ? '/climbs'
              : adding ? '/home'
                : activeId && data.tracks.some((t) => t.id === activeId) ? `/goal/${activeId}` : '/'
  const routing = useRef(location.pathname) // the URL being opened; the address isn't rewritten until the screen gets there
  useEffect(() => {
    if (routing.current) {
      if (routing.current !== path) return
      routing.current = null
    }
    const here = location.pathname
    if (here === path) return
    const quiet = (here === '/read' && path.startsWith('/read/')) || (here === '/' && path.startsWith('/goal/') && !feed.length)
    history[quiet ? 'replaceState' : 'pushState'](null, '', path + location.hash)
  }, [path]) // eslint-disable-line react-hooks/exhaustive-deps
  async function go(p) {
    routing.current = p
    const [top, id, sub, rest] = p.split('/').filter(Boolean).map(decodeURIComponent)
    const tracks = dataRef.current.tracks
    setSettingsOpen(top === 'settings' ? (settingsOpen || true) : false)
    setHistoryOpen(top === 'history')
    setProgressOpen(top === 'progress')
    setClimbsOpen(top === 'climbs')
    setAdding(top === 'new' || top === 'home' ? 'home' : false) // /new was the old address of home
    if (top !== 'read' && ingesting) setIngesting(null)
    if (!(top === 'goal' && sub === 'reps')) setRepsFor(null)
    if (!(top === 'goal' && sub === 'step')) setOpenWs(null)
    const track = tracks.find((t) => t.id === id)
    try {
      if (top === 'read' && track) {
        if (isReading(track)) openReading(track)
        else setActiveId(track.id)
      }
      if (top === 'goal' && track && isGoal(track)) {
        setActiveId(track.id)
        if (sub === 'reps') setRepsFor(track.id)
        if (sub === 'step') {
          const concept = track.concepts.find((c) => c.id === rest)
          const live = feed.find((x) => x.kind === 'exercise' && !x.done && x.trackId === track.id && x.conceptId === rest)
          if (live) setOpenWs(live.id)
          else if (concept) await practice(track, concept)
        }
      }
    } finally {
      setTimeout(() => { if (routing.current === p) routing.current = null }, 300) // a link that leads nowhere lets go
    }
  }
  const goRef = useRef(go)
  goRef.current = go
  const booted = useRef(false)
  useEffect(() => {
    if (!booted.current) { booted.current = true; if (location.pathname !== '/') goRef.current(location.pathname); else routing.current = null }
    const back = () => goRef.current(location.pathname)
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])

  const actions = { newObjective, progress: () => setProgressOpen(true), next, switchEnv, finish, remove, reset, changeTracks, push, say, openWorkspace: (id) => { setHistoryOpen(false); setOpenWs(id) }, account, signIn: () => setAuthOpen(true), openSettings: (focus) => setSettingsOpen(focus), unlock }
  const goals = data.tracks.filter(isGoal)
  const readings = data.tracks.filter((t) => t.reading) // every post you opened, including ones you turned into climbs
  const active = goals.find((t) => t.id === activeId)
  const hero = (!goals.length || adding) && !busy && !feed.some((x) => x.id > since && x.kind !== 'me')
  // All three ready-made climbs always show; one you've started says Continue and opens your climb.
  const startedAs = Object.fromEntries(STARTERS.flatMap((s) => { const t = goals.find((g) => g.objective.trim().toLowerCase() === s.toLowerCase()); return t ? [[s, t.id]] : [] }))
  const starters = STARTERS
  const open = openExercise()
  const openStep = open && (() => {
    const t = data.tracks.find((x) => x.id === open.trackId)
    const c = t?.concepts.find((x) => x.id === open.conceptId)
    return c && { env: open.env, concept: c, mode: open.mode, track: t, id: open.id }
  })()
  const picked = !openStep && goals.length ? pickNext(activeId) : null
  const pick = picked && { ...picked, env: envFor(picked.step.concept.type) }
  const notice = feed.filter((x) => x.id > since && x.kind !== 'exercise' && !x.asked)
  const echo = notice.findLast((x) => x.kind === 'me')

  const composer = (
    <Composer
      busy={Boolean(busy)}
      source={source}
      setSource={setSource}
      onSend={send}
      onStarter={startStarter}
      onCancel={adding ? () => setAdding(false) : null}
      starters={[]}
      placeholder={hero ? (innerWidth < 600 ? 'Name a goal or paste a link' : 'Name a goal, or paste a link to a blog post') : undefined}
      cancelButton={false}
      hasTracks={goals.length > 0}
      sourceMax={SOURCE_MAX}
      centered={hero}
    />
  )

  return (
    <div className={`app bar-app${barHidden ? ' bar-hidden' : ''}`}>
      {settingsOpen && (
        <SettingsScreen
          data={data}
          changeTracks={changeTracks}
          account={account}
          theme={theme}
          setTheme={(v) => setPrefs({ theme: v })}
          focus={settingsOpen}
          onSignIn={(mode) => setAuthOpen(mode)}
          onClose={closeSettings}
        />
      )}
      {authOpen && <AccountScreen account={account} mode={authOpen === true ? 'login' : authOpen} onClose={closeAuth} />}
      {sharing && <ShareDialog track={sharing} onClose={closeShare} />}
      {repsFor && data.tracks.some((t) => t.id === repsFor) && (
        <QuickReps track={data.tracks.find((t) => t.id === repsFor)} onClose={() => setRepsFor(null)} onDone={(results) => finishReps(repsFor, results)} />
      )}
      {watching && <DemoVideo onClose={closeVideo} />}
      {ingesting && <IngestFlow key={ingesting.at} page={ingesting.pages[ingesting.at]} goals={goals} onRemember={rememberPost} onAdd={addToGoal} label={ingesting.pages.length > 1 ? `Post ${ingesting.at + 1} of ${ingesting.pages.length}` : ''} more={ingesting.at + 1 < ingesting.pages.length} onReady={ingestReady} onGlosses={saveGlosses} onProgress={ingestProgress} onDone={ingestDone} onClose={closeIngest} />}
      {summit && data.tracks.find((t) => t.id === summit) && <Summit track={data.tracks.find((t) => t.id === summit)} onClose={closeSummit} onNext={() => { setSummit(null); closeSheets(); setClimbsOpen(true) }} onShare={() => { const t = data.tracks.find((x) => x.id === summit); setSummit(null); setSharing(t) }} />}
      {climbsOpen && <ClimbsSheet started={startedAs} mine={Object.fromEntries(goals.filter((t) => t.sharedId).map((t) => [t.sharedId, t.id]))} busy={Boolean(busy)} onClose={closeClimbs} onFeatured={(s) => { setClimbsOpen(false); startStarter(s) }} onLearner={startListed} onContinue={(id) => { setClimbsOpen(false); setActiveId(id); setAdding(false) }} />}
      {progressOpen && <ProgressSheet tracks={goals} activeId={activeId} actions={actions} busy={Boolean(busy)} onClose={closeProgress} onPick={practice} />}
      {historyOpen && <HistorySheet feed={feed} data={data} actions={actions} busy={Boolean(busy)} openWs={openWs} onClose={closeHistory} />}
      {keysOpen && <KeysSheet onClose={() => setKeysOpen(false)} />}
      <TopBar
        hidden={barHidden}
        setHidden={setBarHidden}
        onHome={goHome}
        onNew={() => { closeSheets(); newObjective() }}
        onGoals={() => { const open = !sideOpen; closeSheets(); setSideOpen(open) }}
        goalsOpen={sideOpen}
        onProgress={() => { const open = !progressOpen; closeSheets(); setProgressOpen(open) }}
        onWatch={() => { closeSheets(); setWatching(true) }}
        onClimbs={() => { const open = !climbsOpen; closeSheets(); setClimbsOpen(open) }}
        onToggleTheme={() => setPrefs({ theme: dark ? 'light' : 'dark' })}
        dark={dark}
        onSettings={() => { const open = !settingsOpen; closeSheets(); setSettingsOpen(open && 'top') }}
        day={today(goals, Date.now())}
        hasGoals={goals.length > 0}
      />
      <Sidebar
        tracks={goals}
        readings={readings}
        onOpenReading={openReading}
        onRemoveReading={(id) => changeTracks((ts) => ts.filter((t) => t.id !== id))}
        activeId={activeId}
        setActiveId={(id) => { setActiveId(id); setAdding(false); setSideOpen(false) }}
        open={sideOpen}
        onClose={() => setSideOpen(false)}
        account={account}
        onAccount={() => { setSideOpen(false); account.username ? setSettingsOpen('top') : setAuthOpen(true) }}
        day={today(goals, Date.now())}
      />
      <div className="main">
        {hero ? (
          <>
            <div className="hero">
              <h1>{goals.length ? 'What do you want to learn next?' : 'What do you want to learn?'}</h1>
            </div>
            <HomeStart goals={goals} starters={starters} started={startedAs} busy={Boolean(busy)} onStarter={startStarter} onContinue={(id) => { setActiveId(id); setAdding(false) }} onWatch={() => setWatching(true)} />
            {composer}
          </>
        ) : (
          <>
            <header className="main-head">
              <div>
                {active && (
                  <>
                    <h1>{active.title}</h1>
                  </>
                )}
              </div>
              <div className="head-actions">
                {active?.map && <button className="btn ghost sm" onClick={() => { mark(); push(item('map', { map: active.map })) }}><MapIcon /> Reading map</button>}
                {active && <button className="btn ghost sm" onClick={() => setSharing(active)}><ShareIcon /> Share</button>}
                <button className="btn ghost sm history-btn" onClick={() => setHistoryOpen(true)} title="Everything from this session"><HistoryIcon /> History</button>
              </div>
            </header>
            <div className="wrap now">
              {(notice.some((x) => x.kind !== 'me') || busy) && (
                <div className="feed notice" aria-live="polite">
                  {echo && <p className="echo">{echo.text}</p>}
                  {notice.filter((x) => x.kind !== 'me').map((it) => (
                    <FeedItem key={it.id} it={it} data={data} actions={actions} busy={Boolean(busy)} openWs={openWs} />
                  ))}
                  {busy && (
                    <div className="working" role="status">
                      <span className="build" aria-hidden="true"><i /><i /><i /><i /><i /></span>
                      <span className="working-label">{busy}</span>
                      <button className="working-stop" onClick={stopAll}>Stop</button>
                    </div>
                  )}
                </div>
              )}
              {goals.length > 0 && !busy && (
                <NowCard
                  open={openStep}
                  pick={pick}
                  track={active}
                  nextReview={nextReviewAt(goals.flatMap((t) => t.concepts))}
                  busy={Boolean(busy)}
                  onResume={() => setOpenWs(openStep.id)}
                  onStart={() => next(pick.track.id)}
                  onSkip={() => next()}
                  onPick={practice}
                  onReps={(t) => setRepsFor(t.id)}
                />
              )}
            </div>
            {composer}
          </>
        )}
      </div>
      {feed.filter((x) => x.kind === 'exercise' && (!x.done || x.id === closing) && data.tracks.find((t) => t.id === x.trackId)?.concepts.some((c) => c.id === x.conceptId)).map((x) => (
        <Workspace
          key={x.id}
          it={x}
          track={data.tracks.find((t) => t.id === x.trackId)}
          open={openWs === x.id}
          busy={Boolean(busy)}
          onClose={() => setOpenWs(null)}
          onSwitch={switchEnv}
          onPickStep={(c) => practice(data.tracks.find((t) => t.id === x.trackId), c)}
          onAsked={(q, ans) => setFeed((f) => [...f, item('me', { text: q, asked: true }), item('t', { text: ans, asked: true })])}
          onDone={(score, note) => finish(x, score, note)}
        />
      ))}
    </div>
  )
}
