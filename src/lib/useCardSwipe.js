import { useRef, useState } from 'react'

// Swipe a card away, like turning a page: it follows your finger, flies off when you let go past
// the threshold (then the next card slides in), or springs back. Only once the card is answered.
export default function useCardSwipe(onNext, enabled) {
  const from = useRef(null)
  const [dx, setDx] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const handlers = {
    onTouchStart: (e) => { from.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, dir: '' } },
    onTouchMove: (e) => {
      const f = from.current
      if (!f || leaving) return
      const x = e.touches[0].clientX - f.x
      const y = e.touches[0].clientY - f.y
      if (!f.dir && Math.hypot(x, y) > 8) f.dir = Math.abs(x) > Math.abs(y) ? 'x' : 'y'
      if (f.dir === 'x') setDx(enabled ? Math.min(x, 0) : Math.max(-24, Math.min(24, x / 4)))
    },
    onTouchEnd: (e) => {
      const f = from.current
      from.current = null
      if (!f) return
      const x = e.changedTouches[0].clientX - f.x
      const y = e.changedTouches[0].clientY - f.y
      const go = enabled && ((f.dir === 'x' && x < -60) || (f.dir === 'y' && y < -60))
      if (!go) return setDx(0)
      setLeaving(true)
      setTimeout(() => { setLeaving(false); setDx(0); onNext() }, 220)
    },
  }
  const style = leaving ? { transform: 'translateX(-115%) rotate(-4deg)', opacity: 0, transition: 'transform .22s ease-in, opacity .22s ease-in' }
    : dx ? { transform: `translateX(${dx}px) rotate(${dx / 60}deg)`, transition: 'none' }
      : { transition: 'transform .25s cubic-bezier(.2,.8,.2,1)' }
  return { handlers, style }
}
