import { sharedStore } from '../server/store.js'
import { vercel } from '../server/http.js'
import { sendReminders } from '../server/push.js'
import { dream } from '../server/dream.js'
import { embedTexts } from '../server/embed.js'
import { readPublicLink } from './ingest.js'
import { callLLM } from './llm.js'
import { parseJSON } from '../src/lib/llm.js'

// The daily cron (vercel.json): review reminders, then the scheduled pass that
// keeps saved links' text and places them on World while Stepwise is closed.
// The pass runs for each account at most every two days.
export default vercel(async ({ auth }) => {
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return { status: 401, data: { error: 'Not allowed.' } }
  const store = sharedStore()
  const reminders = await sendReminders(store)
  // Model calls for distilling islands ahead of time go through the same path
  // as the app's, with the deployment's own access code. The pass stops
  // starting new work a minute before the function's time runs out.
  const ask = async (system, prompt, opts = {}) => {
    const r = await callLLM({ system, prompt, model: opts.model === 'haiku' ? 'haiku' : 'sonnet', long: Boolean(opts.long), cache: { variant: opts.variant ?? 0 } }, process.env.STEPWISE_ACCESS_CODE)
    if (r.status !== 200) throw new Error(r.data?.error ?? `model call failed (${r.status})`)
    return parseJSON(r.data.text)
  }
  const passes = await dream(store, { embed: embedTexts, readLink: readPublicLink, ask, deadline: Date.now() + 230_000 })
  return { status: 200, data: { ...reminders, passes } }
})
