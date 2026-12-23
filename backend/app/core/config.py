from functools import lru_cache
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "TabTally"
    app_env: str = "development"  # development | test | production
    debug: bool = False

    # Database — Turso Cloud (libSQL) required in production
    turso_database_url: str = ""
    turso_auth_token: str = ""
    dev_sqlite_path: str = "tabtally_dev.db"

    # Security & JWT
    secret_key: str = "dev-insecure-secret-key-change-in-production-32chars"
    access_token_secret: str = "dev-insecure-access-secret-change-in-production"
    jwt_issuer: str = "tabtally-api"
    jwt_audience: str = "tabtally-web"
    access_token_expire_minutes: int = 15
    refresh_token_expire_days: int = 14
    cookie_domain: str = ""
    cookie_samesite: str = "lax"  # use "none" if frontend/backend on different origins with HTTPS

    # Auth & OTP
    verification_code_expire_minutes: int = 10
    otp_expire_minutes: int = 10
    otp_resend_cooldown_seconds: int = 60
    otp_max_attempts: int = 5
    password_reset_expire_minutes: int = 15
    require_email_verification: bool = True

    # Email provider (Resend / Brevo / console-dev)
    email_provider: str = "auto"  # auto | resend | brevo | dev
    email_provider_api_key: str = ""
    email_from: str = "TabTally <noreply@tabtally.example>"

    # URLs & CORS
    frontend_url: str = "http://localhost:5173"
    backend_url: str = "http://localhost:8000"
    trusted_hosts: str = "localhost,127.0.0.1,testserver"

    @property
    def is_production(self) -> bool:
        return self.app_env.lower() == "production"

    @property
    def allowed_origins(self) -> List[str]:
        origins = [o.strip().rstrip("/") for o in self.frontend_url.split(",") if o.strip()]
        if not self.is_production:
            for dev_origin in ("http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:4173"):
                if dev_origin not in origins:
                    origins.append(dev_origin)
        return origins

    @property
    def trusted_host_list(self) -> List[str]:
        return [h.strip() for h in self.trusted_hosts.split(",") if h.strip()]

    @property
    def use_turso(self) -> bool:
        return bool(self.turso_database_url.strip())


@lru_cache
def get_settings() -> Settings:
    return Settings()
