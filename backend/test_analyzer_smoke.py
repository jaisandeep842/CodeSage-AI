import sys
sys.path.insert(0, "backend")

from app.services.static_analyzer import analyze_source_code_statically

sample_code = """
import os

api_key = "sk-live-1234567890abcdef"

def getUser(user_id):
    query = "SELECT * FROM users WHERE id = " + user_id
    cursor.execute(query)

def verify(token):
    payload = jwt.decode(token)
    return payload

def compute():
    return 10 / 0
"""

findings = analyze_source_code_statically(sample_code, "auth_service.py")
print(f"Total findings detected: {len(findings)}")
for f in findings:
    print(f"[{f['severity']}] {f['category']}: {f['title']} (Line {f['line']})")

