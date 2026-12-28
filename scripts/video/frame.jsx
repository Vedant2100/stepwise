// One frame of the illustrated video: the top is left clear for the picture,
// and the panel below holds the app's own diagram with the line being spoken.
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import '@fontsource-variable/atkinson-hyperlegible-next'
import '../../src/index.css'
import './frame.css'
import Diagram from '../../src/components/Diagram.jsx'

const root = createRoot(document.getElementById('root'))

function Frame({ kicker, title, scene, step, says, posts }) {
  return (
    <div className="vf">
      <div className="vf-panel">
        {kicker && <p className="vf-kicker">{kicker}</p>}
        {title && <h1 className={`vf-title${scene ? '' : ' big'}`}>{title}</h1>}
        {scene && <div className="vf-dia"><Diagram scene={scene} step={step} /></div>}
        {posts && <ul className="vf-posts">{posts.map((p) => <li key={p}>{p}</li>)}</ul>}
        {says && <p className="vf-says">{says}</p>}
      </div>
    </div>
  )
}

window.renderFrame = (props) => {
  flushSync(() => root.render(<Frame {...props} />))
  return document.fonts.ready.then(() => true)
}
window.frameReady = true
