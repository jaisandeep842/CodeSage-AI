import os
from typing import Tuple, List, Dict, Any
from sqlalchemy.orm import Session
from fastapi import HTTPException, status
from app.config import settings
from app.models import Upload, FileRecord
from app.services.storage import get_storage
from app.services.project_extractor import extract_and_catalog_zip_project

ALLOWED_EXTENSIONS = {
    ".py", ".js", ".jsx", ".ts", ".tsx", ".java", ".c", ".cpp", ".h", ".hpp",
    ".cs", ".go", ".rs", ".php", ".rb", ".kt", ".swift", ".html", ".css",
    ".sql", ".txt", ".md", ".json", ".yaml", ".yml", ".zip"
}


def validate_file_extension(filename: str) -> str:
    ext = os.path.splitext(filename)[1].lower()
    if not ext or ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file extension '{ext}'. Allowed extensions: {', '.join(sorted(ALLOWED_EXTENSIONS))}"
        )
    return ext


def init_upload(db: Session, user_id: str, name: str, size: int, sha256: str) -> Upload:
    if size <= 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File size must be greater than 0"
        )
    if size > settings.MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File exceeds maximum upload limit of {settings.MAX_UPLOAD_BYTES / (1024*1024*1024):.1f} GB"
        )

    validate_file_extension(name)

    if not sha256 or len(sha256) != 64:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Valid SHA-256 checksum (64 hex characters) is required"
        )

    upload = Upload(
        user_id=user_id,
        name=os.path.basename(name),
        size=size,
        sha256=sha256.lower(),
        status="pending"
    )
    db.add(upload)
    db.commit()
    db.refresh(upload)
    return upload


def save_upload_chunk(db: Session, user_id: str, upload_id: str, index: int, data: bytes) -> int:
    upload = db.query(Upload).filter(Upload.id == upload_id, Upload.user_id == user_id).first()
    if not upload:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Upload not found"
        )

    if upload.status == "completed":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Upload has already been completed"
        )

    storage = get_storage()
    bytes_written = storage.save_chunk(upload_id, index, data)
    return bytes_written


def complete_upload(db: Session, user_id: str, upload_id: str) -> Tuple[FileRecord, List[FileRecord], Dict[str, Any]]:
    upload = db.query(Upload).filter(Upload.id == upload_id, Upload.user_id == user_id).first()
    if not upload:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Upload not found"
        )

    if upload.status == "completed":
        file_rec = db.query(FileRecord).filter(
            FileRecord.upload_id == upload.id,
            FileRecord.user_id == user_id
        ).first()
        if file_rec:
            # Check if there are project child files
            child_files = db.query(FileRecord).filter(
                FileRecord.upload_id == upload.id,
                FileRecord.user_id == user_id,
                FileRecord.id != file_rec.id
            ).all()
            if child_files:
                return file_rec, child_files, {"is_project": True, "total_files": len(child_files)}
            return file_rec, [file_rec], {"is_project": False, "total_files": 1}

    storage = get_storage()
    try:
        storage_key, assembled_size, calculated_sha256 = storage.assemble_chunks(
            upload_id=upload.id,
            expected_sha256=upload.sha256,
            original_filename=upload.name
        )
    except ValueError as e:
        upload.status = "failed"
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e)
        )

    is_zip = upload.name.lower().endswith(".zip")

    if not is_zip:
        # Check if binary for normal source code files
        if storage.check_is_binary(storage_key):
            storage.delete_file(storage_key)
            upload.status = "failed"
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Binary files are not allowed. Please upload source code or plain text files."
            )

    # Base record for the uploaded package
    file_record = FileRecord(
        user_id=user_id,
        upload_id=upload.id,
        name=upload.name,
        relative_path=upload.name,
        size=assembled_size,
        storage_key=storage_key,
        sha256=calculated_sha256
    )
    upload.status = "completed"
    db.add(file_record)
    db.commit()
    db.refresh(file_record)

    # If it's a project ZIP archive, unpack and catalog discovered files
    if is_zip:
        zip_full_path = os.path.join(storage.files_dir, storage_key)
        try:
            extracted_records, project_summary = extract_and_catalog_zip_project(
                zip_path=zip_full_path,
                user_id=user_id,
                upload_id=upload.id,
                db=db
            )
            if not extracted_records:
                raise ValueError("No supported source code files found in the uploaded ZIP archive.")
            return file_record, extracted_records, project_summary
        except Exception as e:
            upload.status = "failed"
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Project extraction failed: {str(e)}"
            )

    return file_record, [file_record], {"is_project": False, "total_files": 1}
