import hashlib
import pytest


@pytest.mark.asyncio
async def test_init_upload_invalid_extension(client, auth_headers):
    res = await client.post(
        "/api/uploads/init",
        headers=auth_headers,
        json={
            "name": "malicious.exe",
            "size": 1024,
            "sha256": "a" * 64
        }
    )
    assert res.status_code == 400
    assert "Unsupported file extension" in res.json()["detail"]


@pytest.mark.asyncio
async def test_chunk_upload_and_hash_verification(client, auth_headers):
    code_content = b"def calculate_total(items):\n    return sum(item['price'] for item in items)\n"
    expected_hash = hashlib.sha256(code_content).hexdigest()
    total_size = len(code_content)

    # 1. Init upload
    init_res = await client.post(
        "/api/uploads/init",
        headers=auth_headers,
        json={
            "name": "calculator.py",
            "size": total_size,
            "sha256": expected_hash
        }
    )
    assert init_res.status_code == 201
    upload_id = init_res.json()["upload_id"]

    # 2. Upload chunks in parts
    chunk_1 = code_content[:20]
    chunk_2 = code_content[20:]

    c1_res = await client.put(
        f"/api/uploads/{upload_id}/chunks/0",
        headers={**auth_headers, "Content-Type": "application/octet-stream"},
        content=chunk_1
    )
    assert c1_res.status_code == 200

    c2_res = await client.put(
        f"/api/uploads/{upload_id}/chunks/1",
        headers={**auth_headers, "Content-Type": "application/octet-stream"},
        content=chunk_2
    )
    assert c2_res.status_code == 200

    # 3. Complete upload and verify hash
    comp_res = await client.post(
        f"/api/uploads/{upload_id}/complete",
        headers=auth_headers
    )
    assert comp_res.status_code == 200
    file_data = comp_res.json()
    assert file_data["name"] == "calculator.py"
    assert file_data["size"] == total_size
    assert "file_id" in file_data


@pytest.mark.asyncio
async def test_chunk_upload_hash_mismatch(client, auth_headers):
    code_content = b"def test():\n    pass\n"
    actual_hash = hashlib.sha256(code_content).hexdigest()
    fake_hash = "0" * 64

    init_res = await client.post(
        "/api/uploads/init",
        headers=auth_headers,
        json={
            "name": "test.py",
            "size": len(code_content),
            "sha256": fake_hash
        }
    )
    assert init_res.status_code == 201
    upload_id = init_res.json()["upload_id"]

    await client.put(
        f"/api/uploads/{upload_id}/chunks/0",
        headers={**auth_headers, "Content-Type": "application/octet-stream"},
        content=code_content
    )

    comp_res = await client.post(
        f"/api/uploads/{upload_id}/complete",
        headers=auth_headers
    )
    assert comp_res.status_code == 400
    assert "SHA-256 verification failed" in comp_res.json()["detail"]


@pytest.mark.asyncio
async def test_binary_file_rejected(client, auth_headers):
    binary_content = b"MZ\x90\x00\x03\x00\x00\x00This is simulated binary code"
    content_hash = hashlib.sha256(binary_content).hexdigest()

    init_res = await client.post(
        "/api/uploads/init",
        headers=auth_headers,
        json={
            "name": "binary_script.py",
            "size": len(binary_content),
            "sha256": content_hash
        }
    )
    upload_id = init_res.json()["upload_id"]

    await client.put(
        f"/api/uploads/{upload_id}/chunks/0",
        headers={**auth_headers, "Content-Type": "application/octet-stream"},
        content=binary_content
    )

    comp_res = await client.post(
        f"/api/uploads/{upload_id}/complete",
        headers=auth_headers
    )
    assert comp_res.status_code == 400
    assert "Binary files are not allowed" in comp_res.json()["detail"]


@pytest.mark.asyncio
async def test_another_user_upload_returns_404(client, auth_headers, second_auth_headers):
    content = b"print('hello')"
    init_res = await client.post(
        "/api/uploads/init",
        headers=auth_headers,
        json={
            "name": "secret.py",
            "size": len(content),
            "sha256": hashlib.sha256(content).hexdigest()
        }
    )
    upload_id = init_res.json()["upload_id"]

    res = await client.put(
        f"/api/uploads/{upload_id}/chunks/0",
        headers={**second_auth_headers, "Content-Type": "application/octet-stream"},
        content=content
    )
    assert res.status_code == 404

    comp_res = await client.post(
        f"/api/uploads/{upload_id}/complete",
        headers=second_auth_headers
    )
    assert comp_res.status_code == 404
