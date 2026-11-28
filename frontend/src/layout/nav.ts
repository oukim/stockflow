import { useQuery } from '@tanstack/react-query'
import { api, unwrap } from '../api/client'
import type { User } from '../api/types'

export type NavEntry = { to: string; label: string; badge?: boolean }

// Navigation selon le rôle (FRONTEND_HANDOFF.md §2), sans Shopify.
const MANAGER_NAV: NavEntry[] = [
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/produits', label: 'Produits' },
  { to: '/commandes', label: 'Commandes', badge: true },
  { to: '/ventes', label: 'Ventes' },
  { to: '/clients', label: 'Clients' },
  { to: '/equipe', label: 'Équipe' },
]
const SELLER_NAV: NavEntry[] = [
  { to: '/produits', label: 'Produits' },
  { to: '/commandes', label: 'Commandes', badge: true },
  { to: '/ventes', label: 'Ventes' },
]

export function navFor(user: User): NavEntry[] {
  return user.role === 'manager' ? MANAGER_NAV : SELLER_NAV
}

/**
 * Téléphone : écrans affichés comme onglets en bas (dans cet ordre) ; les autres passent dans « Plus ».
 * Le bouton central « Vente » s'insère au milieu quand l'utilisateur peut enregistrer une vente.
 */
export function tabsFor(user: User): { tabs: NavEntry[]; more: NavEntry[] } {
  const nav = navFor(user)
  const order = user.role === 'manager' ? ['/dashboard', '/commandes', '/produits'] : ['/commandes', '/produits', '/ventes']
  const tabs = order.map((to) => nav.find((n) => n.to === to)!).filter(Boolean)
  return { tabs, more: nav.filter((n) => !order.includes(n.to)) }
}

export const PENDING_COUNT_KEY = ['orders', 'pending-count'] as const

/** Badge « Commandes » : nombre de commandes en attente, même source pour les deux rôles. */
export function usePendingCount() {
  return useQuery({
    queryKey: PENDING_COUNT_KEY,
    queryFn: () => unwrap(api.GET('/api/orders', { params: { query: { status: ['pending'], page_size: 1 } } })),
    select: (page) => page.total,
    refetchInterval: 60_000,
  })
}
