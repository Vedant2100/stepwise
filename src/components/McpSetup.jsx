import { useRef, useState } from 'react'
import { Mark } from './Icons.jsx'
import './McpSetup.css'

const url = 'https://trystepwise.vercel.app/api/mcp'
const config = (server) => ({ mcpServers: { stepwise: server } })
// One line per agent: the one thing to do with the code below it.
const clients = [
  { name: 'Claude Code', text: 'claude mcp add --transport http stepwise ' + url, help: 'Run this in your terminal, then open /mcp in Claude Code to sign in.' },
  { name: 'Codex', text: 'codex mcp add stepwise --url ' + url, help: 'Run this in your terminal.' },
  { name: 'Cursor', json: config({ url }), help: 'Add this to .cursor/mcp.json in your project.' },
  { name: 'VS Code', json: { servers: { stepwise: { type: 'http', url } } }, help: 'Add this to .vscode/mcp.json in your workspace.' },
  { name: 'Server URL', text: url, help: 'Add a remote MCP server with this URL, using Streamable HTTP and OAuth.' },
  { name: 'Other agents', json: config({ type: 'http', url }), help: 'Add this entry to your agent’s MCP settings.' },
  { name: 'Stdio', json: config({ command: 'npx', args: ['-y', 'mcp-remote@0.19.0', url] }), help: 'For agents that run local commands; needs Node.js.' },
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
        <p className="li mcp-help">{client.help}</p>
      </div>
      <pre className="mcp-code"><code ref={codeRef}>{value}</code></pre>
      <div className="list">
        <button className="li accent" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
        {client.json && <a className="li accent" download="mcp.json" href={'data:application/json;charset=utf-8,' + encodeURIComponent(value)}>Download mcp.json</a>}
        <p className="li mcp-help">Then ask your agent: “What’s due for review in my Stepwise library?”</p>
        <p className="li mcp-help">Never paste your password into chat.</p>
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
