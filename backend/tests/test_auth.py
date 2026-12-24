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
    supa_url = "https://example.supabase.co"
    monkeypatch.setattr(settings, "SUPABASE_JWT_SECRET", supa_secret)
    monkeypatch.setattr(settings, "SUPABASE_URL", supa_url)

    sb_user_id = str(uuid.uuid4())
    supa_token = jwt.encode(
        {
            "sub": sb_user_id,
            "email": "supabase.user@example.com",
            "aud": "authenticated",
            "iss": f"{supa_url}/auth/v1",
            "email_verified": True,
            "user_metadata": {"full_name": "Supabase User"},
            "exp": datetime.now(timezone.utc) + timedelta(hours=1),
        },
        supa_secret,
        algorithm="HS256",
    )
    headers = {"Authorization": f"Bearer {supa_token}"}

    me_res = await client.get("/api/auth/me", headers=headers)
    assert me_res.status_code == 200
    data = me_res.json()
    assert data["id"] == sb_user_id
    assert data["email"] == "supabase.user@example.com"
    assert data["full_name"] == "Supabase User"
    assert data["email_verified"] is True

    pw_res = await client.post(
        "/api/auth/change-password",
        headers=headers,
        json={"current_password": "ignoredpassword", "new_password": "newsecurepassword123"},
    )
    assert pw_res.status_code == 403

    reg_res = await client.post(
        "/api/auth/register",
        json={"name": "Blocked", "email": "blocked@example.com", "password": "validpassword123"},
    )
    assert reg_res.status_code == 403

    login_res = await client.post(
        "/api/auth/login",
        json={"email": "blocked@example.com", "password": "validpassword123"},
    )
    assert login_res.status_code == 403


@pytest.mark.asyncio
async def test_supabase_es256_and_rs256_jwks_and_phone_only_user(client, monkeypatch):
    from types import SimpleNamespace
    from cryptography.hazmat.primitives.asymmetric import ec, rsa

    ec_private_key = ec.generate_private_key(ec.SECP256R1())
    ec_public_key = ec_private_key.public_key()
    rsa_private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    rsa_public_key = rsa_private_key.public_key()

    supa_url = "https://jwks-test.supabase.co"
    monkeypatch.setattr(settings, "SUPABASE_URL", supa_url)
    monkeypatch.setattr(settings, "SUPABASE_JWT_SECRET", None)

    # 1. Valid ES256 token + phone-only OTP user auto-provisioning
    monkeypatch.setattr(
        "app.auth._get_jwks_client",
        lambda url: SimpleNamespace(get_signing_key_from_jwt=lambda t: SimpleNamespace(key=ec_public_key)),
    )

    phone_user_id = str(uuid.uuid4())
    es_token = jwt.encode(
        {
            "sub": phone_user_id,
            "phone": "+919876543210",
            "phone_verified": True,
            "aud": "authenticated",
            "iss": f"{supa_url}/auth/v1",
            "user_metadata": {"full_name": "Mobile OTP User"},
            "exp": datetime.now(timezone.utc) + timedelta(hours=1),
        },
        ec_private_key,
        algorithm="ES256",
        headers={"kid": "test-es256-key"},
    )

    me_res = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {es_token}"})
    assert me_res.status_code == 200
    data = me_res.json()
    assert data["id"] == phone_user_id
    assert data["email"] is None
    assert data["phone"] == "+919876543210"
    assert data["phone_verified"] is True
    assert data["full_name"] == "Mobile OTP User"

    # 2. Valid RS256 token verified via JWKS
    monkeypatch.setattr(
        "app.auth._get_jwks_client",
        lambda url: SimpleNamespace(get_signing_key_from_jwt=lambda t: SimpleNamespace(key=rsa_public_key)),
    )
    rs_user_id = str(uuid.uuid4())
    rs_token = jwt.encode(
        {
            "sub": rs_user_id,
            "email": "rs256.user@example.com",
            "email_verified": True,
            "aud": "authenticated",
            "iss": f"{supa_url}/auth/v1",
            "user_metadata": {"full_name": "RSA User"},
            "exp": datetime.now(timezone.utc) + timedelta(hours=1),
        },
        rsa_private_key,
        algorithm="RS256",
        headers={"kid": "test-rs256-key"},
    )
    rs_res = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {rs_token}"})
    assert rs_res.status_code == 200
    assert rs_res.json()["id"] == rs_user_id

    # 3. Legacy HS256 token signed with local JWT_SECRET must fail when only SUPABASE_URL is set
    local_hs_token = jwt.encode(
        {
            "sub": rs_user_id,
            "aud": "authenticated",
            "iss": f"{supa_url}/auth/v1",
            "exp": datetime.now(timezone.utc) + timedelta(hours=1),
        },
        settings.JWT_SECRET,
        algorithm="HS256",
    )
    assert (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {local_hs_token}"})).status_code == 401

    # 4. JWKS key-fetch failure -> 401 (never bypasses via /auth/v1/user)
    monkeypatch.setattr(
        "app.auth._get_jwks_client",
        lambda url: SimpleNamespace(get_signing_key_from_jwt=lambda t: (_ for _ in ()).throw(RuntimeError("JWKS fetch failed"))),
    )
    assert (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {es_token}"})).status_code == 401


@pytest.mark.asyncio
async def test_supabase_jwt_validation_failures_and_unverified_identity_protection(client, monkeypatch, test_user):
    supa_secret = "supabase-test-jwt-secret-minimum-32-chars"
    supa_url = "https://strict-test.supabase.co"
    monkeypatch.setattr(settings, "SUPABASE_JWT_SECRET", supa_secret)
    monkeypatch.setattr(settings, "SUPABASE_URL", supa_url)

    base_claims = {
        "sub": str(uuid.uuid4()),
        "email": "attacker@example.com",
        "aud": "authenticated",
        "iss": f"{supa_url}/auth/v1",
        "exp": datetime.now(timezone.utc) + timedelta(hours=1),
    }

    # Invalid signature -> 401
    wrong_sig = jwt.encode(base_claims, "completely-wrong-secret-key-32-chars!!", algorithm="HS256")
    assert (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {wrong_sig}"})).status_code == 401

    # Wrong audience or missing audience -> 401
    bad_aud = jwt.encode({**base_claims, "aud": "wrong-aud"}, supa_secret, algorithm="HS256")
    assert (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {bad_aud}"})).status_code == 401
    missing_aud = jwt.encode({k: v for k, v in base_claims.items() if k != "aud"}, supa_secret, algorithm="HS256")
    assert (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {missing_aud}"})).status_code == 401

    # Wrong issuer or missing issuer -> 401
    bad_iss = jwt.encode({**base_claims, "iss": "https://evil.example.com/auth/v1"}, supa_secret, algorithm="HS256")
    assert (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {bad_iss}"})).status_code == 401
    missing_iss = jwt.encode({k: v for k, v in base_claims.items() if k != "iss"}, supa_secret, algorithm="HS256")
    assert (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {missing_iss}"})).status_code == 401

    # Expired token -> 401
    expired = jwt.encode({**base_claims, "exp": datetime.now(timezone.utc) - timedelta(minutes=5)}, supa_secret, algorithm="HS256")
    assert (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {expired}"})).status_code == 401

    # Missing subject -> 401
    missing_sub = jwt.encode({k: v for k, v in base_claims.items() if k != "sub"}, supa_secret, algorithm="HS256")
    assert (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {missing_sub}"})).status_code == 401

    # Unsupported algorithms ('none', 'HS512') -> 401
    alg_none = jwt.encode(base_claims, key="", algorithm="none")
    assert (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {alg_none}"})).status_code == 401
    alg_hs512 = jwt.encode(base_claims, supa_secret, algorithm="HS512")
    assert (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {alg_hs512}"})).status_code == 401

    # Unverified email matching test_user.email must NOT link to test_user
    unverified_email_hijack = jwt.encode(
        {
            **base_claims,
            "sub": str(uuid.uuid4()),
            "email": test_user.email,
            "email_verified": False,
        },
        supa_secret,
        algorithm="HS256",
    )
    assert (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {unverified_email_hijack}"})).status_code == 409

    # First provision a verified phone user, then ensure an unverified phone claim cannot link to them
    verified_phone_tok = jwt.encode(
        {
            "sub": str(uuid.uuid4()),
            "phone": "+919999888877",
            "phone_verified": True,
            "aud": "authenticated",
            "iss": f"{supa_url}/auth/v1",
            "exp": datetime.now(timezone.utc) + timedelta(hours=1),
        },
        supa_secret,
        algorithm="HS256",
    )
    assert (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {verified_phone_tok}"})).status_code == 200

    unverified_phone_hijack = jwt.encode(
        {
            "sub": str(uuid.uuid4()),
            "phone": "+919999888877",
            "phone_verified": False,
            "aud": "authenticated",
            "iss": f"{supa_url}/auth/v1",
            "exp": datetime.now(timezone.utc) + timedelta(hours=1),
        },
        supa_secret,
        algorithm="HS256",
    )
    assert (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {unverified_phone_hijack}"})).status_code == 409


@pytest.mark.asyncio
async def test_all_protected_endpoints_reject_unauthenticated_requests(client):
    endpoints = [
        ("GET", "/api/auth/me"),
        ("PATCH", "/api/auth/me"),
        ("POST", "/api/auth/change-password"),
        ("POST", "/api/uploads/init"),
        ("PUT", "/api/uploads/fake-id/chunks/0"),
        ("POST", "/api/uploads/fake-id/complete"),
        ("POST", "/api/reviews"),
        ("GET", "/api/reviews"),
        ("GET", "/api/reviews/fake-id"),
        ("GET", "/api/reviews/fake-id/export-zip"),
        ("DELETE", "/api/reviews/fake-id"),
        ("POST", "/api/reviews/fake-id/retry"),
    ]
    for method, path in endpoints:
        res = await client.request(method, path)
        assert res.status_code == 401, f"{method} {path} returned {res.status_code} instead of 401"


@pytest.mark.asyncio
async def test_profile_lifecycle_email_only_phone_only_and_existing_preservation(client, monkeypatch, db_session, test_user):
    from app.models import Review

    supa_secret = "supabase-test-jwt-secret-minimum-32-chars"
    supa_url = "https://profile-test.supabase.co"
    monkeypatch.setattr(settings, "SUPABASE_JWT_SECRET", supa_secret)
    monkeypatch.setattr(settings, "SUPABASE_URL", supa_url)

    # Create an existing review owned by test_user before Supabase login
    existing_rev = Review(user_id=test_user.id, status="done", summary={"total_findings": 1})
    db_session.add(existing_rev)
    db_session.commit()

    # 1. Existing user signs in with VERIFIED email -> preserves existing ID & owned reviews
    existing_email_tok = jwt.encode(
        {
            "sub": str(uuid.uuid4()),
            "email": test_user.email,
            "email_verified": True,
            "aud": "authenticated",
            "iss": f"{supa_url}/auth/v1",
            "exp": datetime.now(timezone.utc) + timedelta(hours=1),
        },
        supa_secret,
        algorithm="HS256",
    )
    me_existing = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {existing_email_tok}"})
    assert me_existing.status_code == 200
    assert me_existing.json()["id"] == test_user.id
    assert me_existing.json()["email_verified"] is True

    revs_res = await client.get("/api/reviews", headers={"Authorization": f"Bearer {existing_email_tok}"})
    assert revs_res.status_code == 200
    assert any(r["id"] == existing_rev.id for r in revs_res.json())

    # 2. Phone-only OTP user creates profile with NULL email & updates full_name + avatar_url
    phone_uid = str(uuid.uuid4())
    phone_tok = jwt.encode(
        {
            "sub": phone_uid,
            "phone": "+919811122233",
            "phone_verified": True,
            "aud": "authenticated",
            "iss": f"{supa_url}/auth/v1",
            "user_metadata": {"full_name": "Initial Phone Name"},
            "exp": datetime.now(timezone.utc) + timedelta(hours=1),
        },
        supa_secret,
        algorithm="HS256",
    )
    phone_headers = {"Authorization": f"Bearer {phone_tok}"}
    p_me = await client.get("/api/auth/me", headers=phone_headers)
    assert p_me.status_code == 200
    assert p_me.json()["email"] is None
    assert p_me.json()["phone"] == "+919811122233"

    upd = await client.patch(
        "/api/auth/me",
        headers=phone_headers,
        json={"full_name": "Updated Phone Name", "avatar_url": "https://cdn.example.com/a.png"},
    )
    assert upd.status_code == 200
    assert upd.json()["full_name"] == "Updated Phone Name"
    assert upd.json()["name"] == "Updated Phone Name"
    assert upd.json()["avatar_url"] == "https://cdn.example.com/a.png"

    bad_upd = await client.patch("/api/auth/me", headers=phone_headers, json={"full_name": "   "})
    assert bad_upd.status_code == 400


def test_config_safe_diagnostics_detects_missing_vars_without_exposing_secrets(monkeypatch):
    from app.config import Settings

    s = Settings(
        _env_file=None,
        SUPABASE_URL="",
        SUPABASE_JWT_SECRET="super-secret-value-never-returned",
        GROQ_API_KEY="gsk_secret_never_returned",
        DATABASE_URL="sqlite:///./codesage.db",
    )
    diag = s.get_safe_diagnostics()
    serialized = str(diag)
    assert "super-secret-value-never-returned" not in serialized
    assert "gsk_secret_never_returned" not in serialized
    assert diag["hs256_secret_configured"] is True
    assert diag["groq_api_key_configured"] is True
    assert diag["database_dialect"] == "sqlite"
    assert "SUPABASE_URL" in diag["missing_for_production"]
    assert any("DATABASE_URL" in m for m in diag["missing_for_production"])


@pytest.mark.asyncio
async def test_avatar_upload_validation_retrieval_deletion_and_cross_user_isolation(
    client, auth_headers, second_auth_headers, test_user
):
    # Unsupported extension -> 400
    bad_ext = await client.post(
        "/api/auth/me/avatar",
        headers=auth_headers,
        files={"file": ("avatar.svg", b"<svg></svg>", "image/svg+xml")},
    )
    assert bad_ext.status_code == 400

    # Spoofed magic bytes -> 400
    bad_magic = await client.post(
        "/api/auth/me/avatar",
        headers=auth_headers,
        files={"file": ("avatar.png", b"not actually a png", "image/png")},
    )
    assert bad_magic.status_code == 400

    # Oversized (> 5 MB) -> 400
    oversized = await client.post(
        "/api/auth/me/avatar",
        headers=auth_headers,
        files={"file": ("big.png", b"\x89PNG\r\n\x1a\n" + (b"0" * (5 * 1024 * 1024 + 10)), "image/png")},
    )
    assert oversized.status_code == 400

    # Valid PNG upload -> 200
    valid_png = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01"
    up = await client.post(
        "/api/auth/me/avatar",
        headers=auth_headers,
        files={"file": ("photo.png", valid_png, "image/png")},
    )
    assert up.status_code == 200
    avatar_url = up.json()["avatar_url"]
    assert avatar_url.startswith(f"/api/auth/avatar/{test_user.id}/")

    # Owner can fetch private avatar bytes
    fetch_ok = await client.get(avatar_url, headers=auth_headers)
    assert fetch_ok.status_code == 200
    assert fetch_ok.headers["content-type"] == "image/png"
    assert fetch_ok.content == valid_png

    # Unauthenticated access rejected
    fetch_anon = await client.get(avatar_url)
    assert fetch_anon.status_code == 401

    # Cross-user access blocked (404)
    fetch_other = await client.get(avatar_url, headers=second_auth_headers)
    assert fetch_other.status_code == 404

    # Unsafe scheme rejected on PATCH /api/auth/me
    bad_patch = await client.patch(
        "/api/auth/me",
        headers=auth_headers,
        json={"avatar_url": "javascript:alert(1)"},
    )
    assert bad_patch.status_code == 400

    # Delete avatar removes access and clears avatar_url
    del_res = await client.delete("/api/auth/me/avatar", headers=auth_headers)
    assert del_res.status_code == 200
    assert del_res.json()["avatar_url"] is None
    assert (await client.get(avatar_url, headers=auth_headers)).status_code == 404


@pytest.mark.asyncio
async def test_verified_email_and_phone_update_sync_and_conflict_handling(client, monkeypatch):
    import jwt
    import uuid
    from datetime import datetime, timedelta, timezone
    from app.config import settings
    from app.auth import clear_jwks_cache

    clear_jwks_cache()
    supa_url = "https://example.supabase.co"
    supa_secret = "super-secret-supabase-jwt-hs256-key-at-least-64-bytes-long-for-test"
    monkeypatch.setattr(settings, "SUPABASE_URL", supa_url)
    monkeypatch.setattr(settings, "SUPABASE_JWT_SECRET", supa_secret)

    uid1 = str(uuid.uuid4())
    uid2 = str(uuid.uuid4())

    def make_tok(sub, **extra):
        claims = {
            "sub": sub,
            "aud": "authenticated",
            "iss": f"{supa_url}/auth/v1",
            "exp": datetime.now(timezone.utc) + timedelta(hours=1),
            **extra,
        }
        return jwt.encode(claims, supa_secret, algorithm="HS256")

    # 1. User 1 registers with verified old@example.com
    t1 = make_tok(uid1, email="old@example.com", email_verified=True)
    r1 = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {t1}"})
    assert r1.status_code == 200
    assert r1.json()["email"] == "old@example.com"
    assert r1.json()["email_verified"] is True

    # 2. Unverified pending email must NOT overwrite existing verified email
    t1_unverified = make_tok(uid1, email="pending@example.com", email_verified=False)
    r2 = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {t1_unverified}"})
    assert r2.status_code == 200
    assert r2.json()["email"] == "old@example.com"

    # 3. Verified email change + verified phone update sync cleanly
    t1_updated = make_tok(
        uid1,
        email="new@example.com",
        email_verified=True,
        phone="+919876543210",
        phone_verified=True,
    )
    r3 = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {t1_updated}"})
    assert r3.status_code == 200
    assert r3.json()["email"] == "new@example.com"
    assert r3.json()["phone"] == "+919876543210"
    assert r3.json()["phone_verified"] is True

    # 4. User 2 exists with separate identity, then tries to sync user 1's verified email -> 409 Conflict
    t2 = make_tok(uid2, email="user2@example.com", email_verified=True)
    assert (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {t2}"})).status_code == 200
    t2_conflict = make_tok(uid2, email="new@example.com", email_verified=True)
    r_conflict = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {t2_conflict}"})
    assert r_conflict.status_code == 409


@pytest.mark.asyncio
async def test_profile_phone_storage_stays_unverified_and_checks_conflicts(
    client, auth_headers, second_auth_headers
):
    # Invalid E.164 rejected
    bad = await client.patch("/api/auth/me", headers=auth_headers, json={"phone": "9876543210"})
    assert bad.status_code == 400

    # Valid E.164 stored cleanly, phone_verified remains False
    saved = await client.patch("/api/auth/me", headers=auth_headers, json={"phone": "+919876543210"})
    assert saved.status_code == 200
    assert saved.json()["phone"] == "+919876543210"
    assert saved.json()["phone_verified"] is False

    # Second user cannot store the same phone -> 409
    conflict = await client.patch(
        "/api/auth/me", headers=second_auth_headers, json={"phone": "+919876543210"}
    )
    assert conflict.status_code == 409

    # Clearing phone works
    cleared = await client.patch("/api/auth/me", headers=auth_headers, json={"phone": ""})
    assert cleared.status_code == 200
    assert cleared.json()["phone"] is None
    assert cleared.json()["phone_verified"] is False
