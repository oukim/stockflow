import { useSearchParams } from 'react-router-dom'
import { currentMonthKey, MONTH_KEY } from '../../lib/format'

/** Paramètre d'URL du mois affiché sur le dashboard (?mois=AAAA-MM). */
export const MONTH_PARAM = 'mois'

/** Mois affiché : celui de l'URL s'il est valide et pas dans le futur, sinon le mois en cours. */
export function useDashboardMonth(): string {
  const [params] = useSearchParams()
  const current = currentMonthKey()
  const asked = params.get(MONTH_PARAM)
  return asked && MONTH_KEY.test(asked) && asked <= current ? asked : current
}
