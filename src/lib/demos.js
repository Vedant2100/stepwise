import { BKT } from './learner.js'

const GD = 'Gradient descent, from scratch'

const concepts = [
  ['gd-lr', 'Feel the learning rate', 'intuition', 'How the step size decides whether descent crawls, lands, zigzags or blows up.', []],
  ['gd-derive', 'Derive the gradient of mean squared error', 'procedure', 'The partial derivatives of MSE for a line, by the chain rule.', ['gd-lr']],
  ['gd-rule', 'The update rule, by heart', 'recall', 'w ← w − η·∂L/∂w and the facts around it.', ['gd-derive']],
  ['gd-code', 'Code one gradient step', 'skill', 'One step of gradient descent on MSE, in plain Python.', ['gd-rule']],
  ['gd-trace', 'Trace descent on a parabola', 'algorithm', 'Following x and its gradient step by step on f(x) = x².', ['gd-code']],
  ['gd-bug', 'Find the bug in a training loop', 'reading', 'Reading descent code and spotting the step that goes uphill.', ['gd-code']],
  ['gd-order', 'Put a training step in order', 'ordering', 'Batch, forward, loss, backward, update.', ['gd-rule']],
  ['gd-interview', 'Debug a diverging run, out loud', 'interview', 'The ML-interview version: loss goes to NaN; explain why and what you would do.', ['gd-trace', 'gd-bug']],
]

const exercises = {
  'gd-lr': {
    intro: 'Gradient descent on $f(x) = x^2$, starting from $x_0$. Each step does $x \\leftarrow x - \\eta \\cdot 2x$. Move the learning rate and watch the loss.',
    params: [
      { name: 'lr', label: 'Learning rate η', min: 0.05, max: 1.1, step: 0.05, value: 0.1 },
      { name: 'x0', label: 'Start x₀', min: 1, max: 5, step: 0.5, value: 4 },
    ],
    compute: 'const run = (lr) => { let x = p.x0; const v = []; for (let t = 0; t <= 12; t++) { v.push(Math.max(Math.min(x * x, 1e4), 1e-6)); x = x - lr * 2 * x } return v }\nconst labels = Array.from({ length: 13 }, (_, t) => String(t))\nreturn { kind: \'line\', logy: true, labels, series: [{ name: \'η = \' + Math.round(p.lr * 100) / 100, values: run(p.lr) }].concat(Math.abs(p.lr - 0.1) > 1e-9 ? [{ name: \'η = 0.1\', values: run(0.1) }] : []) }',
    chart: 'the loss x² after each step on a log scale, for your learning rate and for η = 0.1',
    questions: [
      { ask: 'Raise η from 0.1 to 0.45. How does the speed change?', answer: 'Much faster. Each step multiplies x by (1 − 2η): 0.8 at η = 0.1, but 0.1 at η = 0.45.' },
      { ask: 'Set η to exactly 0.5. Predict first, then look.', answer: 'It lands on the minimum in one step: 1 − 2·0.5 = 0, so x jumps straight to 0.' },
      { ask: 'Try η = 0.8. Is it still converging?', answer: 'Yes, but x flips sign every step (1 − 2·0.8 = −0.6): it overshoots back and forth while shrinking.' },
      { ask: 'Find where it stops converging.', answer: 'Above η = 1: |1 − 2η| > 1, so every step makes x bigger and the loss explodes.' },
    ],
  },
  'gd-derive': {
    problem: 'A line $\\hat y = wx + b$ is fit with mean squared error\n$$L(w, b) = \\frac{1}{n}\\sum_{i=1}^{n} (w x_i + b - y_i)^2$$\nDerive $\\dfrac{\\partial L}{\\partial w}$ and $\\dfrac{\\partial L}{\\partial b}$.\n\n![Each residual rᵢ is the vertical gap between a point and the line](/figures/gd/gd-residuals.svg)',
    reference: [
      'Name the residual $r_i = w x_i + b - y_i$, so $L = \\frac{1}{n}\\sum r_i^2$',
      'Chain rule: $\\frac{\\partial}{\\partial w} r_i^2 = 2 r_i \\frac{\\partial r_i}{\\partial w}$, and the same for $b$',
      '$\\frac{\\partial r_i}{\\partial w} = x_i$ and $\\frac{\\partial r_i}{\\partial b} = 1$',
      '$\\frac{\\partial L}{\\partial w} = \\frac{2}{n}\\sum (w x_i + b - y_i)\\, x_i$',
      '$\\frac{\\partial L}{\\partial b} = \\frac{2}{n}\\sum (w x_i + b - y_i)$',
    ],
    answer: '∂L/∂w = (2/n)·Σ(wxᵢ + b − yᵢ)·xᵢ and ∂L/∂b = (2/n)·Σ(wxᵢ + b − yᵢ)',
  },
  'gd-rule': {
    cards: [
      { front: 'The gradient descent update for a weight w', back: 'w ← w − η·∂L/∂w' },
      { front: 'Which way does the gradient point?', back: 'uphill (steepest increase)' },
      { front: 'On L = x², one step multiplies x by…', back: '1 − 2η' },
      { front: 'On L = x², descent converges only while η is below…', back: '1' },
      { front: '∂L/∂b for mean squared error', back: '(2/n)·Σ residuals' },
      { front: 'The η that lands on the minimum of x² in one step', back: '0.5' },
    ],
  },
  'gd-code': {
    brief: 'Write `gd_step(w, b, xs, ys, lr)`. It takes the current line $\\hat y = wx + b$, the data, and a learning rate, and returns the new `(w, b)` after **one** step of gradient descent on mean squared error.',
    starter: 'def gd_step(w, b, xs, ys, lr):\n    """Return (new_w, new_b) after one gradient step on mean squared error."""\n    pass\n',
    reference: 'def gd_step(w, b, xs, ys, lr):\n    n = len(xs)\n    dw = 2 / n * sum((w * x + b - y) * x for x, y in zip(xs, ys))\n    db = 2 / n * sum((w * x + b - y) for x, y in zip(xs, ys))\n    return w - lr * dw, b - lr * db\n',
    hints: [
      'Start from each point’s residual: w*x + b - y.',
      'dw averages residual × x, db averages the residual, both times 2.',
      'Step against the gradient: subtract lr × gradient from each.',
    ],
    tests: [
      { name: 'a perfect line stays put', code: 'assert gd_step(2, 1, [0, 1, 2], [1, 3, 5], 0.1) == (2, 1)' },
      { name: 'one step from zero', code: 'w, b = gd_step(0, 0, [1, 2], [2, 4], 0.1)\nassert abs(w - 1.0) < 1e-9 and abs(b - 0.6) < 1e-9' },
      { name: 'a single point', code: 'w, b = gd_step(0, 0, [3], [6], 0.01)\nassert abs(w - 0.36) < 1e-9 and abs(b - 0.12) < 1e-9' },
      { name: 'a zero learning rate changes nothing', code: 'assert gd_step(1.5, -2, [1, 2, 3], [0, 1, 0], 0) == (1.5, -2)' },
      { name: 'the loss goes down', code: 'xs, ys = [1, 2, 3, 4], [3, 5, 7, 9]\nloss = lambda w, b: sum((w * x + b - y) ** 2 for x, y in zip(xs, ys)) / len(xs)\nw, b = gd_step(0.5, 0.5, xs, ys, 0.02)\nassert loss(w, b) < loss(0.5, 0.5)' },
      { name: 'fits a line after many steps', code: 'w, b = 0.0, 0.0\nfor _ in range(3000):\n    w, b = gd_step(w, b, [0, 1, 2, 3], [1, 3, 5, 7], 0.05)\nassert abs(w - 2) < 1e-3 and abs(b - 1) < 1e-3' },
    ],
  },
  'gd-trace': {
    brief: 'Gradient descent on $f(x) = x^2$ from $x = 4$ with learning rate $0.25$. `grad` is the slope $2x$ at the current point; `x` is the position after the step.',
    code: 'x = 4.0\nlr = 0.25\ntrace(step=0, x=x)\nfor step in range(1, 5):\n    grad = 2 * x\n    x = x - lr * grad\n    trace(step=step, grad=grad, x=x)\n',
    questions: [
      { ask: 'With η = 0.25, each step multiplies x by…', choices: ['0.25', '2', '0.5', '0.75'], answer: 2, why: 'x − 0.25·2x = 0.5x, so x halves every step.' },
      { ask: 'With η = 0.75 instead, where is x after the first step from 4?', choices: ['1', '−2', '2', '−4'], answer: 1, why: '4 − 0.75·8 = −2: it overshoots past the minimum to the other side.' },
    ],
  },
  'gd-bug': {
    snippets: [
      { code: 'w = 1.0\ngrad = 4.0\nlr = 0.1\nw = w - lr * grad\nprint(round(w, 2))', ask: 'What does this print?' },
      { code: 'xs = [1, 2, 3]\nys = [2, 4, 6]\nw = 1.0\nresiduals = [w * x - y for x, y in zip(xs, ys)]\nprint(residuals)', ask: 'What does this print?' },
      { code: 'x = 3.0\nfor _ in range(3):\n    x = x - 0.5 * (2 * x)\nprint(x)', ask: 'What does this print?' },
    ],
    debug: {
      brief: '`fit(xs, ys)` should fit $y = wx$ by gradient descent on mean squared error and return `w`. On `xs = [1, 2, 3]`, `ys = [2, 4, 6]` it should end close to 2. Instead it blows up. Fix the one wrong line.\n\n![The gradient points uphill, so the update has to step the other way](/figures/gd/gd-downhill.svg)',
      buggy: 'def fit(xs, ys, lr=0.05, steps=200):\n    w = 0.0\n    n = len(xs)\n    for _ in range(steps):\n        grad = 2 / n * sum((w * x - y) * x for x, y in zip(xs, ys))\n        w = w + lr * grad\n    return w\n',
      reference: 'def fit(xs, ys, lr=0.05, steps=200):\n    w = 0.0\n    n = len(xs)\n    for _ in range(steps):\n        grad = 2 / n * sum((w * x - y) * x for x, y in zip(xs, ys))\n        w = w - lr * grad\n    return w\n',
      tests: [
        { name: 'fits y = 2x', code: 'assert abs(fit([1, 2, 3], [2, 4, 6]) - 2) < 1e-3' },
        { name: 'fits y = 3x', code: 'assert abs(fit([1, 2], [3, 6], lr=0.1, steps=300) - 3) < 1e-3' },
        { name: 'stays finite', code: 'import math\nassert math.isfinite(fit([1, 2, 3], [1, 2, 3]))' },
      ],
    },
  },
  'gd-order': {
    mode: 'order',
    prompt: 'Put one step of training in order.',
    items: [
      'Sample a mini-batch',
      'Forward pass: compute predictions',
      'Compute the loss',
      'Backward pass: compute gradients',
      'Update the weights against the gradient',
      'Check the validation loss',
    ],
    why: 'Each needs the one before it: predictions need data, the loss needs predictions, gradients need the loss, and the update needs gradients. Validation comes after the weights change.\n\n![One training step as a loop, with validation checked after updates](/figures/gd/gd-loop.svg)',
  },
  'gd-interview': {
    role: 'ML engineer interviewer',
    questions: [
      {
        ask: 'Your training loss goes to NaN a few hundred steps in. Walk me through how you would debug it.',
        seconds: 90,
        strong: ['checks the learning rate first and tries lowering it', 'looks at gradient norms for exploding gradients and mentions clipping', 'checks the data for NaNs, infinities or bad normalization', 'checks numerically unstable operations like log(0) or softmax without subtracting the max', 'reproduces it on a small batch to isolate the cause'],
        followup: 'Say lowering the learning rate fixes it but training becomes very slow. What would you try next?',
      },
      {
        ask: 'Why can a learning rate that is only slightly too high make the loss blow up, instead of just converging a bit worse?',
        seconds: 60,
        strong: ['each step overshoots the minimum', 'on a quadratic, the error is multiplied by (1 − η·curvature) every step', 'once that factor is bigger than 1 in size, the error grows geometrically', 'the limit is set by the steepest direction (the largest curvature)'],
        followup: 'How does learning-rate warmup help with this?',
      },
    ],
  },
}

export const DEMOS = {
  [GD]: {
    title: GD,
    concepts: concepts.map(([id, name, type, summary, prereqs]) => ({ id, name, type, summary, prereqs, quote: '', grounded: null })),
    exercises,
  },
}

export function demoTrack(objective, now = Date.now()) {
  const d = DEMOS[objective]
  return {
    id: crypto.randomUUID(),
    objective,
    source: '',
    title: d.title,
    concepts: d.concepts.map((c) => ({ ...c, pL: BKT.init, attempts: 0, misses: 0, review: null })),
    seeded: d.exercises,
    log: [],
    createdAt: now,
  }
}
