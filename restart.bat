@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ============================================
echo   RepetitorAI - server yeniden basladilir
echo ============================================
echo.

echo [1/3] Kohne Node prosesleri dayandirilir...
taskkill /F /IM node.exe >nul 2>&1
timeout /t 2 /nobreak >nul

echo [2/3] Server basladilir...
echo.
echo   Brauzerde: http://localhost:3000
echo   Dayandirmaq uchun: Ctrl+C
echo.
start "" http://localhost:3000

call npm start
echo.
echo Server dayandi. Exit code: %errorlevel%
pause
