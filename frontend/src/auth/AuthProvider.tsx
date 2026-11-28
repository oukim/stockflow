import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, unwrap } from '../api/client'
import type { User } from '../api/types'
import { SESSION_KEY, clearSession, endSession, getSession, onPasswordChangeRequired, onSessionEnd, saveSession } from './session'

export const ME_KEY = ['auth', 'me'] as const

type AuthStatus = 'anonymous' | 'loading' | 'error' | 'authenticated'

type AuthContextValue = {
  status: AuthStatus
  user: User | null
  /** Message à afficher sur l'écran de connexion (session expirée, compte suspendu). */
  notice: string | null
  clearNotice: () => void
  login: (input: { username: string; password: string; remember: boolean }) => Promise<User>
  logout: () => void
  logoutAll: () => Promise<void>
  /** Recharge /auth/me (après changement de mot de passe, par exemple). */
  refreshUser: () => Promise<User>
  /** Erreur de chargement de /auth/me (réseau, 5xx) quand status === 'error'. */
  loadError: unknown
  retry: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

// setTimeout ne gère pas plus de ~24,8 jours.
const MAX_TIMEOUT = 2 ** 31 - 1

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [token, setToken] = useState(() => getSession()?.token ?? null)
  const [notice, setNotice] = useState<string | null>(null)

  const reset = useCallback(() => {
    setToken(null)
    queryClient.clear()
  }, [queryClient])

  // Fin de session imposée par l'API (401, compte suspendu).
  useEffect(
    () =>
      onSessionEnd((e) => {
        setNotice(e.message)
        reset()
      }),
    [reset],
  )

  // Mot de passe provisoire exigé par l'API : RequireAuth redirige alors vers l'écran de changement.
  useEffect(
    () =>
      onPasswordChangeRequired(() => {
        queryClient.setQueryData<User>(ME_KEY, (u) => (u ? { ...u, must_change_password: true } : u))
        void queryClient.invalidateQueries({ queryKey: ME_KEY })
      }),
    [queryClient],
  )

  // Déconnexion dans un autre onglet (localStorage uniquement).
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === SESSION_KEY && e.newValue === null) reset()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [reset])

  // Expiration locale du jeton.
  useEffect(() => {
    const session = getSession()
    if (!token || !session) return
    const delay = Date.parse(session.expiresAt) - Date.now()
    if (delay > MAX_TIMEOUT) return
    const id = window.setTimeout(
      () => endSession({ reason: 'expired', message: 'Session expirée, veuillez vous reconnecter.' }),
      Math.max(delay, 0),
    )
    return () => window.clearTimeout(id)
  }, [token])

  const me = useQuery({
    queryKey: ME_KEY,
    queryFn: () => unwrap(api.GET('/api/auth/me')),
    enabled: token !== null,
    staleTime: 5 * 60_000,
  })

  const login = useCallback<AuthContextValue['login']>(
    async ({ username, password, remember }) => {
      const out = await unwrap(api.POST('/api/auth/login', { body: { username, password, remember } }))
      saveSession({ token: out.access_token, expiresAt: out.expires_at }, remember)
      queryClient.clear()
      queryClient.setQueryData(ME_KEY, out.user)
      setNotice(null)
      setToken(out.access_token)
      return out.user
    },
    [queryClient],
  )

  const logout = useCallback(() => {
    clearSession()
    reset()
  }, [reset])

  const logoutAll = useCallback(async () => {
    await unwrap(api.POST('/api/auth/logout-all'))
    logout()
  }, [logout])

  const refreshUser = useCallback(
    () => queryClient.fetchQuery({ queryKey: ME_KEY, queryFn: () => unwrap(api.GET('/api/auth/me')), staleTime: 0 }),
    [queryClient],
  )

  const user = token ? (me.data ?? null) : null
  const status: AuthStatus = !token ? 'anonymous' : user ? 'authenticated' : me.isError ? 'error' : 'loading'
  const loadError = me.error
  const refetchMe = me.refetch
  const retry = useCallback(() => void refetchMe(), [refetchMe])

  const value = useMemo<AuthContextValue>(
    () => ({
      status, user, notice, clearNotice: () => setNotice(null),
      login, logout, logoutAll, refreshUser, loadError, retry,
    }),
    [status, user, notice, login, logout, logoutAll, refreshUser, loadError, retry],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth doit être utilisé dans <AuthProvider>')
  return ctx
}

/** Utilisateur connecté : à n'utiliser que sous <RequireAuth>. */
export function useUser(): User {
  const { user } = useAuth()
  if (!user) throw new Error('useUser appelé sans utilisateur connecté')
  return user
}

export function homePath(user: User): string {
  return user.role === 'manager' ? '/dashboard' : '/commandes'
}
