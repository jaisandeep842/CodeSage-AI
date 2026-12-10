import os
import re
from typing import Optional, Any
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Response, status
from pydantic import BaseModel, Field, field_validator, ConfigDict
from sqlalchemy.orm import Session
from app.db import get_db
from app.models import User
from app.auth import (
    hash_password,
    verify_password,
    create_access_token,
    get_current_user,
    is_supabase_auth_enabled,
)
from app.services.storage import get_storage

router = APIRouter(prefix="/auth", tags=["auth"])

EMAIL_REGEX = re.compile(r"^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+$")
MAX_AVATAR_BYTES = 5 * 1024 * 1024  # 5 MB
ALLOWED_AVATAR_MIME_BY_EXT = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}


def _detect_avatar_ext_and_mime(data: bytes, filename: str) -> tuple[str, str]:
    ext = os.path.splitext(filename or "")[1].lower()
    if ext not in ALLOWED_AVATAR_MIME_BY_EXT:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported image format. Please upload a JPG, JPEG, PNG, or WebP file.",
        )

    # Validate magic bytes strictly so non-images cannot masquerade by extension
    is_jpeg = data.startswith(b"\xff\xd8\xff")
    is_png = data.startswith(b"\x89PNG\r\n\x1a\n")
    is_webp = len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"

    if ext in {".jpg", ".jpeg"} and not is_jpeg:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File content is not a valid JPEG image.")
    if ext == ".png" and not is_png:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File content is not a valid PNG image.")
    if ext == ".webp" and not is_webp:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File content is not a valid WebP image.")

    return ext, ALLOWED_AVATAR_MIME_BY_EXT[ext]


def _extract_owned_avatar_key(user: User) -> Optional[str]:
    prefix = f"/api/auth/avatar/{user.id}/"
    raw = (user.avatar_url or "").split("?", 1)[0].strip()
    if raw.startswith(prefix):
        return os.path.basename(raw[len(prefix):])
    return None


class RegisterRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("email")
    @classmethod
    def validate_email_format(cls, v: str) -> str:
        v = v.strip().lower()
        if not EMAIL_REGEX.match(v):
            raise ValueError("Invalid email format")
        return v


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    password: str

    @field_validator("email")
    @classmethod
    def validate_email_format(cls, v: str) -> str:
        v = v.strip().lower()
        if not EMAIL_REGEX.match(v):
            raise ValueError("Invalid email format")
        return v


class UpdateProfileRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    full_name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    avatar_url: Optional[str] = Field(default=None, max_length=1000)
    phone: Optional[str] = Field(default=None, max_length=32)


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=128)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    full_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    avatar_url: Optional[str] = None
    email_verified: bool = False
    phone_verified: bool = False
    created_at: Optional[Any] = None
    updated_at: Optional[Any] = None


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(req: RegisterRequest, db: Session = Depends(get_db)):
    if is_supabase_auth_enabled():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Legacy password registration is disabled when Supabase passwordless authentication is active"
        )

    existing = db.query(User).filter(User.email == req.email).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An account with this email address already exists"
        )

    clean_name = req.name.strip()
    user = User(
        name=clean_name,
        full_name=clean_name,
        email=req.email,
        password_hash=hash_password(req.password),
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token(user_id=user.id)
    return AuthResponse(access_token=token, user=UserOut.model_validate(user))


@router.post("/login", response_model=AuthResponse)
def login(req: LoginRequest, db: Session = Depends(get_db)):
    if is_supabase_auth_enabled():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Legacy password login is disabled when Supabase passwordless authentication is active"
        )

    user = db.query(User).filter(User.email == req.email).first()
    if not user or not verify_password(req.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = create_access_token(user_id=user.id)
    return AuthResponse(access_token=token, user=UserOut.model_validate(user))


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return UserOut.model_validate(current_user)


@router.patch("/me", response_model=UserOut)
def update_profile(
    req: UpdateProfileRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if req.full_name is not None or req.name is not None:
        new_name = (req.full_name if req.full_name is not None else req.name or "").strip()
        if not new_name:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Display name cannot be empty"
            )
        current_user.name = new_name
        current_user.full_name = new_name
    if req.avatar_url is not None:
        clean_avatar = req.avatar_url.strip()
        if clean_avatar and not (
            clean_avatar.startswith(("https://", "http://", f"/api/auth/avatar/{current_user.id}/"))
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid avatar URL scheme"
            )
        current_user.avatar_url = clean_avatar or None
    if req.phone is not None:
        clean_phone = req.phone.strip()
        if not clean_phone:
            current_user.phone = None
            current_user.phone_verified = False
        else:
            if not re.match(r"^\+[1-9]\d{7,14}$", clean_phone):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Mobile number must be in E.164 format (e.g. +919876543210)",
                )
            conflict = (
                db.query(User)
                .filter(User.phone == clean_phone, User.id != current_user.id)
                .first()
            )
            if conflict:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="This mobile number is already linked to another account",
                )
            current_user.phone = clean_phone
            # Mobile numbers stored via profile cannot be marked SMS-verified
            current_user.phone_verified = False
    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)


@router.post("/me/avatar", response_model=UserOut)
async def upload_profile_avatar(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    data = await file.read(MAX_AVATAR_BYTES + 1)
    if not data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Avatar file cannot be empty.")
    if len(data) > MAX_AVATAR_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Avatar image exceeds the maximum allowed size of 5 MB.",
        )

    ext, _ = _detect_avatar_ext_and_mime(data, file.filename or "")
    storage = get_storage()

    old_key = _extract_owned_avatar_key(current_user)
    avatar_key = storage.save_avatar_bytes(current_user.id, ext, data)
    current_user.avatar_url = f"/api/auth/avatar/{current_user.id}/{avatar_key}"
    db.commit()
    db.refresh(current_user)

    if old_key and old_key != avatar_key:
        storage.delete_avatar(old_key)

    return UserOut.model_validate(current_user)


@router.delete("/me/avatar", response_model=UserOut)
def delete_profile_avatar(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    storage = get_storage()
    old_key = _extract_owned_avatar_key(current_user)
    if old_key:
        storage.delete_avatar(old_key)
    current_user.avatar_url = None
    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)


@router.get("/avatar/{user_id}/{avatar_key}")
def get_user_avatar(
    user_id: str,
    avatar_key: str,
    current_user: User = Depends(get_current_user),
):
    if user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Avatar not found")

    owned_key = _extract_owned_avatar_key(current_user)
    if not owned_key or os.path.basename(avatar_key) != owned_key:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Avatar not found")

    storage = get_storage()
    try:
        image_bytes = storage.read_avatar_bytes(owned_key)
    except FileNotFoundError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Avatar not found")

    ext = os.path.splitext(owned_key)[1].lower()
    media_type = ALLOWED_AVATAR_MIME_BY_EXT.get(ext, "application/octet-stream")
    return Response(
        content=image_bytes,
        media_type=media_type,
        headers={"Cache-Control": "private, max-age=300"},
    )


@router.post("/change-password")
def change_password(
    req: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if is_supabase_auth_enabled() or current_user.password_hash == "supabase_authenticated":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Password changes are disabled under passwordless Supabase authentication"
        )

    if not verify_password(req.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect"
        )

    current_user.password_hash = hash_password(req.new_password)
    db.commit()
    return {"message": "Password updated successfully"}
