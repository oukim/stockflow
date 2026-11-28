import { CalendarClock, History, Package, Pencil, Phone, PhoneMissed, RotateCcw, StickyNote, Trash2, UserRound, X, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { errorMessage } from '../../api/errors'
import { sourceLabel, useMeta, useMoney } from '../../api/reference'
import type { Order, OrderEvent, OrderStatus } from '../../api/types'
import { useUser } from '../../auth/AuthProvider'
import { formatShortDateTime, isoToZonedInput, zonedInputToIso } from '../../lib/format'
import { Alert } from '../../ui/Alert'
import { ErrorState } from '../../ui/ErrorState'
import { Button } from '../../ui/Button'
import { TextAreaField, TextField } from '../../ui/Field'
import { Spinner } from '../../ui/FullPage'
import { useEscapeLayer } from '../../ui/layers'
import { Modal } from '../../ui/Modal'
import { StatusPill } from '../../ui/Pill'
import { SourceIcon, STATUS_ICONS } from '../../ui/icons'
import { useToast } from '../../ui/Toast'
import { useAddEvent, useDeleteOrder, useOrder } from './api'
import { ExpiryNotice } from './Expiry'
import { OrderFormModal } from './OrderForm'
import styles from './OrderPanel.module.css'
import { useStatusChange } from './StatusChange'

/** Libellé et style de chaque transition proposée dans le pied du panneau. */
const TRANSITION_BUTTONS: Record<OrderStatus, { label: string; icon: LucideIcon; primary?: boolean; danger?: boolean }> = {
  confirmed: { label: 'Confirmer la commande', icon: STATUS_ICONS.confirmed, primary: true },
  delivered: { label: 'Marquer livrée', icon: STATUS_ICONS.delivered, primary: true },
  returned: { label: 'Retournée', icon: STATUS_ICONS.returned },
  pending: { label: 'Remettre en attente', icon: RotateCcw },
  cancelled: { label: 'Annuler', icon: STATUS_ICONS.cancelled, danger: true },
}
const BUTTON_ORDER: OrderStatus[] = ['confirmed', 'delivered', 'pending', 'returned', 'cancelled']

/** Les commandes livrées ou retournées ne sont plus modifiables (409 order_locked). */
const EDITABLE: OrderStatus[] = ['pending', 'confirmed', 'cancelled']
/** Suppression (commande saisie par erreur) : en attente ou annulée uniquement (409 order_not_deletable). */
const DELETABLE: OrderStatus[] = ['pending', 'cancelled']

export function OrderPanel({ orderId, onClose }: { orderId: number; onClose: () => void }) {
  const { data: order, error, isLoading, refetch } = useOrder(orderId)
  useEscapeLayer(onClose)

  return createPortal(
    <div className={styles.overlay}>
      <div className={styles.backdrop} onClick={onClose} />
      <aside className={styles.panel} role="dialog" aria-modal="true" aria-label={order ? `Commande ${order.ref}` : 'Commande'}>
        {order ? (
          <PanelContent order={order} onClose={onClose} />
        ) : (
          <>
            <div className={styles.head}>
              <div className={styles.headText}>
                <h2 className={styles.title}>Commande</h2>
              </div>
              <button type="button" className={styles.iconButton} onClick={onClose} aria-label="Fermer"><X /></button>
            </div>
            <div className={styles.center}>
              {isLoading ? (
                <Spinner />
              ) : (
                <ErrorState error={error} onRetry={() => void refetch()} />
              )}
            </div>
          </>
        )}
      </aside>
    </div>,
    document.body,
  )
}

function PanelContent({ order, onClose }: { order: Order; onClose: () => void }) {
  const user = useUser()
  const { data: meta } = useMeta()
  const money = useMoney()
  const { requestStatus, pendingId } = useStatusChange()
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const canManage = user.permissions.can_manage_orders
  const busy = pendingId === order.id

  const transitions = canManage ? BUTTON_ORDER.filter((s) => order.allowed_transitions.includes(s)) : []
  const firstPrimary = transitions.find((s) => TRANSITION_BUTTONS[s].primary)

  return (
    <>
      <div className={styles.head}>
        <div className={styles.headText}>
          <span className={styles.ref}>{order.ref}</span>
          <h2 className={styles.title}>{order.customer_name}</h2>
          <StatusPill status={order.status} label={order.status_label} />
        </div>
        <div className={styles.headButtons}>
          {canManage && EDITABLE.includes(order.status) && (
            <button type="button" className={styles.iconButton} onClick={() => setEditing(true)}><Pencil /> Modifier</button>
          )}
          {canManage && DELETABLE.includes(order.status) && (
            <button
              type="button"
              className={`${styles.iconButton} ${styles.deleteButton}`}
              onClick={() => setDeleting(true)}
              aria-label="Supprimer la commande"
              title="Supprimer la commande"
            >
              <Trash2 />
            </button>
          )}
          <button type="button" className={styles.iconButton} onClick={onClose} aria-label="Fermer"><X /></button>
        </div>
      </div>

      <div className={styles.body}>
        <section className={styles.card} aria-label="Client">
          <span className={styles.cardLabel}><UserRound />Client</span>
          <div className={styles.kv}>
            <span className={styles.k}>Téléphone</span>
            <a className={`${styles.v} ${styles.phone}`} href={`tel:${order.customer_phone.replace(/\s/g, '')}`}><Phone />{order.customer_phone}</a>
          </div>
          <div className={styles.kv}><span className={styles.k}>Ville</span><span className={styles.v}>{order.city}</span></div>
          <div className={styles.kv}><span className={styles.k}>Adresse</span><span className={styles.v}>{order.address || '—'}</span></div>
          <div className={styles.kv}><span className={styles.k}>Source</span><span className={`${styles.v} ${styles.source}`}><SourceIcon source={order.source} />{sourceLabel(meta, order.source)}</span></div>
          <div className={styles.kv}><span className={styles.k}>Vendeur</span><span className={styles.v}>{order.seller?.full_name ?? '—'}</span></div>
          {order.notes && <div className={styles.kv}><span className={styles.k}>Note</span><span className={styles.v}>{order.notes}</span></div>}
        </section>

        <section className={styles.card} aria-label="Articles">
          <span className={styles.cardLabel}><Package />Articles</span>
          {order.items.map((it) => (
            <div key={it.id} className={styles.line}>
              <div className={styles.thumb} aria-hidden="true" />
              <div className={styles.lineText}>
                <span className={styles.lineName}>{it.product_name}</span>
                <span className={styles.lineVariant}>Taille {it.size} · {it.color} · ×{it.quantity}</span>
              </div>
              <span className={styles.mono}>{money(it.line_total)}</span>
            </div>
          ))}
          <div className={styles.totals}>
            <div className={styles.kv}><span className={styles.k}>Sous-total</span><span className={styles.mono}>{money(order.subtotal)}</span></div>
            <div className={styles.kv}><span className={styles.k}>Livraison</span><span className={styles.mono}>{money(order.delivery_fee)}</span></div>
            <div className={styles.kv}>
              <span className={styles.k}>Remise</span>
              <span className={styles.mono}>{order.discount > 0 ? `−${money(order.discount)}` : money(0)}</span>
            </div>
            <div className={styles.grand}>
              <span className={styles.grandLabel}>Total à encaisser</span>
              <span className={styles.grandValue} data-testid="order-total">{money(order.total)}</span>
            </div>
            <div className={styles.margin}>
              <span>Marge estimée</span>
              <span className={styles.mono} data-testid="order-margin">{order.margin === null ? 'masquée' : money(order.margin)}</span>
            </div>
          </div>
          {order.status === 'pending' && order.expires_at && (
            <div className={styles.expiry}><ExpiryNotice expiresAt={order.expires_at} variant="panel" /></div>
          )}
          {order.status === 'cancelled' && order.cancel_reason && (
            <div className={styles.cancelReason}>Motif d'annulation : {order.cancel_reason}</div>
          )}
        </section>

        <section className={styles.card} aria-label="Suivi">
          <span className={styles.cardLabel}><History />Suivi</span>
          <Timeline events={order.events} />
          {canManage && <AddEvent order={order} />}
        </section>
      </div>

      {transitions.length > 0 && (
        <div className={styles.footer}>
          {transitions.map((s) => {
            const b = TRANSITION_BUTTONS[s]
            const primary = s === firstPrimary || (!firstPrimary && s === transitions[0])
            return (
              <Button
                key={s}
                variant={primary ? 'primary' : 'secondary'}
                className={[primary && styles.grow, b.danger && styles.danger].filter(Boolean).join(' ')}
                disabled={busy}
                onClick={() => requestStatus(order, s)}
              >
                <b.icon />
                {!firstPrimary && s === 'pending' && order.status === 'cancelled' ? 'Rouvrir la commande' : b.label}
              </Button>
            )
          })}
        </div>
      )}

      {editing && <OrderFormModal kind="edit" order={order} onClose={() => setEditing(false)} />}
      {deleting && <DeleteOrderDialog order={order} onClose={() => setDeleting(false)} onDeleted={onClose} />}
    </>
  )
}

/** Confirmation avant suppression définitive d'une commande saisie par erreur. */
function DeleteOrderDialog({ order, onClose, onDeleted }: { order: Order; onClose: () => void; onDeleted: () => void }) {
  const del = useDeleteOrder()
  const toast = useToast()
  const money = useMoney()
  const [error, setError] = useState<string | null>(null)

  const confirm = () =>
    del.mutate(order.id, {
      onSuccess: () => {
        toast.show(`Commande ${order.ref} supprimée.`, 'success')
        onDeleted()
      },
      onError: (err) => setError(errorMessage(err)),
    })

  return (
    <Modal
      title="Supprimer la commande"
      subtitle={`${order.ref} · ${order.customer_name} · ${money(order.total)}`}
      onClose={onClose}
      width={440}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Garder la commande</Button>
          <Button className={styles.deleteConfirm} onClick={confirm} disabled={del.isPending}>
            <Trash2 /> {del.isPending ? 'Suppression…' : 'Supprimer'}
          </Button>
        </>
      }
    >
      <div className={styles.deleteBody}>
        <p className={styles.deleteText}>
          À utiliser pour une commande saisie par erreur. Elle disparaît définitivement, avec ses articles et son suivi.
          Le journal d'activité garde une trace de la suppression.
        </p>
        {error && <Alert>{error}</Alert>}
      </div>
    </Modal>
  )
}

function eventDot(e: OrderEvent): string {
  if (e.type === 'created') return styles.dotAccent!
  if (e.type === 'call_no_answer') return styles.dotWarn!
  if (e.type === 'call_scheduled') {
    return e.scheduled_at && new Date(e.scheduled_at) > new Date() ? styles.dotFuture! : styles.dotWarn!
  }
  if (e.type === 'status_change' && e.to_status) return styles[`dot${e.to_status}`]!
  return ''
}

function Timeline({ events }: { events: OrderEvent[] }) {
  const sorted = [...events].sort((a, b) => a.created_at.localeCompare(b.created_at))
  return (
    <div className={styles.timeline}>
      {sorted.map((e) => (
        <div key={e.id} className={styles.event}>
          <div className={styles.rail}>
            <span className={`${styles.dot} ${eventDot(e)}`} />
            <span className={styles.railLine} />
          </div>
          <div className={styles.eventText}>
            <span className={styles.eventLabel}>
              {e.label}
              {e.type === 'call_scheduled' && e.scheduled_at && ` — ${formatShortDateTime(e.scheduled_at)}`}
            </span>
            <span className={styles.eventTime}>
              {formatShortDateTime(e.created_at)}
              {e.user_name && ` · ${e.user_name}`}
            </span>
          </div>
        </div>
      ))}
    </div>
  )
}

type AddMode = 'call' | 'note' | null

/** Ajout au suivi : appel sans réponse, appel programmé, note (POST /orders/{id}/events). */
function AddEvent({ order }: { order: Order }) {
  const add = useAddEvent(order.id)
  const [mode, setMode] = useState<AddMode>(null)
  const [when, setWhen] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  const open = (m: AddMode) => {
    setError(null)
    setMode((cur) => (cur === m ? null : m))
    if (m === 'call' && !when) setWhen(isoToZonedInput(new Date(Date.now() + 2 * 3_600_000)))
  }

  const submitCall = () => {
    if (!when) return setError("Choisissez la date et l'heure du rappel.")
    const iso = zonedInputToIso(when)
    if (new Date(iso) <= new Date()) return setError('Le rappel doit être dans le futur.')
    add.mutate({ type: 'call_scheduled', scheduled_at: iso }, { onSuccess: () => setMode(null) })
  }
  const submitNote = () => {
    if (!note.trim()) return setError('La note est vide.')
    add.mutate({ type: 'note', note: note.trim() }, {
      onSuccess: () => {
        setNote('')
        setMode(null)
      },
    })
  }

  return (
    <>
      <div className={styles.addRow}>
        <button type="button" className={styles.addButton} disabled={add.isPending} onClick={() => add.mutate({ type: 'call_no_answer' })}>
          <PhoneMissed /> Appel sans réponse
        </button>
        <button type="button" className={styles.addButton} aria-pressed={mode === 'call'} onClick={() => open('call')}>
          <CalendarClock /> Programmer un appel
        </button>
        <button type="button" className={styles.addButton} aria-pressed={mode === 'note'} onClick={() => open('note')}>
          <StickyNote /> Ajouter une note
        </button>
      </div>
      {mode === 'call' && (
        <div className={styles.addForm}>
          <TextField
            label="Rappel prévu le (heure de Casablanca)"
            compact
            mono
            type="datetime-local"
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            error={error ?? undefined}
          />
          <div className={styles.addActions}>
            <Button variant="secondary" onClick={() => setMode(null)}>Annuler</Button>
            <Button onClick={submitCall} disabled={add.isPending}>Programmer</Button>
          </div>
        </div>
      )}
      {mode === 'note' && (
        <div className={styles.addForm}>
          <TextAreaField label="Note" compact value={note} onChange={(e) => setNote(e.target.value)} error={error ?? undefined} autoFocus />
          <div className={styles.addActions}>
            <Button variant="secondary" onClick={() => setMode(null)}>Annuler</Button>
            <Button onClick={submitNote} disabled={add.isPending}>Ajouter</Button>
          </div>
        </div>
      )}
    </>
  )
}
