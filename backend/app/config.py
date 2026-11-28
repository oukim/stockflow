import logging
from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

logger = logging.getLogger("app.config")

# Valeurs d'exemple (code, .env.example, documentation) : jamais acceptées en production.
EXAMPLE_JWT_SECRETS = frozenset({"dev-secret-change-me", "change-me-with-a-long-random-string"})
MIN_JWT_SECRET_LENGTH = 32


class InsecureConfigError(RuntimeError):
    """Configuration refusée en production : l'API ne démarre pas."""


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "StockFlow — Stock & ventes COD"
    # development : valeurs par défaut tolérées (avertissement). production : contrôles bloquants.
    app_env: Literal["development", "production"] = "development"
    database_url: str = "postgresql+psycopg://cod:cod@localhost:5432/cod_stock"

    jwt_secret: str = "dev-secret-change-me"
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 720          # 12 h
    remember_me_days: int = 30               # case « Rester connecté »

    # Fuseau utilisé pour découper les jours / mois dans les statistiques
    timezone: str = "Africa/Casablanca"

    cors_origins: str = "http://localhost:5173,http://localhost:3000"

    # Annulation automatique des commandes non confirmées : intervalle de vérification (0 = désactivée)
    order_expiry_interval_seconds: int = 600

    media_dir: str = "./media"
    media_url: str = "/media"
    # Photos produit (souvent prises au téléphone) : aucune taille minimale ; réduites au stockage.
    image_max_mb: int = 20                   # poids maximal accepté à l'envoi
    image_max_side: int = 2000               # plus grand côté après réduction (px)

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @property
    def cors_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


def jwt_secret_problem(s: Settings) -> str | None:
    """Raison pour laquelle JWT_SECRET n'est pas sûr, ou None s'il convient."""
    if "jwt_secret" not in s.model_fields_set or not s.jwt_secret.strip():
        return "JWT_SECRET n'est pas défini"
    if s.jwt_secret in EXAMPLE_JWT_SECRETS:
        return "JWT_SECRET vaut une valeur d'exemple"
    if len(s.jwt_secret) < MIN_JWT_SECRET_LENGTH:
        return f"JWT_SECRET fait moins de {MIN_JWT_SECRET_LENGTH} caractères"
    return None


def check_startup_settings(s: Settings) -> None:
    """Appelé au démarrage. Production : lève InsecureConfigError. Développement : avertit."""
    problem = jwt_secret_problem(s)
    if problem is None:
        return
    hint = "Générez une clé : python -c \"import secrets; print(secrets.token_urlsafe(48))\""
    if s.is_production:
        raise InsecureConfigError(f"Démarrage refusé (APP_ENV=production) : {problem}. {hint}")
    logger.warning("%s — toléré en développement, refusé en production. %s", problem, hint)
