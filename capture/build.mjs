// Build an unpacked copy without editing Dock or bundling its source here.
import { cpSync, readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
const [, , source, dest] = process.argv
const manifest = JSON.parse(readFileSync(join(source, 'manifest.json')))
const original = readFileSync(join(source, 'stepwise.js'), 'utf8')
const begin = original.indexOf('export async function sendTab(')
const end = original.indexOf('export async function sendLink(', begin)
if (begin < 0 || end < 0 || !original.includes('export async function save(')) throw Error('Incompatible Dock version')
mkdirSync(dest)
cpSync(source, dest, { recursive: true })
manifest.permissions.push('debugger')
writeFileSync(join(dest, 'manifest.json'), JSON.stringify(manifest, null, 2))
copyFileSync(new URL('./pdf.js', import.meta.url), join(dest, 'capture.js'))
writeFileSync(join(dest, 'stepwise.js'), original.slice(0, begin) + `
import { capture } from './capture.js'
export async function sendTab(tab) {
  if (!tab?.id || !sendable(tab.url)) throw Error('Open a web page to send it to Stepwise')
  const ready = await fetch(STEPWISE + '/api/data?capture=pdf', { credentials: 'include', cache: 'no-store' })
  if (ready.status === 401) throw Error('Sign in to Stepwise before sending a PDF.')
  if (!ready.ok || (await ready.json()).capture !== 'pdf') throw Error('PDF saving is unavailable. Nothing was sent.')
  const result = await save(await capture(tab))
  if (!result.pdf) throw Error('Stepwise did not confirm a PDF. Check Library before retrying.')
  return result
}
` + original.slice(end))
