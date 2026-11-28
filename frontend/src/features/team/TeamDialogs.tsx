import { Check, Copy } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { ApiError, errorMessage } from '../../api/errors'
import type { Permissions, User } from '../../api/types'
import { Alert } from '../../ui/Alert'
import { Button } from '../../ui/Button'
import { TextField } from '../../ui/Field'
import { Modal } from '../../ui/Modal'
import { Segmented } from '../../ui/Segmented'
import { useToast } from '../../ui/Toast'
import { useCreateSeller, useResetPassword, useUpdateSeller, type SellerCreated } from './api'
import styles from './team.module.css'

/** Les 3 droits (FRONTEND_HANDOFF.md §2), libellés de la maquette. Marges et prix d'achat : gérant uniquement. */
const RIGHTS: { key: keyof Permissions; label: string; hint: string; sensitive?: boolean }[] = [
  { key: 'can_edit_products', label: 'Voir et modifier les produits', hint: "sans les prix d'achat" },
  { key: 'can_manage_orders', label: 'Créer et confirmer des commandes', hint: '' },
  { key: 'can_delete_products', label: 'Supprimer des produits', hint: 'sensible', sensitive: true },
]

export const DEFAULT_RIGHTS: Permissions = {
  can_edit_products: true, can_manage_orders: true, can_delete_products: false,
}

function RightsFields({ value, onChange }: { value: Permissions; onChange: (p: Permissions) => void }) {
  return (
    <div className={styles.rights} role="group" aria-label="Droits accordés">
      {RIGHTS.map((r) => (
        <label key={r.key} className={styles.rightItem}>
          <input type="checkbox" checked={value[r.key]} onChange={(e) => onChange({ ...value, [r.key]: e.target.checked })} />
          <span className={styles.rightLabel}>{r.label}</span>
          {r.hint && <span className={`${styles.rightHint} ${r.sensitive ? styles.sensitive : ''}`}>{r.hint}</span>}
        </label>
      ))}
    </div>
  )
}

/** « sara idrissi » → « sara.idrissi » (identifiant proposé, modifiable). */
function suggestUsername(fullName: string): string {
  return fullName
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '')
    .slice(0, 60)
}

const USERNAME = /^[a-z0-9][a-z0-9._-]{2,59}$/ // SellerCreate.username

// ------------------------------------------------------------------ ajout

export function AddSellerModal({ onClose, onCreated }: { onClose: () => void; onCreated: (res: SellerCreated) => void }) {
  const create = useCreateSeller()
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [username, setUsername] = useState('')
  const [usernameTouched, setUsernameTouched] = useState(false)
  const [rights, setRights] = useState<Permissions>(DEFAULT_RIGHTS)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)

  const effectiveUsername = usernameTouched ? username : suggestUsername(fullName)

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    setFormError(null)
    const errs: Record<string, string> = {}
    if (fullName.trim().length < 2) errs.full_name = 'Au moins 2 caractères.'
    if (!USERNAME.test(effectiveUsername)) errs.username = '3 à 60 caractères : minuscules, chiffres, point, tiret.'
    if (phone.trim() && !/^[+\d][\d\s.-]{5,}$/.test(phone.trim())) errs.phone = 'Numéro invalide.'
    setErrors(errs)
    if (Object.keys(errs).length) return
    create.mutate(
      { full_name: fullName.trim(), phone: phone.trim() || null, username: effectiveUsername, permissions: rights },
      {
        onSuccess: (res) => onCreated(res),
        onError: (err) => {
          if (err instanceof ApiError && err.code === 'username_taken') setErrors({ username: err.message })
          else if (err instanceof ApiError && err.code === 'validation_error') {
            setErrors(err.fieldErrors)
            setFormError(err.message)
          } else setFormError(errorMessage(err))
        },
      },
    )
  }

  return (
    <Modal
      title="Ajouter un vendeur"
      subtitle="Un mot de passe provisoire est généré ; il devra le changer à la première connexion"
      onClose={onClose}
      width={480}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" form="add-seller" disabled={create.isPending}>{create.isPending ? 'Création…' : 'Créer le compte'}</Button>
        </>
      }
    >
      <form id="add-seller" className={styles.form} onSubmit={onSubmit} noValidate>
        <div className={styles.grid2}>
          <TextField label="Nom complet" compact placeholder="Ex. Sara Idrissi" value={fullName} onChange={(e) => setFullName(e.target.value)} error={errors.full_name} autoFocus autoComplete="off" />
          <TextField label="Téléphone (facultatif)" compact mono type="tel" placeholder="06 12 34 56 78" value={phone} onChange={(e) => setPhone(e.target.value)} error={errors.phone} autoComplete="off" />
        </div>
        <TextField
          label="Identifiant de connexion"
          compact
          mono
          placeholder="sara.idrissi"
          value={effectiveUsername}
          onChange={(e) => {
            setUsernameTouched(true)
            setUsername(e.target.value.toLowerCase())
          }}
          error={errors.username}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
        />
        <span className={styles.rightsLabel}>Droits accordés</span>
        <RightsFields value={rights} onChange={setRights} />
        {formError && <Alert>{formError}</Alert>}
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ droits

export function RightsModal({ user, onClose, onPasswordReset }: {
  user: User
  onClose: () => void
  onPasswordReset: (res: SellerCreated) => void
}) {
  const update = useUpdateSeller(user.id)
  const reset = useResetPassword(user.id)
  const toast = useToast()
  const [rights, setRights] = useState<Permissions>(user.permissions)
  const [status, setStatus] = useState(user.status)
  const [confirmReset, setConfirmReset] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const suspending = status === 'suspended' && user.status !== 'suspended'

  const save = () => {
    setError(null)
    update.mutate(
      { permissions: rights, status },
      {
        onSuccess: (u) => {
          toast.show(`Droits de ${u.full_name} enregistrés.`, 'success')
          onClose()
        },
        onError: (err) => setError(errorMessage(err)),
      },
    )
  }

  const doReset = () => {
    setError(null)
    reset.mutate(undefined, {
      onSuccess: (res) => onPasswordReset(res),
      onError: (err) => setError(errorMessage(err)),
    })
  }

  return (
    <Modal
      title={`Droits — ${user.full_name}`}
      subtitle={user.username}
      onClose={onClose}
      width={480}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button onClick={save} disabled={update.isPending}>{update.isPending ? 'Enregistrement…' : 'Enregistrer'}</Button>
        </>
      }
    >
      <div className={styles.form}>
        <div className={styles.statusRow}>
          <span className={styles.rightsLabel}>Accès au compte</span>
          <Segmented
            label="Accès au compte"
            value={status}
            onChange={setStatus}
            options={[{ value: 'active', label: 'Actif' }, { value: 'suspended', label: 'Suspendu' }]}
          />
        </div>
        {suspending && <p className={styles.warn}>Le vendeur sera déconnecté immédiatement et ne pourra plus se connecter.</p>}
        <span className={styles.rightsLabel}>Droits accordés</span>
        <RightsFields value={rights} onChange={setRights} />

        <div className={styles.resetBox}>
          {confirmReset ? (
            <>
              <p className={styles.note}>Un nouveau mot de passe provisoire remplacera l'actuel et ses sessions seront coupées. Continuer ?</p>
              <div className={styles.headTools}>
                <Button variant="secondary" onClick={() => setConfirmReset(false)}>Non</Button>
                <Button onClick={doReset} disabled={reset.isPending}>{reset.isPending ? 'Réinitialisation…' : 'Oui, réinitialiser'}</Button>
              </div>
            </>
          ) : (
            <>
              <p className={styles.note}>Mot de passe oublié ?</p>
              <Button variant="secondary" onClick={() => setConfirmReset(true)}>Réinitialiser le mot de passe</Button>
            </>
          )}
        </div>
        {error && <Alert>{error}</Alert>}
      </div>
    </Modal>
  )
}

// ------------------------------------------------------------------ mot de passe provisoire

/**
 * Mot de passe provisoire (création ou réinitialisation). Tant que l'API n'a pas envoyé de SMS,
 * c'est la seule fois où il est visible : le gérant doit le transmettre lui-même.
 */
export function TempPasswordModal({ result, reason, onClose }: { result: SellerCreated; reason: 'created' | 'reset'; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result.temporary_password)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  return (
    <Modal
      title={reason === 'created' ? 'Compte créé' : 'Mot de passe réinitialisé'}
      subtitle={result.user.full_name}
      onClose={onClose}
      width={440}
      footer={<Button onClick={onClose}>C'est noté</Button>}
    >
      <div className={styles.form}>
        <div className={styles.credentials}>
          <span className={styles.credKey}>Identifiant</span>
          <span className={styles.credVal}>{result.user.username}</span>
        </div>
        <div className={styles.secret}>
          <span className={styles.secretValue} data-testid="temp-password">{result.temporary_password}</span>
          <Button variant="secondary" onClick={copy}>{copied ? <><Check /> Copié</> : <><Copy /> Copier</>}</Button>
        </div>
        <Alert tone="info">
          Ce mot de passe provisoire ne sera plus affiché. Transmettez-le au vendeur : il devra le changer à sa première connexion.
        </Alert>
      </div>
    </Modal>
  )
}
