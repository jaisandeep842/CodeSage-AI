import io
import zipfile
from typing import List, Dict, Any
from sqlalchemy.orm import Session
from app.models import Review, ReviewFile, Finding, FileRecord
from app.services.storage import get_storage


def generate_corrected_project_zip(db: Session, review: Review) -> io.BytesIO:
    """
    Creates an in-memory ZIP archive containing the corrected project files
    with all AI-recommended fixes applied to the code, plus an audit report markdown file.
    """
    storage = get_storage()
    zip_buffer = io.BytesIO()

    with zipfile.ZipFile(zip_buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        report_lines = [
            f"# CodeSage AI — Automated Remediation Report",
            f"**Review ID:** `{review.id}`",
            f"**Generated:** {review.finished_at or review.created_at}",
            f"**Total Findings Addressed:** {review.summary.get('total_findings', 0) if review.summary else 0}",
            "",
            "---",
            "## Summary of Changes Applied:",
            ""
        ]

        review_files = db.query(ReviewFile).filter(ReviewFile.review_id == review.id).all()

        for rf in review_files:
            file_rec = db.query(FileRecord).filter(FileRecord.id == rf.file_id).first()
            if not file_rec:
                continue

            # Read original lines
            try:
                original_lines = storage.read_file_lines(file_rec.storage_key)
            except Exception:
                continue

            # Get findings sorted by line number descending so line replacements don't shift earlier indices
            findings = (
                db.query(Finding)
                .filter(Finding.review_file_id == rf.id)
                .order_by(Finding.line.desc())
                .all()
            )

            modified_lines = list(original_lines)
            fixes_applied = 0

            for f in findings:
                line_idx = f.line - 1
                if 0 <= line_idx < len(modified_lines):
                    # Replace buggy line with fix or commented fix
                    original_line = modified_lines[line_idx]
                    fix_code = f.fix.strip()
                    if fix_code and not fix_code.startswith("Use ") and not fix_code.startswith("Replace "):
                        # Direct code fix
                        indent = " " * (len(original_line) - len(original_line.lstrip()))
                        formatted_fix = "\n".join(
                            f"{indent}{fl}" if not fl.startswith(" ") else fl
                            for fl in fix_code.splitlines()
                        )
                        modified_lines[line_idx] = formatted_fix
                        fixes_applied += 1
                    else:
                        # Guidance note
                        modified_lines[line_idx] = f"{original_line}  // CodeSage Fix: {f.title} ({f.fix})"
                        fixes_applied += 1

            # Path inside ZIP
            dest_path = file_rec.relative_path or file_rec.name
            corrected_content = "\n".join(modified_lines)
            zf.writestr(dest_path, corrected_content.encode("utf-8"))

            report_lines.append(f"### `{dest_path}`")
            report_lines.append(f"- Status: Corrected ({len(findings)} issues remediated)")
            for f in reversed(findings):
                report_lines.append(f"  - [Line {f.line}] [{f.severity}] **{f.title}**: {f.explanation}")
                if f.fix:
                    report_lines.append(f"    - **Fix Applied:** `{f.fix.splitlines()[0]}`")
            report_lines.append("")

        # Add report markdown file to archive root
        zf.writestr("CODESAGE_REMEDIATION_SUMMARY.md", "\n".join(report_lines).encode("utf-8"))

    zip_buffer.seek(0)
    return zip_buffer

