@echo off
echo ============================================
echo   CodeSage AI - Frontend Dev Server
echo ============================================
echo.

cd /d "%~dp0frontend"

if not exist "node_modules" (
    echo Installing dependencies...
    call npm install
)

echo Starting Frontend on http://localhost:5173
echo Press Ctrl+C to stop.
echo.

npm run dev

pause
