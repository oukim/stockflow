import { KeyRound, LogOut, Menu, MonitorOff, PackagePlus, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useUser } from '../auth/AuthProvider'
import { ROLE_LABELS, initials } from '../lib/format'
import { NAV_ICONS } from '../ui/icons'
import { useEscapeLayer } from '../ui/layers'
import { Avatar } from '../ui/Logo'
import styles from './BottomNav.module.css'
import { tabsFor, usePendingCount } from './nav'
import { useAccountActions } from './account'

/**
 * Téléphone (< 768 px) : barre d'onglets en bas de l'écran, accessible au pouce.
 * Onglets principaux, bouton central « Vente » (si droit commandes) et « Plus » (autres écrans, compte).
 */
export function BottomNav({ onRecordSale }: { onRecordSale: () => void }) {
  const user = useUser()
  const { pathname } = useLocation()
  const pending = usePendingCount().data ?? 0
  // Menu « Plus » ouvert « sur » une page : il se referme de lui-même quand on change de page.
  const [moreAt, setMoreAt] = useState<string | null>(null)
  const moreOpen = moreAt === pathname
  const { tabs, more } = tabsFor(user)
  const canSell = user.permissions.can_manage_orders
  const moreActive = more.some((n) => pathname.startsWith(n.to))

  const tab = (n: (typeof tabs)[number]) => {
    const Icon = NAV_ICONS[n.to]
    const count = n.badge ? pending : 0
    return (
      <NavLink key={n.to} to={n.to} className={({ isActive }) => `${styles.tab} ${isActive ? styles.active : ''}`}>
        <span className={styles.icon}>
          {Icon && <Icon />}
          {count > 0 && <span className={styles.badge} aria-label={`${count} en attente`}>{count > 99 ? '99+' : count}</span>}
        </span>
        <span className={styles.label}>{n.label}</span>
      </NavLink>
    )
  }

  // Bouton central entre le 2e et le 3e onglet
  const split = canSell ? 2 : tabs.length
  return (
    <>
      <nav className={styles.bar} aria-label="Navigation principale">
        {tabs.slice(0, split).map(tab)}
        {canSell && (
          <button type="button" className={styles.sell} onClick={onRecordSale} aria-label="Enregistrer une vente">
            <span className={styles.sellIcon}><Plus /></span>
            <span className={styles.label}>Vente</span>
          </button>
        )}
        {tabs.slice(split).map(tab)}
        <button
          type="button"
          className={`${styles.tab} ${moreActive || moreOpen ? styles.active : ''}`}
          onClick={() => setMoreAt(moreOpen ? null : pathname)}
          aria-haspopup="dialog"
          aria-expanded={moreOpen}
        >
          <span className={styles.icon}><Menu /></span>
          <span className={styles.label}>Plus</span>
        </button>
      </nav>
      {moreOpen && <MoreSheet onClose={() => setMoreAt(null)} />}
    </>
  )
}

function MoreSheet({ onClose }: { onClose: () => void }) {
  const user = useUser()
  const navigate = useNavigate()
  const account = useAccountActions()
  const { more } = tabsFor(user)
  useEscapeLayer(onClose)

  return createPortal(
    <div className={styles.overlay} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-label="Plus">
        <div className={styles.sheetHead}>
          <Avatar initials={initials(user.full_name)} />
          <div className={styles.who}>
            <span className={styles.whoName}>{user.full_name}</span>
            <span className={styles.whoRole}>{ROLE_LABELS[user.role]}</span>
          </div>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Fermer"><X /></button>
        </div>

        {more.length > 0 && (
          <div className={styles.group}>
            {more.map((n) => {
              const Icon = NAV_ICONS[n.to]
              return (
                <NavLink key={n.to} to={n.to} className={({ isActive }) => `${styles.item} ${isActive ? styles.itemActive : ''}`}>
                  {Icon && <Icon />} {n.label}
                </NavLink>
              )
            })}
          </div>
        )}

        {user.permissions.can_edit_products && (
          <div className={styles.group}>
            <button type="button" className={styles.item} onClick={() => navigate('/produits/nouveau')}>
              <PackagePlus /> Nouveau produit
            </button>
          </div>
        )}

        <div className={styles.group}>
          <button type="button" className={styles.item} onClick={account.changePassword}>
            <KeyRound /> Changer le mot de passe
          </button>
          <button type="button" className={styles.item} onClick={account.logoutAll} disabled={account.busy}>
            <MonitorOff /> {account.busy ? 'Déconnexion…' : 'Déconnecter toutes les sessions'}
          </button>
          <button type="button" className={`${styles.item} ${styles.danger}`} onClick={account.logout}>
            <LogOut /> Se déconnecter
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
