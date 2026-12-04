import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import SharedClimb from './components/SharedClimb.jsx'
import ClimbsPage from './components/ClimbsPage.jsx'
import { shareId } from './lib/share.js'
import '@fontsource-variable/atkinson-hyperlegible-next'
import '@fontsource-variable/atkinson-hyperlegible-mono'
import '@fontsource-variable/literata'
import '@fontsource/libre-baskerville/400.css'
import '@fontsource/libre-baskerville/700.css'
import '@fontsource-variable/eb-garamond'
import '@fontsource/opendyslexic/400.css'
import '@fontsource/opendyslexic/700.css'
import 'katex/dist/katex.min.css'
import './index.css'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {shareId() ? <SharedClimb id={shareId()} /> : /^\/climbs\/?$/.test(location.pathname) ? <ClimbsPage /> : <App />}
  </StrictMode>,
)
