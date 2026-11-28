import type { ReactNode } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { errorMessage } from '../api/errors'
import type { Permissions } from '../api/types'
import { Button } from '../ui/Button'
import { FullPageLoader, FullPageMessage } from '../ui/FullPage'
import { homePath, useAuth } from './AuthProvider'

export const LOGIN_PATH = '/connexion'
export const CHANGE_PASSWORD_PATH = '/mot-de-passe'

type FromState = { from?: string } | null

function AuthGate({ children }: { children: () => ReactNode }) {
  const { status, loadError, retry, logout } = useAuth()
  const location = useLocation()

  if (status === 'anonymous') {
    return <Navigate to={LOGIN_PATH} replace state={{ from: location.pathname + location.search }} />
  }
  if (status === 'loading') return <FullPageLoader />
  if (status === 'error') {
    return (
      <FullPageMessage
        message={errorMessage(loadError)}
        actions={
          <>
            <Button onClick={retry}>Réessayer</Button>
            <Button variant="secondary" onClick={logout}>Se déconnecter</Button>
          </>
        }
      />
    )
  }
  return <>{children()}</>
}

/**
 * Zone connectée. Tant que le mot de passe est provisoire (`must_change_password`),
 * toute navigation est ramenée à l'écran de changement. L'API l'impose aussi (403
 * password_change_required) : le client API met alors à jour l'utilisateur, ce qui redirige ici.
 */
export function RequireAuth() {
  const { user } = useAuth()
  return (
    <AuthGate>
      {() => (user!.must_change_password ? <Navigate to={CHANGE_PASSWORD_PATH} replace /> : <Outlet />)}
    </AuthGate>
  )
}

/** Écran de changement de mot de passe : connecté, mot de passe provisoire ou non. */
export function RequireSession() {
  return <AuthGate>{() => <Outlet />}</AuthGate>
}

/** Pages réservées au gérant (Dashboard, Équipe) : le vendeur est renvoyé vers son accueil. */
export function RequireManager() {
  const { user } = useAuth()
  if (!user) return null
  return user.role === 'manager' ? <Outlet /> : <Navigate to={homePath(user)} replace />
}

/** Pages liées à un droit (ex. Nouveau produit → can_edit_products). */
export function RequirePermission({ perm }: { perm: keyof Permissions }) {
  const { user } = useAuth()
  if (!user) return null
  return user.permissions[perm] ? <Outlet /> : <Navigate to={homePath(user)} replace />
}

/** Écran de connexion : une fois connecté, retour à la page demandée ou à l'accueil du rôle. */
export function PublicOnly() {
  const { status, user } = useAuth()
  const location = useLocation()
  if (status === 'authenticated' && user) {
    if (user.must_change_password) return <Navigate to={CHANGE_PASSWORD_PATH} replace />
    const from = (location.state as FromState)?.from
    return <Navigate to={from && from !== '/' ? from : homePath(user)} replace />
  }
  return <Outlet />
}

/** « / » → Dashboard (gérant) ou Commandes (vendeur). */
export function HomeRedirect() {
  const { user } = useAuth()
  return user ? <Navigate to={homePath(user)} replace /> : null
}
