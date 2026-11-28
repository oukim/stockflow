import { History, ListChecks, ShieldCheck, Trophy, UserPlus, UsersRound, Wallet } from 'lucide-react'
import { useState } from 'react'
import { errorMessage } from '../../api/errors'
import { useMoney } from '../../api/reference'
import type { User } from '../../api/types'
import { formatNumber, formatShortDate, initials, TIME_ZONE } from '../../lib/format'
import { useUrlState } from '../../lib/useUrlState'
import { Alert } from '../../ui/Alert'
import { ErrorState } from '../../ui/ErrorState'
import { Button } from '../../ui/Button'
import controls from '../../ui/controls.module.css'
import { Spinner } from '../../ui/FullPage'
import { Avatar } from '../../ui/Logo'
import { useToast } from '../../ui/Toast'
import { EmptyState } from '../../ui/EmptyState'
import { useActivity, useTeamStats, useUsers, type Activity, type SellerCreated, type TeamPeriod } from './api'
import { AddSellerModal, RightsModal, TempPasswordModal } from './TeamDialogs'
import styles from './team.module.css'

const PERIODS: { value: TeamPeriod; label: string; sub: string; suffix: string }[] = [
  { value: 'month', label: 'Ce mois', sub: 'Performance du mois en cours', suffix: 'ce mois' },
  { value: '7d', label: '7 jours', sub: 'Performance des 7 derniers jours', suffix: '7 j' },
  { value: '30d', label: '30 jours', sub: 'Performance des 30 derniers jours', suffix: '30 j' },
  { value: 'all', label: 'Tout', sub: 'Performance depuis le début', suffix: 'tout' },
]

type Dialog =
  | { kind: 'add' }
  | { kind: 'rights'; user: User }
  | { kind: 'password'; result: SellerCreated; reason: 'created' | 'reset' }
  | null

/** Info-bulle : partage du taux de confirmation (règle de l'API, GET /stats/team). */
const SHARED_HINT = "Commande confirmée ou annulée par un autre vendeur : elle compte pour moitié à chacun."

/** Écran Équipe (gérant) : GET /stats/team, croisé avec GET /users, et journal GET /activity. */
export function TeamPage() {
  const money = useMoney()
  const toast = useToast()
  const [params, update] = useUrlState()
  const period = PERIODS.find((p) => p.value === params.get('periode')) ?? PERIODS[0]!
  const team = useTeamStats(period.value)
  const users = useUsers()
  const [dialog, setDialog] = useState<Dialog>(null)

  const t = team.data
  const byId = new Map((users.data ?? []).map((u) => [u.id, u]))

  const onCreated = (res: SellerCreated) => {
    if (res.sms_sent) {
      toast.show(`Compte de ${res.user.full_name} créé : identifiants envoyés par SMS.`, 'success')
      setDialog(null)
    } else {
      setDialog({ kind: 'password', result: res, reason: 'created' })
    }
  }

  const onPasswordReset = (res: SellerCreated) => {
    if (res.sms_sent) {
      toast.show(`Nouveau mot de passe envoyé par SMS à ${res.user.full_name}.`, 'success')
      setDialog(null)
    } else {
      setDialog({ kind: 'password', result: res, reason: 'reset' })
    }
  }

  return (
    <div className={styles.page}>
      {team.isError && !t ? (
        <ErrorState error={team.error} onRetry={() => void team.refetch()} />
      ) : (
        <div className={styles.kpis} aria-busy={!t}>
          {t &&
            [
              { label: 'Vendeurs actifs', value: `${t.active_sellers} / ${t.total_sellers}`, icon: UsersRound },
              { label: `Commandes traitées (${period.suffix})`, value: formatNumber(t.processed_orders), icon: ListChecks },
              { label: "CA généré par l'équipe", value: money(t.team_revenue), icon: Wallet },
              { label: 'Meilleur taux de confirmation', value: t.best_confirmation_rate === null ? '—' : `${formatNumber(t.best_confirmation_rate)} %`, icon: Trophy },
            ].map((k) => (
              <div key={k.label} className={styles.kpi} data-testid="team-kpi">
                <div className={controls.kpiHead}>
                  <span className={styles.kpiLabel}>{k.label}</span>
                  <span className={controls.kpiIcon}><k.icon /></span>
                </div>
                <span className={styles.kpiValue}>{k.value}</span>
              </div>
            ))}
        </div>
      )}

      <section className={styles.card} aria-labelledby="sellers-title">
        <div className={styles.cardHead}>
          <div className={styles.titles}>
            <h2 id="sellers-title" className={`${styles.title} ${controls.iconTitle}`}><UsersRound />Vendeurs</h2>
            <span className={styles.sub}>{period.sub}</span>
          </div>
          <div className={styles.headTools}>
            <div className={styles.chips} role="group" aria-label="Période">
              {PERIODS.map((p) => (
                <button key={p.value} type="button" className={controls.chip} aria-pressed={p.value === period.value} onClick={() => update({ periode: p.value === 'month' ? null : p.value })}>
                  {p.label}
                </button>
              ))}
            </div>
            <Button onClick={() => setDialog({ kind: 'add' })}><UserPlus /> Ajouter un vendeur</Button>
          </div>
        </div>

        {!t ? (
          team.isError ? null : <div className={styles.empty}><Spinner /></div>
        ) : (
          <div className={styles.scroll} role="table" aria-label="Vendeurs" data-card-table>
            <div className={`${styles.row} ${styles.head}`} role="row" data-head>
              <span role="columnheader">Vendeur</span>
              <span role="columnheader">Accès</span>
              <span role="columnheader" className={styles.right}>Cmd.</span>
              <span role="columnheader" className={styles.right} title={SHARED_HINT}>Confirmées</span>
              <span role="columnheader" className={styles.right}>CA généré</span>
              <span role="columnheader" className={styles.right} title={SHARED_HINT}>Taux conf.</span>
              <span role="columnheader" className={styles.right}>Actions</span>
            </div>
            {t.sellers.map((s) => {
              const user = byId.get(s.user_id)
              return (
                <div key={s.user_id} className={styles.row} role="row" data-seller={s.username}>
                  <span className={styles.seller} role="cell" data-span="full">
                    <Avatar initials={initials(s.full_name)} />
                    <span className={styles.sellerText}>
                      <span className={styles.name}>{s.full_name}</span>
                      <span className={styles.username} title={user?.last_login_at ? `Dernière connexion : ${formatShortDate(user.last_login_at)}` : 'Jamais connecté'}>
                        {s.username}
                      </span>
                    </span>
                  </span>
                  <span role="cell" data-label="Accès">
                    <span className={`${styles.pill} ${s.status === 'active' ? styles.active : styles.suspended}`}>
                      {s.status === 'active' ? 'Actif' : 'Suspendu'}
                    </span>
                  </span>
                  <span className={styles.num} role="cell" data-label="Commandes">{formatNumber(s.orders)}</span>
                  <span className={styles.num} role="cell" data-label="Confirmées" title={SHARED_HINT}>{formatNumber(s.confirmed)}</span>
                  <span className={styles.num} role="cell" data-label="CA généré">{formatNumber(s.revenue, 0)}</span>
                  <span className={`${styles.num} ${styles.rate}`} role="cell" data-label="Taux conf." title={SHARED_HINT}>{s.confirmation_rate === null ? '—' : `${formatNumber(s.confirmation_rate)} %`}</span>
                  <span className={styles.actions} role="cell" data-span="full">
                    <button
                      type="button"
                      className={styles.small}
                      disabled={!user}
                      onClick={() => user && setDialog({ kind: 'rights', user })}
                      aria-label={`Droits de ${s.full_name}`}
                    >
                      <ShieldCheck /> Droits
                    </button>
                  </span>
                </div>
              )
            })}
            {t.sellers.length === 0 && <EmptyState icon={UsersRound}>Aucun vendeur pour l'instant. Ajoutez le premier compte vendeur.</EmptyState>}
          </div>
        )}
        {users.isError && <div className={styles.empty}><ErrorState error={users.error} onRetry={() => void users.refetch()} /></div>}
      </section>

      <ActivityLog />

      {dialog?.kind === 'add' && <AddSellerModal onClose={() => setDialog(null)} onCreated={onCreated} />}
      {dialog?.kind === 'rights' && (
        <RightsModal
          user={dialog.user}
          onClose={() => setDialog(null)}
          onPasswordReset={onPasswordReset}
        />
      )}
      {dialog?.kind === 'password' && <TempPasswordModal result={dialog.result} reason={dialog.reason} onClose={() => setDialog(null)} />}
    </div>
  )
}

// ------------------------------------------------------------------ journal

function dotClass(action: string): string {
  if (action === 'order.confirmed' || action === 'order.created') return styles.dotAccent!
  if (action === 'order.delivered') return styles.dotGreen!
  if (action.startsWith('stock.') || action === 'order.pending') return styles.dotAmber!
  if (action === 'order.cancelled' || action === 'order.returned' || action === 'product.deleted' || action === 'user.suspended') return styles.dotRed!
  return ''
}

function dayKey(d: Date) {
  return d.toLocaleDateString('en-CA', { timeZone: TIME_ZONE })
}

/** « 10:42 » aujourd'hui, « hier, 17:12 », sinon « 12 sept., 10:42 » (maquette). */
function activityTime(iso: string): string {
  const d = new Date(iso)
  const time = d.toLocaleTimeString('fr-FR', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' })
  const now = new Date()
  if (dayKey(d) === dayKey(now)) return time
  if (dayKey(d) === dayKey(new Date(now.getTime() - 86_400_000))) return `hier, ${time}`
  return `${formatShortDate(iso)}, ${time}`
}

function ActivityLog() {
  const log = useActivity()
  const items: Activity[] = log.data?.pages.flat() ?? []
  return (
    <section className={`${styles.card} ${styles.log}`} aria-labelledby="log-title">
      <h2 id="log-title" className={`${styles.logTitle} ${controls.iconTitle}`}><History />Journal d'activité</h2>
      {log.isError && !log.data ? (
        <ErrorState error={log.error} onRetry={() => void log.refetch()} />
      ) : !log.data ? (
        <div className={styles.empty}><Spinner /></div>
      ) : items.length === 0 ? (
        <p className={styles.note}>Aucune activité enregistrée.</p>
      ) : (
        <>
          <ul className={styles.logList}>
            {items.map((a) => (
              <li key={a.id} className={styles.logItem} data-activity={a.id}>
                <span className={`${styles.dot} ${dotClass(a.action)}`} aria-hidden="true" />
                <span className={styles.logText}>
                  <span className={styles.logMessage}>{a.message}</span>
                  <span className={styles.logWho}>{a.user_name ?? 'Système'}</span>
                </span>
                <time className={styles.logTime} dateTime={a.created_at}>{activityTime(a.created_at)}</time>
              </li>
            ))}
          </ul>
          {log.hasNextPage && (
            <div className={styles.logMore}>
              <Button variant="secondary" onClick={() => void log.fetchNextPage()} disabled={log.isFetchingNextPage}>
                {log.isFetchingNextPage ? 'Chargement…' : 'Charger la suite'}
              </Button>
            </div>
          )}
          {log.isFetchNextPageError && <Alert>{errorMessage(log.error)}</Alert>}
        </>
      )}
    </section>
  )
}
