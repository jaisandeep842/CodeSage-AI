import uuid
from datetime import datetime, timedelta, timezone
import jwt
import pytest
from app.config import settings


@pytest.mark.asyncio
async def test_register_success(client):
    res = await client.post(
        "/api/auth/register",
        json={
            "name": "Jane Developer",
            "email": "jane@example.com",
            "password": "validpassword123"
        }
    )
    assert res.status_code == 201
    data = res.json()
    assert "access_token" in data
    assert data["user"]["email"] == "jane@example.com"
    assert data["user"]["name"] == "Jane Developer"
    assert "password" not in data["user"]
    assert "password_hash" not in data["user"]


@pytest.mark.asyncio
async def test_register_duplicate_email(client, test_user):
    res = await client.post(
        "/api/auth/register",
        json={
            "name": "Duplicate User",
            "email": test_user.email,
            "password": "somepassword123"
        }
    )
    assert res.status_code == 400
    assert "already exists" in res.json()["detail"]


@pytest.mark.asyncio
async def test_register_short_password(client):
    res = await client.post(
        "/api/auth/register",
        json={
            "name": "Short Pass",
            "email": "short@example.com",
            "password": "short"
        }
    )
    assert res.status_code == 422


@pytest.mark.asyncio
async def test_login_success(client, test_user):
    res = await client.post(
        "/api/auth/login",
        json={
            "email": test_user.email,
            "password": "securepassword123"
        }
    )
    assert res.status_code == 200
    data = res.json()
    assert "access_token" in data
    assert data["user"]["email"] == test_user.email


@pytest.mark.asyncio
async def test_login_invalid_password(client, test_user):
    res = await client.post(
        "/api/auth/login",
        json={
            "email": test_user.email,
            "password": "wrongpassword"
        }
    )
    assert res.status_code == 401
    assert "Incorrect email or password" in res.json()["detail"]


@pytest.mark.asyncio
async def test_unauthorized_access(client):
    res = await client.get("/api/auth/me")
    assert res.status_code == 401

    res_reviews = await client.get("/api/reviews")
    assert res_reviews.status_code == 401


@pytest.mark.asyncio
async def test_authorized_get_me(client, auth_headers, test_user):
    res = await client.get("/api/auth/me", headers=auth_headers)
    assert res.status_code == 200
    data = res.json()
    assert data["id"] == test_user.id
    assert data["email"] == test_user.email


@pytest.mark.asyncio
async def test_update_profile(client, auth_headers):
    res = await client.patch(
        "/api/auth/me",
        headers=auth_headers,
        json={"name": "Updated Name"}
    )
    assert res.status_code == 200
    assert res.json()["name"] == "Updated Name"


@pytest.mark.asyncio
async def test_change_password(client, auth_headers, test_user):
    bad_res = await client.post(
        "/api/auth/change-password",
        headers=auth_headers,
        json={"current_password": "wrongpassword", "new_password": "newsecurepassword123"}
    )
    assert bad_res.status_code == 400

    good_res = await client.post(
        "/api/auth/change-password",
        headers=auth_headers,
        json={"current_password": "securepassword123", "new_password": "newsecurepassword123"}
    )
    assert good_res.status_code == 200

    login_res = await client.post(
        "/api/auth/login",
        json={"email": test_user.email, "password": "newsecurepassword123"}
    )
    assert login_res.status_code == 200


@pytest.mark.asyncio
async def test_supabase_jwt_auto_provision_and_password_guard(client, monkeypatch):
    supa_secret = "supabase-test-jwt-secret-minimum-32-chars"
    monkeypatch.setattr(settings, "SUPABASE_JWT_SECRET", supa_secret)

    sb_user_id = str(uuid.uuid4())
    supa_token = jwt.encode(
        {
            "sub": sb_user_id,
            "email": "supabase.user@example.com",
            "aud": "authenticated",
            "user_metadata": {"full_name": "Supabase User"},
            "exp": datetime.now(timezone.utc) + timedelta(hours=1),
        },
        supa_secret,
        algorithm="HS256",
    )
    headers = {"Authorization": f"Bearer {supa_token}"}

    me_res = await client.get("/api/auth/me", headers=headers)
    assert me_res.status_code == 200
    assert me_res.json()["id"] == sb_user_id
    assert me_res.json()["email"] == "supabase.user@example.com"
    assert me_res.json()["name"] == "Supabase User"

    pw_res = await client.post(
        "/api/auth/change-password",
        headers=headers,
        json={"current_password": "ignoredpassword", "new_password": "newsecurepassword123"},
    )
    assert pw_res.status_code == 400
    assert "Supabase" in pw_res.json()["detail"]
