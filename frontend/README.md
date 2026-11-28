# StockFlow — frontend

React + TypeScript + Vite, React Router, TanStack Query. Spécification : `../FRONTEND_HANDOFF.md`.

## Démarrer

```bash
cp .env.example .env.local   # VITE_API_ORIGIN=http://localhost:8000
npm install
npm run dev                  # http://localhost:5173 (origine autorisée par CORS)
```

Le backend doit tourner (voir `../backend/CLAUDE.md`).

## Scripts

- `npm run gen:api` : régénère `src/api/schema.d.ts` depuis `../backend/docs/openapi.json`
- `npm run typecheck`, `npm run build`, `npm run lint`

## Repères

- `src/api/client.ts` : client unique (`api.GET/POST…` typés + `unwrap()` qui lève une `ApiError`).
  Il ajoute le jeton Bearer et termine la session sur un 401 ou sur `account_suspended`.
  Sur `403 password_change_required`, il met à jour l'utilisateur, ce qui redirige vers `/mot-de-passe`.
  `downloadFile()` sert pour les exports authentifiés.
- `src/api/errors.ts` : `ApiError {status, code, message, details}`, `fieldErrors` pour les 422.
- `src/auth/` : session (localStorage si « Rester connecté », sinon sessionStorage), `useAuth()`, gardes de routes.
  Le changement de mot de passe obligatoire est imposé par le routeur et par l'API (`password_change_required`).
- `src/styles/tokens.css` : tokens de design de la maquette.
- `src/ui/icons.tsx` : icônes (Lucide) des écrans, statuts et sources de commande ; `src/ui/EmptyState.tsx` pour les listes vides.
- `src/layout/` : barre latérale (PC, rail d'icônes sur tablette) et `BottomNav` (onglets du téléphone, < 768 px) ;
  la navigation par rôle est définie une seule fois dans `nav.ts`.
- `src/router.tsx` : routes en français. Le titre et le sous-titre du header viennent de `handle`.
