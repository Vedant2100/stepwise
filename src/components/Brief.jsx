import { splitBrief } from '../lib/brief.js'
import Md from './Md.jsx'

// A step's brief with the task first, a one-line check under it, the context
// and worked example folded under Background, and the source in small print.
export default function Brief({ children }) {
  const b = splitBrief(children)
  if (!b) return <Md>{children}</Md>
  return (
    <div className="brief">
      <div className="brief-main"><Md>{b.main}</Md></div>
      {b.figure && <div className="brief-figure"><Md>{b.figure}</Md></div>}
      {b.check && <div className="brief-check"><Md>{b.check}</Md></div>}
      {b.background.length > 0 && (
        <details className="brief-bg">
          <summary>{b.background.map((p, i) => (i ? (p.label || 'background').toLowerCase() : p.label || 'Background')).join(' and ')}</summary>
          {b.background.map((p, i) => (
            <div key={i} className="brief-part">
              {p.label && <p className="brief-label">{p.label}</p>}
              <Md>{p.text}</Md>
            </div>
          ))}
        </details>
      )}
      {b.source && <div className="brief-src"><Md>{`Source: ${b.source}`}</Md></div>}
    </div>
  )
}
