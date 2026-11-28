import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { MONTH_PARAM, useDashboardMonth } from '../features/dashboard/month'
import { currentMonthKey, monthLabel, shiftMonth } from '../lib/format'
import { useUrlState } from '../lib/useUrlState'
import styles from './AppLayout.module.css'

/**
 * Pastille du mois (header). Sur le dashboard, elle pilote le mois affiché (?mois=AAAA-MM) ;
 * ailleurs, elle indique simplement le mois en cours.
 */
export function MonthPill() {
  const { pathname } = useLocation()
  const month = useDashboardMonth()
  const [, update] = useUrlState()
  const current = currentMonthKey()

  if (pathname !== '/dashboard') {
    return (
      <div className={styles.month}>
        <CalendarDays className={styles.monthIcon} />
        {monthLabel(current)}
      </div>
    )
  }

  const go = (key: string) => update({ [MONTH_PARAM]: key === current ? null : key }, { push: true })
  return (
    <div className={`${styles.month} ${styles.monthNav}`} role="group" aria-label="Mois affiché">
      <button type="button" className={styles.monthArrow} onClick={() => go(shiftMonth(month, -1))} aria-label="Mois précédent"><ChevronLeft /></button>
      <CalendarDays className={styles.monthIcon} />
      <span aria-live="polite" data-testid="month-label">{monthLabel(month)}</span>
      <button
        type="button"
        className={styles.monthArrow}
        onClick={() => go(shiftMonth(month, 1))}
        disabled={month >= current}
        aria-label="Mois suivant"
      >
        <ChevronRight />
      </button>
    </div>
  )
}
