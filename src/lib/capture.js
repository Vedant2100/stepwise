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
  const code = `(()=>{const o=${o};const d=document.documentElement.cloneNode(true);d.querySelectorAll('script,style,noscript,svg,iframe,link,video,audio,canvas,template').forEach(e=>e.remove());const html=d.outerHTML.slice(0,${MAX_CAPTURE});const w=window.open(o+'/${CAPTURE_HASH}='+encodeURIComponent(location.href),'_blank');if(!w){const n=document.createElement('div');n.textContent='Stepwise: allow pop-ups for this site, then click the bookmark again.';n.style.cssText='position:fixed;z-index:2147483647;left:50%;bottom:24px;transform:translateX(-50%);padding:9px 18px;border-radius:999px;background:#1f2723;color:#fff;font:500 14px system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.25)';document.body.append(n);setTimeout(()=>n.remove(),5000);return}const f=e=>{if(e.origin!==o||e.source!==w||e.data!=='stepwise-ready')return;removeEventListener('message',f);w.postMessage({type:'stepwise-capture',html,url:location.href,title:document.title},o)};addEventListener('message',f)})()`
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
    return httpUrl(decodeURIComponent(hash.slice(CAPTURE_HASH.length + 1).split('&')[0]))
  } catch {
    return ''
  }
}

// A page handed to Stepwise by its address: /?add=<link>, or the phone's Share
// menu (share_target in the manifest), which puts the link in share_url or,
// on Android, inside share_text. Returns the link, the shared title and the
// search string with those parameters taken out.
export const SHARE_PARAMS = ['add', 'share_url', 'share_text', 'share_title']
export function incomingLink(search) {
  const q = new URLSearchParams(search)
  if (!SHARE_PARAMS.some((k) => q.has(k))) return null
  const found = SHARE_PARAMS.map((k) => q.get(k) ?? '').flatMap((v) => (v.match(/https?:\/\/\S+/g) ?? []).map((u) => u.replace(/[.,!?]+$/, ''))).map(httpUrl).find(Boolean) ?? ''
  const title = (q.get('share_title') ?? '').trim().slice(0, 300)
  SHARE_PARAMS.forEach((k) => q.delete(k))
  const rest = q.toString()
  return { url: found, title, search: rest ? `?${rest}` : '' }
}

export function isCapture(data) {
  return data?.type === 'stepwise-capture' && typeof data.html === 'string' && data.html.length <= MAX_CAPTURE && typeof data.url === 'string' && /^https?:\/\//.test(data.url)
}

// A browser extension (Dock) that opens Stepwise with #capture marks the page
// with data-stepwise-extension before the app runs, and answers on this
// window itself: with the page, or with 'stepwise-none' when the browser
// wouldn't let it read the page.
export const EXTENSION_ATTR = 'data-stepwise-extension'

// In the window the bookmarklet or the extension opened: say we're ready, keep
// saying it until the page arrives, and hand its capture to onCapture once.
// onTimeout('cut') when nothing can send the page, ('silent') when nothing did.
export function awaitCapture(onCapture, { timeout = 15000, onTimeout } = {}) {
  const opener = window.opener
  const extension = document.documentElement.hasAttribute(EXTENSION_ATTR)
  if (!opener && !extension) { onTimeout?.('cut'); return () => {} }
  let done = false
  const ping = () => {
    try { opener?.postMessage('stepwise-ready', '*') } catch { /* opener gone */ }
    if (extension) window.postMessage('stepwise-ready', location.origin)
  }
  const onMessage = (e) => {
    if (done) return
    const fromExtension = extension && e.source === window && e.origin === location.origin
    if (!fromExtension && !(opener && e.source === opener)) return
    if (fromExtension && e.data === 'stepwise-none' && !opener) { done = true; stop(); onTimeout?.('cut'); return }
    if (!isCapture(e.data)) return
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
