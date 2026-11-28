import { useQuery } from '@tanstack/react-query'
import { Package, Search, ShoppingBag } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { api, unwrap } from '../api/client'
import { errorMessage } from '../api/errors'
import type { SearchHit } from '../api/types'
import { orderPanelPath } from '../features/orders/urls'
import { useDebouncedValue } from '../lib/useDebouncedValue'
import styles from './SearchBox.module.css'

const MIN_CHARS = 2 // /search?q= : minLength 2

function hitPath(hit: SearchHit, location: { pathname: string; search: string }): string {
  return hit.type === 'product' ? `/produits/${hit.id}` : orderPanelPath(hit.id, location)
}

/** Recherche globale du header : produits et commandes (GET /search). */
export function SearchBox() {
  const navigate = useNavigate()
  const location = useLocation()
  const listId = useId()
  const wrapRef = useRef<HTMLDivElement>(null)
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)

  const q = useDebouncedValue(text.trim())
  const enabled = q.length >= MIN_CHARS

  const search = useQuery({
    queryKey: ['search', q],
    queryFn: () => unwrap(api.GET('/api/search', { params: { query: { q } } })),
    enabled,
    staleTime: 10_000,
  })

  const groups = useMemo(() => {
    // Seulement les résultats du texte saisi : Entrée ne doit pas ouvrir un résultat périmé.
    const d = enabled && q === text.trim() ? search.data : undefined
    return [
      { label: 'Produits', hits: d?.products ?? [] },
      { label: 'Commandes', hits: d?.orders ?? [] },
    ].filter((g) => g.hits.length > 0)
  }, [enabled, q, text, search.data])
  const flat = useMemo(() => groups.flatMap((g) => g.hits), [groups])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const choose = (hit: SearchHit) => {
    setOpen(false)
    setText('')
    navigate(hitPath(hit, location))
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setOpen(false)
      return
    }
    if (!flat.length) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive((i) => (i + 1) % flat.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => (i - 1 + flat.length) % flat.length)
    } else if (e.key === 'Enter' && open) {
      e.preventDefault()
      choose(flat[active] ?? flat[0]!)
    }
  }

  const showPanel = open && text.trim().length >= MIN_CHARS
  const waiting = q !== text.trim() || search.isFetching
  let index = -1

  return (
    <div className={styles.wrap} ref={wrapRef}>
      {/* label : toucher le cadre entier place le curseur dans le champ */}
      <label className={styles.box}>
        <Search className={styles.icon} />
        <input
          className={styles.input}
          type="search"
          placeholder="Produit, commande, client…"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setActive(0)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded={showPanel}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showPanel && flat.length ? `${listId}-${active}` : undefined}
          aria-label="Rechercher un produit, une commande, un client"
        />
      </label>

      {showPanel && (
        <div className={styles.panel} id={listId} role="listbox">
          {search.isError ? (
            <div className={styles.empty}>{errorMessage(search.error)}</div>
          ) : flat.length === 0 ? (
            <div className={styles.empty}>{waiting ? 'Recherche…' : 'Aucun résultat.'}</div>
          ) : (
            groups.map((g) => (
              <div key={g.label} className={styles.group} role="group" aria-label={g.label}>
                <span className={styles.groupLabel}>{g.label}</span>
                {g.hits.map((hit) => {
                  index += 1
                  const i = index
                  return (
                    <div
                      key={`${hit.type}-${hit.id}`}
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={i === active}
                      className={styles.hit}
                      onMouseEnter={() => setActive(i)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => choose(hit)}
                    >
                      <span className={styles.hitIcon}>{hit.type === 'product' ? <Package /> : <ShoppingBag />}</span>
                      <span className={styles.hitTitle}>{hit.title}</span>
                      <span className={styles.hitSub}>{hit.subtitle ?? '—'}</span>
                    </div>
                  )
                })}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}
