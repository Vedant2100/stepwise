#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createStepwiseMcpServer } from '../server/mcp.js'

const args = process.argv.slice(2)
const siteIdx = args.indexOf('--site')
const baseUrl = (siteIdx >= 0 ? args[siteIdx + 1] : null) || process.env.STEPWISE_SITE || 'https://trystepwise.vercel.app'
const allowExec = !args.includes('--no-exec')

const server = createStepwiseMcpServer({ allowExec, allowWrite: true, baseUrl })
await server.connect(new StdioServerTransport())
