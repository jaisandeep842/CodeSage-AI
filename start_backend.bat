@echo off
echo ============================================
echo   CodeSage AI - Backend Startup
echo ============================================
echo.

cd /d "%~dp0backend"

if not exist ".venv\Scripts\python.exe" (
    echo ERROR: Virtual environment not found!
    echo Please run: python -m venv .venv
    echo Then run: .venv\Scripts\pip install -r requirements.txt
    pause
    exit /b 1
)

echo Starting CodeSage AI Backend on http://localhost:8000
echo Press Ctrl+C to stop.
echo.

.venv\Scripts\python.exe -m uvicorn app.main:app --reload --reload-dir app --port 8000 --host 0.0.0.0

pause
