import { Plus } from 'lucide-react'
import { useState, type KeyboardEvent } from 'react'
import controls from '../../ui/controls.module.css'
import styles from './ProductForm.module.css'

export const variantKey = (size: string, color: string) => `${size}|${color}`

export type VariantsState = {
  /** Tailles / couleurs proposées en puces (référentiel /meta + valeurs du produit + ajouts). */
  sizeOptions: string[]
  colorOptions: { name: string; hex: string | null }[]
  sizes: string[]
  colors: string[]
  /** Combinaisons décochées ligne par ligne (le produit cartésien n'est pas toujours complet). */
  excluded: string[]
  qty: Record<string, string>
}

export type VariantRow = { key: string; size: string; color: string; hex: string | null; excluded: boolean }

/** Lignes du tableau : produit cartésien des tailles × couleurs cochées, dans l'ordre des puces. */
export function variantRows(s: VariantsState): VariantRow[] {
  const sizes = s.sizeOptions.filter((z) => s.sizes.includes(z))
  const colors = s.colorOptions.filter((c) => s.colors.includes(c.name))
  return sizes.flatMap((size) =>
    colors.map((c) => {
      const key = variantKey(size, c.name)
      return { key, size, color: c.name, hex: c.hex, excluded: s.excluded.includes(key) }
    }),
  )
}

export function parseQty(v: string | undefined): number | null {
  const n = Number((v ?? '').trim() || '0')
  return Number.isInteger(n) && n >= 0 ? n : null
}

type Props = {
  value: VariantsState
  onChange: (next: VariantsState) => void
  /** Stock connu à l'ouverture (édition) : repère les variantes nouvelles et les quantités modifiées. */
  loadedStock: Record<string, number> | null
  readOnly: boolean
  error?: string
}

function AddChip({ label, onAdd, disabled }: { label: string; onAdd: (value: string) => void; disabled: boolean }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  if (disabled) return null
  const commit = () => {
    if (text.trim()) onAdd(text.trim())
    setText('')
    setEditing(false)
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      commit()
    } else if (e.key === 'Escape') {
      e.stopPropagation()
      setEditing(false)
    }
  }
  return editing ? (
    <span className={styles.addInline}>
      <input autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} onBlur={commit} aria-label={label} maxLength={40} />
    </span>
  ) : (
    <button type="button" className={styles.addChip} onClick={() => setEditing(true)}><Plus /> {label}</button>
  )
}

/** Tailles et couleurs (puces), puis tableau des variantes avec une quantité par ligne. */
export function VariantsEditor({ value: s, onChange, loadedStock, readOnly, error }: Props) {
  const rows = variantRows(s)
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

  const addSize = (v: string) => {
    const existing = s.sizeOptions.find((z) => same(z, v))
    onChange({ ...s, sizeOptions: existing ? s.sizeOptions : [...s.sizeOptions, v], sizes: [...new Set([...s.sizes, existing ?? v])] })
  }
  const addColor = (v: string) => {
    const existing = s.colorOptions.find((c) => same(c.name, v))
    onChange({
      ...s,
      colorOptions: existing ? s.colorOptions : [...s.colorOptions, { name: v, hex: null }],
      colors: [...new Set([...s.colors, existing?.name ?? v])],
    })
  }

  return (
    <>
      <div className={styles.chipGroup}>
        <span className={styles.chipLabel} id="sizes-label">Tailles disponibles</span>
        <div className={styles.chips} role="group" aria-labelledby="sizes-label">
          {s.sizeOptions.map((z) => (
            <button key={z} type="button" className={controls.chip} aria-pressed={s.sizes.includes(z)} disabled={readOnly} onClick={() => onChange({ ...s, sizes: toggle(s.sizes, z) })}>
              {z}
            </button>
          ))}
          <AddChip label="Autre taille" onAdd={addSize} disabled={readOnly} />
        </div>
      </div>
      <div className={styles.chipGroup}>
        <span className={styles.chipLabel} id="colors-label">Couleurs</span>
        <div className={styles.chips} role="group" aria-labelledby="colors-label">
          {s.colorOptions.map((c) => (
            <button key={c.name} type="button" className={controls.chip} aria-pressed={s.colors.includes(c.name)} disabled={readOnly} onClick={() => onChange({ ...s, colors: toggle(s.colors, c.name) })}>
              <span className={styles.swatch} style={{ background: c.hex ?? 'transparent' }} aria-hidden="true" />
              {c.name}
            </button>
          ))}
          <AddChip label="Autre couleur" onAdd={addColor} disabled={readOnly} />
        </div>
      </div>

      <div className={styles.variants} role="table" aria-label="Variantes">
        <div className={`${styles.vRow} ${styles.vHead}`} role="row">
          <span role="columnheader">Taille</span>
          <span role="columnheader">Couleur</span>
          <span role="columnheader" className={styles.alignRight}>{loadedStock ? 'Stock' : 'Quantité'}</span>
          <span role="columnheader" />
        </div>
        {rows.length === 0 && <div className={styles.variantsEmpty}>Cochez au moins une taille et une couleur.</div>}
        {rows.map((r) => {
          const isNew = loadedStock !== null && !(r.key in loadedStock)
          const qty = s.qty[r.key] ?? '0'
          const invalid = parseQty(qty) === null
          const changed = loadedStock !== null && !isNew && parseQty(qty) !== loadedStock[r.key]
          return (
            <div key={r.key} className={`${styles.vRow} ${r.excluded ? styles.excluded : ''}`} role="row" data-variant={r.key}>
              <span className={styles.vSize} role="cell">{r.size}</span>
              <span className={styles.vColor} role="cell">
                <span className={styles.swatch} style={{ background: r.hex ?? 'transparent' }} aria-hidden="true" />
                {r.color}
                {isNew && !r.excluded && <span className={styles.vTag}>nouvelle</span>}
              </span>
              <span role="cell">
                <input
                  className={[styles.qty, changed && styles.qtyChanged, invalid && styles.qtyInvalid].filter(Boolean).join(' ')}
                  value={qty}
                  inputMode="numeric"
                  disabled={readOnly || r.excluded}
                  aria-label={`Stock ${r.size} ${r.color}`}
                  aria-invalid={invalid || undefined}
                  title={changed ? `Stock actuel : ${loadedStock![r.key]}` : undefined}
                  onChange={(e) => onChange({ ...s, qty: { ...s.qty, [r.key]: e.target.value } })}
                />
              </span>
              <span role="cell" className={styles.alignRight}>
                {!readOnly && (
                  <button
                    type="button"
                    className={styles.rowToggle}
                    onClick={() => onChange({ ...s, excluded: toggle(s.excluded, r.key) })}
                    aria-label={`${r.excluded ? 'Rétablir' : 'Retirer'} ${r.size} ${r.color}`}
                  >
                    {r.excluded ? 'Rétablir' : 'Retirer'}
                  </button>
                )}
              </span>
            </div>
          )
        })}
      </div>
      {error && <span className={styles.error}>{error}</span>}
    </>
  )
}
