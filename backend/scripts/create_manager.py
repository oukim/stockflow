"""Création interactive d'un compte gérant (fonctionne en production).

    docker compose exec api python -m scripts.create_manager

Demande le nom complet, l'identifiant de connexion, puis le mot de passe deux fois (12 caractères
minimum, non affiché). Refuse un identifiant déjà utilisé. Ne modifie ni ne supprime aucun compte
existant : utilisable aussi pour ajouter un second gérant.
"""
import getpass
import re
import sys
from collections.abc import Callable

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.database import SessionLocal
from app.enums import Role, UserStatus
from app.models import User
from app.security import hash_password

MIN_PASSWORD_LENGTH = 12
MAX_PASSWORD_LENGTH = 128
# Mêmes règles que l'API (schemas/users.py)
USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,59}$")


def _username_taken(username: str) -> bool:
    with SessionLocal() as db:
        return db.scalar(select(User.id).where(User.username == username)) is not None


def ask_full_name(ask: Callable[[str], str]) -> str:
    while True:
        name = " ".join(ask("Nom complet du gérant : ").split())
        if 2 <= len(name) <= 120:
            return name
        print("  Le nom doit faire entre 2 et 120 caractères.")


def ask_username(ask: Callable[[str], str]) -> str:
    while True:
        username = ask("Identifiant de connexion (ex. gerant.nadia) : ").strip().lower()
        if not USERNAME_RE.match(username):
            print("  Identifiant invalide : 3 à 60 caractères, lettres minuscules, chiffres, « . », « _ » ou « - ».")
        elif _username_taken(username):
            print(f"  L'identifiant « {username} » est déjà utilisé. Choisissez-en un autre.")
        else:
            return username


def ask_password(ask_secret: Callable[[str], str]) -> str:
    while True:
        password = ask_secret(f"Mot de passe ({MIN_PASSWORD_LENGTH} caractères minimum) : ")
        if len(password) < MIN_PASSWORD_LENGTH:
            print(f"  Trop court : {MIN_PASSWORD_LENGTH} caractères minimum.")
            continue
        if len(password) > MAX_PASSWORD_LENGTH:
            print(f"  Trop long : {MAX_PASSWORD_LENGTH} caractères maximum.")
            continue
        if ask_secret("Confirmez le mot de passe : ") != password:
            print("  Les deux mots de passe ne correspondent pas. Recommencez.")
            continue
        return password


def main(ask: Callable[[str], str] = input, ask_secret: Callable[[str], str] = getpass.getpass) -> int:
    print("Création d'un compte gérant")
    full_name = ask_full_name(ask)
    username = ask_username(ask)
    password = ask_password(ask_secret)

    with SessionLocal() as db:
        db.add(User(
            full_name=full_name, username=username, role=Role.manager, status=UserStatus.active,
            password_hash=hash_password(password), must_change_password=False,
        ))
        try:
            db.commit()
        except IntegrityError:  # créé entre-temps par une autre session
            print(f"Refusé : l'identifiant « {username} » est déjà utilisé.", file=sys.stderr)
            return 1

    print(f"Compte gérant créé : {username} ({full_name}). Connectez-vous avec ce mot de passe.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (KeyboardInterrupt, EOFError):
        print("\nAnnulé : aucun compte créé.", file=sys.stderr)
        sys.exit(1)
