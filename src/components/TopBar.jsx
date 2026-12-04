import { GearIcon, MapIcon, Mark, MoonIcon, PlayIcon, SunIcon } from './Icons.jsx'

const icon = (d) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
)
const PlusIcon = () => icon(<path d="M12 5v14M5 12h14" />)
const GoalsIcon = () => icon(<><path d="M8 6h12M8 12h12M8 18h12" /><circle cx="4" cy="6" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="4" cy="18" r="1" /></>)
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
export default function TopBar({ hidden, setHidden, onHome, onNew, onGoals, goalsOpen, onProgress, onWatch, onToggleTheme, dark, onSettings, day, hasGoals }) {
  if (hidden) {
    return <button className="bar-handle" onClick={() => setHidden(false)} aria-label="Show the bar" data-tip="Show the bar"><DownIcon /></button>
  }
  const b = (label, onClick, child, extra = {}) => (
    <button className="bar-btn" onClick={onClick} aria-label={label} data-tip={label} {...extra}>{child}</button>
  )
  return (
    <nav className="topbar-glass" aria-label="Stepwise">
      {b('Home', onHome, <Mark size={22} />, { className: 'bar-btn bar-brand' })}
      <span className="bar-sep" aria-hidden="true" />
      {b('New goal', onNew, <PlusIcon />)}
      {b('Goals and reading', onGoals, <GoalsIcon />, { 'aria-expanded': goalsOpen })}
      {hasGoals && b('Steps and progress', onProgress, <MapIcon />)}
      {hasGoals && day && b(`Today: ${Math.min(day.done, day.goal)} of ${day.goal} steps${day.streak > 0 ? `, ${day.streak}-day streak` : ''}`, onProgress, <TodayRing day={day} />)}
      <span className="bar-sep" aria-hidden="true" />
      {b('Watch the demo', onWatch, <PlayIcon />)}
      {b(dark ? 'Light mode' : 'Dark mode', onToggleTheme, dark ? <SunIcon /> : <MoonIcon />)}
      {b('Settings', onSettings, <GearIcon />)}
      {b('Hide the bar', () => setHidden(true), <UpIcon />)}
    </nav>
  )
}
