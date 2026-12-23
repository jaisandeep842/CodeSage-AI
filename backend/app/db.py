import importlib.util
import os
import sys
from urllib.parse import parse_qs, urlparse
from sqlalchemy import create_engine
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import sessionmaker, declarative_base
from app.config import settings

_LOCAL_DB_HOSTS = {"", "localhost", "127.0.0.1", "::1"}


def normalize_database_url(raw_url: str) -> str:
    """Normalize PostgreSQL URLs to explicitly use the installed psycopg2 driver."""
    url = (raw_url or "").strip()
    if len(url) >= 2 and url[0] == url[-1] and url[0] in ('"', "'"):
        url = url[1:-1].strip()
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql+psycopg2://", 1)
    if url.startswith("postgresql://"):
        return url.replace("postgresql://", "postgresql+psycopg2://", 1)
    if url.startswith("postgresql+psycopg://") and importlib.util.find_spec("psycopg") is None:
        return url.replace("postgresql+psycopg://", "postgresql+psycopg2://", 1)
    return url


def build_postgres_connect_args(url: str) -> dict:
    """Build safe production defaults (connect timeout and SSL) for PostgreSQL connections."""
    parsed = urlparse(url)
    query_params = {k.lower(): v for k, v in parse_qs(parsed.query).items()}
    args = {}
    if "connect_timeout" not in query_params:
        args["connect_timeout"] = 10
    hostname = (parsed.hostname or "").lower()
    if hostname not in _LOCAL_DB_HOSTS and "sslmode" not in query_params:
        args["sslmode"] = "require"
    return args


def is_supabase_direct_ipv6_host(hostname: str) -> bool:
    """Detect Supabase direct database hosts (db.<ref>.supabase.co) which are IPv6-only."""
    host = (hostname or "").strip().lower()
    return host.startswith("db.") and host.endswith(".supabase.co")


db_url = normalize_database_url(settings.DATABASE_URL)

connect_args = {}
engine_kwargs = {}

if db_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False}
else:
    connect_args = build_postgres_connect_args(db_url)
    engine_kwargs["pool_pre_ping"] = True
    engine_kwargs["pool_recycle"] = 300

engine = create_engine(
    db_url,
    connect_args=connect_args,
    **engine_kwargs
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db_schema():
    try:
        Base.metadata.create_all(bind=engine)
    except OperationalError as exc:
        host = engine.url.host or ""
        if is_supabase_direct_ipv6_host(host) or "network is unreachable" in str(exc).lower():
            print(
                "[CodeSage AI] PostgreSQL connection failed (IPv6 / unreachable host). "
                "Render does not support outbound IPv6 to Supabase Direct hosts (db.<ref>.supabase.co). "
                "Update DATABASE_URL to the Supabase IPv4 Session/Transaction Pooler URL "
                "(*.pooler.supabase.com).",
                file=sys.stderr,
            )
        raise

    if str(engine.url).startswith("sqlite"):
        import sqlite3
        raw_path = engine.url.database
        if raw_path and raw_path != ":memory:" and os.path.exists(raw_path):
            conn = sqlite3.connect(raw_path)
            cursor = conn.cursor()

            def add_col(table, col_def):
                try:
                    cursor.execute(f"ALTER TABLE {table} ADD COLUMN {col_def}")
                except Exception:
                    pass

            # Migrate users table if email is NOT NULL or new profile columns are missing
            cursor.execute("PRAGMA table_info(users)")
            user_cols = {row[1]: row for row in cursor.fetchall()}
            email_notnull = bool(user_cols.get("email") and user_cols["email"][3] == 1)
            needed_user_cols = {
                "full_name", "phone", "avatar_url",
                "email_verified", "phone_verified", "updated_at"
            }

            if email_notnull:
                cursor.execute("PRAGMA foreign_keys=OFF")
                cursor.execute("DROP TABLE IF EXISTS users_migrated")
                cursor.execute("""
                    CREATE TABLE users_migrated (
                        id VARCHAR(36) NOT NULL PRIMARY KEY,
                        name VARCHAR(255) NOT NULL,
                        full_name VARCHAR(255),
                        email VARCHAR(255),
                        phone VARCHAR(32),
                        avatar_url TEXT,
                        email_verified BOOLEAN NOT NULL DEFAULT 0,
                        phone_verified BOOLEAN NOT NULL DEFAULT 0,
                        password_hash VARCHAR(255) NOT NULL,
                        created_at DATETIME NOT NULL,
                        updated_at DATETIME NOT NULL
                    )
                """)
                has_full_name = "full_name" in user_cols
                has_phone = "phone" in user_cols
                has_avatar = "avatar_url" in user_cols
                has_ev = "email_verified" in user_cols
                has_pv = "phone_verified" in user_cols
                has_updated = "updated_at" in user_cols

                cursor.execute(f"""
                    INSERT INTO users_migrated (
                        id, name, full_name, email, phone, avatar_url,
                        email_verified, phone_verified, password_hash, created_at, updated_at
                    )
                    SELECT
                        id,
                        name,
                        {"COALESCE(full_name, name)" if has_full_name else "name"},
                        email,
                        {"phone" if has_phone else "NULL"},
                        {"avatar_url" if has_avatar else "NULL"},
                        {"COALESCE(email_verified, 0)" if has_ev else "0"},
                        {"COALESCE(phone_verified, 0)" if has_pv else "0"},
                        password_hash,
                        created_at,
                        {"COALESCE(updated_at, created_at)" if has_updated else "created_at"}
                    FROM users
                """)
                cursor.execute("DROP TABLE users")
                cursor.execute("ALTER TABLE users_migrated RENAME TO users")
                cursor.execute("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_email ON users (email)")
                cursor.execute("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_phone ON users (phone)")
                cursor.execute("PRAGMA foreign_keys=ON")
            else:
                if not needed_user_cols.issubset(set(user_cols.keys())):
                    add_col("users", "full_name VARCHAR(255)")
                    add_col("users", "phone VARCHAR(32)")
                    add_col("users", "avatar_url TEXT")
                    add_col("users", "email_verified BOOLEAN NOT NULL DEFAULT 0")
                    add_col("users", "phone_verified BOOLEAN NOT NULL DEFAULT 0")
                    add_col("users", "updated_at DATETIME")
                    cursor.execute("UPDATE users SET full_name = name WHERE full_name IS NULL")
                    cursor.execute("UPDATE users SET updated_at = created_at WHERE updated_at IS NULL")
                cursor.execute("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_email ON users (email)")
                cursor.execute("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_phone ON users (phone)")

            add_col("files", "relative_path VARCHAR(1000)")
            add_col("reviews", "is_project INTEGER DEFAULT 0")
            add_col("reviews", "project_name VARCHAR(500)")
            add_col("findings", "category VARCHAR(100) DEFAULT 'Programming Errors'")
            add_col("findings", "why_it_matters TEXT")
            add_col("findings", "original_code TEXT")
            add_col("findings", "suggested_patch TEXT")

            conn.commit()
            conn.close()
    else:
        from sqlalchemy import text
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE users ALTER COLUMN email DROP NOT NULL"))
            conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS full_name VARCHAR(255)"))
            conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(32)"))
            conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT"))
            conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE"))
            conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN NOT NULL DEFAULT FALSE"))
            conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()"))
            conn.execute(text("UPDATE users SET full_name = name WHERE full_name IS NULL"))
            conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_phone ON users (phone)"))
            conn.execute(text("ALTER TABLE files ADD COLUMN IF NOT EXISTS relative_path VARCHAR(1000)"))
            conn.execute(text("ALTER TABLE reviews ADD COLUMN IF NOT EXISTS is_project INTEGER DEFAULT 0"))
            conn.execute(text("ALTER TABLE reviews ADD COLUMN IF NOT EXISTS project_name VARCHAR(500)"))
            conn.execute(text("ALTER TABLE findings ADD COLUMN IF NOT EXISTS category VARCHAR(100) DEFAULT 'Programming Errors'"))
            conn.execute(text("ALTER TABLE findings ADD COLUMN IF NOT EXISTS why_it_matters TEXT"))
            conn.execute(text("ALTER TABLE findings ADD COLUMN IF NOT EXISTS original_code TEXT"))
            conn.execute(text("ALTER TABLE findings ADD COLUMN IF NOT EXISTS suggested_patch TEXT"))

