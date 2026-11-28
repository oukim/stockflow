# Déploiement — StockFlow

Ce guide met l'application en ligne sur un serveur **VPS Ubuntu 24.04** avec Docker, à l'adresse **https://stockflow.example.com**. Il est écrit pour quelqu'un qui débute : copiez les commandes une par une, dans l'ordre.

**Ce qui tourne sur le serveur.** Trois conteneurs Docker, décrits dans `deploy/docker-compose.prod.yml` :

| Conteneur | Rôle | Accessible depuis Internet ? |
|---|---|---|
| `caddy` | Serveur web : affiche l'application, obtient le certificat HTTPS, relaie `/api`, `/media` et `/health` vers l'API | Oui, ports 80 et 443 uniquement |
| `api` | L'API (le « moteur » de l'application) | Non |
| `db` | La base de données PostgreSQL | Non |

Les données sont dans des **volumes Docker**, conservés lors des mises à jour :
- `stockflow_pgdata` : la base ;
- `stockflow_media` : les photos ;
- `stockflow_caddy_data` : les certificats HTTPS.

`www.stockflow.example.com` redirige automatiquement vers `stockflow.example.com`.

Dans ce guide :
- `IP_DU_SERVEUR` est l'adresse IP de votre VPS (indiquée par l'hébergeur) ;
- les commandes précédées de `PS>` se tapent sur **votre PC Windows** (PowerShell) ;
- toutes les autres se tapent **sur le serveur**.

---

## 1. Première mise en ligne

### 1.1 Le nom de domaine (à faire en premier)

Chez votre registraire (là où vous avez acheté `stockflow.example.com`), créez deux enregistrements DNS de type **A** :

| Nom | Type | Valeur |
|---|---|---|
| `@` (ou vide, ou `stockflow.example.com`) | A | `IP_DU_SERVEUR` |
| `www` | A | `IP_DU_SERVEUR` |

Supprimez tout autre enregistrement A ou AAAA existant sur ces deux noms. La propagation prend de quelques minutes à quelques heures.

Pour vérifier depuis le PC, les deux commandes doivent afficher `IP_DU_SERVEUR` :

```powershell
PS> nslookup stockflow.example.com
PS> nslookup www.stockflow.example.com
```

**Ne démarrez pas l'application avant que le DNS soit correct.** Sinon, le certificat HTTPS ne peut pas être obtenu, et Let's Encrypt bloque temporairement les essais répétés.

### 1.2 Préparer le serveur

Connectez-vous en root (mot de passe ou clé fournis par l'hébergeur) :

```powershell
PS> ssh root@IP_DU_SERVEUR
```

Mettez le système à jour, installez Docker et créez l'utilisateur `deploy` qui fera tourner l'application :

```bash
apt-get update && apt-get -y upgrade
apt-get install -y unzip
curl -fsSL https://get.docker.com | sh            # Docker + Docker Compose
adduser --disabled-password --gecos "" deploy
usermod -aG docker deploy                          # deploy peut utiliser Docker
mkdir -p /home/deploy/.ssh && cp ~/.ssh/authorized_keys /home/deploy/.ssh/ 2>/dev/null
chown -R deploy:deploy /home/deploy/.ssh
```

Si vous vous connectez par mot de passe (pas de clé SSH), donnez-en un à `deploy` : `passwd deploy`.

Pare-feu : n'ouvrir que SSH, HTTP et HTTPS.

```bash
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable
```

Déconnectez-vous (`exit`). **À partir d'ici, travaillez toujours en tant que `deploy`** :

```powershell
PS> ssh deploy@IP_DU_SERVEUR
```

### 1.3 Envoyer le code

Le code est livré sous forme d'archive, `stockflow-v1.0.5.zip`. Depuis le PC, dans le dossier où se trouve l'archive :

```powershell
PS> scp stockflow-v1.0.5.zip deploy@IP_DU_SERVEUR:/home/deploy/
```

Puis, sur le serveur :

```bash
mkdir -p /home/deploy/stockflow /home/deploy/backups
unzip -o /home/deploy/stockflow-v1.0.5.zip -d /home/deploy/stockflow
rm /home/deploy/stockflow-v1.0.5.zip
cd /home/deploy/stockflow/deploy
chmod +x backup.sh restore.sh
```

### 1.4 Configuration (secrets)

```bash
cd /home/deploy/stockflow/deploy
cp .env.production.example .env
chmod 600 .env
openssl rand -hex 32        # copiez le résultat : ce sera POSTGRES_PASSWORD
openssl rand -hex 32        # copiez ce second résultat : ce sera JWT_SECRET
nano .env
```

Dans l'éditeur `nano`, remplissez :
- `DOMAIN=stockflow.example.com` (déjà rempli) ;
- `ACME_EMAIL=` votre adresse e-mail ;
- `POSTGRES_PASSWORD=` le premier secret ;
- `JWT_SECRET=` le second secret.

Enregistrez avec `Ctrl+O` puis `Entrée`, et quittez avec `Ctrl+X`.

**Recopiez ce fichier `.env` dans votre gestionnaire de mots de passe.** Sans `POSTGRES_PASSWORD`, une sauvegarde ne peut pas être restaurée dans cette installation. Ne le partagez jamais.

### 1.5 Démarrer

```bash
cd /home/deploy/stockflow/deploy
docker compose -f docker-compose.prod.yml up -d --build
```

La première fois, comptez 3 à 5 minutes (construction des images). Ensuite, vérifiez :

```bash
docker compose -f docker-compose.prod.yml ps
```

Les trois services `db`, `api` et `caddy` doivent être « Up » (`db` : « healthy »).

```bash
docker compose -f docker-compose.prod.yml logs caddy | grep -i "certificate obtained"
```

Ces lignes confirment l'obtention des certificats pour `stockflow.example.com` et `www.stockflow.example.com`. Cela peut prendre une minute.

Ouvrez **https://stockflow.example.com** : la page de connexion s'affiche, avec le cadenas.

---

## 2. Créer le compte gérant

Une seule fois, après la première mise en ligne :

```bash
cd /home/deploy/stockflow/deploy
docker compose -f docker-compose.prod.yml exec api python -m scripts.create_manager
```

Le script demande, dans l'ordre :
1. le **nom complet** (ex. Nadia Benali) ;
2. l'**identifiant de connexion** : minuscules, chiffres, `.`, `_` ou `-` (ex. `gerant.nadia`). Il refuse un identifiant déjà pris ;
3. le **mot de passe**, deux fois, 12 caractères minimum. Rien ne s'affiche pendant la saisie, c'est normal.

Connectez-vous ensuite sur https://stockflow.example.com avec cet identifiant. Créez les vendeurs (écran Équipe), puis les produits. Les catégories se créent en tapant leur nom dans la fiche produit.

Le même script permet plus tard d'ajouter un second gérant. **Ne lancez jamais `scripts.seed`** (données de démo) : il n'est d'ailleurs pas livré dans l'archive de production.

---

## 3. Sauvegarde et restauration

### 3.1 Sauvegarde

```bash
/home/deploy/stockflow/deploy/backup.sh
```

Le script crée dans `/home/deploy/backups` :
- `db-AAAA-MM-JJ_HHMMSS.dump` : la base, compressée ;
- `media-AAAA-MM-JJ_HHMMSS.tar.gz` : les photos.

Il supprime les sauvegardes de plus de **14 jours**.

**Sauvegarde automatique tous les jours à 3 h.** Ouvrez la crontab de `deploy` avec `crontab -e` (choisissez `nano` si on vous le demande). Ajoutez cette ligne, puis enregistrez :

```cron
0 3 * * * /home/deploy/stockflow/deploy/backup.sh >> /home/deploy/backups/backup.log 2>&1
```

Le lendemain, vérifiez que de nouveaux fichiers sont apparus : `ls -lh /home/deploy/backups`.

**Copiez régulièrement les sauvegardes hors du serveur** : une sauvegarde restée sur le serveur ne protège pas d'une panne du serveur. Depuis le PC, par exemple une fois par semaine :

```powershell
PS> scp -r deploy@IP_DU_SERVEUR:/home/deploy/backups C:\Sauvegardes\stockflow
```

### 3.2 Restauration

```bash
/home/deploy/stockflow/deploy/restore.sh
```

Le script pose ses questions dans cet ordre :
1. quoi restaurer : la base, les photos, ou les deux ;
2. quelle sauvegarde utiliser (la plus récente par défaut) ;
3. une confirmation : tapez `RESTAURER`.

Le script vérifie d'abord que les fichiers choisis sont lisibles. Ensuite, il fait une **sauvegarde de sécurité** de l'état actuel, arrête l'API, restaure et redémarre l'API. La restauration de la base est « tout ou rien » : en cas d'erreur, la base reste comme avant.

Attention : cette sauvegarde de sécurité devient la plus récente de la liste. Si vous relancez `restore.sh`, choisissez la sauvegarde **d'après sa date et son heure**, pas simplement la première de la liste.

Pour restaurer une sauvegarde copiée sur le PC, renvoyez d'abord le fichier sur le serveur :

```powershell
PS> scp C:\Sauvegardes\stockflow\db-2026-10-01_030000.dump deploy@IP_DU_SERVEUR:/home/deploy/backups/
```

**Testez une restauration une fois par mois** : une sauvegarde qui n'a jamais été restaurée n'est pas une sauvegarde.

---

## 4. Mettre à jour l'application

Quand une nouvelle version est livrée (par exemple `stockflow-v1.0.5.zip`) :

```powershell
PS> scp stockflow-v1.0.5.zip deploy@IP_DU_SERVEUR:/home/deploy/
```

```bash
/home/deploy/stockflow/deploy/backup.sh                     # 1. sauvegarde avant tout
unzip -o /home/deploy/stockflow-v1.0.5.zip -d /home/deploy/stockflow   # 2. nouveau code
rm /home/deploy/stockflow-v1.0.5.zip
cd /home/deploy/stockflow/deploy
chmod +x backup.sh restore.sh
docker compose -f docker-compose.prod.yml up -d --build        # 3. reconstruction et redémarrage
docker compose -f docker-compose.prod.yml ps                    # 4. vérification
```

- Le fichier `deploy/.env` n'est pas dans l'archive : `unzip` ne le remplace pas, vos secrets sont conservés.
- Les **migrations de la base** s'appliquent automatiquement au démarrage de l'API.
- Les données (base, photos, certificats) sont conservées.
- Ensuite, **libérez l'espace disque** (section 6).

---

## 5. Diagnostic

Toutes ces commandes se lancent depuis `/home/deploy/stockflow/deploy` :

```bash
cd /home/deploy/stockflow/deploy
```

**État des services :**

```bash
docker compose -f docker-compose.prod.yml ps
```

**Journaux (logs)** : ajouter `-f` pour suivre en direct (`Ctrl+C` pour quitter).

```bash
docker compose -f docker-compose.prod.yml logs --tail 100 api      # API : erreurs, requêtes
docker compose -f docker-compose.prod.yml logs --tail 100 caddy    # certificats HTTPS, accès
docker compose -f docker-compose.prod.yml logs --tail 100 db       # base de données
```

**Redémarrer :**

```bash
docker compose -f docker-compose.prod.yml restart api      # un seul service
docker compose -f docker-compose.prod.yml restart          # tout
```

Après un redémarrage du serveur, les conteneurs repartent seuls (`restart: unless-stopped`).

**Test de vie de l'API** : la commande doit répondre `{"status":"ok"}`.

```bash
curl -s https://stockflow.example.com/health
```

| Symptôme | Cause probable et solution |
|---|---|
| Pas de HTTPS, erreur de certificat | DNS incorrect ou pas encore propagé (§ 1.1), ou ports 80/443 fermés (`ufw status`). Corrigez, puis `docker compose -f docker-compose.prod.yml restart caddy`. |
| `api` redémarre en boucle | `JWT_SECRET` absent ou trop court. Voir `logs api`, corriger `.env`, puis `up -d`. |
| « Trop de tentatives de connexion » | Protection normale : 5 échecs sur un compte bloquent 15 min ; 20 essais par adresse IP / 10 min. Attendre. |
| Erreur à l'envoi d'une photo | Fichier de plus de 20 Mo ou format non reconnu (JPG, PNG, WEBP, HEIC acceptés). |
| `up` refuse de démarrer : « … manquant dans .env » | Variable vide dans `deploy/.env` (§ 1.4). |
| Disque plein | Section 6, puis `df -h` pour vérifier. |

### Vérifier que l'API voit la vraie adresse IP des visiteurs

L'API est derrière Caddy. Elle ne fait confiance à l'en-tête `X-Forwarded-For` que s'il vient du réseau Docker interne (`FORWARDED_ALLOW_IPS=172.28.0.0/24`), c'est-à-dire de Caddy. De son côté, Caddy ignore tout en-tête `X-Forwarded-*` envoyé depuis Internet et transmet l'adresse réelle de la connexion. Le limiteur de connexions compte donc les essais par visiteur, et un visiteur ne peut pas changer d'adresse en inventant cet en-tête.

Pour vérifier, depuis le PC, envoyez une requête avec une fausse adresse :

```powershell
PS> curl.exe -s -H "X-Forwarded-For: 1.2.3.4" https://stockflow.example.com/health
```

Puis, sur le serveur :

```bash
docker compose -f docker-compose.prod.yml logs --tail 5 api
```

La ligne `GET /health` doit commencer par **l'adresse IP publique de votre PC** (visible sur https://ifconfig.me). Elle ne doit **ni** commencer par `1.2.3.4`, **ni** par une adresse `172.28.0.x` (celle de Caddy).

---

## 6. Libérer l'espace disque après les mises à jour

Chaque mise à jour reconstruit les images et laisse les anciennes sur le disque. Après une mise à jour réussie :

```bash
docker image prune -f              # anciennes images inutilisées
docker builder prune -f            # cache de construction
docker system df                   # espace occupé par Docker
df -h /                            # espace libre du disque
```

Ces deux commandes ne touchent **ni aux volumes** (base, photos, certificats) **ni aux conteneurs** en marche.

**À ne jamais lancer :**
- `docker volume prune` ;
- `docker system prune --volumes` ;
- `docker compose down -v`.

Elles effaceraient la base de données et les photos.

---

## Liste de contrôle après la mise en ligne

- [ ] https://stockflow.example.com s'ouvre avec le cadenas ; http://stockflow.example.com et https://www.stockflow.example.com redirigent vers https://stockflow.example.com.
- [ ] `curl -s https://stockflow.example.com/health` répond `{"status":"ok"}`.
- [ ] Le compte gérant est créé (§ 2), la connexion fonctionne, et un vendeur est créé.
- [ ] Un produit est créé avec une photo prise au téléphone.
- [ ] Une commande est créée, confirmée (le stock baisse), puis livrée (visible dans Ventes).
- [ ] https://stockflow.example.com/docs n'affiche pas la documentation de l'API.
- [ ] La vraie IP apparaît dans les logs de l'API (§ 5).
- [ ] La première sauvegarde a été lancée à la main, les fichiers sont présents dans `/home/deploy/backups`, et la ligne cron est ajoutée.
