#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createStepwiseMcpServer } from '../server/mcp.js'

const args = process.argv.slice(2)
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null }

const baseUrl = flag('--site') || process.env.STEPWISE_SITE || 'https://trystepwise.vercel.app'
const allowExec = !args.includes('--no-exec')

const server = createStepwiseMcpServer({ allowExec, allowWrite: true, baseUrl })
const transport = new StdioServerTransport()

await server.connect(transport)
