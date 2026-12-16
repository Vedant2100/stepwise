import { ask } from './llm.js'
import { exercisePrompt, fromSolutionPrompt, sourceFor, system } from './prompts.js'
import { verifyCode } from './runner.js'
import { verifyNotebook, verifyReadCode, verifyTrace } from './verify.js'

const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim()

const nonEmpty = (a) => Array.isArray(a) && a.length > 0

export const VALID = {
  explain: (x) => typeof x.question === 'string' && nonEmpty(x.rubric),
  work: (x) => typeof x.problem === 'string' && x.problem.trim() && nonEmpty(x.reference) && x.reference.every((r) => typeof r === 'string'),
  steps: (x) => typeof x.problem === 'string' && nonEmpty(x.steps) && x.steps.every((s) => typeof s.expected === 'string'),
  code: (x) => typeof x.reference === 'string' && nonEmpty(x.tests) && x.tests.every((t) => typeof t.code === 'string'),
  drill: (x) => nonEmpty(x.cards) && x.cards.every((c) => typeof c.front === 'string' && typeof c.back === 'string'),
  readcode: (x) => nonEmpty(x.snippets) && x.snippets.every((s) => typeof s.code === 'string'),
  sort: (x) =>
    (x.mode === 'order' && nonEmpty(x.items) && x.items.length >= 3 && new Set(x.items).size === x.items.length && x.items.every((i) => typeof i === 'string')) ||
    (x.mode === 'buckets' && nonEmpty(x.buckets) && x.buckets.length >= 2 && x.buckets.every((b) => typeof b.name === 'string' && nonEmpty(b.items))),
  notebook: (x) => typeof x.setup === 'string' && nonEmpty(x.tasks) && x.tasks.every((t) => typeof t.check === 'string' && typeof t.solution === 'string'),
  trace: (x) =>
    typeof x.code === 'string' && Array.isArray(x.questions) &&
    x.questions.every((q) => nonEmpty(q.choices) && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.choices.length),
  absorb: (x) =>
    Array.isArray(x.chunks) && x.chunks.length >= 2 && x.chunks.every((c) => ['excerpt', 'key', 'cue'].every((k) => typeof c?.[k] === 'string' && c[k].trim())),
  interview: (x) =>
    nonEmpty(x.questions) && x.questions.every((q) => typeof q.ask === 'string' && q.ask.trim() && nonEmpty(q.strong)),
  sim: (x) =>
    typeof x.compute === 'string' && nonEmpty(x.questions) && nonEmpty(x.params) &&
    x.params.every((q) => /^[A-Za-z_]\w*$/.test(q.name) && [q.min, q.max, q.step, q.value].every(Number.isFinite) && q.min < q.max),
}

export const VARIANTS = 3

async function attempt(env, concept, track, mode, fresh) {
  const exercise = await ask(system(track), exercisePrompt(env, concept, track, mode), { variant: concept.attempts % VARIANTS, fresh })
  if (!VALID[env](exercise)) throw new Error('The generated exercise was incomplete. Try again.')
  if (env === 'absorb' && track.source) {
    const text = norm(sourceFor(track, concept))
    const chunks = exercise.chunks.filter((c) => text.includes(norm(c.excerpt)))
    if (chunks.length < 2) throw new Error('The excerpts didn’t match your material. Try again.')
    return { ...exercise, chunks }
  }
  return verified(env, exercise)
}

export function verified(env, exercise) {
  const verify = { code: verifyCode, readcode: verifyReadCode, trace: verifyTrace, notebook: verifyNotebook }[env]
  return verify ? verify(exercise) : exercise
}

export async function makeExercise(env, concept, track, mode) {
  try {
    return await attempt(env, concept, track, mode, false)
  } catch (e) {
    if (e.status || e.stopped) throw e
    return attempt(env, concept, track, mode, true)
  }
}

const LEETCODE = `from typing import *
from collections import *
from heapq import *
from bisect import *
from functools import *
from itertools import *
import collections, heapq, bisect, functools, itertools, math, string, re, random
from math import inf


class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next


class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right


class Node:
    def __init__(self, val=0, neighbors=None, next=None, random=None, left=None, right=None):
        self.val = val
        self.neighbors = neighbors if neighbors is not None else []
        self.next = next
        self.random = random
        self.left = left
        self.right = right

`

export async function fromSolution(x, concept, track, mode) {
  for (const fresh of [false, true]) {
    const made = await ask(system(track), fromSolutionPrompt(x), { variant: concept.attempts % VARIANTS, fresh })
    if (typeof made?.brief !== 'string' || typeof made.starter !== 'string' || !nonEmpty(made.tests) || !made.tests.every((t) => typeof t?.code === 'string')) continue
    try {
      const checked = await verifyCode({ ...x, brief: `${made.brief}\n\n${x.brief}`, starter: made.starter, reference: LEETCODE + x.solution, tests: made.tests.map((t, i) => ({ name: t.name || `Test ${i + 1}`, code: t.code })) })
      return { ...checked, reference: `# Solution by NeetCode, MIT License: https://github.com/neetcode-gh/leetcode\n${x.solution}` }
    } catch (e) {
      if (/reference solution does not run/.test(e.message)) return makeExercise('code', concept, track, mode)
    }
  }
  return makeExercise('code', concept, track, mode)
}
