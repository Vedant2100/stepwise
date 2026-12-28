// Learner-facing text is Markdown with TeX. Some places need a plain string:
// an aria-label or title attribute, the tab title, an <option>, a confirm()
// prompt, and the interview voice, which would otherwise read "dollar x caret
// two". plain() turns the Markdown into the words a reader sees, and the TeX
// into readable symbols. It never changes stored text: answers and matching
// keep using the string as written.

const SYMBOLS = {
  times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
  approx: '≈', sim: '~', equiv: '≡', propto: '∝', infty: '∞', to: '→', rightarrow: '→', leftarrow: '←',
  Rightarrow: '⇒', implies: '⇒', iff: '⇔', mapsto: '↦', in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆',
  cup: '∪', cap: '∩', emptyset: '∅', forall: '∀', exists: '∃', neg: '¬', land: '∧', lor: '∨', partial: '∂',
  nabla: '∇', sum: 'Σ', prod: 'Π', int: '∫', sqrt: '√', ldots: '…', cdots: '…', dots: '…', circ: '∘',
  log: 'log', ln: 'ln', exp: 'exp', sin: 'sin', cos: 'cos', tan: 'tan', max: 'max', min: 'min', lim: 'lim',
  arg: 'arg', argmax: 'argmax', argmin: 'argmin', det: 'det', Pr: 'Pr', mid: '|',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ',
  iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ',
  phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ',
  Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
}
const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', n: 'ⁿ', i: 'ⁱ' }
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋' }

// A script that every character can be written small (x^2, x_{10}) gets the
// small characters; anything else stays readable as ^(...) or _(...).
const script = (body, map, mark) => ([...body].every((ch) => map[ch]) ? [...body].map((ch) => map[ch]).join('') : body.length === 1 ? `${mark}${body}` : `${mark}(${body})`)

export function plainTex(tex) {
  let s = tex
  for (let k = 0; k < 4; k++) {
    s = s
      .replace(/\\(?:text|textbf|textit|mathrm|mathbf|mathit|mathcal|mathbb|operatorname|boldsymbol|mbox)\s*\{([^{}]*)\}/g, '$1')
      .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (_, a, b) => `${/^\w+$/.test(a) ? a : `(${a})`}/${/^\w+$/.test(b) ? b : `(${b})`}`)
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, (_, a) => `√${/^\w+$/.test(a) ? a : `(${a})`}`)
      .replace(/\^\{([^{}]*)\}/g, (_, a) => script(a, SUP, '^'))
      .replace(/_\{([^{}]*)\}/g, (_, a) => script(a, SUB, '_'))
  }
  return s
    .replace(/\^([0-9a-zA-Z+-])/g, (_, a) => script(a, SUP, '^'))
    .replace(/_([0-9a-zA-Z])/g, (_, a) => script(a, SUB, '_'))
    .replace(/\\left|\\right|\\big|\\Big|\\bigg|\\Bigg/g, '')
    .replace(/\\([a-zA-Z]+)/g, (_, name) => SYMBOLS[name] ?? name)
    .replace(/\\[,;:! ]/g, ' ')
    .replace(/\\([{}$%&#_|])/g, '$1')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function plain(md) {
  if (md == null) return ''
  let s = String(md)
  const code = []
  const keep = (t) => `\uE000${code.push(t.replace(/\s+/g, ' ')) - 1}\uE001`
  s = s
    // A diagram has no words to read; any other fenced block keeps its code.
    .replace(/^ {0,3}(`{3,}|~{3,})[ \t]*mermaid[^\n]*\n[\s\S]*?(?:\n {0,3}\1[ \t]*(?=\n|(?![\s\S]))|(?![\s\S]))/gim, '')
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n([\s\S]*?)(?:\n {0,3}\1[ \t]*(?=\n|(?![\s\S]))|(?![\s\S]))/gm, (_, f, body) => keep(body))
    .replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, f, body) => keep(body.trim()))
    .replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^$\n]+?)\$/g, (_, a, b, c, d) => keep(plainTex(a ?? b ?? c ?? d)))
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
    .replace(/^ {0,3}#{1,6}[ \t]+/gm, '')
    .replace(/^ {0,3}>[ \t]?/gm, '')
    .replace(/^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t]*$/gm, '')
    .replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (_, row) => row.split('|').map((c) => c.trim()).filter(Boolean).join(', '))
    .replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+(\[[ xX]\][ \t]+)?/gm, '')
    .replace(/^ {0,3}([-*_])([ \t]*\1){2,}[ \t]*$/gm, '')
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2')
    .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?!\*)/g, '$1$2')
    .replace(/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g, '$1$2')
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '$1')
    .replace(/\\([\\`*_{}[\]()#+\-.!|~>$])/g, '$1')
  // Lines that were separate list items or paragraphs read as separate
  // sentences; a line that already ends a sentence keeps its own mark.
  return s
    .split(/\n+/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((l, k, all) => (k < all.length - 1 && !/[.!?:;,]$/.test(l) ? `${l}.` : l))
    .join(' ')
    .replace(/\uE000(\d+)\uE001/g, (_, k) => code[k])
}
