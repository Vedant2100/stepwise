import { GearIcon, MapIcon, Mark, MoonIcon, PlayIcon, SunIcon } from './Icons.jsx'

const icon = (d) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
)
const PlusIcon = () => icon(<path d="M12 5v14M5 12h14" />)
const GoalsIcon = () => icon(<><path d="M8 6h12M8 12h12M8 18h12" /><circle cx="4" cy="6" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="4" cy="18" r="1" /></>)
const ClimbsIcon = () => icon(<path d="M3 20h5v-5h5v-5h5V5h3" />)
const UpIcon = () => icon(<path d="m6 15 6-6 6 6" />)
const DownIcon = () => icon(<path d="m6 9 6 6 6-6" />)

// Today's steps as a small ring: how many of the day's goal are done.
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

// The app's only chrome: a floating glass bar at the top, icons only, each named on hover.
// It can be tucked away and brought back from the little handle it leaves behind.
export default function TopBar({ hidden, setHidden, onHome, onNew, onGoals, goalsOpen, onProgress, onClimbs, onWatch, onToggleTheme, dark, onSettings, day, hasGoals }) {
  if (hidden) {
    return <button className="bar-handle" onClick={() => setHidden(false)} aria-label="Show the bar" data-tip={"Show the bar   \\"} aria-keyshortcuts={"\\"}><DownIcon /></button>
  }
  const b = (label, onClick, child, extra = {}, key = '') => (
    <button className="bar-btn" onClick={onClick} aria-label={label} data-tip={key ? `${label}   ${key}` : label} aria-keyshortcuts={key || undefined} {...extra}>{child}</button>
  )
  return (
    <nav className="topbar-glass" aria-label="Stepwise">
      {b('Home', onHome, <Mark size={22} />, { className: 'bar-btn bar-brand' }, 'H')}
      <span className="bar-sep" aria-hidden="true" />
      {b('New goal', onNew, <PlusIcon />, {}, 'N')}
      {b('Goals and reading', onGoals, <GoalsIcon />, { 'aria-expanded': goalsOpen }, 'G')}
      {hasGoals && b('Steps and progress', onProgress, <MapIcon />, {}, 'P')}
      {hasGoals && day && b(`Today: ${Math.min(day.done, day.goal)} of ${day.goal} steps${day.streak > 0 ? `, ${day.streak}-day streak` : ''}`, onProgress, <TodayRing day={day} />)}
      <span className="bar-sep" aria-hidden="true" />
      {b('Climbs', onClimbs, <ClimbsIcon />, {}, 'C')}
      {b('Watch the demo', onWatch, <PlayIcon />)}
      {b(dark ? 'Light mode' : 'Dark mode', onToggleTheme, dark ? <SunIcon /> : <MoonIcon />, {}, 'D')}
      {b('Settings', onSettings, <GearIcon />, {}, ',')}
      {b('Hide the bar', () => setHidden(true), <UpIcon />, {}, '\\')}
    </nav>
  )
}

export const KEYS = [['H', 'Home'], ['N', 'New goal'], ['G', 'Goals and reading'], ['P', 'Steps and progress'], ['C', 'Climbs'], ['/', 'Commands'], [',', 'Settings'], ['D', 'Dark or light mode'], ['\\', 'Hide or show the bar'], ['?', 'These shortcuts']]

// The keyboard shortcuts, one key each. Esc closes.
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
