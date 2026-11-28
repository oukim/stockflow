import type { components } from './schema'

type Schemas = components['schemas']

export type User = Schemas['UserOut']
export type Role = Schemas['Role']
export type Permissions = Schemas['Permissions']
export type TokenOut = Schemas['TokenOut']
export type SearchHit = Schemas['SearchHit']
export type SearchResults = Schemas['SearchResults']
export type Settings = Schemas['SettingsOut']

export type OrderStatus = Schemas['OrderStatus']
export type OrderSource = Schemas['OrderSource']
export type OrderListItem = Schemas['OrderListItem']
export type Order = Schemas['OrderOut']
export type OrderItem = Schemas['OrderItemOut']
export type OrderEvent = Schemas['OrderEventOut']
export type OrderCreate = Schemas['OrderCreate']
export type OrderUpdate = Schemas['OrderUpdate']
export type OrderItemIn = Schemas['OrderItemIn']
/** `restock` a une valeur par défaut côté API (true) : openapi-typescript le marque requis à tort. */
export type StatusChangeIn = Omit<Schemas['StatusChangeIn'], 'restock'> & { restock?: boolean }
export type OrderEventIn = Schemas['OrderEventIn']
export type Board = Schemas['Board']
export type BoardColumn = Schemas['BoardColumn']
export type OrdersPage = Schemas['Page_OrderListItem_']

export type Product = Schemas['ProductOut']
export type Variant = Schemas['VariantOut']

/**
 * GET /meta : la réponse n'est pas décrite dans openapi.json (schéma vide).
 * Typée ici d'après la réponse réelle de l'API.
 */
export type Meta = {
  order_statuses: { value: OrderStatus; label: string; transitions: OrderStatus[] }[]
  order_sources: { value: OrderSource; label: string }[]
  event_types: { value: string; label: string }[]
  sizes: string[]
  colors: { name: string; hex: string }[]
  currencies: string[]
}
