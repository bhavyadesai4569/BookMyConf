from pathlib import Path
from typing import Optional

from pydantic_settings import BaseSettings, SettingsConfigDict

# Points to bookmyconf/.env (two folders up from app/config.py)
BASE_DIR = Path(__file__).resolve().parent.parent.parent


class Settings(BaseSettings):
    database_url: str

    # Frontend & cookies
    frontend_url: str = "http://127.0.0.1:3000"
    allowed_email_domain: str = "company.com"
    session_cookie_name: str = "bmc_session"
    oauth_state_cookie_name: str = "bmc_oauth_state"
    session_ttl_hours: int = 12
    cookie_secure: bool = False
    cookie_samesite: str = "lax"

    # Google OAuth 2.0
    google_client_id: Optional[str] = None
    google_client_secret: Optional[str] = None
    google_redirect_uri: str = "http://127.0.0.1:8000/auth/google/callback"

    # Microsoft Entra ID OAuth 2.0
    microsoft_client_id: Optional[str] = None
    microsoft_client_secret: Optional[str] = None
    microsoft_tenant_id: str = "common"
    microsoft_redirect_uri: str = "http://127.0.0.1:8000/auth/microsoft/callback"

    # Super Admin seed credentials (never hardcoded in source)
    admin_username: Optional[str] = None
    admin_password: Optional[str] = None
    admin_email: str = "admin@company.com"
    admin_name: str = "Super Admin"

    # Optional pre-authorized Delegate email for seeding
    seed_delegate_email: Optional[str] = None
    seed_delegate_name: str = "Room Delegate"

    # Sign-in rate limit (NFR-01)
    auth_rate_limit_max: int = 10
    auth_rate_limit_window_seconds: int = 300

    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",  # Ignore POSTGRES_USER etc. that are only for Docker
    )

    @property
    def google_oauth_enabled(self) -> bool:
        return bool(self.google_client_id and self.google_client_secret)

    @property
    def microsoft_oauth_enabled(self) -> bool:
        return bool(self.microsoft_client_id and self.microsoft_client_secret)

    @property
    def cors_origins(self) -> list[str]:
        origins = {
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            self.frontend_url.rstrip("/"),
        }
        return sorted(origins)


settings = Settings()
