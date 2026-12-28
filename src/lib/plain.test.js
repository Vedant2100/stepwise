import { expect, test } from 'vitest'
import { plain, plainTex } from './plain.js'

test('plain text passes through unchanged', () => {
  expect(plain('Why do you want to work here?')).toBe('Why do you want to work here?')
  expect(plain('snake_case_name and 2 * 3 * 4')).toBe('snake_case_name and 2 * 3 * 4')
  expect(plain(undefined)).toBe('')
  expect(plain(42)).toBe('42')
})

test('emphasis, code, links and pictures read as their words', () => {
  expect(plain('**Bold** and *italic* and _also_ and ~~gone~~')).toBe('Bold and italic and also and gone')
  expect(plain('Call `softmax(x)` on the [logits](https://example.com/a)')).toBe('Call softmax(x) on the logits')
  expect(plain('![Loss curve](/figures/loss.svg)')).toBe('Loss curve')
  expect(plain('`**not bold**`')).toBe('**not bold**')
})

test('TeX becomes readable symbols', () => {
  expect(plain('Compute $C = 6ND$ for $3 \\times 10^{20}$ FLOPs')).toBe('Compute C = 6ND for 3 × 10²⁰ FLOPs')
  expect(plain('$\\frac{a}{b} \\le \\sqrt{x_0}$')).toBe('a/b ≤ √x₀')
  expect(plainTex('\\alpha_{t} + \\text{lr} \\cdot \\nabla L')).toBe('α_t + lr · ∇ L')
  expect(plain('$$\\sum_{i=1}^{n} x_i$$')).toBe('Σ_(i=1)ⁿ x_i')
})

test('blocks become sentences; tables become rows; diagrams drop out', () => {
  expect(plain('## Givens\n\n- $N = 7$ params\n- **D** tokens')).toBe('Givens. N = 7 params. D tokens')
  expect(plain('| Run | Decoding |\n|---|---|\n| Direct | greedy |')).toBe('Run, Decoding. Direct, greedy')
  expect(plain('Look:\n\n```mermaid\ngraph LR\n  A --> B\n```\n\nThen answer.')).toBe('Look: Then answer.')
  expect(plain('Run:\n\n```python\nprint(1)\nprint(2)\n```')).toBe('Run: print(1) print(2)')
  expect(plain('> quoted line')).toBe('quoted line')
})
