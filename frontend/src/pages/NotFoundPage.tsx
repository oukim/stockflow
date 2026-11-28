import { House, MapPinOff } from 'lucide-react'
import { Link } from 'react-router-dom'
import { EmptyState } from '../ui/EmptyState'

export function NotFoundPage() {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <EmptyState icon={MapPinOff}>Cette page n'existe pas.</EmptyState>
      <Link to="/" style={{ alignSelf: 'center' }}><House /> Retour à l'accueil</Link>
    </section>
  )
}
