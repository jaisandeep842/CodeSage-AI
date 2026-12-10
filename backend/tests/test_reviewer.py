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

    # Second user requests test_user's review, export-zip, retry, delete, or lists reviews -> isolated
    res = await client.get(f"/api/reviews/{review.id}", headers=second_auth_headers)
    assert res.status_code == 404
    assert "Review not found" in res.json()["detail"]

    res_list = await client.get("/api/reviews", headers=second_auth_headers)
    assert res_list.status_code == 200
    assert all(r["id"] != review.id for r in res_list.json())

    # Second user cannot start a review using test_user's file_id
    other_file = FileRecord(
        user_id=test_user.id,
        name="private.py",
        size=10,
        storage_key="private.py",
        sha256="a" * 64,
    )
    db_session.add(other_file)
    db_session.commit()
    res_create = await client.post("/api/reviews", headers=second_auth_headers, json={"file_ids": [other_file.id]})
    assert res_create.status_code == 404

    res_export = await client.get(f"/api/reviews/{review.id}/export-zip", headers=second_auth_headers)
    assert res_export.status_code == 404

    res_retry = await client.post(f"/api/reviews/{review.id}/retry", headers=second_auth_headers)
    assert res_retry.status_code == 404

    res_del = await client.delete(f"/api/reviews/{review.id}", headers=second_auth_headers)
    assert res_del.status_code == 404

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


@pytest.mark.asyncio
async def test_zip_project_upload_analysis_and_export_zip_e2e(
    client, auth_headers, second_auth_headers, db_session
):
    import io
    import hashlib
    import zipfile
    import asyncio
    from app.models import Upload

    zip_buf = io.BytesIO()
    with zipfile.ZipFile(zip_buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("demo_app/main.py", "def add(a, b):\n    return eval('a + b')\n")
        zf.writestr("demo_app/node_modules/skip.js", "console.log('ignore');\n")
        zf.writestr("../../outside.py", "print('traversal')\n")
    zip_bytes = zip_buf.getvalue()
    sha = hashlib.sha256(zip_bytes).hexdigest()

    init_res = await client.post(
        "/api/uploads/init",
        headers=auth_headers,
        json={"name": "demo_app.zip", "size": len(zip_bytes), "sha256": sha},
    )
    assert init_res.status_code == 201
    upload_id = init_res.json()["upload_id"]

    mid = len(zip_bytes) // 2
    c0 = await client.put(
        f"/api/uploads/{upload_id}/chunks/0",
        headers={**auth_headers, "Content-Type": "application/octet-stream"},
        content=zip_bytes[:mid],
    )
    assert c0.status_code == 200
    c1 = await client.put(
        f"/api/uploads/{upload_id}/chunks/1",
        headers={**auth_headers, "Content-Type": "application/octet-stream"},
        content=zip_bytes[mid:],
    )
    assert c1.status_code == 200

    comp_res = await client.post(f"/api/uploads/{upload_id}/complete", headers=auth_headers)
    assert comp_res.status_code == 200
    comp_data = comp_res.json()
    assert comp_data["is_project"] is True
    assert comp_data["files_count"] == 1
    assert any(ep.endswith("main.py") for ep in comp_data["entry_points"])
    extracted_ids = comp_data["project_file_ids"]
    assert len(extracted_ids) == 1

    # Mock LLM and schedule background job deterministically
    mock_findings = [
        {
            "line": 2,
            "severity": "High",
            "title": "Unsafe eval usage",
            "explanation": "eval executes arbitrary code",
            "fix": "return a + b",
        }
    ]
    created_tasks = []
    real_create_task = asyncio.create_task

    def capture_task(coro):
        task = real_create_task(coro)
        created_tasks.append(task)
        return task

    with patch("app.routes.reviews.asyncio.create_task", side_effect=capture_task), patch(
        "app.services.reviewer.analyze_code_chunk_with_llm",
        new=AsyncMock(return_value=(mock_findings, 120)),
    ):
        rev_res = await client.post(
            "/api/reviews",
            headers=auth_headers,
            json={"file_ids": extracted_ids},
        )
        assert rev_res.status_code == 202
        review_id = rev_res.json()["review_id"]
        if created_tasks:
            await asyncio.gather(*created_tasks)

    detail_res = await client.get(f"/api/reviews/{review_id}", headers=auth_headers)
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail["status"] == "done"
    assert len(detail["files"]) == 1
    assert any(f["title"] == "Unsafe eval usage" for f in detail["files"][0]["findings"])

    export_res = await client.get(f"/api/reviews/{review_id}/export-zip", headers=auth_headers)
    assert export_res.status_code == 200
    assert export_res.headers["content-type"] == "application/zip"

    with zipfile.ZipFile(io.BytesIO(export_res.content), "r") as out_zip:
        names = out_zip.namelist()
        assert "CODESAGE_REMEDIATION_SUMMARY.md" in names
        main_entry = next((n for n in names if n.endswith("main.py")), None)
        assert main_entry is not None
        patched = out_zip.read(main_entry).decode("utf-8")
        assert "return a + b" in patched

    # Cross-user isolation on extracted file and review export
    iso_export = await client.get(f"/api/reviews/{review_id}/export-zip", headers=second_auth_headers)
    assert iso_export.status_code == 404
    iso_review = await client.post(
        "/api/reviews", headers=second_auth_headers, json={"file_ids": extracted_ids}
    )
    assert iso_review.status_code == 404

    # Cleanup stored files
    for rec in db_session.query(FileRecord).filter(FileRecord.upload_id == upload_id).all():
        storage = get_storage()
        storage.delete_file(rec.storage_key)


def test_sqlite_migration_idempotency_and_data_preservation(tmp_path):
    import sqlite3
    from sqlalchemy import create_engine
    import app.db as db_mod

    db_file = tmp_path / "legacy_migration_test.db"
    conn = sqlite3.connect(str(db_file))
    conn.execute(
        """
        CREATE TABLE users (
            id VARCHAR(36) NOT NULL PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            email VARCHAR(255) NOT NULL UNIQUE,
            password_hash VARCHAR(255) NOT NULL,
            created_at DATETIME NOT NULL
        )
        """
    )
    conn.execute(
        "INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
        ("u-legacy-1", "Legacy User", "legacy@example.com", "hashed", "2026-01-01 00:00:00"),
    )
    conn.commit()
    conn.close()

    orig_engine = db_mod.engine
    temp_engine = create_engine(f"sqlite:///{db_file.as_posix()}", connect_args={"check_same_thread": False})
    db_mod.engine = temp_engine
    try:
        db_mod.init_db_schema()
        db_mod.init_db_schema()  # Second run must be idempotent
    finally:
        db_mod.engine = orig_engine
        temp_engine.dispose()

    check = sqlite3.connect(str(db_file))
    cols = {row[1]: row for row in check.execute("PRAGMA table_info(users)").fetchall()}
    assert cols["email"][3] == 0  # email is nullable
    for col in ("full_name", "phone", "avatar_url", "email_verified", "phone_verified", "updated_at"):
        assert col in cols

    indexes = {row[1] for row in check.execute("PRAGMA index_list(users)").fetchall()}
    assert "ix_users_email" in indexes
    assert "ix_users_phone" in indexes

    row = check.execute("SELECT name, full_name, email FROM users WHERE id='u-legacy-1'").fetchone()
    assert row == ("Legacy User", "Legacy User", "legacy@example.com")
    check.close()
