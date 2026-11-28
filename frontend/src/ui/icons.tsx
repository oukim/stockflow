/**
 * Icônes de l'application : Lucide (trait fin, homogène) + logos simplifiés des réseaux sociaux.
 *
 * Taille : une icône suit la taille du texte qui l'entoure (1.15em, voir global.css). Pour la
 * forcer, définir `--icon-size` sur un parent. Elles sont décoratives (aria-hidden) : le texte
 * ou l'aria-label du bouton porte le sens.
 */
import {
  CircleCheck,
  CircleX,
  Ellipsis,
  Globe,
  Hourglass,
  LayoutDashboard,
  Package,
  PackageCheck,
  Phone,
  Receipt,
  ShoppingBag,
  Undo2,
  UserRound,
  UsersRound,
  type LucideIcon,
  type LucideProps,
} from 'lucide-react'
import type { OrderSource, OrderStatus } from '../api/types'

/** Écrans de la navigation (barre latérale, onglets du téléphone). */
export const NAV_ICONS: Record<string, LucideIcon> = {
  '/dashboard': LayoutDashboard,
  '/produits': Package,
  '/commandes': ShoppingBag,
  '/ventes': Receipt,
  '/clients': UserRound,
  '/equipe': UsersRound,
}

/** Statuts de commande : même icône dans les pastilles, le Kanban et le panneau. */
export const STATUS_ICONS: Record<OrderStatus, LucideIcon> = {
  pending: Hourglass,
  confirmed: CircleCheck,
  delivered: PackageCheck,
  cancelled: CircleX,
  returned: Undo2,
}

// ------------------------------------------------------------------ sources
// Logos des réseaux sociaux redessinés au trait, sur la grille 24 × 24 de Lucide.
type SvgProps = LucideProps & { title?: string }

function Glyph({ children, className, title, ...rest }: SvgProps & { children: React.ReactNode }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={['lucide', className].filter(Boolean).join(' ')}
      {...rest}
    >
      {title && <title>{title}</title>}
      {children}
    </svg>
  )
}

const Instagram = (p: SvgProps) => (
  <Glyph {...p}>
    <rect x="3" y="3" width="18" height="18" rx="5" />
    <circle cx="12" cy="12" r="4" />
    <circle cx="17.3" cy="6.7" r="0.6" fill="currentColor" />
  </Glyph>
)

const TikTok = (p: SvgProps) => (
  <Glyph {...p}>
    <path d="M14.5 3v11.6a4.1 4.1 0 1 1-4.1-4.1" />
    <path d="M14.5 3a5 5 0 0 0 5 5" />
  </Glyph>
)

const Snapchat = (p: SvgProps) => (
  <Glyph {...p}>
    <path d="M12 3.2c-2.9 0-4.8 2.1-4.8 5v2.4l-1.7.6c-.4.2-.4.6 0 .8l1.4.6c-.5 1.5-1.6 2.8-3.1 3.4-.3.1-.3.5 0 .6l1.6.5.4 1.2 1.8-.1c.9.2 1.7 1.6 4.4 1.6s3.5-1.4 4.4-1.6l1.8.1.4-1.2 1.6-.5c.3-.1.3-.5 0-.6-1.5-.6-2.6-1.9-3.1-3.4l1.4-.6c.4-.2.4-.6 0-.8l-1.7-.6V8.2c0-2.9-1.9-5-4.8-5Z" />
  </Glyph>
)

const WhatsApp = (p: SvgProps) => (
  <Glyph {...p}>
    <path d="M3.5 20.5l1.3-4A8.5 8.5 0 1 1 8 19.5Z" />
    <path d="M9 8.6c.1 3.4 2.9 6.2 6.4 6.4l1-1.4-2-1-.9.7a4.8 4.8 0 0 1-2.2-2.2l.7-.9-1-2Z" />
  </Glyph>
)

const SOURCE_ICONS: Record<OrderSource, (p: SvgProps) => React.ReactNode> = {
  instagram: Instagram,
  tiktok: TikTok,
  snapchat: Snapchat,
  whatsapp: WhatsApp,
  website: ({ title, ...p }) => <Globe aria-hidden="true" {...p}>{title && <title>{title}</title>}</Globe>,
  phone: ({ title, ...p }) => <Phone aria-hidden="true" {...p}>{title && <title>{title}</title>}</Phone>,
  other: ({ title, ...p }) => <Ellipsis aria-hidden="true" {...p}>{title && <title>{title}</title>}</Ellipsis>,
}

/** Icône d'une source de commande (Instagram, TikTok, Snapchat, WhatsApp, site, téléphone, autre). */
export function SourceIcon({ source, ...rest }: SvgProps & { source: OrderSource }) {
  const Icon = SOURCE_ICONS[source] ?? SOURCE_ICONS.other
  return <Icon {...rest} />
}
