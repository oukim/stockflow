import { useEffect, useRef } from 'react'

/**
 * Pile des calques ouverts (panneau, modales superposées) : Échap ne ferme que le plus haut.
 */
const stack: symbol[] = []

export function useEscapeLayer(onClose: () => void, enabled = true): void {
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })

  useEffect(() => {
    if (!enabled) return
    const id = Symbol('layer')
    stack.push(id)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && stack[stack.length - 1] === id) {
        e.stopPropagation()
        closeRef.current()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      stack.splice(stack.indexOf(id), 1)
    }
  }, [enabled])
}
