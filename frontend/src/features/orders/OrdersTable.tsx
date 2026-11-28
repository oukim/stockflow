import { ChevronLeft, ChevronRight, Inbox } from 'lucide-react'
import { useMoney } from '../../api/reference'
import type { OrdersPage } from '../../api/types'
import { formatShortDate } from '../../lib/format'
import { Button } from '../../ui/Button'
import { StatusPill } from '../../ui/Pill'
import { EmptyState } from '../../ui/EmptyState'
import styles from './orders.module.css'

type Props = {
  data: OrdersPage
  onOpen: (id: number) => void
  onPage: (page: number) => void
}

export function OrdersTable({ data, onOpen, onPage }: Props) {
  const money = useMoney()
  const from = data.total === 0 ? 0 : (data.page - 1) * data.page_size + 1
  const to = Math.min(data.page * data.page_size, data.total)
  const last = Math.max(1, Math.ceil(data.total / data.page_size))

  return (
    <div className={styles.table}>
      <div className={styles.tableScroll} role="table" aria-label="Commandes" data-card-table>
        <div className={`${styles.row} ${styles.headRow}`} role="row" data-head>
          <span role="columnheader">Réf.</span>
          <span role="columnheader">Client</span>
          <span role="columnheader">Articles</span>
          <span role="columnheader">Ville</span>
          <span role="columnheader">Statut</span>
          <span role="columnheader" className={styles.right}>Total</span>
        </div>
        {data.items.map((o) => (
          <div
            key={o.id}
            className={`${styles.row} ${styles.bodyRow}`}
            role="row"
            tabIndex={0}
            onClick={() => onOpen(o.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onOpen(o.id)
            }}
            data-order-id={o.id}
          >
            <span className={styles.cellRef} role="cell" data-label="Réf.">
              <span className={styles.ref}>{o.ref}</span>
              <span className={styles.cellDate}>{formatShortDate(o.created_at)}</span>
            </span>
            <span className={styles.cellClient} role="cell" data-first data-span="full">{o.customer_name}</span>
            <span className={styles.cellText} role="cell" title={o.items_summary} data-label="Articles" data-span="full">{o.items_summary}</span>
            <span className={styles.cellText} role="cell" data-label="Ville">{o.city}</span>
            <span role="cell" data-label="Statut"><StatusPill status={o.status} label={o.status_label} /></span>
            <span className={styles.cellAmount} role="cell" data-label="Total">{money(o.total)}</span>
          </div>
        ))}
        {data.items.length === 0 && <EmptyState icon={Inbox}>Aucune commande ne correspond à ces filtres.</EmptyState>}
      </div>
      {data.total > 0 && (
        <div className={styles.pager}>
          <span>
            {from}–{to} sur {data.total}
          </span>
          <div className={styles.pagerButtons}>
            <Button variant="secondary" disabled={data.page <= 1} onClick={() => onPage(data.page - 1)}>
              <ChevronLeft /> Précédent
            </Button>
            <Button variant="secondary" disabled={data.page >= last} onClick={() => onPage(data.page + 1)}>
              Suivant <ChevronRight />
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
