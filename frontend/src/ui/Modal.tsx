import { X } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useEscapeLayer } from './layers'
import styles from './Modal.module.css'

type Props = {
  title: string
  subtitle?: string
  onClose: () => void
  children: ReactNode
  /** Boutons d'action, alignés à droite sur fond clair (maquette « Enregistrer une vente »). */
  footer?: ReactNode
  width?: number
}

export function Modal({ title, subtitle, onClose, children, footer, width = 520 }: Props) {
  const titleId = useId()
  useEscapeLayer(onClose)

  return createPortal(
    <div className={styles.overlay} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={styles.dialog} style={{ width }} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className={styles.head}>
          <div className={styles.titles}>
            <h2 id={titleId} className={styles.title}>{title}</h2>
            {subtitle && <span className={styles.subtitle}>{subtitle}</span>}
          </div>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Fermer"><X /></button>
        </div>
        <div className={styles.body}>{children}</div>
        {footer && <div className={styles.footer}>{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}
