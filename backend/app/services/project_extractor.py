import os
import zipfile
import hashlib
import uuid
from typing import List, Dict, Any, Tuple
from sqlalchemy.orm import Session
from app.config import settings
from app.models import FileRecord
from app.services.storage import get_storage

IGNORED_DIRS = {
    "node_modules", ".git", ".github", "dist", "build", "__pycache__",
    ".venv", "venv", "env", ".next", ".nuxt", ".idea", ".vscode",
    "coverage", ".cache", "bin", "obj", "target", "__macosx"
}

IGNORED_FILES = {
    ".ds_store", "thumbs.db", "package-lock.json", "yarn.lock", "pnpm-lock.yaml",
    "poetry.lock", "pipfile.lock", "composer.lock", "cargo.lock"
}

ALLOWED_EXTENSIONS = {
    ".py", ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".vue", ".svelte",
    ".java", ".c", ".cpp", ".h", ".hpp", ".cs", ".go", ".rs", ".php", ".rb",
    ".kt", ".swift", ".html", ".htm", ".css", ".scss", ".less",
    ".sql", ".txt", ".md", ".json", ".yaml", ".yml", ".toml", ".xml", ".sh", ".bash", ".ps1"
}

ENTRY_POINTS = {
    "main.py", "app.py", "server.py", "manage.py",
    "index.js", "server.js", "app.js", "index.ts", "server.ts",
    "main.go", "main.rs", "main.cpp", "main.c", "Main.java",
    "App.jsx", "App.tsx", "App.vue", "package.json", "requirements.txt",
    "pom.xml", "build.gradle", "Cargo.toml", "go.mod"
}


def is_safe_zip_path(target_dir: str, path: str) -> bool:
    """Guards against directory traversal attacks (e.g. ../../etc/passwd)."""
    resolved_target = os.path.abspath(target_dir)
    resolved_path = os.path.abspath(os.path.join(target_dir, path))
    return os.path.commonpath([resolved_target, resolved_path]) == resolved_target


def extract_and_catalog_zip_project(
    zip_path: str,
    user_id: str,
    upload_id: str,
    db: Session
) -> Tuple[List[FileRecord], Dict[str, Any]]:
    """
    Safely unpacks a ZIP archive, prevents zip bombs and path traversals,
    registers discovered source code files into the database with relative_path,
    and returns a structured project tree with entry points.
    """
    storage = get_storage()
    extracted_records: List[FileRecord] = []
    discovered_files_content: Dict[str, str] = {}
    entry_points_detected: List[str] = []
    languages_detected: Dict[str, int] = {}

    total_uncompressed_bytes = 0
    max_allowed_bytes = settings.MAX_UPLOAD_BYTES
    max_file_count = 5000

    if not zipfile.is_zipfile(zip_path):
        raise ValueError("Uploaded file is not a valid ZIP archive.")

    with zipfile.ZipFile(zip_path, "r") as zf:
        infolist = zf.infolist()
        if len(infolist) > max_file_count:
            raise ValueError(f"ZIP archive contains too many files ({len(infolist)}). Limit is {max_file_count}.")

        # Check total uncompressed size to prevent zip-bombs
        for info in infolist:
            total_uncompressed_bytes += info.file_size
            if total_uncompressed_bytes > max_allowed_bytes:
                raise ValueError("Uncompressed ZIP size exceeds maximum capacity of 1 GB.")

        # Find common root prefix if archive has an outer wrapper folder (e.g. my-project/src/...)
        all_names = [info.filename.replace("\\", "/") for info in infolist if not info.is_dir()]
        common_prefix = ""
        if all_names:
            parts_list = [p.split("/") for p in all_names]
            first_parts = [p[0] for p in parts_list if len(p) > 1]
            if len(first_parts) == len(parts_list) and len(set(first_parts)) == 1:
                common_prefix = first_parts[0] + "/"

        for info in infolist:
            if info.is_dir():
                continue

            raw_path = info.filename.replace("\\", "/")
            if common_prefix and raw_path.startswith(common_prefix):
                relative_path = raw_path[len(common_prefix):]
            else:
                relative_path = raw_path

            # Skip traversal attempts
            path_parts = [p for p in relative_path.split("/") if p]
            if not path_parts or ".." in path_parts or relative_path.startswith("/"):
                continue

            # Check ignored directories
            if any(part.lower() in IGNORED_DIRS for part in path_parts[:-1]):
                continue

            filename = path_parts[-1]
            lower_name = filename.lower()
            if lower_name in IGNORED_FILES or filename.startswith("."):
                continue
            if lower_name.endswith((".min.js", ".min.css", ".bundle.js", ".map")):
                continue

            ext = os.path.splitext(filename)[1].lower()
            if ext not in ALLOWED_EXTENSIONS and filename not in ENTRY_POINTS:
                continue

            # Read file bytes safely
            try:
                content_bytes = zf.read(info.filename)
            except Exception:
                continue

            # NUL byte binary check
            if b"\x00" in content_bytes[:4096]:
                continue

            # Record stats
            ext_key = ext[1:].upper() if ext else "CONFIG"
            languages_detected[ext_key] = languages_detected.get(ext_key, 0) + 1

            if filename in ENTRY_POINTS:
                entry_points_detected.append(relative_path)

            # Store in persistent storage
            sha256 = hashlib.sha256(content_bytes).hexdigest()
            storage_key = storage.save_file_bytes(filename, content_bytes)

            # Register FileRecord in DB with relative_path preserved
            file_rec = FileRecord(
                id=str(uuid.uuid4()),
                user_id=user_id,
                upload_id=upload_id,
                name=filename,
                relative_path=relative_path,
                size=len(content_bytes),
                storage_key=storage_key,
                sha256=sha256
            )
            db.add(file_rec)
            extracted_records.append(file_rec)

            try:
                discovered_files_content[relative_path] = content_bytes.decode("utf-8", errors="replace")
            except Exception:
                pass

    db.commit()

    project_summary = {
        "is_project": True,
        "total_files": len(extracted_records),
        "entry_points": sorted(entry_points_detected),
        "languages": languages_detected,
        "file_paths": [r.relative_path for r in extracted_records]
    }

    return extracted_records, project_summary

