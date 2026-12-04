from datetime import datetime, timedelta, timezone
from sqlalchemy.orm import Session
from fastapi import HTTPException, status
from app.config import settings
from app.models import Review


def check_review_rate_limit(db: Session, user_id: str) -> None:
    now = datetime.now(timezone.utc)
    one_hour_ago = now - timedelta(hours=1)
    one_day_ago = now - timedelta(days=1)

    # Check 1-hour limit
    hourly_reviews = (
        db.query(Review)
        .filter(Review.user_id == user_id, Review.created_at >= one_hour_ago)
        .order_by(Review.created_at.asc())
        .all()
    )
    if len(hourly_reviews) >= settings.RATE_LIMIT_REVIEWS_PER_HOUR:
        oldest = hourly_reviews[0].created_at
        if oldest.tzinfo is None:
            oldest = oldest.replace(tzinfo=timezone.utc)
        retry_after = max(1, int((oldest + timedelta(hours=1) - now).total_seconds()))
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Rate limit exceeded: at most {settings.RATE_LIMIT_REVIEWS_PER_HOUR} review requests per hour. Please try again later.",
            headers={"Retry-After": str(retry_after)},
        )

    # Check 24-hour limit
    daily_reviews = (
        db.query(Review)
        .filter(Review.user_id == user_id, Review.created_at >= one_day_ago)
        .order_by(Review.created_at.asc())
        .all()
    )
    if len(daily_reviews) >= settings.RATE_LIMIT_REVIEWS_PER_DAY:
        oldest = daily_reviews[0].created_at
        if oldest.tzinfo is None:
            oldest = oldest.replace(tzinfo=timezone.utc)
        retry_after = max(1, int((oldest + timedelta(days=1) - now).total_seconds()))
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Rate limit exceeded: at most {settings.RATE_LIMIT_REVIEWS_PER_DAY} review requests per day. Please try again later.",
            headers={"Retry-After": str(retry_after)},
        )
