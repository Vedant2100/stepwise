export const pdfKey = (user, id) => `pdf:${user}:${id}`

// Only an authenticated caller supplies the account. Never accept a storage
// key, arbitrary attachment data, or a download URL in a model request.
export async function attachment(db, user, id) {
  if (!user || typeof id !== 'string' || !/^[\w-]{1,100}$/.test(id)) return null
  return (await db.get(pdfKey(user, id)))?.pdf ?? null
}

const compact = s => s.normalize('NFKC').replace(/[\s\u00ad\u200b-\u200f]/gu, '')

// Check every visible passage in order. A PDF may include extra navigation,
// headers and footers. Never accept a matching prefix as the entire article.
export async function verifyPdf(pdf, text) {
  if (typeof pdf !== 'string' || typeof text !== 'string' || text.trim().length < 100) return false
  if (pdf.length > 4200000 || text.length > 300000 || !pdf.startsWith('JVBERi0')) return false
  const bytes = Buffer.from(pdf, 'base64')
  if (bytes.toString('base64') !== pdf || !bytes.subarray(-32).toString().includes('%%EOF')) return false
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data: new Uint8Array(bytes), stopAtErrors: true, verbosity: 0 })
  try {
    const doc = await task.promise
    if (!doc.numPages || doc.numPages > 100) return false
    let printed = ''
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const { items } = await page.getTextContent()
      printed += compact(items.map(i => i.str).join(''))
      page.cleanup()
      if (printed.length > 1000000) return false
    }
    let start = 0
    const expected = compact(text)
    if (!expected) return false
    for (let i = 0; i < expected.length; i += 32) {
      const chunk = expected.slice(i, i + 32)
      const pos = printed.indexOf(chunk, start)
      if (pos < 0) return false
      start = pos + chunk.length
    }
    return true
  } catch {
    return false
  } finally {
    await task.destroy()
  }
}
