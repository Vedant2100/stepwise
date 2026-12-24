// Seeded steps write their brief as labelled paragraphs: **Context.**,
// **Worked example.**, **Your task.**, **Think about / verify.** and
// **Official source:**. Split them so the task can lead and the rest can
// fold away. Returns null for a brief without labels, which renders as is.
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
  const main = task ?? (parts.length ? parts.shift().text : '')
  if (!main) return null
  return { main, check, source, background: parts.filter((p) => p.text) }
}
