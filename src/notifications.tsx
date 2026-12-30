import { useState, useEffect, useRef } from 'react'
import { CircleAlert, X } from 'lucide-react'

type Notice = { id: number; message: string; jump: () => void }

export function useErrors() {
  const [items, update] = useState<Notice[]>([])
  const sequence = useRef(0)
  const timers = useRef(new Map<number, number>())
  function dismiss(id: number) {
    clearTimeout(timers.current.get(id))
    timers.current.delete(id)
    update(list => list.filter(item => item.id !== id))
  }
  useEffect(() => () => timers.current.forEach(timer => clearTimeout(timer)), [])
  function report(message: string, jump?: () => void) {
    if (!message) { update([]); timers.current.forEach(timer => clearTimeout(timer)); timers.current.clear(); return }
    const id = ++sequence.current
    const focused = document.activeElement
    const action = jump ?? (() => { if (focused instanceof HTMLElement) focused.focus() })
    update(list => [{ id, message, jump: action }, ...list].slice(0, 3))
    timers.current.set(id, window.setTimeout(() => dismiss(id), 30000))
  }
  const deck = items.length > 0 && <div className="error-deck">
    {items.map(({ id, message, jump }, index) => <div key={id} role={index ? undefined : 'alert'} aria-hidden={!!index}
      className="error-card" style={{ zIndex: 3 - index, transform: 'translateY(-' + index * 10 + 'px) scale(' + (1 - index * .055) + ')' }}>
      <button tabIndex={index ? -1 : 0} onClick={() => { jump(); dismiss(id) }} type="button"><CircleAlert size={18}/>{message}</button>
      <button tabIndex={index ? -1 : 0} type="button" aria-label="Закрыть сообщение" onClick={() => dismiss(id)}><X size={16}/></button>
    </div>)}
  </div>
  return { report, deck }
}
