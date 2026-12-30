import { sharedStore } from '../server/store.js'
import { vercel } from '../server/http.js'
import { sendReminders } from '../server/push.js'
import { dream } from '../server/dream.js'
import { embedTexts } from '../server/embed.js'
import { readPublicLink } from './ingest.js'

// The daily cron (vercel.json): review reminders, then the scheduled pass that
// keeps saved links' text and places them on World while Stepwise is closed.
// The pass runs for each account at most every two days.
export default vercel(async ({ auth }) => {
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return { status: 401, data: { error: 'Not allowed.' } }
  const store = sharedStore()
  const reminders = await sendReminders(store)
  const passes = await dream(store, { embed: embedTexts, readLink: readPublicLink })
  return { status: 200, data: { ...reminders, passes } }
})
