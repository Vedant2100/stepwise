import { useEffect, useRef, useState } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { vscodeDark, vscodeLight } from '@uiw/codemirror-theme-vscode'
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
  const [tab, setTab] = useState('tests')
  const [signIn, setSignIn] = useState('')
  const [authCode, setAuthCode] = useState('')
  const latest = useRef(code)
  const torch = exercise.runtime === 'server'
  latest.current = code

  const passed = result ? result.tests.filter((t) => t.ok).length : 0
  const total = exercise.tests.length
  const score = Math.round((passed / total) * (revealed ? 50 : 100))

  async function run() {
    setBusy(true)
    setError('')
    try {
      if (torch) {
        const res = await fetch('/api/pytorch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: latest.current, tests: exercise.tests, module: exercise.module }) })
        const data = await res.json().catch(() => ({}))
        if (res.status === 401 && data.signIn) {
          setSignIn(data.signIn)
          setBusy(false)
          return
        }
        if (!res.ok) throw new Error(data.error || `This exercise needs ${exercise.needs.join(', ')}, which couldn’t run just now. Try again.`)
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
    const res = await fetch('/api/pytorch/signin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: authCode }) })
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
    if (!runs || !active || torch) return
    const t = setTimeout(run, 1200)
    return () => clearTimeout(t)
  }, [code]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="panes code-ws">
      <section className="pane task-pane">
        <Md>{exercise.brief}</Md>
        {exercise.hints?.slice(0, hints).map((h) => <p key={h} className="nudge">{h}</p>)}
        {(exercise.hints?.length > 0 || exercise.reference) && (
          <div className="row task-actions">
            {exercise.hints?.length > 0 && (
              <button className="btn ghost sm" onClick={() => setHints(hints + 1)} disabled={hints >= exercise.hints.length}>
                {hints ? 'Another hint' : 'Show a hint'}
              </button>
            )}
            {exercise.reference && (
              <button className="btn ghost sm" onClick={() => setRevealed(true)} disabled={runs === 0 || revealed} title={runs ? '' : 'Run your code first'}>
                Solution (caps score at 50)
              </button>
            )}
          </div>
        )}
        {revealed && <Md>{'```python\n' + exercise.reference + '\n```'}</Md>}
      </section>

      <section
        className="ide"
        onKeyDownCapture={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault()
            run()
          }
        }}
      >
        <div className="ide-editor">
          <CodeMirror value={code} height="100%" style={{ height: '100%' }} extensions={extensions} theme={isDark() ? vscodeDark : vscodeLight} onChange={setCode} />
        </div>
        <div className="ide-bar">
          <button className="btn sm" title="⌘/Ctrl + Enter" onClick={run} disabled={busy}>
            {busy ? (torch ? 'Running with PyTorch…' : runs ? 'Running…' : 'Loading Python…') : 'Run tests'}
          </button>
          <p className={`score ${result ? (passed === total ? 'good' : 'bad') : ''}`}>{passed}/{total} <small>passing</small></p>
          <button className="btn sm record" onClick={() => onDone(score)} disabled={runs === 0}>Record {score}/100</button>
        </div>
        <div className="ide-panel">
          <div className="ide-tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'tests'} onClick={() => setTab('tests')}>Tests</button>
            <button role="tab" aria-selected={tab === 'console'} onClick={() => setTab('console')}>Console</button>
          </div>
          <div className="ide-out">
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
            {tab === 'tests' ? (
              <div className="tests">
                {(result?.tests ?? exercise.tests.map((t) => ({ name: t.name }))).map((t) => (
                  <div key={t.name} className={`tt ${t.ok === undefined ? 'wait' : t.ok ? 'pass' : 'fail'}`}>
                    <b>{t.ok === undefined ? '…' : t.ok ? 'pass' : 'fail'}</b>
                    {t.name}
                    {t.ok === false && <pre>{t.err}</pre>}
                  </div>
                ))}
              </div>
            ) : (
              <pre className="console">{result?.stdout ?? ''}</pre>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
