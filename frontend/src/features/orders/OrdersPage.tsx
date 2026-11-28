import { Download, List, Search, SquareKanban, UserRoundCheck } from 'lucide-react'
import { useState } from 'react'
import { errorMessage } from '../../api/errors'
import { useMeta } from '../../api/reference'
import type { OrderSource, OrderStatus } from '../../api/types'
import { useUser } from '../../auth/AuthProvider'
import { usePageSubtitle } from '../../layout/pageMeta'
import { useUrlSearch, useUrlState, type UpdateUrl } from '../../lib/useUrlState'
import { ErrorState } from '../../ui/ErrorState'
import { Button } from '../../ui/Button'
import { Spinner } from '../../ui/FullPage'
import { Segmented } from '../../ui/Segmented'
import { useToast } from '../../ui/Toast'
import controls from '../../ui/controls.module.css'
import { exportOrders, useBoard, useOrdersList, type ListParams } from './api'
import { KanbanBoard } from './KanbanBoard'
import { OrderPanel } from './OrderPanel'
import styles from './orders.module.css'
import { OrdersTable } from './OrdersTable'
import { StatusChangeProvider } from './StatusChange'
import { ORDER_PARAM } from './urls'

type View = 'kanban' | 'liste'
const DAYS_OPTIONS = [7, 30, 90]

/**
 * Écran Commandes : Kanban (GET /orders/board) ou liste (GET /orders), panneau détail (?commande=id).
 * Vue, filtres et page sont dans l'URL : liens partageables, retour arrière du navigateur.
 */
export function OrdersPage() {
  return (
    <StatusChangeProvider>
      <OrdersScreen />
    </StatusChangeProvider>
  )
}

function OrdersScreen() {
  const user = useUser()
  const toast = useToast()
  const { data: meta } = useMeta()
  const [params, rawUpdate] = useUrlState()
  // Ouvrir / fermer une vue ou le panneau ajoute une entrée d'historique (bouton retour).
  const update: UpdateUrl = (patch, opts = {}) =>
    rawUpdate(patch, { ...opts, push: opts.push ?? ('vue' in patch || ORDER_PARAM in patch) })
  const canManage = user.permissions.can_manage_orders

  const view: View = params.get('vue') === 'liste' ? 'liste' : 'kanban'
  const q = params.get('q') ?? ''
  const mine = params.get('mes') === '1'
  const days = DAYS_OPTIONS.includes(Number(params.get('jours'))) ? Number(params.get('jours')) : 30
  const statuses = params.getAll('statut') as OrderStatus[]
  const source = (params.get('source') || undefined) as OrderSource | undefined
  const dateFrom = params.get('du') ?? ''
  const dateTo = params.get('au') ?? ''
  const page = Math.max(1, Number(params.get('page')) || 1)
  const openId = Number(params.get(ORDER_PARAM)) || null

  // Recherche locale au champ, poussée dans l'URL après une courte pause.
  const [text, onSearch] = useUrlSearch('q', q, update)

  const board = useBoard({ q: q || undefined, mine, days }, view === 'kanban')
  const listParams: ListParams = { q: q || undefined, mine, status: statuses, source, date_from: dateFrom, date_to: dateTo, page }
  const list = useOrdersList(listParams, view === 'liste')
  const active = view === 'kanban' ? board : list

  // Sous-titre du header, comme la maquette : « 9 commandes actives · 3 en attente de confirmation ».
  const counts = board.data?.columns
  const pendingCount = counts?.find((c) => c.status === 'pending')?.count ?? 0
  const activeCount = (counts ?? []).filter((c) => c.status === 'pending' || c.status === 'confirmed').reduce((s, c) => s + c.count, 0)
  usePageSubtitle(
    view === 'kanban'
      ? counts && `${activeCount} commande${activeCount > 1 ? 's' : ''} active${activeCount > 1 ? 's' : ''} · ${pendingCount} en attente de confirmation`
      : list.data && `${list.data.total} commande${list.data.total > 1 ? 's' : ''}`,
  )

  const [exporting, setExporting] = useState(false)
  const onExport = async () => {
    setExporting(true)
    try {
      // /orders/export n'a pas de paramètre `mine` : même filtre via seller_id.
      const seller_id = mine ? user.id : undefined
      await exportOrders(
        view === 'liste'
          ? { q: q || undefined, status: statuses, source, date_from: dateFrom, date_to: dateTo, seller_id }
          : { q: q || undefined, seller_id },
      )
    } catch (err) {
      toast.show(errorMessage(err), 'error')
    } finally {
      setExporting(false)
    }
  }

  const toggleStatus = (s: OrderStatus) =>
    update({ statut: statuses.includes(s) ? statuses.filter((x) => x !== s) : [...statuses, s] })

  return (
    <div className={styles.page}>
      <div className={styles.toolbar}>
        <div className={styles.toolbarLeft}>
          <Segmented<View>
            label="Affichage"
            value={view}
            onChange={(v) => update({ vue: v === 'liste' ? 'liste' : null }, { keepPage: true })}
            options={[{ value: 'kanban', label: 'Kanban', icon: SquareKanban }, { value: 'liste', label: 'Liste', icon: List }]}
          />
          <label className={controls.search}>
            <Search className={controls.searchIcon} />
            <input
              type="search"
              placeholder="Réf., client, téléphone, ville…"
              value={text}
              onChange={(e) => onSearch(e.target.value)}
              aria-label="Filtrer les commandes"
            />
          </label>
          {/* Tous les comptes voient toutes les commandes : « Mes commandes » limite à celles qu'on a créées. */}
          <button type="button" className={controls.chip} aria-pressed={mine} onClick={() => update({ mes: mine ? null : '1' })}>
            <UserRoundCheck /> Mes commandes
          </button>
          {view === 'kanban' && (
            <select
              className={controls.select}
              value={days}
              onChange={(e) => update({ jours: e.target.value === '30' ? null : e.target.value })}
              aria-label="Période des colonnes Livrée, Annulée et Retournée"
              title="Colonnes Livrée, Annulée et Retournée"
            >
              {DAYS_OPTIONS.map((d) => <option key={d} value={d}>Terminées : {d} derniers jours</option>)}
            </select>
          )}
        </div>
        <div className={styles.toolbarRight}>
          {view === 'kanban' && canManage && <span className={`${styles.hint} hide-on-touch`}>Glisser une carte pour changer son statut</span>}
          <Button variant="secondary" onClick={onExport} disabled={exporting}>
            <Download /> {exporting ? 'Export…' : 'Exporter'}
          </Button>
        </div>
      </div>

      {view === 'liste' && (
        <div className={styles.filters}>
          <button type="button" className={controls.chip} aria-pressed={statuses.length === 0} onClick={() => update({ statut: null })}>
            Tous
          </button>
          {meta?.order_statuses.map((s) => (
            <button key={s.value} type="button" className={controls.chip} aria-pressed={statuses.includes(s.value)} onClick={() => toggleStatus(s.value)}>
              {s.label}
            </button>
          ))}
          <select className={controls.select} value={source ?? ''} onChange={(e) => update({ source: e.target.value || null })} aria-label="Source">
            <option value="">Toutes les sources</option>
            {meta?.order_sources.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <span className={styles.dateRange}>
          <span className={styles.filterLabel}>Du</span>
          <input className={controls.dateInput} type="date" value={dateFrom} max={dateTo || undefined} onChange={(e) => update({ du: e.target.value || null })} aria-label="Date de début" />
          <span className={styles.filterLabel}>au</span>
          <input className={controls.dateInput} type="date" value={dateTo} min={dateFrom || undefined} onChange={(e) => update({ au: e.target.value || null })} aria-label="Date de fin" />
          </span>
        </div>
      )}

      {active.isError && !active.data ? (
        <ErrorState error={active.error} onRetry={() => void active.refetch()} />
      ) : view === 'kanban' ? (
        board.data ? (
          <KanbanBoard
            board={board.data}
            canManage={canManage}
            onOpen={(id) => update({ [ORDER_PARAM]: String(id) }, { keepPage: true })}
            onShowAll={(s) => update({ vue: 'liste', statut: [s] })}
          />
        ) : (
          <div className={styles.loading}><Spinner /></div>
        )
      ) : list.data ? (
        <OrdersTable
          data={list.data}
          onOpen={(id) => update({ [ORDER_PARAM]: String(id) }, { keepPage: true })}
          onPage={(p) => update({ page: p > 1 ? String(p) : null })}
        />
      ) : (
        <div className={styles.loading}><Spinner /></div>
      )}

      {openId && <OrderPanel orderId={openId} onClose={() => update({ [ORDER_PARAM]: null }, { keepPage: true })} />}
    </div>
  )
}
