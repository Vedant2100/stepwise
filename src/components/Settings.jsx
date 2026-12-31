import { useEffect, useRef, useState } from 'react'
import { ACCESS_KEY } from '../lib/llm.js'
import ChatGPTSettings from './ChatGPTSettings.jsx'
import { usePhone } from '../lib/usePhone.js'
import { download, parseData } from '../lib/storage.js'
import { REMINDER_KEY, canRemind, canWebRemind, setReminder, setWebReminder, webReminderOn } from '../lib/reminder.js'
import InfoLinks from './InfoLinks.jsx'
import { McpBody } from './McpSetup.jsx'

const SYNC_LABEL = { saving: 'Saving…', offline: 'Offline. Changes will save when you’re back online.', error: 'Not saved to your account yet. Trying again.', refused: 'Not saved to your account.' }

const Chevron = () => <svg className="chev" width="8" height="13" viewBox="0 0 8 13" aria-hidden="true"><path d="M1.5 1.5 6.5 6.5 1.5 11.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
import { EDITOR_MATCH, EDITOR_THEMES, EDITOR_THEME_KEY } from '../lib/editorTheme.js'

export default function SettingsScreen({ data, changeTracks, account, theme, setTheme, onSignIn, focus, onClose }) {
  const phone = usePhone()
  const [code, setCode] = useState(localStorage.getItem(ACCESS_KEY) ?? '')
  const [saved, setSaved] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [remind, setRemind] = useState(localStorage.getItem(REMINDER_KEY) ?? '')
  const [webOn, setWebOn] = useState(false)
  // Set when this browser can't take the morning note (no push service, or notifications blocked); the row says so in place of its switch, in words short enough for a phone.
  const [webOff, setWebOff] = useState('')
  const [acct, setAcct] = useState('')
  // 'agent' shows Connect an agent in this same sheet, with a back arrow to Settings.
  const [view, setView] = useState('')
  useEffect(() => { if (canWebRemind) webReminderOn().then(setWebOn, () => {}) }, [])
  const codeRef = useRef(null)
  const backRef = useRef(null)
  const fileRef = useRef(null)

  useEffect(() => {
    ;(focus === 'access' ? codeRef : backRef).current?.focus({ focusVisible: focus === 'access' })
  }, [focus])

  useEffect(() => {
    // Esc steps back from Connect an agent to Settings, and closes Settings from there.
    const esc = (e) => { if (e.key === 'Escape') view ? setView('') : onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [view, onClose])

  async function importFile(file) {
    try {
      const imported = parseData(await file.text())
      const ids = new Set(data.tracks.map((t) => t.id))
      const fresh = imported.tracks.filter((t) => !ids.has(t.id))
      changeTracks((ts) => [...ts, ...fresh])
      setMessage(`Imported ${fresh.length} objective(s); ${imported.tracks.length - fresh.length} already here were skipped.`)
    } catch (e) {
      setMessage(e instanceof SyntaxError ? 'That file is not valid JSON.' : e.message)
    }
  }

  async function signOut() {
    setBusy(true)
    setMessage('')
    try {
      await account.signOut()
    } catch (e) {
      setMessage(e.message)
    }
    setBusy(false)
  }

  async function accountAction(e) {
    e.preventDefault()
    const f = new FormData(e.target)
    setBusy(true)
    setMessage('')
    try {
      if (acct === 'delete') { await account.deleteAccount(f.get('password')); setMessage('Your account is deleted.') }
      else if (acct === 'email') {
        const savedEmail = await account.updateEmail(f.get('password'), f.get('email'))
        setMessage(savedEmail ? 'Recovery email saved.' : 'Recovery email removed.')
      } else { await account.changePassword(f.get('password'), f.get('next')); setMessage('Password changed. Other devices are signed out.') }
      setAcct('')
    } catch (err) {
      setMessage(err.message)
    }
    setBusy(false)
  }

  async function changeWebReminder(on) {
    setMessage('')
    try {
      if (!(await setWebReminder(on))) return setWebOff('Blocked')
      setWebOn(on)
    } catch (e) {
      // The browser has no push service (some browsers turn it off): say so on the row, not as the browser's own words.
      if (e?.name === 'AbortError' || e?.name === 'NotSupportedError' || /push service/i.test(e?.message)) return setWebOff('Not available')
      setMessage(e.message)
    }
  }

  async function changeReminder(time) {
    const ok = await setReminder(time)
    if (!ok) return setMessage('Notifications are turned off for Stepwise. Allow them in your phone’s settings.')
    setRemind(time)
    localStorage.setItem(REMINDER_KEY, time)
  }

  function saveCode(e) {
    e.preventDefault()
    localStorage.setItem(ACCESS_KEY, code.trim())
    setSaved(true)
  }

  // The change opens as rows right under the row that opened it, like the access code: a bare field per line and the action as text at the end.
  const acctRows = (kind) => acct === kind && (
    <form className="list acct-rows" onSubmit={accountAction} aria-label={acct === 'delete' ? 'Delete account' : acct === 'email' ? 'Recovery email' : 'Change password'}>
      <div className="li">
        <input className="bare" type="password" name="password" placeholder="Current password" aria-label="Current password" autoComplete="current-password" required />
        {acct === 'delete' && <button className="link-btn danger" disabled={busy}>Delete</button>}
      </div>
      {acct === 'password' && (
        <div className="li">
          <input className="bare" type="password" name="next" placeholder="New password" aria-label="New password" autoComplete="new-password" minLength={8} required />
          <button className="link-btn" disabled={busy}>Save</button>
        </div>
      )}
      {acct === 'email' && (
        <div className="li">
          <input className="bare" type="email" name="email" defaultValue={account.email ?? ''} placeholder="you@example.com" aria-label="Recovery email" autoComplete="email" />
          <button className="link-btn" disabled={busy}>Save</button>
        </div>
      )}
    </form>
  )
  const closeIcon = <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
  if (view === 'agent') return (
    <div className="auth settings" role="dialog" onClick={(e) => e.target === e.currentTarget && onClose()} aria-modal="true" aria-labelledby="settings-title">
      <div className="auth-card settings-card">
        <div className="card-head">
          <button className="icon-btn" onClick={() => setView('')} aria-label="Back to Settings" title="Back" autoFocus>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
          </button>
          <h1 id="settings-title">Connect an agent</h1>
          <button className="icon-btn" onClick={onClose} aria-label="Close settings" title="Close (Esc)">{closeIcon}</button>
        </div>
        <McpBody />
      </div>
    </div>
  )

  return (
    <div className="auth settings" role="dialog" onClick={(e) => e.target === e.currentTarget && onClose()} aria-modal="true" aria-labelledby="settings-title">
      <div className="auth-card settings-card">
        <div className="card-head">
          <h1 id="settings-title">Settings</h1>
          <button ref={backRef} className="icon-btn" onClick={onClose} aria-label="Close settings" title="Close (Esc)">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>

        <section>
          <h2>Account</h2>
          <div className="list">
            {account.username ? (
              <>
                <div className="li"><span>{account.username}</span>{SYNC_LABEL[account.status] && <small>{SYNC_LABEL[account.status]}</small>}</div>
                {account.status === 'refused' && account.syncError && <p className="bad li-note" role="status">{account.syncError}</p>}
                <button className="li go" onClick={() => setAcct(acct === 'password' ? '' : 'password')} aria-expanded={acct === 'password'}>Change password<Chevron /></button>
                {acctRows('password')}
                <button className="li go" onClick={() => setAcct(acct === 'email' ? '' : 'email')} aria-expanded={acct === 'email'}>Recovery email<small>{account.email ?? 'None'}</small><Chevron /></button>
                {acctRows('email')}
                <button className="li accent" disabled={busy} onClick={signOut}>{busy ? 'Signing out…' : 'Sign out'}</button>
                <button className="li danger" onClick={() => setAcct(acct === 'delete' ? '' : 'delete')} aria-expanded={acct === 'delete'}>Delete account</button>
                {acctRows('delete')}
              </>
            ) : (
              <>
                <button className="li accent" onClick={() => onSignIn('login')}>Sign in</button>
                <button className="li accent" onClick={() => onSignIn('register')}>Create account</button>
              </>
            )}
          </div>
        </section>

        <section>
          <h2>Appearance</h2>
          <div className="list">
            <div role="radiogroup" aria-label="Theme" className="li-group">
              {[['', 'Device default'], ['light', 'Light'], ['dark', 'Dark']].map(([v, text]) => (
                <button key={v} role="radio" aria-checked={theme === v} className="li" onClick={() => setTheme(v)}>
                  {text}{theme === v && <svg className="tick" width="16" height="13" viewBox="0 0 16 13" aria-hidden="true"><path d="M1.5 7 6 11.5 14.5 1.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                </button>
              ))}
            </div>
            <label className="li">
              <span>Code editor colors</span>
              <select aria-label="Editor theme" defaultValue={localStorage.getItem(EDITOR_THEME_KEY) || EDITOR_MATCH}
                onChange={(e) => { if (e.target.value === EDITOR_MATCH) localStorage.removeItem(EDITOR_THEME_KEY); else localStorage.setItem(EDITOR_THEME_KEY, e.target.value) }}>
                {[EDITOR_MATCH, ...EDITOR_THEMES].map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
          </div>
        </section>

        {(canRemind || canWebRemind) && (
          <section>
            <h2>Reminders</h2>
            <div className="list">
              {canRemind && (
                <div className="li">
                  <span>Daily reminder</span>
                  {remind && <input type="time" value={remind} onChange={(e) => e.target.value && changeReminder(e.target.value)} aria-label="Reminder time" />}
                  <input type="checkbox" role="switch" className="switch" checked={Boolean(remind)} onChange={(e) => changeReminder(e.target.checked ? '19:00' : '')} aria-label="Remind me every day" />
                </div>
              )}
              {canWebRemind && (account.username
                ? webOff
                  ? <div className="li wrap"><span>Morning note when reviews are due</span><small>{webOff}</small></div>
                  : <label className="li"><span>Morning note when reviews are due</span><input type="checkbox" role="switch" className="switch" checked={webOn} onChange={(e) => changeWebReminder(e.target.checked)} aria-label="Notify me in the morning when reviews are due" /></label>
                : <button className="li go" onClick={() => onSignIn('login')}>Morning note when reviews are due<small>Sign in</small><Chevron /></button>)}
            </div>
          </section>
        )}

        <section>
          <h2>AI agents</h2>
          <div className="list">
            <button className="li go" onClick={() => setView('agent')}>Connect an agent with MCP<Chevron /></button>
          </div>
        </section>

        {!phone && <ChatGPTSettings />}

        <section>
          <h2>Access code</h2>
          <form className="list" onSubmit={saveCode}>
            <div className="li">
              <input ref={codeRef} className="secret bare" placeholder="Enter code" aria-label="Access code" autoComplete="off" autoCapitalize="off" spellCheck={false} data-1p-ignore data-lpignore="true" value={code} onChange={(e) => { setCode(e.target.value); setSaved(false) }} />
              <button className="link-btn" disabled={saved}>{saved ? 'Saved' : 'Save'}</button>
            </div>
          </form>
        </section>

        <section>
          <h2>Your data</h2>
          <div className="list">
            <button className="li go" onClick={() => download(data)} disabled={!data.tracks.length}>Export<Chevron /></button>
            <button className="li go" onClick={() => fileRef.current.click()}>Import<Chevron /></button>
          </div>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files[0] && importFile(e.target.files[0])} />
        </section>

        <InfoLinks />
        {message && <p role="status">{message}</p>}
      </div>
    </div>
  )
}
