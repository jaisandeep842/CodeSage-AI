from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from app.db import get_db
from app.models import User
from app.auth import get_current_user
from app.config import settings
from app.services.uploads import (
    init_upload,
    save_upload_chunk,
    complete_upload
)

router = APIRouter(prefix="/uploads", tags=["uploads"])


class InitUploadRequest(BaseModel):
    name: str = Field(min_length=1)
    size: int = Field(gt=0)
    sha256: str = Field(min_length=64, max_length=64)
    extension: str = ""


class InitUploadResponse(BaseModel):
    upload_id: str
    chunk_size: int


from typing import List, Optional, Dict, Any

class CompleteUploadResponse(BaseModel):
    file_id: str
    name: str
    size: int
    is_project: bool = False
    files_count: int = 1
    project_file_ids: List[str] = []
    entry_points: List[str] = []


@router.post("/init", response_model=InitUploadResponse, status_code=status.HTTP_201_CREATED)
def initialize_upload(
    req: InitUploadRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    upload = init_upload(
        db=db,
        user_id=current_user.id,
        name=req.name,
        size=req.size,
        sha256=req.sha256
    )
    return InitUploadResponse(
        upload_id=upload.id,
        chunk_size=settings.CHUNK_SIZE_BYTES
    )


@router.put("/{upload_id}/chunks/{index}")
async def upload_chunk(
    upload_id: str,
    index: int,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    chunk_data = await request.body()
    if not chunk_data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Chunk data cannot be empty"
        )

    bytes_written = save_upload_chunk(
        db=db,
        user_id=current_user.id,
        upload_id=upload_id,
        index=index,
        data=chunk_data
    )
    return {
        "status": "ok",
        "upload_id": upload_id,
        "index": index,
        "bytes_written": bytes_written
    }


@router.post("/{upload_id}/complete", response_model=CompleteUploadResponse)
def finish_upload(
    upload_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    master_file, file_records, project_summary = complete_upload(
        db=db,
        user_id=current_user.id,
        upload_id=upload_id
    )

    is_proj = project_summary.get("is_project", False)
    file_ids = [f.id for f in file_records]

    return CompleteUploadResponse(
        file_id=master_file.id,
        name=master_file.name,
        size=master_file.size,
        is_project=is_proj,
        files_count=len(file_records),
        project_file_ids=file_ids,
        entry_points=project_summary.get("entry_points", [])
    )
