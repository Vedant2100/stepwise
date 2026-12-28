// The practice workspaces' action buttons, so every workspace uses the same few kinds.
// Check: a round filled check mark for checking what you did. Go: accent text with a chevron for moving on.
// Play stays for starting a step or a climb only, so no workspace action uses it.
export function Check({ label, busy = false, className = '', ...rest }) {
  return (
    <button className={`btn act-check${busy ? ' busy' : ''} ${className}`.trim()} aria-label={label} title={label} aria-busy={busy || undefined} {...rest}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
    </button>
  )
}

export function Go({ children, className = '', ...rest }) {
  return (
    <button className={`btn ghost act-go ${className}`.trim()} {...rest}>
      {children}
      <svg width="8" height="13" viewBox="0 0 8 13" aria-hidden="true"><path d="M1.5 1.5 6.5 6.5 1.5 11.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
  )
}

