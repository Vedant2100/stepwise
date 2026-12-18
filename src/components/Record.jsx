import { createContext, useContext, useEffect } from 'react'

export const RecordSlot = createContext(null)

export default function Record({ className = 'btn', disabled = false, onClick, children }) {
  const slot = useContext(RecordSlot)
  useEffect(() => { if (slot) slot.record.current = disabled ? null : onClick })
  useEffect(() => {
    if (!slot) return
    slot.setReady(!disabled)
    return () => { slot.record.current = null; slot.setReady(false) }
  }, [slot, disabled])
  return <button className={className} disabled={disabled} onClick={onClick}>{children}</button>
}
