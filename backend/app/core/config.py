import secrets
from functools import lru_cache
from typing import List

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    APP_NAME: str = "Industrial JARVIS Predictive Maintenance API"
    APP_VERSION: str = "1.0.0"
    APP_ENV: str = "development"
    API_V1_PREFIX: str = "/api/v1"

    DATABASE_URL: str = "postgresql+psycopg://postgres:postgres@localhost:5432/industrial_jarvis"

    JWT_SECRET_KEY: str = ""
    JWT_ALGORITHM: str = "HS256"
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 60

    ALLOWED_ORIGINS: str = "http://localhost:3000,http://localhost:5173"

    GEMINI_API_KEY: str = ""

    SEED_ADMIN_EMAIL: str = "admin@industrial-jarvis.local"
    SEED_ADMIN_PASSWORD: str = ""

    # Default calibrated sensor limits
    MAX_TEMPERATURE_C: float = 85.0
    MAX_VIBRATION_MM_S: float = 5.5
    MAX_PRESSURE_BAR: float = 175.0
    MAX_CURRENT_AMPS: float = 58.0

    # Trusted local directory for trained scikit-learn model bundles
    ML_MODEL_DIR: str = "ml/artifacts"

    @field_validator("JWT_SECRET_KEY", mode="after")
    @classmethod
    def ensure_jwt_secret(cls, value: str, info) -> str:
        if value and value.strip():
            return value.strip()
        env_mode = (info.data.get("APP_ENV") or "development").lower()
        if env_mode == "production":
            raise ValueError("JWT_SECRET_KEY must be set in production environments.")
        # Ephemeral per-process secret for local development only
        return secrets.token_urlsafe(48)

    @property
    def cors_origins(self) -> List[str]:
        return [origin.strip() for origin in self.ALLOWED_ORIGINS.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
