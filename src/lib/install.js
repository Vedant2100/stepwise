import { Capacitor } from '@capacitor/core'
import { useSyncExternalStore } from 'react'

// Installing Stepwise puts it in the phone's Share menu (share_target in the
// manifest). Chrome offers the install once, early, so the offer is kept here
// from the moment the app loads until Settings asks for it.
let offer = null
let added = false
const listeners = new Set()
const tell = () => listeners.forEach((cb) => cb())
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; tell() })
  window.addEventListener('appinstalled', () => { offer = null; added = true; tell() })
}

const installed = () => added || (typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true))
// Android browsers that can list an installed web app under Share. Not the
// Android app, which isn't the browser and can't be installed this way.
export const canShareTo = () => !Capacitor.isNativePlatform() && typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)

const subscribe = (cb) => { listeners.add(cb); return () => listeners.delete(cb) }
const snapshot = () => (installed() ? 'installed' : offer ? 'offer' : 'menu')
export const useInstall = () => useSyncExternalStore(subscribe, snapshot, () => 'menu')

export async function install() {
  if (!offer) return false
  const e = offer
  offer = null
  tell()
  await e.prompt()
  const { outcome } = await e.userChoice
  return outcome === 'accepted'
}
