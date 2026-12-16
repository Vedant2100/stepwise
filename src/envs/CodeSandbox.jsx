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
      setResult(await runTests(latest.current, exercise.tests, exercise.module))
      setRuns((n) => n + 1)
    } catch (e) {
      setError(e.message)
    }
    setBusy(false)
  }

  function openColab() {
    const lines = (t) => t.split('\n').map((l, i, all) => (i < all.length - 1 ? `${l}\n` : l))
    const cell = (source, type = 'code') => ({ cell_type: type, metadata: {}, source: lines(source), ...(type === 'code' && { outputs: [], execution_count: null }) })
    const notebook = {
      nbformat: 4,
      nbformat_minor: 5,
      metadata: { kernelspec: { name: 'python3', display_name: 'Python 3' } },
      cells: [
        cell(`# ${exercise.title}\n\n${exercise.brief}`, 'markdown'),
        cell("import os\nos.makedirs('ex', exist_ok=True)\nopen('ex/__init__.py', 'w').close()"),
        cell(`%%writefile ex/${exercise.module}\n${latest.current}`),
        cell(`%%writefile ex/${exercise.testFile.name}\n${exercise.testFile.text}`),
        cell(`!python -m pytest -q ex/${exercise.testFile.name}`),
      ],
    }
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(new Blob([JSON.stringify(notebook, null, 1)], { type: 'application/x-ipynb+json' })),
      download: `${exercise.title.replace(/[^\w]+/g, '-').toLowerCase()}.ipynb`,
    })
    a.click()
    URL.revokeObjectURL(a.href)
    window.open('https://colab.research.google.com/', '_blank', 'noopener')
    setRuns((n) => n + 1)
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
          <button className="btn ghost sm" onClick={() => setRevealed(true)} disabled={runs === 0 || revealed} title={runs ? '' : 'Run your code first'}>
            Solution (caps score at 50)
          </button>
        </div>
        {revealed && <Md>{'```python\n' + exercise.reference + '\n```'}</Md>}
      </section>

      <section
        className="pane flush"
        onKeyDownCapture={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !colab) {
            e.preventDefault()
            run()
          }
        }}
      >
        <div className="grow" style={{ overflow: 'auto' }}>
          <CodeMirror value={code} height="100%" style={{ height: '100%' }} extensions={extensions} theme={isDark() ? 'dark' : 'light'} onChange={setCode} />
        </div>
        <div className="tbar">
          {colab
            ? <button className="btn sm" onClick={openColab}>Open in Colab</button>
            : <button className="btn sm" title="⌘/Ctrl + Enter" onClick={run} disabled={busy}>{busy ? (runs ? 'Running…' : 'Loading Python…') : 'Run tests'}</button>}
        </div>
      </section>

      <section className="pane">
        <p className="label">Tests</p>
        {colab
          ? <p className="nudge">Needs {exercise.needs.join(', ')}, which can’t run in the browser. Open in Colab downloads a notebook with your code and these tests; upload it in Colab and run all cells.</p>
          : <p className={`score ${result ? (passed === total ? 'good' : 'bad') : ''}`} style={{ fontSize: 26 }}>{passed}/{total} <small>passing</small></p>}
        {error && <p className="bad">{error}</p>}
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
        {colab
          ? <div className="row" style={{ margin: 0 }}>
              <button className="btn" onClick={() => onDone(revealed ? 50 : 100)} disabled={runs === 0}>All passed in Colab</button>
              <button className="btn ghost" onClick={() => onDone(0)} disabled={runs === 0}>Not yet</button>
            </div>
          : <button className="btn" onClick={() => onDone(score)} disabled={runs === 0}>Record {score}/100</button>}
      </section>
    </div>
  )
}
