import { useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'
import { formatMoney } from '../lib/format'
import { api, unwrap } from './client'
import type { Meta, OrderSource, OrderStatus } from './types'

/** Référentiels (statuts, transitions, sources, tailles, couleurs) : GET /meta. */
export function useMeta() {
  return useQuery({
    queryKey: ['meta'],
    queryFn: async () => (await unwrap(api.GET('/api/meta'))) as Meta,
    staleTime: Infinity,
  })
}

/** Réglages boutique (devise, frais de livraison par défaut) : GET /settings. */
export function useSettings() {
  return useQuery({
    queryKey: ['settings'],
    queryFn: () => unwrap(api.GET('/api/settings')),
    staleTime: 10 * 60_000,
  })
}

/** Formate un montant avec la devise de la boutique. */
export function useMoney() {
  const currency = useSettings().data?.currency ?? ''
  return useCallback((amount: number) => formatMoney(amount, currency).trim(), [currency])
}

export function statusLabel(meta: Meta | undefined, status: OrderStatus): string {
  return meta?.order_statuses.find((s) => s.value === status)?.label ?? status
}

export function sourceLabel(meta: Meta | undefined, source: OrderSource): string {
  return meta?.order_sources.find((s) => s.value === source)?.label ?? source
}

/** Transitions autorisées depuis un statut (glisser-déposer Kanban). */
export function transitionsFrom(meta: Meta | undefined, status: OrderStatus): OrderStatus[] {
  return meta?.order_statuses.find((s) => s.value === status)?.transitions ?? []
}
