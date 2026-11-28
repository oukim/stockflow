import { ChevronLeft, ChevronRight, PackageCheck, Receipt, ShoppingBasket, TrendingUp, Wallet } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useMoney } from '../../api/reference'
import type { OrderSource } from '../../api/types'
import { useUser } from '../../auth/AuthProvider'
import { formatNumber, formatShortDate, initials } from '../../lib/format'
import { useUrlState } from '../../lib/useUrlState'
import { ErrorState } from '../../ui/ErrorState'
import { Button } from '../../ui/Button'
import controls from '../../ui/controls.module.css'
import { EmptyState } from '../../ui/EmptyState'
import { Spinner } from '../../ui/FullPage'
import { SourceIcon } from '../../ui/icons'
import { SALES_PAGE_SIZE, useSales, useSalesSummary, type SalesPeriod } from './api'
import styles from './sales.module.css'

const PERIODS: { value: SalesPeriod; label: string; suffix: string }[] = [
  { value: '7d', label: '7 jours', suffix: '7 j' },
  { value: '30d', label: '30 jours', suffix: '30 j' },
  { value: 'month', label: 'Ce mois', suffix: 'ce mois' },
  { value: 'all', label: 'Tout', suffix: 'tout' },
]

/** Écran Ventes : KPI (GET /sales/summary) et historique des lignes livrées (GET /sales). */
export function SalesPage() {
  const navigate = useNavigate()
  const money = useMoney()
  // Tous les comptes voient les ventes de toute l'équipe, avec la colonne « Vendeur ».
  // Colonne « Marge » : gérant uniquement (l'API la renvoie à null pour un vendeur).
  const showMargin = useUser().role === 'manager'
  const rowClass = [styles.row, styles.withSeller, !showMargin && styles.noMargin].filter(Boolean).join(' ')
  const [params, update] = useUrlState()
  const period = PERIODS.find((p) => p.value === params.get('periode')) ?? PERIODS[1]!
  const page = Math.max(1, Number(params.get('page')) || 1)

  const summary = useSalesSummary(period.value)
  const sales = useSales(period.value, page)
  const s = summary.data
  const data = sales.data

  const kpis = s
    ? [
        { label: `Ventes livrées (${period.suffix})`, value: formatNumber(s.delivered_orders), icon: PackageCheck },
        // Chiffre d'affaires, panier moyen et marge : seulement si l'API les renvoie (gérant).
        ...(s.revenue !== null ? [{ label: `Chiffre d'affaires (${period.suffix})`, value: money(s.revenue), icon: Wallet }] : []),
        ...(s.average_basket !== null ? [{ label: 'Panier moyen', value: money(s.average_basket), icon: ShoppingBasket }] : []),
        ...(s.margin !== null ? [{ label: `Marge (${period.suffix})`, value: money(s.margin), icon: TrendingUp, margin: true }] : []),
      ]
    : []

  const last = data ? Math.max(1, Math.ceil(data.total / SALES_PAGE_SIZE)) : 1

  return (
    <div className={styles.page}>
      {summary.isError && !s ? (
        <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />
      ) : (
        <div className={styles.kpis} aria-busy={!s}>
          {kpis.map((k) => (
            <div key={k.label} className={styles.kpi} data-testid="sales-kpi">
              <div className={controls.kpiHead}>
                <span className={styles.kpiLabel}>{k.label}</span>
                <span className={controls.kpiIcon}><k.icon /></span>
              </div>
              <span className={`${styles.kpiValue} ${'margin' in k ? styles.kpiMargin : ''}`}>{k.value}</span>
            </div>
          ))}
        </div>
      )}

      <section className={styles.card} aria-label="Historique des ventes">
        <div className={styles.cardHead}>
          <div className={styles.titles}>
            <h2 className={`${styles.title} ${controls.iconTitle}`}><Receipt />Historique des ventes</h2>
            {s?.date_from && <span className={styles.since}>Commandes livrées depuis le {formatShortDate(`${s.date_from}T12:00:00Z`)}</span>}
          </div>
          <div className={styles.chips} role="group" aria-label="Période">
            {PERIODS.map((p) => (
              <button
                key={p.value}
                type="button"
                className={controls.chip}
                aria-pressed={p.value === period.value}
                onClick={() => update({ periode: p.value === '30d' ? null : p.value })}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {sales.isError && !data ? (
          <div className={styles.empty}><ErrorState error={sales.error} onRetry={() => void sales.refetch()} /></div>
        ) : !data ? (
          <div className={styles.loading}><Spinner /></div>
        ) : (
          <div className={styles.scroll} role="table" aria-label="Ventes" data-card-table>
            <div className={`${rowClass} ${styles.head}`} role="row" data-head>
              <span role="columnheader">Date</span>
              <span role="columnheader">Réf.</span>
              <span role="columnheader">Client</span>
              <span role="columnheader">Produit</span>
              <span role="columnheader">Vendeur</span>
              <span role="columnheader" className={styles.right}>Qté</span>
              <span role="columnheader" className={styles.right}>Montant</span>
              {showMargin && <span role="columnheader" className={styles.right}>Marge</span>}
              <span role="columnheader">Canal</span>
            </div>
            {data.items.map((r, i) => (
              <div key={`${r.order_id}-${r.product_id}-${r.size}-${r.color}-${i}`} className={rowClass} role="row" data-testid="sale-row">
                <span className={styles.date} role="cell" data-label="Date">{formatShortDate(r.date)}</span>
                <span role="cell" data-label="Réf.">
                  <button type="button" className={styles.ref} onClick={() => navigate(`/commandes?commande=${r.order_id}`)} title="Ouvrir la commande">
                    {r.order_ref}
                  </button>
                </span>
                <span className={styles.client} role="cell" title={r.customer_name} data-label="Client" data-span="full">{r.customer_name}</span>
                <span className={styles.product} role="cell" data-first data-span="full">
                  <span className={styles.productName}>{r.product_name}</span>
                  <span className={styles.variant}>{r.size} · {r.color}</span>
                </span>
                <span className={styles.seller} role="cell" data-label="Vendeur" data-testid="sale-seller" title={r.seller_name ?? 'Sans vendeur'}>
                  <span className={styles.sellerInitials} aria-hidden="true">{r.seller_name ? initials(r.seller_name) : '–'}</span>
                  <span className={styles.sellerName}>{r.seller_name ?? 'Sans vendeur'}</span>
                </span>
                <span className={styles.num} role="cell" data-label="Qté">{r.quantity}</span>
                <span className={styles.amount} role="cell" data-label="Montant">{formatNumber(r.amount)}</span>
                {showMargin && (
                  <span className={styles.margin} role="cell" data-label="Marge">{r.margin === null ? '—' : `+${formatNumber(r.margin)}`}</span>
                )}
                <span className={styles.channel} role="cell" data-label="Canal">
                  <SourceIcon source={r.source as OrderSource} />
                  {r.source_label}
                </span>
              </div>
            ))}
            {data.items.length === 0 && <EmptyState icon={Receipt}>Aucune vente livrée sur cette période.</EmptyState>}
          </div>
        )}

        {data && data.total > SALES_PAGE_SIZE && (
          <div className={styles.pager}>
            <span>
              {(data.page - 1) * SALES_PAGE_SIZE + 1}–{Math.min(data.page * SALES_PAGE_SIZE, data.total)} sur {data.total} lignes
            </span>
            <div className={styles.pagerButtons}>
              <Button variant="secondary" disabled={page <= 1} onClick={() => update({ page: page > 2 ? String(page - 1) : null })}><ChevronLeft /> Précédent</Button>
              <Button variant="secondary" disabled={page >= last} onClick={() => update({ page: String(page + 1) })}>Suivant <ChevronRight /></Button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
