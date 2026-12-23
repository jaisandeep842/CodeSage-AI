from sqlalchemy import create_engine
from app.db import (
    normalize_database_url,
    build_postgres_connect_args,
    is_supabase_direct_ipv6_host,
)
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


def test_postgres_connect_args_defaults_for_remote_and_local_hosts():
    remote_args = build_postgres_connect_args(
        "postgresql+psycopg2://postgres.ref:pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
    )
    assert remote_args == {"connect_timeout": 10, "sslmode": "require"}

    explicit_args = build_postgres_connect_args(
        "postgresql+psycopg2://postgres.ref:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=verify-full&connect_timeout=5"
    )
    assert explicit_args == {}

    local_args = build_postgres_connect_args(
        "postgresql+psycopg2://postgres:pw@localhost:5432/codesage"
    )
    assert local_args == {"connect_timeout": 10}


def test_supabase_direct_ipv6_host_detection():
    assert is_supabase_direct_ipv6_host("db.leobxtkywurlncqytrzq.supabase.co") is True
    assert is_supabase_direct_ipv6_host("aws-0-ap-south-1.pooler.supabase.com") is False


def test_cors_origins_strips_whitespace_and_trailing_slashes():
    cfg = Settings(FRONTEND_ORIGIN=" https://codesage-ai.vercel.app/ , http://localhost:5173/ ")
    assert cfg.cors_origins == ["https://codesage-ai.vercel.app", "http://localhost:5173"]


async def test_health_endpoints_return_ok(client):
    for path in ("/", "/health", "/api/health"):
        resp = await client.get(path)
        assert resp.status_code == 200
        assert resp.json()["status"] == "ok"
