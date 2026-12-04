import ast
import json
import re
import os
from typing import List, Dict, Any, Optional

def analyze_source_code_statically(
    code: str,
    file_name: str,
    relative_path: Optional[str] = None
) -> List[Dict[str, Any]]:
    """
    Performs comprehensive static security & bug analysis across multiple languages.
    Detects syntax errors, AST parse failures, runtime bugs, and security vulnerabilities.
    Returns list of findings with exact line numbers, category, severity, explanations, and fixes.
    """
    findings = []
    lines = code.splitlines()
    ext = os.path.splitext(file_name)[1].lower()
    path_str = relative_path or file_name

    # -----------------------------------------------------------------
    # PHASE 1: FILE-LEVEL PARSING & SYNTAX ERROR DETECTION
    # -----------------------------------------------------------------

    # 1. Python AST Syntax Error Parser
    if ext == ".py":
        try:
            ast.parse(code, filename=file_name)
        except IndentationError as e:
            err_line = e.lineno or 1
            line_content = lines[err_line - 1] if 0 <= err_line - 1 < len(lines) else ""
            findings.append({
                "line": err_line,
                "severity": "High",
                "category": "Programming Errors",
                "title": f"Python Indentation Error: {e.msg}",
                "explanation": f"Inconsistent or invalid indentation on line {err_line}: {e.msg}. Python requires consistent indentation blocks.",
                "why_it_matters": "Indentation errors prevent Python code from compiling or executing, causing immediate startup crashes.",
                "original_code": line_content,
                "fix": "Ensure indentation uses consistent 4 spaces per block level."
            })
        except SyntaxError as e:
            err_line = e.lineno or 1
            line_content = lines[err_line - 1] if 0 <= err_line - 1 < len(lines) else (e.text or "").strip()
            fix_suggestion = f"Fix syntax error near line {err_line}."
            if "expected ':'" in str(e.msg).lower() or ":" in str(e.msg):
                fix_suggestion = f"{line_content.rstrip()}:"
            elif "unmatched" in str(e.msg).lower() or "was never closed" in str(e.msg).lower():
                fix_suggestion = f"Balance closing parentheses or brackets on line {err_line}."

            findings.append({
                "line": err_line,
                "severity": "High",
                "category": "Programming Errors",
                "title": f"Python Syntax Error: {e.msg}",
                "explanation": f"Python compiler encountered a fatal syntax error on line {err_line}: {e.msg}. The code cannot run.",
                "why_it_matters": "Syntax errors halt execution before any code can run, producing immediate SyntaxError crashes.",
                "original_code": line_content,
                "fix": fix_suggestion
            })

    # 2. JSON Parser Validation
    if ext == ".json":
        try:
            json.loads(code)
        except json.JSONDecodeError as e:
            err_line = e.lineno
            line_content = lines[err_line - 1] if 0 <= err_line - 1 < len(lines) else ""
            findings.append({
                "line": err_line,
                "severity": "High",
                "category": "Programming Errors",
                "title": f"JSON Syntax Error: {e.msg}",
                "explanation": f"Invalid JSON on line {err_line}, column {e.colno}: {e.msg}.",
                "why_it_matters": "Malformed JSON fails to parse in config loaders and API serialization, breaking application startup.",
                "original_code": line_content,
                "fix": "Remove trailing commas, wrap keys in double quotes, and ensure brackets are balanced."
            })

    # 3. JavaScript / TypeScript Bracket & Brace Balancing
    if ext in {".js", ".jsx", ".ts", ".tsx"}:
        bracket_stack = []
        pairs = {')': '(', '}': '{', ']': '['}
        for idx, raw_l in enumerate(lines, start=1):
            clean_l = re.sub(r"//.*$", "", raw_l)
            clean_l = re.sub(r"/\*.*?\*/", "", clean_l)
            clean_l = re.sub(r"['\"`].*?['\"`]", "", clean_l)
            for char in clean_l:
                if char in "({[":
                    bracket_stack.append((char, idx))
                elif char in ")}]":
                    if bracket_stack and bracket_stack[-1][0] == pairs[char]:
                        bracket_stack.pop()
                    else:
                        findings.append({
                            "line": idx,
                            "severity": "High",
                            "category": "Programming Errors",
                            "title": f"JavaScript Syntax Error: Unmatched '{char}'",
                            "explanation": f"Encountered unexpected closing bracket '{char}' on line {idx} without a matching opening bracket.",
                            "why_it_matters": "Triggers runtime SyntaxError in JavaScript engines and breaks bundler builds.",
                            "original_code": raw_l.strip(),
                            "fix": f"Remove the extra '{char}' or open the corresponding '{pairs[char]}' earlier."
                        })
                        break
        # Check unclosed brackets
        if bracket_stack and len(findings) < 5:
            open_char, open_line = bracket_stack[-1]
            rev_pairs = {'(': ')', '{': '}', '[': ']'}
            findings.append({
                "line": open_line,
                "severity": "High",
                "category": "Programming Errors",
                "title": f"JavaScript Syntax Error: Unclosed '{open_char}'",
                "explanation": f"The opening bracket '{open_char}' on line {open_line} is never closed in this file.",
                "why_it_matters": "Causes unexpected end of input syntax errors in V8 / Node.js runtime.",
                "original_code": lines[open_line - 1] if open_line - 1 < len(lines) else "",
                "fix": f"Add the matching closing bracket '{rev_pairs[open_char]}' at the end of the block."
            })

    # 4. HTML Structure & Syntax Validation
    if ext in {".html", ".htm"}:
        tag_stack = []
        void_tags = {"meta", "link", "img", "br", "hr", "input", "source", "!doctype", "base", "area", "col", "embed", "param", "track", "wbr"}
        for idx, raw_l in enumerate(lines, start=1):
            tag_matches = re.findall(r"<\s*(/?)\s*([a-zA-Z0-9\-]+)([^>]*)>", raw_l)
            for is_closing, tag_name, _ in tag_matches:
                t_lower = tag_name.lower()
                if t_lower in void_tags or t_lower.startswith("!"):
                    continue
                if is_closing == "":
                    tag_stack.append((t_lower, idx))
                else:
                    if tag_stack and tag_stack[-1][0] == t_lower:
                        tag_stack.pop()
                    elif not tag_stack:
                        findings.append({
                            "line": idx,
                            "severity": "Medium",
                            "category": "Programming Errors",
                            "title": f"HTML Syntax Error: Unexpected Closing </{t_lower}>",
                            "explanation": f"Encountered closing tag </{t_lower}> on line {idx} without a preceding open tag.",
                            "why_it_matters": "Malformed HTML leads to DOM tree corruption and unexpected rendering behavior.",
                            "original_code": raw_l.strip(),
                            "fix": f"Remove the unmatched </{t_lower}> tag."
                        })
        if tag_stack and len(findings) < 5:
            open_tag, open_line = tag_stack[-1]
            findings.append({
                "line": open_line,
                "severity": "Medium",
                "category": "Programming Errors",
                "title": f"HTML Syntax Warning: Unclosed <{open_tag}> Element",
                "explanation": f"The opening tag <{open_tag}> on line {open_line} is never closed in this document.",
                "why_it_matters": "Unclosed elements can swallow subsequent elements and break page layout in modern browsers.",
                "original_code": lines[open_line - 1] if open_line - 1 < len(lines) else "",
                "fix": f"Add the corresponding closing tag </{open_tag}>."
            })

    # -----------------------------------------------------------------
    # PHASE 2: LINE-BY-LINE SECURITY & PROGRAMMING DEFECT SCANNER
    # -----------------------------------------------------------------
    for idx, raw_line in enumerate(lines, start=1):
        line = raw_line.strip()
        if not line or line.startswith("//") or line.startswith("#") or line.startswith("/*") or line.startswith("*"):
            continue

        # -------------------------------------------------------------
        # SYNTAX & LOGIC DEFECTS (Line-level heuristics)
        # -------------------------------------------------------------

        # Python: Missing colons on control statements
        if ext == ".py":
            # Control statements missing trailing colon
            control_match = re.match(r"^(def\s+\w+\s*\(.*\)|class\s+\w+|if\s+.*|elif\s+.*|else|for\s+.*|while\s+.*|try|except.*|finally|with\s+.*)$", line)
            if control_match and not line.endswith(":") and not line.endswith("\\"):
                # Avoid catching multi-line function defs
                if not line.endswith("(") and not line.endswith(","):
                    # Check if finding already logged for this line
                    if not any(f["line"] == idx and "Syntax" in f["title"] for f in findings):
                        findings.append({
                            "line": idx,
                            "severity": "High",
                            "category": "Programming Errors",
                            "title": "Missing Colon in Python Statement",
                            "explanation": f"Python statement '{line}' is missing a required colon ':' at the end of the line.",
                            "why_it_matters": "Causes a fatal SyntaxError: expected ':' during compilation.",
                            "original_code": raw_line,
                            "fix": f"{line}:"
                        })

            # Python: Assignment in if statement (e.g. if x = 5:)
            if re.match(r"^if\s+[a-zA-Z0-9_]+\s*=[^=]", line):
                findings.append({
                    "line": idx,
                    "severity": "High",
                    "category": "Programming Errors",
                    "title": "Assignment Used in Conditional Statement",
                    "explanation": "Assignment operator '=' used inside an 'if' statement instead of equality operator '=='.",
                    "why_it_matters": "In Python, assignment expressions require ':=' or equality '=='. Direct assignment causes SyntaxError.",
                    "original_code": raw_line,
                    "fix": line.replace("=", "==", 1)
                })

            # Python: Mutable default argument
            if re.search(r"def\s+\w+\s*\([^)]*=\s*(?:\[\]|\{\}|list\(\)|dict\(\))", line):
                findings.append({
                    "line": idx,
                    "severity": "Medium",
                    "category": "Programming Errors",
                    "title": "Mutable Default Argument in Function Definition",
                    "explanation": "Using a mutable container ([] or {}) as a default argument retains modifications across multiple function invocations.",
                    "why_it_matters": "Causes insidious bugs where data from previous calls contaminates subsequent calls.",
                    "original_code": raw_line,
                    "fix": "Use None as the default argument and initialize inside function: arg=None -> if arg is None: arg = []"
                })

            # Python: Literal comparison using 'is'
            if re.search(r"\bis\s+(?:['\"0-9]|True\b|False\b)", line) and not re.search(r"\bis\s+None\b", line):
                findings.append({
                    "line": idx,
                    "severity": "Medium",
                    "category": "Programming Errors",
                    "title": "Identity Check 'is' Used with Literal Instead of '=='",
                    "explanation": "Comparing literals (numbers or strings) with 'is' checks object identity rather than value equality.",
                    "why_it_matters": "Python does not guarantee identity caching for literals, causing unpredictable False results.",
                    "original_code": raw_line,
                    "fix": re.sub(r"\bis\s+", "== ", line)
                })

            # Python Bare Except
            if re.match(r"^except\s*:\s*(?:pass)?$", line):
                findings.append({
                    "line": idx,
                    "severity": "Medium",
                    "category": "Programming Errors",
                    "title": "Bare Exception Clause Swallows System Interrupts",
                    "explanation": "A bare 'except:' catches all exceptions including KeyboardInterrupt and SystemExit.",
                    "why_it_matters": "Fatal runtime crashes fail silently without stack traces, making debugging impossible.",
                    "original_code": raw_line,
                    "fix": "Catch specific exception types: except Exception as e:"
                })

            # Python Unmanaged open()
            if re.match(r"^\w+\s*=\s*open\s*\(", line) and "with " not in line:
                findings.append({
                    "line": idx,
                    "severity": "Medium",
                    "category": "Programming Errors",
                    "title": "Unmanaged File Descriptor / Resource Leak",
                    "explanation": "Opening files directly without a context manager risks leaving file descriptors open on exceptions.",
                    "why_it_matters": "Exhausts operating system file descriptor limits under load.",
                    "original_code": raw_line,
                    "fix": "Use context manager: with open(...) as f:\n    content = f.read()"
                })

            # Division by zero
            if re.search(r"/\s*0(?:\.0)?(?:\s|$|;|\))", line) and not line.startswith("#"):
                findings.append({
                    "line": idx,
                    "severity": "High",
                    "category": "Programming Errors",
                    "title": "Definite Division by Zero",
                    "explanation": "Direct division by zero triggers an instant ZeroDivisionError at runtime.",
                    "why_it_matters": "Causes immediate unhandled server crash or process termination.",
                    "original_code": raw_line,
                    "fix": "Ensure the denominator is non-zero before division."
                })

        # JavaScript / TypeScript: Assignment in condition
        if ext in {".js", ".jsx", ".ts", ".tsx"}:
            if re.search(r"if\s*\(\s*[a-zA-Z0-9_.]+\s*=[^=]", line):
                findings.append({
                    "line": idx,
                    "severity": "High",
                    "category": "Programming Errors",
                    "title": "Accidental Assignment in 'if' Condition",
                    "explanation": "Assignment operator '=' used inside condition instead of comparison '==='.",
                    "why_it_matters": "The condition will always evaluate to the truthiness of the assigned value, causing logic failure.",
                    "original_code": raw_line,
                    "fix": re.sub(r"=\s*([^=])", r"=== \1", line)
                })

            # Legacy var declaration
            if re.match(r"^var\s+\w+", line):
                findings.append({
                    "line": idx,
                    "severity": "Low",
                    "category": "Code Quality Issues",
                    "title": "Use of Legacy 'var' Declaration",
                    "explanation": "'var' is function-scoped and hoisted, risking variable pollution.",
                    "why_it_matters": "Modern ECMAScript requires block-scoped 'const' or 'let'.",
                    "original_code": raw_line,
                    "fix": line.replace("var ", "const ", 1)
                })

            # Leftover debug console.log
            if re.match(r"^console\.(?:log|debug|warn)\s*\(", line):
                findings.append({
                    "line": idx,
                    "severity": "Low",
                    "category": "Code Quality Issues",
                    "title": "Leftover Debug Console Statement",
                    "explanation": "Console output statements clutter production logs and can leak sensitive runtime state.",
                    "why_it_matters": "Exposes internal state in browser dev tools.",
                    "original_code": raw_line,
                    "fix": "Remove console statement or use structured production logger."
                })

        # -------------------------------------------------------------
        # SECURITY VULNERABILITIES (All languages)
        # -------------------------------------------------------------

        # Hardcoded Secrets & API Keys
        if re.search(r"(?:api[_-]?key|secret[_-]?key|password|jwt[_-]?secret|auth[_-]?token|access[_-]?token)\s*[:=]\s*['\"][A-Za-z0-9_\-\.]{8,}['\"]", line, re.IGNORECASE):
            findings.append({
                "line": idx,
                "severity": "High",
                "category": "Security Vulnerabilities",
                "title": "Hardcoded Secret / API Key Exposure",
                "explanation": f"A sensitive credential or key appears hardcoded in '{file_name}'. Anyone with repo access can view it.",
                "why_it_matters": "Credential leakage leads to unauthorized API access, database compromise, or cloud resource hijack.",
                "original_code": raw_line,
                "fix": "Move secret to .env and access via os.getenv() or process.env."
            })

        # SQL Injection
        if re.search(r"(?:SELECT|INSERT|UPDATE|DELETE|DROP)\s+.*(?:\+|%|\.format|\$|\{)", line, re.IGNORECASE):
            if ("execute" in line.lower() or "query" in line.lower() or "sql" in line.lower()) and not line.startswith(("//", "#")):
                findings.append({
                    "line": idx,
                    "severity": "High",
                    "category": "Security Vulnerabilities",
                    "title": "Potential SQL Injection via Dynamic String Formatting",
                    "explanation": "SQL statement is constructed with string concatenation/formatting instead of query parameterization.",
                    "why_it_matters": "Attackers can inject malicious SQL clauses to bypass authentication, steal data, or drop tables.",
                    "original_code": raw_line,
                    "fix": "Use parameterized queries: cursor.execute('SELECT * FROM users WHERE id = %s', (user_id,))"
                })

        # Insecure JWT decode
        if "jwt.decode" in line and ("verify=False" in line or ("algorithms" not in line and ext in {".js", ".jsx", ".ts", ".tsx"})):
            findings.append({
                "line": idx,
                "severity": "High",
                "category": "Security Vulnerabilities",
                "title": "Insecure JWT Decoding Without Signature Verification",
                "explanation": "Decoding a JWT token without cryptographic verification allows arbitrary payload tampering.",
                "why_it_matters": "Attackers can forge token payloads (e.g. role: admin) and impersonate any user.",
                "original_code": raw_line,
                "fix": "Use jwt.verify(token, secret, { algorithms: ['HS256'] }) (JS) or jwt.decode(token, secret, algorithms=['HS256']) (Python)."
            })

        # Dynamic Code Execution (eval, exec)
        if re.search(r"\b(?:eval|exec)\s*\(", line):
            findings.append({
                "line": idx,
                "severity": "High",
                "category": "Security Vulnerabilities",
                "title": "Arbitrary Code Execution via eval()/exec()",
                "explanation": "Dynamic code evaluation allows execution of arbitrary strings as code.",
                "why_it_matters": "If untrusted input reaches eval/exec, attackers achieve remote code execution.",
                "original_code": raw_line,
                "fix": "Replace with safe parser such as JSON.parse() or ast.literal_eval()."
            })

        # Shell command execution
        if re.search(r"os\.system\s*\(|subprocess\.(?:Popen|call|run)\s*\(.*shell\s*=\s*True", line):
            findings.append({
                "line": idx,
                "severity": "High",
                "category": "Security Vulnerabilities",
                "title": "Command Injection Risk via Shell Execution",
                "explanation": "Executing system commands through a shell exposes the host to command chaining attacks.",
                "why_it_matters": "Attackers can append commands (e.g. '; curl ... | sh') to gain complete OS control.",
                "original_code": raw_line,
                "fix": "Pass arguments as an explicit array without shell=True: subprocess.run(['cmd', arg1, arg2], check=True)."
            })

        # Cross-Site Scripting (XSS)
        if "dangerouslySetInnerHTML" in line or ("innerHTML" in line and "=" in line) or "document.write" in line:
            findings.append({
                "line": idx,
                "severity": "High",
                "category": "Security Vulnerabilities",
                "title": "Cross-Site Scripting (XSS) via Unsanitized DOM Write",
                "explanation": "Injecting dynamic content into the DOM via innerHTML or document.write allows arbitrary script execution.",
                "why_it_matters": "Enables session hijacking, credential harvesting, and DOM manipulation by attackers.",
                "original_code": raw_line,
                "fix": "Use safe DOM APIs (e.g. textContent) or sanitize content with DOMPurify."
            })

        # Insecure javascript: pseudo-protocol
        if re.search(r'''href\s*=\s*['"]\s*javascript:''', line, re.IGNORECASE):
            findings.append({
                "line": idx,
                "severity": "High",
                "category": "Security Vulnerabilities",
                "title": "Insecure Link Protocol: javascript: Pseudo-Protocol",
                "explanation": "Using javascript: URLs in href attributes allows execution of inline scripts and leads to XSS.",
                "why_it_matters": "Clicking the link executes arbitrary JavaScript with the victim's privileges.",
                "original_code": raw_line,
                "fix": "Use standard event listeners (e.g. addEventListener or React onClick) instead of javascript: URLs."
            })

        # Insecure Deserialization
        if "pickle.loads" in line or "pickle.load" in line:
            findings.append({
                "line": idx,
                "severity": "High",
                "category": "Security Vulnerabilities",
                "title": "Insecure Deserialization with Python pickle",
                "explanation": "Python's pickle module can execute arbitrary code during object deserialization.",
                "why_it_matters": "Crafted pickle payloads execute malicious bytecode immediately upon loading.",
                "original_code": raw_line,
                "fix": "Use safe data serialization formats such as JSON or Protocol Buffers."
            })

    return findings


def analyze_project_dependencies(
    files_dict: Dict[str, str]
) -> List[Dict[str, Any]]:
    """
    Performs project-level architecture analysis across files:
    - Missing packages in requirements.txt or package.json
    - Mismatched environment variables
    - Broken import linkages
    """
    findings = []

    req_files = [p for p in files_dict if os.path.basename(p).lower() == "requirements.txt"]
    pkg_json_files = [p for p in files_dict if os.path.basename(p).lower() == "package.json"]

    # 1. Python dependency check
    if req_files:
        declared_pkgs = set()
        for req_path in req_files:
            reqs_content = files_dict[req_path].lower()
            for line in reqs_content.splitlines():
                line = line.strip()
                if line and not line.startswith("#"):
                    pkg_name = re.split(r"[><=~;\[]", line)[0].strip().replace("-", "_")
                    if pkg_name:
                        declared_pkgs.add(pkg_name)

        stdlib = {
            "os", "sys", "re", "json", "time", "datetime", "math", "random",
            "typing", "collections", "itertools", "functools", "pathlib",
            "shutil", "tempfile", "hashlib", "hmac", "uuid", "socket",
            "asyncio", "threading", "multiprocessing", "logging", "unittest",
            "sqlite3", "csv", "xml", "http", "urllib", "copy", "io", "contextlib", "ast",
            "zipfile", "abc", "enum", "dataclasses", "base64", "traceback", "inspect"
        }

        for path, code in files_dict.items():
            if path.endswith(".py") and os.path.basename(path).lower() != "requirements.txt":
                for idx, line in enumerate(code.splitlines(), start=1):
                    match = re.match(r"^(?:import|from)\s+([a-zA-Z0-9_]+)", line.strip())
                    if match:
                        imported = match.group(1).lower()
                        if imported not in stdlib and imported not in declared_pkgs:
                            is_local = any(
                                p.replace("\\", "/").endswith(f"/{imported}.py") or 
                                p.replace("\\", "/").endswith(f"/{imported}/__init__.py") or
                                p == f"{imported}.py"
                                for p in files_dict.keys()
                            )
                            if not is_local:
                                findings.append({
                                    "file_path": path,
                                    "line": idx,
                                    "severity": "Medium",
                                    "category": "Project-Level Issues",
                                    "title": f"Undeclared Dependency: '{imported}'",
                                    "explanation": f"Module '{imported}' is imported in '{path}' but is not declared in requirements.txt.",
                                    "why_it_matters": "Deployments on fresh environments will fail with ModuleNotFoundError.",
                                    "original_code": line,
                                    "fix": f"Add '{imported}' to requirements.txt."
                                })

    # 2. Node.js dependency check
    if pkg_json_files:
        try:
            all_deps = set()
            for pkg_path in pkg_json_files:
                pkg_data = json.loads(files_dict[pkg_path])
                all_deps |= set(pkg_data.get("dependencies", {}).keys())
                all_deps |= set(pkg_data.get("devDependencies", {}).keys())

            node_builtins = {"fs", "path", "http", "https", "url", "crypto", "os", "events", "stream", "util", "child_process"}

            for path, code in files_dict.items():
                if path.endswith((".js", ".jsx", ".ts", ".tsx")) and "node_modules" not in path:
                    for idx, line in enumerate(code.splitlines(), start=1):
                        import_match = re.search(r"(?:import\s+.*from\s+['\"]([^'\"]+)['\"]|require\s*\(\s*['\"]([^'\"]+)['\"]\s*\))", line)
                        if import_match:
                            module_name = import_match.group(1) or import_match.group(2)
                            if not module_name.startswith((".", "/")):
                                pkg = module_name.split("/")[0]
                                if pkg.startswith("@"):
                                    pkg = "/".join(module_name.split("/")[:2])
                                if pkg not in node_builtins and pkg not in all_deps and pkg != "react" and pkg != "react-dom":
                                    findings.append({
                                        "file_path": path,
                                        "line": idx,
                                        "severity": "High",
                                        "category": "Project-Level Issues",
                                        "title": f"Missing npm Dependency: '{pkg}'",
                                        "explanation": f"Package '{pkg}' is imported in '{path}' but not listed in package.json dependencies.",
                                        "why_it_matters": "Build pipelines (Vite, Webpack, Vercel) will crash with 'Failed to resolve import'.",
                                        "original_code": line,
                                        "fix": f"Install and save package: npm install {pkg}"
                                    })
        except Exception:
            pass

    return findings
