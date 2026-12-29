from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parent.parent
ENV_FILE = BACKEND_DIR / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    database_path: str = "interview_coach.db"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    gemini_max_retries: int = 4
    gemini_base_retry_seconds: float = 2.0
    gemini_timeout_seconds: float = 45.0

    @property
    def resolved_db_path(self) -> Path:
        p = Path(self.database_path)
        if p.is_absolute():
            return p
        return BACKEND_DIR / p

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_gemini_configured(self) -> bool:
        key = (self.gemini_api_key or "").strip()
        return bool(key) and key != "your_gemini_api_key_here"


settings = Settings()
