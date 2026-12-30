const svg = (children, size = 22) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)

export const EnvIcon = {
  explain: () => svg(<><path d="M4 5h16v11H9l-5 4z" /><path d="M8 9h8M8 12h5" /></>),
  work: () => svg(<><path d="M4 20l4-1L19 8l-3-3L5 16z" /><path d="M14 7l3 3" /><path d="M13 20h7" /></>),
  steps: () => svg(<><path d="M4 20h5v-5h5v-5h6" /><path d="M17 4h3v3" /></>),
  code: () => svg(<><path d="m8 7-5 5 5 5M16 7l5 5-5 5" /><path d="m13.5 5-3 14" /></>),
  drill: () => svg(<><rect x="3" y="7" width="13" height="13" rx="2" /><path d="M8 4h11a2 2 0 0 1 2 2v11" /></>),
  sim: () => svg(<><path d="M3 17c3-9 5-9 7-3s4 6 7-3" /><path d="M3 21h18" /><circle cx="17" cy="11" r="1.5" /></>),
  readcode: () => svg(<><path d="m7 8-4 4 4 4" /><circle cx="15" cy="12" r="4" /><path d="m18 15 3 3" /></>),
  sort: () => svg(<><path d="M4 6h10M4 12h7M4 18h4" /><path d="M18 4v16M15 17l3 3 3-3" /></>),
  notebook: () => svg(<><rect x="4" y="3" width="16" height="7" rx="2" /><rect x="4" y="14" width="16" height="7" rx="2" /><path d="M8 6.5h5M8 17.5l2-2 2 1.5 3-3" /></>),
  absorb: () => svg(<><path d="M3 5h6a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H3z" /><path d="M21 5h-6a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h7z" /></>),
  interview: () => svg(<><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" /></>),
  trace: () => svg(<><circle cx="5" cy="6" r="2" /><circle cx="12" cy="18" r="2" /><circle cx="19" cy="6" r="2" /><path d="M6.5 7.5 10.5 16M13.5 16l4-8.5" /></>),
}

export function Mark({ size = 30 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#1d5446" />
      <path d="M7 24h6v-5h6v-5h6V8" fill="none" stroke="#f0a81c" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

export const PanelIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <rect x="3" y="4" width="18" height="16" rx="3" /><path d="M9 4v16" />
  </svg>
)

export const GearIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
  </svg>
)

const line = (children) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
)
export const ShareIcon = () => line(<><path d="M12 15V3M7 8l5-5 5 5" /><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></>)
export const LinkIcon = () => svg(<><path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1" /><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" /></>, 16)
export const MapIcon = () => line(<><rect x="4" y="3" width="16" height="5" rx="1.5" /><rect x="4" y="16" width="16" height="5" rx="1.5" /><path d="M12 8v8M9 13l3 3 3-3" /></>)
export const SpeakerIcon = ({ on }) => line(<><path d="M4 9v6h4l5 4V5L8 9H4z" />{on ? <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" /> : <path d="M17 9l5 6M22 9l-5 6" />}</>)
export const HistoryIcon = () => svg(<><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l3 2" /></>, 18)
export const LockIcon = () => svg(<><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>, 16)
export const CheckIcon = () => svg(<path d="M5 12.5l4.5 4.5L19 7.5" />, 16)
export const CrossIcon = () => svg(<path d="M7 7l10 10M17 7 7 17" />, 16)
export const FileIcon = () => svg(<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></>, 16)
export const SunIcon = () => svg(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>, 20)
export const PlayIcon = () => svg(<path d="M8 5.5v13l10.5-6.5z" />, 20)
// A filled play triangle: what Start looks like across the app.
export const PlayFill = ({ size = 18 }) => (
  <svg className="play-tri" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 4.8v14.4a.8.8 0 0 0 1.2.7l11.3-7.2a.8.8 0 0 0 0-1.4L8.7 4.1a.8.8 0 0 0-1.2.7z" fill="currentColor" /></svg>
)
export const MoonIcon = () => svg(<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />, 20)
export const BoltIcon = () => svg(<path d="M13 3 5 13.5h6L10 21l8-10.5h-6z" />, 16)

export const WorldIcon = () => svg(<><path d="M2.5 19.5 8.5 10l3.5 5 2.5-3.5 7 8z" /><path d="M8.5 10V5.5l3 1.2-3 1.2" /></>)
export const LibraryIcon = () => line(<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />)
export const Chevron = () => (
  <svg className="chev" width="8" height="13" viewBox="0 0 8 13" aria-hidden="true"><path d="M1.5 1.5 6.5 6.5 1.5 11.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
)
