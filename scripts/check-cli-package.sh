#!/usr/bin/env bash
# Test the artifact customers install, not imports from the source checkout.
set -euo pipefail
tmp="$(mktemp -d)"
pid=""
cleanup() {
  if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
archive="$(npm pack --silent --pack-destination "$tmp")"
mkdir -p "$tmp/install"
npm install --prefix "$tmp/install" --omit=dev --no-audit --no-fund --ignore-scripts "$tmp/$archive"
export XDG_CONFIG_HOME="$tmp/config"
export STEPWISE_STORE_FILE="$tmp/config/stepwise/data.json"
entry="$tmp/install/node_modules/getstepwise/bin"
port="$(node --input-type=module -e 'import {createServer} from "node:net"; const s=createServer(); s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')"
node "$entry/stepwise.mjs" --no-open --port "$port" >"$tmp/cli.log" 2>&1 &
pid=$!
url="http://127.0.0.1:$port"
for _ in {1..60}; do
  if curl -fsS "$url/" >"$tmp/home.html" 2>/dev/null; then break; fi
  if ! kill -0 "$pid" 2>/dev/null; then cat "$tmp/cli.log"; exit 1; fi
  sleep .5
done
grep -q '<title>Stepwise</title>' "$tmp/home.html" || { cat "$tmp/cli.log"; exit 1; }
curl -fsS "$url/api/mcp" >"$tmp/mcp.json"
node --input-type=module -e 'import {readFileSync} from "node:fs"; import assert from "node:assert/strict"; const d=JSON.parse(readFileSync(process.argv[1],"utf8")); assert.equal(d.runtimeVerification,true); assert.ok(d.tools.includes("build_post_video"));' "$tmp/mcp.json"
# A real MCP client must be able to start the packaged stdio entry and list tools.
cd "$tmp/install"
node --input-type=module - "$entry/stepwise-mcp.mjs" <<'NODE'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import assert from 'node:assert/strict'
const transport = new StdioClientTransport({ command: process.execPath, args: [process.argv[2], '--no-exec'] })
const client = new Client({ name: 'cli-package-smoke', version: '1.0.0' })
try {
  await client.connect(transport)
  const { tools } = await client.listTools()
  assert.ok(tools.some(t => t.name === 'build_post_video'))
  assert.ok(tools.some(t => t.name === 'get_climb_exercises'))
  console.log('Packed CLI HTTP and stdio MCP smoke tests passed.')
} finally { await client.close() }
NODE
