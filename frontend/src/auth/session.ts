/**
 * Stockage du jeton. « Rester connecté » coché : localStorage (survit à la fermeture du navigateur),
 * sinon sessionStorage. L'expiration côté serveur fait foi (30 j ou 12 h) ; on la mémorise pour
 * éviter d'envoyer un jeton déjà périmé.
 */
export type Session = { token: string; expiresAt: string }

export const SESSION_KEY = 'stockflow.session'

export type SessionEndReason = 'expired' | 'suspended'
export type SessionEndEvent = { reason: SessionEndReason; message: string }

function read(storage: Storage): Session | null {
  try {
    const raw = storage.getItem(SESSION_KEY)
    if (!raw) return null
    const s = JSON.parse(raw) as Partial<Session>
    return typeof s.token === 'string' && typeof s.expiresAt === 'string' ? (s as Session) : null
  } catch {
    return null
  }
}

export function getSession(): Session | null {
  const s = read(localStorage) ?? read(sessionStorage)
  if (s && Date.parse(s.expiresAt) <= Date.now()) {
    clearSession()
    return null
  }
  return s
}

export function saveSession(session: Session, remember: boolean): void {
  clearSession()
  ;(remember ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(session))
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_KEY)
  sessionStorage.removeItem(SESSION_KEY)
}

/* Fin de session imposée par le serveur (401, compte suspendu) : le client API prévient l'AuthProvider. */
const listeners = new Set<(e: SessionEndEvent) => void>()

export function onSessionEnd(fn: (e: SessionEndEvent) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function endSession(event: SessionEndEvent): void {
  clearSession()
  listeners.forEach((fn) => fn(event))
}

/* 403 password_change_required : le mot de passe provisoire doit être changé (la session reste valide). */
const passwordListeners = new Set<() => void>()

export function onPasswordChangeRequired(fn: () => void): () => void {
  passwordListeners.add(fn)
  return () => passwordListeners.delete(fn)
}

export function requirePasswordChange(): void {
  passwordListeners.forEach((fn) => fn())
}
