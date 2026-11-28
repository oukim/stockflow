import { ArrowLeft } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, unwrap } from '../api/client'
import { ApiError, errorMessage } from '../api/errors'
import { homePath, useAuth, useUser } from '../auth/AuthProvider'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { TextField } from '../ui/Field'
import { useToast } from '../ui/Toast'
import { AuthShell, authStyles } from './AuthShell'

const MIN_LENGTH = 8 // ChangePasswordIn.new_password.minLength

type Fields = 'current_password' | 'new_password' | 'confirm'

export function ChangePasswordPage() {
  const user = useUser()
  const { logout, refreshUser } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const forced = user.must_change_password

  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Fields, string>>>({})

  const validate = (): Partial<Record<Fields, string>> => {
    const errs: Partial<Record<Fields, string>> = {}
    if (!current) errs.current_password = forced ? 'Saisissez le mot de passe provisoire.' : 'Saisissez votre mot de passe actuel.'
    if (next.length < MIN_LENGTH) errs.new_password = `Au moins ${MIN_LENGTH} caractères.`
    else if (next === current) errs.new_password = "Le nouveau mot de passe doit être différent de l'actuel."
    if (!errs.new_password && confirm !== next) errs.confirm = 'Les deux mots de passe ne correspondent pas.'
    return errs
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    const errs = validate()
    setFieldErrors(errs)
    if (Object.keys(errs).length) return

    setPending(true)
    try {
      const res = await unwrap(api.POST('/api/auth/change-password', { body: { current_password: current, new_password: next } }))
      // Le jeton reste valide : on recharge simplement l'utilisateur (must_change_password → false).
      const fresh = await refreshUser()
      toast.show(res.message, 'success')
      navigate(homePath(fresh), { replace: true })
    } catch (err) {
      setPending(false)
      if (err instanceof ApiError && err.code === 'invalid_password') {
        setFieldErrors({ current_password: err.message })
      } else if (err instanceof ApiError && err.code === 'validation_error') {
        setFieldErrors(err.fieldErrors)
        setError(err.message)
      } else {
        setError(errorMessage(err))
      }
    }
  }

  return (
    <AuthShell
      title={forced ? 'Choisissez votre mot de passe' : 'Changer le mot de passe'}
      subtitle={
        forced
          ? `Bonjour ${user.full_name}, votre compte utilise un mot de passe provisoire. Choisissez-en un nouveau pour continuer.`
          : 'Saisissez votre mot de passe actuel, puis le nouveau.'
      }
    >
      <form className={authStyles.card} onSubmit={onSubmit} noValidate>
        {/* Aide les gestionnaires de mots de passe à associer le compte. */}
        <input type="text" name="username" autoComplete="username" value={user.username} readOnly hidden />
        <TextField
          label={forced ? 'Mot de passe provisoire' : 'Mot de passe actuel'}
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          error={fieldErrors.current_password}
          autoFocus
        />
        <TextField
          label="Nouveau mot de passe"
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          error={fieldErrors.new_password}
          hint={`Au moins ${MIN_LENGTH} caractères.`}
        />
        <TextField
          label="Confirmer le nouveau mot de passe"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={fieldErrors.confirm}
        />
        {error && <Alert>{error}</Alert>}
        <Button type="submit" size="large" disabled={pending}>
          {pending ? 'Enregistrement…' : 'Enregistrer le mot de passe'}
        </Button>
      </form>

      <div className={authStyles.row}>
        {forced ? (
          <span className={authStyles.note}>Connecté en tant que {user.username}</span>
        ) : (
          <button type="button" className={authStyles.linkButton} onClick={() => navigate(homePath(user))}>
            <ArrowLeft /> Retour
          </button>
        )}
        <button type="button" className={authStyles.linkButton} onClick={logout}>
          Se déconnecter
        </button>
      </div>
    </AuthShell>
  )
}
