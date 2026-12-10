import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Column,
    String,
    BigInteger,
    Integer,
    Boolean,
    Text,
    DateTime,
    ForeignKey,
    JSON,
    Index
)
from sqlalchemy.orm import relationship
from app.db import Base


def generate_uuid() -> str:
    return str(uuid.uuid4())


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    name = Column(String(255), nullable=False)
    full_name = Column(String(255), nullable=True)
    email = Column(String(255), unique=True, index=True, nullable=True)
    phone = Column(String(32), unique=True, index=True, nullable=True)
    avatar_url = Column(Text, nullable=True)
    email_verified = Column(Boolean, default=False, nullable=False)
    phone_verified = Column(Boolean, default=False, nullable=False)
    password_hash = Column(String(255), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    uploads = relationship("Upload", back_populates="user", cascade="all, delete-orphan")
    files = relationship("FileRecord", back_populates="user", cascade="all, delete-orphan")
    reviews = relationship("Review", back_populates="user", cascade="all, delete-orphan")


class Upload(Base):
    __tablename__ = "uploads"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(500), nullable=False)
    size = Column(BigInteger, nullable=False)
    sha256 = Column(String(64), nullable=False)
    status = Column(String(50), default="pending", nullable=False)  # pending, completed, failed
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)

    user = relationship("User", back_populates="uploads")
    file_record = relationship("FileRecord", back_populates="upload", uselist=False, cascade="all, delete-orphan")


class FileRecord(Base):
    __tablename__ = "files"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    upload_id = Column(String(36), ForeignKey("uploads.id", ondelete="SET NULL"), nullable=True)
    name = Column(String(500), nullable=False)
    relative_path = Column(String(1000), nullable=True)
    size = Column(BigInteger, nullable=False)
    storage_key = Column(String(500), nullable=False)
    sha256 = Column(String(64), nullable=False, index=True)

    user = relationship("User", back_populates="files")
    upload = relationship("Upload", back_populates="file_record")
    review_files = relationship("ReviewFile", back_populates="file_record", cascade="all, delete-orphan")


class Review(Base):
    __tablename__ = "reviews"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    status = Column(String(50), default="queued", nullable=False)  # queued, running, done, partial, failed
    is_project = Column(Integer, default=0, nullable=False)
    project_name = Column(String(500), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    finished_at = Column(DateTime(timezone=True), nullable=True)
    summary = Column(JSON, nullable=True)  # { total_findings, high, medium, low, tokens_used, error_message, partial_reason, project_summary }

    user = relationship("User", back_populates="reviews")
    review_files = relationship("ReviewFile", back_populates="review", cascade="all, delete-orphan")


class ReviewFile(Base):
    __tablename__ = "review_files"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    review_id = Column(String(36), ForeignKey("reviews.id", ondelete="CASCADE"), nullable=False, index=True)
    file_id = Column(String(36), ForeignKey("files.id", ondelete="CASCADE"), nullable=False)
    status = Column(String(50), default="pending", nullable=False)  # pending, running, completed, error
    error = Column(Text, nullable=True)

    review = relationship("Review", back_populates="review_files")
    file_record = relationship("FileRecord", back_populates="review_files")
    findings = relationship("Finding", back_populates="review_file", cascade="all, delete-orphan")


class Finding(Base):
    __tablename__ = "findings"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    review_file_id = Column(String(36), ForeignKey("review_files.id", ondelete="CASCADE"), nullable=False, index=True)
    line = Column(Integer, nullable=False)
    severity = Column(String(20), nullable=False)  # High, Medium, Low
    category = Column(String(100), default="Programming Errors", nullable=False) # Programming Errors, Security Vulnerabilities, Code Quality Issues, Project-Level Issues
    title = Column(String(500), nullable=False)
    explanation = Column(Text, nullable=False)
    why_it_matters = Column(Text, nullable=True)
    original_code = Column(Text, nullable=True)
    fix = Column(Text, nullable=False)
    suggested_patch = Column(Text, nullable=True)

    review_file = relationship("ReviewFile", back_populates="findings")


class LLMCache(Base):
    __tablename__ = "llm_cache"

    content_hash = Column(String(64), primary_key=True)
    model = Column(String(100), primary_key=True)
    response = Column(JSON, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)

    __table_args__ = (
        Index("idx_llm_cache_hash_model", "content_hash", "model"),
    )
