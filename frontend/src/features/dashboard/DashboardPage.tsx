import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowDownRight, ArrowRight, ArrowUpRight, ChartColumn, CircleCheck, Hourglass, PackageCheck, TrendingUp, TriangleAlert, Trophy, Wallet, type LucideIcon } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { api, unwrap } from '../../api/client'
import { useMoney, useSettings } from '../../api/reference'
import type { components } from '../../api/schema'
import { usePageMeta } from '../../layout/pageMeta'
import { comparedToLabel, formatNumber, initials, monthLabel, relativeAge } from '../../lib/format'
import { ErrorState } from '../../ui/ErrorState'
import { Spinner } from '../../ui/FullPage'
import { Avatar } from '../../ui/Logo'
import { StockPill } from '../../ui/Pill'
import { CustomersSection } from './CustomersSection'
import styles from './dashboard.module.css'
import { useDashboardMonth } from './month'

type Dashboard = components['schemas']['Dashboard']
type Kpi = components['schemas']['Kpi']

function useDashboard(month: string) {
  return useQuery({
    queryKey: ['stats', 'dashboard', month],
    queryFn: () => unwrap(api.GET('/api/stats/dashboard', { params: { query: { month } } })),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  })
}

/** Dashboard du gérant : GET /stats/dashboard?month=AAAA-MM (mois choisi dans la pastille du header). */
export function DashboardPage() {
  const month = useDashboardMonth()
  const dash = useDashboard(month)
  usePageMeta({ subtitle: `Vue d'ensemble de ${monthLabel(month, { capital: false })}` })

  if (dash.isError && !dash.data) {
    return <ErrorState error={dash.error} onRetry={() => void dash.refetch()} />
  }
  if (!dash.data) return <div className={styles.loading}><Spinner /></div>
  return <DashboardView d={dash.data} month={month} />
}

// ------------------------------------------------------------------ KPI

const MINUS = '−'

/** Icône de chaque KPI du dashboard (clé renvoyée par l'API). */
const KPI_ICONS: Record<string, LucideIcon> = {
  revenue: Wallet,
  margin: TrendingUp,
  delivered: PackageCheck,
  confirmation_rate: CircleCheck,
}

/** Variation : « +2,5 % », « −3,3 pts », ou « — » quand le mois de comparaison est à 0. */
function Delta({ kpi }: { kpi: Kpi }) {
  const v = kpi.delta_pct ?? kpi.delta_points ?? null
  if (v === null || v === undefined) return <span className={`${styles.delta} ${styles.flat}`} title="Pas de base de comparaison">—</span>
  const unit = kpi.delta_pct != null ? ' %' : ' pts'
  const tone = v > 0 ? styles.up : v < 0 ? styles.down : styles.flat
  const sign = v > 0 ? '+' : v < 0 ? MINUS : ''
  const Arrow = v > 0 ? ArrowUpRight : v < 0 ? ArrowDownRight : null
  return <span className={`${styles.delta} ${tone}`}>{Arrow && <Arrow />}{sign}{formatNumber(Math.abs(v))}{unit}</span>
}

function kpiValue(k: Kpi): string {
  if (k.unit === 'percent') return `${formatNumber(k.value)} %`
  return formatNumber(k.value, 0)
}

// ------------------------------------------------------------------ vue

function DashboardView({ d, month }: { d: Dashboard; month: string }) {
  const navigate = useNavigate()
  const money = useMoney()
  const currency = useSettings().data?.currency ?? ''
  const vs = `vs ${comparedToLabel(d.compared_to)}`

  // Graphique : hauteurs relatives au plus haut revenu des 6 mois (maquette : montants en milliers).
  const showMargin = d.monthly.some((m) => m.margin !== null)
  const max = Math.max(1, ...d.monthly.map((m) => Math.max(m.revenue, m.margin ?? 0)))
  const h = (v: number) => `${Math.round((v / max) * 160)}px`
  const k = (v: number) => `${formatNumber(Math.round(v / 1000), 0)}k`

  const c = d.confirmation
  const pct = (n: number) => (c.processed ? `${(n / c.processed) * 100}%` : '0%')
  const topMax = Math.max(1, ...d.top_products.map((t) => t.quantity))
  const monthName = monthLabel(month, { year: false, capital: false })

  return (
    <div className={styles.page}>
      <div className={styles.kpis}>
        {d.kpis.map((kpi) => {
          const Icon = KPI_ICONS[kpi.key] ?? ChartColumn
          return (
          <div key={kpi.key} className={styles.kpi} data-kpi={kpi.key}>
            <div className={styles.kpiHead}>
              <span className={styles.kpiLabel}>{kpi.label}{kpi.unit === 'money' && currency ? ` (${currency})` : ''}</span>
              <span className={styles.kpiIcon}><Icon /></span>
            </div>
            <span className={styles.kpiValue}>{kpiValue(kpi)}</span>
            <div className={styles.kpiFoot}>
              <Delta kpi={kpi} />
              <span className={styles.vs} title={`Période de référence : du ${d.compared_to.from} au ${d.compared_to.to}`}>{vs}</span>
            </div>
          </div>
          )
        })}
      </div>

      <div className={styles.row1}>
        <section className={`${styles.card} ${styles.wide}`} aria-labelledby="chart-title">
          <div className={styles.chartHead}>
            <div>
              <h2 id="chart-title" className={`${styles.h2} ${styles.chartTitle}`}><ChartColumn />Revenu et marge par mois</h2>
              <p className={styles.sub}>Commandes livrées uniquement · en milliers de {currency}</p>
            </div>
            <div className={styles.legend} aria-hidden="true">
              <span className={styles.legendItem}><span className={`${styles.swatch} ${styles.revenue}`} />Revenu</span>
              {showMargin && <span className={styles.legendItem}><span className={`${styles.swatch} ${styles.marginBar}`} />Marge</span>}
            </div>
          </div>
          <div className={styles.bars} role="list">
            {d.monthly.map((m) => (
              <div
                key={m.month}
                className={styles.barCol}
                role="listitem"
                aria-label={`${monthLabel(m.month)} : revenu ${money(m.revenue)}${m.margin !== null ? `, marge ${money(m.margin)}` : ''}, ${m.delivered} commandes livrées`}
                title={`${m.label} — revenu ${money(m.revenue)}${m.margin !== null ? ` · marge ${money(m.margin)}` : ''} · ${m.delivered} livrées`}
                data-month={m.month}
              >
                <span className={styles.barValue} aria-hidden="true">{k(m.revenue)}</span>
                <div className={styles.barPair} aria-hidden="true">
                  <div className={`${styles.bar} ${styles.revenue}`} style={{ height: h(m.revenue) }} />
                  {m.margin !== null && <div className={`${styles.bar} ${styles.marginBar}`} style={{ height: h(m.margin) }} />}
                </div>
              </div>
            ))}
          </div>
          <div className={styles.months} aria-hidden="true">
            {d.monthly.map((m) => (
              <span key={m.month} className={`${styles.monthLabel} ${m.month === month ? styles.monthCurrent : ''}`}>{m.label}</span>
            ))}
          </div>
        </section>

        <section className={`${styles.card} ${styles.stack}`} aria-labelledby="conf-title">
          <h2 id="conf-title" className={styles.h2}><CircleCheck />Taux de confirmation</h2>
          <div className={styles.rateRow}>
            <span className={styles.rate}>{formatNumber(c.rate)} %</span>
            <span className={styles.sub}>sur {formatNumber(c.processed)} commande{c.processed > 1 ? 's' : ''} traitée{c.processed > 1 ? 's' : ''}</span>
          </div>
          <div className={styles.split} role="img" aria-label={`${c.confirmed} confirmées, ${c.cancelled} annulées`}>
            <div className={styles.revenue} style={{ width: pct(c.confirmed) }} />
            <div className={styles.marginBar} style={{ width: pct(c.cancelled) }} />
          </div>
          <div className={styles.splitLegend}>
            <span className={styles.legendItem}><span className={`${styles.swatch} ${styles.revenue}`} />{formatNumber(c.confirmed)} confirmées</span>
            <span className={styles.legendItem}><span className={`${styles.swatch} ${styles.marginBar}`} />{formatNumber(c.cancelled)} annulées</span>
          </div>
          <p className={styles.note}>
            Commandes reçues en {monthName} et déjà traitées : confirmées (y compris livrées ou retournées) ou annulées.
            Les commandes en attente ne comptent pas.
          </p>
        </section>

      </div>

      <div className={styles.row2}>
        <section className={styles.card} aria-labelledby="alerts-title">
          <div className={styles.cardHead}>
            <h2 id="alerts-title" className={styles.h2}><TriangleAlert />Alertes stock</h2>
            <span className={styles.countPill}>{d.low_stock.length}</span>
          </div>
          <div className={styles.list}>
            {d.low_stock.map((a) => (
              <button key={a.product_id} type="button" className={styles.alert} onClick={() => navigate(`/produits/${a.product_id}`)}>
                <span className={styles.alertText}>
                  <span className={styles.alertName}>{a.name}</span>
                  <span className={styles.sub}>{a.category ?? 'Sans catégorie'}</span>
                </span>
                <StockPill status={a.status} stock={a.total_stock} />
              </button>
            ))}
            {d.low_stock.length === 0 && <span className={styles.empty}>Aucun produit sous le seuil d'alerte.</span>}
          </div>
        </section>
        <section className={styles.card} aria-labelledby="top-title">
          <h2 id="top-title" className={styles.h2} style={{ marginBottom: 16 }}><Trophy />Top produits vendus — {monthName}</h2>
          <div className={styles.top}>
            {d.top_products.map((t) => (
              <div key={t.rank} className={styles.topRow}>
                <span className={styles.rank}>{t.rank}</span>
                <div className={styles.topMain}>
                  <div className={styles.topLine}>
                    <span className={styles.topName}>{t.name}</span>
                    <span className={styles.topQty}>{formatNumber(t.quantity)} vendus</span>
                  </div>
                  <div className={styles.track}>
                    <div className={styles.fill} style={{ width: `${(t.quantity / topMax) * 100}%` }} />
                  </div>
                </div>
                <span className={styles.topRevenue}>{money(t.revenue)}</span>
              </div>
            ))}
            {d.top_products.length === 0 && <span className={styles.empty}>Aucune vente livrée en {monthName}.</span>}
          </div>
        </section>

        <section className={styles.card} aria-labelledby="pending-title">
          <div className={styles.cardHead}>
            <h2 id="pending-title" className={styles.h2}>
              <Hourglass />
              À confirmer aujourd'hui {d.pending_count > 0 && <span className={styles.countPill}>{d.pending_count}</span>}
            </h2>
            <button type="button" className={styles.link} onClick={() => navigate('/commandes')}>Voir tout <ArrowRight /></button>
          </div>
          <div className={styles.pending}>
            {d.pending_orders.map((o) => (
              <button key={o.id} type="button" className={styles.pendingRow} onClick={() => navigate(`/commandes?commande=${o.id}`)} data-order-id={o.id}>
                <Avatar initials={initials(o.customer_name)} />
                <span className={styles.pendingText}>
                  <span className={styles.pendingName}>{o.customer_name}</span>
                  <span className={styles.pendingMeta}>{o.city} · {o.items_summary} · {relativeAge(o.created_at)}</span>
                </span>
                <span className={styles.pendingTotal}>{money(o.total)}</span>
              </button>
            ))}
            {d.pending_orders.length === 0 && <span className={styles.empty}>Aucune commande en attente de confirmation.</span>}
          </div>
        </section>
      </div>

      <CustomersSection c={d.customers} monthName={monthName} />
    </div>
  )
}
