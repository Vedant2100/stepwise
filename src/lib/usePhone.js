import { useSyncExternalStore } from 'react'

// True at phone width, where the app follows iOS layout conventions.
const PHONE = '(max-width: 760px)'
const subscribe = (cb) => { const m = window.matchMedia?.(PHONE); m?.addEventListener('change', cb); return () => m?.removeEventListener('change', cb) }
export const usePhone = () => useSyncExternalStore(subscribe, () => Boolean(window.matchMedia?.(PHONE).matches), () => false)
