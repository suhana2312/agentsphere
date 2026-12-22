import hmac
from fastapi import Header, HTTPException
from app.config import get_settings


def verify_service_token(x_service_token: str | None = Header(default=None)) -> str:
    settings = get_settings()
    if not x_service_token or not hmac.compare_digest(
        x_service_token, settings.service_auth_secret
    ):
        raise HTTPException(status_code=401, detail="Invalid or missing service token")
    return x_service_token
