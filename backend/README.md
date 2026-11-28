# StockFlow — Backend (Stock & ventes COD)

API REST en **FastAPI + PostgreSQL** pour la maquette « Stock & Ventes COD » :
produits à variantes, commandes à confirmer par téléphone (cash on delivery),
ventes, marges, équipe de vendeurs avec droits.

> La section **Shopify** de la maquette est volontairement hors périmètre
> (ni écran, ni synchronisation, ni option « Publier sur Shopify »).

## Démarrage rapide

### Avec Docker

```bash
cp .env.example .env                       # puis générer JWT_SECRET (voir ci-dessous)
docker compose up -d --build               # PostgreSQL + API (migrations auto)
docker compose exec api python -m scripts.seed   # données de démo
```

### En local

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env                       # adapter DATABASE_URL
alembic upgrade head
python -m scripts.seed                     # --reset pour recharger
uvicorn app.main:app --reload
```

### Clé secrète JWT

`JWT_SECRET` signe les jetons de connexion. Générez-en une par environnement :

```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Avec `APP_ENV=production`, l'API **refuse de démarrer** si `JWT_SECRET` est absent, fait moins de
32 caractères ou vaut une valeur d'exemple (`dev-secret-change-me`, `change-me-with-a-long-random-string`).
Avec `APP_ENV=development` (défaut), ces cas donnent seulement un avertissement dans les logs.
Les fichiers `.env*` (sauf `.env.example`) sont ignorés par git.

L'API tourne ensuite sur http://localhost:8000. En développement, deux documentations interactives
sont disponibles (désactivées en production, comme `/openapi.json`) :
- Swagger : http://localhost:8000/docs
- ReDoc : http://localhost:8000/redoc

### Variables d'environnement

| Variable | Défaut | Rôle |
|---|---|---|
| `APP_ENV` | `development` | `development` ou `production` (contrôles bloquants, documentation désactivée) |
| `JWT_SECRET` | — | clé de signature des jetons, **32 caractères minimum**, obligatoire en production |
| `DATABASE_URL` | `postgresql+psycopg://cod:cod@localhost:5432/cod_stock` | base principale |
| `TEST_DATABASE_URL` | `…/cod_stock_test` | base des tests (vidée à chaque test) |
| `CORS_ORIGINS` | `http://localhost:5173,http://localhost:3000` | adresses du frontend autorisées, séparées par des virgules |
| `ACCESS_TOKEN_MINUTES` | `720` | durée d'une session (12 h) |
| `REMEMBER_ME_DAYS` | `30` | durée avec « Rester connecté » |
| `TIMEZONE` | `Africa/Casablanca` | fuseau des statistiques |
| `ORDER_EXPIRY_INTERVAL_SECONDS` | `600` | fréquence de l'annulation automatique des commandes en attente (`0` = désactivée) |
| `MEDIA_DIR`, `MEDIA_URL` | `./media`, `/media` | stockage et URL des photos |
| `IMAGE_MAX_MB`, `IMAGE_MAX_SIDE` | `20`, `2000` | poids maximal d'une photo envoyée ; plus grand côté après réduction (px) |

**Comptes de démo** (mot de passe `demo1234`) :

| Identifiant | Rôle | Particularité |
|---|---|---|
| `yassine.b` | gérant | tous les droits |
| `sara.idrissi` | vendeuse | produits et commandes |
| `mehdi.alaoui` | vendeur | produits et commandes |
| `rim.haddad` | vendeuse | produits et commandes |
| `walid.naciri` | vendeur | compte suspendu, connexion refusée |

### Base de démo ou base neuve (Docker)

`DB_NAME` dans `.env` choisit la base utilisée par l'API : `cod_stock` (démo, défaut) ou une autre base, par exemple `stockflow`, initialisée comme en production :

```bash
docker compose exec db createdb -U cod stockflow
# .env : DB_NAME=stockflow
docker compose up -d                              # migrations appliquées au démarrage
docker compose exec api python -m scripts.init_prod
```

Pour revenir à la démo : `DB_NAME=cod_stock` puis `docker compose up -d`. Les deux bases coexistent, rien n'est effacé.

### Tests

```bash
pytest          # tests (cas paramétrés compris), sur la base TEST_DATABASE_URL (vidée à chaque test)
```

## Architecture

```
app/
  main.py            application, CORS, fichiers /media, préfixe /api
  config.py          réglages (.env)
  models.py          tables SQLAlchemy
  enums.py           statuts, transitions autorisées, libellés FR, référentiels
  errors.py          format d'erreur unique {error: {code, message, details}}
  deps.py            authentification, droits (gérant / vendeur)
  schemas/           entrées / sorties Pydantic
  services/          règles métier : commandes + stock, statistiques, journal,
                     limitation des tentatives de connexion (login_throttle.py)
  routers/           endpoints HTTP (fins, délèguent aux services)
alembic/             migrations
scripts/seed.py      données de démo
scripts/export_openapi.py  → docs/openapi.json
scripts/init_prod.py première installation : boutique + compte gérant, sur base vide
scripts/create_manager.py  création interactive d'un compte gérant (production)
scripts/expire_orders.py  annulation des commandes en attente depuis 24 h (si la tâche intégrée est désactivée)
app/jobs.py          tâches périodiques lancées avec l'API
docs/FRONTEND_HANDOFF.md   guide pour développer le frontend
```

## Règles métier

**Rôles.** Le gérant a accès à tout. Un vendeur a trois droits réglables :
- modifier les produits ;
- créer et confirmer des commandes ;
- supprimer des produits.

Il n'a jamais accès au dashboard, à l'équipe ni aux réglages. **Il voit toutes les commandes et toutes les ventes** (liste, Kanban, export, détail, recherche, page Ventes) et, avec le droit « commandes », peut traiter celles des autres vendeurs. **Les prix d'achat, coûts et marges sont réservés au gérant** : pour un vendeur, l'API les renvoie à `null` (et l'export CSV n'a pas de colonne Marge). Sur la page Ventes, le chiffre d'affaires et le panier moyen sont aussi réservés au gérant : un vendeur garde le nombre de ventes livrées et la liste. Ils ne sont pas seulement masqués dans l'interface.

**Stock par variante** (taille × couleur). Tout mouvement passe par `move_stock()`. Cette fonction refuse un stock négatif (`409 insufficient_stock`) et journalise le mouvement dans `stock_movements`.

**Cycle de vie d'une commande :**

```
En attente ──► Confirmée ──► Livrée ──► Retournée
    │  ▲           │  │
    ▼  │           │  └──────────────► Retournée (colis refusé)
  Annulée ◄────────┘
```

- La création d'une commande ne touche pas au stock.
- **Annulation automatique.** Une commande restée « En attente » 24 h (depuis sa création ou sa réouverture) est annulée automatiquement avec le motif « Non confirmée sous 24 h ». Si un rappel est programmé plus tard, on l'attend : l'annulation a lieu 2 h après l'heure du rappel. Le stock n'est pas concerné, puisqu'une commande en attente n'en a rien retiré. L'API vérifie toutes les 10 minutes (`ORDER_EXPIRY_INTERVAL_SECONDS`, `0` pour désactiver et passer par un cron avec `python -m scripts.expire_orders`). Les listes exposent l'échéance dans `expires_at`.
- La **confirmation décrémente** le stock. Si le stock manque, la confirmation est refusée.
- Une annulation après confirmation, ou un retour, **réintègre** le stock. Pour un retour, on peut passer `restock: false` si l'article n'est pas revendable.
- Toute transition non prévue renvoie `409 invalid_transition`. `GET /api/meta` expose les transitions pour le Kanban.
- Chaque ligne de commande **fige** le nom, la variante, le prix de vente et le prix d'achat au moment de la commande.

**Définitions des chiffres** (voir `services/stats.py`) :
- **CA** : somme des montants encaissés des commandes livrées, datées par leur date de livraison.
- **Marge** : articles − coût d'achat − remise. La livraison est considérée reversée au livreur.
- **Taux de confirmation** : commandes confirmées, livrées ou retournées ÷ (celles-ci + les annulées), sur les commandes créées dans la période.
- **Taux par vendeur (écran Équipe)** : mêmes commandes, mais en crédits. `orders.processed_by_id` retient qui a fait passer la commande de « En attente » à « Confirmée » ou « Annulée » (NULL pour l'annulation automatique). Créateur et celui qui l'a traitée sont deux vendeurs différents → 0,5 chacun ; sinon 1 au seul vendeur concerné (le créateur, ou le vendeur qui a traité une commande créée par le gérant). Le gérant n'est jamais crédité.
- **Comparaison du mois en cours** : on compare à la même durée du mois précédent (1er–23 sept. vs 1er–23 août).
- **Fuseau** : `TIMEZONE`, par défaut Africa/Casablanca.

**Une vente = une commande livrée.** « Enregistrer une vente » crée une commande en attente. Il n'y a pas de table de ventes séparée, donc pas de double saisie.

**Commande saisie par erreur.** `DELETE /orders/{id}` la supprime définitivement (articles et suivi), avec le droit « commandes ». Seulement si elle est en attente ou annulée : elle n'a alors ni stock sorti ni chiffre d'affaires. Une commande confirmée doit d'abord être annulée (le stock revient) ; livrée ou retournée, elle ne peut pas être supprimée (`409 order_not_deletable`). Les mouvements de stock passés sont conservés et la suppression est tracée dans le journal d'activité.

## Choix et limites à connaître

- **SMS.** L'envoi des identifiants n'est pas branché : `services/notifications.py` écrit le message dans les logs. L'API renvoie donc le mot de passe provisoire au gérant (`temporary_password`, `sms_sent: false`). Pour brancher un fournisseur, il suffit d'implémenter `SmsSender.send()`.
- **Attribution des commandes.** Une commande est attribuée au vendeur qui l'a créée : nombre de commandes, livraisons et chiffre d'affaires de l'écran Équipe suivent cette attribution. Seuls « Confirmées » et le taux de confirmation sont partagés (voir ci-dessus).
- **Référence produit.** Facultative (`sku` NULL) ; unique quand elle est renseignée.
- **Suppression.** Un produit supprimé est archivé (`deleted_at`) pour conserver l'historique des ventes, et sa référence (s'il en a une) est libérée.
- **Photos.** Aucune taille minimale : les photos de téléphone sont acceptées telles quelles (JPG dont MPO, PNG, WEBP, HEIC, AVIF ; 20 Mo max.). L'API les redresse (orientation EXIF), les réduit à 2000 px de côté, retire les métadonnées (dont la position GPS) et les enregistre en JPEG, ou en PNG si elles ont une transparence. Le navigateur les réduit déjà avant l'envoi. Elles sont stockées sur disque (`MEDIA_DIR`) et servies sous `/media`. Pour la production, prévoir un stockage objet (S3, R2…) derrière la même interface.
- **Frais de livraison.** Ils sont appliqués par défaut depuis les réglages (30) et restent modifiables par commande.
- **Mot de passe oublié.** Le gérant réinitialise le mot de passe du vendeur (`POST /users/{id}/reset-password`).

## Sécurité de la connexion

- **Tentatives limitées.** Après 5 échecs consécutifs, un compte est bloqué 15 minutes (`failed_login_count`, `locked_until`). Une connexion réussie remet le compteur à zéro. Une même adresse IP est limitée à 20 tentatives par tranche de 10 minutes. La réponse est `429 too_many_attempts`, avec un message indiquant quand réessayer et l'en-tête `Retry-After`. Elle est identique que l'identifiant existe ou non.
- **Mot de passe provisoire.** Tant que `must_change_password` vaut `true`, toutes les routes répondent `403 password_change_required`, sauf `GET /auth/me`, `POST /auth/change-password` et `POST /auth/logout-all`.
- **Export CSV.** Les cellules texte commençant par `=`, `+`, `-`, `@`, une tabulation ou un retour chariot sont préfixées d'une apostrophe, pour qu'Excel ne les exécute pas comme des formules.

## Mise en production

À faire **avant** de mettre l'application entre les mains de la boutique.

1. **Clé secrète.** Définir `APP_ENV=production` et un `JWT_SECRET` généré (`python -c "import secrets; print(secrets.token_urlsafe(48))"`). Le garder hors du dépôt, dans les variables d'environnement du serveur ou un `.env` non versionné. Sans clé valable, l'API refuse de démarrer. Changer la clé déconnecte tout le monde.
2. **CORS.** Mettre dans `CORS_ORIGINS` la vraie adresse du frontend, et elle seule (par ex. `https://stockflow.example.com`). Retirer les adresses `localhost`.
3. **HTTPS et proxy.** Servir l'API derrière un reverse proxy en HTTPS (Nginx, Caddy…). Autoriser des envois de 20 Mo (Nginx : `client_max_body_size 20m;`), pour les photos non converties par le navigateur. La limite par IP s'appuie sur l'adresse du client. Si le proxy n'est pas sur la même machine, indiquer son adresse à uvicorn avec `FORWARDED_ALLOW_IPS=<ip du proxy>`, sinon toutes les connexions sembleront venir du proxy. Pour la même raison, lancer **une seule instance** de l'API : le limiteur par IP est en mémoire.
4. **Base de données.** Utiliser un mot de passe PostgreSQL fort (pas `cod:cod`) et ne pas exposer le port 5432 sur Internet. Les migrations s'appliquent au démarrage (`alembic upgrade head`).
5. **Jamais le script de démo.** Ne **jamais** lancer `python -m scripts.seed` en production : il crée des comptes au mot de passe connu (`demo1234`), et `--reset` **efface toutes les données**. Avec `APP_ENV=production`, le script refuse de s'exécuter (code de sortie 1). Le premier compte gérant se crée avec `scripts.init_prod` (ci-dessous).
6. **Sauvegarde quotidienne** avec `deploy/backup.sh` (base + photos), copiée **hors du serveur**, et restauration testée avec `deploy/restore.sh`. Voir `deploy/DEPLOIEMENT.md`.

### Première installation (base neuve)

Sur le serveur, avec une base PostgreSQL **vide** et les variables de production définies :

```bash
alembic upgrade head            # crée les tables (fait aussi au démarrage de l'API Docker)
python -m scripts.init_prod     # boutique « StockFlow » (MAD) + gérant gerant
```

Le script affiche **une seule fois** le mot de passe provisoire du gérant. À la première connexion, l'application impose de le changer. La base ne contient alors aucun vendeur, produit, catégorie ni commande : le gérant crée ensuite les comptes vendeurs (écran Équipe) et les produits. Les catégories se créent en tapant leur nom dans la fiche produit. Le script refuse de s'exécuter si un compte existe déjà : il ne remplace ni n'efface jamais rien. Options : `--username`, `--full-name`, `--shop-name`, `--currency`.

Avec Docker : `docker compose exec api python -m scripts.init_prod`.

### Sauvegarde et restauration

En production (Docker), utiliser `deploy/backup.sh` et `deploy/restore.sh` : base PostgreSQL (`pg_dump` compressé) et photos, datées, conservées 14 jours. Mode d'emploi : `deploy/DEPLOIEMENT.md`.

Hors Docker, avec les outils PostgreSQL 16 :

```bash
pg_dump --format=custom --no-owner --dbname=postgresql://cod:MOT_DE_PASSE@localhost:5432/cod_stock --file=cod_stock.dump
createdb -U cod cod_stock_restore      # restaurer d'abord dans une base neuve, vérifier, puis basculer
pg_restore -U cod --no-owner --exit-on-error --dbname=cod_stock_restore cod_stock.dump
```

**Tester la restauration régulièrement** (une fois par mois, par exemple) : une sauvegarde qui n'a jamais été restaurée n'est pas une sauvegarde.
