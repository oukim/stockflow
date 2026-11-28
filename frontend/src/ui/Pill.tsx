import { PackageX, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import type { OrderStatus } from '../api/types'
import { STATUS_ICONS } from './icons'
import styles from './Pill.module.css'

export function Pill({ tone, children, title }: { tone?: 'accent' | 'warning' | 'margin'; children: ReactNode; title?: string }) {
  return <span className={[styles.pill, tone && styles[tone]].filter(Boolean).join(' ')} title={title}>{children}</span>
}

/** Pastille de statut de commande (couleurs de la maquette), avec l'icône du statut. */
export function StatusPill({ status, label }: { status: OrderStatus; label: string }) {
  const Icon = STATUS_ICONS[status]
  return <span className={`${styles.pill} ${styles[status]}`}><Icon />{label}</span>
}

/** Icône d'un statut, dans la couleur du statut (en-têtes de colonnes Kanban, onglets). */
export function StatusIcon({ status }: { status: OrderStatus }) {
  const Icon = STATUS_ICONS[status]
  return <Icon className={`${styles.statusIcon} ${styles[status]}`} />
}

/** Point coloré d'un statut. */
export function StatusDot({ status }: { status: OrderStatus }) {
  return <span className={`${styles.dot} ${styles[status]}`} aria-hidden="true" />
}

/** Pastille de stock : « Rupture », « Stock 3 » (bas) ou « Stock 42 » (maquette). */
export function StockPill({ status, stock }: { status: 'ok' | 'low' | 'out'; stock: number }) {
  const Icon = status === 'out' ? PackageX : status === 'low' ? TriangleAlert : null
  return (
    <span className={`${styles.pill} ${styles[`stock${status}`]}`}>
      {Icon && <Icon />}
      {status === 'out' ? 'Rupture' : `Stock ${stock}`}
    </span>
  )
}
