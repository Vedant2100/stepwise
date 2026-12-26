import { useSyncExternalStore } from 'react'
import { GearIcon, Mark, WorldIcon } from './Icons.jsx'

// On a phone the bar is a tab bar at the bottom of the screen, which never hides.
const PHONE = '(max-width: 760px)'
const subscribe = (cb) => { const m = window.matchMedia?.(PHONE); m?.addEventListener('change', cb); return () => m?.removeEventListener('change', cb) }
const usePhone = () => useSyncExternalStore(subscribe, () => Boolean(window.matchMedia?.(PHONE).matches), () => false)

const icon = (d) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
)
const PlusIcon = () => icon(<path d="M12 5v14M5 12h14" />)
const GoalsIcon = () => icon(<><path d="M8 6h12M8 12h12M8 18h12" /><circle cx="4" cy="6" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="4" cy="18" r="1" /></>)
const ClimbsIcon = () => icon(<path d="M3 20h5v-5h5v-5h5V5h3" />)
const HomeIcon = () => <span className="bar-home-ico">{icon(<><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h5v-6h4v6h5V9.5" /></>)}</span>
const UpIcon = () => icon(<path d="m6 15 6-6 6 6" />)
const DownIcon = () => icon(<path d="m6 9 6 6 6-6" />)

function TodayRing({ day }) {
  const done = Math.min(day.done, day.goal)
  const r = 9
  const c = 2 * Math.PI * r
  return (
    <span className="today-ring" aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r={r} className="ring-bg" />
        <circle cx="12" cy="12" r={r} className="ring-fg" strokeDasharray={c} strokeDashoffset={c * (1 - done / day.goal)} transform="rotate(-90 12 12)" />
      </svg>
      <b>{done}</b>
    </span>
  )
}

export default function TopBar({ hidden, setHidden, onHome, onNew, onGoals, goalsOpen, onWorld, hasWorld, onClimbs, onSettings, day, hasGoals, current }) {
  const phone = usePhone()
  if (hidden && !phone) {
    return <button className="bar-handle" onClick={() => setHidden(false)} aria-label="Show the bar" data-tip={"Show the bar   \\"} aria-keyshortcuts={"\\"}><DownIcon /></button>
  }
  const b = (label, onClick, child, extra = {}, key = '', tab = label) => (
    <button className="bar-btn" onClick={onClick} aria-label={label} data-current={current === label || undefined} data-tip={key ? `${label}   ${key}` : label} aria-keyshortcuts={key || undefined} {...extra}>{child}<span className="bar-label" aria-hidden="true">{tab}</span></button>
  )
  return (
    <nav className="topbar-glass" aria-label="Stepwise">
      {b('Home', onHome, <><Mark size={22} /><HomeIcon /></>, { className: 'bar-btn bar-brand' }, 'H')}
      <span className="bar-sep" aria-hidden="true" />
      {b('New goal', onNew, <PlusIcon />, { className: 'bar-btn bar-new' }, 'N')}
      {b('Goals', onGoals, hasGoals && day ? <TodayRing day={day} /> : <GoalsIcon />, { 'aria-expanded': goalsOpen, title: hasGoals && day ? `${Math.min(day.done, day.goal)} of ${day.goal} steps today${day.streak > 0 ? `, ${day.streak}-day streak` : ''}` : undefined }, 'G')}
      <span className="bar-sep" aria-hidden="true" />
      {hasWorld && b('Your world', onWorld, <WorldIcon />, {}, 'E', 'World')}
      {b('Climbs', onClimbs, <ClimbsIcon />, {}, 'C')}
      {b('Settings', onSettings, <GearIcon />, {}, ',')}
      {b('Hide the bar', () => setHidden(true), <UpIcon />, { className: 'bar-btn bar-hide' }, '\\')}
    </nav>
  )
}

export const KEYS = [['H', 'Home'], ['N', 'New goal'], ['G', 'Goals'], ['P', 'Every step, goal by goal'], ['E', 'Your world'], ['C', 'Climbs'], ['/', 'Commands'], [',', 'Settings'], ['D', 'Dark or light mode'], ['\\', 'Hide or show the bar'], ['?', 'These shortcuts']]

export function KeysSheet({ onClose }) {
  return (
    <div className="auth settings" role="dialog" aria-modal="true" aria-labelledby="keys-title" onClick={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="auth-card keys-card">
        <div className="card-head">
          <h1 id="keys-title">Keyboard shortcuts</h1>
          <button className="icon-btn" onClick={onClose} aria-label="Close shortcuts" autoFocus>×</button>
        </div>
        <dl className="keys">
          {KEYS.map(([k, what]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{what}</dd></div>)}
        </dl>
      </div>
    </div>
  )
}
