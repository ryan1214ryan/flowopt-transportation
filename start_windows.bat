@echo off
setlocal EnableExtensions DisableDelayedExpansion
rem FlowOpt v3 launcher. ASCII/CRLF for Windows cmd.exe compatibility.
cd /d "%~dp0"
if errorlevel 1 goto :folder_error
set "LOG=%CD%\flowopt_startup.log"
> "%LOG%" echo FlowOpt v3 startup diagnostics
>> "%LOG%" echo Folder: %CD%
>> "%LOG%" echo Date and time: %date% %time%
echo ============================================
echo   FlowOpt v3 - Windows startup
echo ============================================
echo Folder: %CD%
echo Log: flowopt_startup.log
echo.
if exist ".venv\Scripts\python.exe" goto :venv_ready
where py >nul 2>nul
if not errorlevel 1 goto :use_py
where python >nul 2>nul
if not errorlevel 1 goto :use_python
echo ERROR: Python command was not found.
>> "%LOG%" echo ERROR: neither py nor python was found on PATH.
goto :fail
:use_py
set "PY=py -3"
goto :create_venv
:use_python
set "PY=python"
:create_venv
echo [1/3] Checking Python and creating local virtual environment...
%PY% -c "import sys; print(sys.version); sys.exit(0 if sys.version_info >= (3,10) else 1)" >> "%LOG%" 2>&1
if errorlevel 1 (
  echo ERROR: Python 3.10 or newer is required, or the Python command is broken.
  goto :fail
)
%PY% -m venv .venv >> "%LOG%" 2>&1
if errorlevel 1 (
  echo ERROR: Could not create .venv. Check folder permission and antivirus.
  goto :fail
)
:venv_ready
if not exist ".venv\Scripts\python.exe" (
  echo ERROR: .venv\Scripts\python.exe is missing.
  goto :fail
)
echo [2/3] Checking required packages...
".venv\Scripts\python.exe" -c "import flask,numpy,scipy" >> "%LOG%" 2>&1
if not errorlevel 1 goto :packages_ready
echo Installing dependencies; details are recorded in flowopt_startup.log.
".venv\Scripts\python.exe" -m pip install -r requirements.txt >> "%LOG%" 2>&1
if errorlevel 1 (
  echo ERROR: Dependency installation failed.
  goto :fail
)
:packages_ready
echo [3/3] Checking port 5000...
".venv\Scripts\python.exe" -c "import socket; s=socket.socket(); c=s.connect_ex(('127.0.0.1',5000)); s.close(); raise SystemExit(1 if c==0 else 0)" >> "%LOG%" 2>&1
if errorlevel 1 (
  echo ERROR: Port 5000 is already in use. Stop the old FlowOpt server first.
  >> "%LOG%" echo ERROR: port 5000 is occupied.
  goto :fail
)
echo.
echo Server URL: http://127.0.0.1:5000
echo Keep this window open. Ctrl+C stops the server.
echo.
".venv\Scripts\python.exe" -u launch_server.py
set "SERVER_ERROR=%errorlevel%"
if not "%SERVER_ERROR%"=="0" (
  echo ERROR: Server stopped with exit code %SERVER_ERROR%.
  goto :fail
)
echo Server stopped.
pause
exit /b 0
:folder_error
echo ERROR: Cannot access the project folder.
pause
exit /b 1
:fail
echo.
echo Startup failed. Diagnostic log:
echo %LOG%
if exist "%LOG%" (
  echo ---------------- LOG ----------------
  type "%LOG%"
  echo -------------------------------------
)
echo.
echo To debug from PowerShell, run: cmd /k start_windows.bat
echo.
pause
exit /b 1
