import type { ReactNode } from 'react'
import styles from './FullPage.module.css'

export function Spinner() {
  return <div className={styles.spinner} role="status" aria-label="Chargement" />
}

export function FullPageLoader() {
  return (
    <div className={styles.page}>
      <Spinner />
    </div>
  )
}

export function FullPageMessage({ message, actions }: { message: string; actions?: ReactNode }) {
  return (
    <div className={styles.page}>
      <div className={styles.box}>
        <p className={styles.text}>{message}</p>
        {actions && <div className={styles.actions}>{actions}</div>}
      </div>
    </div>
  )
}
