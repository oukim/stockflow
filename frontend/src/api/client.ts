import createClient, { type Middleware } from 'openapi-fetch'
import { endSession, getSession, requirePasswordChange } from '../auth/session'
import { ApiError, networkError, toApiError } from './errors'
import type { paths } from './schema'

/** Origine de l'API. Les chemins du contrat incluent déjà le préfixe /api. */
export const API_ORIGIN = (import.meta.env.VITE_API_ORIGIN ?? 'http://localhost:8000').replace(/\/+$/, '')

/** Les photos sont renvoyées en chemin relatif (/media/...) : on les préfixe par l'origine de l'API. */
export function mediaUrl(path: string): string {
  return /^https?:\/\//.test(path) ? path : API_ORIGIN + path
}

const LOGIN_PATH = '/api/auth/login'

const auth: Middleware = {
  onRequest({ request }) {
    const session = getSession()
    if (session) request.headers.set('Authorization', `Bearer ${session.token}`)
    return request
  },
  async onResponse({ request, response }) {
    // 401 sur le login = identifiants incorrects, pas une fin de session.
    if (response.status === 401 && new URL(request.url).pathname !== LOGIN_PATH) {
      const err = toApiError(401, await response.clone().json().catch(() => null))
      endSession({ reason: 'expired', message: err.code === 'http_error' ? 'Session expirée, veuillez vous reconnecter.' : err.message })
    } else if (response.status === 403) {
      const err = toApiError(403, await response.clone().json().catch(() => null))
      if (err.code === 'account_suspended') endSession({ reason: 'suspended', message: err.message })
      else if (err.code === 'password_change_required') requirePasswordChange()
    }
    return response
  },
}

/** Client unique de l'application, typé sur backend/docs/openapi.json. */
export const api = createClient<paths>({ baseUrl: API_ORIGIN })
api.use(auth)

type Result<T> = { data?: T; error?: unknown; response: Response }

/**
 * Attend un appel `api.GET/POST/...` et renvoie ses données, ou lève une ApiError.
 *   const user = await unwrap(api.GET('/api/auth/me'))
 */
export async function unwrap<T>(call: Promise<Result<T>>): Promise<T> {
  let result: Result<T>
  try {
    result = await call
  } catch (e) {
    if (e instanceof ApiError) throw e
    throw networkError()
  }
  if (!result.response.ok) throw toApiError(result.response.status, result.error)
  return result.data as T
}

/**
 * Téléchargement authentifié (ex. export CSV) : le jeton est obligatoire, donc fetch + blob.
 * Le nom de fichier vient de Content-Disposition.
 */
export async function downloadFile(call: Promise<Result<unknown>>, fallbackName: string): Promise<void> {
  let result: Result<unknown>
  try {
    result = await call
  } catch {
    throw networkError()
  }
  if (!result.response.ok) throw toApiError(result.response.status, result.error)
  const blob = result.data as Blob
  const disposition = result.response.headers.get('Content-Disposition') ?? ''
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition)
  const name = match ? decodeURIComponent(match[1]) : fallbackName
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
