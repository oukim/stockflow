import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api, unwrap } from '../../api/client'
import type { components } from '../../api/schema'

type Schemas = components['schemas']
export type CustomerRow = Schemas['CustomerRow']
export type Segment = CustomerRow['segment']
export type CustomerPeriod = '7d' | '30d' | '90d' | 'all'
export type CustomerSort = '-revenue' | '-orders' | '-last_order' | 'name'

export type CustomerParams = {
  q?: string
  city?: string
  segment?: Segment
  period: CustomerPeriod
  sort: CustomerSort
  page: number
}

export const CUSTOMERS_PAGE_SIZE = 50

/** Clients agrégés depuis les commandes : GET /customers (gérant). */
export function useCustomers(p: CustomerParams) {
  return useQuery({
    queryKey: ['customers', 'list', p],
    queryFn: () =>
      unwrap(
        api.GET('/api/customers', {
          params: {
            query: {
              q: p.q || undefined,
              city: p.city || undefined,
              segment: p.segment,
              period: p.period,
              sort: p.sort,
              page: p.page,
              page_size: CUSTOMERS_PAGE_SIZE,
            },
          },
        }),
      ),
    placeholderData: keepPreviousData,
  })
}

/** Villes pour le filtre : GET /customers/cities. */
export function useCustomerCities() {
  return useQuery({
    queryKey: ['customers', 'cities'],
    queryFn: () => unwrap(api.GET('/api/customers/cities')),
    staleTime: 5 * 60_000,
  })
}
