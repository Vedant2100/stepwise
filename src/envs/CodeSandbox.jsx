import { useEffect, useRef, useState } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { python } from '@codemirror/lang-python'
import Md from '../components/Md.jsx'
import { runTests } from '../lib/runner.js'

const extensions = [python()]
const isDark = () => {
  const t = document.documentElement.dataset.theme
  return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
}

export default function CodeWorkspace({ exercise, onDone, active }) {
  const [code, setCode] = useState(exercise.starter || '')
  const [result, setResult] = useState(null)
  const [runs, setRuns] = useState(0)
  const [hints, setHints] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [signIn, setSignIn] = useState('')
  const [authCode, setAuthCode] = useState('')
  const latest = useRef(code)
  const colab = exercise.runtime === 'colab'
  latest.current = code

  const passed = result ? result.tests.filter((t) => t.ok).length : 0
  const total = exercise.tests.length
  const score = Math.round((passed / total) * (revealed ? 50 : 100))

  async function run() {
    setBusy(true)
    setError('')
    try {
      if (colab) {
        const res = await fetch('/api/colab', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: latest.current, tests: exercise.tests, module: exercise.module }) })
        const data = await res.json().catch(() => ({}))
        if (res.status === 401 && data.signIn) {
          setSignIn(data.signIn)
          setBusy(false)
          return
        }
        if (!res.ok) throw new Error(res.status === 404 ? `This exercise needs ${exercise.needs.join(', ')}, so it runs on Google Colab. That works in the version on your computer: run npx getstepwise with the Colab CLI installed (uv tool install google-colab-cli).` : data.error || 'Colab didn’t answer.')
        setResult(data)
      } else {
        setResult(await runTests(latest.current, exercise.tests, exercise.module))
      }
      setRuns((n) => n + 1)
    } catch (e) {
      setError(e.message)
    }
    setBusy(false)
  }

  async function finishSignIn(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const res = await fetch('/api/colab/signin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: authCode }) })
    const data = await res.json().catch(() => ({}))
    setSignIn('')
    setAuthCode('')
    if (!res.ok) {
      setError(data.error || 'Google didn’t accept that code.')
      setBusy(false)
      return
    }
    run()
  }

  useEffect(() => {
    if (!runs || !active || colab) return
    const t = setTimeout(run, 1200)
    return () => clearTimeout(t)
  }, [code]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="panes three">
      <section className="pane">
        <p className="label">Task</p>
        <Md>{exercise.brief}</Md>
        <p className="label">Hints</p>
        {exercise.hints?.slice(0, hints).map((h) => <p key={h} className="nudge">{h}</p>)}
        <div className="row" style={{ margin: 0 }}>
          <button className="btn ghost sm" onClick={() => setHints(hints + 1)} disabled={hints >= (exercise.hints?.length ?? 0)}>
            {hints ? 'Another hint' : 'Show a hint'}
          </button>
          {exercise.reference && (
            <button className="btn ghost sm" onClick={() => setRevealed(true)} disabled={runs === 0 || revealed} title={runs ? '' : 'Run your code first'}>
              Solution (caps score at 50)
            </button>
          )}
        </div>
        {revealed && <Md>{'```python\n' + exercise.reference + '\n```'}</Md>}
      </section>

      <section
        className="pane flush"
        onKeyDownCapture={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault()
            run()
          }
        }}
      >
        <div className="grow" style={{ overflow: 'auto' }}>
          <CodeMirror value={code} height="100%" style={{ height: '100%' }} extensions={extensions} theme={isDark() ? 'dark' : 'light'} onChange={setCode} />
        </div>
        <div className="tbar">
          <button className="btn sm" title="⌘/Ctrl + Enter" onClick={run} disabled={busy}>
            {busy ? (colab ? 'Running on Colab…' : runs ? 'Running…' : 'Loading Python…') : colab ? 'Run tests on Colab' : 'Run tests'}
          </button>
        </div>
      </section>

      <section className="pane">
        <p className="label">Tests</p>
        <p className={`score ${result ? (passed === total ? 'good' : 'bad') : ''}`} style={{ fontSize: 26 }}>{passed}/{total} <small>passing</small></p>
        {error && <p className="bad">{error}</p>}
        {signIn && (
          <form className="colab-signin" onSubmit={finishSignIn}>
            <p>Colab needs your Google account.</p>
            <a className="btn sm" href={signIn} target="_blank" rel="noreferrer">Sign in with Google</a>
            <input value={authCode} onChange={(e) => setAuthCode(e.target.value)} placeholder="Paste the code Google shows" aria-label="Google authorization code" autoComplete="off" />
            <button className="btn sm" disabled={!authCode.trim() || busy}>Continue</button>
          </form>
        )}
        {result?.setup && <pre className="bad">{result.setup}</pre>}
        <div className="tests">
          {(result?.tests ?? exercise.tests.map((t) => ({ name: t.name }))).map((t) => (
            <div key={t.name} className={`tt ${t.ok === undefined ? 'wait' : t.ok ? 'pass' : 'fail'}`}>
              <b>{t.ok === undefined ? '…' : t.ok ? 'pass' : 'fail'}</b>
              {t.name}
              {t.ok === false && <pre>{t.err}</pre>}
            </div>
          ))}
        </div>
        <p className="label">Console</p>
        <pre className="grow" style={{ minHeight: 60 }}>{result?.stdout || ' '}</pre>
        <button className="btn" onClick={() => onDone(score)} disabled={runs === 0}>Record {score}/100</button>
      </section>
    </div>
  )
}
