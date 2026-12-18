import { useEffect, useRef, useState } from 'react'
import { Mark } from './Icons.jsx'
import InfoLinks from './InfoLinks.jsx'

const SYNC_LABEL = { saving: 'Saving…', offline: 'Offline. Changes will save when you’re back online.', error: 'Couldn’t save just now. Retrying.' }

export default function AccountScreen({ account, mode: initial = 'login', resetToken = '', onClose, onSignedIn = onClose }) {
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
    <div className="auth" role="dialog" aria-modal="true" aria-labelledby="auth-title">
      <button className="btn ghost sm auth-close" onClick={onClose}>Back</button>
      <div className="auth-card">
        <Mark size={44} />
        {account.username && reset ? (
          <>
            <h1 id="auth-title">Signed in as {account.username}</h1>
            <p className="why">Sign out before using a reset link, so this account’s progress isn’t mixed into another one.</p>
            <button className="btn wide" onClick={onClose}>Back</button>
          </>
        ) : account.username ? (
          <>
            <h1 id="auth-title">Signed in as {account.username}</h1>
            <p className="why">{SYNC_LABEL[account.status] ?? ''}</p>
            {error && <p className="bad" role="alert">{error}</p>}
            <button ref={first} className="btn ghost wide" disabled={busy} onClick={() => run(account.signOut)}>{busy ? 'Signing out…' : 'Sign out'}</button>
          </>
        ) : (
          <form onSubmit={submit} noValidate>
            <h1 id="auth-title">{title}</h1>
            {forgot && <p className="why">Enter your username and we’ll email a reset link if you added a recovery email.</p>}
            {!reset && (
              <label>
                <span>Username</span>
                <input ref={first} value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} />
              </label>
            )}
            {!forgot && (
              <label>
                <span>{reset ? 'New password' : 'Password'}</span>
                <input ref={reset ? first : undefined} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={register || reset ? 'new-password' : 'current-password'} />
              </label>
            )}
            {register && (
              <label>
                <span>Recovery email</span>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@example.com" aria-describedby="recovery-hint" />
              </label>
            )}
            {register && (
              <p id="recovery-hint" className="why">Optional. Lets you reset a forgotten password by email.</p>
            )}
            {notice && <p className="why" role="status">{notice}</p>}
            {error && <p className="bad" role="alert">{error}</p>}
            <button className="btn wide" disabled={busy}>
              {busy ? 'One moment…' : register ? 'Create account' : forgot ? 'Send reset link' : reset ? 'Set new password' : 'Sign in'}
            </button>
            {mode === 'login' && (
              <p className="auth-switch">
                <button type="button" className="link" onClick={() => switchMode('forgot')}>Forgot password?</button>
              </p>
            )}
            <p className="auth-switch">
              {forgot ? (
                <button type="button" className="link" onClick={() => switchMode('login')}>Back to sign in</button>
              ) : reset ? (
                <button type="button" className="link" onClick={() => switchMode('forgot')}>Request a new reset link</button>
              ) : (
                <>
                  {register ? 'Already have an account?' : 'New to Stepwise?'}{' '}
                  <button type="button" className="link" onClick={() => switchMode(register ? 'login' : 'register')}>{register ? 'Sign in' : 'Create an account'}</button>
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
