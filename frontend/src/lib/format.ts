/** Fuseau d'affichage des dates (l'API renvoie de l'UTC). */
export const TIME_ZONE = 'Africa/Casablanca'

/** Montant : nombre JSON formaté fr-FR, suivi de la devise de GET /settings. */
export function formatMoney(amount: number, currency: string): string {
  return `${amount.toLocaleString('fr-FR')} ${currency}`
}

export function formatDateTime(iso: string, options?: Intl.DateTimeFormatOptions): string {
  return new Date(iso).toLocaleString('fr-FR', { timeZone: TIME_ZONE, dateStyle: 'medium', timeStyle: 'short', ...options })
}

/** Date courte : « 12 sept. 2026, 09:14 ». */
export function formatShortDateTime(iso: string): string {
  return new Date(iso).toLocaleString('fr-FR', {
    timeZone: TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

/** Date sans heure : « 12 sept. ». */
export function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('fr-FR', { timeZone: TIME_ZONE, day: 'numeric', month: 'short' })
}

function dayKey(d: Date): string {
  return d.toLocaleDateString('en-CA', { timeZone: TIME_ZONE }) // AAAA-MM-JJ
}

/** Rappel programmé : « 16:00 » aujourd'hui, « demain 10:30 », sinon « 14 sept. 10:30 ». */
export function formatCallTime(iso: string, now = new Date()): string {
  const d = new Date(iso)
  const time = d.toLocaleTimeString('fr-FR', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' })
  if (dayKey(d) === dayKey(now)) return time
  if (dayKey(d) === dayKey(new Date(now.getTime() + 86_400_000))) return `demain ${time}`
  return `${formatShortDate(iso)} ${time}`
}

/** Âge d'une commande : « il y a 40 min », « il y a 2 h », « hier », « il y a 3 j ». */
export function relativeAge(iso: string, now = new Date()): string {
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60_000))
  if (minutes < 1) return "à l'instant"
  if (minutes < 60) return `il y a ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24 && dayKey(new Date(iso)) === dayKey(now)) return `il y a ${hours} h`
  const yesterday = dayKey(new Date(now.getTime() - 86_400_000))
  if (dayKey(new Date(iso)) === yesterday) return 'hier'
  const days = Math.max(1, Math.round(hours / 24))
  return `il y a ${days} j`
}

/** Décalage (ms) du fuseau de la boutique à un instant donné. */
function zoneOffset(utcMs: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs))
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value)
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - utcMs
}

/** Valeur d'un <input type="datetime-local">, lue comme heure de Casablanca → ISO UTC. */
export function zonedInputToIso(value: string): string {
  const [date, time] = value.split('T')
  const [y, m, d] = date!.split('-').map(Number)
  const [hh, mm] = time!.split(':').map(Number)
  const asUtc = Date.UTC(y!, m! - 1, d!, hh!, mm!)
  let utc = asUtc - zoneOffset(asUtc)
  utc = asUtc - zoneOffset(utc) // second passage : changement d'heure
  return new Date(utc).toISOString()
}

/** Instant → valeur pour <input type="datetime-local"> en heure de Casablanca. */
export function isoToZonedInput(date: Date): string {
  const local = new Date(date.getTime() + zoneOffset(date.getTime()))
  return local.toISOString().slice(0, 16)
}

/** « Septembre 2026 » : mois courant dans le fuseau de la boutique. */
export function currentMonthLabel(now = new Date()): string {
  return monthLabel(currentMonthKey(now))
}

// ------------------------------------------------------------------ mois « AAAA-MM »

export const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/

/** Mois courant « AAAA-MM » dans le fuseau de la boutique (paramètre `month` de /stats/dashboard). */
export function currentMonthKey(now = new Date()): string {
  return dayKey(now).slice(0, 7)
}

export function shiftMonth(key: string, delta: number): string {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(Date.UTC(y!, m! - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** « 2026-09 » → « Septembre 2026 » (ou « septembre » sans l'année). */
export function monthLabel(key: string, { year = true, capital = true } = {}): string {
  const [y, m] = key.split('-').map(Number)
  const label = new Date(Date.UTC(y!, m! - 1, 15)).toLocaleDateString('fr-FR', {
    month: 'long', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC',
  })
  return capital ? label.charAt(0).toUpperCase() + label.slice(1) : label
}

/**
 * Période de comparaison du dashboard (`compared_to`) : « août » pour un mois complet,
 * « 1–23 août » quand la comparaison se fait à durée égale (mois en cours).
 */
export function comparedToLabel(range: { from: string; to: string }): string {
  const from = new Date(`${range.from}T12:00:00Z`)
  const to = new Date(`${range.to}T12:00:00Z`)
  const lastDay = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 0)).getUTCDate()
  const month = to.toLocaleDateString('fr-FR', { month: 'long', timeZone: 'UTC' })
  if (from.getUTCDate() === 1 && to.getUTCDate() === lastDay && from.getUTCMonth() === to.getUTCMonth()) return month
  return `${from.getUTCDate()}–${to.getUTCDate()} ${month}`
}

/** Nombre fr-FR : « 136 528 », « 77,9 ». */
export function formatNumber(n: number, maxDecimals = 1): string {
  return n.toLocaleString('fr-FR', { maximumFractionDigits: maxDecimals })
}

/** « Yassine Benali » → « YB ». */
export function initials(fullName: string): string {
  return fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
}

export const ROLE_LABELS = { manager: 'Gérant', seller: 'Vendeur' } as const
