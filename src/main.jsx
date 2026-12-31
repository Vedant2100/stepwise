import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import Crash from './components/Crash.jsx'
import SharedClimb from './components/SharedClimb.jsx'
import { shareId } from './lib/share.js'
import '@fontsource-variable/atkinson-hyperlegible-next'
import '@fontsource-variable/ibm-plex-sans'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import '@fontsource-variable/jetbrains-mono'
import '@fontsource-variable/literata'
import '@fontsource/libre-baskerville/400.css'
import '@fontsource/libre-baskerville/700.css'
import '@fontsource-variable/eb-garamond'
import '@fontsource/opendyslexic/400.css'
import '@fontsource/opendyslexic/700.css'
import './index.css'
import './minimal.css'
import './styles/goal-page.css'

const OAuthConsent = lazy(() => import('./components/OAuthConsent.jsx'))

const McpSetup = lazy(() => import('./components/McpSetup.jsx'))

// The Ask panel's glass look; after the base styles so it wins over them.
import './styles/ask.css'

function Root() {
  if (location.pathname === '/connect') return <OAuthConsent />
  if (/^\/mcp\/?$/.test(location.pathname)) return <McpSetup />
  const id = shareId()
  return id ? <SharedClimb id={id} /> : <App />
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Crash><Suspense fallback={null}><Root /></Suspense></Crash>
  </StrictMode>,
)

// Practice workspaces' shared button set and step bar; loads after the base styles so it wins over them.
import './styles/workspace.css'

// World: the floating title and the islands' speech bubbles.
import './styles/world.css'
// Last: takes the fills and outlines off the containers that still read as boxes.
import './styles/no-boxes.css'
import './styles/panels.css'
import './styles/step.css'
import './styles/landing.css'
import './styles/type.css'
import './styles/progress.css'
import './styles/watch.css'
import './styles/tokens.css'
// After tokens: Home's ready-made rows, the message box and the side sheets without boxes.
import './styles/audit-base.css'
import './styles/audit-steps.css'
import './styles/audit-reading.css'
import './styles/audit-video.css'
