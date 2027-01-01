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
  // The function has 300 s (vercel.json); the pass starts no new work in its last minute and a half.
  const deadline = Date.now() + 210_000
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return { status: 401, data: { error: 'Not allowed.' } }
  const store = sharedStore()
  const reminders = await sendReminders(store)
  // Model calls for distilling islands ahead of time go through the same path
  // as the app's, with the deployment's own access code.
  const ask = async (system, prompt, opts = {}) => {
    const r = await callLLM({ system, prompt, model: opts.model === 'haiku' ? 'haiku' : 'sonnet', long: Boolean(opts.long), pdf: opts.pdf, cache: opts.private ? undefined : { variant: opts.variant ?? 0 } }, process.env.STEPWISE_ACCESS_CODE, process.env, undefined, { account: opts.account, db: store })
    if (r.status !== 200) throw new Error(r.data?.error ?? `model call failed (${r.status})`)
    return parseJSON(r.data.text)
  }
  const passes = await dream(store, { embed: embedTexts, readLink: readPublicLink, ask, deadline })
  return { status: 200, data: { ...reminders, passes } }
})
