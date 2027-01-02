import { useEffect, useRef, useState } from 'react'
import CodeMirror, { EditorView } from '@uiw/react-codemirror'
import { vscodeDark } from '@uiw/codemirror-theme-vscode'
import { tokyoNight } from '@uiw/codemirror-theme-tokyo-night'
import { githubDark, githubLight } from '@uiw/codemirror-theme-github'
import { dracula } from '@uiw/codemirror-theme-dracula'
import { oneDark } from '@codemirror/theme-one-dark'
import { python } from '@codemirror/lang-python'
import Md from '../components/Md.jsx'
import Brief from '../components/Brief.jsx'
import { runTests } from '../lib/runner.js'
import Record from '../components/Record.jsx'
import { EDITOR_MATCH, EDITOR_THEME_KEY } from '../lib/editorTheme.js'
import { Check } from '../components/Act.jsx'
import { yourCode } from '../lib/yourcode.js'

const extensions = [python(), EditorView.lineWrapping]
const THEMES = {
  'Tokyo Night': { ext: tokyoNight, bg: '#1a1b26', ink: '#c0caf5', mute: '#737aa2', line: '#292e42' },
  'One Dark': { ext: oneDark, bg: '#282c34', ink: '#abb2bf', mute: '#7f848e', line: '#3a3f4b' },
  Dracula: { ext: dracula, bg: '#282a36', ink: '#f8f8f2', mute: '#7a86b6', line: '#44475a' },
  'GitHub Dark': { ext: githubDark, bg: '#0d1117', ink: '#c9d1d9', mute: '#8b949e', line: '#30363d' },
  'VS Code Dark+': { ext: vscodeDark, bg: '#1e1e1e', ink: '#d4d4d4', mute: '#9d9d9d', line: '#333333' },
  'GitHub Light': { ext: githubLight, bg: '#ffffff', ink: '#24292f', mute: '#6e7781', line: '#d0d7de' },
}
const THEME_KEY = EDITOR_THEME_KEY
const MATCH = EDITOR_MATCH
const appDark = () => {
  const t = document.documentElement.dataset.theme
  return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
}

export default function CodeWorkspace({ exercise, onDone, active }) {
  const [code, setCode] = useState(yourCode(exercise.starter || ''))
  const [result, setResult] = useState(null)
  const [runs, setRuns] = useState(0)
  const [hints, setHints] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('tests')
  const [themeName] = useState(() => (THEMES[localStorage.getItem(THEME_KEY)] ? localStorage.getItem(THEME_KEY) : MATCH))
  const theme = THEMES[themeName] ?? { ext: appDark() ? githubDark : githubLight, bg: 'var(--surface)', ink: 'var(--ink)', mute: 'var(--mute)', line: 'var(--line)', native: true }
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
        <Brief>{exercise.brief}</Brief>
        {exercise.hints?.slice(0, hints).map((h) => <div key={h} className="nudge"><Md>{h}</Md></div>)}
        {(exercise.hints?.length > 0 || exercise.reference) && (
          <details className="more-menu task-actions">
            <summary aria-label="Hint or solution" title="Hint or solution">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></svg>
            </summary>
            <div className="more-list">
              {exercise.hints?.length > 0 && (
                <button onClick={(e) => { setHints(hints + 1); e.currentTarget.closest('details').open = false }} disabled={hints >= exercise.hints.length}>
                  {hints ? 'Another hint' : 'Show a hint'}
                </button>
              )}
              {exercise.reference && (
                <button onClick={(e) => { setRevealed(true); e.currentTarget.closest('details').open = false }} disabled={runs === 0 || revealed} title={runs ? '' : 'Unlocks after your first run'}>
                  Solution (caps score at 50)
                </button>
              )}
            </div>
          </details>
        )}
        {revealed && <Md>{'```python\n' + exercise.reference + '\n```'}</Md>}
      </section>

      <section
        className={`ide${theme.native ? ' native' : ''}`}
        style={{ '--ide-bg': theme.bg, '--ide-ink': theme.ink, '--ide-mute': theme.mute, '--ide-line': theme.line }}
        onKeyDownCapture={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault()
            run()
          }
        }}
      >
        <div className="ide-editor">
          <CodeMirror value={code} height="100%" style={{ height: '100%' }} extensions={extensions} theme={theme.ext} onChange={setCode} />
        </div>
        <div className="ide-bar">
          <Check label="Run tests" className="run" busy={busy} onClick={run} disabled={busy} />
          <p className={`score ${result ? (passed === total ? 'good' : 'bad') : ''}`}>{busy ? <small>{torch ? 'Running with PyTorch…' : runs ? 'Running…' : 'Loading Python…'}</small> : <>{passed}/{total} <small>passing</small></>}</p>
          {runs > 0 && <Record className="btn sm record" onClick={() => onDone(score)}>Record {score}/100</Record>}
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
                    <Md inline>{t.name}</Md>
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
