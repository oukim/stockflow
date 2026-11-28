import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ApiError, errorMessage } from '../../api/errors'
import { useMeta, useMoney, useSettings } from '../../api/reference'
import type { Meta, Product, Settings } from '../../api/types'
import { useUser } from '../../auth/AuthProvider'
import { usePageMeta } from '../../layout/pageMeta'
import { Alert } from '../../ui/Alert'
import { ErrorState } from '../../ui/ErrorState'
import { Button } from '../../ui/Button'
import { TextAreaField, TextField } from '../../ui/Field'
import { Spinner } from '../../ui/FullPage'
import { useToast } from '../../ui/Toast'
import {
  categoryKey,
  resolveCategory,
  updateLowStockThreshold,
  uploadImage,
  useCategories,
  useCreateProduct,
  useFetchFreshProduct,
  useProduct,
  useUpdateProduct,
  type Category,
  type VariantIn,
} from './api'
import { PhotosCard, type PendingPhoto } from './PhotosCard'
import styles from './ProductForm.module.css'
import { parseQty, variantKey, variantRows, VariantsEditor, type VariantsState } from './VariantsEditor'

/** /produits/nouveau et /produits/:productId (édition, ou fiche en lecture seule sans le droit). */
export function ProductFormPage() {
  const { productId } = useParams()
  const id = productId ? Number(productId) : null
  const meta = useMeta()
  const settings = useSettings()
  const categories = useCategories()
  const product = useProduct(id)

  const error = meta.error ?? settings.error ?? categories.error ?? product.error
  if (error) {
    const retry = () => [meta, settings, categories, product].forEach((q) => q.isError && void q.refetch())
    return (
      <ErrorState error={error} onRetry={retry}>
        <Link to="/produits"><ArrowLeft /> Retour aux produits</Link>
      </ErrorState>
    )
  }
  if (!meta.data || !settings.data || !categories.data || (id !== null && !product.data)) {
    return <div className={styles.loading}><Spinner /></div>
  }
  return (
    <ProductForm
      // Remonté à chaque produit : l'état du formulaire repart des données chargées.
      key={id ?? 'new'}
      meta={meta.data}
      settings={settings.data}
      categories={categories.data}
      product={product.data ?? null}
    />
  )
}

function num(v: string): number | null {
  const n = Number(v.replace(',', '.').replace(/\s/g, ''))
  return v.trim() !== '' && Number.isFinite(n) ? n : null
}

function initialVariants(meta: Meta, product: Product | null): VariantsState {
  const hexOf = new Map(meta.colors.map((c) => [c.name, c.hex] as const))
  product?.variants.forEach((v) => v.color_hex && !hexOf.has(v.color) && hexOf.set(v.color, v.color_hex))
  const sizeOptions = [...meta.sizes, ...(product?.sizes.filter((s) => !meta.sizes.includes(s)) ?? [])]
  const colorNames = [...meta.colors.map((c) => c.name), ...(product?.colors.filter((c) => !meta.colors.some((m) => m.name === c)) ?? [])]
  const colorOptions = [...new Set(colorNames)].map((name) => ({ name, hex: hexOf.get(name) ?? null }))
  if (!product) return { sizeOptions, colorOptions, sizes: [], colors: [], excluded: [], qty: {} }

  const existing = new Set(product.variants.map((v) => variantKey(v.size, v.color)))
  const excluded = product.sizes.flatMap((s) => product.colors.map((c) => variantKey(s, c))).filter((k) => !existing.has(k))
  const qty = Object.fromEntries(product.variants.map((v) => [variantKey(v.size, v.color), String(v.stock)]))
  return { sizeOptions, colorOptions, sizes: [...product.sizes], colors: [...product.colors], excluded, qty }
}

const stockMap = (p: Product) => Object.fromEntries(p.variants.map((v) => [variantKey(v.size, v.color), v.stock]))

type Errors = Partial<Record<'name' | 'sku' | 'sell_price' | 'buy_price' | 'variants' | 'threshold', string>>
type Conflict = { key: string; label: string; was: number; now: number }[]

function ProductForm({ meta, settings, categories, product }: {
  meta: Meta
  settings: Settings
  categories: Category[]
  product: Product | null
}) {
  const user = useUser()
  const navigate = useNavigate()
  const toast = useToast()
  const money = useMoney()
  const qc = useQueryClient()
  const fetchFresh = useFetchFreshProduct()
  const create = useCreateProduct()
  const update = useUpdateProduct(product?.id ?? 0)

  const canEdit = user.permissions.can_edit_products
  const isManager = user.role === 'manager'
  const canMargins = isManager // prix d'achat et marges : gérant uniquement
  const readOnly = !canEdit

  const [name, setName] = useState(product?.name ?? '')
  const [sku, setSku] = useState(product?.sku ?? '')
  const [categoryName, setCategoryName] = useState(product?.category?.name ?? '')
  const isNewCategory = categoryName.trim() !== '' && !categories.some((c) => categoryKey(c.name) === categoryKey(categoryName))
  const [description, setDescription] = useState(product?.description ?? '')
  const [sell, setSell] = useState(product ? String(product.sell_price) : '')
  const [buy, setBuy] = useState(product?.buy_price != null ? String(product.buy_price) : '')
  const [variants, setVariants] = useState<VariantsState>(() => initialVariants(meta, product))
  const [loadedStock, setLoadedStock] = useState<Record<string, number> | null>(() => (product ? stockMap(product) : null))
  const [pendingPhotos, setPendingPhotos] = useState<PendingPhoto[]>([])
  const [threshold, setThreshold] = useState(String(settings.low_stock_threshold))
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<Conflict | null>(null)
  const [saving, setSaving] = useState(false)

  usePageMeta({
    title: product ? (canEdit ? 'Modifier le produit' : 'Fiche produit') : undefined,
    subtitle: product ? `${product.name} · ${product.sku ?? '—'}` : undefined,
  })

  const rows = variantRows(variants).filter((r) => !r.excluded)
  const removed = loadedStock ? Object.keys(loadedStock).filter((k) => !rows.some((r) => r.key === k)) : []
  const removedStock = removed.reduce((sum, k) => sum + (loadedStock?.[k] ?? 0), 0)

  const sellN = num(sell)
  const buyN = num(buy)
  const marginPreview =
    sellN !== null && buyN !== null && sellN > 0
      ? `${money(sellN - buyN)} · ${Math.round(((sellN - buyN) / sellN) * 100)} %`
      : '—'

  const validate = (): Errors => {
    const e: Errors = {}
    if (name.trim().length < 2) e.name = 'Au moins 2 caractères.'
    if (sku.trim() && sku.trim().length < 2) e.sku = 'Au moins 2 caractères, ou laisser vide.'
    if (sellN === null || sellN <= 0) e.sell_price = 'Prix de vente invalide.'
    if (canMargins && buy.trim() && (buyN === null || buyN < 0)) e.buy_price = "Prix d'achat invalide."
    if (rows.length === 0) e.variants = 'Au moins une variante (taille × couleur).'
    else if (rows.some((r) => parseQty(variants.qty[r.key]) === null)) e.variants = 'Les quantités doivent être des nombres entiers positifs.'
    const t = Number(threshold)
    if (isManager && (!Number.isInteger(t) || t < 1 || t > 500)) e.threshold = 'Entre 1 et 500.'
    return e
  }

  const variantsBody = (): VariantIn[] =>
    rows.map((r) => ({ size: r.size, color: r.color, color_hex: r.hex, stock: parseQty(variants.qty[r.key])! }))

  const handleError = (err: unknown) => {
    if (err instanceof ApiError && err.code === 'sku_taken') setErrors({ sku: err.message })
    else if (err instanceof ApiError && err.code === 'validation_error') {
      const f = err.fieldErrors
      setErrors({
        name: f.name, sku: f.sku, sell_price: f.sell_price, buy_price: f.buy_price,
        variants: Object.entries(f).find(([k]) => k.startsWith('variants'))?.[1],
      })
      setFormError(err.message)
    } else setFormError(errorMessage(err))
  }

  /** Seuil d'alerte : réglage boutique, enregistré avec le produit s'il a changé (gérant). */
  const saveThreshold = async () => {
    const t = Number(threshold)
    if (!isManager || t === settings.low_stock_threshold) return
    await updateLowStockThreshold(t)
    void qc.invalidateQueries({ queryKey: ['settings'] })
    void qc.invalidateQueries({ queryKey: ['products'] })
  }

  const onSubmit = async (ev: FormEvent) => {
    ev.preventDefault()
    setFormError(null)
    const e = validate()
    setErrors(e)
    if (Object.values(e).some(Boolean)) return

    setSaving(true)
    try {
      // Catégorie saisie librement : existante (même nom) ou créée à l'enregistrement.
      const categoryId = await resolveCategory(categoryName, categories)
      const common = {
        name: name.trim(),
        sku: sku.trim().toUpperCase() || null, // facultative : vide = aucune référence
        category_id: categoryId,
        description: description.trim() || null,
        sell_price: sellN!,
        variants: variantsBody(),
      }
      if (!product) {
        // Prix d'achat : envoyé seulement par le gérant (sinon 403).
        const created = await create.mutateAsync({ ...common, ...(canMargins && buyN !== null ? { buy_price: buyN } : {}) })
        const failed: string[] = []
        for (const p of pendingPhotos) {
          try {
            await uploadImage(created.id, p.file)
          } catch (err) {
            failed.push(`${p.file.name} : ${errorMessage(err)}`)
          }
        }
        await saveThreshold()
        void qc.invalidateQueries({ queryKey: ['products'] })
        if (failed.length) {
          toast.show(`Produit créé, mais ${failed.length} photo(s) refusée(s) — ${failed.join(' ; ')}`, 'error')
          navigate(`/produits/${created.id}`, { replace: true })
        } else {
          toast.show(`« ${created.name} » créé.`, 'success')
          navigate('/produits')
        }
        return
      }

      // Édition : l'API reçoit le stock absolu de chaque variante. Si une vente a été confirmée
      // depuis l'ouverture du formulaire, renvoyer l'ancien stock l'annulerait : on vérifie d'abord.
      const fresh = await fetchFresh(product.id)
      const now = stockMap(fresh)
      const changed = Object.entries(loadedStock ?? {})
        .filter(([k, was]) => k in now && now[k] !== was)
        .map(([k, was]) => ({ key: k, label: k.replace('|', ' · '), was, now: now[k]! }))
      if (changed.length) {
        setConflict(changed)
        setSaving(false)
        return
      }
      const updated = await update.mutateAsync({ ...common, ...(canMargins ? { buy_price: buyN } : {}) })
      await saveThreshold()
      setLoadedStock(stockMap(updated))
      toast.show(`« ${updated.name} » enregistré.`, 'success')
      navigate('/produits')
    } catch (err) {
      handleError(err)
      setSaving(false)
    }
  }

  /** Reprend les stocks actuels du serveur pour les variantes modifiées entre-temps. */
  const applyFreshStock = () => {
    if (!conflict) return
    const qty = { ...variants.qty }
    const loaded = { ...(loadedStock ?? {}) }
    for (const c of conflict) {
      qty[c.key] = String(c.now)
      loaded[c.key] = c.now
    }
    setVariants({ ...variants, qty })
    setLoadedStock(loaded)
    setConflict(null)
  }

  return (
    <form className={styles.layout} onSubmit={onSubmit} noValidate aria-label={product ? 'Produit' : 'Nouveau produit'}>
      <div className={styles.main}>
        <fieldset className={styles.fieldset} disabled={readOnly}>
          <section className={styles.section}>
            <span className={styles.sectionLabel}>Informations</span>
            <TextField label="Nom du produit" placeholder="Ex. Hoodie oversize Nomade" value={name} onChange={(e) => setName(e.target.value)} error={errors.name} autoFocus={!product} />
            <div className={styles.row2}>
              <TextField
                label="Catégorie"
                placeholder="Ex. Robes (vide : sans catégorie)"
                value={categoryName}
                onChange={(e) => setCategoryName(e.target.value)}
                list="category-options"
                autoComplete="off"
                maxLength={60}
                hint={isNewCategory ? "Nouvelle catégorie, créée à l'enregistrement." : undefined}
              />
              <datalist id="category-options">
                {categories.map((c) => <option key={c.id} value={c.name} />)}
              </datalist>
              <TextField label="Référence (facultatif)" mono className={styles.sku} placeholder="SF-HOO-014" value={sku} onChange={(e) => setSku(e.target.value)} error={errors.sku} autoComplete="off" />
            </div>
            <TextAreaField label="Description (facultatif)" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
          </section>

          <section className={styles.section}>
            <span className={styles.sectionLabel}>Variantes et stock</span>
            <VariantsEditor value={variants} onChange={setVariants} loadedStock={loadedStock} readOnly={readOnly} error={errors.variants} />
            {!readOnly && product && removed.length > 0 && (
              <p className={styles.warn}>
                {removed.length} variante{removed.length > 1 ? 's' : ''} retirée{removed.length > 1 ? 's' : ''} : supprimée{removed.length > 1 ? 's' : ''},
                ou désactivée{removed.length > 1 ? 's' : ''} si déjà vendue{removed.length > 1 ? 's' : ''}.
                {removedStock > 0 && ` ${removedStock} pièce${removedStock > 1 ? 's' : ''} en stock sortiront du catalogue.`}
              </p>
            )}
            {!readOnly && product && <p className={styles.note}>Une quantité modifiée est enregistrée comme ajustement de stock (historique conservé).</p>}
          </section>

          <section className={styles.section}>
            <span className={styles.sectionLabel}>Prix</span>
            <div className={styles.prices}>
              {canMargins && (
                <TextField label="Prix d'achat" mono inputMode="decimal" value={buy} onChange={(e) => setBuy(e.target.value)} error={errors.buy_price} hint={product?.cost_missing ? 'Non renseigné : la marge est surestimée.' : undefined} />
              )}
              <TextField label="Prix de vente" mono inputMode="decimal" value={sell} onChange={(e) => setSell(e.target.value)} error={errors.sell_price} />
              {canMargins && (
                <div className={styles.marginBox} aria-live="polite">
                  <span className={styles.marginLabel}>Marge calculée</span>
                  <span className={styles.marginValue} data-testid="margin-preview">{marginPreview}</span>
                </div>
              )}
            </div>
          </section>
        </fieldset>

        {conflict && (
          <div className={styles.section}>
            <Alert tone="info">
              Le stock a changé depuis l'ouverture du formulaire (vente confirmée ou ajustement) :{' '}
              {conflict.map((c) => `${c.label} ${c.was} → ${c.now}`).join(', ')}. Reprenez les stocks actuels avant d'enregistrer,
              sinon la vente serait annulée dans le stock.
            </Alert>
            <div>
              <Button variant="secondary" onClick={applyFreshStock}>Reprendre les stocks actuels</Button>
            </div>
          </div>
        )}
        {formError && <Alert>{formError}</Alert>}

        <div className={styles.footer}>
          <Button variant="secondary" onClick={() => navigate('/produits')}>{readOnly ? 'Retour' : 'Annuler'}</Button>
          {!readOnly && (
            <Button type="submit" disabled={saving || conflict !== null}>
              {saving ? 'Enregistrement…' : 'Enregistrer le produit'}
            </Button>
          )}
        </div>
      </div>

      <div className={styles.side}>
        {product ? (
          <PhotosCard mode="edit" productId={product.id} images={product.images} readOnly={readOnly} />
        ) : (
          <PhotosCard mode="create" pending={pendingPhotos} onPendingChange={setPendingPhotos} />
        )}
        {isManager && (
          <section className={`${styles.card} ${styles.softCard}`} aria-label="Seuil d'alerte stock">
            <span className={styles.cardTitle}>Seuil d'alerte stock</span>
            <p className={styles.note}>Une alerte apparaît sur le dashboard sous ce seuil. Réglage commun à toute la boutique.</p>
            <input className={styles.thresholdInput} inputMode="numeric" value={threshold} onChange={(e) => setThreshold(e.target.value)} aria-label="Seuil d'alerte stock" aria-invalid={errors.threshold ? true : undefined} />
            {errors.threshold && <span className={styles.error}>{errors.threshold}</span>}
          </section>
        )}
      </div>
    </form>
  )
}
