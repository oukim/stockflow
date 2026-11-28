import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import styles from './EmptyState.module.css'

/** Liste vide (aucun résultat, aucune vente…) : icône discrète et message. */
export function EmptyState({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className={styles.empty}>
      <span className={styles.icon}><Icon /></span>
      <span>{children}</span>
    </div>
  )
}
