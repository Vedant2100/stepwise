import { useState } from 'react'
import { Mark } from './Icons.jsx'
import './McpSetup.css'

const url = 'https://trystepwise.vercel.app/api/mcp'
const config = (server) => ({ mcpServers: { stepwise: server } })
const clients = [
  { name: 'Server URL', text: url, help: 'Add a remote MCP server named Stepwise. Choose Streamable HTTP and OAuth. In ChatGPT Web, choose Plugins → Add → Add custom MCP server if available.' },
  { name: 'Claude Code', text: 'claude mcp add --transport http stepwise ' + url, help: 'Run in your terminal. Open /mcp in Claude Code and authenticate Stepwise.' },
  { name: 'Codex', text: 'codex mcp add stepwise --url ' + url, help: 'Run in your terminal. If sign-in doesn’t start, run codex mcp login stepwise.' },
  { name: 'Cursor', json: config({ url }), help: 'Add this server to .cursor/mcp.json in your project.' },
  { name: 'VS Code', json: { servers: { stepwise: { type: 'http', url } } }, help: 'Add this server to .vscode/mcp.json in your workspace, then start Stepwise.' },
  { name: 'Other agents', json: config({ type: 'http', url }), help: 'For agents that use mcpServers and support HTTP, add this entry to your MCP settings.' },
  { name: 'Stdio', json: config({ command: 'npx', args: ['-y', 'mcp-remote@0.19.0', url] }), help: 'For local-command clients with Node.js installed. This runs the third-party mcp-remote bridge on your machine and opens a browser for sign-in.' },
]

function SetupCode({ client }) {
  const [status, setStatus] = useState('')
  const value = client.text ?? JSON.stringify(client.json, null, 2)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setStatus('Copied')
    } catch {
      setStatus('Select the text above and copy it manually.')
    }
  }
  return (
    <>
      <p>{client.help} {client.json && 'Keep any existing servers when merging.'}</p>
      <pre><code>{value}</code></pre>
      <div className="mcp-actions">
        <button className="btn" onClick={copy}>Copy {client.json ? 'JSON' : client.text === url ? 'URL' : 'command'}</button>
        {client.json && <a download="mcp.json" href={'data:application/json;charset=utf-8,' + encodeURIComponent(value)}>Download mcp.json</a>}
        <span role="status">{status}</span>
      </div>
    </>
  )
}

export default function McpSetup() {
  const [client, setClient] = useState(clients[0])
  return (
    <main className="mcp-setup">
      <a href="/"><Mark /> Stepwise</a>
      <h1>Connect your AI agent</h1>
      <p>Turn notes into exercises, save climbs and check due reviews from an agent that supports the Model Context Protocol (MCP).</p>
      <section aria-label="Agent setup">
        <div className="mcp-options">
          {clients.map((item) => <button key={item.name} aria-pressed={client === item} onClick={() => setClient(item)}>{item.name}</button>)}
        </div>
        <SetupCode key={client.name} client={client} />
      </section>
      <h2>Sign in to Stepwise</h2>
      <p>Open Stepwise in your agent and approve access to read your progress and save or update climbs. Return to the agent and try asking</p>
      <blockquote>“What’s due for review in my Stepwise library?”</blockquote>
      <p>To disconnect, remove Stepwise in your agent’s MCP settings. Never paste your password or session cookie into chat.</p>
    </main>
  )
}
