import { Suspense, cloneElement, lazy, useCallback, useEffect, useRef, useState } from 'react'
import Composer from './components/Composer.jsx'
import FeedItem, { Avatar } from './components/FeedItem.jsx'
import { applyReadFont, applyTextSize } from './components/TypeMenu.jsx'
import HomeStart from './components/HomeStart.jsx'
import { withIngestResults } from './lib/ingestion.js'
import { mergeSession } from './lib/sync.js'
import { dueChecks, isMany, postsLabel, syncLearning } from './lib/many.js'
import { READING_TEXT_MAX, addedTo, dropDuplicateGoals, filledIn, findPost, isGoal, isReading, isTaken, isStuck, isUnread, linkTitle, postKey, processingFailed, removeReading, readingItem, remembered, stuckOn, takenInto, unreadItem } from './lib/reading.js'
import { keepSource, wholeSource } from './lib/sources.js'
import NowCard from './components/NowCard.jsx'
import { ShareIcon, PlayFill, LinkIcon } from './components/Icons.jsx'
import { updateQuick } from './lib/reps.js'
import { STARTERS, STARTER_LABELS, isLinkStarter } from './lib/starters.js'
import { FEATURED } from './lib/featured.js'
import { GRANDS, grandTracks, isGrandStarter } from './lib/grands.js'
import { parseCommand } from './lib/commands.js'
import { DEMOS, demoTrack } from './lib/demos.js'
import { refreshTrack, refreshable, shippedClimb } from './lib/refresh.js'
import Sidebar from './components/Sidebar.jsx'
import TopBar, { KeysSheet } from './components/TopBar.jsx'
import { usePhone } from './lib/usePhone.js'
import Workspace from './components/Workspace.jsx'
import { buildMap, loadBooks, mapText, saveBook } from './lib/book.js'
import { PENDING_KEY, copyClimb, fetchClimb, sendStat } from './lib/share.js'
import { fromSolution, makeExercise, verified } from './lib/exercise.js'
import { BKT, PASS, STUCK, isMastered, recordAttempt } from './lib/learner.js'
import { ACCESS_KEY, ask, stopAll } from './lib/llm.js'
import { mergePlan, validatePlan } from './lib/plan.js'
import { ENVIRONMENTS, envForConcept, nextReviewAt, nextStep } from './lib/planner.js'
import { adjustPrompt, planPrompt, readPastePrompt, system } from './lib/prompts.js'
import { REPO_RE, URL_RE, fetchTitle, packExercise, readCaptured, readLink, readRepo } from './lib/ingest.js'
import { awaitCapture, captureLink, incomingLink, isCaptureHash } from './lib/capture.js'
import { buildPrep, decodeHandoff, describePrep, isHandoffHash } from './lib/handoff.js'
import PrepSheet from './components/PrepSheet.jsx'
import { chatgptStatus } from './lib/chatgpt.js'
import { MAX_LINKS, findUrls, isReadingList, notesFrom, pickArticles, readList } from './lib/readinglist.js'

import { INTERVIEW_NOTE, TECHNICAL_NOTE, asInterview, interviewFormat, isInterview, seededPlan, seededRound } from './lib/interviews.js'
import { normalizeRoute, routePrompt, routeSystem } from './lib/router.js'
import { load, save } from './lib/storage.js'
import useAccount from './lib/useAccount.js'
import Md from './components/Md.jsx'
// The one-minute tour is a few lines, so it ships with the page: tapping Watch shows its sheet on the next frame, never a gap.
import DemoVideo from './components/DemoVideo.jsx'
import { plain } from './lib/plain.js'
import { sectionsOf, sourceLink } from './lib/sections.js'

const later = (load) => { const C = lazy(load); return function Later(props) { return <Suspense fallback={null}><C {...props} /></Suspense> } }
// A panel shows its empty sheet at once while its code arrives, so a tap is never answered by nothing.
const SHEET = <div className="auth settings" aria-hidden="true"><div className="auth-card settings-card" /></div>
const laterSheet = (load) => { const C = lazy(load); return function Later(props) { return <Suspense fallback={SHEET}><C {...props} /></Suspense> } }
const HistorySheet = laterSheet(() => import('./components/HistorySheet.jsx'))
const MultiIngest = later(() => import('./components/MultiIngest.jsx'))
const IngestFlow = later(() => import('./components/IngestFlow.jsx'))
const QuickReps = later(() => import('./components/QuickReps.jsx'))
const AccountScreen = later(() => import('./components/AccountScreen.jsx'))
const loadSettings = () => import('./components/Settings.jsx')
const SettingsScreen = laterSheet(loadSettings)
// Fetch the Settings screen once the page is idle, so opening it (or a /settings link) shows it at once.
// Only a head start: if this fetch fails, opening Settings loads it again and shows any error there.
;(window.requestIdleCallback ?? ((f) => setTimeout(f, 1500)))(() => { loadSettings().catch(() => {}) })
const ShareDialog = later(() => import('./components/ShareDialog.jsx'))
const loadClimbs = () => import('./components/ClimbsPage.jsx')
const ClimbsSheet = laterSheet(loadClimbs)
;(window.requestIdleCallback ?? ((f) => setTimeout(f, 1500)))(() => { loadClimbs().catch(() => {}) })
// World's code is fetched while the page is idle, and until it arrives its empty backdrop covers the page,
// so /earth never shows the page underneath with its box and address out of step.
const loadEarth = () => import('./components/Earth.jsx')
const EarthLazy = lazy(loadEarth)
const Earth = (props) => <Suspense fallback={<div className="earth" role="dialog" aria-modal="true" aria-label="Your world" />}><EarthLazy {...props} /></Suspense>
;(window.requestIdleCallback ?? ((f) => setTimeout(f, 1500)))(() => { loadEarth().catch(() => {}) })
const Summit = later(() => import('./components/Summit.jsx'))

const SOURCE_MAX = 15_000
const POST_MAX = 150_000
// Saved posts waiting to be read: from this many, Home offers to take them in.
const SAVED_OFFER = 3
const PASTE_AS_SOURCE = 800
let seq = 0
const item = (kind, props) => ({ id: ++seq, kind, ...props })
const HEAD_START = 0.3
const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

// What the Home box can take in, shown one at a time as its placeholder.
export default function App() {
  const [data, setData] = useState(() => {
    const saved = load()
    return { ...saved, tracks: syncLearning(saved.tracks) }
  })
  const [feed, setFeed] = useState([])
  const [since, setSince] = useState(0)
  const [adding, setAdding] = useState(false)
  const [planning, setPlanning] = useState(false)
  const mark = () => { setSince(seq); setAdding(false) }
  const [historyOpen, setHistoryOpen] = useState(false)
  const [ingesting, setIngesting] = useState(null)
  const [many, setMany] = useState(null)
  // Saved links that failed to read for a passing reason this visit, held out of Home's offer.
  const [resting, setResting] = useState(() => new Set())
  const [watching, setWatching] = useState(() => location.hash === '#demo')
  const closeVideo = useCallback(() => { setWatching(false); if (location.hash === '#demo') history.replaceState(null, '', location.pathname + location.search) }, [])
  const [climbsOpen, setClimbsOpen] = useState(false)
  const [earthOpen, setEarthOpen] = useState(false)
  const [summit, setSummit] = useState(null)
  const closeSummit = useCallback(() => setSummit(null), [])
  const closeClimbs = useCallback(() => setClimbsOpen(false), [])
  const [repsFor, setRepsFor] = useState(null)
  const closeHistory = useCallback(() => setHistoryOpen(false), [])
  const [busy, setBusy] = useState('')
  const [source, setSource] = useState(null)
  const pending = useRef(null)
  const [activeId, setActiveId] = useState(data.tracks.find(isGoal)?.id ?? null)
  const [openWs, setOpenWs] = useState(null)
  const [wsFull, setWsFull] = useState(false)
  const phone = usePhone()
  const [viewStep, setViewStep] = useState(null)
  // Steps folded away with Back; on a wider screen any other open step shows in the goal page.
  const [folded, setFolded] = useState(() => new Set())
  const shownRef = useRef([])
  useEffect(() => { if (!openWs) setWsFull(false) }, [openWs])
  const [sideOpen, setSideOpen] = useState(false)
  const [closing, setClosing] = useState(null)
  const retire = (id) => {
    setClosing(id)
    setTimeout(() => setClosing((c) => (c === id ? null : c)), 400)
  }
  const [barHidden, setBarHidden] = useState(() => localStorage.getItem('stepwise.barHidden') === '1')
  useEffect(() => localStorage.setItem('stepwise.barHidden', barHidden ? '1' : '0'), [barHidden])
  useEffect(() => {
    const done = data.tracks.filter((t) => t.sharedId && !t.finishSent && t.concepts.length && t.concepts.every(isMastered))
    if (!done.length) return
    done.forEach((t) => sendStat(t.sharedId, 'finish'))
    changeTracks((ts) => ts.map((t) => (done.some((d) => d.id === t.id) ? { ...t, finishSent: true } : t)))
  }, [data.tracks])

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
  useEffect(() => {
    const from = (e) => {
      const el = e.target.closest?.('.now-card, .climb-hero, .ready button, .step-list button, .feed .msg, .staircase')
      if (!el) return
      const r = el.getBoundingClientRect()
      document.documentElement.style.setProperty('--ws-from', `inset(${Math.max(0, r.top)}px ${Math.max(0, innerWidth - r.right)}px ${Math.max(0, innerHeight - r.bottom)}px ${Math.max(0, r.left)}px round 16px)`)
    }
    window.addEventListener('pointerdown', from, true)
    return () => window.removeEventListener('pointerdown', from, true)
  }, [])

  const [keysOpen, setKeysOpen] = useState(false)
  useEffect(() => {
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return
      if (openWs || ingesting || many || repsFor || watching || authOpen || summit || (earthOpen && !['e', '/', '?'].includes(e.key.toLowerCase()))) return
      const k = e.key
      const act = {
        '\\': () => setBarHidden((h) => !h),
        g: () => setSideOpen((o) => !o),
        n: () => newObjective(),
        c: () => { const open = !climbsOpen; closeSheets(); setClimbsOpen(open) },
        e: () => { const open = !earthOpen; closeSheets(); setEarthOpen(open) },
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

  // Library lives in the Goals sheet: open it there, scrolled to Library.
  const openLibrary = () => { closeSheets(); setSideOpen('library') }
  const closeSheets = () => { setSideOpen(false); setSettingsOpen(false); setHistoryOpen(false); setKeysOpen(false); setAuthOpen(false); setClimbsOpen(false); setEarthOpen(false) }

  // On a computer with goals, Home is the New goal page: the message bar and the ready-made climbs. World opens from its own icon.
  const newHome = () => dataRef.current.tracks.length > 0 && matchMedia('(min-width: 900px)').matches
  const goHome = () => { setSideOpen(false); setOpenWs(null); setHistoryOpen(false); setSettingsOpen(false); setRepsFor(null); setIngesting(null); setWatching(false); setSince(seq); closeSheets(); setAdding(newHome() ? 'new' : false) }
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  // Sepia was retired: a saved sepia theme falls back to the device's light or dark.
  const [theme, setTheme] = useState(() => { const t = localStorage.getItem('stepwise.theme') ?? ''; return t === 'sepia' ? '' : t })
  const dark = theme ? theme === 'dark' : systemDark
  const dataRef = useRef(data)
  const account = useAccount(data, dataRef, setData)
  const [authOpen, setAuthOpen] = useState(false)
  const [resetToken, setResetToken] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const closeSettings = useCallback(() => setSettingsOpen(false), [])
  const closeAuth = useCallback(() => { setAuthOpen(false); setResetToken('') }, [])
  const [sharing, setSharing] = useState(null)
  const closeShare = useCallback(() => setSharing(null), [])

  // A full device can't keep changes: say so once, and where they're still kept, instead of dropping them silently.
  const storageWarned = useRef(false)
  useEffect(() => {
    dataRef.current = data
    if (save(data) || storageWarned.current) return
    storageWarned.current = true
    notify(dataRef.current.sync.username ? 'This device is out of storage. Your changes are kept in your account.' : 'This device is out of storage, so recent changes aren’t kept here. Sign in to keep them in your account.', true)
  }, [data])
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e) => setSystemDark(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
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
    try { localStorage.setItem('stepwise.prefs', JSON.stringify(prefs ?? {})) } catch {}
    window.dispatchEvent(new CustomEvent('stepwise:prefs', { detail: prefs ?? {} }))
  }, [prefs])
  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme
    else delete document.documentElement.dataset.theme
    localStorage.setItem('stepwise.theme', theme)
  }, [theme])

  const push = (...items) => setFeed((f) => [...f, ...items])
  // Where the learner started what they just sent. A failure before anything opens takes them back there
  // (New goal), with the reason, instead of leaving them on whichever climb was open before.
  const startedFrom = useRef(null)
  useEffect(() => { startedFrom.current = null }, [activeId])
  const say = (text, extra) => {
    if (extra?.err && startedFrom.current === 'new') setAdding('new')
    push(item('t', { text, ...extra }))
  }

  // A recall check on posts taken in together is due: say so once on load.
  const nudged = useRef(false)
  useEffect(() => {
    if (nudged.current) return
    nudged.current = true
    const due = data.tracks.filter((t) => isMany(t) && dueChecks(t.reading.many).length)
    if (due.length) say(due.length === 1 ? `Your recall check on “${due[0].title}” is due. Open it from Library.` : `${due.length} recall checks on your distillations are due. Open them from Library.`)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Pages sent from the browser (Dock, an older Send to Stepwise bookmark, the
  // phone's Share menu, /?add=<link>) are saved in Library quietly, unread: no
  // model call and no chat, just a short note. Stepwise reads them when the
  // learner takes them in, and offers that once a few are waiting. The link is
  // always kept, even when its page can't be read right now.
  const [toast, setToast] = useState(null)
  const toastTimer = useRef(null)
  function notify(text, err = false) {
    clearTimeout(toastTimer.current)
    setToast({ text, err })
    toastTimer.current = setTimeout(() => setToast(null), err ? 6000 : 3000)
  }
  const signedIn = () => Boolean(dataRef.current.sync.username)
  // The whole text of a page in Library, kept apart from its trimmed copy (see sources.js).
  function keepText(url, text) {
    const item = findPost(dataRef.current.tracks, url)
    if (item && text) keepSource(item.id, text, signedIn())
  }
  function quietSave(page, whole = page.text) {
    const had = findPost(dataRef.current.tracks, page.url)
    if (had) {
      keepText(page.url, whole)
      // A link kept without its page (sent as a bare link, or a page Stepwise couldn't read) gets the page now.
      if (isUnread(had) && !had.source && page.text) {
        changeTracks((ts) => ts.map((t) => (t.id === had.id ? filledIn(t, page) : t)))
        return notify(`Saved the page to **Library**: ${page.title || had.title}`)
      }
      return notify(`Already in **Library**: ${had.title}`)
    }
    const item = unreadItem(page)
    changeTracks((ts) => [item, ...ts])
    if (whole) keepSource(item.id, whole, signedIn())
    const waiting = dataRef.current.tracks.filter(isUnread).length
    notify(`${page.text ? 'Saved' : 'Saved the link'} to **Library**.${waiting >= SAVED_OFFER ? ` ${waiting} posts are waiting.` : ''}`)
    if (!page.text) nameLinks([item])
  }
  // Links saved before titles were looked up still go by their address: name a few on each visit.
  useEffect(() => {
    if (!localStorage.getItem(ACCESS_KEY) && !signedIn()) return
    const bare = dataRef.current.tracks.filter((t) => isUnread(t) && !t.source && t.title === t.reading.url && !/^https?:\/\/(www\.|mobile\.)?(x|twitter)\.com\//i.test(t.reading.url)).slice(0, 12)
    if (bare.length) nameLinks(bare)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // A link saved without its page is named from the page's own title, looked up without reading the page.
  async function nameLinks(items) {
    for (const it of items) {
      const title = await fetchTitle(it.reading.url)
      if (title) changeTracks((ts) => ts.map((t) => (t.id === it.id && t.title === t.reading.url ? { ...t, title } : t)))
    }
  }
  // Every link sent in the composer is kept in Library the moment it arrives,
  // before anything reads it, so a failed fetch, a missing access code or a
  // closed tab never loses it. Reading it later fills in the same entry.
  function keepLinks(urls) {
    const seen = new Set()
    const fresh = urls.filter((u) => {
      const k = postKey(u)
      if (!k || seen.has(k) || findPost(dataRef.current.tracks, u)) return false
      seen.add(k)
      return true
    })
    if (fresh.length) changeTracks((ts) => [...fresh.map((u) => unreadItem({ title: u, url: u, text: '' })), ...ts])
  }
  const withSourceIds = (pages) => pages.map(p => ({ ...p, trackId: findPost(dataRef.current.tracks, p.url)?.id }))
  function markFailed(pages) {
    const ids = new Set(withSourceIds(pages).map(p => p.trackId).filter(Boolean))
    if (ids.size) changeTracks(ts => ts.map(t => ids.has(t.id) ? processingFailed(t) : t))
  }

  function saveSession(item) {
    const ids = new Set(item.reading.many.posts.filter(p => !p.referenceOnly).map(p => p.trackId))
    changeTracks(ts => syncLearning([item, ...ts.map(t => isUnread(t) && ids.has(t.id) ? takenInto(t, item.id) : t)]))
  }
  function updateSession(item) {
    changeTracks(ts => syncLearning(ts.map(t => t.id === item.id ? mergeSession(t, item) : t)))
  }
  const wantsCapture = useRef(isCaptureHash(location.hash) ? captureLink(location.hash) || true : null)
  useEffect(() => {
    const link = wantsCapture.current
    if (!link) return
    history.replaceState(null, '', location.pathname + location.search)
    return awaitCapture(async (cap) => {
      wantsCapture.current = null
      let page
      try {
        page = await readCaptured(cap)
      } catch (e) {
        // The page couldn't be read here: keep the link, and read it when it's taken in.
        quietSave({ title: cap.title || cap.url, url: cap.url, text: '' })
        if (e.status === 401) needCode(false)
        return
      }
      quietSave({ title: page.title || cap.title || cap.url, url: cap.url, text: page.text.slice(0, READING_TEXT_MAX) }, page.text)
    }, {
      onTimeout: () => {
        wantsCapture.current = null
        if (typeof link !== 'string') return notify('The page didn’t arrive. Copy the post’s text and paste it here instead.', true)
        // The site cut the tie between its tab and this window: keep the link, and read the page when it's taken in.
        quietSave({ title: link, url: link, text: '' })
      },
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const shared = useRef(incomingLink(location.search))
  useEffect(() => {
    const got = shared.current
    shared.current = null
    if (!got) return
    history.replaceState(null, '', location.pathname + got.search + location.hash)
    if (!got.url) return notify('Nothing to save: what was shared has no link to a page.', true)
    quietSave({ title: got.title || got.url, url: got.url, text: '' })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // A role package another app handed over (#prep=...). The fragment never
  // reaches a server; packages marked local only open only in the local app.
  const [prep, setPrep] = useState(null)
  const wantsHandoff = useRef(isHandoffHash(location.hash) ? location.hash : null)
  function openHandoff(hash) {
    history.replaceState(null, '', location.pathname + location.search)
    const got = decodeHandoff(hash)
    if (!got.ok) return say(got.error, { err: true })
    chatgptStatus().then((local) => {
      if (got.handoff.localOnly && !local) return say('This role can’t be opened here.', { err: true })
      const tracks = buildPrep(got.handoff)
      setPrep({ tracks, summary: describePrep(got.handoff, tracks) })
    })
  }
  const openHandoffRef = useRef(openHandoff)
  openHandoffRef.current = openHandoff
  useEffect(() => {
    if (wantsHandoff.current) openHandoffRef.current(wantsHandoff.current)
    wantsHandoff.current = null
    const onHash = () => { if (isHandoffHash(location.hash)) openHandoffRef.current(location.hash) }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  function addPrep() {
    const { tracks } = prep
    setPrep(null)
    changeTracks((ts) => [...tracks, ...ts])
    setActiveId(tracks[0].id)
    setAdding(false)
    push(item('plan', { trackId: tracks[0].id }))
  }
  const closePrep = useCallback(() => setPrep(null), [])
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
  // The access code is entered only in Settings; anywhere else a missing or wrong code is a plain error.
  // A missing code is an error, so it shows where the learner is (Home or New goal) instead of opening a climb.
  function needCode() {
    setFeed((f) => (f[f.length - 1]?.kind === 'access' ? f : [...f, item('access', { err: true })]))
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

  async function learnBook(objective, src) {
    let created = false
    setPlanning(true)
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
      created = true
      push(item('plan', { trackId: track.id }))
      await start(track, nextStep(track.concepts, Date.now()))
    })
    setPlanning(false)
    if (!created) { setAdding(adding === 'new' ? 'new' : 'home'); setSource(src) }
  }

  async function planFor(objective, text, context, interview) {
    const plan = validatePlan(await ask(system({ source: text, context }), planPrompt(objective, text, context) + (interview ? TECHNICAL_NOTE + INTERVIEW_NOTE : ''), { variant: 0 }), text)
    return interview ? asInterview(plan, interview === 'technical') : plan
  }

  async function importRepo(url, again) {
    let pack
    setBusy('Reading the repository')
    try {
      pack = await readRepo(url)
    } catch (e) {
      setBusy('')
      return e.status === 401 ? needCode(again) : say(e.message, { err: true })
    }
    setBusy('')
    if (!pack.exercises.length) return false
    const have = dataRef.current.tracks.find((t) => t.pack?.url === pack.source.url && t.pack.path === pack.source.path)
    if (have) { setActiveId(have.id); setAdding(false); return notify(`**${have.title}** was already imported.`) }
    const xs = pack.exercises
    const concepts = xs.map((x, i) => ({
      id: x.id, name: x.title, type: 'skill', section: x.section ?? '', summary: [x.section, x.difficulty].filter(Boolean).join(', '), quote: '', grounded: null,
      prereqs: i && xs[i - 1].section === x.section ? [xs[i - 1].id] : [], pL: BKT.init, attempts: 0, misses: 0, review: null,
    }))
    const title = STARTER_LABELS[url.replace(/\/$/, '')] ?? pack.title
    const track = { id: crypto.randomUUID(), objective: url, source: '', title, concepts, pack: pack.source, log: [], createdAt: Date.now() }
    changeTracks((ts) => [track, ...ts])
    setActiveId(track.id)
    setAdding(false)
    // The climb's landing shows what came in and where to start; the first exercise opens on Start.
  }

  async function learn(objective, src, context = '') {
    const interview = isInterview(objective) ? (interviewFormat(objective) ?? 'technical') : null
    if (src?.long && !interview) return learnBook(objective, src)
    const material = (src?.text ?? '').slice(0, SOURCE_MAX)
    const text = interview ? '' : material
    if (interview && material) context = material
    const have = !text && !context && sameGoal(objective)
    if (have) { setActiveId(have.id); setAdding(false); return say('You already have this goal, so I opened it.') }
    let created = false
    setPlanning(true)
    await run('Planning', async () => {
      objective = objective.replace(/\s+/g, ' ').trim()
      const plan = interview && interview !== 'technical'
        ? seededPlan(interview, objective)
        : await planFor(objective, text, context, interview)
      const track = { id: crypto.randomUUID(), objective, source: text, ...(interview && { interview }), ...(context && { context }), ...(src?.pages && { pages: src.pages, map: src.map }), ...plan, log: [], createdAt: Date.now() }
      changeTracks((ts) => [track, ...ts])
      setActiveId(track.id)
      created = true
      if (interview && !context) say('Your questions are ready. Add your resume with + and send /resume, and the feedback on each answer will check it against your real experience.')
      setSource(null)
      push(item('plan', { trackId: track.id }))
      await start(track, nextStep(track.concepts, Date.now()))
    })
    setPlanning(false)
    if (!created) { setAdding(adding === 'new' ? 'new' : 'home'); if (src) setSource(src) }
  }

  useEffect(() => { loadBooks(data.tracks.filter((t) => t.book).map((t) => t.id)) }, [data.tracks.length]) // eslint-disable-line react-hooks/exhaustive-deps
  // Started grand climbs and the demo follow their shipped steps; progress stays.
  const refreshing = useRef(false)
  useEffect(() => {
    const mine = data.tracks.filter(refreshable)
    if (!mine.length || refreshing.current) return
    refreshing.current = true
    ;(async () => {
      const shipped = new Map()
      for (const t of mine) {
        const c = await shippedClimb(t).catch(() => null)
        if (c && refreshTrack(t, c) !== t) shipped.set(t.id, c)
      }
      if (shipped.size) changeTracks((ts) => ts.map((t) => (shipped.has(t.id) ? refreshTrack(t, shipped.get(t.id)) : t)))
    })().finally(() => { refreshing.current = false })
  }, [data.tracks])

  const sharedOnBoot = useRef(false)
  useEffect(() => {
    const raw = localStorage.getItem(PENDING_KEY)
    if (!raw) return
    sharedOnBoot.current = true
    localStorage.removeItem(PENDING_KEY)
    let snap
    try { snap = JSON.parse(raw) } catch { return }
    startShared(snap)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function startShared(snap) {
    closeSheets()
    setAdding(false)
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
    const own = focused && nextStep(focused.concepts, now)
    if (own) return { track: focused, step: own }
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

  async function start(track, step, env = envForConcept(step.concept, track), replaces = null) {
    startedFrom.current = null
    setBusy(`Building ${ENVIRONMENTS[env].label.toLowerCase()} for “${plain(step.concept.name)}”`)
    const own = env === envForConcept(step.concept, track)
    const seeded = track.seeded?.[step.concept.id] ?? (track.pack && own ? await packExercise(track.pack, step.concept.id) : null)
    // A recruiter round's steps open with questions written into Stepwise, so they work
    // without the AI; once a resume is added, the questions are written for it, and the
    // written-in ones stand in if that can't be done.
    const round = own && !seeded ? seededRound(track, step.concept) : null
    const exercise = seeded && own && (track.pack || !step.concept.attempts)
      ? seeded.write ? await fromSolution(seeded, step.concept, track, step.mode) : seeded.runtime === 'server' ? seeded : await verified(env, seeded)
      : round && !track.context ? round
        : await makeExercise(env, step.concept, track, step.mode).catch((e) => { if (round && !e.stopped) return round; throw e })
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
    // A failed switch is told inside the open step, where the learner is looking, not in the feed behind it.
    setBusy('Thinking')
    try {
      await start(track, { concept, mode: open.mode }, env, { id: open.id, why: 'switched' })
    } catch (e) {
      if (e.status === 401) needCode(() => switchEnv(env))
      else if (!e.stopped) return e.message
    } finally { setBusy('') }
  }

  function finish(it, score, note = '') {
    const now = Date.now()
    const track = dataRef.current.tracks.find((t) => t.id === it.trackId)
    const before = track.concepts.find((c) => c.id === it.conceptId)
    const after = recordAttempt(before, score, now)
    const updated = {
      ...track,
      concepts: track.concepts.map((c) => (c.id === after.id ? after : c)),
      log: [...track.log, { conceptId: it.conceptId, env: it.env, defaultEnv: envForConcept(before, track), mode: it.mode, score, at: now, ms: now - it.started, ...(note && { note: String(note).slice(0, 400) }) }],
    }
    const summit = updated.concepts.every(isMastered) && !track.concepts.every(isMastered) && !track.summitAt
    if (summit) updated.summitAt = now
    changeTracks((ts) => ts.map((t) => (t.id === track.id ? updated : t)))
    if (summit) setSummit(updated.id)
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
        ],
      },
    )
  }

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
    keepLinks(urls)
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

  async function readPages(urls, again, notes = '') {
    keepLinks(urls)
    const { articles, skipped } = pickArticles(urls)
    const tried = (articles.length ? articles : urls).slice(0, MAX_LINKS)
    const extra = articles.length - tried.length
    setBusy(`Reading ${tried.length} link${tried.length > 1 ? 's' : ''}`)
    const got = await Promise.allSettled(tried.map((u) => readLink(u).then((pg) => { keepText(u, pg.text); return { title: pg.title, url: u, text: pg.text.slice(0, POST_MAX), partial: Boolean(pg.partial) } })))
    setBusy('')
    if (got.some((r) => r.status === 'rejected' && r.reason?.status === 401)) return needCode(again)
    markFailed(tried.filter((_, i) => got[i].status === 'rejected').map(url => ({ url })))
    const pages = got.flatMap((r) => (r.status === 'fulfilled' && r.value.text?.trim() ? [r.value] : []))
    if (notes) pages.push({ title: 'Your notes', url: '', text: notes.slice(0, POST_MAX), partial: false })
    const part = pages.filter((pg) => pg.partial).map((pg) => pg.url)
    const why = (code) => tried.filter((_, k) => got[k].status === 'rejected' && (got[k].reason?.code ?? '') === code)
    const send = [...why('x_article'), ...why('x_long')]
    const short = why('x_short')
    const failed = why('')
    const said = [
      send.length && `${send.length === 1 ? 'One is an X article or long post' : `${send.length} are X articles or long posts`}, which X shows only in your browser. Open ${send.length === 1 ? 'it' : 'each'} and send it from Dock, or paste its text here: ${send.join(', ')}`,
      short.length && `${short.length === 1 ? 'One X post is' : `${short.length} X posts are`} short and link to no article, so there was nothing to distill: ${short.join(', ')}`,
      part.length && `${part.length === 1 ? 'One page shows' : `${part.length} pages show`} servers only part of the post, so I read what was there. For the whole post, open it and send it from Dock, or paste its text here: ${part.join(', ')}`,
      failed.length && `Couldn’t open: ${failed.join(', ')}`,
      (skipped || extra > 0) && `Skipped ${[skipped && `${skipped} that aren’t articles`, extra > 0 && `${extra} past the first ${MAX_LINKS}`].filter(Boolean).join(' and ')}`,
    ].filter(Boolean)
    if (!pages.length) return say((said.length ? said.join('.\n\n') + '.' : `${tried.length > 1 ? 'None of those links' : 'That link'} could be opened. ${tried.length > 1 ? 'They' : 'It'} may need a login or block automated access.`) + `\n\n${tried.length > 1 ? 'They’re' : 'It’s'} saved in **Library**.`, { err: !send.length && !short.length })
    if (said.length) say(`Taking in ${postsLabel(pages)}.\n\n${said.join('.\n\n')}.`)
    if (pages.length > 1) return setMany({ pages: withSourceIds(pages) })
    return startIngest(pages)
  }

  async function runCommand({ name, rest }, again) {
    const urls = findUrls(rest)
    const words = urls.reduce((t, u) => t.replace(u, ''), rest).replace(/\s+/g, ' ').trim()
    if (name === 'read') return urls.length ? readPages(urls, again) : say('Paste one or more links after /read.')
    if (name === 'overview') {
      if (urls.length < 2) return say('Paste two or more links after /overview.')
      const list = await readingList(urls, again)
      if (!list) return
      setSource(list)
      return say('Open any idea to see what each post says about it. To master some of it, say what you want to be able to do.')
    }
    if (name === 'climb') {
      if (!urls.length) return say('Paste the links after /climb, and say what you want to be able to do with them.')
      const list = await readingList(urls, again)
      if (!list) return
      if (words.split(' ').length >= 3) return learn(words, list)
      setSource(list)
      return say('What do you want to be able to do with these posts?')
    }
    if (name === 'goal') return rest ? learn(rest, source ?? null) : say('Say what you want to learn after /goal.')
    if (name === 'import') {
      // A link typed without https:// still counts; a failure keeps you on New goal with the reason.
      const repo = urls[0] ?? (/^(?:www\.)?github\.com\/\S+$/i.test(rest.trim()) ? `https://${rest.trim()}` : '')
      const stay = () => { if (adding === 'new') setAdding('new') }
      if (!REPO_RE.test(repo)) { stay(); return say('That isn’t a GitHub repository link. Paste one like github.com/owner/repo.', { err: true }) }
      if ((await importRepo(repo, again)) !== false) return
      stay()
      return say('That repository has no exercises Stepwise can import. It needs a problem, solution and test file per folder, single-file assignments with tests, or NeetCode’s problem list.', { err: true })
    }
    if (name === 'notes') {
      if (!rest && source) return say(`Got ${source.name} as your notes. What do you want to be able to do with it?`)
      if (!rest) return say('Paste your notes after /notes, or attach a file with + first.')
      setSource({ name: 'Your notes', text: rest.slice(0, SOURCE_MAX) })
      return say('Got your notes. What do you want to be able to do with them?')
    }
    if (name === 'reps') return activeId ? setRepsFor(activeId) : say('Start a goal first.')
    if (name === 'next') return activeId ? next() : say('Start a goal first.')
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

  async function send(text, resent, src = source) {
    const again = () => send(text, true, src)
    if (!resent) mark()
    const cmd = parseCommand(text)
    if (cmd && ['reps', 'next'].includes(cmd.name) && !cmd.rest) return runCommand(cmd, again)
    if (!resent) {
      startedFrom.current = adding
      // The learner sees what they typed, not the command a + menu choice wraps it in.
      const typed = cmd?.rest ? cmd.rest : text
      push(item('me', { text: typed.length > 400 ? `${typed.slice(0, 400)}… (${typed.length.toLocaleString()} characters)` : typed, ...(src && { files: (src.parts ?? [src]).map((p) => p.name) }) }))
      if (src && !cmd) setSource(null)
    }
    if (cmd) { pending.current = null; return runCommand(cmd, again) }
    const waiting = pending.current
    if (waiting) {
      pending.current = null
      const skip = /^\s*(go|skip|plan|continue|without|no)\b/i.test(text) && !src
      const more = [src?.text, skip ? '' : text].filter(Boolean).join('\n\n')
      return learn(waiting.objective, null, [waiting.context, more].filter(Boolean).join('\n\n').slice(0, SOURCE_MAX))
    }
    if (src && !src.pages && isReadingList(src.text)) {
      keepLinks(findUrls(src.text))
      const list = await readingList(findUrls(src.text), again)
      if (!list) return
      setSource(null)
      return learn(text, list)
    }
    const urls = src ? [] : findUrls(text)
    const rest = urls.reduce((t, u) => t.replace(u, ''), text).replace(/\s+/g, ' ').trim()
    // Links sent with notes of your own: the notes are one more source.
    const notes = urls.length >= 2 ? notesFrom(urls.reduce((t, u) => t.replace(u, ''), text)) : ''
    if (notes) return readPages(urls, again, notes)
    if (urls.length >= 2 && (isReadingList(text) || rest.split(' ').length < 3)) return readPages(urls, again)
    if (urls.length >= 2) {
      const list = await readingList(urls, again)
      if (!list) return
      if (!isReadingList(text) && rest.split(' ').length >= 3) return learn(rest, list)
      setSource(list)
      return say('What do you want to be able to do with these posts?')
    }
    const link = !src && findUrls(text).length === 1 && text.match(URL_RE)
    if (link && REPO_RE.test(link[0]) && text.trim() === link[0] && (await importRepo(link[0], again)) !== false) return
    if (link) {
      keepLinks([link[0]])
      let page
      setBusy('Reading the link')
      try {
        page = await readLink(link[0])
      } catch (e) {
        setBusy('')
        if (adding === 'new') setAdding('new')
        return e.status === 401 ? needCode(again) : say(`${e.message}\n\nThe link is saved in **Library**.`, { err: !e.code || ['out_of_credit', 'busy', 'key', 'too_long', 'failed'].includes(e.code) })
      }
      setBusy('')
      keepText(link[0], page.text)
      if (page.via) say(`That post links to **${page.title}**, so I’m reading that.`)
      if (page.partial) say('That page shows servers only part of the post, so I’m reading what’s there. For the whole post, open it and send it from Dock, or paste its text here.')
      const doc = { name: page.title, text: page.text.slice(0, SOURCE_MAX) }
      const rest = text.replace(link[0], '').trim()
      if (rest.split(/\s+/).length >= 3) return learn(rest, doc)
      return startIngest([{ title: page.title, url: link[0], text: page.text.slice(0, POST_MAX) }])
    }
    if (!src && text.length > PASTE_AS_SOURCE) {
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
        return say(`Goal: **${read.objective}**\n\nYour message mentions ${missing.length < 2 ? missing.join('') : `${missing.slice(0, -1).join(', ')} and ${missing.at(-1)}`}, but ${missing.length > 1 ? 'they aren’t' : 'it isn’t'} here. Paste or attach ${missing.length > 1 ? 'them' : 'it'} so the plan fits you, or say “go” to plan without.`)
      }
      return learn(read.objective, null, text)
    }

    if (src) return learn(text, src)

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
    // How they're doing is answered in words; asked about one climb, its page (steps and progress) opens too.
    // When the reply has no words of its own, the counts are said here, so the question is never left unanswered.
    if (r.action === 'progress') {
      if (!r.say) {
        const shown = (r.trackId ? goals.filter((t) => t.id === r.trackId) : goals).slice(0, 5)
        say(shown.length ? shown.map((t) => `**${t.title}**: ${t.concepts.filter(isMastered).length} of ${t.concepts.length} steps mastered`).join('\n\n') : 'You have no climbs yet.')
      }
      if (r.trackId) { setActiveId(r.trackId); setAdding(false) }
      return
    }
    if (r.action === 'delete' && r.trackId) return push(item('confirmDelete', { trackId: r.trackId }))
  }

  async function practice(track, concept) {
    setSideOpen(false)
    setActiveId(track.id)
    mark()
    const open = openExercise()
    const step = { concept, mode: isMastered(concept) ? 'review' : 'learn' }
    if (open && (openWs === open.id || shownRef.current.includes(open.id))) return run('Thinking', () => start(track, step, undefined, { id: open.id, why: 'skipped' }))
    if (open) { retire(open.id); patch(open.id, { done: 'skipped' }) }
    await run('Thinking', () => start(track, step))
  }

  const norm = (s = '') => s.toLowerCase().replace(/\s+/g, ' ').trim()
  const sameGoal = (objective) => dataRef.current.tracks.find((t) => isGoal(t) && norm(t.objective) === norm(objective))
  // The worked examples after taking in many posts, as a climb in the
  // workspace with the chat beside it. An id opens a practice made before, on
  // its next step.
  function practiceClimb(trackOrId) {
    setMany(null)
    mark()
    const have = typeof trackOrId === 'string' ? dataRef.current.tracks.find((t) => t.id === trackOrId) : null
    const track = have ?? trackOrId
    return run('Thinking', async () => {
      if (!have) changeTracks((ts) => [track, ...ts])
      setActiveId(track.id)
      push(item('plan', { trackId: track.id }))
      await start(track, nextStep(track.concepts, Date.now()))
    })
  }

  // Continue on a started climb opens the step to work on next: the one left
  // open if there is one, otherwise the climb's next step. A climb with nothing
  // left to do opens its page.
  function continueClimb(id) {
    setAdding(false)
    setActiveId(id)
    const track = dataRef.current.tracks.find((t) => t.id === id)
    if (!track) return
    const open = [...feed].reverse().find((x) => x.kind === 'exercise' && !x.done && x.trackId === id)
    if (open) { setFolded((f) => { const n = new Set(f); n.delete(open.id); return n }); return setOpenWs(open.id) }
    if (!nextStep(track.concepts, Date.now())) return
    next(id)
  }

  function startStarter(s) {
    mark()
    const have = sameGoal(s)
    if (have) return continueClimb(have.id)
    if (DEMOS[s]) {
      const track = demoTrack(s)
      return run('Thinking', async () => {
        changeTracks((ts) => [track, ...ts])
        setActiveId(track.id)
        push(item('plan', { trackId: track.id }))
        await start(track, nextStep(track.concepts, Date.now()))
      })
    }
    if (isGrandStarter(s)) {
      const { id } = GRANDS[s]
      const mine = dataRef.current.tracks.filter((t) => t.grand?.id === id).sort((a, b) => a.grand.order - b.grand.order)
      if (mine.length) return continueClimb((mine.find((t) => !t.concepts.every(isMastered)) ?? mine[0]).id)
      return run('Thinking', async () => {
        const tracks = grandTracks(await GRANDS[s].load())
        changeTracks((ts) => [...tracks, ...ts])
        setActiveId(tracks[0].id)
        push(item('plan', { trackId: tracks[0].id }))
        await start(tracks[0], nextStep(tracks[0].concepts, Date.now()))
      })
    }
    if (FEATURED[s]) return readFeatured(FEATURED[s])
    if (isLinkStarter(s)) return send(s)
    startedFrom.current = adding
    push(item('me', { text: s }))
    learn(s)
  }

  const ingestRun = useRef(null)
  // Where a reading was opened from, so closing it goes back there: the Library
  // sheet it was picked in, or Home, not whichever climb was open last. Read in
  // the click's own render, before that click closes the sheet or leaves Home.
  const readFrom = useRef(null)
  const cameFrom = () => (sideOpen ? { side: sideOpen } : hero ? { home: adding || 'home' } : null)
  // A featured post opens already read, from Stepwise itself: no link is fetched, no
  // model is asked, and nothing goes into Library unless the learner keeps it. Once
  // kept, it opens from Library like any other read post.
  function readFeatured(post) {
    readFrom.current = cameFrom()
    const had = findPost(dataRef.current.tracks, post.url)
    if (had && !isUnread(had) && !isTaken(had) && had.reading.ideas?.length) return openReading(had)
    ingestRun.current = { ids: [], read: 0, remembered: 0, added: 0, featured: post }
    setIngesting({ pages: [{ title: post.title, url: post.url, text: post.text, keyLinesOnly: true, saved: { ideas: post.ideas, flow: post.flow, highlights: post.highlights, glosses: post.glosses } }], at: 0 })
  }
  // Keeping a featured post (turning it into a climb or adding it to a goal) files it
  // in Library first, in place of an unread copy of the same link if there is one.
  function keepFeatured() {
    const run = ingestRun.current
    if (!run?.featured) return undefined
    if (run.ids[0]) return run.ids[0]
    const had = findPost(dataRef.current.tracks, run.featured.url)
    const fresh = readingItem(run.featured)
    const item = had ? { ...fresh, id: had.id, createdAt: had.createdAt } : fresh
    changeTracks((ts) => (had ? ts.map((t) => (t.id === item.id ? item : t)) : [item, ...ts]))
    run.ids[0] = item.id
    run.read += 1
    return item.id
  }
  // Each post is saved in Library the moment it arrives, so closing Stepwise
  // mid-read keeps it. A post already read opens as saved: no model calls and
  // no second entry.
  function startIngest(pages) {
    startedFrom.current = null
    readFrom.current = cameFrom()
    const tracks = dataRef.current.tracks
    const read = (pg) => { const had = findPost(tracks, pg.url); return had && !isUnread(had) ? had : null }
    if (pages.length === 1 && read(pages[0])) {
      say('You already have this post in Library, so I opened it.')
      return openReading(read(pages[0]))
    }
    const fresh = pages.filter((pg) => !read(pg))
    if (fresh.length < pages.length) say(fresh.length ? `Skipped ${pages.length - fresh.length} you already have in Library.` : 'You already have all of these in Library.')
    if (!fresh.length) return
    const items = fresh.map((pg) => {
      const had = findPost(tracks, pg.url)
      return had ? { ...had, title: pg.title || had.title, source: pg.text } : unreadItem(pg)
    })
    changeTracks((ts) => [...items.filter((x) => !ts.some((t) => t.id === x.id)), ...ts.map((t) => items.find((x) => x.id === t.id) ?? t)])
    // A post or batch started from New goal returns there when it closes, not to whichever climb was last open.
    ingestRun.current = { ids: items.map((x) => x.id), read: 0, remembered: 0, added: 0, fresh: adding === 'new' }
    setIngesting({ pages: fresh, at: 0 })
  }
  // Saved links Stepwise hasn't read yet get their text now, when they're taken in.
  const asPage = (t) => ({ pdf: t.reading.pdf, title: t.title, url: t.reading.url, text: t.source })
  async function withText(saved) {
    // Taken in from the whole text kept for each post, not its trimmed copy.
    const whole = await Promise.all(saved.map((t) => t.reading.pdf ? null : wholeSource(t.id, signedIn()).catch(() => null)))
    const items = saved.map((t, k) => (whole[k] && whole[k].length > t.source.length ? { ...t, source: whole[k].slice(0, POST_MAX) } : t))
    const missing = items.filter((t) => !t.source)
    if (!missing.length) return { pages: items.map(asPage), failed: [] }
    setBusy(`Reading ${missing.length} saved link${missing.length > 1 ? 's' : ''}`)
    const got = await Promise.allSettled(missing.map((t) => t.reading.pdf
      ? Promise.reject(new Error('The saved PDF text hasn’t synced yet. Try again after syncing.'))
      : readLink(t.reading.url)))
    setBusy('')
    if (got.some((r) => r.status === 'rejected' && r.reason?.status === 401)) { needCode(false); return { pages: [], failed: [] } }
    const text = new Map(missing.flatMap((t, k) => (got[k].status === 'fulfilled' && got[k].value.text?.trim() ? [[t.id, got[k].value]] : [])))
    for (const [id, pg] of text) keepSource(id, pg.text, signedIn())
    // Each link that couldn't be read says why. One the page itself refused (not a
    // dropped connection or a busy server) waits for its page to be sent from the
    // browser, so it isn't offered again until then.
    const failed = missing.filter((t) => !text.has(t.id)).map((t) => {
      const r = got[missing.indexOf(t)]
      const e = r.status === 'rejected' ? r.reason : null
      return { id: t.id, url: t.reading.url, title: linkTitle(t), reason: e?.message || 'Its page has no text Stepwise can read.', lasting: !e || [400, 403, 404, 410, 413, 415, 422].includes(e.status) }
    })
    const stuck = new Map(failed.filter((f) => f.lasting).map((f) => [f.id, f.reason]))
    if (text.size || stuck.size) changeTracks((ts) => ts.map((t) => (text.has(t.id) ? filledIn(t, text.get(t.id)) : stuck.has(t.id) ? stuckOn(t, stuck.get(t.id)) : t)))
    const ready = items.filter((t) => t.source || text.has(t.id))
    return {
      pages: ready.map((t) => (text.has(t.id) ? { title: text.get(t.id).title || t.title, url: t.reading.url, text: text.get(t.id).text.slice(0, POST_MAX) } : asPage(t))),
      failed,
    }
  }
  // Names each link that couldn't be read, with the reason, so it's clear what to do.
  // Links that failed for the same reason share one line.
  const sayFailed = (failed) => {
    if (!failed.length) return
    const reasons = new Map()
    for (const f of failed) {
      const why = f.reason.replace(/\s+$/, '')
      reasons.set(why, [...(reasons.get(why) ?? []), f.title])
    }
    const bold = (list) => list.map((t) => `**${t}**`)
    const names = (titles) => (titles.length > 3 ? `${bold(titles.slice(0, 2)).join(', ')} and ${titles.length - 2} more` : bold(titles).join(', ').replace(/, ([^,]*)$/, ' and $1'))
    if (failed.length === 1) return say(`**${failed[0].title}**: ${[...reasons.keys()][0]} It’s still in **Library**.`, { err: true })
    // One reason for all of them is a sentence, not a one-item list.
    if (reasons.size === 1) return say(`${names([...reasons.values()][0])}: ${[...reasons.keys()][0]} They’re still in **Library**.`, { err: true })
    const groups = [...reasons].map(([why, titles]) => `- ${names(titles)}: ${why}`)
    say(`${failed.length} links couldn’t be read, and they’re still in **Library**.\n\n${groups.join('\n')}`, { err: true })
  }
  // Every saved link, or one island's (from World, which opens on one distillation, with comics or video on request).
  async function takeInSaved(ids = null, first) {
    // Home's offer leaves out links waiting for their page to be sent; an island or a link opened on purpose tries again.
    const items = dataRef.current.tracks.filter((t) => isUnread(t) && (ids ? ids.includes(t.id) : !isStuck(t) && !resting.has(t.id)))
    const { pages, failed } = await withText(items)
    sayFailed(failed)
    // A link that failed for a passing reason (a dropped connection, a busy server) isn't offered
    // again on Home until Stepwise is opened afresh; Library and its island still try it.
    const passing = failed.filter((f) => !f.lasting).map((f) => f.id)
    if (passing.length) setResting((r) => new Set([...r, ...passing]))
    if (pages.length === 1) return startIngest(pages)
    if (pages.length > 1) setMany({ pages: withSourceIds(pages), first })
  }
  function openReading(item, focus, single = false) {
    if (!item) return
    readFrom.current = cameFrom()
    setSideOpen(false)
    if (isMany(item)) return setMany({ saved: item, focus })
    // A chapter can also contain an article with its own saved annotations.
    const needsArticle = isTaken(item) && !(item.reading.ideas?.length && item.source?.trim())
    if (needsArticle && !single) {
      const session = dataRef.current.tracks.find((t) => t.id === item.reading.manyId)
      if (session) return setMany({ saved: session })
    }
    if (isUnread(item) || needsArticle) {
      return withText([item]).then(({ pages, failed }) => {
        sayFailed(failed)
        if (!pages.length) return
        // Once its page has opened, a saved post's unread dot in Library clears, even before it has been read through.
        if (isUnread(item) && !item.reading.opened) changeTracks((ts) => ts.map((t) => (t.id === item.id ? { ...t, reading: { ...t.reading, opened: true } } : t)))
        ingestRun.current = { ids: [item.id], read: 0, remembered: 0, added: 0 }
        setIngesting({ pages, at: 0 })
      })
    }
    ingestRun.current = { ids: [item.id], read: 0, remembered: 0, added: 0 }
    setIngesting({ pages: [{ ...asPage(item), ...(FEATURED[item.reading.url] && { keyLinesOnly: true }), saved: item.reading }], at: 0 })
  }
  const ingestId = () => ingestRun.current?.ids[ingesting?.at]
  function ingestReady(post) {
    const run = ingestRun.current
    const had = dataRef.current.tracks.find((t) => t.id === run.ids[ingesting.at])
    if (had && !isUnread(had) && !isTaken(had)) return
    const item = had ? { ...readingItem(post), id: had.id, createdAt: had.createdAt } : readingItem(post)
    if (had?.reading.pdf) {
      item.reading.pdf = had.reading.pdf
      item.source = had.source
    }
    run.ids[ingesting.at] = item.id
    run.read += 1
    changeTracks((ts) => (had ? ts.map((t) => (t.id === item.id ? item : t)) : [item, ...ts]))
  }
  function saveGlosses(ideas, glosses) {
    const id = ingestId()
    changeTracks((ts) => ts.map((t) => (t.id === id && t.reading ? { ...t, reading: { ...t.reading, ideas, glosses } } : t)))
  }
  function rememberPost() {
    const id = ingestId() ?? keepFeatured()
    const item = dataRef.current.tracks.find((t) => t.id === id)
    if (!item || !isReading(item)) return
    changeTracks((ts) => ts.map((t) => (t.id === id ? remembered(t) : t)))
    setActiveId(id)
    ingestRun.current.remembered += 1
  }
  function addToGoal(goalId) {
    const goal = dataRef.current.tracks.find((t) => t.id === goalId)
    const item = goal && dataRef.current.tracks.find((t) => t.id === (ingestId() ?? keepFeatured()))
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
    const from = readFrom.current
    readFrom.current = null
    if (run?.fresh) setAdding('new')
    // A post turned into a climb lands on that climb; any other close goes back to where the reading was opened.
    else if (!run?.remembered && from?.side) setSideOpen(from.side)
    else if (!run?.remembered && from?.home) { setSince(seq); setAdding(from.home) }
    const later = (run?.ids ?? []).filter((id) => isUnread(dataRef.current.tracks.find((t) => t.id === id))).length
    if (!run?.read && !run?.remembered && !run?.added && !later) return
    const parts = [run.read && `${run.read} post${run.read > 1 ? 's' : ''} filed in Library`, later && `${later} saved in Library to read later`, run.remembered && `${run.remembered} turned into a climb`, run.added && `${run.added} added to a goal`].filter(Boolean)
    // A short note that passes, so the climb's landing doesn't open on a chat bubble. A post that became this climb needs only where it was kept.
    const onlyThis = run.remembered && run.read === run.remembered && !run.added && !later
    notify(onlyThis ? 'Saved to Library.' : `${parts.join(', ')}.`.replace(/^./, (c) => c.toUpperCase()))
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
    setOpenWs(null)
    mark()
    setAdding('new')
    setTimeout(() => document.querySelector('.composer textarea')?.focus())
  }

  const openEx = openWs ? feed.find((x) => x.id === openWs) : null
  const readId = ingesting ? ingestId() : null
  const path = settingsOpen ? '/settings'
    : historyOpen ? '/history'
      : ingesting ? (readId ? `/read/${readId}` : '/read')
        : repsFor ? `/goal/${repsFor}/reps`
          : openEx ? `/goal/${openEx.trackId}/step/${encodeURIComponent(openEx.conceptId)}`
            : climbsOpen ? '/climbs'
              : earthOpen ? '/earth'
              : adding === 'new' ? '/new'
              : adding ? '/home'
                : activeId && data.tracks.some((t) => t.id === activeId) ? `/goal/${activeId}` : '/'
  const routing = useRef(location.pathname)
  useEffect(() => {
    if (routing.current) {
      if (routing.current !== path) return
      routing.current = null
    }
    const here = location.pathname
    if (here === path) return
    const quiet = (here === '/read' && path.startsWith('/read/')) || (here === '/' && path.startsWith('/goal/') && !feed.length) || (here === '/' && path === '/new')
    history[quiet ? 'replaceState' : 'pushState'](null, '', path + location.hash)
  }, [path]) // eslint-disable-line react-hooks/exhaustive-deps
  async function go(p) {
    routing.current = p
    const [top, id, sub, rest] = p.split('/').filter(Boolean).map(decodeURIComponent)
    if (top === 'reset') {
      const token = new URLSearchParams(location.search).get('token') ?? ''
      setResetToken(token)
      setAuthOpen('reset')
      history.replaceState(null, '', '/')
      routing.current = null
      return
    }
    const tracks = dataRef.current.tracks
    // With no goals there is no world to show, so /earth falls back to Home.
    // The all-climbs progress sheet is gone; an old /progress address opens Home.
    if (top === 'progress') {
      history.replaceState(null, '', '/')
      routing.current = null
      return
    }
    if (top === 'earth' && !tracks.length) {
      history.replaceState(null, '', '/')
      routing.current = null
      return
    }
    setSettingsOpen(top === 'settings' ? (settingsOpen || true) : false)
    setHistoryOpen(top === 'history')
    setClimbsOpen(top === 'climbs')
    setEarthOpen(top === 'earth')
    setAdding(top === 'new' ? 'new' : top === 'home' ? 'home' : false)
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
      setTimeout(() => { if (routing.current === p) routing.current = null }, 300)
    }
  }
  const goRef = useRef(go)
  goRef.current = go
  const booted = useRef(false)
  useEffect(() => {
    if (!booted.current) {
      booted.current = true
      if (location.pathname !== '/') goRef.current(location.pathname)
      else { routing.current = null; if (newHome() && !sharedOnBoot.current) setAdding('new') }
    }
    const back = () => goRef.current(location.pathname)
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])

  const [goOn, setGoOn] = useState(null)
  useEffect(() => {
    if (!goOn || openExercise()) return
    setGoOn(null)
    next(goOn)
  }, [goOn, feed]) // eslint-disable-line react-hooks/exhaustive-deps

  const actions = { newObjective, next, switchEnv, finish, remove, reset, changeTracks, push, say, openWorkspace: (id) => { setHistoryOpen(false); setOpenWs(id) }, account, signIn: () => setAuthOpen(true), openSettings: (focus) => { closeSheets(); setSettingsOpen(focus) } }
  const goals = data.tracks.filter(isGoal)
  const readings = data.tracks.filter((t) => t.reading)
  const unread = data.tracks.filter((t) => isUnread(t) && !isStuck(t) && !resting.has(t.id))
  const active = goals.find((t) => t.id === activeId)
  const hero = (!goals.length || adding) && !busy && !feed.some((x) => x.id > since && x.kind !== 'me' && !x.err)
  // Open steps. Those of the goal on screen live inside the goal page (so they
  // keep their place, and their work, through Back, Resume and Full screen);
  // any other goal's step still opens over the page.
  const liveWs = feed.filter((x) => x.kind === 'exercise' && (!x.done || x.id === closing) && data.tracks.find((t) => t.id === x.trackId)?.concepts.some((c) => c.id === x.conceptId))
  const inPageWs = hero || earthOpen ? [] : liveWs.filter((x) => x.trackId === activeId)
  // On a wider screen the goal page is one scroll: the progress card pinned on top,
  // finished steps, the open step already open in the page, then the steps still to come.
  // On a phone a step takes the screen when you open it.
  const shownInPage = inPageWs.filter((x) => openWs === x.id || (!phone && !wsFull && !x.done && !folded.has(x.id)))
  const pageOpen = shownInPage.length > 0
  shownRef.current = shownInPage.map((x) => x.id)

  // The card's flag follows the step on screen: the last one whose top has passed a line under the card, near the middle of the screen.
  useEffect(() => {
    if (phone || !pageOpen) { setViewStep(null); return }
    const follow = () => {
      const line = Math.max((document.querySelector('.now-card.compact')?.getBoundingClientRect().bottom ?? 0) + 40, innerHeight * 0.45)
      let at = null
      for (const el of document.querySelectorAll('.wrap.now [data-step]')) {
        if (el.getBoundingClientRect().top <= line) at = el.dataset.step
        else { at ??= el.dataset.step; break }
      }
      setViewStep(at)
    }
    follow()
    window.addEventListener('scroll', follow, { passive: true, capture: true })
    window.addEventListener('resize', follow)
    return () => { window.removeEventListener('scroll', follow, { capture: true }); window.removeEventListener('resize', follow) }
  }, [phone, pageOpen, shownInPage.map((x) => x.id).join()]) // eslint-disable-line react-hooks/exhaustive-deps
  const wsFor = (x, inPage) => (
    <Workspace
      key={x.id}
      inline={inPage && shownInPage.includes(x) && !wsFull}
      onFocus={() => { setOpenWs(x.id); setWsFull((f) => !f) }}
      it={x}
      track={data.tracks.find((t) => t.id === x.trackId)}
      open={openWs === x.id || (inPage && shownInPage.includes(x))}
      busy={Boolean(busy)}
      onClose={() => { setFolded((f) => new Set(f).add(x.id)); setOpenWs(null) }}
      onSwitch={switchEnv}
      onPickStep={(c) => practice(data.tracks.find((t) => t.id === x.trackId), c)}
      onAsked={(q, ans) => setFeed((f) => [...f, item('me', { text: q, asked: true }), item('t', { text: ans, asked: true })])}
      onDone={(score, note) => finish(x, score, note)}
      onNext={() => setGoOn(x.trackId)}
    />
  )
  const startedAs = Object.fromEntries(STARTERS.flatMap((s) => { const t = isGrandStarter(s) ? (() => { const mine = goals.filter((g) => g.grand?.id === GRANDS[s].id).sort((a, b) => a.grand.order - b.grand.order); return mine.find((g) => !g.concepts.every(isMastered)) ?? mine[0] })() : goals.find((g) => g.objective.trim().toLowerCase() === s.toLowerCase()); return t ? [[s, t.id]] : [] }))
  const starters = STARTERS
  const open = openExercise()
  const done = feed.filter((x) => x.kind === 'exercise' && x.done === 'finished' && x.trackId === activeId)
  // null, never false, when no step of this climb is open: `false?.concept` is not short-circuited and would throw.
  const openStep = (open && (!active || open.trackId === active.id) && (() => {
    const t = data.tracks.find((x) => x.id === open.trackId)
    const c = t?.concepts.find((x) => x.id === open.conceptId)
    return c && { env: open.env, concept: c, mode: open.mode, track: t, id: open.id }
  })()) || null
  const picked = !openStep && goals.length ? pickNext(activeId) : null
  const pick = picked && { ...picked, env: envForConcept(picked.step.concept, picked.track) }
  const notice = feed.filter((x) => x.id > since && x.kind !== 'exercise' && !x.asked)
  // The request that made this climb is already its title and source line, so it isn't echoed back once the climb is ready (files sent with it still show).
  const asked = notice.findLast((x) => x.kind === 'me')
  const madeThis = (text) => active && [active.objective, active.pack?.url, active.reading?.url, ...(active.pages ?? []).map((pg) => pg.url)].some((x) => x && text?.trim().replace(/^\/import\s+/, '') === x)
  const echo = asked && !(busy === '' && !asked.files?.length && madeThis(asked.text)) ? asked : null

  const composer = (
    <Composer
      palette={!phone && !hero && !earthOpen}
      busy={Boolean(busy)}
      source={source}
      setSource={setSource}
      onSend={send}
      onStarter={startStarter}
      onCancel={adding ? () => setAdding(false) : null}
      starters={[]}
      placeholder={hero ? 'Name a goal' : undefined}
      cancelButton={false}
      features={hero}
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
          onSignIn={(mode) => { setSettingsOpen(false); setAuthOpen(mode) }}
          onClose={closeSettings}
        />
      )}
      {prep && <PrepSheet summary={prep.summary} onAdd={addPrep} onClose={closePrep} />}
      {authOpen && <AccountScreen account={account} mode={authOpen === true ? 'login' : authOpen} resetToken={resetToken} onClose={closeAuth}
        onSignedIn={() => { closeAuth(); if (matchMedia('(min-width: 900px)').matches) { closeSheets(); setOpenWs(null); setAdding('new') } }} />}
      {sharing && <ShareDialog track={sharing} onClose={closeShare} />}
      {repsFor && data.tracks.some((t) => t.id === repsFor) && (
        <QuickReps track={data.tracks.find((t) => t.id === repsFor)} onClose={() => setRepsFor(null)} onDone={(results) => finishReps(repsFor, results)} />
      )}
      {watching && <DemoVideo onClose={closeVideo} />}
      {toast && <aside className="nudge saved-note" role="status"><Md inline>{toast.text}</Md></aside>}
      {many && (
        <MultiIngest
          pages={many.pages}
          saved={many.saved}
          focus={many.focus}
          onFailure={markFailed}
          first={many.first}
          tracks={data.tracks}
          onSave={saveSession}
          onUpdate={updateSession}
          onOneByOne={many.pages ? () => { const pages = many.pages; setMany(null); startIngest(pages) } : null}
          onPractice={practiceClimb}
          onClose={() => setMany(null)}
        />
      )}
      {ingesting && <IngestFlow key={ingesting.at} page={ingesting.pages[ingesting.at]} goals={goals} onRemember={rememberPost} onAdd={addToGoal} label={ingesting.pages.length > 1 ? `Post ${ingesting.at + 1} of ${ingesting.pages.length}` : ''} more={ingesting.at + 1 < ingesting.pages.length} onFailure={markFailed} onReady={ingestReady} onGlosses={saveGlosses} onProgress={ingestProgress} onDone={ingestDone} onClose={closeIngest} />}
      {summit && data.tracks.find((t) => t.id === summit) && <Summit track={data.tracks.find((t) => t.id === summit)} onClose={closeSummit} onNext={() => { setSummit(null); closeSheets(); setClimbsOpen(true) }} onShare={() => { const t = data.tracks.find((x) => x.id === summit); setSummit(null); setSharing(t) }} />}
      {climbsOpen && <ClimbsSheet started={startedAs} mine={Object.fromEntries(goals.filter((t) => t.sharedId).map((t) => [t.sharedId, t.id]))} busy={Boolean(busy)} onClose={closeClimbs} onFeatured={(s) => { setClimbsOpen(false); startStarter(s) }} onLearner={startListed} onContinue={(id) => { setClimbsOpen(false); continueClimb(id) }} />}
      {historyOpen && <HistorySheet feed={feed} data={data} actions={actions} busy={Boolean(busy)} openWs={openWs} onClose={closeHistory} />}
      {earthOpen && (
        <Earth
          tracks={data.tracks}
          places={data.places}
          islands={data.islands}
          onPlaces={(fresh) => { const cur = dataRef.current; const next = { ...cur, places: { ...cur.places, ...fresh } }; dataRef.current = next; setData(next) }}
          onIslands={(islands) => { const cur = dataRef.current; const next = { ...cur, islands }; dataRef.current = next; setData(next) }}
          dark={dark}
          covered={Boolean(openWs || ingesting || many || repsFor || watching || summit || settingsOpen || historyOpen || climbsOpen || authOpen)}
          message={notice.findLast((x) => x.kind === 't')?.text}
          composer={cloneElement(composer, { palette: false, round: true })}
          onClose={() => setEarthOpen(false)}
          onCheck={(trackId, conceptId, headStart) => {
            const track = data.tracks.find((t) => t.id === trackId)
            const concept = track.concepts.find((c) => c.id === conceptId)
            if (!headStart || concept.attempts || concept.pL >= HEAD_START) return practice(track, concept)
            const started = { ...concept, pL: HEAD_START }
            const updated = { ...track, concepts: track.concepts.map((c) => (c.id === conceptId ? started : c)) }
            changeTracks((ts) => ts.map((t) => (t.id === trackId ? updated : t)))
            practice(updated, started)
          }}
          onLearn={(trackId, idx, result) => {
            const results = []
            results[idx] = result
            changeTracks((ts) => ts.map((t) => (t.id !== trackId ? t : isReading(t) ? remembered(t, results) : withIngestResults(t, t.reading.ideas, results))))
          }}
          onRead={(trackId, focus, single) => openReading(data.tracks.find((t) => t.id === trackId), focus, single)}
          onTakeIn={(ids) => takeInSaved(ids, 'cards')}
          onOpen={(trackId) => { setEarthOpen(false); setAdding(false); setActiveId(trackId) }}
        />
      )}
      {keysOpen && <KeysSheet onClose={() => setKeysOpen(false)} />}
      <TopBar
        hidden={barHidden}
        setHidden={setBarHidden}
        onHome={goHome}
        onNew={() => { closeSheets(); newObjective() }}
        onGoals={() => { const open = !sideOpen; closeSheets(); setSideOpen(open) }}
        goalsOpen={Boolean(sideOpen)}
        onWorld={() => { const open = !earthOpen; closeSheets(); setEarthOpen(open) }}
        hasWorld={data.tracks.length > 0}
        onSettings={() => { const open = !settingsOpen; closeSheets(); setSettingsOpen(open && 'top') }}
        current={settingsOpen ? 'Settings' : climbsOpen ? 'Climbs' : earthOpen ? 'Your world' : sideOpen ? 'Goals' : hero && adding ? 'New goal' : 'Home'}
        onQuick={hero ? undefined : () => window.dispatchEvent(new CustomEvent('stepwise:palette'))}
      />
      <Sidebar
        tracks={goals}
        readings={readings}
        onOpenReading={openReading}
        onRemoveReading={(id) => changeTracks((ts) => removeReading(ts, id))}
        activeId={activeId}
        setActiveId={(id) => { setActiveId(id); setAdding(false); setSideOpen(false) }}
        open={sideOpen}
        onClose={() => setSideOpen(false)}
        account={account}
        onAccount={() => { setSideOpen(false); account.username ? setSettingsOpen('top') : setAuthOpen(true) }}
        onClimbs={() => { closeSheets(); setClimbsOpen(true) }}
      />
      <div className="main">
        {hero ? (
          <>
            <div className="hero">
              <h1 className="sr-only">{goals.length ? 'What do you want to learn next?' : 'What do you want to learn?'}</h1>
            </div>
            {notice.some((x) => x.err) && (
              <div className="home"><div className="feed notice" aria-live="polite">
                {echo && <p className="echo">{echo.files && <span className="msg-files">{echo.files.map((n, k) => <span key={k} className="file-chip">{n}</span>)}</span>}{echo.text}</p>}
                {notice.filter((x) => x.err).map((it) => <FeedItem key={it.id} it={it} data={data} actions={actions} busy={false} openWs={openWs} />)}
              </div></div>
            )}
            <HomeStart starters={starters} started={startedAs} busy={Boolean(busy)} onStarter={startStarter} onContinue={continueClimb} onWatch={() => setWatching(true)} saved={unread.length >= SAVED_OFFER ? unread : []} onLibrary={openLibrary} />
            {composer}
          </>
        ) : (
          <>
            <header className="main-head">
              <div>
                {active && !planning && (() => {
                  // Where the climb came from is a small link icon beside its title; the address itself stays hidden.
                  const src = sourceLink(active)
                  return (
                    <h1>
                      <span><Md inline>{active.title}</Md></span>
                      {src && <a className="land-source" href={src.href} target="_blank" rel="noopener noreferrer" aria-label={`Source: ${src.label}`} title={src.label}><LinkIcon /></a>}
                    </h1>
                  )
                })()}
              </div>
              <div className="head-actions">
                {active?.map && <button className="btn ghost sm" onClick={() => { mark(); push(item('map', { map: active.map })) }}>Reading map</button>}
                {active && !planning && <button className="icon-btn share-btn" onClick={() => setSharing(active)} aria-label="Share" title="Share"><ShareIcon /></button>}
              </div>
            </header>
            <div className="wrap now">
              {(notice.some((x) => x.kind !== 'me') || busy) && (
                <div className="feed notice" aria-live="polite">
                  {echo && <p className="echo">{echo.files && <span className="msg-files">{echo.files.map((n, k) => <span key={k} className="file-chip">{n}</span>)}</span>}{echo.text}</p>}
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
              {goals.length > 0 && (phone ? !busy && !pageOpen : !busy || pageOpen) && (
                <NowCard
                  open={openStep}
                  pick={pick}
                  track={active}
                  compact={pageOpen && !phone}
                  here={openStep?.concept.id ?? (pageOpen && !phone ? viewStep : null)}
                  nextReview={nextReviewAt(goals.flatMap((t) => t.concepts))}
                  busy={Boolean(busy)}
                  onResume={() => { setFolded((f) => { const n = new Set(f); n.delete(openStep.id); return n }); setOpenWs(openStep.id) }}
                  onStart={() => next(pick.track.id)}
                  onPick={practice}
                  onReps={(t) => setRepsFor(t.id)}
                />
              )}
              {done.length > 0 && (
                <ol className="ws-done" aria-label="Done this session">
                  {done.map((x) => <li key={x.id} data-step={x.conceptId}><span className="grow"><Md inline>{data.tracks.find((t) => t.id === x.trackId)?.concepts.find((c) => c.id === x.conceptId)?.name}</Md></span><span className="why">{x.score != null ? `${x.score}%` : 'Done'}</span></li>)}
                </ol>
              )}
              {inPageWs.length > 0 && <div className="ws-slot">{inPageWs.map((x) => wsFor(x, true))}</div>}
              {active && !busy && (() => {
                // The goal page reads as a course outline: every step, in order, under the card.
                // The step open on the page, or else the one the card offers, is the current one.
                const nextId = shownInPage[0]?.conceptId ?? openStep?.concept.id ?? pick?.step?.concept.id
                // A review offered on this climb shows as the current row's state, since the card above names no step here.
                const dueReview = !shownInPage[0] && !openStep && pick?.track === active && pick?.step?.mode === 'review'
                // Every step stays in the list, numbered in order; the one the card above offers is marked as current.
                const row = (c) => {
                  const m = isMastered(c)
                  const verb = m ? 'Review' : 'Start'
                  return (
                    <li key={c.id} data-step={c.id} className={[m && 'mastered', c.id === nextId && 'current'].filter(Boolean).join(' ') || undefined} aria-current={c.id === nextId ? 'step' : undefined}>
                      <span className="ws-ahead-mark" aria-hidden="true">{active.concepts.indexOf(c) + 1}</span>
                      <span className="grow"><Md inline>{c.name}</Md></span>
                      <small>{c.id === nextId && dueReview ? 'Review' : m ? 'Mastered' : c.attempts ? `${Math.round(c.pL * 100)}%` : ''}</small>
                      <button className="row-go" onClick={() => practice(active, c)} disabled={Boolean(busy)} aria-label={`${verb} ${plain(c.name)}`}><svg width="8" height="13" viewBox="0 0 8 13" aria-hidden="true"><path d="M1.5 1.5 6.5 6.5 1.5 11.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
                    </li>
                  )
                }
                // A climb with sections (an imported repo) reads as its table of contents: one row per section with its step count, the current section open.
                const sections = sectionsOf(active)
                if (sections) return (
                  <section className="ws-ahead outline" aria-label="Steps in this climb">
                    {sections.map((s, i) => {
                      const got = s.steps.filter(isMastered).length
                      return (
                        <details key={`${i}-${s.name}`} className="outline-part" open={s.steps.some((c) => c.id === nextId) || undefined}>
                          <summary>
                            <span className="grow"><Md inline>{s.name}</Md></span>
                            <small aria-label={got ? `${got} of ${s.steps.length} mastered` : undefined}>{s.steps.length} {s.steps.length === 1 ? 'step' : 'steps'}</small>
                            <svg className="outline-chev" width="13" height="8" viewBox="0 0 13 8" aria-hidden="true"><path d="M1.5 1.5 6.5 6.5 11.5 1.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                          </summary>
                          <ol>{s.steps.map(row)}</ol>
                        </details>
                      )
                    })}
                  </section>
                )
                const rows = active.concepts
                return rows.length > 0 && (
                  <section className="ws-ahead" aria-label="Steps in this climb">
                    <ol>{rows.map(row)}</ol>
                  </section>
                )
              })()}
              {active && !planning && (
                <div className="land-manage">
                  <button onClick={() => confirm(`Reset your progress on "${plain(active.title)}"? Every step starts over.`) && reset(active.id)} disabled={Boolean(busy)}>Reset progress</button>
                  <button onClick={() => confirm(`Delete "${plain(active.title)}" and its progress?`) && remove(active.id)} disabled={Boolean(busy)}>Delete climb</button>
                </div>
              )}
            </div>
            {composer}
          </>
        )}
      </div>
      {liveWs.filter((x) => !inPageWs.includes(x)).map((x) => wsFor(x, false))}
    </div>
  )
}
