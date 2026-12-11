from sqlalchemy import create_engine
from app.db import normalize_database_url
from app.config import Settings


def test_normalize_database_url_targets_psycopg2():
    assert (
        normalize_database_url("postgres://user:pass@localhost:5432/db")
        == "postgresql+psycopg2://user:pass@localhost:5432/db"
    )
    assert (
        normalize_database_url("  postgresql://user:pass@localhost:6543/postgres  ")
        == "postgresql+psycopg2://user:pass@localhost:6543/postgres"
    )
    assert (
        normalize_database_url("postgresql+psycopg2://user:pass@localhost:5432/db")
        == "postgresql+psycopg2://user:pass@localhost:5432/db"
    )
    assert (
        normalize_database_url("postgresql+psycopg://user:pass@localhost:5432/db")
        == "postgresql+psycopg2://user:pass@localhost:5432/db"
    )
    assert (
        normalize_database_url('"postgresql://user:pass@localhost:5432/db"')
        == "postgresql+psycopg2://user:pass@localhost:5432/db"
    )
    assert normalize_database_url("sqlite:///./codesage.db") == "sqlite:///./codesage.db"


def test_normalized_postgres_url_selects_psycopg2_dialect():
    url = normalize_database_url("postgresql://user:pass@localhost:6543/postgres")
    engine = create_engine(url, pool_pre_ping=True)
    try:
        assert engine.dialect.name == "postgresql"
        assert engine.dialect.driver == "psycopg2"
    finally:
        engine.dispose()


def test_diagnostics_recognizes_explicit_postgres_driver():
    cfg = Settings(
        DATABASE_URL="postgresql+psycopg2://user:pass@localhost:6543/postgres",
        SUPABASE_URL="https://example.supabase.co",
        GROQ_API_KEY="test-key",
    )
    diag = cfg.get_safe_diagnostics()
    assert diag["database_dialect"] == "postgresql"
    assert diag["missing_for_production"] == []
