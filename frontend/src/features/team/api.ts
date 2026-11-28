import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap } from '../../api/client'
import type { components } from '../../api/schema'

type Schemas = components['schemas']
export type TeamPeriod = Schemas['TeamStats']['period']
export type SellerStats = Schemas['SellerStats']
export type SellerCreate = Schemas['SellerCreate']
export type SellerUpdate = Schemas['SellerUpdate']
export type SellerCreated = Schemas['SellerCreated']
export type Activity = Schemas['ActivityOut']

export const ACTIVITY_PAGE = 30

/** Performance des vendeurs : GET /stats/team?period=. */
export function useTeamStats(period: TeamPeriod) {
  return useQuery({
    queryKey: ['stats', 'team', period],
    queryFn: () => unwrap(api.GET('/api/stats/team', { params: { query: { period } } })),
    placeholderData: keepPreviousData,
  })
}

/** Comptes (droits, statut, dernière connexion) : GET /users, croisé avec les statistiques. */
export function useUsers() {
  return useQuery({ queryKey: ['users'], queryFn: () => unwrap(api.GET('/api/users')) })
}

/** Journal d'activité : GET /activity?limit=30, suite avec before_id=<dernier id>. */
export function useActivity() {
  return useInfiniteQuery({
    queryKey: ['activity'],
    queryFn: ({ pageParam }) =>
      unwrap(api.GET('/api/activity', { params: { query: { limit: ACTIVITY_PAGE, before_id: pageParam ?? undefined } } })),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => (last.length === ACTIVITY_PAGE ? last[last.length - 1]!.id : undefined),
    refetchInterval: 60_000,
  })
}

function useInvalidateTeam() {
  const qc = useQueryClient()
  return () => {
    for (const key of [['users'], ['stats', 'team'], ['activity']]) void qc.invalidateQueries({ queryKey: key })
  }
}

export function useCreateSeller() {
  const invalidate = useInvalidateTeam()
  return useMutation({
    mutationFn: (body: SellerCreate) => unwrap(api.POST('/api/users', { body })),
    onSuccess: invalidate,
  })
}

export function useUpdateSeller(id: number) {
  const invalidate = useInvalidateTeam()
  return useMutation({
    mutationFn: (body: SellerUpdate) => unwrap(api.PATCH('/api/users/{user_id}', { params: { path: { user_id: id } }, body })),
    onSuccess: invalidate,
  })
}

export function useResetPassword(id: number) {
  const invalidate = useInvalidateTeam()
  return useMutation({
    mutationFn: () => unwrap(api.POST('/api/users/{user_id}/reset-password', { params: { path: { user_id: id } } })),
    onSuccess: invalidate,
  })
}
