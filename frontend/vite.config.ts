import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Port 5173 : origine autorisée par CORS_ORIGINS côté backend.
// Proxy /api et /media → API locale : utilisé par `npm run dev:mobile` (test depuis un téléphone
// du même réseau). Le navigateur ne parle qu'au serveur Vite, donc pas de CORS à configurer.
// Modes « mobile » (dev depuis un téléphone), « production » (npm run build) et « deploy »
// (image Docker, deploy/caddy/Dockerfile) : VITE_API_ORIGIN est forcé à vide, les appels restent
// relatifs (/api, /media) et passent par le proxy (Vite en dev, Caddy en production), quel que soit
// le contenu des fichiers .env.
const SAME_ORIGIN_MODES = ['mobile', 'production', 'deploy']

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  define: SAME_ORIGIN_MODES.includes(mode) ? { 'import.meta.env.VITE_API_ORIGIN': JSON.stringify('') } : {},
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': 'http://localhost:8000',
      '/media': 'http://localhost:8000',
    },
  },
}))
