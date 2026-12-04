import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import SharedClimb from './components/SharedClimb.jsx'
import { shareId } from './lib/share.js'
import '@fontsource-variable/atkinson-hyperlegible-next'
import '@fontsource-variable/atkinson-hyperlegible-mono'
import '@fontsource-variable/literata'
import 'katex/dist/katex.min.css'
import './index.css'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {shareId() ? <SharedClimb id={shareId()} /> : <App />}
  </StrictMode>,
)
