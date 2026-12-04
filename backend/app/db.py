import os
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base
from app.config import settings

db_url = settings.DATABASE_URL
if db_url.startswith("postgres://"):
    db_url = db_url.replace("postgres://", "postgresql://", 1)

connect_args = {}
engine_kwargs = {}

if db_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False}
else:
    engine_kwargs["pool_pre_ping"] = True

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
    Base.metadata.create_all(bind=engine)
    if str(engine.url).startswith("sqlite"):
        import sqlite3
        raw_path = str(engine.url).replace("sqlite:///", "").replace("sqlite://", "").split("?")[0]
        if raw_path and os.path.exists(raw_path):
            conn = sqlite3.connect(raw_path)
            cursor = conn.cursor()

            def add_col(table, col_def):
                try:
                    cursor.execute(f"ALTER TABLE {table} ADD COLUMN {col_def}")
                except Exception:
                    pass

            add_col("files", "relative_path VARCHAR(1000)")
            add_col("reviews", "is_project INTEGER DEFAULT 0")
            add_col("reviews", "project_name VARCHAR(500)")
            add_col("findings", "category VARCHAR(100) DEFAULT 'Programming Errors'")
            add_col("findings", "why_it_matters TEXT")
            add_col("findings", "original_code TEXT")
            add_col("findings", "suggested_patch TEXT")

            conn.commit()
            conn.close()

