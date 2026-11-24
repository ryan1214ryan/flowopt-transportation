@echo off
cd /d "%~dp0"
echo FlowOpt debug console - this window will remain open.
echo.
call "%~dp0start_windows.bat"
echo.
echo Exit code: %errorlevel%
echo Log file: %~dp0flowopt_startup.log
pause
