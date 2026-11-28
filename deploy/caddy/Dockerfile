# Image du serveur web : build de l'application React, puis service par Caddy (HTTPS automatique).
# Contexte de build : frontend/ (voir docker-compose.prod.yml) ; Caddyfile : contexte « caddyconf ».
# L'API est appelée sur la même origine (/api, /media relayés par Caddy) : pas de CORS.

# 1. Build du frontend
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Mode « deploy » : VITE_API_ORIGIN forcé à vide (appels relatifs /api), voir vite.config.ts.
# Garde-fou : le build échoue si une adresse d'API locale (localhost:8000, 127.0.0.1:…) s'y trouve.
# (« http://localhost » sans port est une base interne de react-router pour analyser les URL.)
RUN npx tsc -b && npx vite build --mode deploy \
 && if grep -rlE "(localhost|127\.0\.0\.1):[0-9]" dist; then echo "ERREUR : adresse locale dans le build" >&2; exit 1; fi

# 2. Service des fichiers par Caddy
FROM caddy:2-alpine
COPY --from=caddyconf Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
