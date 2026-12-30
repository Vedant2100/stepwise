import { jsonrepair } from 'jsonrepair'
import { sharedStore } from '../server/store.js'
import { vercel } from '../server/http.js'
import { callLLM } from './llm.js'
import { handleIngest } from './ingest.js'
import { consolidate, runDreams } from '../server/dream.js'

export default vercel(async ({ auth }) => {
  const env = process.env
  if (!env.CRON_SECRET || auth !== `Bearer ${env.CRON_SECRET}`) return { status: 401, data: { error: 'Not allowed.' } }
  if (!env.ANTHROPIC_API_KEY) return { status: 200, data: { status: 'disabled', reason: 'No hosted AI configured' } }
  const read = async (url) => {
    const r = await handleIngest({ url }, env.STEPWISE_ACCESS_CODE, env)
    if (r.status !== 200) throw new Error('Could not read source')
    return r.data
  }
  const ask = async (system, prompt, opts) => {
    // Deliberately omit the shared-cache option for private captured sources.
    const r = await callLLM({ system, prompt, model: opts?.model, long: opts?.long }, env.STEPWISE_ACCESS_CODE, env)
    if (r.status !== 200) throw new Error('Hosted AI unavailable')
    const s = r.data.text
    return JSON.parse(jsonrepair(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)))
  }
  return { status: 200, data: await runDreams(sharedStore(), { read, synthesize: (pages, tracks, now) => consolidate(pages, tracks, ask, now) }) }
})
