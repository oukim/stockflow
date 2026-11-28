import { RefreshCw } from 'lucide-react'
import type { ReactNode } from 'react'
import { ApiError, errorMessage } from '../api/errors'
import { Alert } from './Alert'
import { Button } from './Button'

/** Réessayer n'a de sens que pour une erreur passagère : réseau, 5xx, délai dépassé, trop de requêtes. */
function isTransient(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true
  return error.status === 0 || error.status >= 500 || error.status === 408 || error.status === 429
}

/** Échec de chargement : message de l'API (ou « serveur injoignable ») et, si utile, bouton Réessayer. */
export function ErrorState({ error, onRetry, children }: { error: unknown; onRetry?: () => void; children?: ReactNode }) {
  const retry = onRetry && isTransient(error) ? onRetry : undefined
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-start' }} data-testid="error-state">
      <Alert>{errorMessage(error)}</Alert>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        {retry && <Button variant="secondary" onClick={retry}><RefreshCw /> Réessayer</Button>}
        {children}
      </div>
    </div>
  )
}
