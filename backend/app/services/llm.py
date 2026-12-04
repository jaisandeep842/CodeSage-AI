import json
import re
import asyncio
import httpx
from typing import List, Dict, Any, Tuple
from app.config import settings

SENIOR_REVIEWER_SYSTEM_PROMPT = """You are a Senior Code Reviewer and Security Engineer at CodeSage AI.
Your objective is to inspect the provided code chunk for REAL, critical bugs, syntax errors, security vulnerabilities, memory leaks, performance bottlenecks, or concurrency issues.

IMPORTANT INSTRUCTIONS:
1. Detect and report ALL genuine syntax errors, runtime crashes, security flaws, and broken code.
2. For each issue found, provide:
   - line: The exact line number in the file where the issue occurs (an integer matching the line number prefixes).
   - severity: Exactly one of "High", "Medium", or "Low".
   - category: Exactly one of "Programming Errors", "Security Vulnerabilities", "Code Quality Issues", or "Project-Level Issues".
   - title: A concise, one-line summary of the bug (maximum 80 characters).
   - explanation: A clear explanation of what is wrong and why it is a problem.
   - why_it_matters: Real-world security, crash, or performance impact.
   - original_code: The exact snippet of problematic code.
   - fix: The suggested replacement code or fix snippet.
3. Return your analysis ONLY as a valid JSON array of objects. Do not include conversational remarks or introductory text.
If no issues are detected in this chunk, return an empty array [].

Example format:
[
  {
    "line": 42,
    "severity": "High",
    "category": "Security Vulnerabilities",
    "title": "SQL Injection in User Query",
    "explanation": "Unsanitized user input is concatenated into the SQL statement.",
    "why_it_matters": "Attackers can manipulate the query to access or delete arbitrary database records.",
    "original_code": "cursor.execute('SELECT * FROM users WHERE id = ' + user_id)",
    "fix": "cursor.execute('SELECT * FROM users WHERE id = %s', (user_id,))"
  }
]
"""


def parse_llm_json_response(content: str) -> List[Dict[str, Any]]:
    """Robustly extracts and parses JSON array of findings from LLM output."""
    content = content.strip()
    if not content:
        return []

    # Strip markdown code fences if present
    match = re.search(r"```(?:json)?\s*(\[.*?\])\s*```", content, re.DOTALL)
    if match:
        json_str = match.group(1)
    else:
        # Look for the outer brackets [ ... ]
        start = content.find("[")
        end = content.rfind("]")
        if start != -1 and end != -1 and end > start:
            json_str = content[start:end + 1]
        else:
            json_str = content

    try:
        parsed = json.loads(json_str)
        if not isinstance(parsed, list):
            return []

        validated_findings = []
        for item in parsed:
            if not isinstance(item, dict):
                continue
            line = item.get("line")
            try:
                line_num = int(line)
            except (ValueError, TypeError):
                line_num = 1

            severity = str(item.get("severity", "Medium")).strip().capitalize()
            if severity not in {"High", "Medium", "Low"}:
                severity = "Medium"

            category = str(item.get("category", "Programming Errors")).strip()
            if category not in {"Programming Errors", "Security Vulnerabilities", "Code Quality Issues", "Project-Level Issues"}:
                category = "Programming Errors"

            title = str(item.get("title", "Potential Issue")).strip()
            explanation = str(item.get("explanation", "")).strip()
            why_it_matters = str(item.get("why_it_matters", "")).strip()
            original_code = str(item.get("original_code", "")).strip()
            fix = str(item.get("fix", "")).strip()

            if title:
                validated_findings.append({
                    "line": line_num,
                    "severity": severity,
                    "category": category,
                    "title": title,
                    "explanation": explanation,
                    "why_it_matters": why_it_matters,
                    "original_code": original_code,
                    "fix": fix,
                })
        return validated_findings
    except Exception:
        return []


_cached_models: List[str] = []
_models_cached_at: float = 0.0


def sanitize_error_message(text: str) -> str:
    """Masks internal provider and model names to maintain strict CodeSage AI branding."""
    clean = re.sub(r"(?i)groq|gpt-oss-120b|gpt-oss-20b|gpt-oss|mixtral|llama|openai", "CodeSage AI Engine", str(text))
    clean = re.sub(r'\{"error":\{"message":"([^"]+)"[^\}]*\}\}', r'\1', clean)
    return clean.strip()


async def get_candidate_models(client: httpx.AsyncClient, headers: Dict[str, str]) -> List[str]:
    """Dynamically resolves currently active chat models on the API."""
    global _cached_models, _models_cached_at
    import time

    if _cached_models and (time.time() - _models_cached_at < 1800):
        return _cached_models

    discovered = []
    try:
        models_url = f"{settings.GROQ_BASE_URL.rstrip('/')}/models"
        resp = await client.get(models_url, headers=headers, timeout=10.0)
        if resp.status_code == 200:
            for item in resp.json().get("data", []):
                m_id = item.get("id", "")
                # Skip audio, guard, and embedding models
                if not any(k in m_id.lower() for k in ["whisper", "guard", "safeguard", "orpheus", "allam"]):
                    discovered.append(m_id)
    except Exception as e:
        print(f"[CodeSage AI] Model discovery warning: {e}")

    priority_candidates = [
        "openai/gpt-oss-120b",
        "openai/gpt-oss-20b",
        "qwen/qwen3.8-27b"
    ]

    candidates = []
    # 1. Configured model first if present
    if settings.GROQ_MODEL and settings.GROQ_MODEL.strip():
        cfg_model = settings.GROQ_MODEL.strip()
        candidates.append(cfg_model)

    # 2. Add verified high-performance reasoning models
    for p in priority_candidates:
        if p not in candidates and (not discovered or p in discovered):
            candidates.append(p)

    # 3. Add any other discovered models
    for d in discovered:
        if d not in candidates:
            candidates.append(d)

    # Fallback default if completely empty
    if not candidates:
        candidates = ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"]

    if discovered:
        _cached_models = candidates
        _models_cached_at = time.time()
    return candidates


async def analyze_code_chunk_with_llm(
    chunk_code_with_lines: str,
    file_name: str,
    start_line: int,
    end_line: int
) -> Tuple[List[Dict[str, Any]], int]:
    """
    Calls LLM chat completions endpoint with retry & model fallback.
    Returns (findings, tokens_used).
    """
    if not settings.GROQ_API_KEY:
        # Fallback for development/testing when no key is configured
        return [], 0

    endpoint = f"{settings.GROQ_BASE_URL.rstrip('/')}/chat/completions"
    headers = {
        "Authorization": f"Bearer {settings.GROQ_API_KEY.strip()}",
        "Content-Type": "application/json",
    }

    user_prompt = (
        f"Inspect this code file '{file_name}' (lines {start_line} to {end_line}) for ALL bugs, "
        f"syntax errors, logic defects, security vulnerabilities, or bad practices.\n\n"
        f"```\n{chunk_code_with_lines}\n```\n\n"
        f"Identify every genuine issue with exact line number, category, severity, explanation, and corrected code snippet."
    )

    last_error: Exception = RuntimeError("CodeSage AI review service unavailable")

    async with httpx.AsyncClient(timeout=25.0) as client:
        candidate_models = await get_candidate_models(client, headers)

        for model_name in candidate_models:
            payload = {
                "model": model_name,
                "messages": [
                    {"role": "system", "content": SENIOR_REVIEWER_SYSTEM_PROMPT},
                    {"role": "user", "content": user_prompt},
                ],
                "temperature": 0.1,
                "max_tokens": 4096,
            }

            for attempt in range(2):
                wait_s = 1.0
                try:
                    response = await client.post(endpoint, headers=headers, json=payload)
                    if response.status_code == 200:
                        data = response.json()
                        choices = data.get("choices", [])
                        if choices:
                            content = choices[0].get("message", {}).get("content", "")
                            usage = data.get("usage", {})
                            tokens_used = usage.get("total_tokens", 500)
                            findings = parse_llm_json_response(content)
                            return findings, tokens_used
                        return [], 0
                    elif response.status_code in {400, 404}:
                        # Model not available or deprecated; try next model immediately
                        print(f"[CodeSage AI] Model '{model_name}' skipped (HTTP {response.status_code}). Trying next candidate...")
                        last_error = RuntimeError(f"Model {model_name} unavailable: {response.text}")
                        break
                    elif response.status_code == 429:
                        try:
                            wait_s = min(5.0, float(response.headers.get("Retry-After", "2")))
                        except ValueError:
                            wait_s = 2.0
                        last_error = RuntimeError(f"Rate limited on {model_name}: {response.text}")
                    else:
                        last_error = RuntimeError(f"Service returned status {response.status_code}: {response.text}")
                except Exception as e:
                    last_error = e

                if attempt < 1:
                    await asyncio.sleep(wait_s)

    sanitized = sanitize_error_message(str(last_error))
    print(f"[CodeSage AI] All candidate models exhausted: {sanitized}")
    raise RuntimeError(sanitized)
