import { CircleAlert, Info } from 'lucide-react'
import type { ReactNode } from 'react'
import styles from './Alert.module.css'

export function Alert({ tone = 'error', children }: { tone?: 'error' | 'info' | 'neutral'; children: ReactNode }) {
  return (
    <div className={`${styles.alert} ${styles[tone]}`} role={tone === 'error' ? 'alert' : 'status'}>
      {tone === 'error' ? <CircleAlert className={styles.icon} /> : <Info className={styles.icon} />}
      <div className={styles.text}>{children}</div>
    </div>
  )
}
