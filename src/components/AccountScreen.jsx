import { useEffect, useRef, useState } from 'react'
import InfoLinks from './InfoLinks.jsx'

const SYNC_LABEL = { saving: 'Saving…', offline: 'Offline. Changes will save when you’re back online.', error: 'Couldn’t save just now. Retrying.' }

export default function AccountScreen({ account, mode: initial = 'login', resetToken = '', onClose, onSignedIn = onClose, page = false, closeLabel = 'Close' }) {
  // page: the sign-in is the whole page (an agent asking to connect), so it stays a centered card and a click outside does nothing.
  const [mode, setMode] = useState(initial)
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const first = useRef(null)

  useEffect(() => {
    first.current?.focus()
    const esc = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])

  function switchMode(next) {
    setMode(next)
    setError('')
    setNotice('')
  }

  async function run(fn, done = onClose) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const res = await fn()
      if (done) done()
      else {
        if (typeof res === 'string') setNotice(res)
        setBusy(false)
      }
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  function submit(e) {
    e.preventDefault()
    // Read what the fields hold now: a phone's password autofill can fill them without telling React, so state alone can say they're empty.
    const form = new FormData(e.currentTarget)
    const name = String(form.get('username') ?? '')
    const password = String(form.get('password') ?? '')
    const email = String(form.get('email') ?? '')
    setName(name); setPassword(password); setEmail(email)
    if (mode === 'forgot') {
      if (!name.trim()) return setError('Enter your username.')
      return run(() => account.requestReset(name.trim()), false)
    }
    if (mode === 'reset') {
      if (!resetToken) return setError('That reset link is missing or expired. Request a new one.')
      if (password.length < 8) return setError('Passwords are at least 8 characters.')
      return run(() => account.resetPassword(resetToken, password))
    }
    if (!name.trim()) return setError('Enter a username.')
    if (password.length < 8) return setError('Passwords are at least 8 characters.')
    run(() => account.signIn(mode, name.trim(), password, mode === 'register' ? email.trim() : ''), onSignedIn)
  }

  const register = mode === 'register'
  const forgot = mode === 'forgot'
  const reset = mode === 'reset'
  const title = register ? 'Create your account' : forgot ? 'Reset your password' : reset ? 'Set a new password' : 'Sign in'

  return (
    <div className={page ? 'auth' : 'auth settings'} role="dialog" aria-modal="true" aria-labelledby="auth-title" onClick={(e) => !page && e.target === e.currentTarget && onClose()}>
      <div className={page ? 'auth-card account-card' : 'auth-card settings-card account-card'}>
        <div className="card-head">
          <h1 id="auth-title">{account.username ? `Signed in as ${account.username}` : title}</h1>
          <button className="icon-btn" onClick={onClose} aria-label={closeLabel} title={`${closeLabel} (Esc)`}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        {account.username && reset ? (
          <>
            <p className="why">Sign out first to use this reset link.</p>
            <button className="btn wide" onClick={onClose}>Back</button>
          </>
        ) : account.username ? (
          <>
            {SYNC_LABEL[account.status] && <p className="why">{SYNC_LABEL[account.status]}</p>}
            {error && <p className="bad" role="alert">{error}</p>}
            <button ref={first} className="btn ghost wide" disabled={busy} onClick={() => run(account.signOut)}>{busy ? 'Signing out…' : 'Sign out'}</button>
          </>
        ) : (
          <form onSubmit={submit} noValidate>
            <div className="auth-fields">
              {!reset && (
                <label className="auth-field">
                  <span className="sr-only">Username</span>
                  <input ref={first} name="username" value={name} onChange={(e) => setName(e.target.value)} placeholder="Username" autoComplete="username" autoCapitalize="none" spellCheck={false} />
                </label>
              )}
              {!forgot && (
                <label className="auth-field">
                  <span className="sr-only">{reset ? 'New password' : 'Password'}</span>
                  <input ref={reset ? first : undefined} type="password" name="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={reset ? 'New password' : 'Password'} autoComplete={register || reset ? 'new-password' : 'current-password'} />
                </label>
              )}
              {register && (
                <label className="auth-field">
                  <span className="sr-only">Recovery email</span>
                  <input type="email" name="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="Recovery email (optional)" />
                </label>
              )}
            </div>
            {notice && <p className="why" role="status">{notice}</p>}
            {error && <p className="bad" role="alert">{error}</p>}
            <button className="btn wide" disabled={busy}>
              {busy ? 'One moment…' : register ? 'Create account' : forgot ? 'Send reset link' : reset ? 'Set new password' : 'Sign in'}
            </button>
            <p className="auth-switch">
              {forgot ? (
                <button type="button" className="link" onClick={() => switchMode('login')}>Back to sign in</button>
              ) : reset ? (
                <button type="button" className="link" onClick={() => switchMode('forgot')}>Request a new reset link</button>
              ) : register ? (
                <button type="button" className="link" onClick={() => switchMode('login')}>Sign in instead</button>
              ) : (
                <>
                  <button type="button" className="link" onClick={() => switchMode('forgot')}>Forgot password?</button>
                  <button type="button" className="link" onClick={() => switchMode('register')}>Create an account</button>
                </>
              )}
            </p>
          </form>
        )}
        <InfoLinks />
      </div>
    </div>
  )
}
