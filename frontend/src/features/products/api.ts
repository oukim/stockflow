import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap } from '../../api/client'
import { ApiError } from '../../api/errors'
import type { components } from '../../api/schema'
import type { Product } from '../../api/types'

type Schemas = components['schemas']
export type ProductCreate = Schemas['ProductCreate']
export type ProductUpdate = Schemas['ProductUpdate']
export type VariantIn = Schemas['VariantIn']
export type Category = Schemas['CategoryOut']
export type ProductImage = Schemas['ImageOut']
export type StockStatus = Product['stock_status']
export type ProductSort = 'name' | '-created_at' | 'stock' | '-stock' | 'price' | '-price'

export type ProductListParams = {
  category_id?: number
  q?: string
  stock_status?: StockStatus
  sort: ProductSort
  page: number
}

export const PRODUCTS_PAGE_SIZE = 48

export const productKeys = {
  all: ['products'] as const,
  list: (p: ProductListParams) => ['products', 'list', p] as const,
  detail: (id: number) => ['products', 'detail', id] as const,
  categories: ['categories'] as const,
}

export function useCategories() {
  return useQuery({
    queryKey: productKeys.categories,
    queryFn: () => unwrap(api.GET('/api/categories')),
    staleTime: 5 * 60_000,
  })
}

/** Nom de catégorie comparé sans tenir compte de la casse ni des espaces en trop. */
export function categoryKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr')
}

/**
 * Catégorie saisie librement dans la fiche produit : renvoie l'id de la catégorie existante de même
 * nom, sinon la crée (POST /categories). Vide → null (sans catégorie).
 */
export async function resolveCategory(name: string, known: Category[]): Promise<number | null> {
  const clean = name.trim().replace(/\s+/g, ' ')
  if (!clean) return null
  const find = (list: Category[]) => list.find((c) => categoryKey(c.name) === categoryKey(clean))?.id
  const existing = find(known)
  if (existing !== undefined) return existing
  try {
    return (await unwrap(api.POST('/api/categories', { body: { name: clean, position: 0 } }))).id
  } catch (err) {
    // Créée entre-temps (autre onglet, autre vendeur) : on la retrouve.
    if (err instanceof ApiError && err.code === 'category_exists') {
      const again = find(await unwrap(api.GET('/api/categories')))
      if (again !== undefined) return again
    }
    throw err
  }
}

export function useProducts(p: ProductListParams) {
  return useQuery({
    queryKey: productKeys.list(p),
    queryFn: () =>
      unwrap(
        api.GET('/api/products', {
          params: {
            query: {
              category_id: p.category_id,
              q: p.q || undefined,
              stock_status: p.stock_status,
              sort: p.sort,
              page: p.page,
              page_size: PRODUCTS_PAGE_SIZE,
            },
          },
        }),
      ),
    placeholderData: keepPreviousData,
  })
}

const fetchProduct = (id: number) => unwrap(api.GET('/api/products/{product_id}', { params: { path: { product_id: id } } }))

export function useProduct(id: number | null) {
  return useQuery({
    queryKey: productKeys.detail(id ?? 0),
    queryFn: () => fetchProduct(id!),
    enabled: id !== null,
  })
}

/** Lecture fraîche (sans cache) : contrôle du stock juste avant d'enregistrer. */
export function useFetchFreshProduct() {
  const qc = useQueryClient()
  return (id: number) => qc.fetchQuery({ queryKey: productKeys.detail(id), queryFn: () => fetchProduct(id), staleTime: 0 })
}

/** Produits, catégories (compteurs), commandes (libellés) et dashboard dépendent du catalogue. */
function useInvalidateCatalog() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: productKeys.all })
    void qc.invalidateQueries({ queryKey: productKeys.categories })
  }
}

export function useCreateProduct() {
  const invalidate = useInvalidateCatalog()
  return useMutation({
    mutationFn: (body: ProductCreate) => unwrap(api.POST('/api/products', { body })),
    onSuccess: invalidate,
  })
}

export function useUpdateProduct(id: number) {
  const qc = useQueryClient()
  const invalidate = useInvalidateCatalog()
  return useMutation({
    mutationFn: (body: ProductUpdate) =>
      unwrap(api.PATCH('/api/products/{product_id}', { params: { path: { product_id: id } }, body })),
    onSuccess: (p) => {
      qc.setQueryData(productKeys.detail(p.id), p)
      invalidate()
    },
  })
}

export function useDeleteProduct() {
  const invalidate = useInvalidateCatalog()
  return useMutation({
    mutationFn: (id: number) => unwrap(api.DELETE('/api/products/{product_id}', { params: { path: { product_id: id } } })),
    onSuccess: invalidate,
  })
}

/** POST /products/{id}/images en multipart (champ `file`). */
export function uploadImage(productId: number, file: File): Promise<ProductImage> {
  const form = new FormData()
  form.append('file', file)
  return unwrap(
    api.POST('/api/products/{product_id}/images', {
      params: { path: { product_id: productId } },
      // FormData transmis tel quel : le navigateur pose Content-Type et la frontière multipart.
      body: form as unknown as Schemas['Body_upload_image_api_products__product_id__images_post'],
    }),
  )
}

export function deleteImage(productId: number, imageId: number): Promise<unknown> {
  return unwrap(
    api.DELETE('/api/products/{product_id}/images/{image_id}', {
      params: { path: { product_id: productId, image_id: imageId } },
    }),
  )
}

/** Seuil d'alerte stock (réglage boutique, gérant uniquement). */
export function updateLowStockThreshold(value: number) {
  return unwrap(api.PATCH('/api/settings', { body: { low_stock_threshold: value } }))
}
