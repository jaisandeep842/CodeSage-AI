import pytest
from unittest.mock import patch, AsyncMock
from app.services.reviewer import split_file_into_chunks, execute_review_job
from app.models import Review, ReviewFile, FileRecord, Finding, LLMCache
from app.config import settings
from app.services.storage import get_storage
from tests.conftest import TestingSessionLocal


def test_split_file_into_chunks_logic():
    lines = [f"line_{i}" for i in range(1, 701)]

    chunks = split_file_into_chunks(lines, chunk_size=300, overlap=20)
    assert len(chunks) == 3

    assert chunks[0]["start_line"] == 1
    assert chunks[0]["end_line"] == 300

    assert chunks[1]["start_line"] == 281
    assert chunks[1]["end_line"] == 580

    assert chunks[2]["start_line"] == 561
    assert chunks[2]["end_line"] == 700

    assert "1: line_1" in chunks[0]["code"]
    assert "300: line_300" in chunks[0]["code"]
    assert "281: line_281" in chunks[1]["code"]


@pytest.mark.asyncio
async def test_another_user_review_returns_404(client, auth_headers, second_auth_headers, test_user, db_session):
    review = Review(
        user_id=test_user.id,
        status="done",
        summary={"status_text": "Review complete"}
    )
    db_session.add(review)
    db_session.commit()

    # Second user requests test_user's review -> 404
    res = await client.get(f"/api/reviews/{review.id}", headers=second_auth_headers)
    assert res.status_code == 404
    assert "Review not found" in res.json()["detail"]

    # First user requests their own review -> 200
    res_owner = await client.get(f"/api/reviews/{review.id}", headers=auth_headers)
    assert res_owner.status_code == 200
    assert res_owner.json()["id"] == review.id


@pytest.mark.asyncio
async def test_token_budget_stops_review_as_partial(db_session, test_user):
    storage = get_storage()
    file_record = FileRecord(
        user_id=test_user.id,
        name="large_app.py",
        size=1000,
        storage_key="test_large_app.py",
        sha256="1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef"
    )
    db_session.add(file_record)
    db_session.commit()

    file_path = f"{storage.files_dir}/{file_record.storage_key}"
    with open(file_path, "w", encoding="utf-8") as f:
        for i in range(1, 651):
            f.write(f"print('line {i}')\n")

    review = Review(
        user_id=test_user.id,
        status="queued"
    )
    db_session.add(review)
    db_session.commit()

    rf = ReviewFile(
        review_id=review.id,
        file_id=file_record.id,
        status="pending"
    )
    db_session.add(rf)
    db_session.commit()

    review_id = review.id

    original_max = settings.MAX_TOKENS_PER_REVIEW
    settings.MAX_TOKENS_PER_REVIEW = 1000

    mock_findings = [
        {
            "line": 42,
            "severity": "High",
            "title": "Mock Issue",
            "explanation": "Test explanation",
            "fix": "fix_code()"
        }
    ]
    with patch(
        "app.services.reviewer.analyze_code_chunk_with_llm",
        new=AsyncMock(return_value=(mock_findings, 600))
    ):
        await execute_review_job(review_id, TestingSessionLocal)

    check_db = TestingSessionLocal()
    try:
        saved_review = check_db.query(Review).filter(Review.id == review_id).first()
        assert saved_review.status == "partial"
        assert saved_review.summary is not None
        assert "Token budget" in saved_review.summary.get("partial_reason", "")
    finally:
        check_db.close()
        settings.MAX_TOKENS_PER_REVIEW = original_max
        storage.delete_file(file_record.storage_key)


@pytest.mark.asyncio
async def test_reviewer_deduplication(db_session, test_user):
    storage = get_storage()
    file_record = FileRecord(
        user_id=test_user.id,
        name="dup_test.py",
        size=100,
        storage_key="test_dup_test.py",
        sha256="fedcba0987654321fedcba0987654321fedcba0987654321fedcba0987654321"
    )
    db_session.add(file_record)
    db_session.commit()

    file_path = f"{storage.files_dir}/{file_record.storage_key}"
    with open(file_path, "w", encoding="utf-8") as f:
        f.write("def foo():\n    pass\n")

    review = Review(user_id=test_user.id, status="queued")
    db_session.add(review)
    db_session.commit()

    rf = ReviewFile(review_id=review.id, file_id=file_record.id, status="pending")
    db_session.add(rf)
    db_session.commit()

    review_id = review.id
    rf_id = rf.id

    mock_duplicate_findings = [
        {"line": 10, "severity": "Medium", "title": "Duplicated Issue", "explanation": "Exp 1", "fix": "Fix 1"},
        {"line": 10, "severity": "Medium", "title": "Duplicated Issue", "explanation": "Exp 2", "fix": "Fix 2"},
    ]

    with patch(
        "app.services.reviewer.analyze_code_chunk_with_llm",
        new=AsyncMock(return_value=(mock_duplicate_findings, 100))
    ):
        await execute_review_job(review_id, TestingSessionLocal)

    check_db = TestingSessionLocal()
    try:
        findings = check_db.query(Finding).filter(Finding.review_file_id == rf_id).all()
        assert len(findings) == 1
        assert findings[0].line == 10
        assert findings[0].title == "Duplicated Issue"
    finally:
        check_db.close()
        storage.delete_file(file_record.storage_key)
