import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { buildPack, parseGitHub, repoImages, testsFrom, untar } from './pack.js'

function tar(entries) {
  const blocks = []
  for (const { name, body, type = '0' } of entries) {
    const head = Buffer.alloc(512)
    head.write(name, 0)
    head.write(Buffer.byteLength(body).toString(8).padStart(11, '0'), 124)
    head.write(type, 156)
    const data = Buffer.from(body)
    blocks.push(head, data, Buffer.alloc((512 - (data.length % 512)) % 512))
  }
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]))
}

const SHA = 'a'.repeat(40)
const problem = '"""\nExercise 01: Add Two Numbers\n\nDifficulty: Easy\n\nReturn a + b.\n"""\n\ndef add(a, b):\n    pass\n'
const solution = 'def add(a, b):\n    return a + b\n'
const tests = 'import pytest\nfrom .solution import add\n\nclass TestAdd:\n    def test_small(self):\n        assert add(1, 2) == 3\n\n    def helper(self):\n        pass\n\ndef test_zero():\n    assert add(0, 0) == 0\n\ndef test_fixture(tmp_path):\n    pass\n'

describe('exercise packs', () => {
  it('reads GitHub links with a branch and a folder', () => {
    expect(parseGitHub('https://github.com/Taosheng-ty/llm_exercise')).toEqual({ owner: 'Taosheng-ty', repo: 'llm_exercise', ref: 'HEAD', path: '' })
    expect(parseGitHub('https://github.com/a/b/tree/main/exercises/01_rl?x=1')).toEqual({ owner: 'a', repo: 'b', ref: 'main', path: 'exercises/01_rl' })
    expect(parseGitHub('https://github.com/a/b.git')).toMatchObject({ repo: 'b' })
    expect(parseGitHub('https://gitlab.com/a/b')).toBeNull()
  })

  it('unpacks a GitHub tarball and keeps its commit', () => {
    const { commit, files } = untar(tar([
      { name: 'pax_global_header', type: 'g', body: `52 comment=${SHA}\n` },
      { name: 'repo-abc/', type: '5', body: '' },
      { name: 'repo-abc/ex/add/problem.py', body: problem },
    ]))
    expect(commit).toBe(SHA)
    expect(files).toEqual([{ path: 'ex/add/problem.py', text: problem }])
  })

  it('collects test functions and test methods, skipping ones that need fixtures', () => {
    expect(testsFrom(tests).map((t) => t.name)).toEqual(['Add: small', 'zero'])
    expect(testsFrom(tests)[0].call).toContain('_t.test_small()')
  })

  it('turns problem, solution and test files into exercises, keeping every file as it was', () => {
    const files = [
      { path: 'README.md', text: '# Practice set\n' },
      { path: 'ex/01_basics/ex01_add/problem.py', text: problem },
      { path: 'ex/01_basics/ex01_add/solution.py', text: solution },
      { path: 'ex/01_basics/ex01_add/test_solution.py', text: tests },
      { path: 'ex/02_torch/ex01_mm/problem.py', text: 'import torch\n' },
      { path: 'ex/02_torch/ex01_mm/solution.py', text: 'import torch\n' },
      { path: 'ex/02_torch/ex01_mm/test_solution.py', text: 'def test_a():\n    pass\n' },
      { path: 'ex/03_loose/notes.py', text: '' },
    ]
    const pack = buildPack(files, { url: 'https://github.com/a/b', owner: 'a', repo: 'b', ref: SHA, path: '' })
    expect(pack.title).toBe('Practice set')
    expect(pack.exercises.map((x) => [x.id, x.title, x.section, x.difficulty, x.runtime])).toEqual([
      ['ex/01_basics/ex01_add', 'Add Two Numbers', 'Basics', 'Easy', 'browser'],
      ['ex/02_torch/ex01_mm', 'MM', 'Torch', '', 'server'],
    ])
    expect(pack.exercises[0].files.tests.text).toBe(tests)
    expect(pack.exercises[0].module).toBe('solution.py')
    expect(buildPack(files, { url: '', owner: 'a', repo: 'b', ref: SHA, path: 'ex/02_torch' }).exercises).toHaveLength(1)
  })

  it('keeps a repository\'s own images in the brief, pinned to the commit', () => {
    const files = [
      { path: 'ex/01_attn/README.md', text: '# Attention\n\n![Score matrix](img/scores.png)\n<img src="../../docs/flow.svg" alt="Data flow" width="400">\n![elsewhere](https://cdn.example/x.png)\n![missing](img/none.png)\n![notes](notes.txt)\n' },
      { path: 'ex/01_attn/img/scores.png', text: '' },
      { path: 'docs/flow.svg', text: '<svg/>' },
      { path: 'ex/01_attn/problem.py', text: problem },
      { path: 'ex/01_attn/solution.py', text: solution },
      { path: 'ex/01_attn/test_solution.py', text: tests },
    ]
    const source = { url: 'https://github.com/a/b', owner: 'a', repo: 'b', ref: SHA, path: '' }
    const [x] = buildPack(files, source).exercises
    expect(x.brief).toBe(`Return a + b.\n\n![Score matrix](https://raw.githubusercontent.com/a/b/${SHA}/ex/01_attn/img/scores.png)\n\n![Data flow](https://raw.githubusercontent.com/a/b/${SHA}/docs/flow.svg)`)
    expect(buildPack(files, { ...source, ref: 'main' }).exercises[0].brief).toBe('Return a + b.')
    const paths = new Set(['logo.gif'])
    expect(repoImages('![l](https://github.com/a/b/blob/main/logo.gif?raw=true) ![o](https://github.com/other/b/blob/main/logo.gif)', '', paths, source)).toEqual([{ alt: 'l', url: `https://raw.githubusercontent.com/a/b/${SHA}/logo.gif` }])
  })

  it('splits a single-file assignment into its scaffold and its tests', () => {
    const text = '# Project: Tiny ViT from scratch\n# Paper: An Image is Worth 16x16 Words\n# Goal: build it\n\nimport torch\n\n# ====\n# STUDENT CODE STARTS HERE\n# ====\n\ndef patchify(x):\n    raise AssertionError("TODO")\n\n\n# ====\n# STUDENT CODE ENDS HERE\n# TESTS START BELOW\n# ====\n\nN = 2\n\n\ndef test_shape():\n    assert patchify(N) == N\n\n\ndef run_all_tests():\n    test_shape()\n\n\nif __name__ == "__main__":\n    run_all_tests()\n'
    const [x] = buildPack([{ path: 'scripts/assignments/vit.py', text }], { url: '', owner: 'a', repo: 'b', ref: SHA, path: '' }).exercises
    expect(x.title).toBe('Tiny ViT from scratch')
    expect(x.brief).toBe('Paper: An Image is Worth 16x16 Words\n\nGoal: build it')
    expect(x.runtime).toBe('server')
    expect(x.files.problem.text).toMatch(/raise AssertionError\("TODO"\)\n$/)
    expect(x.files.problem.text).not.toMatch(/def test_shape/)
    expect(x.files.problem.text).toMatch(/# YOUR CODE STARTS HERE\n/)
    expect(x.files.problem.text).not.toMatch(/STUDENT/)
    expect(x.files.tests.text).toBe('from .solution import *\n\nN = 2\n\n\ndef test_shape():\n    assert patchify(N) == N\n')
    expect(x.files.solution).toBeNull()
    expect(x.tests).toEqual([{ name: 'shape', call: 'test_shape()' }])
  })

  it('reads NeetCode’s problem list in roadmap order, with its Python solutions and hints', () => {
    const list = JSON.stringify([
      { problem: 'Contains Duplicate', pattern: 'Arrays & Hashing', link: 'contains-duplicate/', difficulty: 'Easy', code: '0217-contains-duplicate', neetcode150: true },
      { problem: 'Not in the 150', pattern: 'Arrays & Hashing', link: 'other/', difficulty: 'Easy', code: '0999-other' },
      { problem: 'Two Sum', pattern: 'Arrays & Hashing', link: 'two-sum/', difficulty: 'Easy', code: '0001-two-sum', neetcode150: true },
    ])
    const files = [
      { path: '.problemSiteData.json', text: list },
      { path: 'python/0217-contains-duplicate.py', text: 'class Solution:\n    def containsDuplicate(self, nums):\n        return len(set(nums)) < len(nums)\n' },
      { path: 'python/0999-other.py', text: 'x' },
      { path: 'python/0001-two-sum.py', text: 'class Solution:\n    pass\n' },
      { path: 'hints/contains-duplicate.md', text: '<details>\n<summary>Recommended Time & Space Complexity</summary>\n<p>O(n)</p>\n</details>\n<details>\n<summary>Hint 1</summary>\n<p>Try a <code>set</code>.</p>\n</details>' },
    ]
    const pack = buildPack(files, { url: '', owner: 'neetcode-gh', repo: 'leetcode', ref: SHA, path: '' })
    expect(pack.title).toBe('NeetCode 150')
    expect(pack.exercises.map((x) => x.title)).toEqual(['Contains Duplicate', 'Two Sum'])
    const [x] = pack.exercises
    expect(x).toMatchObject({ id: 'python/0217-contains-duplicate.py', section: 'Arrays & Hashing', link: 'https://leetcode.com/problems/contains-duplicate/', hints: ['Try a `set`.'], write: true, runtime: 'browser', tests: [] })
    expect(x.files.solution.text).toMatch(/containsDuplicate/)
  })
})

