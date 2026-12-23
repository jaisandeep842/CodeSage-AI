import os
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.config import settings
from app.db import Base
from app.routes import auth, uploads, reviews, health


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: create tables and apply migrations if needed
    if os.environ.get("TESTING") != "1":
        from app.db import init_db_schema
        init_db_schema()
    # Ensure upload directories exist
    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
    yield


app = FastAPI(
    title="CodeSage AI API",
    description="Automated AI Code Review Assistant API",
    version="1.0.0",
    lifespan=lifespan
)

# Configure CORS restricted strictly to FRONTEND_ORIGIN
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register health routes at root (/ and /health) and API routes under /api
app.include_router(health.router)
app.include_router(health.router, prefix="/api")
app.include_router(auth.router, prefix="/api")
app.include_router(uploads.router, prefix="/api")
app.include_router(reviews.router, prefix="/api")
