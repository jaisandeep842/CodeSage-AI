import os
from typing import List, Optional, Dict, Any
from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import Field, computed_field


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "backend/.env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore"
    )

    # Core limits
    MAX_UPLOAD_BYTES: int = Field(default=1073741824, description="1 GB max upload")
    CHUNK_SIZE_BYTES: int = Field(default=8388608, description="8 MB chunks")
    MAX_TOKENS_PER_REVIEW: int = Field(default=2000000, description="Max token budget per review")

    # Rate limits
    RATE_LIMIT_REVIEWS_PER_HOUR: int = Field(default=10)
    RATE_LIMIT_REVIEWS_PER_DAY: int = Field(default=50)

    # Auth
    JWT_SECRET: str = Field(default="codesage-ai-super-secret-jwt-key-minimum-32-chars-long")
    JWT_EXPIRE_DAYS: int = Field(default=7)
    SUPABASE_URL: Optional[str] = None
    SUPABASE_ANON_KEY: Optional[str] = None
    SUPABASE_JWT_SECRET: Optional[str] = None
    SUPABASE_SERVICE_ROLE_KEY: Optional[str] = None

    # Database
    DATABASE_URL: str = Field(default="sqlite:///./codesage.db")

    # Storage
    UPLOAD_DIR: str = Field(default="./uploads")
    S3_BUCKET: Optional[str] = None
    S3_ENDPOINT_URL: Optional[str] = None
    S3_ACCESS_KEY_ID: Optional[str] = None
    S3_SECRET_ACCESS_KEY: Optional[str] = None

    # CORS
    FRONTEND_ORIGIN: str = Field(default="http://localhost:5173")

    # LLM Settings (Backend only, never exposed to user/UI)
    GROQ_API_KEY: str = Field(default="")
    GROQ_MODEL: str = Field(default="openai/gpt-oss-120b")
    GROQ_BASE_URL: str = Field(default="https://api.groq.com/openai/v1")

    @computed_field
    @property
    def cors_origins(self) -> List[str]:
        if not self.FRONTEND_ORIGIN:
            return ["http://localhost:5173"]
        return [
            origin.strip().rstrip("/")
            for origin in self.FRONTEND_ORIGIN.split(",")
            if origin.strip().rstrip("/")
        ]

    def get_safe_diagnostics(self) -> Dict[str, Any]:
        """
        Returns non-secret configuration readiness flags for verification/startup checks.
        Never includes secret keys, tokens, or DB passwords.
        """
        supabase_url = (self.SUPABASE_URL or "").strip()
        jwt_secret_set = bool((self.SUPABASE_JWT_SECRET or "").strip())
        db_url = (self.DATABASE_URL or "").strip()
        is_postgres = db_url.startswith(("postgres://", "postgresql://", "postgresql+"))

        missing = []
        if not supabase_url:
            missing.append("SUPABASE_URL")
        if not (self.GROQ_API_KEY or "").strip():
            missing.append("GROQ_API_KEY")
        if not is_postgres:
            missing.append("DATABASE_URL (PostgreSQL recommended for production)")

        return {
            "supabase_auth_enabled": bool(supabase_url or jwt_secret_set),
            "supabase_url_configured": bool(supabase_url),
            "jwks_verification_ready": bool(supabase_url),
            "hs256_secret_configured": jwt_secret_set,
            "database_dialect": "postgresql" if is_postgres else "sqlite",
            "groq_api_key_configured": bool((self.GROQ_API_KEY or "").strip()),
            "cors_origins_count": len(self.cors_origins),
            "missing_for_production": missing,
        }


settings = Settings()
