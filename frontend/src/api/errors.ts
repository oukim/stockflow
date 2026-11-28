/**
 * Toutes les erreurs de l'API ont la forme {error: {code, message, details?}} (backend/app/errors.py).
 * Ce format n'est pas décrit dans openapi.json : il est typé ici à la main.
 */
export type FieldErrorDetail = { field: string; message: string }

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }

  /** Erreurs 422 `validation_error` : {champ: message}, pour surligner les champs d'un formulaire. */
  get fieldErrors(): Record<string, string> {
    if (this.code !== 'validation_error' || !Array.isArray(this.details)) return {}
    const out: Record<string, string> = {}
    for (const d of this.details as FieldErrorDetail[]) {
      if (d && typeof d.field === 'string' && !(d.field in out)) out[d.field] = d.message
    }
    return out
  }
}

const GENERIC_MESSAGE = 'Une erreur inattendue est survenue. Réessayez.'

/** Construit une ApiError à partir d'un corps de réponse déjà lu (JSON ou texte). */
export function toApiError(status: number, body: unknown): ApiError {
  if (body && typeof body === 'object' && 'error' in body) {
    const e = (body as { error: { code?: unknown; message?: unknown; details?: unknown } }).error
    if (e && typeof e.code === 'string') {
      return new ApiError(status, e.code, typeof e.message === 'string' ? e.message : GENERIC_MESSAGE, e.details)
    }
  }
  return new ApiError(status, status >= 500 ? 'server_error' : 'http_error', GENERIC_MESSAGE)
}

export function networkError(): ApiError {
  return new ApiError(0, 'network_error', 'Impossible de joindre le serveur. Vérifiez votre connexion.')
}

/** Message affichable pour n'importe quelle erreur (toast). */
export function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : GENERIC_MESSAGE
}
