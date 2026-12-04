import zipfile
import os

zip_filename = "test_project_with_errors.zip"

with zipfile.ZipFile(zip_filename, "w", zipfile.ZIP_DEFLATED) as zf:
    zf.write("sample_python_with_errors.py", "backend/auth_service.py")
    zf.write("sample_js_with_errors.js", "frontend/src/session.js")
    zf.writestr("package.json", '{\n  "name": "demo-app",\n  "dependencies": {\n    "express": "^4.19.0"\n  }\n}')
    zf.writestr("requirements.txt", "fastapi==0.110.0\nuvicorn==0.28.0\n")

print(f"Created '{zip_filename}' successfully with 4 project files.")

