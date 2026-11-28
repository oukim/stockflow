import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

export type UrlPatch = Record<string, string | string[] | null>
export type UpdateUrl = (patch: UrlPatch, opts?: { keepPage?: boolean; push?: boolean }) => void

/**
 * État d'écran stocké dans l'URL (filtres, vue, page). Chaque mise à jour part de l'URL
 * courante, pas des paramètres du dernier rendu : une recherche différée ne peut pas
 * écraser un filtre choisi entre-temps. Tout changement de filtre ramène à la page 1.
 */
export function useUrlState(): [URLSearchParams, UpdateUrl] {
  const [params, setParams] = useSearchParams()
  const update = useCallback<UpdateUrl>(
    (patch, opts = {}) => {
      const next = new URLSearchParams(window.location.search)
      for (const [k, v] of Object.entries(patch)) {
        next.delete(k)
        if (Array.isArray(v)) v.forEach((x) => next.append(k, x))
        else if (v) next.set(k, v)
      }
      if (!opts.keepPage && !('page' in patch)) next.delete('page')
      setParams(next, { replace: !opts.push })
    },
    [setParams],
  )
  return [params, update]
}

/** Champ de recherche dont la valeur part dans l'URL (`key`) après une courte pause. */
export function useUrlSearch(key: string, current: string, update: UpdateUrl, delay = 300) {
  const [text, setText] = useState(current)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const onChange = (value: string) => {
    setText(value)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => update({ [key]: value.trim() || null }), delay)
  }
  return [text, onChange] as const
}
