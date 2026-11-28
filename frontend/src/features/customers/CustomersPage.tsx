import { ChevronLeft, ChevronRight, Phone, Search, SearchX } from 'lucide-react'
import { useMoney } from '../../api/reference'
import { usePageSubtitle } from '../../layout/pageMeta'
import { formatNumber, formatShortDate, initials } from '../../lib/format'
import { useUrlSearch, useUrlState } from '../../lib/useUrlState'
import { Button } from '../../ui/Button'
import controls from '../../ui/controls.module.css'
import { ErrorState } from '../../ui/ErrorState'
import { Spinner } from '../../ui/FullPage'
import { Avatar } from '../../ui/Logo'
import { EmptyState } from '../../ui/EmptyState'
import {
  CUSTOMERS_PAGE_SIZE,
  useCustomerCities,
  useCustomers,
  type CustomerPeriod,
  type CustomerSort,
  type Segment,
} from './api'
import styles from './customers.module.css'

const SEGMENTS: { value: Segment; label: string }[] = [
  { value: 'new', label: 'Nouveaux' },
  { value: 'returning', label: 'Fidèles' },
  { value: 'no_delivery', label: 'Sans livraison' },
]
const SEGMENT_LABEL: Record<Segment, string> = { new: 'Nouveau', returning: 'Fidèle', no_delivery: 'Sans livraison' }
const PERIODS: { value: CustomerPeriod; label: string }[] = [
  { value: 'all', label: 'Toute période' },
  { value: '7d', label: 'Commandé ces 7 derniers jours' },
  { value: '30d', label: 'Commandé ces 30 derniers jours' },
  { value: '90d', label: 'Commandé ces 90 derniers jours' },
]
const SORTS: { value: CustomerSort; label: string }[] = [
  { value: '-revenue', label: "Chiffre d'affaires" },
  { value: '-orders', label: 'Nombre de commandes' },
  { value: '-last_order', label: 'Dernière commande' },
  { value: 'name', label: 'Nom (A → Z)' },
]

/**
 * Écran Clients (gérant) : GET /customers, filtres dans l'URL.
 * Un client = un numéro de téléphone (normalisé par l'API) ; ses données viennent de ses commandes.
 */
export function CustomersPage() {
  const money = useMoney()
  const [params, update] = useUrlState()
  const q = params.get('q') ?? ''
  const city = params.get('ville') ?? ''
  const segment = SEGMENTS.find((s) => s.value === params.get('type'))?.value
  const period = PERIODS.find((p) => p.value === params.get('periode'))?.value ?? 'all'
  const sort = SORTS.find((s) => s.value === params.get('tri'))?.value ?? '-revenue'
  const page = Math.max(1, Number(params.get('page')) || 1)
  const [text, onSearch] = useUrlSearch('q', q, update)

  const list = useCustomers({ q: q || undefined, city: city || undefined, segment, period, sort, page })
  const cities = useCustomerCities()
  const data = list.data
  usePageSubtitle(data && `${formatNumber(data.total)} client${data.total > 1 ? 's' : ''}`)
  const last = data ? Math.max(1, Math.ceil(data.total / CUSTOMERS_PAGE_SIZE)) : 1

  return (
    <div className={styles.page}>
      <div className={styles.filters}>
        <label className={controls.search}>
          <Search className={controls.searchIcon} />
          <input type="search" placeholder="Nom ou téléphone…" value={text} onChange={(e) => onSearch(e.target.value)} aria-label="Rechercher un client" />
        </label>
        <select className={controls.select} value={city} onChange={(e) => update({ ville: e.target.value || null })} aria-label="Ville">
          <option value="">Toutes les villes</option>
          {cities.data?.map((c) => (
            <option key={c.city} value={c.city}>{c.city} ({formatNumber(c.customers)})</option>
          ))}
        </select>
        <select className={controls.select} value={period} onChange={(e) => update({ periode: e.target.value === 'all' ? null : e.target.value })} aria-label="Période">
          {PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
        <select className={controls.select} value={sort} onChange={(e) => update({ tri: e.target.value === '-revenue' ? null : e.target.value })} aria-label="Trier par">
          {SORTS.map((s) => <option key={s.value} value={s.value}>Tri : {s.label}</option>)}
        </select>
      </div>
      <div className={styles.chips} role="group" aria-label="Type de client">
        <button type="button" className={controls.chip} aria-pressed={!segment} onClick={() => update({ type: null })}>Tous</button>
        {SEGMENTS.map((s) => (
          <button key={s.value} type="button" className={controls.chip} aria-pressed={segment === s.value} onClick={() => update({ type: s.value })}>
            {s.label}
          </button>
        ))}
      </div>

      <section className={styles.card} aria-label="Clients">
        {list.isError && !data ? (
          <div className={styles.empty}><ErrorState error={list.error} onRetry={() => void list.refetch()} /></div>
        ) : !data ? (
          <div className={styles.loading}><Spinner /></div>
        ) : (
          <div className={styles.scroll} role="table" aria-label="Clients" data-card-table>
            <div className={`${styles.row} ${styles.head}`} role="row" data-head>
              <span role="columnheader">Client</span>
              <span role="columnheader">Ville</span>
              <span role="columnheader">Type</span>
              <span role="columnheader" className={styles.right}>Cmd.</span>
              <span role="columnheader" className={styles.right}>Livrées</span>
              <span role="columnheader" className={styles.right} title="Annulées / retournées">Annul. / ret.</span>
              <span role="columnheader" className={styles.right}>CA</span>
              <span role="columnheader" className={styles.right}>Panier moy.</span>
              <span role="columnheader" className={styles.right}>Dernière cmd.</span>
            </div>
            {data.items.map((c) => (
              <div key={c.key} className={styles.row} role="row" data-customer={c.key}>
                <span className={styles.client} role="cell" data-span="full">
                  <Avatar initials={initials(c.name)} />
                  <span className={styles.clientText}>
                    <span className={styles.name}>{c.name}</span>
                    <a className={styles.phone} href={`tel:${c.phone.replace(/\s/g, '')}`}><Phone />{c.phone}</a>
                  </span>
                </span>
                <span className={styles.text} role="cell" data-label="Ville">{c.city}</span>
                <span role="cell" data-label="Type"><span className={`${styles.pill} ${styles[c.segment]}`}>{SEGMENT_LABEL[c.segment]}</span></span>
                <span className={styles.num} role="cell" data-label="Commandes">{c.orders}</span>
                <span className={styles.num} role="cell" data-label="Livrées">{c.delivered}</span>
                <span className={`${styles.num} ${c.cancelled + c.returned > 0 ? styles.bad : styles.muted}`} role="cell" data-label="Annul. / ret.">
                  {c.cancelled} / {c.returned}
                </span>
                <span className={styles.money} role="cell" data-label="CA">{money(c.revenue)}</span>
                <span className={`${styles.money} ${styles.muted}`} role="cell" data-label="Panier moyen">{c.average_basket === null ? '—' : money(c.average_basket)}</span>
                <span className={styles.date} role="cell" data-label="Dernière commande" title={`Première commande : ${formatShortDate(c.first_order_at)}`}>
                  {formatShortDate(c.last_order_at)}
                </span>
              </div>
            ))}
            {data.items.length === 0 && <EmptyState icon={SearchX}>Aucun client ne correspond à ces filtres.</EmptyState>}
          </div>
        )}
        {data && data.total > CUSTOMERS_PAGE_SIZE && (
          <div className={styles.pager}>
            <span>
              {(data.page - 1) * CUSTOMERS_PAGE_SIZE + 1}–{Math.min(data.page * CUSTOMERS_PAGE_SIZE, data.total)} sur {formatNumber(data.total)}
            </span>
            <div className={styles.pagerButtons}>
              <Button variant="secondary" disabled={page <= 1} onClick={() => update({ page: page > 2 ? String(page - 1) : null })}><ChevronLeft /> Précédent</Button>
              <Button variant="secondary" disabled={page >= last} onClick={() => update({ page: String(page + 1) })}>Suivant <ChevronRight /></Button>
            </div>
          </div>
        )}
      </section>
      <p className={styles.note}>
        Un client est reconnu à son numéro de téléphone : ses commandes sont regroupées même si le numéro a été saisi
        différemment (espaces, +212). Nom, téléphone et ville sont ceux de sa dernière commande. Nouveau : 1 commande
        livrée · Fidèle : 2 et plus · Sans livraison : aucune commande livrée.
      </p>
    </div>
  )
}
