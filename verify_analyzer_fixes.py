import sys
sys.path.insert(0, "backend")

from app.services.static_analyzer import analyze_source_code_statically

print("=" * 60)
print("TEST 1: Analyzing 'sample_python_with_errors.py'")
print("=" * 60)

with open("sample_python_with_errors.py", "r", encoding="utf-8") as f:
    py_code = f.read()

py_findings = analyze_source_code_statically(py_code, "sample_python_with_errors.py")
print(f"Total findings detected: {len(py_findings)}")
for idx, f in enumerate(py_findings, start=1):
    print(f"{idx}. [Line {f['line']}] [{f['severity']}] ({f['category']})")
    print(f"   Title: {f['title']}")
    print(f"   Original: {f.get('original_code', '').strip()}")
    print(f"   Fix: {f.get('fix', '').strip()[:80]}")
    print()

print("=" * 60)
print("TEST 2: Analyzing 'sample_js_with_errors.js'")
print("=" * 60)

with open("sample_js_with_errors.js", "r", encoding="utf-8") as f:
    js_code = f.read()

js_findings = analyze_source_code_statically(js_code, "sample_js_with_errors.js")
print(f"Total findings detected: {len(js_findings)}")
for idx, f in enumerate(js_findings, start=1):
    print(f"{idx}. [Line {f['line']}] [{f['severity']}] ({f['category']})")
    print(f"   Title: {f['title']}")
    print(f"   Original: {f.get('original_code', '').strip()}")
    print(f"   Fix: {f.get('fix', '').strip()[:80]}")
    print()

assert len(py_findings) >= 5, "Expected at least 5 findings in python sample"
assert len(js_findings) >= 3, "Expected at least 3 findings in js sample"
print("SUCCESS: Both tests passed with high-confidence error detection!")

