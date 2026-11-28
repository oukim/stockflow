import { MapPin, Star, UserRound } from 'lucide-react'
import { useMoney } from '../../api/reference'
import type { components } from '../../api/schema'
import { formatNumber, initials } from '../../lib/format'
import { Avatar } from '../../ui/Logo'
import styles from './dashboard.module.css'

type CustomerStats = components['schemas']['CustomerStats']

/**
 * Données clients du mois (bloc `customers` de GET /stats/dashboard) : commandes livrées.
 * Un client = un numéro de téléphone (l'API normalise les différentes saisies).
 */
export function CustomersSection({ c, monthName }: { c: CustomerStats; monthName: string }) {
  const money = useMoney()
  const pct = (n: number) => (c.clients ? `${(n / c.clients) * 100}%` : '0%')
  const cityMax = Math.max(1, ...c.top_cities.map((t) => t.orders))

  return (
    <div className={styles.row2} data-testid="customers-section">
      <section className={`${styles.card} ${styles.stack}`} aria-labelledby="clients-title">
        <h2 id="clients-title" className={styles.h2}><UserRound />Clients — {monthName}</h2>
        <div className={styles.rateRow}>
          <span className={styles.rate} data-testid="clients-count">{formatNumber(c.clients)}</span>
          <span className={styles.sub}>client{c.clients > 1 ? 's' : ''} livré{c.clients > 1 ? 's' : ''}</span>
        </div>
        <div className={styles.split} role="img" aria-label={`${c.new_clients} nouveaux, ${c.returning_clients} fidèles`}>
          <div className={styles.revenue} style={{ width: pct(c.new_clients) }} />
          <div className={styles.marginBar} style={{ width: pct(c.returning_clients) }} />
        </div>
        <div className={styles.splitLegend}>
          <span className={styles.legendItem}><span className={`${styles.swatch} ${styles.revenue}`} />{formatNumber(c.new_clients)} nouveaux</span>
          <span className={styles.legendItem}><span className={`${styles.swatch} ${styles.marginBar}`} />{formatNumber(c.returning_clients)} fidèles</span>
        </div>
        <p className={styles.note}>
          {c.returning_rate === null
            ? `Aucun client livré en ${monthName}.`
            : `${formatNumber(c.returning_rate)} % de clients fidèles, déjà livrés avant ${monthName}. Un client est reconnu à son numéro de téléphone.`}
        </p>
      </section>

      <section className={styles.card} aria-labelledby="top-clients-title">
        <h2 id="top-clients-title" className={styles.h2} style={{ marginBottom: 14 }}><Star />Top clients</h2>
        <div className={styles.list}>
          {c.top_customers.map((t) => (
            <div key={t.rank} className={styles.customerRow} data-testid="top-customer">
              <Avatar initials={initials(t.name)} />
              <span className={styles.alertText}>
                <span className={styles.alertName}>{t.name}</span>
                <a className={styles.phone} href={`tel:${t.phone.replace(/\s/g, '')}`}>{t.phone}</a>
              </span>
              <span className={styles.customerFigures}>
                <span className={styles.topRevenueStrong}>{money(t.revenue)}</span>
                <span className={styles.sub}>{t.orders} commande{t.orders > 1 ? 's' : ''}</span>
              </span>
            </div>
          ))}
          {c.top_customers.length === 0 && <span className={styles.empty}>Aucun client livré en {monthName}.</span>}
        </div>
      </section>

      <section className={styles.card} aria-labelledby="top-cities-title">
        <h2 id="top-cities-title" className={styles.h2} style={{ marginBottom: 16 }}><MapPin />Top villes</h2>
        <div className={styles.top}>
          {c.top_cities.map((t) => (
            <div key={t.rank} className={styles.topRow} data-testid="top-city">
              <span className={styles.rank}>{t.rank}</span>
              <div className={styles.topMain}>
                <div className={styles.topLine}>
                  <span className={styles.topName}>{t.city}</span>
                  <span className={styles.topQty}>{formatNumber(t.orders)} cmd.</span>
                </div>
                <div className={styles.track}>
                  <div className={styles.fill} style={{ width: `${(t.orders / cityMax) * 100}%` }} />
                </div>
              </div>
              <span className={styles.topRevenue}>{money(t.revenue)}</span>
            </div>
          ))}
          {c.top_cities.length === 0 && <span className={styles.empty}>Aucune livraison en {monthName}.</span>}
        </div>
      </section>
    </div>
  )
}
