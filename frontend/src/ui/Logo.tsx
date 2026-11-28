import styles from './Logo.module.css'

export function LogoMark() {
  return <div className={styles.mark} aria-hidden="true">S</div>
}

export function Avatar({ initials }: { initials: string }) {
  return <div className={styles.avatar} aria-hidden="true">{initials}</div>
}
