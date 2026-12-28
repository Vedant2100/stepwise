import { splitBrief } from '../lib/brief.js'
import Md from './Md.jsx'

// A step's brief with the task first, a one-line check under it, and the context
// and worked example folded under Background. The source isn't shown: a leading
// handout reference like "A3 §2.1." is dropped from the task too.
const REF = /^[A-Z]\d+ §[\d.]*\d\.?\s+/
export default function Brief({ children }) {
  const b = splitBrief(children)
  if (!b) return <Md>{children}</Md>
  return (
    <div className="brief">
      <div className="brief-main"><Md>{b.source ? b.main.replace(REF, '') : b.main}</Md></div>
      {b.figure && <div className="brief-figure"><Md>{b.figure}</Md></div>}
      {b.check && <div className="brief-check"><Md>{b.check}</Md></div>}
      {b.background.length > 0 && (
        <details className="brief-bg">
          <summary>{b.background.map((p, i) => (i ? (p.label || 'background').toLowerCase() : p.label || 'Background')).join(' and ')}</summary>
          {b.background.map((p, i) => (
            <div key={i} className="brief-part">
              <Md>{p.label ? `**${p.label}.** ${p.text}` : p.text}</Md>
            </div>
          ))}
        </details>
      )}
    </div>
  )
}
