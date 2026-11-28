import type { ReactNode } from 'react'
import { LogoMark } from '../ui/Logo'
import styles from './AuthShell.module.css'

export { styles as authStyles }

/** Mise en page des écrans d'authentification : panneau sombre à gauche, contenu à droite. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.page}>
      <div className={styles.aside}>
        <div className={styles.brand}>
          <LogoMark />
          <span>StockFlow</span>
        </div>
        <div className={styles.pitch}>
          <h2>Le stock, les commandes et les marges au même endroit.</h2>
          <p>
            Deux accès distincts : le gérant pilote les chiffres et l'équipe, les vendeurs travaillent les produits,
            les commandes et les ventes.
          </p>
        </div>
        <div className={styles.footnote}>
          <span>Stock suivi par taille et par couleur</span>
          <span>Confirmation et suivi des commandes COD</span>
        </div>
      </div>

      <main className={styles.main}>
        <div className={styles.column}>
          <div className={styles.heading}>
            <h1>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </div>
          {children}
        </div>
      </main>
    </div>
  )
}
