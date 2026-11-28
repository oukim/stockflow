import { ChevronUp, KeyRound, LogOut, MonitorOff, PackagePlus, Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { useUser } from '../auth/AuthProvider'
import { ROLE_LABELS, initials } from '../lib/format'
import { Button } from '../ui/Button'
import { NAV_ICONS } from '../ui/icons'
import { Avatar, LogoMark } from '../ui/Logo'
import { useAccountActions } from './account'
import { navFor, usePendingCount } from './nav'
import styles from './Sidebar.module.css'

/**
 * Barre latérale.
 * - PC (≥ 1200 px) : complète, avec libellés.
 * - Tablette (768–1199 px) : réduite aux icônes (« rail ») ; le libellé s'affiche en infobulle.
 * - Téléphone (< 768 px) : masquée, remplacée par la barre d'onglets du bas (BottomNav).
 */
export function Sidebar({ onRecordSale }: { onRecordSale: () => void }) {
  const user = useUser()
  const { permissions } = user
  const pending = usePendingCount().data ?? 0
  const navigate = useNavigate()

  return (
    <aside className={styles.sidebar} aria-label="Barre latérale">
      <div className={styles.brand}>
        <LogoMark />
        <div className={styles.brandText}>
          <span className={styles.brandName}>StockFlow</span>
          <span className={styles.brandSub}>Stock &amp; ventes</span>
        </div>
      </div>

      <nav className={styles.nav} aria-label="Navigation principale">
        {navFor(user).map((n) => {
          const Icon = NAV_ICONS[n.to]
          const count = n.badge && pending > 0 ? pending : 0
          return (
            <NavLink
              key={n.to}
              to={n.to}
              className={({ isActive }) => `${styles.navItem} ${isActive ? styles.active : ''}`}
              title={n.label}
            >
              <span className={styles.navIcon}>
                {Icon && <Icon />}
                {count > 0 && <span className={styles.railDot} aria-hidden="true" />}
              </span>
              <span className={styles.navLabel}>{n.label}</span>
              {count > 0 && <span className={styles.badge} aria-label={`${count} en attente`}>{count}</span>}
            </NavLink>
          )
        })}
      </nav>

      {(permissions.can_manage_orders || permissions.can_edit_products) && (
        <div className={styles.quick}>
          <span className={styles.sectionLabel}>Actions rapides</span>
          {permissions.can_manage_orders && (
            <Button className={styles.quickButton} onClick={onRecordSale} title="Enregistrer une vente">
              <Plus /> <span className={styles.quickLabel}>Enregistrer une vente</span>
            </Button>
          )}
          {permissions.can_edit_products && (
            <Button variant="secondary" className={styles.quickButton} onClick={() => navigate('/produits/nouveau')} title="Nouveau produit">
              <PackagePlus /> <span className={styles.quickLabel}>Nouveau produit</span>
            </Button>
          )}
        </div>
      )}

      <UserBlock />
    </aside>
  )
}

function UserBlock() {
  const user = useUser()
  const account = useAccountActions()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className={styles.user} ref={ref}>
      {open && (
        <div className={styles.menu} role="menu">
          <button
            type="button"
            role="menuitem"
            className={styles.menuItem}
            onClick={() => {
              setOpen(false)
              account.changePassword()
            }}
          >
            <KeyRound /> Changer le mot de passe
          </button>
          <button type="button" role="menuitem" className={styles.menuItem} onClick={account.logoutAll} disabled={account.busy}>
            <MonitorOff /> {account.busy ? 'Déconnexion…' : 'Déconnecter toutes les sessions'}
          </button>
          {/* Rail (tablette) : le bouton de déconnexion est masqué, il passe dans ce menu. */}
          <button type="button" role="menuitem" className={`${styles.menuItem} ${styles.menuLogout}`} onClick={account.logout}>
            <LogOut /> Se déconnecter
          </button>
        </div>
      )}
      <button
        type="button"
        className={styles.userButton}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={`${user.full_name} — ${ROLE_LABELS[user.role]}`}
      >
        <Avatar initials={initials(user.full_name)} />
        <span className={styles.userText}>
          <span className={styles.userName}>{user.full_name}</span>
          <span className={styles.userRole}>{ROLE_LABELS[user.role]}</span>
        </span>
        <ChevronUp className={styles.userChevron} />
      </button>
      <button type="button" className={styles.logout} onClick={account.logout} title="Se déconnecter" aria-label="Se déconnecter">
        <LogOut />
      </button>
    </div>
  )
}
