import { Timer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { formatCallTime } from '../../lib/format'
import styles from './Expiry.module.css'

const URGENT_MS = 3 * 3_600_000

/** Heure courante, rafraîchie chaque minute (compte à rebours). */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(id)
  }, [])
  return now
}

/** « 5 h », « 2 h 15 », « 40 min ». */
function remaining(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000))
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h >= 3 || m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')}`
}

/**
 * Commande en attente : annulation automatique par l'API (`expires_at`, 24 h après la création,
 * ou 2 h après le dernier rappel programmé). Orange sous 3 h.
 */
export function ExpiryNotice({ expiresAt, variant }: { expiresAt: string; variant: 'card' | 'panel' }) {
  const now = useNow()
  const left = new Date(expiresAt).getTime() - now.getTime()
  const urgent = left < URGENT_MS
  const when = formatCallTime(expiresAt, now)
  const text =
    left <= 0
      ? 'Annulation automatique imminente'
      : variant === 'card'
        ? `Annulation auto. dans ${remaining(left)}`
        : `Sans confirmation, annulation automatique dans ${remaining(left)} (${when}).`
  return (
    <span
      className={[styles.expiry, styles[variant], urgent && styles.urgent].filter(Boolean).join(' ')}
      title={`Annulée automatiquement ${when} si elle n'est pas confirmée`}
      data-testid="order-expiry"
    >
      <Timer /> {text}
    </span>
  )
}
