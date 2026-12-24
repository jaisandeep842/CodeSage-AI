import os
import jwt
from jwt import PyJWKClient
from datetime import datetime, timedelta, timezone
from typing import Optional, Dict, Any
import bcrypt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.config import settings
from app.db import get_db
from app.models import User

security_scheme = HTTPBearer(auto_error=False)
ALLOWED_SUPABASE_ALGS = {"ES256", "RS256", "HS256"}
_jwks_clients: Dict[str, PyJWKClient] = {}


def is_supabase_auth_enabled() -> bool:
    return bool((settings.SUPABASE_URL or "").strip() or (settings.SUPABASE_JWT_SECRET or "").strip())


def _get_jwks_client(supabase_url: str) -> PyJWKClient:
    jwks_url = f"{supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"
    client = _jwks_clients.get(jwks_url)
    if client is None:
        client = PyJWKClient(
            jwks_url,
            cache_keys=True,
            cache_jwk_set=True,
            lifespan=3600,
            timeout=5,
            cooldown_duration=30,
        )
        _jwks_clients[jwks_url] = client
    return client


def clear_jwks_cache() -> None:
    _jwks_clients.clear()


def _decode_supabase_jwt(token: str) -> Dict[str, Any]:
    """
    Strictly verifies a Supabase Auth JWT using JWKS (ES256/RS256) or HS256 secret.
    Enforces signature, expiry, audience ('authenticated'), and issuer when SUPABASE_URL is set.
    Never falls back to /auth/v1/user on verification failure.
    """
    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid JWT header",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    alg = header.get("alg")
    if alg not in ALLOWED_SUPABASE_ALGS:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unsupported JWT signing algorithm",
            headers={"WWW-Authenticate": "Bearer"},
        )

    supabase_url = (settings.SUPABASE_URL or "").strip().rstrip("/")
    for suffix in ("/rest/v1", "/auth/v1"):
        if supabase_url.lower().endswith(suffix):
            supabase_url = supabase_url[:-len(suffix)]
    supabase_jwt_secret = (settings.SUPABASE_JWT_SECRET or "").strip()
    expected_issuer = f"{supabase_url}/auth/v1" if supabase_url else None

    required_claims = ["exp", "sub", "aud"]
    decode_kwargs: Dict[str, Any] = {
        "algorithms": [alg],
        "audience": "authenticated",
        "options": {"require": required_claims},
    }
    if expected_issuer:
        required_claims.append("iss")
        decode_kwargs["issuer"] = expected_issuer

    try:
        if alg in {"ES256", "RS256"}:
            if not supabase_url:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="SUPABASE_URL is required for asymmetric JWT verification",
                    headers={"WWW-Authenticate": "Bearer"},
                )
            jwks_client = _get_jwks_client(supabase_url)
            signing_key = jwks_client.get_signing_key_from_jwt(token).key
            payload = jwt.decode(token, signing_key, **decode_kwargs)
        else:
            # alg == "HS256"
            if not supabase_jwt_secret:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="SUPABASE_JWT_SECRET is required for HS256 JWT verification",
                    headers={"WWW-Authenticate": "Bearer"},
                )
            payload = jwt.decode(token, supabase_jwt_secret, **decode_kwargs)
    except HTTPException:
        raise
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials or token expired",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unable to verify authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    role = payload.get("role")
    if role in {"anon", "service_role"}:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Non-user API key tokens are not permitted",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return payload


def _decode_local_jwt(token: str) -> Dict[str, Any]:
    try:
        return jwt.decode(
            token,
            settings.JWT_SECRET.strip(),
            algorithms=["HS256"],
            options={"require": ["exp", "sub"]},
        )
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials or token expired",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc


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
    supabase_mode = is_supabase_auth_enabled()

    if supabase_mode:
        payload = _decode_supabase_jwt(token)
    else:
        payload = _decode_local_jwt(token)

    user_id = str(payload.get("sub") or "").strip()
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token subject",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not supabase_mode:
        user = db.query(User).filter(User.id == user_id).first()
        if user is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="User not found",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return user

    # Extract Supabase verified identity claims
    raw_email = payload.get("email")
    email = raw_email.strip().lower() if isinstance(raw_email, str) and raw_email.strip() else None
    raw_phone = payload.get("phone")
    phone = raw_phone.strip() if isinstance(raw_phone, str) and raw_phone.strip() else None

    user_metadata = payload.get("user_metadata") if isinstance(payload.get("user_metadata"), dict) else {}
    # SECURITY: Only trust verified claims from the JWT payload itself (email_verified, phone_verified),
    # NOT from user_metadata which can be modified by the user via updateUser()
    email_verified = bool(payload.get("email_verified") is True)
    phone_verified = bool(payload.get("phone_verified") is True)

    display_name = (
        user_metadata.get("full_name")
        or user_metadata.get("name")
        or (email.split("@")[0] if email else None)
        or phone
        or "CodeSage User"
    )
    avatar_url = user_metadata.get("avatar_url") or None

    # 1. Primary lookup strictly by verified Supabase subject (UUID)
    user = db.query(User).filter(User.id == user_id).first()

    # 2. Only link an existing record by email/phone if that identifier is explicitly verified
    if not user and email and email_verified:
        user = db.query(User).filter(User.email == email).first()
    if not user and phone and phone_verified:
        user = db.query(User).filter(User.phone == phone).first()

    if user:
        changed = False
        if not user.full_name and display_name:
            user.full_name = display_name
            changed = True
        if email and email_verified:
            if user.email != email:
                conflict = db.query(User).filter(User.email == email, User.id != user.id).first()
                if conflict:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail="This email address is already linked to another account",
                    )
                user.email = email
                changed = True
            if not user.email_verified:
                user.email_verified = True
                changed = True
        if phone and phone_verified:
            if user.phone != phone:
                conflict = db.query(User).filter(User.phone == phone, User.id != user.id).first()
                if conflict:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail="This mobile number is already linked to another account",
                    )
                user.phone = phone
                changed = True
            if not user.phone_verified:
                user.phone_verified = True
                changed = True
        if avatar_url and not user.avatar_url:
            user.avatar_url = avatar_url
            changed = True
        if changed:
            db.commit()
            db.refresh(user)
        return user

    # 3. Safe auto-provisioning for first-time Supabase OTP user
    user = User(
        id=user_id,
        name=display_name,
        full_name=display_name,
        email=email,
        phone=phone,
        avatar_url=avatar_url,
        email_verified=email_verified,
        phone_verified=phone_verified,
        password_hash="supabase_authenticated",
    )
    try:
        db.add(user)
        db.commit()
        db.refresh(user)
        return user
    except IntegrityError as exc:
        db.rollback()
        # Handle concurrent first-login race ONLY for the same verified identity
        existing = db.query(User).filter(User.id == user_id).first()
        if not existing and email and email_verified:
            existing = db.query(User).filter(User.email == email).first()
        if not existing and phone and phone_verified:
            existing = db.query(User).filter(User.phone == phone).first()
        if existing:
            return existing
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Account email or phone conflicts with an existing unlinked profile",
        ) from exc
