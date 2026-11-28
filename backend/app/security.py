import secrets
import string
from datetime import UTC, datetime, timedelta

import bcrypt
import jwt

from app.config import get_settings


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), hashed.encode())
    except ValueError:
        return False


def generate_temp_password(length: int = 10) -> str:
    """Mot de passe provisoire lisible (sans caractères ambigus)."""
    alphabet = "".join(c for c in string.ascii_letters + string.digits if c not in "0O1lI")
    return "".join(secrets.choice(alphabet) for _ in range(length))


def create_access_token(user_id: int, token_version: int, remember: bool = False) -> tuple[str, datetime]:
    s = get_settings()
    delta = timedelta(days=s.remember_me_days) if remember else timedelta(minutes=s.access_token_minutes)
    expires = datetime.now(UTC) + delta
    payload = {"sub": str(user_id), "ver": token_version, "exp": expires}
    return jwt.encode(payload, s.jwt_secret, algorithm=s.jwt_algorithm), expires


def decode_token(token: str) -> dict:
    s = get_settings()
    return jwt.decode(token, s.jwt_secret, algorithms=[s.jwt_algorithm])
