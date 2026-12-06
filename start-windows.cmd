@echo off
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 goto missing
start "" "http://127.0.0.1:8000/"
py -3 scripts\preview.py --port 8000
pause
exit /b
:missing
echo Python 3 is required on this hosting computer. See README.md.
pause
