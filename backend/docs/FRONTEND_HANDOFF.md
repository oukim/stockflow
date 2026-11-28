# Passation frontend — StockFlow (Stock & ventes COD)

Ce document décrit tout ce qu'il faut pour construire le frontend sur ce
backend. La maquette de référence est le fichier `Stock___Ventes_COD_dc.html`.
Chaque écran y est reproduit, **sauf la section Shopify**, qui est hors
périmètre. Il faut donc retirer l'entrée « Shopify » de la navigation et le
bloc « Publier sur Shopify » du formulaire produit.

- **Base URL** : `http://localhost:8000/api` (variable `VITE_API_URL` ou équivalent).
- **Contrat complet** : `docs/openapi.json`. Il est conseillé de générer les types TypeScript avec `npx openapi-typescript docs/openapi.json -o src/api/schema.d.ts`.
- **Swagger** : http://localhost:8000/docs
- **CORS** : `http://localhost:5173` et `:3000` sont autorisés (`CORS_ORIGINS`).

## 1. Conventions de l'API

**Authentification.** `POST /auth/login` renvoie `{access_token, expires_at, user}`. Il faut ensuite envoyer `Authorization: Bearer <token>` sur chaque requête. Le champ `remember` correspond à la case « Rester connecté » : 30 jours si coché, 12 h sinon.

**Erreurs.** Elles ont toujours la même forme :

```json
{"error": {"code": "insufficient_stock", "message": "Stock insuffisant pour …", "details": {…}}}
```

- `message` est en français et peut être affiché tel quel dans un toast.
- `code` est stable et sert à la logique de l'interface.
- Pour une erreur `422 validation_error`, `details` vaut `[{field, message}]`, ce qui permet de surligner les champs du formulaire.

Codes à gérer spécifiquement :

| Code | Réaction de l'interface |
|---|---|
| `401` (`unauthorized`, `token_expired`) | vider la session, retour au login |
| `403 account_suspended` | déconnecter et afficher le message |
| `403 password_change_required` | mot de passe provisoire : rediriger vers l'écran de changement (seuls `GET /auth/me`, `POST /auth/change-password` et `POST /auth/logout-all` restent permis) |
| `429 too_many_attempts` (connexion) | afficher le message (il indique quand réessayer, voir aussi l'en-tête `Retry-After`) |
| `403 forbidden` | action non autorisée (normalement déjà masquée) |
| `409 insufficient_stock` | remettre la carte Kanban à sa place, afficher le message |
| `409 invalid_transition` | idem |
| `409 sku_taken`, `username_taken` | erreur sur le champ concerné |

**Annulation automatique.** Une commande en attente porte `expires_at` : l'API l'annule automatiquement à cette heure si elle n'est pas confirmée (24 h, ou 2 h après le dernier rappel programmé). Afficher le compte à rebours sur la carte Kanban et dans le panneau. `expires_at` vaut `null` pour les autres statuts.

**Montants.** Ce sont des nombres JSON. Ils se formatent avec `toLocaleString('fr-FR')` suivi de la devise de `GET /settings` (`currency` : MAD, DZD, TND ou EUR).

**Dates.** Elles sont en ISO 8601 UTC et s'affichent dans le fuseau `Africa/Casablanca`.

**Pagination.** Les listes paginées renvoient `{items, total, page, page_size}` et acceptent les paramètres `?page=&page_size=`.

**Libellés et référentiels.** `GET /meta` fournit :
- les statuts, avec leurs libellés FR et leurs transitions autorisées ;
- les sources de commande ;
- les tailles ;
- les couleurs avec leur code hex ;
- les devises.

Le frontend n'a donc pas besoin de coder ces listes en dur.

## 2. Rôles et droits

`user.role` vaut `manager` ou `seller`. L'objet `user.permissions` contient :

| Droit | Ce qu'il débloque dans l'interface |
|---|---|
| `can_edit_products` | boutons « Nouveau produit », « Modifier », ajustement de stock |
| `can_manage_orders` | « Enregistrer une vente », Confirmer / Annuler, glisser-déposer Kanban, ajout au suivi, suppression d'une commande en attente ou annulée |
| `can_delete_products` | bouton « Suppr. » |

Pour le gérant, tous les droits sont à `true`.

**Prix d'achat, coûts et marges : gérant uniquement** (ce n'est pas un droit accordable). Pour un vendeur, l'API renvoie `null` pour `buy_price`, `margin`, `margin_pct`, `cost_missing`, `unit_cost`, `line_margin` et la marge des ventes, et l'export CSV n'a pas de colonne Marge : afficher « — » (comme `showMargins` dans la maquette).

**Commandes et ventes : visibles par tous les comptes** (liste, Kanban, export, détail, recherche, page Ventes). Un vendeur ayant `can_manage_orders` peut traiter toutes les commandes, pas seulement les siennes.

**Navigation selon le rôle** (sans Shopify) :
- **Gérant** : Dashboard, Produits, Commandes, Ventes, Clients, Équipe. Page d'accueil : Dashboard.
- **Vendeur** : Produits, Commandes, Ventes. Page d'accueil : Commandes.

Si `user.must_change_password` vaut `true` (compte créé ou mot de passe réinitialisé), il faut forcer l'écran de changement de mot de passe (`POST /auth/change-password`).

Les deux cartes « Gérant / Vendeur » de l'écran de connexion sont purement visuelles : c'est le compte qui détermine le rôle.

## 3. Écran par écran

### Connexion
- `POST /auth/login` avec `{username, password, remember}`.
- « Mot de passe oublié ? » affiche simplement : « Demandez au gérant de réinitialiser votre mot de passe ».

### Header
- Barre de recherche : `GET /search?q=` (2 caractères minimum, avec debounce). Elle renvoie `{products[], orders[]}` ; un clic ouvre la fiche produit ou le panneau commande.
- Pastille « Septembre 2026 » : mois affiché sur le dashboard (paramètre `month=AAAA-MM`).

### Barre latérale
- Badge « Commandes » : `pending_count` de `GET /stats/dashboard` pour le gérant, ou `total` de `GET /orders?status=pending&page_size=1` pour tous les rôles.
- Actions rapides : « Enregistrer une vente » (modale, voir plus bas) et « Nouveau produit ».
- Bloc utilisateur (initiales, nom, rôle) : données de `/auth/me`. Bouton ⏻ : on supprime le jeton côté client ; `POST /auth/logout-all` coupe toutes les sessions.

### Dashboard (gérant) — `GET /stats/dashboard?month=AAAA-MM`
- **4 KPI** : tableau `kpis[]` avec `key`, `label`, `value`, `previous`, `delta_pct` ou `delta_points`, et `unit`.
  - « vs août » vient de `compared_to.from` / `compared_to.to` : pour le mois en cours, la comparaison se fait à durée égale.
  - Le KPI `margin` est réservé au gérant (le Dashboard l'est aussi).
  - `delta_pct` peut être `null` si le mois précédent est à 0.
- **Revenu et marge par mois** : `monthly[]` (6 mois) avec `label`, `revenue`, `margin` et `delivered`. La maquette affiche les montants en milliers.
- **Taux de confirmation** : `confirmation` avec `processed`, `confirmed`, `cancelled` et `rate`.
- **Alertes stock** : `low_stock[]` avec un statut `low` ou `out` (pastille « Rupture »).
- **Top produits** : `top_products[]` (rang, nom, quantité, CA).
- **À confirmer aujourd'hui** : `pending_orders[]` (les plus anciennes d'abord). « Voir tout » renvoie vers Commandes.
- **Clients** : `customers` avec `clients`, `new_clients`, `returning_clients`, `returning_rate` (`null` sans client), `top_customers[]` (rang, nom, téléphone, commandes, CA) et `top_cities[]` (rang, ville, commandes, CA). Calculé sur les commandes livrées du mois ; un client = un téléphone normalisé (chiffres seuls, préfixe 212 → 0).

### Produits
- Chips de catégories : `GET /categories` (ajouter « Tous » côté client).
- Liste : `GET /products?category_id=&q=&stock_status=&sort=&page=`. La même réponse sert à la vue Grille et à la vue Liste.
- Champs utiles de la carte : `name`, `category.name`, `variants_summary` (« 3 tailles · 2 coul. »), `sell_price`, `margin`, `margin_pct`, `total_stock` et `stock_status`.
  - Pastilles de stock (maquette) : `out` affiche « Rupture » (`#F6ECEA` / `#9C3527`), `low` affiche « Stock X » (`#FDF3E7` / `#8A5A12`), `ok` affiche « Stock X » (`#F1EAE0` / `#6B6154`).
- Photo : `images[0].url` est un chemin relatif `/media/...`, à préfixer par l'origine de l'API. Sans photo, garder le motif hachuré de la maquette.
- Actions :
  - « Modifier » : `PATCH /products/{id}`.
  - « Suppr. » : `DELETE /products/{id}`, après une confirmation.
- Historique de stock (optionnel) : `GET /products/{id}/movements`.
- Ajustement rapide : `POST /products/{id}/variants/{variantId}/adjust` avec `{delta, note}`.

### Nouveau produit / édition
- Envoi : `POST /products` avec `{name, sku?, category_id, sell_price, buy_price?, description?, variants: [{size, color, color_hex?, stock}]}`.
- Référence (`sku`) **facultative** : champ « Référence (facultatif) ». Vide ou espaces → `null`. Si elle est renseignée : 2 à 40 caractères, mise en majuscules, unique (`409 sku_taken`). En édition, `sku: null` ou `""` retire la référence. Afficher « — » partout où `sku` vaut `null` (liste, grille, fiche, recherche du header : `subtitle` peut valoir `null`).
- Catégorie : saisie libre (pas de liste imposée), avec suggestions des catégories existantes. À l'enregistrement, on réutilise la catégorie de même nom (sans tenir compte des majuscules ni des espaces), sinon on la crée avec `POST /categories`. Un champ vide donne un produit sans catégorie.
- Tailles et couleurs : chips issues de `GET /meta`. Le tableau des variantes correspond au produit cartésien des tailles et couleurs cochées, avec une quantité par ligne.
- Le champ **Prix d'achat** n'est affiché qu'au gérant : l'API refuse un `buy_price` envoyé par un vendeur (403). Un produit créé par un vendeur est alors marqué `cost_missing: true` pour le gérant.
- La « Marge calculée » est calculée côté client : `sell − buy` et `%`.
- En édition, envoyer **la liste complète** des variantes. Celles qui sont retirées sont supprimées, ou désactivées si elles ont déjà été vendues.
- Photos : après création, `POST /products/{id}/images` en multipart (champ `file`). Aucune taille minimale (photos de téléphone) : JPG, PNG, WEBP, HEIC, AVIF, 20 Mo maximum. L'API redresse, réduit à 2000 px et retire les métadonnées. Côté navigateur, réduire la photo avant l'envoi (`preparePhoto.ts`). Erreurs : `413 image_too_large`, `422 invalid_image`. Suppression : `DELETE /products/{id}/images/{imageId}`.

### Commandes
- **Kanban** : `GET /orders/board?q=&mine=&days=30`.
  - Réponse : 5 colonnes `{status, label, count, total, orders[], has_more}`.
  - Les colonnes Livrée, Annulée et Retournée ne montrent que les `days` derniers jours.
  - Carte : `ref`, `created_at` (« il y a 40 min »), `customer_name`, `items_summary`, `city`, `total` et `next_call_at` (rappel programmé, à afficher s'il existe).
  - Boutons Confirmer / Annuler : seulement si `status === 'pending'`.
- **Glisser-déposer** :
  1. N'autoriser le dépôt que dans `meta.order_statuses[x].transitions`.
  2. Appeler `POST /orders/{id}/status` avec `{status}`.
  3. Mise à jour optimiste, avec retour arrière sur 409.
- **Liste** : `GET /orders?status=&q=&seller_id=&mine=&source=&date_from=&date_to=&page=`. `status` est répétable (`?status=pending&status=confirmed`).
- **Exporter** : `GET /orders/export` avec les mêmes filtres. Le jeton est obligatoire, donc passer par `fetch` puis un blob et le télécharger (le nom de fichier est dans `Content-Disposition`). Le CSV est séparé par `;` et s'ouvre directement dans Excel.

### Panneau détail commande — `GET /orders/{id}`
- **Client** : `customer_phone` (en faire un lien `tel:`), `city`, `address` et `source` (libellé via `/meta`).
- **Supprimer** (commande saisie par erreur) : `DELETE /orders/{id}` → 204, avec confirmation. Seulement si `status` vaut `pending` ou `cancelled` et que l'utilisateur a `can_manage_orders` ; sinon `409 order_not_deletable` (`details.status`) — une commande confirmée doit d'abord être annulée. Suppression définitive (articles et suivi), tracée dans le journal d'activité (`order.deleted`).
- **Articles** : `items[]` avec `product_name`, taille, couleur, `quantity` et `line_total`.
- **Totaux** : `subtotal`, `delivery_fee`, `discount`, `total` (« Total à encaisser ») et `margin` (« masquée » si `null`).
- **Suivi** : `events[]` avec `label`, `created_at`, `user_name` et `scheduled_at`. Pour y ajouter un élément, `POST /orders/{id}/events` avec :
  - `{type: "call_no_answer"}` ;
  - `{type: "call_scheduled", scheduled_at}` ;
  - `{type: "note", note}`.
- **Boutons** :
  - Afficher uniquement ceux de `allowed_transitions`.
  - « Confirmer la commande » : `{status: "confirmed"}`.
  - « Annuler » : `{status: "cancelled", cancel_reason}`. Proposer des raisons rapides : injoignable, a changé d'avis, doublon.
  - Commande confirmée : proposer aussi « Livrée » et « Retournée ».
  - Retour : demander « Remettre en stock ? » (`restock`).
- **Modification** : `PATCH /orders/{id}`. Les champs client restent modifiables, mais les articles ne le sont que pour une commande en attente.

### Modale « Enregistrer une vente »
1. Rechercher le produit avec `GET /products?q=` et afficher le stock, et la marge pour le gérant.
2. Taille et couleur viennent de `product.variants` : ne proposer que les combinaisons existantes et afficher leur stock.
3. Envoyer `POST /orders` avec `{customer_name, customer_phone, city, address?, source, items: [{variant_id, quantity}], discount?, delivery_fee?}`.
4. « Total encaissé à la livraison » se prévisualise côté client : `prix × qté + frais de livraison (settings.default_delivery_fee) − remise`. La réponse fait foi.
5. Garder la mention « Le stock est décrémenté à la confirmation ».

### Ventes — `GET /sales/summary?period=` + `GET /sales?period=&page=`
- Filtres : « 7 jours » → `7d`, « 30 jours » → `30d`, « Ce mois » → `month`, « Tout » → `all`.
- Commandes : tous les comptes reçoivent toutes les commandes (liste, Kanban, export, détail, recherche). Le filtre « Mes commandes » (`mine=true`) et le filtre par vendeur (`seller_id`) sont disponibles pour tous.
- Visibilité : tous les comptes voient les ventes de tous les vendeurs (colonne « Vendeur », `seller_name` ; filtre `seller_id` facultatif). La marge reste `null` pour un vendeur.
- KPI : `delivered_orders` pour tous ; `revenue`, `average_basket` et `margin` pour le gérant uniquement (`null` pour un vendeur : ne pas afficher ces cartes). La colonne Montant de la liste reste visible pour tous.
- Lignes : `date`, `order_ref`, `customer_name` (nom du client), `product_name` (et variante), `quantity`, `amount`, `margin` (« — » si `null`) et `source_label` (colonne Canal).

### Clients (gérant) — `GET /customers`
- Il n'y a pas de fiche client : un client est un **numéro de téléphone normalisé** (chiffres seuls, préfixe 212 → 0). Ses informations viennent de ses commandes ; nom, téléphone et ville sont ceux de la commande la plus récente.
- Filtres : `q` (nom ou téléphone), `city` (a commandé dans cette ville ; liste via `GET /customers/cities`), `segment` (`new` = 1 livraison, `returning` = 2 et plus, `no_delivery` = aucune), `period` (`7d`, `30d`, `90d`, `all` : date de la dernière commande), `sort` (`-revenue`, `-orders`, `-last_order`, `name`), `page`, `page_size`.
- Ligne : `key`, `name`, `phone`, `city`, `orders`, `delivered`, `cancelled`, `returned`, `revenue`, `average_basket` (`null` sans livraison), `first_order_at`, `last_order_at`, `segment`.

### Équipe (gérant)
- **KPI** : `GET /stats/team?period=month` renvoie `active_sellers`/`total_sellers`, `processed_orders`, `team_revenue` et `best_confirmation_rate`.
- **Tableau** : `sellers[]` avec `orders`, `confirmed`, `revenue` et `confirmation_rate`.
  - `confirmed` et `cancelled` sont des **crédits** (nombres à une décimale) : une commande créée par un vendeur et confirmée ou annulée par un autre vendeur compte 0,5 pour chacun. Traitée par son créateur, par le gérant ou annulée automatiquement : 1 pour le créateur. Créée par le gérant et traitée par un vendeur : 1 pour ce vendeur. Le gérant n'est jamais crédité. Taux = confirmées ÷ (confirmées + annulées). Info-bulle sur « Confirmées » et « Taux conf. ».
  - `orders`, `delivered` et `revenue` restent attribués au créateur ; le taux global du Dashboard compte les commandes, sans partage.
  - Pour l'état Actif / Suspendu et les droits, croiser avec `GET /users`.
  - Afficher `username` là où la maquette affiche l'email.
- **« Droits »** : modale avec les 3 cases et Actif / Suspendu, envoyée par `PATCH /users/{id}` avec `{permissions, status}`. Ajouter une action « Réinitialiser le mot de passe » : `POST /users/{id}/reset-password`.
- **« + Ajouter un vendeur »** : `POST /users` avec `{full_name, phone, username, permissions}`.
  - La réponse contient `temporary_password` et `sms_sent`.
  - Tant que `sms_sent` vaut `false`, **afficher le mot de passe provisoire** dans une boîte de dialogue avec un bouton copier, en précisant qu'il ne sera plus affiché.
- **Journal d'activité** : `GET /activity?limit=30`. Pour charger la suite, passer `before_id=<dernier id>`.

## 4. Design (repris de la maquette)

**Polices.** Instrument Sans (400/500/600/700) pour le texte, IBM Plex Mono (400/500/600) pour les chiffres, références et montants.

| Rôle | Couleur |
|---|---|
| Fond | `#FAF6F0` |
| Surface / cartes | `#FFFFFF`, barre latérale `#FFFCF8` |
| Texte | `#211C16`, secondaire `#5B5247`, discret `#948878`, très discret `#B3A697` |
| Bordures | `#EADFD1`, séparateurs `#EFE7DB` / `#F4EDE3`, champs `#E2D6C6` |
| Accent (terracotta) | `#C2410C`, survol `#9A330A` |
| Marge (graphique) | `#D8BE90` |

**Pastilles de statut** (fond / texte / point) :
- En attente : `#FDF3E7` / `#8A5A12` / `#D8A23A`
- Confirmée : `#FBEBE1` / `#9A330A` / `#C2410C`
- Livrée : `#E8F0EA` / `#2F6B4F` / `#3E8163`
- Annulée : `#F6ECEA` / `#9C3527` / `#B23A2A`
- Retournée : `#F2EEE8` / `#6B6154` / `#9C9083`

**Rayons.** Cartes 14px, boutons et champs 10px, pastilles 20px.

**Icônes.** [Lucide](https://lucide.dev) (`lucide-react`, trait fin) ; tout passe par `src/ui/icons.tsx` :
- `NAV_ICONS` (écrans), `STATUS_ICONS` (statuts : pastilles, Kanban, boutons du panneau), `SourceIcon` (sources de commande ;
  Instagram, TikTok, Snapchat et WhatsApp sont redessinés au trait, Lucide ne fournit pas les logos de marques).
- Une icône suit la taille du texte (`1.15em`, `global.css`) ; `--icon-size` sur un parent la fixe. Elles sont décoratives
  (`aria-hidden`) : le texte ou l'`aria-label` du bouton porte le sens.

**Mise en page selon l'écran.**
| Largeur | Navigation | Particularités |
|---|---|---|
| PC (≥ 1200 px) | barre latérale complète | — |
| Tablette (768–1199 px) | barre latérale réduite aux icônes (libellés en infobulle) | KPI en 2 × 2 ; tableaux en cartes sous 1100 px |
| Téléphone (< 768 px) | barre d'onglets en bas + bouton central « Vente » + menu « Plus » (autres écrans, compte) | modales en panneau ancré en bas ; Kanban : une colonne à la fois via les onglets de statut ; panneau commande en pleine largeur |

## 5. Lancer le backend pour développer

```bash
cd backend && docker compose up -d --build && docker compose exec api python -m scripts.seed
```

Comptes : `yassine.b` (gérant) et `sara.idrissi` (vendeuse), mot de passe `demo1234`.
