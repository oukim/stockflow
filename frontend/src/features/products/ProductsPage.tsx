import { ChevronLeft, ChevronRight, ImageOff, LayoutGrid, List, Pencil, Plus, Search, SearchX, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { mediaUrl } from '../../api/client'
import { errorMessage } from '../../api/errors'
import { useMoney } from '../../api/reference'
import type { Product } from '../../api/types'
import { useUser } from '../../auth/AuthProvider'
import { usePageSubtitle } from '../../layout/pageMeta'
import { useUrlSearch, useUrlState } from '../../lib/useUrlState'
import { Alert } from '../../ui/Alert'
import { ErrorState } from '../../ui/ErrorState'
import { Button } from '../../ui/Button'
import controls from '../../ui/controls.module.css'
import { Spinner } from '../../ui/FullPage'
import { Modal } from '../../ui/Modal'
import { Pill, StockPill } from '../../ui/Pill'
import { Segmented } from '../../ui/Segmented'
import { useToast } from '../../ui/Toast'
import { EmptyState } from '../../ui/EmptyState'
import { PRODUCTS_PAGE_SIZE, useCategories, useDeleteProduct, useProducts, type ProductSort, type StockStatus } from './api'
import styles from './products.module.css'

type View = 'grille' | 'liste'

const SORTS: { value: ProductSort; label: string }[] = [
  { value: 'name', label: 'Nom (A → Z)' },
  { value: '-created_at', label: 'Plus récents' },
  { value: 'stock', label: 'Stock croissant' },
  { value: '-stock', label: 'Stock décroissant' },
  { value: 'price', label: 'Prix croissant' },
  { value: '-price', label: 'Prix décroissant' },
]
const STOCK_FILTERS: { value: StockStatus; label: string }[] = [
  { value: 'ok', label: 'En stock' },
  { value: 'low', label: 'Stock bas' },
  { value: 'out', label: 'Rupture' },
]

/** Marge d'une carte / ligne : « +179 (60 %) » comme la maquette, « Coût manquant », ou « — » pour un vendeur (marges : gérant uniquement). */
function MarginLabel({ product, asPill }: { product: Product; asPill?: boolean }) {
  if (product.cost_missing) return <Pill tone="warning" title="Prix d'achat non renseigné">Coût manquant</Pill>
  if (product.margin === null) return asPill ? <Pill tone="margin">—</Pill> : <>—</>
  const text = `+${product.margin.toLocaleString('fr-FR')}${product.margin_pct !== null ? ` (${product.margin_pct} %)` : ''}`
  return asPill ? <Pill tone="margin">{text}</Pill> : <>{text}</>
}

/**
 * Stock de chaque variante (tailles en colonnes, couleurs en lignes), tel que renvoyé par l'API.
 * « · » : combinaison inexistante ; 0 en rouge : variante en rupture.
 */
function StockMatrix({ product }: { product: Product }) {
  const byKey = new Map(product.variants.map((v) => [`${v.size}|${v.color}`, v]))
  const hexOf = new Map(product.variants.map((v) => [v.color, v.color_hex]))
  return (
    <div className={styles.stock}>
      <div className={styles.stockHead}>
        <span className={styles.priceLabel}>Stock par variante</span>
        <span className={styles.stockTotal}>{product.total_stock} pièce{product.total_stock > 1 ? 's' : ''}</span>
      </div>
      <table className={styles.matrix} aria-label={`Stock de ${product.name} par taille et couleur`}>
        <thead>
          <tr>
            <th scope="col"><span className="sr-only">Couleur</span></th>
            {product.sizes.map((z) => <th key={z} scope="col">{z}</th>)}
          </tr>
        </thead>
        <tbody>
          {product.colors.map((c) => (
            <tr key={c}>
              <th scope="row" title={c}>
                <span className={styles.swatch} style={{ background: hexOf.get(c) ?? 'transparent' }} aria-hidden="true" />
                <span className={styles.colorName}>{c}</span>
              </th>
              {product.sizes.map((z) => {
                const v = byKey.get(`${z}|${c}`)
                return (
                  <td key={z} className={v && v.stock === 0 ? styles.cellOut : undefined} data-variant={`${z}|${c}`}>
                    {v ? v.stock : <span className={styles.cellNone} title="Combinaison inexistante">·</span>}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Thumb({ product, className }: { product: Product; className: string }) {
  const img = product.images[0]
  return img ? <img className={className} src={mediaUrl(img.url)} alt="" loading="lazy" /> : <div className={className} aria-hidden="true" />
}

/** Écran Produits : catalogue en grille ou en liste (GET /products), filtres dans l'URL. */
export function ProductsPage() {
  const user = useUser()
  const navigate = useNavigate()
  const money = useMoney()
  const { can_edit_products: canEdit, can_delete_products: canDelete } = user.permissions
  const [params, update] = useUrlState()

  const view: View = params.get('vue') === 'liste' ? 'liste' : 'grille'
  const categoryId = Number(params.get('categorie')) || undefined
  const q = params.get('q') ?? ''
  const stock = (params.get('stock') || undefined) as StockStatus | undefined
  const sort = (SORTS.find((s) => s.value === params.get('tri'))?.value ?? 'name') as ProductSort
  const page = Math.max(1, Number(params.get('page')) || 1)
  const [text, onSearch] = useUrlSearch('q', q, update)

  const categories = useCategories()
  const products = useProducts({ category_id: categoryId, q: q || undefined, stock_status: stock, sort, page })
  const data = products.data

  const unfiltered = !categoryId && !q && !stock
  const pieces = data && data.total <= data.items.length ? data.items.reduce((sum, p) => sum + p.total_stock, 0) : null
  usePageSubtitle(
    data &&
      `${data.total} référence${data.total > 1 ? 's' : ''}` +
        (unfiltered && pieces !== null ? ` · ${pieces} pièce${pieces > 1 ? 's' : ''} en stock` : ''),
  )

  const [toDelete, setToDelete] = useState<Product | null>(null)
  const open = (p: Product) => navigate(`/produits/${p.id}`)

  const last = data ? Math.max(1, Math.ceil(data.total / PRODUCTS_PAGE_SIZE)) : 1

  return (
    <div className={styles.page}>
      <div className={styles.toolbar}>
        <div className={styles.chips} role="group" aria-label="Catégories">
          <button type="button" className={controls.chip} aria-pressed={!categoryId} onClick={() => update({ categorie: null })}>
            Tous
          </button>
          {categories.data?.map((c) => (
            <button
              key={c.id}
              type="button"
              className={controls.chip}
              aria-pressed={categoryId === c.id}
              onClick={() => update({ categorie: String(c.id) })}
            >
              {c.name}
            </button>
          ))}
        </div>
        <div className={styles.right}>
          <Segmented<View>
            label="Affichage"
            value={view}
            onChange={(v) => update({ vue: v === 'liste' ? 'liste' : null }, { keepPage: true, push: true })}
            options={[{ value: 'grille', label: 'Grille', icon: LayoutGrid }, { value: 'liste', label: 'Liste', icon: List }]}
          />
          {canEdit && <Button onClick={() => navigate('/produits/nouveau')}><Plus /> Ajouter un produit</Button>}
        </div>
      </div>

      <div className={styles.filters}>
        <label className={controls.search}>
          <Search className={controls.searchIcon} />
          <input type="search" placeholder="Nom ou référence…" value={text} onChange={(e) => onSearch(e.target.value)} aria-label="Rechercher un produit" />
        </label>
        <select className={controls.select} value={stock ?? ''} onChange={(e) => update({ stock: e.target.value || null })} aria-label="Stock">
          <option value="">Tous les stocks</option>
          {STOCK_FILTERS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <select className={controls.select} value={sort} onChange={(e) => update({ tri: e.target.value === 'name' ? null : e.target.value })} aria-label="Trier">
          {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
      </div>

      {products.isError && !data ? (
        <ErrorState error={products.error} onRetry={() => void products.refetch()} />
      ) : !data ? (
        <div className={styles.loading}><Spinner /></div>
      ) : data.items.length === 0 ? (
        <EmptyState icon={SearchX}>Aucun produit ne correspond à ces filtres.</EmptyState>
      ) : view === 'grille' ? (
        <div className={styles.grid}>
          {data.items.map((p) => (
            <article
              key={p.id}
              className={styles.card}
              data-product-id={p.id}
              tabIndex={0}
              onClick={() => open(p)}
              onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && open(p)}
              aria-label={p.name}
            >
              <div className={styles.photo}>
                {p.images[0] ? <img src={mediaUrl(p.images[0].url)} alt="" loading="lazy" /> : <span className={styles.photoLabel}><ImageOff />Pas de photo</span>}
                <span className={styles.photoPill}><StockPill status={p.stock_status} stock={p.total_stock} /></span>
              </div>
              <div className={styles.cardBody}>
                <div className={styles.cardText}>
                  <span className={styles.name}>{p.name}</span>
                  <span className={styles.meta}>{[p.category?.name ?? 'Sans catégorie', p.variants_summary].join(' · ')}</span>
                </div>
                <StockMatrix product={p} />
                <div className={styles.priceRow}>
                  <div className={styles.priceBlock}>
                    <span className={styles.priceLabel}>Vente</span>
                    <span className={styles.price}>{money(p.sell_price)}</span>
                  </div>
                  <MarginLabel product={p} asPill />
                </div>
                {(canEdit || canDelete) && (
                  <div className={styles.actions} onClick={(e) => e.stopPropagation()}>
                    {canEdit && <button type="button" className={styles.edit} onClick={() => open(p)}><Pencil /> Modifier</button>}
                    {canDelete && (
                      <button type="button" className={styles.delete} onClick={() => setToDelete(p)} aria-label={`Supprimer ${p.name}`}>
                        <Trash2 /> <span className={styles.deleteLabel}>Suppr.</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className={styles.table}>
          <div className={styles.tableScroll} role="table" aria-label="Produits" data-card-table>
            <div className={`${styles.row} ${styles.headRow}`} role="row" data-head>
              <span role="columnheader">Produit</span>
              <span role="columnheader">Variantes</span>
              <span role="columnheader">Stock</span>
              <span role="columnheader" className={styles.alignRight}>Achat</span>
              <span role="columnheader" className={styles.alignRight}>Vente</span>
              <span role="columnheader" className={styles.alignRight}>Marge</span>
              <span role="columnheader" className={styles.alignRight}>Actions</span>
            </div>
            {data.items.map((p) => (
              <div key={p.id} className={`${styles.row} ${styles.bodyRow}`} role="row" data-product-id={p.id} tabIndex={0} onClick={() => open(p)} onKeyDown={(e) => e.key === 'Enter' && open(p)}>
                <span className={styles.product} role="cell" data-span="full">
                  <Thumb product={p} className={styles.thumb!} />
                  <span className={styles.productText}>
                    <span className={styles.rowName}>{p.name}</span>
                    <span className={styles.meta}>{p.category?.name ?? 'Sans catégorie'} · {p.sku ?? '—'}</span>
                  </span>
                </span>
                <span className={styles.cellSmall} role="cell" data-label="Variantes">{p.variants_summary}</span>
                <span role="cell" data-label="Stock"><StockPill status={p.stock_status} stock={p.total_stock} /></span>
                <span className={`${styles.num} ${styles.muted}`} role="cell" data-label="Achat">{p.buy_price === null ? '—' : money(p.buy_price)}</span>
                <span className={styles.num} role="cell" data-label="Vente">{money(p.sell_price)}</span>
                <span className={`${styles.num} ${styles.marginText}`} role="cell" data-label="Marge"><MarginLabel product={p} /></span>
                <span className={styles.rowActions} role="cell" data-span="full" onClick={(e) => e.stopPropagation()}>
                  {canEdit && <button type="button" className={styles.edit} onClick={() => open(p)}><Pencil /> Modifier</button>}
                  {canDelete && (
                    <button type="button" className={styles.delete} onClick={() => setToDelete(p)} aria-label={`Supprimer ${p.name}`}>
                      <Trash2 /> <span className={styles.deleteLabel}>Suppr.</span>
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {data && data.total > PRODUCTS_PAGE_SIZE && (
        <div className={styles.pager}>
          <span>
            {(data.page - 1) * PRODUCTS_PAGE_SIZE + 1}–{Math.min(data.page * PRODUCTS_PAGE_SIZE, data.total)} sur {data.total}
          </span>
          <div className={styles.pagerButtons}>
            <Button variant="secondary" disabled={page <= 1} onClick={() => update({ page: page > 2 ? String(page - 1) : null })}><ChevronLeft /> Précédent</Button>
            <Button variant="secondary" disabled={page >= last} onClick={() => update({ page: String(page + 1) })}>Suivant <ChevronRight /></Button>
          </div>
        </div>
      )}

      {toDelete && <DeleteDialog product={toDelete} onClose={() => setToDelete(null)} />}
    </div>
  )
}

function DeleteDialog({ product, onClose }: { product: Product; onClose: () => void }) {
  const del = useDeleteProduct()
  const toast = useToast()
  const [error, setError] = useState<string | null>(null)

  const confirm = () =>
    del.mutate(product.id, {
      onSuccess: () => {
        toast.show(`« ${product.name} » supprimé.`, 'success')
        onClose()
      },
      onError: (err) => setError(errorMessage(err)),
    })

  return (
    <Modal
      title="Supprimer le produit"
      subtitle={`${product.name} · ${product.sku ?? '—'}`}
      onClose={onClose}
      width={440}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button onClick={confirm} disabled={del.isPending}>{del.isPending ? 'Suppression…' : 'Supprimer'}</Button>
        </>
      }
    >
      <div className={styles.page}>
        <p className={styles.dialogText}>
          Le produit disparaît du catalogue et ne peut plus être vendu. L'historique des commandes et des mouvements de stock
          est conservé.
        </p>
        {error && <Alert>{error}</Alert>}
      </div>
    </Modal>
  )
}
