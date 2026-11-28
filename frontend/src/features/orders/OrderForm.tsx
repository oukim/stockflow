import { useQueries } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { api, unwrap } from '../../api/client'
import { ApiError, errorMessage } from '../../api/errors'
import { useMeta, useMoney, useSettings } from '../../api/reference'
import type { Meta, Order, OrderSource, Product, Variant } from '../../api/types'
import { Alert } from '../../ui/Alert'
import { ErrorState } from '../../ui/ErrorState'
import { Button } from '../../ui/Button'
import { SelectField, TextField } from '../../ui/Field'
import { Spinner } from '../../ui/FullPage'
import { Modal } from '../../ui/Modal'
import { useToast } from '../../ui/Toast'
import { SourceIcon } from '../../ui/icons'
import { useCreateOrder, useUpdateOrder } from './api'
import styles from './OrderForm.module.css'
import ordersStyles from './orders.module.css'
import { ProductPicker } from './ProductPicker'

type Line = { key: number; product: Product | null; size: string; color: string; quantity: string }

type Errors = Record<string, string>

const activeVariants = (p: Product) => p.variants.filter((v) => v.is_active)

function sizesOf(p: Product): string[] {
  const present = new Set(activeVariants(p).map((v) => v.size))
  return p.sizes.filter((s) => present.has(s)).concat([...present].filter((s) => !p.sizes.includes(s)))
}

function colorsOf(p: Product, size: string): Variant[] {
  return activeVariants(p).filter((v) => v.size === size)
}

function variantOf(line: Line): Variant | undefined {
  return line.product ? activeVariants(line.product).find((v) => v.size === line.size && v.color === line.color) : undefined
}

/** Variante par défaut : la première taille/couleur encore en stock. */
function defaultsFor(p: Product): Pick<Line, 'size' | 'color'> {
  const vs = activeVariants(p)
  const v = vs.find((x) => x.stock > 0) ?? vs[0]
  return { size: v?.size ?? '', color: v?.color ?? '' }
}

let nextKey = 1
const emptyLine = (): Line => ({ key: nextKey++, product: null, size: '', color: '', quantity: '1' })

function parseAmount(v: string): number | null {
  const n = Number(v.replace(',', '.').replace(/\s/g, ''))
  return v.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : null
}

// ------------------------------------------------------------------ formulaire

type FormProps = {
  meta: Meta
  mode: { kind: 'create'; defaultFee: number } | { kind: 'edit'; order: Order; lines: Line[] | null }
  formId: string
  onPendingChange: (pending: boolean) => void
  onDone: (order: Order) => void
}

function OrderForm({ meta, mode, formId, onPendingChange, onDone }: FormProps) {
  const money = useMoney()
  const toast = useToast()
  const editing = mode.kind === 'edit' ? mode.order : null
  const create = useCreateOrder()
  const update = useUpdateOrder(editing?.id ?? 0)

  // Articles modifiables : création, ou commande en attente dont les produits sont chargés.
  const itemsEditable = mode.kind === 'create' || (editing?.status === 'pending' && mode.lines !== null)

  const [lines, setLines] = useState<Line[]>(() =>
    mode.kind === 'edit' && mode.lines ? mode.lines : [emptyLine()],
  )
  const [itemsDirty, setItemsDirty] = useState(false)
  const [name, setName] = useState(editing?.customer_name ?? '')
  const [phone, setPhone] = useState(editing?.customer_phone ?? '')
  const [city, setCity] = useState(editing?.city ?? '')
  const [address, setAddress] = useState(editing?.address ?? '')
  const [source, setSource] = useState<OrderSource | ''>(editing?.source ?? '')
  const [fee, setFee] = useState(String(editing ? editing.delivery_fee : mode.kind === 'create' ? mode.defaultFee : ''))
  const [discount, setDiscount] = useState(String(editing?.discount ?? 0))
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState<string | null>(null)

  const setLine = (key: number, patch: Partial<Line>) => {
    setItemsDirty(true)
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  }

  // Aperçu : prix × qté + livraison − remise. La réponse de l'API fait foi.
  const subtotal = itemsEditable
    ? lines.reduce((sum, l) => sum + (l.product ? l.product.sell_price * (Number(l.quantity) || 0) : 0), 0)
    : (editing?.subtotal ?? 0)
  const preview = subtotal + (parseAmount(fee) ?? 0) - (parseAmount(discount) ?? 0)

  const validate = (): Errors => {
    const e: Errors = {}
    if (itemsEditable) {
      lines.forEach((l, i) => {
        if (!l.product) e[`items.${i}.product`] = 'Choisissez un produit.'
        else if (!variantOf(l)) e[`items.${i}.variant_id`] = "Cette combinaison taille / couleur n'existe pas."
        const q = Number(l.quantity)
        if (!Number.isInteger(q) || q < 1 || q > 999) e[`items.${i}.quantity`] = 'Entre 1 et 999.'
      })
    }
    if (name.trim().length < 2) e.customer_name = 'Au moins 2 caractères.'
    if (!/^[+\d][\d\s.-]{5,}$/.test(phone.trim())) e.customer_phone = 'Numéro invalide.'
    if (city.trim().length < 2) e.city = 'Au moins 2 caractères.'
    if (!source) e.source = 'Choisissez la source.'
    if (parseAmount(fee) === null) e.delivery_fee = 'Montant invalide.'
    if (parseAmount(discount) === null) e.discount = 'Montant invalide.'
    else if (preview < 0) e.discount = 'La remise dépasse le montant de la commande.'
    return e
  }

  const onSubmit = async (ev: FormEvent) => {
    ev.preventDefault()
    setFormError(null)
    const e = validate()
    setErrors(e)
    if (Object.keys(e).length) return

    const items = lines.map((l) => ({ variant_id: variantOf(l)!.id, quantity: Number(l.quantity) }))
    const common = {
      customer_name: name.trim(),
      customer_phone: phone.trim(),
      city: city.trim(),
      address: address.trim() || null,
      source: source as OrderSource,
      delivery_fee: parseAmount(fee)!,
      discount: parseAmount(discount)!,
    }
    onPendingChange(true)
    try {
      const order = editing
        ? await update.mutateAsync({ ...common, ...(itemsEditable && itemsDirty ? { items } : {}) })
        : await create.mutateAsync({ ...common, items })
      toast.show(editing ? `Commande ${order.ref} modifiée.` : `Commande ${order.ref} créée.`, 'success')
      onDone(order)
    } catch (err) {
      onPendingChange(false)
      if (err instanceof ApiError && err.code === 'validation_error') {
        setErrors(err.fieldErrors)
        setFormError(err.message)
      } else if (err instanceof ApiError && err.code === 'invalid_discount') {
        setErrors({ discount: err.message })
      } else {
        setFormError(errorMessage(err))
      }
    }
  }

  return (
    <form id={formId} className={styles.form} onSubmit={onSubmit} noValidate>
      {itemsEditable ? (
        <div className={styles.section}>
          {lines.map((l, i) => {
            const v = variantOf(l)
            const qty = Number(l.quantity) || 0
            return (
              <div key={l.key} className={styles.line} data-line={i}>
                {lines.length > 1 && (
                  <div className={styles.lineHead}>
                    <span className={styles.sectionLabel}>Article {i + 1}</span>
                    <button
                      type="button"
                      className={styles.removeLine}
                      onClick={() => {
                        setItemsDirty(true)
                        setLines((all) => all.filter((x) => x.key !== l.key))
                      }}
                    >
                      Retirer
                    </button>
                  </div>
                )}
                <ProductPicker
                  value={l.product}
                  autoFocus={mode.kind === 'create' && i === 0}
                  onChange={(p) => setLine(l.key, p ? { product: p, ...defaultsFor(p) } : { product: null, size: '', color: '' })}
                  error={errors[`items.${i}.product`]}
                />
                <div className={styles.grid3}>
                  <SelectField
                    label="Taille"
                    compact
                    value={l.size}
                    disabled={!l.product}
                    onChange={(e) => {
                      const size = e.target.value
                      const colors = l.product ? colorsOf(l.product, size) : []
                      const keep = colors.some((c) => c.color === l.color)
                      const next = colors.find((c) => c.stock > 0) ?? colors[0]
                      setLine(l.key, { size, color: keep ? l.color : (next?.color ?? '') })
                    }}
                  >
                    {!l.product && <option value="">—</option>}
                    {l.product && sizesOf(l.product).map((s) => <option key={s} value={s}>{s}</option>)}
                  </SelectField>
                  <SelectField
                    label="Couleur"
                    compact
                    value={l.color}
                    disabled={!l.product}
                    error={errors[`items.${i}.variant_id`]}
                    onChange={(e) => setLine(l.key, { color: e.target.value })}
                  >
                    {!l.product && <option value="">—</option>}
                    {l.product &&
                      colorsOf(l.product, l.size).map((c) => (
                        <option key={c.id} value={c.color}>
                          {c.color} · {c.stock === 0 ? 'rupture' : `${c.stock} en stock`}
                        </option>
                      ))}
                  </SelectField>
                  <TextField
                    label="Quantité"
                    compact
                    mono
                    type="number"
                    min={1}
                    max={999}
                    inputMode="numeric"
                    value={l.quantity}
                    error={errors[`items.${i}.quantity`]}
                    onChange={(e) => setLine(l.key, { quantity: e.target.value })}
                  />
                </div>
                {v && qty > v.stock && (
                  <span className={styles.lineWarn}>
                    {v.stock === 0 ? 'Variante en rupture' : `Seulement ${v.stock} en stock`} : la confirmation sera refusée tant
                    que le stock n'est pas réassorti.
                  </span>
                )}
              </div>
            )
          })}
          <button type="button" className={styles.addLine} onClick={() => setLines((all) => [...all, emptyLine()])}>
            <Plus /> Ajouter un article
          </button>
        </div>
      ) : (
        editing && (
          <div className={styles.section}>
            <span className={styles.sectionLabel}>Articles</span>
            <div className={styles.readonlyItems}>
              {editing.items.map((it) => (
                <div key={it.id} className={styles.readonlyItem}>
                  <span>
                    {it.product_name} · {it.size} · {it.color} × {it.quantity}
                  </span>
                  <span className={styles.price}>{money(it.line_total)}</span>
                </div>
              ))}
              <span className={styles.readonlyNote}>
                {editing.status === 'pending'
                  ? "Un produit de cette commande n'est plus disponible : articles non modifiables."
                  : 'Les articles ne sont modifiables que pour une commande en attente.'}
              </span>
            </div>
          </div>
        )
      )}

      <div className={styles.grid2}>
        <TextField label="Client" compact placeholder="Nom du client" value={name} onChange={(e) => setName(e.target.value)} error={errors.customer_name} autoComplete="off" />
        <TextField label="Téléphone" compact mono type="tel" placeholder="06 12 34 56 78" value={phone} onChange={(e) => setPhone(e.target.value)} error={errors.customer_phone} autoComplete="off" />
      </div>
      <div className={styles.grid2}>
        <TextField label="Ville" compact value={city} onChange={(e) => setCity(e.target.value)} error={errors.city} autoComplete="off" />
        <TextField label="Adresse (facultatif)" compact value={address} onChange={(e) => setAddress(e.target.value)} error={errors.address} autoComplete="off" />
      </div>
      {/* Source : pastilles avec le logo du réseau (plus rapide au doigt qu'une liste déroulante) */}
      <div className={styles.sourceField}>
        <span className={styles.sectionLabel} id="order-source-label">Source</span>
        <div className={styles.sources} role="radiogroup" aria-labelledby="order-source-label" aria-invalid={errors.source ? true : undefined}>
          {meta.order_sources.map((s) => (
            <button
              key={s.value}
              type="button"
              role="radio"
              aria-checked={source === s.value}
              className={styles.sourceChip}
              onClick={() => setSource(s.value)}
            >
              <SourceIcon source={s.value} />
              {s.label}
            </button>
          ))}
        </div>
        {errors.source && <span className={styles.fieldError}>{errors.source}</span>}
      </div>
      <div className={styles.grid2}>
        <TextField label="Frais de livraison" compact mono inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} error={errors.delivery_fee} />
        <TextField label="Remise" compact mono inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} error={errors.discount} />
      </div>

      <div className={styles.total} aria-live="polite">
        <span className={styles.totalLabel}>
          Total encaissé à la livraison
          {itemsEditable && itemsDirty && editing && <span className={styles.totalHint}>aperçu au prix catalogue</span>}
        </span>
        <span className={styles.totalValue} data-testid="total-preview">{money(Math.max(preview, 0))}</span>
      </div>
      {formError && <Alert>{formError}</Alert>}
    </form>
  )
}

// ------------------------------------------------------------------ modale

type ModalProps =
  | { kind: 'create'; onClose: () => void; onCreated: (order: Order) => void }
  | { kind: 'edit'; order: Order; onClose: () => void }

/** « Enregistrer une vente » (création) et « Modifier la commande » (édition). */
export function OrderFormModal(props: ModalProps) {
  const meta = useMeta()
  const settings = useSettings()
  const [pending, setPending] = useState(false)
  const formId = 'order-form'

  // Édition d'une commande en attente : les produits sont rechargés pour proposer tailles et couleurs.
  const order = props.kind === 'edit' ? props.order : null
  const productIds = order?.status === 'pending' ? [...new Set(order.items.map((i) => i.product_id))] : []
  const products = useQueries({
    queries: productIds.map((id) => ({
      queryKey: ['products', 'detail', id],
      queryFn: () => unwrap(api.GET('/api/products/{product_id}', { params: { path: { product_id: id! } } })),
      enabled: id !== null,
      retry: false,
    })),
  })
  const productsLoading = products.some((p) => p.isLoading)

  let editLines: Line[] | null = null
  if (order?.status === 'pending' && !productsLoading) {
    const byId = new Map(products.flatMap((p) => (p.data ? [[p.data.id, p.data] as const] : [])))
    const built = order.items.map((it): Line | null => {
      const product = it.product_id !== null ? byId.get(it.product_id) : undefined
      const ok = product && activeVariants(product).some((v) => v.id === it.variant_id)
      return ok ? { key: nextKey++, product, size: it.size, color: it.color, quantity: String(it.quantity) } : null
    })
    editLines = built.every((l) => l !== null) ? (built as Line[]) : null
  }

  const ready = meta.data && settings.data && !productsLoading
  const loadError = meta.error ?? settings.error

  return (
    <Modal
      title={order ? `Modifier la commande ${order.ref}` : 'Enregistrer une vente'}
      subtitle="Le stock est décrémenté à la confirmation"
      onClose={props.onClose}
      width={540}
      footer={
        <>
          <Button variant="secondary" onClick={props.onClose}>Annuler</Button>
          <Button type="submit" form={formId} disabled={!ready || pending}>
            {pending ? 'Enregistrement…' : order ? 'Enregistrer' : 'Créer la commande'}
          </Button>
        </>
      }
    >
      {loadError ? (
        <ErrorState error={loadError} onRetry={() => [meta, settings].forEach((q) => q.isError && void q.refetch())} />
      ) : !ready ? (
        <div className={ordersStyles.loading}><Spinner /></div>
      ) : (
        <OrderForm
          meta={meta.data!}
          formId={formId}
          mode={order ? { kind: 'edit', order, lines: editLines } : { kind: 'create', defaultFee: settings.data!.default_delivery_fee }}
          onPendingChange={setPending}
          onDone={(o) => {
            props.onClose()
            if (props.kind === 'create') props.onCreated(o)
          }}
        />
      )}
    </Modal>
  )
}
