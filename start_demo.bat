@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 server.py
) else (
  python server.py
)
if errorlevel 1 (
  echo.
  echo Please install Python 3.10 or newer and enable Add Python to PATH.
  echo See README_TH.md for details.
  pause
)
