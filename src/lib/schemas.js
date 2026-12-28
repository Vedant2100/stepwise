import { BKT } from './learner.js'
import { ENVIRONMENTS, TASK_TYPES, envFor, topEnvs } from './planner.js'
import { validTracks } from './storage.js'
import { EXERCISE_RULES, SOURCE_LINK } from './prompts.js'

const nonEmpty = (a) => Array.isArray(a) && a.length > 0
const isStr = (s) => typeof s === 'string' && s.trim().length > 0
const trimStr = (s, max = 50_000) => (typeof s === 'string' ? s.trim().slice(0, max) : '')
const rawStr = (s, max = 50_000) => (typeof s === 'string' ? s.slice(0, max) : '')
const slug = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export const BASIC_ENVS = ['code', 'explain', 'work', 'steps', 'drill', 'sort', 'readcode']
export const SPECIALIZED_ENVS = ['sim', 'notebook', 'trace', 'interview', 'absorb']
export const ALL_ENVS = [...BASIC_ENVS, ...SPECIALIZED_ENVS]

export const TYPE_FOR_ENV = {
  explain: 'concept',
  work: 'procedure',
  steps: 'procedure',
  code: 'skill',
  drill: 'recall',
  sim: 'intuition',
  readcode: 'reading',
  sort: 'ordering',
  notebook: 'data',
  trace: 'algorithm',
  interview: 'interview',
  absorb: 'absorb',
}

export const AUTHORING_QUALITY = [
  'Write exercises the way a senior practitioner would, not a textbook: test failure modes, edge cases, tradeoffs, or "what happens if" rather than rote definitions.',
  'Keep each prompt focused on one thing in 1-2 concrete sentences. Avoid unnecessary preamble.',
  'Use specific, concrete values and runnable examples rather than vague placeholders.',
  'For code, readcode, trace, notebook, and sim exercises, ensure code is self-contained (standard library only for browser Python; numpy/pandas/matplotlib for notebook; plain Math/JS only for sim).',
  ...EXERCISE_RULES,
  SOURCE_LINK,
]

export const VALID = {
  explain: (x) => Boolean(x) && typeof x.question === 'string' && x.question.trim().length > 0 && nonEmpty(x.rubric) && x.rubric.every((r) => isStr(r)),
  work: (x) => Boolean(x) && typeof x.problem === 'string' && x.problem.trim().length > 0 && nonEmpty(x.reference) && x.reference.every((r) => typeof r === 'string'),
  steps: (x) => Boolean(x) && typeof x.problem === 'string' && x.problem.trim().length > 0 && nonEmpty(x.steps) && x.steps.every((s) => typeof s?.expected === 'string'),
  code: (x) => Boolean(x) && typeof x.reference === 'string' && nonEmpty(x.tests) && x.tests.every((t) => typeof t?.code === 'string'),
  drill: (x) => Boolean(x) && nonEmpty(x.cards) && x.cards.every((c) => typeof c?.front === 'string' && typeof c?.back === 'string'),
  readcode: (x) => Boolean(x) && nonEmpty(x.snippets) && x.snippets.every((s) => typeof s?.code === 'string'),
  sort: (x) => Boolean(x) && (
    (x.mode === 'order' && nonEmpty(x.items) && x.items.length >= 3 && new Set(x.items).size === x.items.length && x.items.every((i) => typeof i === 'string')) ||
    (x.mode === 'buckets' && nonEmpty(x.buckets) && x.buckets.length >= 2 && x.buckets.every((b) => typeof b?.name === 'string' && nonEmpty(b.items) && b.items.every((i) => typeof i === 'string')))
  ),
  notebook: (x) => Boolean(x) && typeof x.setup === 'string' && nonEmpty(x.tasks) && x.tasks.every((t) => typeof t?.check === 'string' && typeof t?.solution === 'string'),
  trace: (x) => Boolean(x) && typeof x.code === 'string' && Array.isArray(x.questions) &&
    x.questions.every((q) => nonEmpty(q?.choices) && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.choices.length),
  absorb: (x) => Boolean(x) && Array.isArray(x.chunks) && x.chunks.length >= 2 &&
    x.chunks.every((c) => ['excerpt', 'key', 'cue'].every((k) => typeof c?.[k] === 'string' && c[k].trim().length > 0)),
  interview: (x) => Boolean(x) && nonEmpty(x.questions) &&
    x.questions.every((q) => typeof q?.ask === 'string' && q.ask.trim().length > 0 && nonEmpty(q.strong)),
  sim: (x) => Boolean(x) && typeof x.compute === 'string' && nonEmpty(x.questions) && nonEmpty(x.params) &&
    x.params.every((q) => typeof q?.name === 'string' && /^[A-Za-z_]\w*$/.test(q.name) && [q.min, q.max, q.step, q.value].every(Number.isFinite) && q.min < q.max),
}

export const ENV_SPECS = {
  code: {
    env: 'code',
    label: ENVIRONMENTS.code.label,
    tier: 'basic',
    taskType: 'skill',
    verification: 'python-tests',
    whenToUse: 'Python programming exercises where the learner implements a function or class tested against automated assertions.',
    jsonSchema: {
      type: 'object',
      required: ['brief', 'starter', 'reference', 'tests'],
      properties: {
        brief: { type: 'string', description: 'Markdown problem description with function signature and concrete example.' },
        starter: { type: 'string', description: 'Starter Python code with the function signature and pass/TODO body.' },
        reference: { type: 'string', description: 'Complete working Python solution.' },
        hints: { type: 'array', items: { type: 'string' }, description: '2-3 progressive hints, mildest first.' },
        tests: {
          type: 'array',
          minItems: 2,
          items: {
            type: 'object',
            required: ['name', 'code'],
            properties: {
              name: { type: 'string', description: 'Short descriptive test name.' },
              code: { type: 'string', description: 'Plain Python assert statement(s) calling the target function.' },
            },
          },
        },
        module: { type: 'string', description: 'Optional module filename (e.g. solution.py) when tests import from module.' },
        runtime: { type: 'string', enum: ['browser', 'server'], description: 'Use "browser" for standard library Python, "server" for PyTorch/server packages.' },
        needs: { type: 'array', items: { type: 'string' }, description: 'Non-browser Python packages required when runtime is "server".' },
      },
    },
    example: {
      brief: 'Write `clamp(x, lo, hi)` that returns `x` constrained to the inclusive range `[lo, hi]`.',
      starter: 'def clamp(x, lo, hi):\n    """Return x clamped to [lo, hi]."""\n    pass\n',
      reference: 'def clamp(x, lo, hi):\n    return max(lo, min(x, hi))\n',
      hints: ['Compare x against lo first, then hi.', 'Built-in min and max handle both bounds cleanly.'],
      tests: [
        { name: 'value inside range', code: 'assert clamp(5, 0, 10) == 5' },
        { name: 'below lower bound', code: 'assert clamp(-3, 0, 10) == 0' },
        { name: 'above upper bound', code: 'assert clamp(15, 0, 10) == 10' },
        { name: 'equal bounds', code: 'assert clamp(7, 4, 4) == 4' },
      ],
    },
  },
  explain: {
    env: 'explain',
    label: ENVIRONMENTS.explain.label,
    tier: 'basic',
    taskType: 'concept',
    verification: 'schema-only',
    whenToUse: 'Conceptual understanding, tradeoffs, or "why/how does X work" questions graded against a point-by-point rubric.',
    jsonSchema: {
      type: 'object',
      required: ['question', 'rubric', 'reference'],
      properties: {
        question: { type: 'string', description: 'Focused conceptual question (markdown supported).' },
        rubric: { type: 'array', minItems: 2, items: { type: 'string' }, description: '3-5 essential points a complete explanation must cover.' },
        reference: { type: 'string', description: 'Concise model answer in markdown.' },
      },
    },
    example: {
      question: 'Why does subtracting `max(x)` before exponentiating make softmax numerically stable without changing its output?',
      rubric: [
        'Large positive logits overflow exp(x) to inf, producing NaN in inf/inf.',
        'Subtracting a constant c multiplies numerator and denominator by exp(-c), which cancels out.',
        'With c = max(x), the largest exponent becomes 0 so exp(x_i - max(x)) is in (0, 1] and never overflows.',
        'At least one term equals exp(0) = 1, preventing the denominator from underflowing to 0.',
      ],
      reference: 'Softmax is shift-invariant because $\\frac{e^{x_i - c}}{\\sum_j e^{x_j - c}} = \\frac{e^{-c} e^{x_i}}{e^{-c} \\sum_j e^{x_j}}$. Setting $c = \\max(x)$ keeps every exponent $\\le 0$ (no overflow) and ensures at least one term equals $1$ (no division by zero).',
    },
  },
  work: {
    env: 'work',
    label: ENVIRONMENTS.work.label,
    tier: 'basic',
    taskType: 'procedure',
    verification: 'schema-only',
    whenToUse: 'Multi-step derivations, calculations, proofs, or structured designs that the learner writes start-to-finish and gets graded move by move.',
    jsonSchema: {
      type: 'object',
      required: ['problem', 'reference'],
      properties: {
        problem: { type: 'string', description: 'Markdown problem statement with all given values (LaTeX $...$ supported).' },
        reference: { type: 'array', minItems: 2, items: { type: 'string' }, description: '3-8 short expert steps showing one valid complete route.' },
        answer: { type: 'string', description: 'Short summary of the final result.' },
      },
    },
    example: {
      problem: 'Derive $\\frac{d}{dx} \\sigma(x)$ in terms of $\\sigma(x)$, where $\\sigma(x) = \\frac{1}{1 + e^{-x}}$.',
      reference: [
        'Rewrite $\\sigma(x) = (1 + e^{-x})^{-1}$.',
        'Apply the chain rule: $\\sigma\'(x) = -(1 + e^{-x})^{-2} \\cdot (-e^{-x}) = \\frac{e^{-x}}{(1 + e^{-x})^2}$.',
        'Factor as $\\frac{1}{1 + e^{-x}} \\cdot \\frac{e^{-x}}{1 + e^{-x}}$.',
        'Notice $\\frac{e^{-x}}{1 + e^{-x}} = 1 - \\sigma(x)$, giving $\\sigma\'(x) = \\sigma(x)(1 - \\sigma(x))$.',
      ],
      answer: 'σ′(x) = σ(x)(1 − σ(x))',
    },
  },
  steps: {
    env: 'steps',
    label: ENVIRONMENTS.steps.label,
    tier: 'basic',
    taskType: 'procedure',
    verification: 'schema-only',
    whenToUse: 'Guided step-by-step problems where the learner checks one intermediate result at a time with targeted hints.',
    jsonSchema: {
      type: 'object',
      required: ['problem', 'steps'],
      properties: {
        problem: { type: 'string', description: 'Markdown problem statement.' },
        steps: {
          type: 'array',
          minItems: 2,
          items: {
            type: 'object',
            required: ['expected'],
            properties: {
              expected: { type: 'string', description: 'What this step should produce.' },
              hint: { type: 'string', description: 'A nudge without giving away the answer.' },
            },
          },
        },
      },
    },
    example: {
      problem: 'Compute the dot product and cosine similarity of $u = [3, 4]$ and $v = [4, 3]$.',
      steps: [
        { expected: 'u · v = 3*4 + 4*3 = 24', hint: 'Multiply corresponding components and sum them.' },
        { expected: '||u|| = 5 and ||v|| = 5', hint: 'Use the 3-4-5 right triangle or sqrt(3² + 4²).' },
        { expected: 'cos(θ) = 24 / (5 * 5) = 0.96', hint: 'Divide the dot product by the product of the two norms.' },
      ],
    },
  },
  drill: {
    env: 'drill',
    label: ENVIRONMENTS.drill.label,
    tier: 'basic',
    taskType: 'recall',
    verification: 'schema-only',
    whenToUse: 'Flashcards for fast active recall of formulas, complexities, syntax, vocabulary, or crisp facts.',
    jsonSchema: {
      type: 'object',
      required: ['cards'],
      properties: {
        cards: {
          type: 'array',
          minItems: 2,
          items: {
            type: 'object',
            required: ['front', 'back'],
            properties: {
              front: { type: 'string', description: 'Concise recall prompt.' },
              back: { type: 'string', description: 'Short exact answer.' },
            },
          },
        },
      },
    },
    example: {
      cards: [
        { front: 'Average-case lookup time in a hash table', back: 'O(1)' },
        { front: 'Worst-case lookup time in a hash table with collisions', back: 'O(n)' },
        { front: 'Space complexity of merge sort on arrays', back: 'O(n)' },
        { front: 'Time complexity of binary search on n sorted elements', back: 'O(log n)' },
      ],
    },
  },
  sort: {
    env: 'sort',
    label: ENVIRONMENTS.sort.label,
    tier: 'basic',
    taskType: 'ordering',
    verification: 'schema-only',
    whenToUse: 'Putting lifecycle/algorithm steps in sequence ("order" mode) or categorizing items into 2-4 buckets ("buckets" mode).',
    jsonSchema: {
      oneOf: [
        {
          type: 'object',
          required: ['mode', 'prompt', 'items'],
          properties: {
            mode: { const: 'order' },
            prompt: { type: 'string', description: 'Ordering instruction.' },
            items: { type: 'array', minItems: 3, items: { type: 'string' }, description: '3-9 distinct short phrases in the CORRECT order.' },
            why: { type: 'string', description: 'Brief explanation of why this order is right.' },
          },
        },
        {
          type: 'object',
          required: ['mode', 'prompt', 'buckets'],
          properties: {
            mode: { const: 'buckets' },
            prompt: { type: 'string', description: 'Categorization instruction.' },
            buckets: {
              type: 'array',
              minItems: 2,
              items: {
                type: 'object',
                required: ['name', 'items'],
                properties: {
                  name: { type: 'string' },
                  items: { type: 'array', minItems: 1, items: { type: 'string' } },
                },
              },
            },
            why: { type: 'string', description: 'Brief explanation of the classification rule.' },
          },
        },
      ],
    },
    example: {
      mode: 'order',
      prompt: 'Order the stages of a single gradient descent training step.',
      items: [
        'Sample a mini-batch',
        'Run the forward pass',
        'Compute the loss',
        'Backpropagate gradients',
        'Update parameters',
      ],
      why: 'Each stage depends on the output of the previous one: predictions precede loss, loss precedes gradients, and gradients precede weight updates.',
    },
  },
  readcode: {
    env: 'readcode',
    label: ENVIRONMENTS.readcode.label,
    tier: 'basic',
    taskType: 'reading',
    verification: 'python-snippets-and-debug',
    whenToUse: 'Code-reading drills: predicting exact stdout of short Python snippets, optionally followed by fixing a single realistic bug.',
    jsonSchema: {
      type: 'object',
      required: ['snippets'],
      properties: {
        snippets: {
          type: 'array',
          minItems: 2,
          items: {
            type: 'object',
            required: ['code'],
            properties: {
              code: { type: 'string', description: 'Short self-contained Python snippet that prints output and reads no input.' },
              ask: { type: 'string', description: 'Prompt line, e.g. "What does this print?"' },
              output: { type: 'string', description: 'Exact stdout (auto-computed during verification).' },
            },
          },
        },
        debug: {
          type: ['object', 'null'],
          required: ['brief', 'buggy', 'reference', 'tests'],
          properties: {
            brief: { type: 'string', description: 'What the function should do and what goes wrong.' },
            buggy: { type: 'string', description: 'Starter Python code with one realistic bug.' },
            reference: { type: 'string', description: 'Fixed Python code passing all tests.' },
            tests: {
              type: 'array',
              minItems: 1,
              items: {
                type: 'object',
                required: ['name', 'code'],
                properties: { name: { type: 'string' }, code: { type: 'string' } },
              },
            },
          },
        },
      },
    },
    example: {
      snippets: [
        { code: 'nums = [1, 2, 3]\na = nums\na.append(4)\nprint(len(nums))', ask: 'What does this print?' },
        { code: 'def add_item(x, acc=[]):\n    acc.append(x)\n    return acc\nprint(add_item(1), add_item(2))', ask: 'What does this print?' },
      ],
      debug: {
        brief: '`dedupe(items)` should preserve first-seen order without duplicates. Fix the bug.',
        buggy: 'def dedupe(items):\n    return list(set(items))\n',
        reference: 'def dedupe(items):\n    return list(dict.fromkeys(items))\n',
        tests: [
          { name: 'preserves order', code: 'assert dedupe([3, 1, 3, 2, 1]) == [3, 1, 2]' },
          { name: 'empty input', code: 'assert dedupe([]) == []' },
        ],
      },
    },
  },
  sim: {
    env: 'sim',
    label: ENVIRONMENTS.sim.label,
    tier: 'specialized',
    taskType: 'intuition',
    verification: 'js-sandbox',
    whenToUse: 'Interactive intuition building via sliders controlling a small pure-JS numeric model, paired with predict-then-check questions.',
    jsonSchema: {
      type: 'object',
      required: ['intro', 'params', 'compute', 'questions'],
      properties: {
        intro: { type: 'string', description: '1-2 sentences introducing the model (markdown/LaTeX supported).' },
        params: {
          type: 'array',
          minItems: 1,
          maxItems: 4,
          items: {
            type: 'object',
            required: ['name', 'min', 'max', 'step', 'value'],
            properties: {
              name: { type: 'string', pattern: '^[A-Za-z_]\\w*$' },
              label: { type: 'string' },
              min: { type: 'number' },
              max: { type: 'number' },
              step: { type: 'number' },
              value: { type: 'number' },
            },
          },
        },
        compute: { type: 'string', description: 'Body of a JS function(p) returning { labels: string[], values: number[] } (1-24 finite bars), or a line chart { kind: "line", labels: x[], series: [{ name, values }], logy?: true } (up to 4 series of 200 points). Math/plain JS only.' },
        chart: { type: 'string', description: 'Short phrase describing what the chart shows.' },
        questions: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['ask', 'answer'],
            properties: { ask: { type: 'string' }, answer: { type: 'string' } },
          },
        },
      },
    },
    example: {
      intro: 'Compound growth $A(t) = (1 + r)^t$ over 8 periods. Move the rate slider and compare linear vs compounding growth.',
      params: [{ name: 'r', label: 'Rate r', min: 0, max: 0.5, step: 0.05, value: 0.1 }],
      compute: 'const labels = [], values = [];\nfor (let t = 0; t <= 8; t++) { labels.push("t=" + t); values.push(Math.pow(1 + p.r, t)); }\nreturn { labels, values };',
      chart: 'portfolio multiplier after each period',
      questions: [
        { ask: 'Double r from 0.1 to 0.2. Does the final value at t=8 merely double?', answer: 'No: it jumps from 2.14 to 4.30 because compounding raises (1 + r) to the 8th power.' },
      ],
    },
  },
  notebook: {
    env: 'notebook',
    label: ENVIRONMENTS.notebook.label,
    tier: 'specialized',
    taskType: 'data',
    verification: 'python-notebook',
    whenToUse: 'Data analysis and numerical exploration tasks in multi-cell Python (numpy, pandas, matplotlib) with hidden assert checks on named variables.',
    jsonSchema: {
      type: 'object',
      required: ['intro', 'setup', 'tasks'],
      properties: {
        intro: { type: 'string', description: 'Markdown overview of the dataset and goal.' },
        setup: { type: 'string', description: 'Seeded self-contained Python setup code creating the dataset (no files or network).' },
        tasks: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['ask', 'solution', 'check'],
            properties: {
              ask: { type: 'string', description: 'Markdown task naming the variable the learner must compute.' },
              solution: { type: 'string', description: 'Reference Python code for this task.' },
              check: { type: 'string', description: 'Hidden assert statement(s) verifying the variable.' },
            },
          },
        },
      },
    },
    example: {
      intro: 'Inspect daily response latencies (in ms) and compute robust summary statistics.',
      setup: 'latencies = [12, 14, 15, 13, 16, 120, 14, 15]\n',
      tasks: [
        {
          ask: 'Store the arithmetic mean in `mean_ms`.',
          solution: 'mean_ms = sum(latencies) / len(latencies)\n',
          check: 'assert abs(mean_ms - 27.375) < 1e-6',
        },
        {
          ask: 'Store the median latency in `median_ms`.',
          solution: 's = sorted(latencies)\nn = len(s)\nmedian_ms = (s[n // 2 - 1] + s[n // 2]) / 2\n',
          check: 'assert abs(median_ms - 14.5) < 1e-6',
        },
      ],
    },
  },
  trace: {
    env: 'trace',
    label: ENVIRONMENTS.trace.label,
    tier: 'specialized',
    taskType: 'algorithm',
    verification: 'python-trace',
    whenToUse: 'Step-by-step algorithm state tracing where Python code calls built-in trace(var=val, ...) at each step, plus conceptual MCQs.',
    jsonSchema: {
      type: 'object',
      required: ['brief', 'code', 'questions'],
      properties: {
        brief: { type: 'string', description: 'Markdown description of the algorithm and traced variables.' },
        code: { type: 'string', description: 'Top-level runnable Python (no __main__ guard, do not define/import trace) calling trace(...) 4-12 times.' },
        questions: {
          type: 'array',
          items: {
            type: 'object',
            required: ['ask', 'choices', 'answer'],
            properties: {
              ask: { type: 'string' },
              choices: { type: 'array', minItems: 2, items: { type: 'string' } },
              answer: { type: 'integer', minimum: 0 },
              why: { type: 'string' },
            },
          },
        },
        steps: { type: 'array', items: { type: 'object' }, description: 'Recorded trace snapshots (auto-populated during verification).' },
        output: { type: 'string', description: 'Stdout captured during trace execution.' },
      },
    },
    example: {
      brief: 'Binary search for `target = 7` in `arr`. `lo`, `hi`, and `mid` record the active search interval at each check.',
      code: 'arr = [1, 3, 5, 7, 9, 11]\ntarget = 7\nlo, hi = 0, len(arr) - 1\nwhile lo <= hi:\n    mid = (lo + hi) // 2\n    trace(lo=lo, hi=hi, mid=mid, val=arr[mid])\n    if arr[mid] == target:\n        break\n    elif arr[mid] < target:\n        lo = mid + 1\n    else:\n        hi = mid - 1\n',
      questions: [
        { ask: 'After checking mid=2 (val=5), why does lo become 3 instead of 2?', choices: ['arr[2] was already checked and is too small', 'Binary search skips odd indices', 'hi stays fixed forever', 'To avoid integer overflow'], answer: 0, why: 'Because arr[2] < target, index 2 cannot be the answer, so the remaining range starts at mid + 1.' },
      ],
    },
  },
  interview: {
    env: 'interview',
    label: ENVIRONMENTS.interview.label,
    tier: 'specialized',
    taskType: 'interview',
    verification: 'schema-only',
    whenToUse: 'Timed spoken/written mock interview questions (recruiter, behavioral, or technical) with rubric criteria and probing follow-ups.',
    jsonSchema: {
      type: 'object',
      required: ['role', 'questions'],
      properties: {
        role: { type: 'string', description: 'Who is interviewing, e.g. "Backend engineer interviewer" or "Recruiter".' },
        questions: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['ask', 'strong'],
            properties: {
              ask: { type: 'string', description: 'Single spoken question under ~25 words.' },
              seconds: { type: 'number', minimum: 20, maximum: 240, description: 'Target answer length in seconds (default 90).' },
              strong: { type: 'array', minItems: 2, items: { type: 'string' }, description: '3-5 qualities of a strong answer.' },
              followup: { type: 'string', description: 'Complete probing follow-up question with no placeholders or brackets.' },
            },
          },
        },
      },
    },
    example: {
      role: 'Systems engineer interviewer',
      questions: [
        {
          ask: 'Your API p99 latency suddenly tripled after a deploy. How do you narrow down the cause?',
          seconds: 90,
          strong: ['compares recent deploys/config changes and checks error rates and saturation metrics', 'separates DB/downstream latency from app CPU/GC via traces', 'checks whether p50 moved or only tail latency moved', 'describes a safe mitigation such as rollback or shedding load'],
          followup: 'If p50 stayed flat while p99 tripled, what specific failure modes jump to the top of your list?',
        },
      ],
    },
  },
  absorb: {
    env: 'absorb',
    label: ENVIRONMENTS.absorb.label,
    tier: 'specialized',
    taskType: 'absorb',
    verification: 'schema-only',
    whenToUse: 'Active reading over short passages: paraphrase each excerpt, recall its takeaway from a cue, and connect the ideas.',
    jsonSchema: {
      type: 'object',
      required: ['chunks'],
      properties: {
        chunks: {
          type: 'array',
          minItems: 2,
          items: {
            type: 'object',
            required: ['excerpt', 'key', 'cue'],
            properties: {
              excerpt: { type: 'string', description: 'Short 1-4 sentence passage.' },
              key: { type: 'string', description: 'One-sentence core takeaway.' },
              cue: { type: 'string', description: 'Question prompting recall of the takeaway without seeing the excerpt.' },
            },
          },
        },
        connect: { type: 'string', description: 'Optional synthesis question linking the chunks.' },
      },
    },
    example: {
      chunks: [
        {
          excerpt: 'Testing effect experiments show that retrieving an answer from memory strengthens retention far more than re-reading the same passage.',
          key: 'Active retrieval builds stronger long-term memory than passive re-reading.',
          cue: 'Why does self-quizzing beat re-reading notes even when study time is equal?',
        },
        {
          excerpt: 'Spacing practice sessions across days forces effortful reconstruction, which slows short-term fluency but prevents rapid forgetting.',
          key: 'Spaced practice feels harder in the moment but yields much better durability.',
          cue: 'What is the tradeoff between cramming and spaced practice?',
        },
      ],
      connect: 'How could you combine retrieval and spacing when learning a new codebase?',
    },
  },
}

export function validateExercise(env, raw) {
  if (!(env in ENV_SPECS)) return { ok: false, errors: [`Unknown environment "${env}". Valid environments: ${ALL_ENVS.join(', ')}.`], warnings: [] }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['Exercise must be a JSON object.'], warnings: [] }

  const errors = []
  const warnings = []
  let normalized

  if (env === 'explain') {
    const question = trimStr(raw.question, 10_000)
    const rubric = Array.isArray(raw.rubric) ? raw.rubric.map((r) => trimStr(r, 1000)).filter(Boolean) : []
    const reference = trimStr(raw.reference, 20_000)
    if (!question) errors.push('explain.question must be a non-empty string.')
    if (!rubric.length) errors.push('explain.rubric must be a non-empty array of strings.')
    else if (rubric.length < 2) warnings.push('explain.rubric works best with 3-5 distinct rubric points.')
    if (!reference) warnings.push('explain.reference is recommended so learners can compare against a model answer.')
    normalized = { question, rubric, reference }
  } else if (env === 'work') {
    const problem = trimStr(raw.problem, 20_000)
    const reference = Array.isArray(raw.reference) ? raw.reference.map((r) => trimStr(r, 2000)).filter(Boolean) : []
    const answer = trimStr(raw.answer, 2000)
    if (!problem) errors.push('work.problem must be a non-empty string.')
    if (!reference.length) errors.push('work.reference must be a non-empty array of solution step strings.')
    else if (reference.length < 2) warnings.push('work.reference typically has 3-8 steps.')
    if (!answer) warnings.push('work.answer is recommended to anchor the final result during grading.')
    normalized = { problem, reference, ...(answer ? { answer } : {}) }
  } else if (env === 'steps') {
    const problem = trimStr(raw.problem, 20_000)
    const steps = Array.isArray(raw.steps)
      ? raw.steps.map((s) => (s && typeof s === 'object' ? { expected: trimStr(s.expected, 2000), hint: trimStr(s.hint, 1000) } : null)).filter(Boolean)
      : []
    if (!problem) errors.push('steps.problem must be a non-empty string.')
    if (!steps.length || steps.some((s) => !s.expected)) errors.push('steps.steps must be a non-empty array of { expected, hint? } objects with non-empty expected strings.')
    normalized = { problem, steps }
  } else if (env === 'code') {
    const brief = trimStr(raw.brief, 20_000)
    const starter = rawStr(raw.starter, 40_000)
    const reference = rawStr(raw.reference, 40_000)
    const hints = Array.isArray(raw.hints) ? raw.hints.map((h) => trimStr(h, 1000)).filter(Boolean) : []
    const tests = Array.isArray(raw.tests)
      ? raw.tests.map((t, i) => (t && typeof t === 'object' ? { name: trimStr(t.name, 200) || `Test ${i + 1}`, code: rawStr(t.code, 20_000).trim() } : null)).filter(Boolean)
      : []
    if (!brief) warnings.push('code.brief is empty; add a markdown problem statement and function signature.')
    if (!reference.trim()) errors.push('code.reference must be a non-empty Python solution string.')
    if (!tests.length || tests.some((t) => !t.code)) errors.push('code.tests must be a non-empty array of { name, code } objects with non-empty Python assert code.')
    else if (tests.length < 2) warnings.push('Stepwise verifyCode requires at least 2 passing tests in code.tests.')
    if (!starter.trim()) warnings.push('code.starter is empty; provide a function signature stub for the learner.')
    const runtime = raw.runtime === 'server' ? 'server' : undefined
    const moduleName = trimStr(raw.module, 120)
    const needs = Array.isArray(raw.needs) ? raw.needs.map((n) => trimStr(n, 80)).filter(Boolean) : []
    normalized = {
      brief,
      starter,
      reference,
      hints,
      tests,
      ...(moduleName ? { module: moduleName } : {}),
      ...(runtime ? { runtime } : {}),
      ...(needs.length ? { needs } : {}),
    }
  } else if (env === 'drill') {
    const cards = Array.isArray(raw.cards)
      ? raw.cards.map((c) => (c && typeof c === 'object' ? { front: trimStr(c.front, 2000), back: trimStr(c.back, 2000) } : null)).filter(Boolean)
      : []
    if (!cards.length || cards.some((c) => !c.front || !c.back)) errors.push('drill.cards must be a non-empty array of { front, back } objects with non-empty strings.')
    else if (cards.length < 4) warnings.push('drill.cards works best with 4-8 cards.')
    normalized = { cards }
  } else if (env === 'readcode') {
    const snippets = Array.isArray(raw.snippets)
      ? raw.snippets.map((s) => (s && typeof s === 'object' ? { code: rawStr(s.code, 10_000).trim(), ask: trimStr(s.ask, 500) || 'What does this print?', ...(typeof s.output === 'string' ? { output: s.output } : {}) } : null)).filter(Boolean)
      : []
    if (!snippets.length || snippets.some((s) => !s.code)) errors.push('readcode.snippets must be a non-empty array of { code, ask? } objects with non-empty Python code.')
    else if (snippets.length < 2) warnings.push('Stepwise verifyReadCode requires at least 2 runnable snippets that print output.')
    let debug = null
    if (raw.debug && typeof raw.debug === 'object') {
      const d = raw.debug
      const tests = Array.isArray(d.tests)
        ? d.tests.map((t, i) => (t && typeof t === 'object' ? { name: trimStr(t.name, 200) || `Test ${i + 1}`, code: rawStr(t.code, 10_000).trim() } : null)).filter(Boolean)
        : []
      if (!isStr(d.buggy) || !isStr(d.reference) || !tests.length || tests.some((t) => !t.code)) {
        errors.push('readcode.debug must include non-empty buggy, reference, and tests[{ name, code }].')
      } else {
        debug = { brief: trimStr(d.brief, 10_000), buggy: rawStr(d.buggy, 20_000), reference: rawStr(d.reference, 20_000), tests }
      }
    }
    normalized = { snippets, ...(debug ? { debug } : { debug: null }) }
  } else if (env === 'sort') {
    const mode = raw.mode
    const prompt = trimStr(raw.prompt, 5000)
    const why = trimStr(raw.why, 5000)
    if (!prompt) warnings.push('sort.prompt is empty; add a short instruction.')
    if (mode === 'order') {
      const items = Array.isArray(raw.items) ? raw.items.map((x) => trimStr(x, 500)).filter(Boolean) : []
      if (items.length < 3) errors.push('sort (mode="order") requires at least 3 distinct items.')
      else if (new Set(items).size !== items.length) errors.push('sort.items must all be distinct.')
      normalized = { mode: 'order', prompt, items, ...(why ? { why } : {}) }
    } else if (mode === 'buckets') {
      const buckets = Array.isArray(raw.buckets)
        ? raw.buckets.map((b) => (b && typeof b === 'object' ? { name: trimStr(b.name, 200), items: Array.isArray(b.items) ? b.items.map((x) => trimStr(x, 500)).filter(Boolean) : [] } : null)).filter(Boolean)
        : []
      if (buckets.length < 2 || buckets.some((b) => !b.name || !b.items.length)) errors.push('sort (mode="buckets") requires at least 2 named buckets, each with at least 1 item.')
      const allItems = buckets.flatMap((b) => b.items)
      if (new Set(allItems).size !== allItems.length) errors.push('All items across sort.buckets must be unique.')
      normalized = { mode: 'buckets', prompt, buckets, ...(why ? { why } : {}) }
    } else {
      errors.push('sort.mode must be either "order" or "buckets".')
    }
  } else if (env === 'notebook') {
    const intro = trimStr(raw.intro, 10_000)
    const setup = rawStr(raw.setup, 20_000)
    const tasks = Array.isArray(raw.tasks)
      ? raw.tasks.map((t) => (t && typeof t === 'object' ? { ask: trimStr(t.ask, 5000), solution: rawStr(t.solution, 20_000), check: rawStr(t.check, 10_000).trim() } : null)).filter(Boolean)
      : []
    if (!setup.trim()) errors.push('notebook.setup must be a non-empty Python setup string.')
    if (!tasks.length || tasks.some((t) => !t.solution.trim() || !t.check)) errors.push('notebook.tasks must be a non-empty array of { ask, solution, check } objects.')
    normalized = { intro, setup, tasks }
  } else if (env === 'trace') {
    const brief = trimStr(raw.brief, 10_000)
    const code = rawStr(raw.code, 20_000)
    const questions = Array.isArray(raw.questions)
      ? raw.questions.map((q) => (q && typeof q === 'object' ? { ask: trimStr(q.ask, 2000), choices: Array.isArray(q.choices) ? q.choices.map((c) => trimStr(c, 500)).filter(Boolean) : [], answer: q.answer, why: trimStr(q.why, 2000) } : null)).filter(Boolean)
      : []
    if (!code.trim()) errors.push('trace.code must be a non-empty Python string calling trace(...).')
    else if (!/\btrace\s*\(/.test(code)) warnings.push('trace.code does not appear to call trace(...); Stepwise verifyTrace requires at least 2 trace() snapshots.')
    if (!Array.isArray(raw.questions)) errors.push('trace.questions must be an array (can be empty, 1-2 MCQs recommended).')
    else if (questions.some((q) => q.choices.length < 2 || !Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.choices.length)) {
      errors.push('Every entry in trace.questions must have choices (2+ strings) and an integer answer index in range.')
    }
    normalized = {
      brief,
      code,
      questions,
      ...(Array.isArray(raw.steps) ? { steps: raw.steps } : {}),
      ...(typeof raw.output === 'string' ? { output: raw.output } : {}),
    }
  } else if (env === 'absorb') {
    const chunks = Array.isArray(raw.chunks)
      ? raw.chunks.map((c) => (c && typeof c === 'object' ? { excerpt: trimStr(c.excerpt, 5000), key: trimStr(c.key, 1000), cue: trimStr(c.cue, 1000) } : null)).filter(Boolean)
      : []
    const connect = trimStr(raw.connect, 2000)
    if (chunks.length < 2 || chunks.some((c) => !c.excerpt || !c.key || !c.cue)) {
      errors.push('absorb.chunks must have at least 2 items, each with non-empty excerpt, key, and cue.')
    }
    normalized = { chunks, ...(connect ? { connect } : {}) }
  } else if (env === 'interview') {
    const role = trimStr(raw.role, 200) || 'Interviewer'
    const questions = Array.isArray(raw.questions)
      ? raw.questions.map((q) => {
        if (!q || typeof q !== 'object') return null
        const strong = Array.isArray(q.strong) ? q.strong.map((s) => trimStr(s, 1000)).filter(Boolean) : []
        const seconds = Number.isFinite(Number(q.seconds)) ? Math.max(20, Math.min(240, Math.round(Number(q.seconds)))) : 90
        const followup = trimStr(q.followup, 1000)
        return { ask: trimStr(q.ask, 1000), seconds, strong, ...(followup ? { followup } : {}) }
      }).filter(Boolean)
      : []
    if (!questions.length || questions.some((q) => !q.ask || !q.strong.length)) {
      errors.push('interview.questions must be a non-empty array of { ask, strong[], seconds?, followup? }.')
    }
    if (questions.some((q) => q.followup && /\[[^\]]*\]|\{[^}]*\}/.test(q.followup))) {
      warnings.push('interview.questions[].followup contains brackets/placeholders; Stepwise hides follow-ups with [...] or {...}.')
    }
    normalized = { role, questions }
  } else if (env === 'sim') {
    const intro = trimStr(raw.intro, 5000)
    const chart = trimStr(raw.chart, 500)
    const compute = rawStr(raw.compute, 20_000)
    const params = Array.isArray(raw.params)
      ? raw.params.map((q) => (q && typeof q === 'object' ? { name: trimStr(q.name, 60), label: trimStr(q.label, 120) || trimStr(q.name, 60), min: Number(q.min), max: Number(q.max), step: Number(q.step), value: Number(q.value) } : null)).filter(Boolean)
      : []
    const questions = Array.isArray(raw.questions)
      ? raw.questions.map((q) => (q && typeof q === 'object' ? { ask: trimStr(q.ask, 2000), answer: trimStr(q.answer, 2000) } : null)).filter(Boolean)
      : []
    if (!compute.trim()) errors.push('sim.compute must be a non-empty JavaScript function body returning { labels, values } bars or a { kind: "line", labels, series } line chart.')
    if (!params.length || params.some((q) => !/^[A-Za-z_]\w*$/.test(q.name) || ![q.min, q.max, q.step, q.value].every(Number.isFinite) || !(q.min < q.max) || !(q.step > 0))) {
      errors.push('sim.params must have 1-4 valid slider params with identifier name, finite min < max, step > 0, and finite value.')
    }
    if (!questions.length || questions.some((q) => !q.ask || !q.answer)) {
      errors.push('sim.questions must be a non-empty array of { ask, answer } objects.')
    }
    normalized = { intro, params, compute, ...(chart ? { chart } : {}), questions }
  }

  const ok = errors.length === 0 && Boolean(normalized) && VALID[env](normalized)
  if (!ok && errors.length === 0) errors.push(`Exercise did not satisfy Stepwise's ${env} validator.`)
  return { ok, errors, warnings, ...(ok ? { normalized } : {}) }
}

export function cleanSeededExercise(env, raw) {
  const checked = validateExercise(env, raw)
  if (!checked.ok) return null
  const out = checked.normalized
  const defaultType = TYPE_FOR_ENV[env]
  if (env !== envFor(defaultType)) return { ...out, env }
  return out
}

const SIGNALS = [
  { env: 'code', patterns: [/\b(implement|write a function|python function|def\s+\w+|class\s+Solution|unit test|assert|leetcode|coding problem|return\s+)/i], why: 'Best when the learner writes runnable Python code checked by unit tests.' },
  { env: 'readcode', patterns: [/\b(what does this print|predict.*output|find the bug|fix the bug|debug|buggy|spot the bug|code reading)\b/i], why: 'Best for predicting program output and fixing a realistic bug in existing code.' },
  { env: 'work', patterns: [/\b(derive|derivation|prove|proof|calculate|compute by hand|solve the equation|gradient of|integral|matrix|probability|bayes)\b/i], why: 'Best for multi-step math, derivations, proofs, or designs graded move by move.' },
  { env: 'steps', patterns: [/\b(step by step|guided|scaffolded|walk through|intermediate step|one step at a time)\b/i], why: 'Best when a multi-step problem benefits from guided intermediate checkpoints with hints.' },
  { env: 'explain', patterns: [/\b(explain|why does|compare|tradeoff|conceptual|describe how|in your own words|what happens if|short answer|essay)\b/i], why: 'Best for conceptual explanations checked against a rubric.' },
  { env: 'drill', patterns: [/\b(flashcard|memorize|recall|vocabulary|definitions|terms|anki|quizlet|cheat sheet|formulas by heart)\b/i], why: 'Best for crisp active-recall flashcards.' },
  { env: 'sort', patterns: [/\b(put in order|sequence|chronological|pipeline stages|lifecycle|categorize|classify|bucket|group into|sort the steps)\b/i], why: 'Best for ordering steps in a process or categorizing items into buckets.' },
  { env: 'notebook', patterns: [/\b(pandas|numpy|matplotlib|dataframe|dataset|csv|plot|histogram|data analysis|eda|jupyter|notebook)\b/i], why: 'Best for multi-cell Python data exploration with numpy/pandas/matplotlib.' },
  { env: 'trace', patterns: [/\b(trace|dry run|step through.*algorithm|bfs|dfs|dijkstra|quicksort|mergesort|dynamic programming table|pointer state|heap state)\b/i], why: 'Best for tracing algorithm state snapshots step by step.' },
  { env: 'sim', patterns: [/\b(slider|interactive|parameter|sensitivity|hyperparameter|learning rate|explore how.*changes|simulation|visual intuition)\b/i], why: 'Best when moving sliders on a small numeric model builds intuition.' },
  { env: 'interview', patterns: [/\b(interview|behavioral|recruiter|tell me about a time|star method|mock interview|spoken|system design interview)\b/i], why: 'Best for timed spoken mock interview practice.' },
  { env: 'absorb', patterns: [/\b(article|blog post|paper excerpt|reading passage|summarize excerpt|absorb|read and retain)\b/i], why: 'Best for actively paraphrasing and recalling key passages from text.' },
]

export function recommendEnvironments(description, { preferBasic = true } = {}) {
  const text = String(description ?? '')
  const scored = SIGNALS.map((s) => {
    const hits = s.patterns.reduce((n, re) => n + (re.test(text) ? 2 : 0), 0)
    const tier = ENV_SPECS[s.env].tier
    const bonus = preferBasic && tier === 'basic' ? 0.5 : 0
    return { env: s.env, label: ENV_SPECS[s.env].label, tier, taskType: ENV_SPECS[s.env].taskType, score: hits + bonus, matched: hits > 0, why: s.why }
  })
  scored.sort((a, b) => b.score - a.score)
  if (!scored[0].matched) {
    return ['explain', 'work', 'drill'].map((env) => ({
      env,
      label: ENV_SPECS[env].label,
      tier: ENV_SPECS[env].tier,
      taskType: ENV_SPECS[env].taskType,
      why: ENV_SPECS[env].whenToUse,
    }))
  }
  return scored.slice(0, 3).map(({ env, label, tier, taskType, why }) => ({ env, label, tier, taskType, why }))
}

export function buildTrackFromSteps({ title, objective, source = '', steps }, now = Date.now()) {
  if (!isStr(title)) throw new Error('Track title must be a non-empty string.')
  if (!isStr(objective)) throw new Error('Track objective must be a non-empty string.')
  if (!Array.isArray(steps) || !steps.length) throw new Error('Track must contain at least 1 step.')
  if (steps.length > 30) throw new Error('Track can contain at most 30 steps.')

  const concepts = []
  const seeded = {}
  const errors = []
  const warnings = []

  for (const [idx, step] of steps.entries()) {
    if (!step || typeof step !== 'object') {
      errors.push(`Step ${idx + 1} must be an object.`)
      continue
    }
    const env = step.env
    if (!(env in ENV_SPECS)) {
      errors.push(`Step ${idx + 1}: unknown env "${env}".`)
      continue
    }
    const name = trimStr(step.name, 200)
    if (!name) {
      errors.push(`Step ${idx + 1}: name must be a non-empty string.`)
      continue
    }
    const checked = validateExercise(env, step.exercise)
    if (!checked.ok) {
      for (const e of checked.errors) errors.push(`Step ${idx + 1} (${name}): ${e}`)
      continue
    }
    for (const w of checked.warnings) warnings.push(`Step ${idx + 1} (${name}): ${w}`)

    let id = slug(step.id || name) || `step-${concepts.length + 1}`
    while (concepts.some((c) => c.id === id)) id += '-2'
    const earlier = new Set(concepts.map((c) => c.id))
    const type = TASK_TYPES.includes(step.type) ? step.type : TYPE_FOR_ENV[env]
    const envs = [env, ...topEnvs(type, [env]).filter((e) => e !== env)].slice(0, 3)
    const prereqs = (Array.isArray(step.prereqs) ? step.prereqs : [])
      .map((p) => slug(String(p)))
      .filter((p) => earlier.has(p))

    concepts.push({
      id,
      name,
      type,
      summary: trimStr(step.summary, 1000),
      envs,
      quote: trimStr(step.quote, 500),
      grounded: source && step.quote ? source.toLowerCase().includes(String(step.quote).toLowerCase().trim()) : null,
      prereqs,
      pL: BKT.init,
      attempts: 0,
      misses: 0,
      review: null,
    })

    seeded[id] = env !== envFor(type) ? { ...checked.normalized, env } : checked.normalized
  }

  if (errors.length) return { ok: false, errors, warnings }

  const track = {
    id: crypto.randomUUID(),
    objective: trimStr(objective, 500),
    title: trimStr(title, 200),
    source: rawStr(source, 60_000),
    concepts,
    seeded,
    log: [],
    createdAt: now,
  }

  if (!validTracks([track])) return { ok: false, errors: ['Constructed track failed Stepwise validTracks check.'], warnings }
  return { ok: true, errors: [], warnings, track, importJson: { tracks: [track] } }
}
