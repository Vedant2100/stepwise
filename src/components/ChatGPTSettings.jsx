import { useEffect, useState } from 'react'
import { chatgptModels, chatgptSetModels, chatgptSignIn, chatgptSignOut, chatgptStatus } from '../lib/chatgpt.js'

// Only on Stepwise running locally: sign in with ChatGPT, then pick a model for quick tasks and one for
// tasks that need judgment (planning, writing and grading exercises).
const INSTALL = 'npx @vedant2100/stepwise'

// On the hosted site: how to run Stepwise on your own computer, where ChatGPT sign-in works.
function RunLocally() {
  const [copied, setCopied] = useState(false)
  const copy = () => navigator.clipboard.writeText(INSTALL).then(() => setCopied(true), () => {})
  return (
    <section>
      <h2>Use your ChatGPT plan</h2>
      <p className="why">Run Stepwise on your computer, then sign in with ChatGPT in its Settings. Needs Node.js 22 or later.</p>
      <div className="setting install"><code>{INSTALL}</code><button className="btn ghost sm" onClick={copy}>{copied ? 'Copied' : 'Copy command'}</button></div>
      <p className="why"><a href="https://www.npmjs.com/package/@vedant2100/stepwise" target="_blank" rel="noreferrer">Published from this project’s source by GitHub Actions, with signed provenance</a></p>
    </section>
  )
}

export default function ChatGPTSettings() {
  const [s, setS] = useState(null)
  const [models, setModels] = useState([])
  const [error, setError] = useState(() => new URLSearchParams(location.search).get('chatgpt_error') ?? '')

  useEffect(() => { chatgptStatus().then(setS) }, [])
  useEffect(() => { if (s?.signedIn) chatgptModels().then(setModels, (e) => setError(e.message)) }, [s?.signedIn])
  if (!s) return <RunLocally />

  const act = (fn) => fn().then((next) => next && setS(next), (e) => setError(e.message))
  const pick = (tier) => (e) => act(() => chatgptSetModels({ quick: s.models?.quick ?? models[0]?.slug, strong: s.models?.strong ?? models[0]?.slug, [tier]: e.target.value }))
  const select = (tier, label) => (
    <label className="setting">
      <span>{label}</span>
      <select value={s.models?.[tier] ?? ''} onChange={pick(tier)} aria-label={label}>
        {!s.models?.[tier] && <option value="" disabled>Choose a model</option>}
        {models.map((m) => <option key={m.slug} value={m.slug}>{m.name}</option>)}
      </select>
    </label>
  )
  return (
    <section>
      <h2>ChatGPT</h2>
      {error && <p className="bad" role="alert">{error}</p>}
      {!s.signedIn ? (
        <div className="setting"><span>Use your ChatGPT Plus or Pro plan for every model call.</span><button className="btn sm" onClick={() => act(chatgptSignIn)}>Sign in with ChatGPT</button></div>
      ) : (
        <>
          {!s.canSpend && <p className="bad">This sign-in didn’t allow using your plan. Sign out and sign in again, and allow it.</p>}
          {select('quick', 'Quick tasks')}
          {select('strong', 'Planning and grading')}
          <div className="row"><button className="btn ghost sm" onClick={() => act(chatgptSignOut)}>Sign out of ChatGPT</button></div>
        </>
      )}
    </section>
  )
}
