import { useEffect, useRef, useState } from 'react'
import { authenticate, requestReset } from '../lib/useAccount.js'
import { call } from '../lib/sync.js'
import AccountScreen from './AccountScreen.jsx'
import { Mark } from './Icons.jsx'
import InfoLinks from './InfoLinks.jsx'

const endpoint = '/oauth/authorize'
const account = { signIn: authenticate, requestReset }

export default function OAuthConsent() {
  const [csrf] = useState(() => location.hash.slice(1))
  const [request, setRequest] = useState(null)
  const [switching, setSwitching] = useState(false)
  const cancel = useRef(null)

  useEffect(() => {
    let active = true
    call(endpoint, 'POST', { csrf, decision: 'inspect' }).then(({ status, data }) => {
      if (active) setRequest(status === 200 && data.scope ? data : { error: status === 400 ? 'expired' : 'offline' })
    })
    return () => { active = false }
  }, [csrf])

  if (!request) return <div className="auth" role="status">Checking connection…</div>
  if (request.error) {
    const expired = request.error === 'expired'
    return (
      <main className="auth">
        <div className="auth-card" role="alert">
          <Mark size={44} />
          <h1>{expired ? 'Start a new connection' : 'Can’t reach Stepwise'}</h1>
          <p className="why">{expired
            ? 'This request expired, was already used, or your account changed. Return to your agent and choose Connect again.'
            : 'Check your connection and try again.'}</p>
          {!expired && <button className="btn" onClick={() => location.reload()}>Retry</button>}
        </div>
      </main>
    )
  }

  if (!request.username || switching) {
    return (
      <>
        <form ref={cancel} method="post" action={endpoint}>
          <input type="hidden" name="csrf" value={csrf} />
          <input type="hidden" name="decision" value="deny" />
        </form>
        <AccountScreen account={account} page closeLabel={switching ? 'Back' : 'Cancel'} onSignedIn={() => location.reload()}
          onClose={() => switching ? setSwitching(false) : cancel.current.requestSubmit()} />
      </>
    )
  }

  const scopes = request.scope.split(' ')
  return (
    <main className="auth">
      <form className="auth-card oauth-consent" method="post" action={endpoint}>
        <Mark size={44} />
        <h1>Connect {request.clientName}?</h1>
        <p className="why">Signed in as <strong>{request.username}</strong>.{' '}<button type="button" className="link" onClick={() => setSwitching(true)}>Switch account</button></p>
        <p>Allow <strong>{request.host}</strong> to</p>
        <ul>
          {scopes.includes('stepwise:read') && <li>Read your climbs, progress and due reviews</li>}
          {scopes.includes('stepwise:write') && <li>Save and update exercises, readings and climbs</li>}
        </ul>
        <input type="hidden" name="csrf" value={csrf} />
        <input type="hidden" name="proof" value={request.proof} />
        <button className="btn" name="decision" value="approve">Allow access</button>
        <button className="btn ghost" name="decision" value="deny">Cancel</button>
        <InfoLinks />
      </form>
    </main>
  )
}
