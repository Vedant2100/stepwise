import { useRef, useState } from 'react'
import { Mark } from './Icons.jsx'
import './McpSetup.css'

const url = 'https://trystepwise.vercel.app/api/mcp'
const config = (server) => ({ mcpServers: { stepwise: server } })
const clients = [
  { name: 'Claude Code', text: 'claude mcp add --transport http stepwise ' + url },
  { name: 'Codex', text: 'codex mcp add stepwise --url ' + url },
  { name: 'Cursor', json: config({ url }) },
  { name: 'VS Code', json: { servers: { stepwise: { type: 'http', url } } } },
  { name: 'Server URL', text: url },
  { name: 'Other agents', json: config({ type: 'http', url }) },
  { name: 'Stdio', json: config({ command: 'npx', args: ['-y', 'mcp-remote@0.19.0', url] }) },
]

// The setup itself: pick the agent, copy what it needs. Used in the Settings sheet and on the /mcp page.
export function McpBody() {
  const [client, setClient] = useState(clients[0])
  const [copied, setCopied] = useState(false)
  const codeRef = useRef(null)
  const value = client.text ?? JSON.stringify(client.json, null, 2)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
    } catch {
      // No clipboard access: select the code so a long-press or Cmd+C copies it.
      getSelection().selectAllChildren(codeRef.current)
    }
  }
  return (
    <div className="mcp-body">
      <div className="list">
        <label className="li">
          <span>Agent</span>
          <select aria-label="Agent" value={client.name} onChange={(e) => { setClient(clients.find((c) => c.name === e.target.value)); setCopied(false) }}>
            {clients.map((c) => <option key={c.name}>{c.name}</option>)}
          </select>
        </label>
      </div>
      <pre className="mcp-code"><code ref={codeRef}>{value}</code></pre>
      <div className="list">
        <button className="li accent" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
        {client.json && <a className="li accent" download="mcp.json" href={'data:application/json;charset=utf-8,' + encodeURIComponent(value)}>Download mcp.json</a>}
        <p className="mcp-warn">Never paste your password into chat.</p>
      </div>
    </div>
  )
}

export default function McpSetup() {
  return (
    <main className="mcp-setup">
      <a className="mcp-home" href="/"><Mark /> Stepwise</a>
      <h1>Connect an agent</h1>
      <McpBody />
    </main>
  )
}
