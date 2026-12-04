import os
import re
import asyncio
from datetime import datetime, timezone
from typing import List, Dict, Any, Tuple, Optional
from sqlalchemy.orm import Session
from app.config import settings
from app.models import Review, ReviewFile, Finding, FileRecord, LLMCache
from app.services.storage import get_storage
from app.services.llm import analyze_code_chunk_with_llm, sanitize_error_message
from app.services.static_analyzer import analyze_source_code_statically, analyze_project_dependencies

# In-memory tracking of actively executing review jobs to detect orphaned / interrupted reviews
_active_review_ids = set()

def is_review_active(review_id: str) -> bool:
    return review_id in _active_review_ids

# Extensions that warrant deep LLM source code review
CODE_EXTENSIONS = {
    ".py", ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".vue", ".svelte",
    ".html", ".htm", ".java", ".c", ".cpp", ".h", ".hpp", ".cs", ".go", ".rs",
    ".php", ".rb", ".kt", ".swift", ".sql", ".sh", ".bash", ".ps1", ".json"
}


def split_file_into_chunks(
    lines: List[str],
    chunk_size: int = 300,
    overlap: int = 20,
    max_chunk_chars: int = 16000
) -> List[Dict[str, Any]]:
    """
    Splits file lines into overlapping chunks bounded by both line count and character size.
    Returns list of chunk dicts: { start_line, end_line, code }
    """
    total_lines = len(lines)
    if total_lines == 0:
        return []

    chunks = []
    i = 0
    while i < total_lines:
        chunk_end = min(total_lines, i + chunk_size)
        numbered_parts = []
        char_count = 0
        actual_end = i

        for idx in range(i, chunk_end):
            raw_line = lines[idx]
            if len(raw_line) > 2000:
                raw_line = raw_line[:2000] + " ...[truncated long line]"
            entry = f"{idx + 1}: {raw_line}"
            if numbered_parts and char_count + len(entry) + 1 > max_chunk_chars:
                break
            numbered_parts.append(entry)
            char_count += len(entry) + 1
            actual_end = idx + 1

        if not numbered_parts:
            actual_end = i + 1
            numbered_parts.append(f"{actual_end}: {lines[i][:2000]}")

        chunks.append({
            "start_line": i + 1,
            "end_line": actual_end,
            "code": "\n".join(numbered_parts),
        })

        if actual_end >= total_lines:
            break
        next_i = actual_end - overlap
        i = next_i if next_i > i else actual_end

    return chunks


async def execute_review_job(review_id: str, db_session_factory) -> None:
    """
    High-performance, fault-tolerant CodeSage AI Review Engine:
    1. Bounded concurrency (up to 3 files concurrently) for fast multi-file & ZIP reviews.
    2. Intelligent file filtering: skips LLM on non-code files (.md, .txt, .css).
    3. Per-chunk timeouts to prevent hanging on any slow API call.
    4. Cross-file architecture and project dependency validation.
    5. In-memory active tracking with auto-recovery for interrupted jobs.
    """
    global _active_review_ids
    if review_id in _active_review_ids:
        print(f"[CodeSage AI] Review {review_id} is already actively running. Skipping duplicate worker.")
        return

    _active_review_ids.add(review_id)
    db: Session = db_session_factory()
    try:
        review = db.query(Review).filter(Review.id == review_id).first()
        if not review:
            return

        review.status = "running"
        db.commit()

        storage = get_storage()
        review_files = db.query(ReviewFile).filter(ReviewFile.review_id == review.id).all()
        rf_ids = [rf.id for rf in review_files]
        if rf_ids:
            # Clear partial findings from any interrupted run so retries remain idempotent
            db.query(Finding).filter(Finding.review_file_id.in_(rf_ids)).delete(synchronize_session=False)
            db.commit()
        total_files = len(review_files)
        total_tokens_used = 0
        budget_exceeded = False
        partial_reason = None

        total_findings_count = 0
        high_count = 0
        medium_count = 0
        low_count = 0

        category_counts = {
            "Programming Errors": 0,
            "Security Vulnerabilities": 0,
            "Code Quality Issues": 0,
            "Project-Level Issues": 0
        }

        # Step A: Collect file contents for cross-file architecture scan
        files_dict = {}
        rf_by_path = {}

        for rf in review_files:
            file_rec = db.query(FileRecord).filter(FileRecord.id == rf.file_id).first()
            if file_rec:
                try:
                    lines = storage.read_file_lines(file_rec.storage_key)
                    full_content = "\n".join(lines)
                    p_key = file_rec.relative_path or file_rec.name
                    files_dict[p_key] = full_content
                    rf_by_path[p_key] = rf
                except Exception:
                    pass

        # Step B: Run Project-Level Architecture & Dependency Scan
        if len(files_dict) > 1:
            project_findings = analyze_project_dependencies(files_dict)
            for pf in project_findings:
                target_rf = rf_by_path.get(pf.get("file_path"))
                if not target_rf and review_files:
                    target_rf = review_files[0]

                if target_rf:
                    sev = pf.get("severity", "Medium")
                    if sev == "High":
                        high_count += 1
                    elif sev == "Medium":
                        medium_count += 1
                    else:
                        low_count += 1
                    total_findings_count += 1
                    category_counts["Project-Level Issues"] += 1

                    f_rec = Finding(
                        review_file_id=target_rf.id,
                        line=pf.get("line", 1),
                        severity=sev,
                        category="Project-Level Issues",
                        title=pf["title"],
                        explanation=pf["explanation"],
                        why_it_matters=pf.get("why_it_matters", ""),
                        original_code=pf.get("original_code", ""),
                        fix=pf["fix"],
                        suggested_patch=pf.get("fix", "")
                    )
                    db.add(f_rec)
            db.commit()

        # Step C: Concurrent File-by-File Analysis with Semaphore
        semaphore = asyncio.Semaphore(3)
        completed_files_counter = 0
        db_lock = asyncio.Lock()

        async def analyze_file(rf: ReviewFile, idx: int):
            nonlocal completed_files_counter, total_tokens_used, total_findings_count
            nonlocal high_count, medium_count, low_count, budget_exceeded, partial_reason

            async with db_lock:
                file_record = db.query(FileRecord).filter(FileRecord.id == rf.file_id).first()
                if not file_record:
                    rf.status = "error"
                    rf.error = "File record missing"
                    completed_files_counter += 1
                    db.commit()
                    return

                file_name = file_record.name
                file_rel_path = file_record.relative_path
                file_storage_key = file_record.storage_key
                file_sha256 = file_record.sha256

                rf.status = "running"
                cached_entry = (
                    db.query(LLMCache)
                    .filter(
                        LLMCache.content_hash == file_sha256,
                        LLMCache.model == settings.GROQ_MODEL
                    )
                    .first()
                )
                cached_llm_findings = list(cached_entry.response) if (cached_entry and isinstance(cached_entry.response, list)) else None
                db.commit()

            file_findings_to_insert = []
            llm_findings_for_file = []
            ext = os.path.splitext(file_name)[1].lower()
            is_minified = file_name.lower().endswith((".min.js", ".min.css", ".bundle.js"))

            try:
                lines = storage.read_file_lines(file_storage_key)
                full_code = "\n".join(lines)
            except Exception as e:
                async with db_lock:
                    rf.status = "error"
                    rf.error = f"Failed to read file: {str(e)}"
                    completed_files_counter += 1
                    db.commit()
                return

            # 1. Static Analysis
            static_bugs = analyze_source_code_statically(
                code=full_code,
                file_name=file_name,
                relative_path=file_rel_path
            )
            file_findings_to_insert.extend(static_bugs)

            # 2. Check LLM Cache or run LLM if it's a code file
            llm_had_error = False
            if cached_llm_findings is not None:
                file_findings_to_insert.extend(cached_llm_findings)
            elif settings.GROQ_API_KEY and ext in CODE_EXTENSIONS and not is_minified and not budget_exceeded:
                # 3. LLM Analysis with bounded chunks
                chunks = split_file_into_chunks(lines, chunk_size=300, overlap=20)
                total_chunks = len(chunks)

                for chunk_idx, chunk in enumerate(chunks, start=1):
                    if total_tokens_used >= settings.MAX_TOKENS_PER_REVIEW:
                        budget_exceeded = True
                        partial_reason = f"Token budget of {settings.MAX_TOKENS_PER_REVIEW} tokens reached. Partial review results saved."
                        llm_had_error = True
                        break

                    async with db_lock:
                        review.summary = {
                            "current_file": completed_files_counter + 1,
                            "total_files": total_files,
                            "current_file_name": file_rel_path or file_name,
                            "current_chunk": chunk_idx,
                            "total_chunks": total_chunks,
                            "status_text": f"Reviewing file {completed_files_counter + 1} of {total_files}: {file_name}",
                            "tokens_used": total_tokens_used,
                            "total_findings": total_findings_count,
                            "high": high_count,
                            "medium": medium_count,
                            "low": low_count,
                            "categories": category_counts
                        }
                        db.commit()

                    async with semaphore:
                        try:
                            chunk_findings, tokens = await asyncio.wait_for(
                                analyze_code_chunk_with_llm(
                                    chunk_code_with_lines=chunk["code"],
                                    file_name=file_name,
                                    start_line=chunk["start_line"],
                                    end_line=chunk["end_line"]
                                ),
                                timeout=35.0
                            )
                            total_tokens_used += tokens
                            llm_findings_for_file.extend(chunk_findings)
                            file_findings_to_insert.extend(chunk_findings)
                        except asyncio.TimeoutError:
                            llm_had_error = True
                            print(f"[CodeSage AI] Chunk {chunk_idx} of '{file_name}' timed out after 35s. Proceeding with static results.")
                        except Exception as e:
                            llm_had_error = True
                            print(f"[CodeSage AI] LLM note on '{file_name}' chunk {chunk_idx}: {e}")

            # 4. Deduplicate findings
            seen_keys = set()
            unique_findings = []
            for item in file_findings_to_insert:
                key = (item["line"], item["title"][:30].strip().lower())
                if key not in seen_keys:
                    seen_keys.add(key)
                    unique_findings.append(item)

            # 5. Insert findings & cache under lock
            async with db_lock:
                if (
                    cached_llm_findings is None
                    and settings.GROQ_API_KEY
                    and ext in CODE_EXTENSIONS
                    and not is_minified
                    and not llm_had_error
                ):
                    existing_cache = (
                        db.query(LLMCache)
                        .filter(
                            LLMCache.content_hash == file_sha256,
                            LLMCache.model == settings.GROQ_MODEL
                        )
                        .first()
                    )
                    if not existing_cache:
                        db.add(LLMCache(
                            content_hash=file_sha256,
                            model=settings.GROQ_MODEL,
                            response=llm_findings_for_file
                        ))

                for item in unique_findings:
                    sev = item.get("severity", "Medium")
                    if sev == "High":
                        high_count += 1
                    elif sev == "Medium":
                        medium_count += 1
                    elif sev == "Low":
                        low_count += 1
                    total_findings_count += 1

                    cat = item.get("category", "Programming Errors")
                    category_counts[cat] = category_counts.get(cat, 0) + 1

                    finding_record = Finding(
                        review_file_id=rf.id,
                        line=item.get("line", 1),
                        severity=sev,
                        category=cat,
                        title=item.get("title", "Detected Issue"),
                        explanation=item.get("explanation", ""),
                        why_it_matters=item.get("why_it_matters", ""),
                        original_code=item.get("original_code", ""),
                        fix=item.get("fix", ""),
                        suggested_patch=item.get("suggested_patch", item.get("fix", ""))
                    )
                    db.add(finding_record)

                rf.status = "completed"
                completed_files_counter += 1

                review.summary = {
                    "current_file": completed_files_counter,
                    "total_files": total_files,
                    "current_chunk": 0,
                    "total_chunks": 0,
                    "status_text": f"Completed {completed_files_counter} of {total_files} files",
                    "tokens_used": total_tokens_used,
                    "total_findings": total_findings_count,
                    "high": high_count,
                    "medium": medium_count,
                    "low": low_count,
                    "categories": category_counts
                }
                db.commit()

        # Run file analyses concurrently
        tasks = [analyze_file(rf, idx) for idx, rf in enumerate(review_files, start=1)]
        await asyncio.gather(*tasks, return_exceptions=True)

        # Final review completion
        review.status = "partial" if budget_exceeded else "done"
        review.finished_at = datetime.now(timezone.utc)
        file_names_scanned = []
        for rf in review_files:
            fr = db.query(FileRecord).filter(FileRecord.id == rf.file_id).first()
            if fr:
                file_names_scanned.append(fr.relative_path or fr.name)

        review.summary = {
            "current_file": total_files,
            "total_files": total_files,
            "current_chunk": 0,
            "total_chunks": 0,
            "status_text": "Review completed" if not budget_exceeded else "Review partially completed (budget limit)",
            "tokens_used": total_tokens_used,
            "total_findings": total_findings_count,
            "high": high_count,
            "medium": medium_count,
            "low": low_count,
            "categories": category_counts,
            "partial_reason": partial_reason,
            "files_scanned": file_names_scanned
        }
        db.commit()

    except Exception as exc:
        db.rollback()
        review = db.query(Review).filter(Review.id == review_id).first()
        if review:
            review.status = "failed"
            review.finished_at = datetime.now(timezone.utc)
            review.summary = {
                "error": sanitize_error_message(str(exc)),
                "status_text": "Review encountered an issue during analysis"
            }
            db.commit()
    finally:
        _active_review_ids.discard(review_id)
        db.close()
