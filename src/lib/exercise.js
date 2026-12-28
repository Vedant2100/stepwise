import { ask } from './llm.js'
import { exercisePrompt, fromSolutionPrompt, sourceFor, system } from './prompts.js'
import { verifyCode } from './runner.js'
import { verifyNotebook, verifyReadCode, verifyTrace } from './verify.js'
import { keepSourceImages, sourceImages, withoutImages } from './brief.js'

import { VALID } from './schemas.js'
export { VALID }

const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim()

const nonEmpty = (a) => Array.isArray(a) && a.length > 0

export const VARIANTS = 3

async function attempt(env, concept, track, mode, fresh) {
  const made = await ask(system(track), exercisePrompt(env, concept, track, mode), { variant: concept.attempts % VARIANTS, fresh })
  if (!VALID[env](made)) throw new Error('This step didn’t come out right. Try again.')
  const source = sourceFor(track, concept)
  const exercise = keepSourceImages(made, sourceImages(source))
  if (env === 'absorb' && track.source) {
    const text = norm(source)
    const chunks = exercise.chunks.filter((c) => { const t = norm(withoutImages(c.excerpt)); return t && text.includes(t) })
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
      const checked = await verifyCode({ ...x, brief: `${keepSourceImages(made.brief, new Set())}\n\n${x.brief}`, starter: made.starter, reference: LEETCODE + x.solution, tests: made.tests.map((t, i) => ({ name: t.name || `Test ${i + 1}`, code: t.code })) })
      return { ...checked, reference: `# Solution by NeetCode, MIT License: https://github.com/neetcode-gh/leetcode\n${x.solution}` }
    } catch (e) {
      if (/reference solution does not run/.test(e.message)) return makeExercise('code', concept, track, mode)
    }
  }
  return makeExercise('code', concept, track, mode)
}
