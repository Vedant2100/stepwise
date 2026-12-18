import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import McpSetup from './components/McpSetup.jsx'
import App from './App.jsx'
import SharedClimb from './components/SharedClimb.jsx'
import { shareId } from './lib/share.js'
import '@fontsource-variable/atkinson-hyperlegible-next'
import '@fontsource-variable/jetbrains-mono'
import '@fontsource-variable/literata'
import '@fontsource/libre-baskerville/400.css'
import '@fontsource/libre-baskerville/700.css'
import '@fontsource-variable/eb-garamond'
import '@fontsource/opendyslexic/400.css'
import '@fontsource/opendyslexic/700.css'
import './index.css'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {/^\/mcp\/?$/.test(location.pathname) ? <McpSetup /> : shareId() ? <SharedClimb id={shareId()} /> : <App />}
  </StrictMode>,
)
