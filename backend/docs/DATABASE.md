# Architecture de la base de données — StockFlow (Stock & ventes COD)

Ce document décrit la base PostgreSQL du backend : tables, relations, contraintes, index et règles métier
qui s'appuient sur les données. Il est établi à partir des modèles SQLAlchemy (`app/models.py`), de la
migration Alembic `0001` et du schéma réellement présent dans la base.

> **Source de vérité** : `app/models.py`. Toute évolution passe par une migration Alembic
> (voir [Migrations et exploitation](#9-migrations-et-exploitation)).

---

## 1. Vue d'ensemble

| Élément | Valeur |
|---|---|
| SGBD | PostgreSQL 16 (image `postgres:16-alpine`) |
| Accès | SQLAlchemy 2 (ORM, `Mapped[...]`), pilote `psycopg` |
| Migrations | Alembic, une révision : `0001_initial_schema` |
| Bases | `cod_stock` (application) et `cod_stock_test` (tests, vidée avant chaque test) |
| Tables | 11 tables métier + `alembic_version` |
| Fuseau | Dates stockées en `timestamptz` (UTC) ; les périodes sont découpées dans le fuseau de la boutique (`Africa/Casablanca`) |

Les tables se regroupent en quatre domaines :

| Domaine | Tables |
|---|---|
| Comptes et réglages | `users`, `shop_settings` |
| Catalogue et stock | `categories`, `products`, `variants`, `product_images`, `stock_movements` |
| Commandes COD | `orders`, `order_items`, `order_events` |
| Traçabilité | `activity_logs` (et `stock_movements`) |

Il n'existe **pas de table `clients`** ni de table `ventes` : un client est déduit des commandes
(voir [§ 7.5](#75-clients-sans-table)) et une vente est un article d'une commande livrée.

---

## 2. Diagramme entité-relation

```mermaid
erDiagram
    users ||--o{ orders : "vend (seller_id)"
    users ||--o{ order_events : "auteur (user_id)"
    users ||--o{ stock_movements : "auteur (user_id)"
    users ||--o{ activity_logs : "auteur (user_id)"

    categories |o--o{ products : "classe (category_id)"
    products ||--|{ variants : "se décline en"
    products ||--o{ product_images : "illustré par"
    products |o--o{ order_items : "instantané de (product_id)"

    variants ||--o{ stock_movements : "journalise"
    variants |o--o{ order_items : "vendue via (variant_id)"

    orders ||--|{ order_items : "contient"
    orders ||--o{ order_events : "suivi"
    orders |o--o{ stock_movements : "cause (order_id)"

    users {
        int id PK
        varchar username UK
        varchar role "manager ou seller"
        varchar status "active ou suspended"
        bool can_edit_products
        bool can_manage_orders
        bool can_view_margins
        bool can_delete_products
        int token_version
    }
    shop_settings {
        int id PK "toujours 1"
        varchar currency
        int low_stock_threshold
        numeric default_delivery_fee
    }
    categories {
        int id PK
        varchar name UK
        int position
    }
    products {
        int id PK
        varchar sku UK
        varchar name
        int category_id FK
        numeric buy_price "NULL = non renseigné"
        numeric sell_price
        timestamptz deleted_at "suppression douce"
    }
    variants {
        int id PK
        int product_id FK
        varchar size
        varchar color
        int stock ">= 0"
        bool is_active
    }
    product_images {
        int id PK
        int product_id FK
        varchar path
        int position
    }
    stock_movements {
        int id PK
        int variant_id FK
        int delta
        int stock_after
        varchar reason
        int order_id FK
        int user_id FK
    }
    orders {
        int id PK
        int number UK "référence #C-number"
        varchar status
        varchar customer_phone
        numeric total
        numeric cost_total
        int seller_id FK
        timestamptz delivered_at
    }
    order_items {
        int id PK
        int order_id FK
        int variant_id FK
        int product_id FK
        varchar product_name "instantané"
        int quantity "> 0"
        numeric unit_price "instantané"
        numeric unit_cost "instantané"
    }
    order_events {
        int id PK
        int order_id FK
        varchar type
        varchar from_status
        varchar to_status
        timestamptz scheduled_at
        int user_id FK
    }
    activity_logs {
        int id PK
        int user_id FK
        varchar action
        varchar entity_type
        int entity_id
    }
```

---

## 3. Principes de conception

1. **Montants en `NUMERIC(12,2)`**, jamais en `float` : pas d'erreur d'arrondi sur l'argent.
2. **Le stock est porté par la variante** (taille × couleur), pas par le produit. Le stock d'un produit
   est la somme de ses variantes actives.
3. **Les lignes de commande sont des instantanés** : nom du produit, taille, couleur, prix de vente et
   prix d'achat sont figés au moment de la commande. Les marges passées restent justes même si le
   produit est modifié ou supprimé.
4. **Suppression douce des produits** (`products.deleted_at`) : l'historique des ventes et du stock est
   conservé.
5. **Tout mouvement de stock est journalisé** dans `stock_movements`, avec le stock résultant.
6. **Énumérations stockées en `VARCHAR(20)`** et validées par l'application (voir
   [§ 8](#8-points-dattention)).
7. **Horodatage systématique** : `created_at` / `updated_at` en `timestamptz`, remplis par PostgreSQL
   (`now()`).

---

## 4. Tables

Légende : **NN** = `NOT NULL`. « Défaut app » = valeur par défaut posée par SQLAlchemy (et non par
PostgreSQL, voir [§ 8](#8-points-dattention)).

### 4.1 `users` — comptes gérant et vendeurs

| Colonne | Type | NN | Défaut | Description |
|---|---|---|---|---|
| `id` | `integer` | ✔ | séquence | Clé primaire |
| `full_name` | `varchar(120)` | ✔ | | Nom affiché |
| `username` | `varchar(60)` | ✔ | | Identifiant de connexion, **unique** |
| `phone` | `varchar(30)` | | | Pour l'envoi des identifiants par SMS |
| `password_hash` | `varchar(100)` | ✔ | | Mot de passe haché |
| `role` | `varchar(20)` | ✔ | app : `seller` | `manager` ou `seller` |
| `status` | `varchar(20)` | ✔ | app : `active` | `active` ou `suspended` |
| `can_edit_products` | `boolean` | ✔ | app : `true` | Droit vendeur |
| `can_manage_orders` | `boolean` | ✔ | app : `true` | Droit vendeur |
| `can_view_margins` | `boolean` | ✔ | app : `false` | Droit vendeur (prix d'achat, marges) |
| `can_delete_products` | `boolean` | ✔ | app : `false` | Droit vendeur |
| `must_change_password` | `boolean` | ✔ | app : `false` | Force le changement au prochain login |
| `token_version` | `integer` | ✔ | app : `0` | Incrémenté pour invalider tous les jetons |
| `last_login_at` | `timestamptz` | | | Dernière connexion |
| `created_at`, `updated_at` | `timestamptz` | ✔ | `now()` | |

- Index : `ix_users_username` (unique).
- Les quatre droits sont **ignorés pour le gérant** (`role = 'manager'` a tous les droits).
- `token_version` est inclus dans le jeton JWT : l'incrémenter (réinitialisation du mot de passe,
  suspension, « déconnecter toutes les sessions ») rend invalides tous les jetons émis avant.

### 4.2 `shop_settings` — réglages de la boutique (ligne unique)

| Colonne | Type | NN | Défaut | Description |
|---|---|---|---|---|
| `id` | `integer` | ✔ | app : `1` | Toujours 1 |
| `shop_name` | `varchar(120)` | ✔ | app : `StockFlow` | |
| `currency` | `varchar(3)` | ✔ | app : `MAD` | `MAD`, `DZD`, `TND` ou `EUR` |
| `low_stock_threshold` | `integer` | ✔ | app : `10` | Seuil d'alerte stock du dashboard |
| `default_delivery_fee` | `numeric(12,2)` | ✔ | app : `30` | Frais de livraison proposés à la vente |

- Contraintes : `single_row` (`id = 1`), `threshold_range` (`low_stock_threshold BETWEEN 1 AND 500`).
- La ligne est créée à la volée si elle manque (`get_shop_settings`).

### 4.3 `categories` — catégories de produits

| Colonne | Type | NN | Description |
|---|---|---|---|
| `id` | `integer` | ✔ | Clé primaire |
| `name` | `varchar(60)` | ✔ | **Unique** |
| `position` | `integer` | ✔ | Ordre d'affichage des puces de filtre (défaut app : 0) |

### 4.4 `products` — produits du catalogue

| Colonne | Type | NN | Description |
|---|---|---|---|
| `id` | `integer` | ✔ | Clé primaire |
| `name` | `varchar(160)` | ✔ | Indexé (recherche) |
| `sku` | `varchar(40)` | ✔ | Référence, **unique**, en majuscules |
| `description` | `text` | | |
| `category_id` | `integer` | | FK `categories.id`, `ON DELETE SET NULL` |
| `buy_price` | `numeric(12,2)` | | Prix d'achat ; `NULL` = non renseigné (compté 0 dans les marges, signalé au gérant) |
| `sell_price` | `numeric(12,2)` | ✔ | Prix de vente |
| `deleted_at` | `timestamptz` | | Suppression douce ; indexé |
| `created_at`, `updated_at` | `timestamptz` | ✔ | `now()` |

- Contraintes : `buy_price_positive` (`buy_price >= 0`), `sell_price_positive` (`sell_price >= 0`).
- Index : `ix_products_sku` (unique), `ix_products_name`, `ix_products_deleted_at`.
- À la suppression, le SKU est renommé `SKU~id` pour libérer la référence.

### 4.5 `variants` — déclinaisons taille × couleur (porteuses du stock)

| Colonne | Type | NN | Description |
|---|---|---|---|
| `id` | `integer` | ✔ | Clé primaire |
| `product_id` | `integer` | ✔ | FK `products.id`, `ON DELETE CASCADE` ; indexé |
| `size` | `varchar(20)` | ✔ | Taille (XS…XXL, 36…44, etc.) |
| `color` | `varchar(40)` | ✔ | Couleur |
| `color_hex` | `varchar(7)` | | Pastille (`#RRGGBB`) |
| `stock` | `integer` | ✔ | Quantité disponible (défaut app : 0) |
| `is_active` | `boolean` | ✔ | `false` = retirée du catalogue mais déjà vendue (défaut app : `true`) |

- Contraintes : `uq_variant_combo` (**unique** `product_id, size, color`), `stock_non_negative`
  (`stock >= 0`) : la base refuse un stock négatif, dernier rempart contre la survente.
- Une variante retirée d'un produit est **supprimée** si aucune commande ne la référence, sinon
  **désactivée**.

### 4.6 `product_images` — photos

| Colonne | Type | NN | Description |
|---|---|---|---|
| `id` | `integer` | ✔ | Clé primaire |
| `product_id` | `integer` | ✔ | FK `products.id`, `ON DELETE CASCADE` ; indexé |
| `path` | `varchar(255)` | ✔ | Chemin relatif sous `media/` (ex. `products/12/<uuid>.jpg`) |
| `position` | `integer` | ✔ | Ordre ; la première est la photo principale |

Les fichiers sont sur disque (volume Docker `media`), la base ne stocke que le chemin.

### 4.7 `stock_movements` — journal du stock

| Colonne | Type | NN | Description |
|---|---|---|---|
| `id` | `integer` | ✔ | Clé primaire |
| `variant_id` | `integer` | ✔ | FK `variants.id`, `ON DELETE CASCADE` ; indexé |
| `delta` | `integer` | ✔ | Variation (+ entrée, − sortie) |
| `stock_after` | `integer` | ✔ | Stock après le mouvement |
| `reason` | `varchar(20)` | ✔ | Voir [§ 5](#5-énumérations) |
| `order_id` | `integer` | | FK `orders.id`, `ON DELETE SET NULL` : commande à l'origine |
| `user_id` | `integer` | | FK `users.id`, `ON DELETE SET NULL` : auteur |
| `note` | `varchar(255)` | | Ex. « Modification produit », motif d'ajustement |
| `created_at` | `timestamptz` | ✔ | `now()` |

### 4.8 `orders` — commandes COD

| Colonne | Type | NN | Description |
|---|---|---|---|
| `id` | `integer` | ✔ | Clé primaire |
| `number` | `integer` | ✔ | Séquence `order_number_seq` (départ 4001), **unique** ; référence affichée `#C-<number>` |
| `status` | `varchar(20)` | ✔ | Statut (défaut app : `pending`) ; indexé |
| `source` | `varchar(20)` | ✔ | Canal (défaut app : `other`) |
| `customer_name` | `varchar(120)` | ✔ | Nom du client (saisi sur la commande) |
| `customer_phone` | `varchar(30)` | ✔ | Téléphone tel que saisi ; indexé |
| `city` | `varchar(80)` | ✔ | Ville |
| `address` | `varchar(255)` | | Adresse de livraison |
| `notes` | `text` | | Note interne |
| `subtotal` | `numeric(12,2)` | ✔ | Σ `unit_price × quantity` |
| `delivery_fee` | `numeric(12,2)` | ✔ | Frais de livraison |
| `discount` | `numeric(12,2)` | ✔ | Remise |
| `total` | `numeric(12,2)` | ✔ | Montant à encaisser = `subtotal + delivery_fee − discount` |
| `cost_total` | `numeric(12,2)` | ✔ | Σ `unit_cost × quantity` (coût figé) |
| `seller_id` | `integer` | | FK `users.id`, `ON DELETE SET NULL` : vendeur ; indexé |
| `confirmed_at`, `delivered_at`, `cancelled_at`, `returned_at` | `timestamptz` | | Horodatage de chaque étape ; `delivered_at` indexé (statistiques) |
| `cancel_reason` | `varchar(255)` | | Motif d'annulation |
| `created_at`, `updated_at` | `timestamptz` | ✔ | `now()` |

- Contraintes : `discount_positive`, `delivery_fee_positive` (≥ 0), `orders_number_key` (unique).
- Index : `ix_orders_status`, `ix_orders_customer_phone`, `ix_orders_seller_id`, `ix_orders_delivered_at`.
- Montants calculés côté application (non stockés) : marge = `subtotal − cost_total − discount` (les frais
  de livraison sont considérés reversés au livreur).

### 4.9 `order_items` — lignes de commande (instantanés)

| Colonne | Type | NN | Description |
|---|---|---|---|
| `id` | `integer` | ✔ | Clé primaire |
| `order_id` | `integer` | ✔ | FK `orders.id`, `ON DELETE CASCADE` ; indexé |
| `variant_id` | `integer` | | FK `variants.id`, `ON DELETE SET NULL` ; indexé |
| `product_id` | `integer` | | FK `products.id`, `ON DELETE SET NULL` ; indexé |
| `product_name` | `varchar(160)` | ✔ | Nom figé |
| `size`, `color` | `varchar(20)`, `varchar(40)` | ✔ | Variante figée |
| `quantity` | `integer` | ✔ | `> 0` (contrainte `quantity_positive`) |
| `unit_price` | `numeric(12,2)` | ✔ | Prix de vente figé (ou prix négocié) |
| `unit_cost` | `numeric(12,2)` | ✔ | Prix d'achat figé (0 si non renseigné) |

Si la variante ou le produit disparaît, la ligne reste lisible grâce aux instantanés
(`variant_id` / `product_id` passent à `NULL`).

### 4.10 `order_events` — suivi d'une commande (timeline)

| Colonne | Type | NN | Description |
|---|---|---|---|
| `id` | `integer` | ✔ | Clé primaire |
| `order_id` | `integer` | ✔ | FK `orders.id`, `ON DELETE CASCADE` ; indexé |
| `type` | `varchar(20)` | ✔ | Voir [§ 5](#5-énumérations) |
| `label` | `varchar(255)` | ✔ | Texte affiché |
| `from_status`, `to_status` | `varchar(20)` | | Pour un changement de statut |
| `scheduled_at` | `timestamptz` | | Date d'un rappel programmé |
| `user_id` | `integer` | | FK `users.id`, `ON DELETE SET NULL` |
| `created_at` | `timestamptz` | ✔ | `now()` ; indexé |

Le prochain rappel d'une commande (`next_call_at`) est calculé à la volée : le plus proche
`scheduled_at` futur d'un événement `call_scheduled`, pour une commande en attente.

### 4.11 `activity_logs` — journal d'activité (écran Équipe)

| Colonne | Type | NN | Description |
|---|---|---|---|
| `id` | `integer` | ✔ | Clé primaire (sert aussi de curseur de pagination `before_id`) |
| `user_id` | `integer` | | FK `users.id`, `ON DELETE SET NULL` ; indexé |
| `action` | `varchar(40)` | ✔ | Code de l'action ; indexé |
| `message` | `varchar(255)` | ✔ | Texte affiché |
| `entity_type` | `varchar(30)` | | `order`, `product`, `user`… |
| `entity_id` | `integer` | | Identifiant de l'entité (**sans clé étrangère** : référence générique) |
| `created_at` | `timestamptz` | ✔ | `now()` ; indexé |

Actions enregistrées : `auth.login`, `order.created`, `order.<statut>`, `product.created`,
`product.updated`, `product.deleted`, `stock.adjusted`, `user.created`, `user.permissions`,
`user.password_reset`, `user.active`, `user.suspended`, `settings.updated`, et `seed` (script de
données de démo).

---

## 5. Énumérations

Stockées en `VARCHAR(20)`, validées par l'application (`app/enums.py`).

| Colonne | Valeurs |
|---|---|
| `users.role` | `manager`, `seller` |
| `users.status` | `active`, `suspended` |
| `orders.status` | `pending` (En attente), `confirmed` (Confirmée), `delivered` (Livrée), `cancelled` (Annulée), `returned` (Retournée) |
| `orders.source` | `instagram`, `tiktok`, `whatsapp`, `website`, `phone`, `other` |
| `order_events.type` | `created`, `status_change`, `call_no_answer`, `call_scheduled`, `note`, `edited` |
| `stock_movements.reason` | `initial`, `adjustment`, `order_confirmed`, `order_released`, `order_returned` |

Les libellés français sont exposés par `GET /api/meta`.

---

## 6. Relations et règles de suppression

| Clé étrangère | Vers | `ON DELETE` | Effet |
|---|---|---|---|
| `products.category_id` | `categories` | `SET NULL` | Supprimer une catégorie laisse ses produits « sans catégorie » |
| `variants.product_id` | `products` | `CASCADE` | (les produits ne sont en pratique jamais supprimés physiquement) |
| `product_images.product_id` | `products` | `CASCADE` | |
| `stock_movements.variant_id` | `variants` | `CASCADE` | |
| `stock_movements.order_id` | `orders` | `SET NULL` | |
| `stock_movements.user_id` | `users` | `SET NULL` | |
| `orders.seller_id` | `users` | `SET NULL` | La commande reste, sans vendeur |
| `order_items.order_id` | `orders` | `CASCADE` | |
| `order_items.variant_id` | `variants` | `SET NULL` | Ligne conservée grâce à l'instantané |
| `order_items.product_id` | `products` | `SET NULL` | Idem |
| `order_events.order_id` | `orders` | `CASCADE` | |
| `order_events.user_id` | `users` | `SET NULL` | |
| `activity_logs.user_id` | `users` | `SET NULL` | |

L'application ne supprime jamais de commande ni d'utilisateur ; les produits sont supprimés en douceur.

---

## 7. Règles métier portées par les données

### 7.1 Cycle de vie d'une commande

```mermaid
stateDiagram-v2
    [*] --> pending : création (« Enregistrer une vente »)
    pending --> confirmed : confirmation (stock décrémenté)
    pending --> cancelled
    confirmed --> delivered
    confirmed --> cancelled : stock réintégré
    confirmed --> pending : stock réintégré
    confirmed --> returned : colis refusé
    delivered --> returned : retour
    cancelled --> pending : réouverture
    returned --> [*]
```

Chaque transition met à jour l'horodatage correspondant (`confirmed_at`, `delivered_at`…) et ajoute un
événement `status_change` dans `order_events`. Une transition non listée est refusée
(`409 invalid_transition`).

### 7.2 Stock

- **Créer une commande ne touche pas au stock.** Le stock sort à la confirmation
  (`pending → confirmed`, raison `order_confirmed`).
- Il revient si la commande confirmée est annulée ou remise en attente (`order_released`), ou retournée
  avec « Remettre en stock » (`order_returned`).
- Toute modification passe par une seule fonction (`move_stock`) qui refuse un stock négatif
  (`409 insufficient_stock`) et écrit une ligne dans `stock_movements`. La contrainte
  `stock_non_negative` protège en dernier recours.
- **Concurrence** : les variantes concernées sont verrouillées (`SELECT … FOR UPDATE`, triées par `id`
  pour éviter les interblocages) avant de modifier leur stock.
- Statuts où la marchandise est sortie du stock : `confirmed`, `delivered`.

### 7.3 Montants et marges

- `total = subtotal + delivery_fee − discount` (la remise ne peut pas dépasser le montant).
- Marge d'une commande = `subtotal − cost_total − discount`.
- Marge d'une ligne = `(unit_price − unit_cost) × quantity`.
- Chiffre d'affaires = somme des `total` des commandes **livrées**, datées par `delivered_at`.

### 7.4 Produits et variantes

- Suppression douce : `deleted_at` renseigné, SKU renommé ; le produit disparaît du catalogue mais ses
  ventes restent.
- Modifier le stock d'une variante depuis la fiche produit crée un mouvement `adjustment`
  (« Modification produit »).

### 7.5 Clients (sans table)

Il n'y a pas de fiche client : nom, téléphone et ville sont recopiés sur chaque commande. Pour les
statistiques et l'écran Clients, **un client est un numéro de téléphone normalisé**, calculé en SQL :
chiffres seuls, préfixe `212` remplacé par `0` (« 06 61 22 09 14 », « 0661220914 » et
« +212 661220914 » désignent le même client). Nom, téléphone et ville affichés sont ceux de la commande la
plus récente.

---

## 8. Points d'attention

- **Énumérations non contraintes en base.** Le commentaire de `models.py` parle de « VARCHAR + contrainte
  CHECK », mais les colonnes `role`, `status`, `source`, `type`, `reason` n'ont **aucune contrainte CHECK**
  dans la base : seules l'application et l'API valident les valeurs. Une insertion SQL directe pourrait y
  écrire une valeur invalide.
- **Valeurs par défaut côté application.** Les défauts (`status = 'pending'`, `role = 'seller'`, droits,
  `stock = 0`, montants à 0…) sont posés par SQLAlchemy, pas par PostgreSQL. Seuls `created_at`,
  `updated_at` et `orders.number` ont un défaut en base. Tout script SQL qui insère des lignes doit fournir
  ces colonnes.
- **`updated_at`** n'est mis à jour que par l'ORM (`onupdate`), pas par un trigger.
- **Téléphone des clients** : `customer_phone` est indexé tel quel, mais la recherche de client se fait sur
  la forme normalisée (expression calculée). Aux volumes actuels c'est rapide (~50 ms pour la liste des
  clients) ; si le volume grossit fortement, un index sur l'expression normalisée (ou une colonne
  normalisée stockée) serait à envisager.
- **`orders.created_at` n'est pas indexé** (utilisé par la liste des commandes, le taux de confirmation
  et l'écran Clients) : même remarque en cas de forte croissance.
- **`activity_logs.entity_id`** n'a pas de clé étrangère (référence générique vers plusieurs tables).
- **`shop_settings.id`** a une séquence inutilisée : la contrainte `single_row` impose `id = 1`.

---

## 9. Migrations et exploitation

| Action | Commande (dossier `backend/`) |
|---|---|
| Démarrer PostgreSQL + API (migrations appliquées au démarrage) | `docker compose up -d --build` |
| Créer une migration après modification de `models.py` | `alembic revision --autogenerate -m "..."` |
| Appliquer les migrations | `alembic upgrade head` |
| Recharger les données de démo | `docker compose exec api python -m scripts.seed --reset` |
| Tests (base `cod_stock_test`) | `docker compose exec api python -m pytest` |
| Sauvegarde | `docker compose exec -T db pg_dump -U cod cod_stock > sauvegarde.sql` |
| Restauration | `docker compose exec -T db psql -U cod -d cod_stock < sauvegarde.sql` |
| Console SQL | `docker compose exec db psql -U cod -d cod_stock` |

Procédure d'évolution de l'API (voir `backend/CLAUDE.md`) : schémas → services → routeurs, migration
Alembic si le modèle change, tests, puis régénération de `docs/openapi.json`.

La base de test `cod_stock_test` est créée par `docker/init-test-db.sql` au premier démarrage du
conteneur PostgreSQL ; ses tables sont recréées et vidées par les tests.

---

## 10. Volumétrie (données de démo, 29/09/2026)

| Table | Lignes |
|---|---|
| `users` | 8 |
| `shop_settings` | 1 |
| `categories` | 8 |
| `products` | 15, dont 5 supprimés en douceur |
| `variants` | 110 |
| `product_images` | 4 |
| `stock_movements` | 111 |
| `orders` | 2 374 |
| `order_items` | 2 958 |
| `order_events` | 6 857 |
| `activity_logs` | 185 |

Taille de la base : environ 11 Mo.
