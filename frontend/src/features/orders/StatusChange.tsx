import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import type { OrderStatus } from '../../api/types'
import { Button } from '../../ui/Button'
import { Checkbox, TextField } from '../../ui/Field'
import { Modal } from '../../ui/Modal'
import { useChangeStatus } from './api'
import controls from '../../ui/controls.module.css'
import styles from './orders.module.css'

/** Ce qu'il faut savoir d'une commande pour changer son statut (carte Kanban ou détail). */
export type StatusTarget = { id: number; ref: string; customer_name: string; status: OrderStatus }

type RequestStatus = (order: StatusTarget, to: OrderStatus) => void

type Ctx = { requestStatus: RequestStatus; pendingId: number | null }

const StatusChangeContext = createContext<Ctx | null>(null)

const CANCEL_REASONS = ['Client injoignable', "A changé d'avis", 'Doublon']

type Dialog = { kind: 'cancel' | 'return'; order: StatusTarget } | null

/**
 * Point d'entrée unique des changements de statut. « Annulée » demande une raison,
 * « Retournée » demande s'il faut remettre en stock ; les autres statuts partent directement.
 */
export function StatusChangeProvider({ children }: { children: ReactNode }) {
  const change = useChangeStatus()
  const [dialog, setDialog] = useState<Dialog>(null)
  const { mutate } = change

  const requestStatus = useCallback<RequestStatus>(
    (order, to) => {
      if (order.status === to) return
      if (to === 'cancelled') setDialog({ kind: 'cancel', order })
      else if (to === 'returned') setDialog({ kind: 'return', order })
      else mutate({ orderId: order.id, body: { status: to } })
    },
    [mutate],
  )

  const pendingId = change.isPending ? change.variables.orderId : null
  const value = useMemo(() => ({ requestStatus, pendingId }), [requestStatus, pendingId])
  const close = useCallback(() => setDialog(null), [])

  return (
    <StatusChangeContext.Provider value={value}>
      {children}
      {dialog?.kind === 'cancel' && (
        <CancelDialog
          order={dialog.order}
          onClose={close}
          onConfirm={(reason) => {
            close()
            mutate({ orderId: dialog.order.id, body: { status: 'cancelled', cancel_reason: reason || null } })
          }}
        />
      )}
      {dialog?.kind === 'return' && (
        <ReturnDialog
          order={dialog.order}
          onClose={close}
          onConfirm={(restock) => {
            close()
            mutate({ orderId: dialog.order.id, body: { status: 'returned', restock } })
          }}
        />
      )}
    </StatusChangeContext.Provider>
  )
}

export function useStatusChange(): Ctx {
  const ctx = useContext(StatusChangeContext)
  if (!ctx) throw new Error('useStatusChange doit être utilisé dans <StatusChangeProvider>')
  return ctx
}

function CancelDialog({ order, onClose, onConfirm }: {
  order: StatusTarget
  onClose: () => void
  onConfirm: (reason: string) => void
}) {
  const [choice, setChoice] = useState(CANCEL_REASONS[0]!)
  const [other, setOther] = useState('')
  const reason = choice === 'other' ? other.trim() : choice

  return (
    <Modal
      title="Annuler la commande"
      subtitle={`${order.ref} · ${order.customer_name}`}
      onClose={onClose}
      width={440}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Retour</Button>
          <Button onClick={() => onConfirm(reason)}>Annuler la commande</Button>
        </>
      }
    >
      <div className={styles.dialogBody}>
        <span className={styles.dialogLabel}>Raison</span>
        <div className={styles.reasonChips} role="radiogroup" aria-label="Raison de l'annulation">
          {[...CANCEL_REASONS, 'other'].map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={choice === r}
              className={controls.chip}
              onClick={() => setChoice(r)}
            >
              {r === 'other' ? 'Autre' : r}
            </button>
          ))}
        </div>
        {choice === 'other' && (
          <TextField
            label="Précisez"
            compact
            value={other}
            onChange={(e) => setOther(e.target.value)}
            placeholder="Raison de l'annulation"
            autoFocus
          />
        )}
        {order.status === 'confirmed' && (
          <p className={styles.dialogNote}>Les articles seront remis en stock.</p>
        )}
      </div>
    </Modal>
  )
}

function ReturnDialog({ order, onClose, onConfirm }: {
  order: StatusTarget
  onClose: () => void
  onConfirm: (restock: boolean) => void
}) {
  const [restock, setRestock] = useState(true)
  return (
    <Modal
      title="Commande retournée"
      subtitle={`${order.ref} · ${order.customer_name}`}
      onClose={onClose}
      width={440}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Retour</Button>
          <Button onClick={() => onConfirm(restock)}>Marquer retournée</Button>
        </>
      }
    >
      <div className={styles.dialogBody}>
        <Checkbox
          label="Remettre en stock ? (articles revendables)"
          checked={restock}
          onChange={(e) => setRestock(e.target.checked)}
        />
        <p className={styles.dialogNote}>
          Décochez si les articles sont abîmés : le stock ne sera pas réintégré.
        </p>
      </div>
    </Modal>
  )
}
