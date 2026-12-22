import os
from functools import lru_cache
from pydantic import BaseModel


class Settings(BaseModel):
    database_url: str = os.environ.get(
        "DATABASE_URL", "postgresql://postgres:postgres@127.0.0.1:5432/agentsphere"
    )
    service_auth_secret: str = os.environ.get(
        "SERVICE_AUTH_SECRET", "dev_service_auth_secret_change_in_prod"
    )
    hosted_api_key: str = os.environ.get("HOSTED_PROVIDER_API_KEY", "")
    hosted_base_url: str = os.environ.get(
        "HOSTED_PROVIDER_BASE_URL", "https://api.openai.com/v1"
    )
    hosted_model: str = os.environ.get("HOSTED_PROVIDER_MODEL", "gpt-4o-mini")
    embedding_dim: int = 384


@lru_cache
def get_settings() -> Settings:
    return Settings()
