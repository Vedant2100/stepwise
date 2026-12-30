import { useEffect, useRef, useState } from 'react'
import { bookmarklet } from '../lib/capture.js'
import { canShareTo, install, useInstall } from '../lib/install.js'
import { ACCESS_KEY } from '../lib/llm.js'
import ChatGPTSettings from './ChatGPTSettings.jsx'
import { usePhone } from '../lib/usePhone.js'
import { download, parseData } from '../lib/storage.js'
import { REMINDER_KEY, canRemind, canWebRemind, setReminder, setWebReminder, webReminderOn } from '../lib/reminder.js'
import InfoLinks from './InfoLinks.jsx'

const SYNC_LABEL = { saving: 'Saving…', offline: 'Offline. Changes will save when you’re back online.', error: 'Not saved to your account yet. Trying again.', refused: 'Not saved to your account.' }

const Chevron = () => <svg className="chev" width="8" height="13" viewBox="0 0 8 13" aria-hidden="true"><path d="M1.5 1.5 6.5 6.5 1.5 11.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
import { EDITOR_MATCH, EDITOR_THEMES, EDITOR_THEME_KEY } from '../lib/editorTheme.js'

export default function SettingsScreen({ data, changeTracks, account, theme, setTheme, setDreaming, onSignIn, focus, onClose }) {
  const phone = usePhone()
  const installState = useInstall()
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
          <div className="list">
            {account.username ? (
              <>
                <div className="li"><span>Signed in as <b>{account.username}</b></span>{SYNC_LABEL[account.status] && <small>{SYNC_LABEL[account.status]}</small>}</div>
                {account.status === 'refused' && account.syncError && <p className="bad li-note" role="status">{account.syncError}</p>}
                <button className="li go" onClick={() => setAcct(acct === 'password' ? '' : 'password')} aria-expanded={acct === 'password'}>Change password<Chevron /></button>
                <button className="li go" onClick={() => setAcct(acct === 'email' ? '' : 'email')} aria-expanded={acct === 'email'}>Recovery email<small>{account.email ?? 'None'}</small><Chevron /></button>
                <button className="li accent" disabled={busy} onClick={signOut}>{busy ? 'Signing out…' : 'Sign out'}</button>
                <button className="li danger" onClick={() => setAcct(acct === 'delete' ? '' : 'delete')} aria-expanded={acct === 'delete'}>Delete account</button>
              </>
            ) : (
              <>
                <button className="li accent" onClick={() => onSignIn('login')}>Sign in</button>
                <button className="li accent" onClick={() => onSignIn('register')}>Create account</button>
              </>
            )}
          </div>
          {account.username && acct && (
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
                ? <label className="li"><span>Morning note when reviews are due</span><input type="checkbox" role="switch" className="switch" checked={webOn} onChange={(e) => changeWebReminder(e.target.checked)} aria-label="Notify me in the morning when reviews are due" /></label>
                : <button className="li go" onClick={() => onSignIn('login')}>Morning note when reviews are due<small>Sign in</small><Chevron /></button>)}
            </div>
          </section>
        )}

        {setDreaming && <section>
          <h2>Library</h2>
          <div className="list">
            {account.username
              ? <label className="li"><span>Background dreaming</span><input type="checkbox" role="switch" className="switch" checked={Boolean(data.prefs?.dreaming)} onChange={(e) => setDreaming(e.target.checked)} aria-label="Background dreaming" /></label>
              : <button className="li go" onClick={() => onSignIn('login')}>Background dreaming<small>Sign in</small><Chevron /></button>}
            <p className="li-note">Prepare source-linked distillations while the app is closed. This uses the hosted AI and requires account sync. Original links remain in Library; no mastery is credited until you practise.</p>
          </div>
        </section>}
        {(!phone || canShareTo()) && (
          <section>
            <h2>Send pages to Stepwise</h2>
            <div className="list">
              {!phone && (
                <div className="li">
                  <span>Drag this to your bookmarks bar</span>
                  <a className="drag-chip" ref={(a) => a?.setAttribute('href', bookmarklet(location.origin))} onClick={(e) => e.preventDefault()} draggable="true" title="Drag to your bookmarks bar, then click it on any page to add that page">Send to Stepwise</a>
                </div>
              )}
              {phone && installState === 'installed' && <div className="li"><span>In your browser, tap Share, then Stepwise</span></div>}
              {phone && installState === 'offer' && <button className="li go" onClick={() => install()}>Add Stepwise to your Share menu<Chevron /></button>}
              {phone && installState === 'menu' && <div className="li"><span>Install Stepwise from your browser’s menu, then pick it under Share</span></div>}
            </div>
          </section>
        )}

        {!phone && (
          <section>
            <h2>AI agents</h2>
            <div className="list">
              <a className="li go" href="/mcp" target="_blank" rel="noreferrer">Connect an agent with MCP<Chevron /></a>
            </div>
          </section>
        )}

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
