/** Paramètre d'URL qui ouvre le panneau détail d'une commande sur /commandes. */
export const ORDER_PARAM = 'commande'

/**
 * Lien vers le panneau d'une commande. Depuis /commandes, la vue et les filtres courants sont conservés.
 */
export function orderPanelPath(orderId: number, current: { pathname: string; search: string }): string {
  const params = new URLSearchParams(current.pathname === '/commandes' ? current.search : '')
  params.set(ORDER_PARAM, String(orderId))
  return `/commandes?${params.toString()}`
}
