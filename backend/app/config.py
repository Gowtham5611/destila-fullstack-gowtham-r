from pathlib import Path

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    app_name: str = "Destila Factory Readiness Intelligence"
    database_url: str = "sqlite:///./destila.db"
    data_dir: Path = Path(__file__).resolve().parents[2] / "data"
    default_as_of: str = "2026-12-15"
    default_month: str = "2026-12"
    monte_carlo_runs: int = 400
    monte_carlo_seed: int = 42

    model_config = {"env_prefix": "DESTILA_", "extra": "ignore"}


settings = Settings()
