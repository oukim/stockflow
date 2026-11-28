import { ArrowRight, Check, PhoneCall, X } from 'lucide-react'
import { useState, type DragEvent } from 'react'
import { sourceLabel, transitionsFrom, useMeta, useMoney } from '../../api/reference'
import type { Board, OrderListItem, OrderStatus } from '../../api/types'
import { formatCallTime, initials, relativeAge } from '../../lib/format'
import { Pill, StatusIcon } from '../../ui/Pill'
import { SourceIcon } from '../../ui/icons'
import { ExpiryNotice } from './Expiry'
import styles from './orders.module.css'
import { useStatusChange } from './StatusChange'

type Props = {
  board: Board
  canManage: boolean
  onOpen: (id: number) => void
  /** « Voir les N autres » : bascule en liste filtrée sur la colonne. */
  onShowAll: (status: OrderStatus) => void
}

type Drag = { order: OrderListItem; allowed: OrderStatus[] } | null

export function KanbanBoard({ board, canManage, onOpen, onShowAll }: Props) {
  const { data: meta } = useMeta()
  const money = useMoney()
  const { requestStatus, pendingId } = useStatusChange()
  const [drag, setDrag] = useState<Drag>(null)
  const [over, setOver] = useState<OrderStatus | null>(null)
  // Téléphone : une colonne à la fois, choisie par les onglets de statut
  const [shown, setShown] = useState<OrderStatus>('pending')

  const startDrag = (e: DragEvent, order: OrderListItem) => {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', String(order.id))
    setDrag({ order, allowed: transitionsFrom(meta, order.status) })
  }
  const endDrag = () => {
    setDrag(null)
    setOver(null)
  }

  return (
    <>
    <div className={styles.statusTabs} role="tablist" aria-label="Statut affiché">
      {board.columns.map((col) => (
        <button
          key={col.status}
          type="button"
          role="tab"
          aria-selected={shown === col.status}
          className={styles.statusTab}
          onClick={() => setShown(col.status)}
        >
          <StatusIcon status={col.status} />
          <span>{col.label}</span>
          <span className={styles.statusTabCount}>{col.count}</span>
        </button>
      ))}
    </div>
    <div className={styles.board}>
      {board.columns.map((col) => {
        const allowed = drag ? drag.allowed.includes(col.status) : false
        const isSource = drag?.order.status === col.status
        const cls = [
          styles.column,
          drag && allowed && styles.dropAllowed,
          drag && allowed && over === col.status && styles.dropOver,
          drag && !allowed && !isSource && styles.dropDenied,
        ]
          .filter(Boolean)
          .join(' ')

        return (
          <section
            key={col.status}
            className={cls}
            aria-label={`${col.label} : ${col.count}`}
            data-status={col.status}
            data-shown={shown === col.status || undefined}
            onDragOver={(e) => {
              // N'accepter le dépôt que vers les transitions autorisées (GET /meta).
              if (!allowed) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              if (over !== col.status) setOver(col.status)
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null)
            }}
            onDrop={(e) => {
              e.preventDefault()
              const order = drag?.order
              endDrag()
              if (order && allowed) requestStatus(order, col.status)
            }}
          >
            <div className={styles.columnHead}>
              <span className={styles.columnTitle}>
                <StatusIcon status={col.status} />
                {col.label}
              </span>
              <span className={styles.columnCount}>{col.count}</span>
            </div>
            <span className={styles.columnTotal}>{money(col.total)}</span>

            <div className={styles.cards}>
              {col.orders.map((o) => (
                <OrderCard
                  key={o.id}
                  order={o}
                  draggable={canManage}
                  dragging={drag?.order.id === o.id}
                  busy={pendingId === o.id}
                  showActions={canManage && o.status === 'pending'}
                  onOpen={() => onOpen(o.id)}
                  onDragStart={(e) => startDrag(e, o)}
                  onDragEnd={endDrag}
                  onConfirm={() => requestStatus(o, 'confirmed')}
                  onCancel={() => requestStatus(o, 'cancelled')}
                  money={money}
                />
              ))}
              {col.orders.length === 0 && <span className={styles.columnEmpty}>Aucune commande</span>}
              {col.has_more && (
                <button type="button" className={styles.more} onClick={() => onShowAll(col.status)}>
                  Voir les {col.count - col.orders.length} autres <ArrowRight />
                </button>
              )}
            </div>
          </section>
        )
      })}
    </div>
    </>
  )
}

type CardProps = {
  order: OrderListItem
  draggable: boolean
  dragging: boolean
  busy: boolean
  showActions: boolean
  onOpen: () => void
  onDragStart: (e: DragEvent) => void
  onDragEnd: () => void
  onConfirm: () => void
  onCancel: () => void
  money: (n: number) => string
}

function OrderCard({ order: o, draggable, dragging, busy, showActions, onOpen, onDragStart, onDragEnd, onConfirm, onCancel, money }: CardProps) {
  const { data: meta } = useMeta()
  const cls = [styles.card, dragging && styles.dragging, busy && styles.busy].filter(Boolean).join(' ')
  return (
    <article
      className={cls}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          onOpen()
        }
      }}
      tabIndex={0}
      aria-label={`${o.ref} — ${o.customer_name}`}
      data-order-id={o.id}
    >
      <div className={styles.cardTop}>
        <span className={styles.ref}>
          <SourceIcon source={o.source} className={styles.source} title={sourceLabel(meta, o.source)} />
          {o.ref}
        </span>
        <span className={styles.age} title={new Date(o.created_at).toLocaleString('fr-FR')}>{relativeAge(o.created_at)}</span>
      </div>
      <div className={styles.cardMain}>
        <span className={styles.client}>{o.customer_name}</span>
        <span className={styles.items} title={o.items_summary}>{o.items_summary}</span>
        <span className={styles.seller} data-testid="card-seller" title="Vendeur">
          <span className={styles.sellerInitials} aria-hidden="true">{o.seller ? initials(o.seller.full_name) : '–'}</span>
          <span className={styles.sellerName}>{o.seller?.full_name ?? 'Sans vendeur'}</span>
        </span>
      </div>
      {o.next_call_at && (
        <Pill tone="warning" title="Rappel programmé">
          <span className={styles.callPill}><PhoneCall /> Rappel {formatCallTime(o.next_call_at)}</span>
        </Pill>
      )}
      {o.status === 'pending' && o.expires_at && <ExpiryNotice expiresAt={o.expires_at} variant="card" />}
      <div className={styles.cardBottom}>
        <span className={styles.city}>{o.city}</span>
        <span className={styles.amount}>{money(o.total)}</span>
      </div>
      {showActions && (
        <div className={styles.cardActions}>
          <button
            type="button"
            className={styles.cardConfirm}
            onClick={(e) => {
              e.stopPropagation()
              onConfirm()
            }}
          >
            <Check /> Confirmer
          </button>
          <button
            type="button"
            className={styles.cardCancel}
            onClick={(e) => {
              e.stopPropagation()
              onCancel()
            }}
          >
            <X /> Annuler
          </button>
        </div>
      )}
    </article>
  )
}
