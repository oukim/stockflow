import { LayoutDashboard, ShoppingBag, type LucideIcon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { ApiError, errorMessage } from '../api/errors'
import { useAuth } from '../auth/AuthProvider'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Checkbox, TextField } from '../ui/Field'
import { AuthShell, authStyles } from './AuthShell'
import styles from './LoginPage.module.css'

type RoleKey = 'manager' | 'seller'

// Cartes purement visuelles : c'est le compte qui détermine le rôle.
// En développement, elles préremplissent les comptes de démo.
const ROLE_CARDS: { key: RoleKey; label: string; icon: LucideIcon; desc: string; demoId: string }[] = [
  { key: 'manager', label: 'Gérant', icon: LayoutDashboard, desc: 'Dashboard, marges, produits, équipe', demoId: 'yassine.b' },
  { key: 'seller', label: 'Vendeur', icon: ShoppingBag, desc: 'Produits, commandes, ventes', demoId: 'sara.idrissi' },
]

export function LoginPage() {
  const { login, notice, clearNotice } = useAuth()
  const [role, setRole] = useState<RoleKey>('manager')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [showForgot, setShowForgot] = useState(false)

  const pickRole = (card: (typeof ROLE_CARDS)[number]) => {
    setRole(card.key)
    if (import.meta.env.DEV) setUsername(card.demoId)
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setFieldErrors({})
    clearNotice()
    if (!username.trim() || !password) {
      setFieldErrors({
        ...(!username.trim() && { username: 'Saisissez votre identifiant.' }),
        ...(!password && { password: 'Saisissez votre mot de passe.' }),
      })
      return
    }
    setPending(true)
    try {
      // La redirection est faite par <PublicOnly> dès que la session est ouverte.
      await login({ username: username.trim(), password, remember })
    } catch (err) {
      setPending(false)
      if (err instanceof ApiError && err.code === 'validation_error') setFieldErrors(err.fieldErrors)
      setError(errorMessage(err))
    }
  }

  return (
    <AuthShell title="Connexion" subtitle="Choisissez votre type de compte">
      <div className={styles.roles}>
        {ROLE_CARDS.map((card) => (
          <button
            key={card.key}
            type="button"
            className={styles.role}
            aria-pressed={role === card.key}
            onClick={() => pickRole(card)}
          >
            <span className={styles.roleIcon}><card.icon /></span>
            <span className={styles.roleLabel}>{card.label}</span>
            <span className={styles.roleDesc}>{card.desc}</span>
          </button>
        ))}
      </div>

      <form className={authStyles.card} onSubmit={onSubmit} noValidate>
        {notice && !error && <Alert tone="info">{notice}</Alert>}
        <TextField
          label="Identifiant"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          error={fieldErrors.username}
        />
        <TextField
          label="Mot de passe"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={fieldErrors.password}
        />
        <div className={authStyles.row}>
          <Checkbox label="Rester connecté" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          <button type="button" className={authStyles.linkButton} onClick={() => setShowForgot((v) => !v)} aria-expanded={showForgot}>
            Mot de passe oublié ?
          </button>
        </div>
        {showForgot && <Alert tone="neutral">Demandez au gérant de réinitialiser votre mot de passe.</Alert>}
        {error && <Alert>{error}</Alert>}
        <Button type="submit" size="large" className={styles.submit} disabled={pending}>
          {pending ? 'Connexion…' : role === 'manager' ? 'Entrer comme gérant' : 'Entrer comme vendeur'}
        </Button>
      </form>

      <p className={authStyles.note}>Les comptes vendeurs sont créés par le gérant depuis l'écran Équipe.</p>
    </AuthShell>
  )
}
