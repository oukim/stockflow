import { createContext, useContext, useEffect } from 'react'

export type PageMeta = { title?: string; subtitle?: string }

/** Permet à une page de remplacer le titre / sous-titre du header par des données chargées. */
export const PageMetaContext = createContext<(meta: PageMeta) => void>(() => {})

export function usePageMeta({ title, subtitle }: PageMeta): void {
  const set = useContext(PageMetaContext)
  useEffect(() => {
    set({ title, subtitle })
  }, [set, title, subtitle])
  useEffect(() => () => set({}), [set])
}

export function usePageSubtitle(subtitle: string | undefined): void {
  usePageMeta({ subtitle })
}
