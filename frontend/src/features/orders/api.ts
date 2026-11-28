import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, downloadFile, unwrap } from '../../api/client'
import { errorMessage } from '../../api/errors'
import type {
  Board,
  OrderCreate,
  OrderEventIn,
  OrderSource,
  OrderStatus,
  OrderUpdate,
  StatusChangeIn,
} from '../../api/types'
import { useToast } from '../../ui/Toast'

export type BoardParams = { q?: string; mine?: boolean; days: number }
export type ListParams = {
  q?: string
  mine?: boolean
  status?: OrderStatus[]
  source?: OrderSource
  date_from?: string
  date_to?: string
  page: number
}

export const PAGE_SIZE = 50
export const PER_COLUMN = 30

export const orderKeys = {
  all: ['orders'] as const,
  boards: ['orders', 'board'] as const,
  board: (p: BoardParams) => ['orders', 'board', p] as const,
  list: (p: ListParams) => ['orders', 'list', p] as const,
  detail: (id: number) => ['orders', 'detail', id] as const,
}

export function useBoard(p: BoardParams, enabled = true) {
  return useQuery({
    enabled,
    queryKey: orderKeys.board(p),
    queryFn: () =>
      unwrap(
        api.GET('/api/orders/board', {
          params: { query: { q: p.q || undefined, mine: p.mine || undefined, days: p.days, per_column: PER_COLUMN } },
        }),
      ),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  })
}

export function useOrdersList(p: ListParams, enabled = true) {
  return useQuery({
    enabled,
    queryKey: orderKeys.list(p),
    queryFn: () =>
      unwrap(
        api.GET('/api/orders', {
          params: {
            query: {
              q: p.q || undefined,
              mine: p.mine || undefined,
              status: p.status?.length ? p.status : undefined,
              source: p.source,
              date_from: p.date_from || undefined,
              date_to: p.date_to || undefined,
              page: p.page,
              page_size: PAGE_SIZE,
            },
          },
        }),
      ),
    placeholderData: keepPreviousData,
  })
}

export function useOrder(id: number | null) {
  return useQuery({
    queryKey: orderKeys.detail(id ?? 0),
    queryFn: () => unwrap(api.GET('/api/orders/{order_id}', { params: { path: { order_id: id! } } })),
    enabled: id !== null,
  })
}

/**
 * Après une écriture : commandes (Kanban, liste, badge, détails), produits (stock),
 * ventes livrées et statistiques du dashboard sont à rafraîchir.
 */
function useInvalidateOrders() {
  const qc = useQueryClient()
  return () => {
    for (const key of [orderKeys.all, ['products'], ['sales'], ['stats']]) void qc.invalidateQueries({ queryKey: key })
  }
}

/** Déplace une carte d'une colonne à l'autre dans un Kanban en cache (mise à jour optimiste). */
function moveCard(board: Board, orderId: number, to: OrderStatus): Board {
  const card = board.columns.flatMap((c) => c.orders).find((o) => o.id === orderId)
  if (!card) return board
  const moved = { ...card, status: to, status_label: board.columns.find((c) => c.status === to)?.label ?? to }
  if (to !== 'pending') moved.next_call_at = null
  return {
    columns: board.columns.map((c) => {
      if (c.status === card.status && c.status !== to) {
        return { ...c, orders: c.orders.filter((o) => o.id !== orderId), count: c.count - 1, total: c.total - card.total }
      }
      if (c.status === to && card.status !== to) {
        return { ...c, orders: [moved, ...c.orders], count: c.count + 1, total: c.total + card.total }
      }
      return c
    }),
  }
}

export type StatusChangeVars = { orderId: number; body: StatusChangeIn }

/**
 * Changement de statut (boutons, glisser-déposer). Mise à jour optimiste du Kanban,
 * retour arrière si l'API refuse (409 insufficient_stock, invalid_transition…) avec le message de l'API.
 */
export function useChangeStatus() {
  const qc = useQueryClient()
  const toast = useToast()
  const invalidate = useInvalidateOrders()

  return useMutation({
    mutationFn: ({ orderId, body }: StatusChangeVars) =>
      unwrap(
        api.POST('/api/orders/{order_id}/status', {
          params: { path: { order_id: orderId } },
          // restock : défaut de l'API (true), seulement lu pour « Retournée ».
          body: { ...body, restock: body.restock ?? true },
        }),
      ),
    onMutate: async ({ orderId, body }) => {
      await qc.cancelQueries({ queryKey: orderKeys.boards })
      const snapshots = qc.getQueriesData<Board>({ queryKey: orderKeys.boards })
      for (const [key, board] of snapshots) {
        if (board) qc.setQueryData<Board>(key, moveCard(board, orderId, body.status))
      }
      return { snapshots }
    },
    onError: (err, _vars, ctx) => {
      for (const [key, board] of ctx?.snapshots ?? []) qc.setQueryData(key, board)
      toast.show(errorMessage(err), 'error')
    },
    onSuccess: (order) => {
      qc.setQueryData(orderKeys.detail(order.id), order)
      toast.show(`Commande ${order.ref} : ${order.status_label.toLowerCase()}.`, 'success')
    },
    onSettled: invalidate,
  })
}

/** Suppression définitive d'une commande saisie par erreur (en attente ou annulée : DELETE /orders/{id}). */
export function useDeleteOrder() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => unwrap(api.DELETE('/api/orders/{order_id}', { params: { path: { order_id: id } } })),
    onSuccess: (_, id) => {
      // La fiche supprimée n'est plus rechargée (elle répondrait 404) : elle sort du cache.
      qc.removeQueries({ queryKey: orderKeys.detail(id) })
      // Pas de stock en jeu (en attente ou annulée) : commandes, badge, ventes, statistiques et clients
      for (const key of [orderKeys.boards, ['orders', 'list'], ['orders', 'pending-count'], ['sales'], ['stats'], ['customers']]) {
        void qc.invalidateQueries({ queryKey: key })
      }
    },
  })
}

export function useAddEvent(orderId: number) {
  const qc = useQueryClient()
  const toast = useToast()
  return useMutation({
    mutationFn: (body: OrderEventIn) =>
      unwrap(api.POST('/api/orders/{order_id}/events', { params: { path: { order_id: orderId } }, body })),
    onSuccess: (order) => {
      qc.setQueryData(orderKeys.detail(order.id), order)
      // next_call_at des cartes Kanban
      void qc.invalidateQueries({ queryKey: orderKeys.boards })
      void qc.invalidateQueries({ queryKey: ['orders', 'list'] })
    },
    onError: (err) => toast.show(errorMessage(err), 'error'),
  })
}

export function useCreateOrder() {
  const invalidate = useInvalidateOrders()
  return useMutation({
    mutationFn: (body: OrderCreate) => unwrap(api.POST('/api/orders', { body })),
    onSuccess: invalidate,
  })
}

export function useUpdateOrder(orderId: number) {
  const qc = useQueryClient()
  const invalidate = useInvalidateOrders()
  return useMutation({
    mutationFn: (body: OrderUpdate) =>
      unwrap(api.PATCH('/api/orders/{order_id}', { params: { path: { order_id: orderId } }, body })),
    onSuccess: (order) => {
      qc.setQueryData(orderKeys.detail(order.id), order)
      invalidate()
    },
  })
}

export type ExportFilters = Omit<ListParams, 'page' | 'mine'> & { seller_id?: number }

/** « Exporter » : CSV (séparateur ;) téléchargé avec le jeton, nom de fichier depuis Content-Disposition. */
export function exportOrders(f: ExportFilters): Promise<void> {
  return downloadFile(
    api.GET('/api/orders/export', {
      params: {
        query: {
          q: f.q || undefined,
          status: f.status?.length ? f.status : undefined,
          source: f.source,
          date_from: f.date_from || undefined,
          date_to: f.date_to || undefined,
          seller_id: f.seller_id,
        },
      },
      parseAs: 'blob',
    }),
    'commandes.csv',
  )
}
