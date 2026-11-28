import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api, unwrap } from '../../api/client'

export type SalesPeriod = '7d' | '30d' | 'month' | 'all'

export const SALES_PAGE_SIZE = 50

/** KPI de l'écran Ventes : GET /sales/summary?period=. */
export function useSalesSummary(period: SalesPeriod) {
  return useQuery({
    queryKey: ['sales', 'summary', period],
    queryFn: () => unwrap(api.GET('/api/sales/summary', { params: { query: { period } } })),
    placeholderData: keepPreviousData,
  })
}

/** Lignes vendues (commandes livrées) : GET /sales?period=&page=. */
export function useSales(period: SalesPeriod, page: number) {
  return useQuery({
    queryKey: ['sales', 'list', period, page],
    queryFn: () => unwrap(api.GET('/api/sales', { params: { query: { period, page, page_size: SALES_PAGE_SIZE } } })),
    placeholderData: keepPreviousData,
  })
}
