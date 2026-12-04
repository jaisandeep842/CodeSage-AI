import asyncio
from typing import List, Optional, Any, Dict
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks, status, Response
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy.orm import Session
from app.db import get_db, SessionLocal
from app.models import User, Review, ReviewFile, FileRecord, Finding
from app.auth import get_current_user
from app.services.ratelimit import check_review_rate_limit
from app.services.reviewer import execute_review_job
from app.services.patcher import generate_corrected_project_zip

router = APIRouter(prefix="/reviews", tags=["reviews"])


class CreateReviewRequest(BaseModel):
    file_ids: List[str] = Field(min_length=1)


class ReviewInitResponse(BaseModel):
    review_id: str
    id: Optional[str] = None
    status: str

    def __init__(self, **data):
        if "id" not in data and "review_id" in data:
            data["id"] = data["review_id"]
        super().__init__(**data)


class FindingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    line: int
    severity: str
    category: str = "Programming Errors"
    title: str
    explanation: str
    why_it_matters: Optional[str] = None
    original_code: Optional[str] = None
    fix: str
    suggested_patch: Optional[str] = None


class ReviewFileOut(BaseModel):
    id: str
    file_id: str
    name: str
    relative_path: Optional[str] = None
    size: int
    status: str
    error: Optional[str] = None
    findings: List[FindingOut] = []


class ReviewDetailResponse(BaseModel):
    id: str
    status: str
    created_at: Any
    finished_at: Optional[Any] = None
    summary: Optional[Dict[str, Any]] = None
    files: List[ReviewFileOut] = []
    review_files: List[ReviewFileOut] = []


class ReviewListItem(BaseModel):
    id: str
    status: str
    created_at: Any
    finished_at: Optional[Any] = None
    summary: Optional[Dict[str, Any]] = None
    file_count: int
    file_names: List[str]


@router.post("", response_model=ReviewInitResponse, status_code=status.HTTP_202_ACCEPTED)
async def create_review(
    req: CreateReviewRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    check_review_rate_limit(db, current_user.id)

    unique_file_ids = list(dict.fromkeys(req.file_ids))
    files = (
        db.query(FileRecord)
        .filter(FileRecord.id.in_(unique_file_ids), FileRecord.user_id == current_user.id)
        .all()
    )
    if len(files) != len(unique_file_ids):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="One or more specified files not found"
        )

    is_project = 1 if len(files) > 1 or any(f.relative_path and "/" in f.relative_path for f in files) else 0
    project_name = None
    if is_project:
        for f in files:
            if f.relative_path and "/" in f.relative_path:
                project_name = f.relative_path.split("/")[0]
                break

    review = Review(
        user_id=current_user.id,
        status="queued",
        is_project=is_project,
        project_name=project_name,
        summary={
            "current_file": 0,
            "total_files": len(files),
            "current_chunk": 0,
            "total_chunks": 0,
            "status_text": "Queued for review...",
            "tokens_used": 0,
            "total_findings": 0,
            "high": 0,
            "medium": 0,
            "low": 0
        }
    )
    db.add(review)
    db.commit()
    db.refresh(review)

    for f in files:
        rf = ReviewFile(
            review_id=review.id,
            file_id=f.id,
            status="pending"
        )
        db.add(rf)
    db.commit()

    asyncio.create_task(execute_review_job(review.id, SessionLocal))

    return ReviewInitResponse(
        review_id=review.id,
        id=review.id,
        status=review.status
    )


@router.get("", response_model=List[ReviewListItem])
def get_user_reviews(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    reviews = (
        db.query(Review)
        .filter(Review.user_id == current_user.id)
        .order_by(Review.created_at.desc())
        .all()
    )

    items = []
    for r in reviews:
        file_names = []
        for rf in r.review_files:
            if rf.file_record:
                file_names.append(rf.file_record.name)
        items.append(
            ReviewListItem(
                id=r.id,
                status=r.status,
                created_at=r.created_at.isoformat() if r.created_at else None,
                finished_at=r.finished_at.isoformat() if r.finished_at else None,
                summary=r.summary or {},
                file_count=len(r.review_files),
                file_names=file_names
            )
        )
    return items


@router.get("/{review_id}", response_model=ReviewDetailResponse)
async def get_review_detail(
    review_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    review = (
        db.query(Review)
        .filter(Review.id == review_id, Review.user_id == current_user.id)
        .first()
    )
    if not review:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Review not found"
        )

    # Auto-resume review if worker was interrupted by server reload or crash
    if review.status in ("running", "queued"):
        from app.services.reviewer import is_review_active, execute_review_job
        if not is_review_active(review.id):
            print(f"[CodeSage AI] Auto-resuming interrupted review {review.id} in background...")
            asyncio.create_task(execute_review_job(review.id, SessionLocal))

    file_outs = []
    for rf in review.review_files:
        findings_out = [
            FindingOut(
                id=f.id,
                line=f.line,
                severity=f.severity,
                category=getattr(f, "category", "Programming Errors") or "Programming Errors",
                title=f.title,
                explanation=f.explanation,
                why_it_matters=getattr(f, "why_it_matters", None),
                original_code=getattr(f, "original_code", None),
                fix=f.fix,
                suggested_patch=getattr(f, "suggested_patch", None) or f.fix
            )
            for f in rf.findings
        ]
        file_outs.append(
            ReviewFileOut(
                id=rf.id,
                file_id=rf.file_id,
                name=rf.file_record.name if rf.file_record else "Unknown",
                relative_path=rf.file_record.relative_path if rf.file_record else rf.file_record.name if rf.file_record else "Unknown",
                size=rf.file_record.size if rf.file_record else 0,
                status=rf.status,
                error=rf.error,
                findings=findings_out
            )
        )

    return ReviewDetailResponse(
        id=review.id,
        status=review.status,
        created_at=review.created_at.isoformat() if review.created_at else None,
        finished_at=review.finished_at.isoformat() if review.finished_at else None,
        summary=review.summary or {},
        files=file_outs,
        review_files=file_outs
    )


@router.get("/{review_id}/export-zip")
def export_corrected_project(
    review_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    review = (
        db.query(Review)
        .filter(Review.id == review_id, Review.user_id == current_user.id)
        .first()
    )
    if not review:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Review not found"
        )

    zip_buffer = generate_corrected_project_zip(db, review)
    filename = f"CodeSage_Corrected_{review.id[:8]}.zip"
    return Response(
        content=zip_buffer.getvalue(),
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"'
        }
    )


@router.delete("/{review_id}")
def delete_review(
    review_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    review = (
        db.query(Review)
        .filter(Review.id == review_id, Review.user_id == current_user.id)
        .first()
    )
    if not review:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Review not found"
        )

    db.delete(review)
    db.commit()
    return {"message": "Review deleted successfully"}


@router.post("/{review_id}/retry")
async def retry_review(
    review_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    review = (
        db.query(Review)
        .filter(Review.id == review_id, Review.user_id == current_user.id)
        .first()
    )
    if not review:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Review not found"
        )

    from app.services.reviewer import is_review_active
    if is_review_active(review.id):
        return {"status": "already_running", "review_id": review.id}

    if review.status not in ("done", "partial"):
        review.status = "running"
        db.commit()
        asyncio.create_task(execute_review_job(review.id, SessionLocal))
    return {"status": "resumed", "review_id": review.id}

