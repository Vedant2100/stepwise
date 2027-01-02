import { useEffect, useState } from 'react'
import { chatgptModels, chatgptSetModels, chatgptSignIn, chatgptSignOut, chatgptStatus } from '../lib/chatgpt.js'

// Only Stepwise running locally can sign in with ChatGPT, so the hosted site shows nothing here.
export default function ChatGPTSettings() {
  const [s, setS] = useState(null)
  const [models, setModels] = useState([])
  const [error, setError] = useState(() => new URLSearchParams(location.search).get('chatgpt_error') ?? '')

  useEffect(() => { chatgptStatus().then(setS) }, [])
  useEffect(() => { if (s?.signedIn) chatgptModels().then(setModels, (e) => setError(e.message)) }, [s?.signedIn])
  if (!s) return null

  const act = (fn) => fn().then((next) => next && setS(next), (e) => setError(e.message))
  const pick = (tier) => (e) => act(() => chatgptSetModels({ quick: s.models?.quick ?? models[0]?.slug, strong: s.models?.strong ?? models[0]?.slug, [tier]: e.target.value }))
  const select = (tier, label) => (
    <label className="li">
      <span>{label}</span>
      <select value={s.models?.[tier] ?? ''} onChange={pick(tier)} aria-label={label}>
        {!s.models?.[tier] && <option value="" disabled>Choose a model</option>}
        {models.map((m) => <option key={m.slug} value={m.slug}>{m.name}</option>)}
      </select>
    </label>
  )
  return (
    <section>
      <div className="list">
        {error && <p className="bad li-note" role="alert">{error}</p>}
        {!s.signedIn ? (
          <>
            <button className="li accent" onClick={() => act(chatgptSignIn)}>Sign in with ChatGPT</button>
            <p className="li-note">Use your ChatGPT Plus or Pro plan for every model call.</p>
          </>
        ) : (
          <>
            {!s.canSpend && <p className="bad li-note">This sign-in didn’t allow using your plan. Sign out and sign in again, and allow it.</p>}
            {select('quick', 'Quick tasks')}
            {select('strong', 'Planning and grading')}
            <button className="li accent" onClick={() => act(chatgptSignOut)}>Sign out of ChatGPT</button>
          </>
        )}
      </div>
    </section>
  )
}
