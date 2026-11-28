import { useCallback, useState } from 'react'
import { Outlet, useLocation, useMatches, useNavigate } from 'react-router-dom'
import { OrderFormModal } from '../features/orders/OrderForm'
import { orderPanelPath } from '../features/orders/urls'
import styles from './AppLayout.module.css'
import { BottomNav } from './BottomNav'
import { MonthPill } from './MonthPill'
import { PageMetaContext, type PageMeta } from './pageMeta'
import { SearchBox } from './SearchBox'
import { Sidebar } from './Sidebar'

/** Métadonnées d'une route, lues par le header (`handle` de React Router). */
export type PageHandle = { title: string; subtitle?: string | (() => string) }

function usePageHandle(): PageHandle | undefined {
  const matches = useMatches()
  for (let i = matches.length - 1; i >= 0; i--) {
    const h = matches[i]!.handle as PageHandle | undefined
    if (h?.title) return h
  }
  return undefined
}

function Header({ override }: { override: PageMeta }) {
  const page = usePageHandle()
  const subtitle = override.subtitle ?? (typeof page?.subtitle === 'function' ? page.subtitle() : page?.subtitle)
  return (
    <header className={styles.header}>
      <div className={styles.titles}>
        <h1 className={styles.title}>{override.title ?? page?.title ?? 'StockFlow'}</h1>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      </div>
      <div className={styles.tools}>
        <SearchBox />
        <MonthPill />
      </div>
    </header>
  )
}

export function AppLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const [saleOpen, setSaleOpen] = useState(false)
  const [meta, setMeta] = useState<PageMeta>({})
  const closeSale = useCallback(() => setSaleOpen(false), [])
  const recordSale = useCallback(() => setSaleOpen(true), [])

  return (
    <PageMetaContext.Provider value={setMeta}>
      <div className={styles.app}>
        {/* PC : barre latérale ; tablette : rail d'icônes ; téléphone : onglets en bas */}
        <Sidebar onRecordSale={recordSale} />
        <div className={styles.main}>
          <Header override={meta} />
          <main className={styles.content}>
            <Outlet />
          </main>
        </div>
        <BottomNav onRecordSale={recordSale} />

        {saleOpen && (
          <OrderFormModal
            kind="create"
            onClose={closeSale}
            onCreated={(order) => navigate(orderPanelPath(order.id, location))}
          />
        )}
      </div>
    </PageMetaContext.Provider>
  )
}
