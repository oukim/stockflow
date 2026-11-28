"""Initialise une base de production vide : réglages de la boutique et compte gérant.

    alembic upgrade head
    python -m scripts.init_prod

Crée uniquement :
- les réglages de la boutique (« StockFlow », MAD) ;
- le compte gérant `gerant` (Gérant), avec un mot de passe provisoire affiché une
  seule fois, à changer à la première connexion (imposé par l'API).
Aucun vendeur, produit, catégorie ni commande : les catégories se créent en saisissant le nom dans
la fiche produit.

Refuse de s'exécuter si la base contient déjà un compte : ne remplace ni n'efface jamais rien.
Utilisable avec APP_ENV=production (contrairement à scripts.seed).
"""
import argparse
import sys

from sqlalchemy import func, select

from app.database import SessionLocal
from app.enums import Role, UserStatus
from app.models import ShopSettings, User
from app.security import generate_temp_password, hash_password

DEFAULTS = {"username": "gerant", "full_name": "Gérant", "shop_name": "StockFlow", "currency": "MAD"}


def main(argv: list[str]) -> str:
    parser = argparse.ArgumentParser(description="Initialise la base de production (boutique + gérant).")
    parser.add_argument("--username", default=DEFAULTS["username"])
    parser.add_argument("--full-name", default=DEFAULTS["full_name"])
    parser.add_argument("--shop-name", default=DEFAULTS["shop_name"])
    parser.add_argument("--currency", default=DEFAULTS["currency"], choices=["MAD", "DZD", "TND", "EUR"])
    args = parser.parse_args(argv)

    with SessionLocal() as db:
        if db.scalar(select(func.count()).select_from(User)):
            print("Refusé : la base contient déjà des comptes. Ce script ne s'utilise que sur une base neuve.",
                  file=sys.stderr)
            raise SystemExit(1)

        shop = db.get(ShopSettings, 1) or ShopSettings(id=1)
        shop.shop_name, shop.currency = args.shop_name, args.currency
        db.add(shop)

        password = generate_temp_password(14)
        db.add(User(
            full_name=args.full_name, username=args.username.strip().lower(), role=Role.manager,
            status=UserStatus.active, password_hash=hash_password(password), must_change_password=True,
        ))
        db.commit()

    print(f"Boutique : {args.shop_name} ({args.currency})")
    print(f"Compte gérant : {args.username} ({args.full_name})")
    print(f"Mot de passe provisoire : {password}")
    print("Il ne sera plus affiché. À changer à la première connexion.")
    return password


if __name__ == "__main__":
    main(sys.argv[1:])
