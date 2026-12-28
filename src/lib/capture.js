// "Send to Stepwise": a bookmarklet that sends the page the learner is looking
// at, as their own browser shows it, to Stepwise. It is how posts that need a
// sign-in or block servers (X articles and threads, paywalled newsletters)
// get in. The page is sent with postMessage to a Stepwise window it opens, and
// only to Stepwise's own origin, in a new tab each time (a reused window only
// changes its #hash, which doesn't reload Stepwise). The tab's address carries the page's link
// too (#capture=<link>), because many sites (Hugging Face, GitHub) cut the tie
// between their tab and the windows it opens; Stepwise then reads the link and
// says so.

export const CAPTURE_HASH = '#capture'
export const MAX_CAPTURE = 3_900_000

export function bookmarklet(origin) {
  const o = JSON.stringify(origin)
  const code = `(()=>{const o=${o};const d=document.documentElement.cloneNode(true);d.querySelectorAll('script,style,noscript,svg,iframe,link,video,audio,canvas,template').forEach(e=>e.remove());const html=d.outerHTML.slice(0,${MAX_CAPTURE});const w=window.open(o+'/${CAPTURE_HASH}='+encodeURIComponent(location.href),'_blank');if(!w){alert('Allow pop-ups for this site to send it to Stepwise.');return}const f=e=>{if(e.origin!==o||e.source!==w||e.data!=='stepwise-ready')return;removeEventListener('message',f);w.postMessage({type:'stepwise-capture',html,url:location.href,title:document.title},o)};addEventListener('message',f)})()`
  return `javascript:${encodeURIComponent(code)}`
}

export const isCaptureHash = (hash) => hash === CAPTURE_HASH || hash.startsWith(`${CAPTURE_HASH}=`)

const httpUrl = (s) => {
  try {
    const u = new URL(s)
    return /^https?:$/.test(u.protocol) ? u.href : ''
  } catch {
    return ''
  }
}

// The page's link from #capture=<link>, or '' when there is none.
export function captureLink(hash) {
  if (!hash.startsWith(`${CAPTURE_HASH}=`)) return ''
  try {
    return httpUrl(decodeURIComponent(hash.slice(CAPTURE_HASH.length + 1)))
  } catch {
    return ''
  }
}

// A page handed to Stepwise by its address: /?add=<link>, or the phone's Share
// menu (share_target in the manifest), which puts the link in share_url or,
// on Android, inside share_text. Returns the link and the search string with
// those parameters taken out.
export const SHARE_PARAMS = ['add', 'share_url', 'share_text', 'share_title']
export function incomingLink(search) {
  const q = new URLSearchParams(search)
  if (!SHARE_PARAMS.some((k) => q.has(k))) return null
  const found = SHARE_PARAMS.map((k) => q.get(k) ?? '').flatMap((v) => (v.match(/https?:\/\/\S+/g) ?? []).map((u) => u.replace(/[.,!?]+$/, ''))).map(httpUrl).find(Boolean) ?? ''
  SHARE_PARAMS.forEach((k) => q.delete(k))
  const rest = q.toString()
  return { url: found, search: rest ? `?${rest}` : '' }
}

export function isCapture(data) {
  return data?.type === 'stepwise-capture' && typeof data.html === 'string' && data.html.length <= MAX_CAPTURE && typeof data.url === 'string' && /^https?:\/\//.test(data.url)
}

// In the window the bookmarklet opened: tell the page we're ready, keep
// telling it until it answers, and hand its capture to onCapture once.
export function awaitCapture(onCapture, { timeout = 15000, onTimeout } = {}) {
  const opener = window.opener
  if (!opener) { onTimeout?.('cut'); return () => {} }
  let done = false
  const ping = () => { try { opener.postMessage('stepwise-ready', '*') } catch { /* opener gone */ } }
  const onMessage = (e) => {
    if (done || e.source !== opener || !isCapture(e.data)) return
    done = true
    stop()
    onCapture({ html: e.data.html, url: e.data.url, title: typeof e.data.title === 'string' ? e.data.title.slice(0, 300) : '' })
  }
  window.addEventListener('message', onMessage)
  const timer = setInterval(ping, 400)
  const quit = setTimeout(() => { if (!done) { done = true; stop(); onTimeout?.('silent') } }, timeout)
  ping()
  function stop() { clearInterval(timer); clearTimeout(quit); window.removeEventListener('message', onMessage) }
  return stop
}
