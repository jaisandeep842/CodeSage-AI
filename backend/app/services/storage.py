import os
import shutil
import hashlib
import uuid
from abc import ABC, abstractmethod
from typing import Optional, List, Tuple
from app.config import settings


class StorageService(ABC):
    @abstractmethod
    def save_chunk(self, upload_id: str, index: int, data: bytes) -> int:
        """Saves a chunk for a given upload_id. Returns size of chunk."""
        pass

    @abstractmethod
    def save_file_bytes(self, original_filename: str, data: bytes) -> str:
        """Saves a standalone file directly from bytes. Returns storage_key."""
        pass

    @abstractmethod
    def assemble_chunks(self, upload_id: str, expected_sha256: str, original_filename: str) -> Tuple[str, int, str]:
        """
        Assembles all stored chunks in order for upload_id without loading whole file into memory.
        Verifies SHA-256 hash. Returns (storage_key, total_size, calculated_sha256).
        """
        pass

    @abstractmethod
    def check_is_binary(self, storage_key: str) -> bool:
        """Checks for NUL bytes in the first 8 KB to reject binary files."""
        pass

    @abstractmethod
    def read_file_lines(self, storage_key: str) -> List[str]:
        """Reads file line by line with utf-8 decoding (fallback to latin-1/replace)."""
        pass

    @abstractmethod
    def delete_file(self, storage_key: str) -> None:
        """Deletes assembled file."""
        pass

    @abstractmethod
    def cleanup_upload(self, upload_id: str) -> None:
        """Cleans up temporary chunks for an upload."""
        pass

    @abstractmethod
    def save_avatar_bytes(self, user_id: str, ext: str, data: bytes) -> str:
        """Saves a user profile avatar securely. Returns avatar filename key."""
        pass

    @abstractmethod
    def read_avatar_bytes(self, avatar_key: str) -> bytes:
        """Reads stored profile avatar bytes."""
        pass

    @abstractmethod
    def delete_avatar(self, avatar_key: str) -> None:
        """Deletes a stored profile avatar if it exists."""
        pass


class LocalStorageService(StorageService):
    def __init__(self, base_dir: Optional[str] = None):
        self.base_dir = os.path.abspath(base_dir or settings.UPLOAD_DIR)
        self.chunks_dir = os.path.join(self.base_dir, "chunks")
        self.files_dir = os.path.join(self.base_dir, "files")
        self.avatars_dir = os.path.join(self.base_dir, "avatars")
        os.makedirs(self.chunks_dir, exist_ok=True)
        os.makedirs(self.files_dir, exist_ok=True)
        os.makedirs(self.avatars_dir, exist_ok=True)

    def _get_upload_chunk_dir(self, upload_id: str) -> str:
        # Prevent path traversal by sanitizing upload_id
        safe_id = "".join(c for c in upload_id if c.isalnum() or c in "-_")
        upload_chunk_dir = os.path.join(self.chunks_dir, safe_id)
        os.makedirs(upload_chunk_dir, exist_ok=True)
        return upload_chunk_dir

    def save_chunk(self, upload_id: str, index: int, data: bytes) -> int:
        upload_chunk_dir = self._get_upload_chunk_dir(upload_id)
        chunk_path = os.path.join(upload_chunk_dir, f"chunk_{index:08d}.part")
        with open(chunk_path, "wb") as f:
            f.write(data)
        return len(data)

    def save_file_bytes(self, original_filename: str, data: bytes) -> str:
        file_uuid = str(uuid.uuid4())
        ext = os.path.splitext(original_filename)[1].lower()
        safe_storage_name = f"{file_uuid}{ext}"
        dest_path = os.path.join(self.files_dir, safe_storage_name)
        with open(dest_path, "wb") as f:
            f.write(data)
        return safe_storage_name

    def assemble_chunks(self, upload_id: str, expected_sha256: str, original_filename: str) -> Tuple[str, int, str]:
        upload_chunk_dir = self._get_upload_chunk_dir(upload_id)
        chunk_files = sorted([
            f for f in os.listdir(upload_chunk_dir)
            if f.startswith("chunk_") and f.endswith(".part")
        ])

        if not chunk_files:
            raise ValueError("No chunks found to assemble")

        # Generate a safe random UUID file name to prevent path traversal
        file_uuid = str(uuid.uuid4())
        ext = os.path.splitext(original_filename)[1].lower()
        safe_storage_name = f"{file_uuid}{ext}"
        destination_path = os.path.join(self.files_dir, safe_storage_name)

        hasher = hashlib.sha256()
        total_size = 0

        # Stream copy chunk by chunk without loading full file into memory
        with open(destination_path, "wb") as dest_f:
            for chunk_file in chunk_files:
                chunk_path = os.path.join(upload_chunk_dir, chunk_file)
                with open(chunk_path, "rb") as src_f:
                    while True:
                        buf = src_f.read(65536)  # 64 KB streaming buffer
                        if not buf:
                            break
                        hasher.update(buf)
                        dest_f.write(buf)
                        total_size += len(buf)

        calculated_sha256 = hasher.hexdigest().lower()
        if expected_sha256 and calculated_sha256 != expected_sha256.lower():
            # Hash mismatch, remove target file and raise
            if os.path.exists(destination_path):
                os.remove(destination_path)
            raise ValueError(
                f"SHA-256 verification failed. Expected: {expected_sha256}, got: {calculated_sha256}"
            )

        # Clean up chunk files after successful assembly
        self.cleanup_upload(upload_id)

        return safe_storage_name, total_size, calculated_sha256

    def check_is_binary(self, storage_key: str) -> bool:
        file_path = os.path.join(self.files_dir, os.path.basename(storage_key))
        if not os.path.exists(file_path):
            raise FileNotFoundError(f"File {storage_key} not found")

        # Check first 8 KB for NUL bytes
        with open(file_path, "rb") as f:
            chunk = f.read(8192)
            if b"\x00" in chunk:
                return True
        return False

    def read_file_lines(self, storage_key: str) -> List[str]:
        file_path = os.path.join(self.files_dir, os.path.basename(storage_key))
        if not os.path.exists(file_path):
            raise FileNotFoundError(f"File {storage_key} not found")

        lines = []
        with open(file_path, "r", encoding="utf-8", errors="replace") as f:
            for line in f:
                lines.append(line.rstrip("\r\n"))
        return lines

    def delete_file(self, storage_key: str) -> None:
        file_path = os.path.join(self.files_dir, os.path.basename(storage_key))
        if os.path.exists(file_path):
            os.remove(file_path)

    def cleanup_upload(self, upload_id: str) -> None:
        safe_id = "".join(c for c in upload_id if c.isalnum() or c in "-_")
        upload_chunk_dir = os.path.join(self.chunks_dir, safe_id)
        if os.path.exists(upload_chunk_dir):
            shutil.rmtree(upload_chunk_dir, ignore_errors=True)

    def save_avatar_bytes(self, user_id: str, ext: str, data: bytes) -> str:
        safe_uid = "".join(c for c in user_id if c.isalnum() or c in "-_")
        safe_ext = ext.lower() if ext.startswith(".") else f".{ext.lower()}"
        avatar_key = f"{safe_uid}_{uuid.uuid4().hex[:12]}{safe_ext}"
        dest_path = os.path.join(self.avatars_dir, avatar_key)
        with open(dest_path, "wb") as f:
            f.write(data)
        return avatar_key

    def read_avatar_bytes(self, avatar_key: str) -> bytes:
        file_path = os.path.join(self.avatars_dir, os.path.basename(avatar_key))
        if not os.path.exists(file_path):
            raise FileNotFoundError(f"Avatar {avatar_key} not found")
        with open(file_path, "rb") as f:
            return f.read()

    def delete_avatar(self, avatar_key: str) -> None:
        if not avatar_key:
            return
        file_path = os.path.join(self.avatars_dir, os.path.basename(avatar_key))
        if os.path.exists(file_path):
            os.remove(file_path)


class S3StorageService(StorageService):
    """
    S3 / Cloudflare R2 pluggable storage implementation.
    If boto3 is not installed or credentials are empty, falls back gracefully.
    """
    def __init__(self):
        try:
            import boto3
            self.s3_client = boto3.client(
                "s3",
                endpoint_url=settings.S3_ENDPOINT_URL,
                aws_access_key_id=settings.S3_ACCESS_KEY_ID,
                aws_secret_access_key=settings.S3_SECRET_ACCESS_KEY,
            )
            self.bucket = settings.S3_BUCKET
        except Exception as e:
            self.s3_client = None
            self.bucket = None
        self.local_fallback = LocalStorageService()

    def save_chunk(self, upload_id: str, index: int, data: bytes) -> int:
        return self.local_fallback.save_chunk(upload_id, index, data)

    def save_file_bytes(self, original_filename: str, data: bytes) -> str:
        storage_key = self.local_fallback.save_file_bytes(original_filename, data)
        if self.s3_client and self.bucket:
            local_path = os.path.join(self.local_fallback.files_dir, storage_key)
            self.s3_client.upload_file(local_path, self.bucket, storage_key)
        return storage_key

    def assemble_chunks(self, upload_id: str, expected_sha256: str, original_filename: str) -> Tuple[str, int, str]:
        storage_key, total_size, calculated_sha256 = self.local_fallback.assemble_chunks(
            upload_id, expected_sha256, original_filename
        )
        if self.s3_client and self.bucket:
            local_path = os.path.join(self.local_fallback.files_dir, storage_key)
            self.s3_client.upload_file(local_path, self.bucket, storage_key)
        return storage_key, total_size, calculated_sha256

    def check_is_binary(self, storage_key: str) -> bool:
        return self.local_fallback.check_is_binary(storage_key)

    def read_file_lines(self, storage_key: str) -> List[str]:
        return self.local_fallback.read_file_lines(storage_key)

    def delete_file(self, storage_key: str) -> None:
        self.local_fallback.delete_file(storage_key)
        if self.s3_client and self.bucket:
            try:
                self.s3_client.delete_object(Bucket=self.bucket, Key=storage_key)
            except Exception:
                pass

    def cleanup_upload(self, upload_id: str) -> None:
        self.local_fallback.cleanup_upload(upload_id)

    def save_avatar_bytes(self, user_id: str, ext: str, data: bytes) -> str:
        avatar_key = self.local_fallback.save_avatar_bytes(user_id, ext, data)
        if self.s3_client and self.bucket:
            local_path = os.path.join(self.local_fallback.avatars_dir, avatar_key)
            self.s3_client.upload_file(local_path, self.bucket, f"avatars/{avatar_key}")
        return avatar_key

    def read_avatar_bytes(self, avatar_key: str) -> bytes:
        try:
            return self.local_fallback.read_avatar_bytes(avatar_key)
        except FileNotFoundError:
            if self.s3_client and self.bucket:
                local_path = os.path.join(self.local_fallback.avatars_dir, os.path.basename(avatar_key))
                self.s3_client.download_file(self.bucket, f"avatars/{os.path.basename(avatar_key)}", local_path)
                return self.local_fallback.read_avatar_bytes(avatar_key)
            raise

    def delete_avatar(self, avatar_key: str) -> None:
        self.local_fallback.delete_avatar(avatar_key)
        if avatar_key and self.s3_client and self.bucket:
            try:
                self.s3_client.delete_object(Bucket=self.bucket, Key=f"avatars/{os.path.basename(avatar_key)}")
            except Exception:
                pass


_storage_singleton: Optional[StorageService] = None


def get_storage() -> StorageService:
    global _storage_singleton
    if _storage_singleton is None:
        if settings.S3_BUCKET and settings.S3_ACCESS_KEY_ID and settings.S3_SECRET_ACCESS_KEY:
            _storage_singleton = S3StorageService()
        else:
            _storage_singleton = LocalStorageService()
    return _storage_singleton
