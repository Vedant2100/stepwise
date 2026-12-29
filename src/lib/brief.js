// Seeded steps write their brief as labelled paragraphs: **Context.**,
// **Worked example.**, **Your task.**, **Think about / verify.** and
// **Official source:**. Split them so the task can lead and the rest can
// fold away; a **Figure.** paragraph stays in view under the task. Returns null for a brief without labels, which renders as is.
const LABEL = /^\*\*([^*\n]{2,40}?)[.:]\*\*\s*/

export function splitBrief(md) {
  if (typeof md !== 'string' || !LABEL.test(md.trimStart())) return null
  const parts = []
  for (const para of md.trim().split(/\n{2,}/)) {
    const m = para.match(LABEL)
    if (m) parts.push({ label: m[1].trim(), text: para.slice(m[0].length).trim() })
    else if (parts.length) parts[parts.length - 1].text += `\n\n${para}`
    else parts.push({ label: '', text: para })
  }
  const take = (re) => {
    const i = parts.findIndex((p) => re.test(p.label))
    return i < 0 ? null : parts.splice(i, 1)[0].text
  }
  const task = take(/^your task$/i)
  const check = take(/^think about|^verify|^check/i)
  const source = take(/^(official )?sources?$/i)
  const figure = take(/^(figure|picture|diagram)$/i)
  const main = task ?? (parts.length ? parts.shift().text : '')
  if (!main) return null
  return { main, figure, check, source, background: parts.filter((p) => p.text) }
}

// Answers and cards often end with a "**Official source:** [label](url)"
// paragraph. Pull it off so the answer reads cleanly and the source can sit
// under it in small print.
const SOURCE = /(?:^|\n{2,})\s*(?:\*\*)?(?:official\s+)?sources?(?:[.:]\*\*|\*\*[.:]|:)\s*([\s\S]+)$/i
// Learners never see where an exercise came from: a paragraph that is only a source or recording line
// ("**Official source:** [A1 handout](...) · `train_bpe`", "**Watch:** [Lecture 1 at 05:33](...)") is dropped
// wherever step text is shown. The line stays in the climb's data.
const SOURCE_LINE = /(^|\n)[ \t]*(?:\*\*)?(?:(?:official\s+)?sources?(?:\*\*)?\s*:|watch(?:\*\*)?\s*:\s*(?:\*\*)?\s*\[)[^\n]*(?=\n|$)/gi
export function hideSources(md) {
  if (typeof md !== 'string' || !/source|watch/i.test(md)) return md
  return md.replace(SOURCE_LINE, '$1').replace(/\n{3,}/g, '\n\n').trim()
}

export function splitSource(md) {
  if (typeof md !== 'string') return { body: md, source: null }
  const m = md.match(SOURCE)
  if (!m || m.index === 0) return { body: md, source: null }
  return { body: md.slice(0, m.index).trim(), source: m[1].trim() }
}

// Pictures a model may put in step text: only images its SOURCE carries (a
// post's figures as server/readable.js kept them, a repository's pinned
// images, a learner's own pasted Markdown). Any other image link is dropped,
// so a generated step never loads a picture the model made up or one from a
// host the learner's material never named. Code fields are left alone.
const IMAGE = /!\[([^\]\n]*)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"\n]*")?\s*\)/g
const CODE_FIELDS = new Set(['code', 'starter', 'reference', 'solution', 'setup', 'check', 'compute', 'buggy', 'tests'])
const EMPTY_FIGURE = /(^|\n)\*\*(?:figure|picture|diagram)[.:]\*\*[ \t]*(?=\n|$)/gi

export const sourceImages = (source) => new Set([...String(source ?? '').matchAll(IMAGE)].map((m) => m[2]))
export const withoutImages = (md) => String(md ?? '').replace(IMAGE, '').trim()

export function keepSourceImages(value, allowed) {
  if (typeof value === 'string') {
    if (!value.includes('![')) return value
    const kept = value.replace(IMAGE, (all, alt, url) => (allowed.has(url) ? `![${alt.trim()}](${url})` : ''))
    return kept === value ? value : kept.replace(EMPTY_FIGURE, '$1').replace(/\n{3,}/g, '\n\n').trim()
  }
  if (Array.isArray(value)) return value.map((v) => keepSourceImages(v, allowed))
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, CODE_FIELDS.has(k) ? v : keepSourceImages(v, allowed)]))
  return value
}
