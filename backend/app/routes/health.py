from fastapi import APIRouter

router = APIRouter(tags=["health"])


@router.get("/")
def root_status():
    return {"status": "ok", "service": "CodeSage AI API"}


@router.get("/health")
def health_check():
    return {"status": "ok"}
