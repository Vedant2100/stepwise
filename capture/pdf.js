// Runs in the isolated world of the tab the user explicitly sent.
async function prepare(url) {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const { scrollX: left, scrollY: top } = window
  if (location.href !== url || document.querySelector('input[type=password]:not([disabled])')?.value) return null
  const content = document.querySelector('main, [role=main]') || document.querySelector('article') || document.body
  const start = content.innerText.trim().slice(0, 100)
  const deadline = Date.now() + 20000
  try {
    for (let y = 0; ; y += Math.max(200, innerHeight * 0.8)) {
      if (Date.now() > deadline || location.href !== url) return null
      window.scrollTo({ top: y, behavior: 'instant' })
      await wait(120)
      if (scrollY + innerHeight >= document.documentElement.scrollHeight - 2) {
        await wait(500)
        if (scrollY + innerHeight >= document.documentElement.scrollHeight - 2) break
      }
    }
    const loaded = await Promise.race([
      Promise.all([document.fonts.ready, ...Array.from(content.querySelectorAll('img'))
        .filter(img => img.getClientRects().length).map(img => img.decode())]).then(() => true, () => false),
      wait(5000).then(() => false),
    ])
    if (scrollY + innerHeight < document.documentElement.scrollHeight - 2) return null
    const text = content.innerText.trim()
    if (!loaded || !content.isConnected || !text.includes(start) || text.length < 100 || text.length > 300000) return null
    return { text, title: document.title, width: Math.max(innerWidth, document.documentElement.scrollWidth) }
  } finally {
    window.scrollTo({ left, top, behavior: 'instant' })
  }
}

export async function capture(tab) {
  const api = globalThis.chrome
  const target = { tabId: tab.id }
  const run = async (func) => (await api.scripting.executeScript({ target, func, args: [tab.url] }))[0]
  const first = await run(prepare)
  if (!first?.result) throw Error('Couldn’t verify the full page. Check that it has loaded and try again.')
  const { text, title, width } = first.result
  const command = (method, params) => api.debugger.sendCommand(target, method, params)
  await api.debugger.attach(target, '1.3')
  let pdf
  try {
    const same = async () => {
      const page = await run(url => location.href === url)
      if (!page.result || page.documentId !== first.documentId) throw Error('The tab changed. Send the page again.')
    }
    await same()
    await command('Emulation.setEmulatedMedia', { media: 'screen' })
    const { data } = await command('Page.printToPDF', {
      printBackground: true, paperWidth: width / 96, paperHeight: 14,
      marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0,
    })
    await same()
    pdf = data
  } finally {
    await api.debugger.detach(target).catch(() => {})
  }
  const page = { url: tab.url, title: title.slice(0, 300), pdf, text }
  if (new Blob([JSON.stringify(page)]).size > 4200000) throw Error('PDF too large for Stepwise. Nothing was uploaded.')
  return page
}
