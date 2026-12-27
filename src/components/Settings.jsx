import { useEffect, useRef, useState } from 'react'
import { bookmarklet } from '../lib/capture.js'
import { ACCESS_KEY } from '../lib/llm.js'
import ChatGPTSettings from './ChatGPTSettings.jsx'
import { usePhone } from '../lib/usePhone.js'
import { download, parseData } from '../lib/storage.js'
import { REMINDER_KEY, canRemind, canWebRemind, setReminder, setWebReminder, webReminderOn } from '../lib/reminder.js'
import InfoLinks from './InfoLinks.jsx'

const SYNC_LABEL = { saving: 'Saving…', offline: 'Offline. Changes will save when you’re back online.', error: 'Couldn’t save just now. Retrying.' }

function Choice({ label, value, options, onChange }) {
  return (
    <div className="choice" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  )
}

export default function SettingsScreen({ data, changeTracks, account, theme, setTheme, onSignIn, focus, onClose }) {
  const phone = usePhone()
  const [code, setCode] = useState(localStorage.getItem(ACCESS_KEY) ?? '')
  const [saved, setSaved] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [remind, setRemind] = useState(localStorage.getItem(REMINDER_KEY) ?? '')
  const [webOn, setWebOn] = useState(false)
  const [acct, setAcct] = useState('')
  useEffect(() => { if (canWebRemind) webReminderOn().then(setWebOn, () => {}) }, [])
  const codeRef = useRef(null)
  const backRef = useRef(null)
  const fileRef = useRef(null)

  useEffect(() => {
    ;(focus === 'access' ? codeRef : backRef).current?.focus({ focusVisible: focus === 'access' })
    const esc = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [focus, onClose])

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
      if (!(await setWebReminder(on))) return setMessage('Notifications are blocked for this site. Allow them in your browser’s site settings.')
      setWebOn(on)
    } catch (e) {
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
          {account.username ? (
            <>
              <p>Signed in as <b>{account.username}</b>. <span className="why">{SYNC_LABEL[account.status] ?? ''}</span></p>
              {account.email && <p className="why">Recovery email: {account.email}</p>}
              <div className="row">
                <button className="btn ghost sm" disabled={busy} onClick={signOut}>{busy ? 'Signing out…' : 'Sign out'}</button>
                <button className="btn ghost sm" onClick={() => setAcct(acct === 'password' ? '' : 'password')} aria-expanded={acct === 'password'}>Change password</button>
                <button className="btn ghost sm" onClick={() => setAcct(acct === 'email' ? '' : 'email')} aria-expanded={acct === 'email'}>Recovery email</button>
                <button className="btn ghost sm danger" onClick={() => setAcct(acct === 'delete' ? '' : 'delete')} aria-expanded={acct === 'delete'}>Delete account</button>
              </div>
              {acct && (
                <form className="acct-form" onSubmit={accountAction}>
                  {acct === 'delete' && <p className="bad">This erases your account and everything synced to it. It can’t be undone.</p>}
                  <input type="password" name="password" placeholder="Current password" aria-label="Current password" autoComplete="current-password" required />
                  {acct === 'password' && <input type="password" name="next" placeholder="New password, 8 characters or more" aria-label="New password" autoComplete="new-password" minLength={8} required />}
                  {acct === 'email' && <input type="email" name="email" defaultValue={account.email ?? ''} placeholder="you@example.com (leave blank to remove)" aria-label="Recovery email" autoComplete="email" />}
                  <button className={`btn sm${acct === 'delete' ? ' danger-solid' : ''}`} disabled={busy}>
                    {acct === 'delete' ? 'Delete my account' : acct === 'email' ? 'Save email' : 'Change password'}
                  </button>
                </form>
              )}
            </>
          ) : (
            <>
              <div className="row">
                <button className="btn sm" onClick={() => onSignIn('login')}>Sign in</button>
                <button className="btn ghost sm" onClick={() => onSignIn('register')}>Create account</button>
              </div>
            </>
          )}
        </section>

        {/* The bookmarks-bar button, running Stepwise locally and connecting an agent are set up from a computer. */}
        <section>
          <h2>Send pages to Stepwise</h2>
          {phone ? (
            <p className="small">On a computer, this section has a button for your bookmarks bar that sends any post here, including X articles. On your phone, copy the post’s text and paste it into Stepwise.</p>
          ) : (
            <>
              <p className="small">Drag this button to your bookmarks bar. On any post, including X articles and threads or newsletters you’re signed in to, click it to take that post in.</p>
              <div className="row"><a className="btn ghost sm" ref={(a) => a?.setAttribute('href', bookmarklet(location.origin))} onClick={(e) => e.preventDefault()} draggable="true">Send to Stepwise</a></div>
            </>
          )}
        </section>

        {!phone && (
          <section>
            <h2>AI agents</h2>
            <a className="agent-link" href="/mcp" target="_blank" rel="noreferrer">Connect an agent with MCP</a>
          </section>
        )}

        <section>
          <h2>Appearance</h2>
          <div className="setting"><span>Theme</span><Choice label="Theme" value={theme} onChange={setTheme} options={[['', 'System'], ['light', 'Light'], ['sepia', 'Sepia'], ['dark', 'Dark']]} /></div>
        </section>

        {canRemind && (
          <section>
            <h2>Daily reminder</h2>
            <div className="setting">
              <label className="check"><input type="checkbox" checked={Boolean(remind)} onChange={(e) => changeReminder(e.target.checked ? '19:00' : '')} /> Remind me every day</label>
              {remind && <input type="time" value={remind} onChange={(e) => e.target.value && changeReminder(e.target.value)} aria-label="Reminder time" style={{ width: 'auto' }} />}
            </div>
          </section>
        )}

        {canWebRemind && (
          <section>
            <h2>Reminders</h2>
            <div className="setting">
              {account.username
                ? <label className="check"><input type="checkbox" checked={webOn} onChange={(e) => changeWebReminder(e.target.checked)} /> Notify me in the morning when reviews are due</label>
                : <span>Sign in to get a note in the morning when reviews are due.</span>}
            </div>
          </section>
        )}

        {!phone && <ChatGPTSettings />}

        <section>
          <h2>Access code</h2>
          <form className="row" onSubmit={saveCode}>
            <input ref={codeRef} className="secret" autoComplete="off" autoCapitalize="off" spellCheck={false} data-1p-ignore data-lpignore="true" value={code} onChange={(e) => { setCode(e.target.value); setSaved(false) }} placeholder="Access code" aria-label="Access code" style={{ flex: 1 }} />
            <button className="btn sm">{saved ? 'Saved' : 'Save'}</button>
          </form>
        </section>

        <section>
          <h2>Your data</h2>
          <div className="row">
            <button className="btn ghost sm" onClick={() => download(data)} disabled={!data.tracks.length}>Export JSON</button>
            <button className="btn ghost sm" onClick={() => fileRef.current.click()}>Import JSON</button>
            <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files[0] && importFile(e.target.files[0])} />
          </div>
        </section>
        <InfoLinks />
        {message && <p role="status">{message}</p>}
      </div>
    </div>
  )
}
