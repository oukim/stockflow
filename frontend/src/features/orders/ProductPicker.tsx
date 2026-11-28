import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { api, mediaUrl, unwrap } from '../../api/client'
import { errorMessage } from '../../api/errors'
import { useMoney } from '../../api/reference'
import type { Product } from '../../api/types'
import { useDebouncedValue } from '../../lib/useDebouncedValue'
import styles from './OrderForm.module.css'

function Thumb({ product }: { product: Product }) {
  const img = product.images[0]
  return img ? <img className={styles.thumb} src={mediaUrl(img.url)} alt="" /> : <div className={styles.thumb} aria-hidden="true" />
}

/** « Stock 42 · marge 204 MAD » : la marge n'apparaît que si l'API la renvoie (gérant). */
function ProductMeta({ product }: { product: Product }) {
  const money = useMoney()
  const stock = product.total_stock === 0 ? 'Rupture' : `Stock ${product.total_stock}`
  return (
    <span className={styles.productMeta}>
      {stock}
      {product.margin !== null && ` · marge ${money(product.margin)}`}
    </span>
  )
}

type Props = {
  value: Product | null
  onChange: (p: Product | null) => void
  error?: string
  autoFocus?: boolean
}

export function ProductPicker({ value, onChange, error, autoFocus }: Props) {
  const listId = useId()
  const inputId = useId()
  const wrapRef = useRef<HTMLDivElement>(null)
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const q = useDebouncedValue(text.trim())

  const search = useQuery({
    queryKey: ['products', 'picker', q],
    queryFn: () => unwrap(api.GET('/api/products', { params: { query: { q: q || undefined, page_size: 8, sort: 'name' } } })),
    enabled: open && value === null,
  })
  // Pas de résultats « en retard » : on ne propose que ceux du texte effectivement saisi.
  const fresh = q === text.trim()
  const results = fresh ? (search.data?.items ?? []) : []

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const choose = (p: Product) => {
    onChange(p)
    setOpen(false)
    setText('')
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && open) {
      e.stopPropagation()
      setOpen(false)
    } else if (e.key === 'ArrowDown' && results.length) {
      e.preventDefault()
      setOpen(true)
      setActive((i) => (i + 1) % results.length)
    } else if (e.key === 'ArrowUp' && results.length) {
      e.preventDefault()
      setActive((i) => (i - 1 + results.length) % results.length)
    } else if (e.key === 'Enter' && open && results.length) {
      e.preventDefault()
      choose(results[active] ?? results[0]!)
    }
  }

  const money = useMoney()
  const cls = [styles.picker, error && styles.pickerInvalid].filter(Boolean).join(' ')

  if (value) {
    return (
      <div className={cls}>
        <span className={styles.pickerLabel}>Produit</span>
        <div className={styles.chosen}>
          <Thumb product={value} />
          <div className={styles.productText}>
            <span className={styles.productName}>{value.name}</span>
            <ProductMeta product={value} />
          </div>
          <span className={styles.price}>{money(value.sell_price)}</span>
          <button type="button" className={styles.change} onClick={() => onChange(null)} aria-label={`Changer de produit (${value.name})`}>
            Changer
          </button>
        </div>
        {error && <span className={styles.pickerError}>{error}</span>}
      </div>
    )
  }

  return (
    <div className={cls} ref={wrapRef}>
      <label className={styles.pickerLabel} htmlFor={inputId}>Produit</label>
      <input
        id={inputId}
        className={styles.pickerInput}
        placeholder="Rechercher un produit ou une référence…"
        value={text}
        autoFocus={autoFocus}
        autoComplete="off"
        onChange={(e) => {
          setText(e.target.value)
          setActive(0)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && results.length ? `${listId}-${active}` : undefined}
        aria-invalid={error ? true : undefined}
      />
      {error && <span className={styles.pickerError}>{error}</span>}
      {open && (
        <div className={styles.results} id={listId} role="listbox">
          {search.isError ? (
            <div className={styles.resultsEmpty}>{errorMessage(search.error)}</div>
          ) : results.length === 0 ? (
            <div className={styles.resultsEmpty}>{!fresh || search.isFetching ? 'Recherche…' : 'Aucun produit.'}</div>
          ) : (
            results.map((p, i) => (
              <div
                key={p.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className={styles.result}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(p)}
              >
                <Thumb product={p} />
                <div className={styles.productText}>
                  <span className={styles.productName}>{p.name}</span>
                  <ProductMeta product={p} />
                </div>
                <span className={styles.price}>{money(p.sell_price)}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}
