import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { ENV_SPECS, validateExercise } from '../src/lib/schemas.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const HARNESS_TESTS = readFileSync(join(ROOT, 'src/lib/harness.py'), 'utf8')
const HARNESS_RUN = readFileSync(join(ROOT, 'src/lib/harness_run.py'), 'utf8')
const HARNESS_CELL = readFileSync(join(ROOT, 'src/lib/harness_cell.py'), 'utf8')

const MARKER = '__STEPWISE_MCP_RESULT__'
const PYTHON_TIMEOUT = 10_000
const NOTEBOOK_TIMEOUT = 15_000

const PY_RUNNER = `
import sys, json

payload = json.loads(sys.stdin.read())
kind = payload["kind"]
harness = payload["harness"]

def exec_harness(code, ns):
    lines = code.rstrip().splitlines()
    last = lines[-1]
    body = "\\n".join(lines[:-1]) + "\\n__out__ = " + last + "\\n"
    exec(compile(body, "<harness>", "exec"), ns)
    return json.loads(ns["__out__"])

if kind == "tests":
    ns = {"USER": payload["code"], "TESTS_JSON": json.dumps(payload["tests"]), "MODULE": payload.get("module", "")}
    res = exec_harness(harness, ns)
elif kind == "run":
    ns = {"CODE": payload["code"]}
    res = exec_harness(harness, ns)
elif kind == "notebook":
    ns = {"_NOTEBOOKS": {}}
    setup_ns = {**ns, "NB": "verify", "MODE": "run", "CODE": payload["setup"]}
    setup_res = exec_harness(harness, setup_ns)
    ns["_NOTEBOOKS"] = setup_ns["_NOTEBOOKS"]
    tasks_res = []
    if not setup_res.get("error"):
        for t in payload["tasks"]:
            sol_ns = {"_NOTEBOOKS": ns["_NOTEBOOKS"], "NB": "verify", "MODE": "run", "CODE": t["solution"]}
            sol_res = exec_harness(harness, sol_ns)
            if sol_res.get("error"):
                tasks_res.append({"ok": False, "stage": "solution", "error": sol_res["error"]})
                continue
            chk_ns = {"_NOTEBOOKS": ns["_NOTEBOOKS"], "NB": "verify", "MODE": "check", "CODE": t["check"]}
            chk_res = exec_harness(harness, chk_ns)
            if chk_res.get("error"):
                tasks_res.append({"ok": False, "stage": "check", "error": chk_res["error"]})
            else:
                tasks_res.append({"ok": True})
    res = {"setup": setup_res, "tasks": tasks_res}
else:
    raise ValueError("unknown kind")

sys.stdout.write("\\n${MARKER}" + json.dumps(res) + "\\n")
`

let pythonBinCache = undefined

async function runPython(payload, timeout = PYTHON_TIMEOUT) {
  if (pythonBinCache === undefined) {
    pythonBinCache = null
    for (const candidate of [process.env.STEPWISE_PYTHON, 'python3', 'python'].filter(Boolean)) {
      const ok = await new Promise((resolve) => {
        const p = spawn(candidate, ['-c', 'import sys; print(sys.version_info[0])'], { stdio: ['ignore', 'pipe', 'ignore'] })
        let out = ''
        p.stdout.on('data', (d) => { out += d })
        p.on('error', () => resolve(false))
        p.on('close', (code) => resolve(code === 0 && out.trim() === '3'))
      })
      if (ok) { pythonBinCache = candidate; break }
    }
  }
  const bin = pythonBinCache
  if (!bin) return { unavailable: true, error: 'python3 is not available on this host.' }
  const dir = mkdtempSync(join(tmpdir(), 'sw-mcp-'))
  try {
    return await new Promise((resolve) => {
      const proc = spawn(bin, ['-I', '-c', PY_RUNNER], {
        cwd: dir,
        env: { PATH: process.env.PATH ?? '', STEPWISE_EX: dir, MPLBACKEND: 'Agg', PYTHONNOUSERSITE: '1' },
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      let out = ''
      let err = ''
      let killed = false
      const timer = setTimeout(() => {
        killed = true
        proc.kill('SIGKILL')
      }, timeout)
      proc.stdout.on('data', (d) => { if (out.length < 200_000) out += d })
      proc.stderr.on('data', (d) => { if (err.length < 20_000) err += d })
      proc.on('error', (e) => { clearTimeout(timer); resolve({ error: e.message }) })
      proc.on('close', () => {
        clearTimeout(timer)
        if (killed) return resolve({ error: `Python execution timed out after ${Math.round(timeout / 1000)}s.` })
        const idx = out.lastIndexOf(MARKER)
        if (idx < 0) return resolve({ error: err.trim() || 'Python runner produced no result.' })
        try {
          resolve({ result: JSON.parse(out.slice(idx + MARKER.length).trim()) })
        } catch {
          resolve({ error: 'Python runner returned malformed JSON.' })
        }
      })
      proc.stdin.end(JSON.stringify(payload))
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const missingModule = (text, needs = []) => {
  const m = String(text ?? '').match(/ModuleNotFoundError: No module named '([^']+)'/)
  return m && (needs.includes(m[1]) || ['torch', 'numpy', 'pandas', 'matplotlib'].includes(m[1])) ? m[1] : null
}

export async function verifyExercisePayload(env, raw, { allowExec = true, dropFailing = false, pytorchUrl = null } = {}) {
  const schema = validateExercise(env, raw)
  if (!schema.ok) {
    return { ok: false, env, taskType: ENV_SPECS[env]?.taskType ?? null, runtimeChecked: false, errors: schema.errors, warnings: schema.warnings }
  }
  const ex = schema.normalized
  const warnings = [...schema.warnings]
  const errors = []
  const kind = ENV_SPECS[env].verification

  if (kind === 'schema-only') {
    return { ok: true, env, taskType: ENV_SPECS[env].taskType, runtimeChecked: false, errors, warnings, exercise: ex }
  }

  if (!allowExec) {
    return {
      ok: true,
      env,
      taskType: ENV_SPECS[env].taskType,
      runtimeChecked: false,
      errors,
      warnings: [...warnings, 'Runtime execution verification is disabled on this transport; structural validation passed and Stepwise will verify in-browser on open.'],
      exercise: ex,
    }
  }

  if (env === 'sim') {
    const ctx = vm.createContext({ Math }, { codeGeneration: { strings: false, wasm: false } })
    let fn
    try {
      fn = vm.runInContext(`"use strict"; (function(p) { ${ex.compute}\n })`, ctx, { timeout: 200 })
    } catch (e) {
      return { ok: false, env, taskType: 'intuition', runtimeChecked: true, errors: [`sim.compute syntax error: ${e.message}`], warnings, stats: {}, exercise: ex }
    }
    const presets = [
      ['default', Object.fromEntries(ex.params.map((q) => [q.name, q.value]))],
      ['min', Object.fromEntries(ex.params.map((q) => [q.name, q.min]))],
      ['max', Object.fromEntries(ex.params.map((q) => [q.name, q.max]))],
    ]
    const samples = {}
    for (const [label, p] of presets) {
      let out
      try {
        const call = vm.runInContext('(fn, p) => fn(p)', ctx, { timeout: 200 })
        out = call(fn, { ...p })
      } catch (e) {
        return { ok: false, env, taskType: 'intuition', runtimeChecked: true, errors: [`sim.compute failed at ${label} params: ${e.message}`], warnings, stats: {}, exercise: ex }
      }
      const vals = out && Array.isArray(out.values) ? out.values.map(Number) : []
      if (!vals.length || vals.length > 24 || vals.some((v) => !Number.isFinite(v))) {
        return { ok: false, env, taskType: 'intuition', runtimeChecked: true, errors: [`sim.compute at ${label} params must return { labels, values } with 1-24 finite numbers.`], warnings, stats: {}, exercise: ex }
      }
      samples[label] = { count: vals.length, labels: (out.labels ?? []).slice(0, 6), values: vals.slice(0, 6).map((v) => +v.toFixed(4)) }
    }
    return { ok: true, env, taskType: 'intuition', runtimeChecked: true, errors, warnings, stats: { samples }, exercise: ex }
  }

  if (env === 'code') {
    let run = await runPython({ kind: 'tests', harness: HARNESS_TESTS, code: ex.reference, tests: ex.tests, module: ex.module ?? '' })
    let sandboxed = false
    if ((run.unavailable || (run.result?.setup && missingModule(run.result.setup, ex.needs) && ex.runtime === 'server')) && pytorchUrl && ex.runtime === 'server') {
      try {
        const resp = await fetch(pytorchUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'user-agent': 'StepwiseMCP/1.0' },
          body: JSON.stringify({ code: ex.reference, tests: ex.tests, module: ex.module ?? '' }),
          signal: AbortSignal.timeout(120_000),
        })
        const data = await resp.json().catch(() => null)
        if (resp.ok && data && Array.isArray(data.tests)) {
          run = { result: data }
          sandboxed = true
        } else {
          warnings.push(`PyTorch sandbox returned HTTP ${resp.status}: ${data?.error || 'unavailable'}.`)
        }
      } catch (e) {
        warnings.push(`Could not reach PyTorch sandbox: ${e.message}`)
      }
    }
    if (run.unavailable) return { ok: true, env, taskType: 'skill', runtimeChecked: false, errors, warnings: [...warnings, run.error], exercise: ex }
    if (run.error) return { ok: false, env, taskType: 'skill', runtimeChecked: true, errors: [run.error], warnings, exercise: ex }
    const res = run.result
    if (res.setup) {
      const missing = missingModule(res.setup, ex.needs)
      if (missing && ex.runtime === 'server') {
        return { ok: true, env, taskType: 'skill', runtimeChecked: false, errors, warnings: [...warnings, `Local python3 lacks "${missing}"; Stepwise will run this exercise on its server sandbox.`], exercise: ex }
      }
      return { ok: false, env, taskType: 'skill', runtimeChecked: true, errors: [`Reference solution failed to run: ${res.setup}`], warnings, exercise: ex }
    }
    const passed = res.tests.filter((t) => t.ok)
    const failed = res.tests.filter((t) => !t.ok)
    if (failed.length && !dropFailing) {
      for (const t of failed) errors.push(`Test "${t.name}" failed on reference solution: ${t.err}`)
    }
    const keptTests = dropFailing ? ex.tests.filter((_, i) => res.tests[i]?.ok) : ex.tests
    if (passed.length < 2) errors.push(`Only ${passed.length} test(s) passed on the reference solution; Stepwise requires at least 2 passing tests.`)
    return {
      ok: errors.length === 0,
      env,
      taskType: 'skill',
      runtimeChecked: true,
      errors,
      warnings: dropFailing && failed.length ? [...warnings, `Dropped ${failed.length} failing test(s).`] : warnings,
      stats: { passed: passed.length, total: ex.tests.length, ...(sandboxed ? { sandbox: 'pytorch' } : {}), tests: res.tests },
      exercise: dropFailing ? { ...ex, tests: keptTests } : ex,
    }
  }

  if (env === 'readcode') {
    const snippets = []
    for (const [i, s] of ex.snippets.entries()) {
      const run = await runPython({ kind: 'run', harness: HARNESS_RUN, code: s.code })
      if (run.unavailable) return { ok: true, env, taskType: 'reading', runtimeChecked: false, errors, warnings: [...warnings, run.error], exercise: ex }
      if (run.error || run.result?.error) {
        errors.push(`Snippet ${i + 1} failed: ${run.error || run.result.error}`)
      } else if (!run.result.stdout.trim()) {
        errors.push(`Snippet ${i + 1} printed nothing; every readcode snippet must print output.`)
      } else {
        snippets.push({ ...s, output: run.result.stdout })
      }
    }
    if (snippets.length < 2 && errors.length === 0) errors.push('readcode requires at least 2 runnable snippets that print output.')
    let debug = ex.debug
    let debugStats = null
    if (debug) {
      const fixed = await runPython({ kind: 'tests', harness: HARNESS_TESTS, code: debug.reference, tests: debug.tests, module: '' })
      const buggy = await runPython({ kind: 'tests', harness: HARNESS_TESTS, code: debug.buggy, tests: debug.tests, module: '' })
      if (fixed.error || fixed.result?.setup) errors.push(`readcode.debug reference failed: ${fixed.error || fixed.result.setup}`)
      else if (fixed.result.tests.some((t) => !t.ok)) {
        for (const t of fixed.result.tests.filter((x) => !x.ok)) errors.push(`readcode.debug test "${t.name}" failed on reference: ${t.err}`)
      }
      if (buggy.error || buggy.result?.setup) errors.push(`readcode.debug buggy code raised setup error (must define the function and fail a test): ${buggy.error || buggy.result.setup}`)
      else if (buggy.result.tests.every((t) => t.ok)) errors.push('readcode.debug buggy version passed all tests; at least one test must fail on buggy code.')
      debugStats = { referencePassed: fixed.result?.tests?.filter((t) => t.ok).length ?? 0, buggyFailed: buggy.result?.tests?.filter((t) => !t.ok).length ?? 0, total: debug.tests.length }
    }
    return {
      ok: errors.length === 0,
      env,
      taskType: 'reading',
      runtimeChecked: true,
      errors,
      warnings,
      stats: { snippets: snippets.length, debug: debugStats },
      exercise: { snippets: snippets.length ? snippets : ex.snippets, debug },
    }
  }

  if (env === 'trace') {
    const run = await runPython({ kind: 'run', harness: HARNESS_RUN, code: ex.code })
    if (run.unavailable) return { ok: true, env, taskType: 'algorithm', runtimeChecked: false, errors, warnings: [...warnings, run.error], exercise: ex }
    if (run.error || run.result?.error) return { ok: false, env, taskType: 'algorithm', runtimeChecked: true, errors: [`Trace code failed: ${run.error || run.result.error}`], warnings, exercise: ex }
    const steps = (run.result.trace ?? []).slice(0, 30)
    if (steps.length < 2) return { ok: false, env, taskType: 'algorithm', runtimeChecked: true, errors: [`Trace code recorded ${steps.length} trace() call(s); Stepwise requires at least 2.`], warnings, exercise: ex }
    return {
      ok: true,
      env,
      taskType: 'algorithm',
      runtimeChecked: true,
      errors,
      warnings,
      stats: { traceSteps: steps.length },
      exercise: { ...ex, steps, output: run.result.stdout },
    }
  }

  if (env === 'notebook') {
    const run = await runPython({ kind: 'notebook', harness: HARNESS_CELL, setup: ex.setup, tasks: ex.tasks }, NOTEBOOK_TIMEOUT)
    if (run.unavailable) return { ok: true, env, taskType: 'data', runtimeChecked: false, errors, warnings: [...warnings, run.error], exercise: ex }
    if (run.error) return { ok: false, env, taskType: 'data', runtimeChecked: true, errors: [run.error], warnings, exercise: ex }
    const { setup, tasks } = run.result
    if (setup.error) {
      const missing = missingModule(setup.error)
      if (missing) return { ok: true, env, taskType: 'data', runtimeChecked: false, errors, warnings: [...warnings, `Local python3 lacks "${missing}"; Stepwise browser Pyodide includes numpy, pandas, and matplotlib.`], exercise: ex }
      return { ok: false, env, taskType: 'data', runtimeChecked: true, errors: [`Notebook setup failed: ${setup.error}`], warnings, exercise: ex }
    }
    const kept = []
    for (const [i, t] of tasks.entries()) {
      if (t.ok) kept.push(ex.tasks[i])
      else {
        const missing = missingModule(t.error)
        if (missing) return { ok: true, env, taskType: 'data', runtimeChecked: false, errors, warnings: [...warnings, `Local python3 lacks "${missing}"; Stepwise browser Pyodide includes numpy, pandas, and matplotlib.`], exercise: ex }
        if (!dropFailing) errors.push(`Notebook task ${i + 1} (${t.stage}) failed: ${t.error}`)
      }
    }
    if (!kept.length) errors.push('None of the notebook checks passed on their reference solutions.')
    return {
      ok: errors.length === 0,
      env,
      taskType: 'data',
      runtimeChecked: true,
      errors,
      warnings,
      stats: { passed: kept.length, total: ex.tasks.length },
      exercise: dropFailing ? { ...ex, tasks: kept } : ex,
    }
  }

  return { ok: true, env, taskType: ENV_SPECS[env].taskType, runtimeChecked: false, errors, warnings, exercise: ex }
}
