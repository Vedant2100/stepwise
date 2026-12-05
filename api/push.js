import { sharedStore } from '../server/store.js'
import { vercel } from '../server/http.js'
import { handlePush } from '../server/push.js'

export default vercel((r) => handlePush(r, sharedStore()))
