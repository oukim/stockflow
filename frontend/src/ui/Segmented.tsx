import type { LucideIcon } from 'lucide-react'
import styles from './Segmented.module.css'

type Props<T extends string> = {
  value: T
  options: { value: T; label: string; icon?: LucideIcon }[]
  onChange: (value: T) => void
  label: string
}

/** Sélecteur segmenté de la maquette (Kanban / Liste, Grille / Liste…). */
export function Segmented<T extends string>({ value, options, onChange, label }: Props<T>) {
  return (
    <div className={styles.group} role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={styles.item}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.icon && <o.icon />}
          {o.label}
        </button>
      ))}
    </div>
  )
}
