import { sharedStore } from '../server/store.js'
import { vercel } from '../server/http.js'
import { sendReminders } from '../server/push.js'

// Called once a day by Vercel Cron, which sends the CRON_SECRET as a bearer token.
export default vercel(async ({ auth }) => {
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return { status: 401, data: { error: 'Not allowed.' } }
  return { status: 200, data: await sendReminders(sharedStore()) }
})
