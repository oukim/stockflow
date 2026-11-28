# Changelog — StockFlow

## [1.0.5] — 2026-10-12

### Commandes
- Suppression d'une commande saisie par erreur : bouton corbeille dans le panneau de la commande, avec
  confirmation. Possible pour une commande « En attente » ou « Annulée », par tout compte ayant le droit
  « Créer et confirmer des commandes ». Une commande confirmée doit d'abord être annulée (le stock revient) ;
  une commande livrée ou retournée ne peut pas être supprimée (chiffre d'affaires et historique des ventes).
- La suppression est définitive (articles et suivi compris) et tracée dans le journal d'activité ; les
  statistiques (taux de confirmation, clients) en tiennent compte. Aucune migration de base.
- API : `DELETE /orders/{id}` (204 ; 409 `order_not_deletable`).

## [1.0.4] — 2026-10-12

### Icônes
- Icônes dans toute l'application (bibliothèque Lucide) : navigation, boutons et actions, indicateurs,
  statuts de commande, alertes de stock, états vides, écran de connexion.
- Logos des sources de commande (Instagram, TikTok, Snapchat, WhatsApp, site web, téléphone) sur les cartes
  du Kanban, le panneau de commande et la page Ventes. À la création d'une commande, la source se choisit
  par des pastilles à logo au lieu d'une liste déroulante.

### Téléphone, tablette et PC
- Téléphone : barre d'onglets en bas de l'écran avec un bouton central « Vente » et un menu « Plus »
  (autres écrans, nouveau produit, compte) ; fenêtres affichées en panneau ancré en bas ; Kanban affiché
  une colonne à la fois avec des onglets de statut ; panneau de commande en pleine largeur.
- Tablette : barre latérale réduite aux icônes, qui libère de la place pour le contenu ; indicateurs en 2 × 2.
- Page Ventes d'un vendeur : la colonne « Marge » (toujours vide pour lui) n'est plus affichée.
- Aucun changement de l'API ni de la base de données.

## [1.0.3] — 2026-10-12

### Ventes
- Page Ventes d'un vendeur : seul l'indicateur « Ventes livrées » est affiché, avec la liste des
  ventes livrées (montant de chaque vente compris). Le chiffre d'affaires et le panier moyen sont
  réservés au gérant : l'API les renvoie à `null` pour un vendeur, comme la marge.

### Commandes
- Nouvelle source « Snapchat », proposée à la création d'une commande et dans les filtres,
  l'export CSV et la page Ventes. Aucune migration de base.

## [1.0.2] — 2026-10-12

### À savoir avant de mettre à jour
- **Faire une sauvegarde d'abord** (`deploy/backup.sh`), comme pour toute mise à jour : trois migrations
  de la base (0003, 0004, 0005) s'appliquent automatiquement au démarrage de l'API.
- **Les vendeurs ne voient plus aucune marge ni aucun prix d'achat**, même ceux qui avaient le droit
  « Voir les marges et prix d'achat » : ce droit est supprimé, ces informations sont réservées au gérant.
- **Tous les comptes voient désormais toutes les commandes et toutes les ventes.**

### Produits
- Référence (SKU) **facultative** : champ « Référence (facultatif) ». Plusieurs produits peuvent ne pas
  en avoir ; quand elle est renseignée, elle reste unique (2 à 40 caractères, en majuscules).
- « — » affiché partout où un produit n'a pas de référence (liste, grille, fiche, recherche).
- Suppression et recherche fonctionnent avec ou sans référence.

### Commandes et ventes
- Tous les comptes voient toutes les commandes (liste, Kanban, export, détail, recherche du header)
  et toutes les ventes (page Ventes, avec la colonne « Vendeur » pour tous).
- Un vendeur ayant le droit « Créer et confirmer des commandes » peut traiter toutes les commandes
  (confirmer, annuler, suivi), pas seulement les siennes.
- Filtre « Mes commandes » et filtre par vendeur disponibles pour les vendeurs.
- Dashboard et écran Équipe restent réservés au gérant.

### Marges et prix d'achat : gérant uniquement
- Suppression du droit « Voir les marges et prix d'achat » (écran Équipe, création de vendeur).
- Pour un vendeur, l'API renvoie `null` pour les marges, prix d'achat et coûts (produits, commandes,
  lignes, ventes, résumé des ventes) et l'export CSV n'a pas de colonne Marge.

### Écran Équipe : taux de confirmation partagé
- Chaque commande retient qui l'a confirmée ou annulée depuis « En attente ».
- Créée par un vendeur et traitée par un autre vendeur : « Confirmées » / « Annulées » et le taux
  comptent 0,5 pour chacun. Traitée par son créateur, par le gérant ou annulée automatiquement :
  1 pour le créateur. Créée par le gérant et traitée par un vendeur : 1 pour ce vendeur. Le gérant
  n'est jamais crédité.
- L'historique est repris des événements des commandes existantes.
- Le chiffre d'affaires reste attribué au créateur ; le taux global du Dashboard ne change pas.

### Base de données (Alembic)
- `0003` : `products.sku` nullable (retour arrière : les produits sans référence reçoivent `SANS-REF-<id>`).
- `0004` : suppression de `users.can_view_margins` (retour arrière : colonne recréée à `false` pour tous).
- `0005` : `orders.processed_by_id`, rempli depuis l'historique des commandes.

## [1.0.1] — 2026-10-01
- Mise en production : dossier `deploy/` (PostgreSQL, API, Caddy/HTTPS, redirection www → domaine),
  sauvegarde et restauration de la base et des photos, archive de livraison (`git archive`).
- Chaque vendeur ne voit et ne gère que ses propres commandes et ventes (règle levée en 1.0.2).

## [1.0.0]
- Première version : produits et stock par variante, commandes COD (Kanban, liste, export), ventes,
  clients, dashboard, équipe de vendeurs avec droits, photos produits.
