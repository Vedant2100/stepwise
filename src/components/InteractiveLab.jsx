import { useState } from 'react'
import './InteractiveLab.css'

// The remote app keeps its own origin, storage, and runtime. No Stepwise data
// is injected, and the sandbox cannot navigate the enclosing Stepwise page.
// Remain mounted when switching to the checkpoint, so lab state survives.
export default function InteractiveLab({ lab, hidden, active }) {
  const [epoch, setEpoch] = useState(0)
  return (
    <section className="interactive-lab-panel" hidden={hidden} aria-label={lab.title + ' interactive lab'}>
      <div className="interactive-lab-toolbar">
        <span>{lab.provider}</span>
        <button className="btn ghost sm" type="button" onClick={() => setEpoch(e => e + 1)}>Reload lab</button>
      </div>
      {active && <iframe
        key={lab.id + ':' + epoch}
        className="interactive-lab-frame"
        title={lab.title + ' — interactive lab'}
        src={lab.url}
        sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer"
        allow="fullscreen"
        allowFullScreen
      />}
    </section>
  )
}
