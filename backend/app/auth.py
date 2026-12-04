import os
import jwt
from datetime import datetime, timedelta, timezone
from typing import Optional
import bcrypt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.config import settings
from app.db import get_db
from app.models import User

security_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    # Use fewer rounds during unit tests for speed, 12 rounds in production
    rounds = 4 if os.environ.get("TESTING") == "1" else 12
    salt = bcrypt.gensalt(rounds=rounds)
    hashed = bcrypt.hashpw(password.encode("utf-8"), salt)
    return hashed.decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
    except Exception:
        return False


def create_access_token(user_id: str, expires_delta: Optional[timedelta] = None) -> str:
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(days=settings.JWT_EXPIRE_DAYS)

    payload = {
        "sub": user_id,
        "exp": expire,
        "iat": datetime.now(timezone.utc),
    }
    encoded_jwt = jwt.encode(payload, settings.JWT_SECRET, algorithm="HS256")
    return encoded_jwt


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security_scheme),
    db: Session = Depends(get_db)
) -> User:
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials were not provided",
            headers={"WWW-Authenticate": "Bearer"},
        )
    token = credentials.credentials
    payload = None

    # 1. Try validating as a Supabase JWT using SUPABASE_JWT_SECRET if configured
    if getattr(settings, "SUPABASE_JWT_SECRET", None):
        try:
            payload = jwt.decode(
                token,
                settings.SUPABASE_JWT_SECRET.strip(),
                algorithms=["HS256"],
                options={"verify_aud": False}
            )
        except Exception:
            payload = None

    # 2. Try validating with local backend JWT_SECRET
    if payload is None:
        try:
            payload = jwt.decode(
                token,
                settings.JWT_SECRET.strip(),
                algorithms=["HS256"],
                options={"verify_aud": False}
            )
        except Exception:
            payload = None

    # 3. Fallback: Verify via Supabase /auth/v1/user endpoint if SUPABASE_URL is configured
    if payload is None and getattr(settings, "SUPABASE_URL", None):
        try:
            import httpx
            supabase_api_url = f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1/user"
            sb_headers = {
                "Authorization": f"Bearer {token}",
            }
            if getattr(settings, "SUPABASE_SERVICE_ROLE_KEY", None):
                sb_headers["apikey"] = settings.SUPABASE_SERVICE_ROLE_KEY.strip()
            elif getattr(settings, "SUPABASE_ANON_KEY", None):
                sb_headers["apikey"] = settings.SUPABASE_ANON_KEY.strip()
            with httpx.Client(timeout=6.0) as client:
                resp = client.get(supabase_api_url, headers=sb_headers)
                if resp.status_code == 200:
                    sb_data = resp.json()
                    payload = {
                        "sub": sb_data.get("id"),
                        "email": sb_data.get("email"),
                        "user_metadata": sb_data.get("user_metadata") or {}
                    }
        except Exception as e:
            print(f"[CodeSage Auth] Supabase verification note: {e}")
            payload = None

    if not payload or not payload.get("sub"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials or token expired",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user_id: str = str(payload.get("sub"))
    email: Optional[str] = payload.get("email")
    user_metadata = payload.get("user_metadata") or {}
    name = (
        user_metadata.get("name")
        or user_metadata.get("full_name")
        or (email.split("@")[0] if email else "CodeSage User")
    )

    # Find user by id
    user = db.query(User).filter(User.id == user_id).first()

    # If not found by id, try finding by email
    if not user and email:
        user = db.query(User).filter(User.email == email.lower()).first()

    # Auto-provision Supabase authenticated user in CodeSage DB if first time
    if not user:
        user = User(
            id=user_id,
            name=name,
            email=email.lower() if email else f"{user_id}@codesage.local",
            password_hash="supabase_authenticated",
        )
        try:
            db.add(user)
            db.commit()
            db.refresh(user)
        except IntegrityError:
            db.rollback()
            user = db.query(User).filter(User.id == user_id).first()
            if not user and email:
                user = db.query(User).filter(User.email == email.lower()).first()

    return user
