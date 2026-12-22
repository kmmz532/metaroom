@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install-MetaroomVccTemplate.ps1" %*
set "EXIT_CODE=%ERRORLEVEL%"
if not "%EXIT_CODE%"=="0" (
  echo.
  echo Metaroom setup failed. See the message above.
) else (
  echo.
  echo Metaroom setup finished.
)
pause
exit /b %EXIT_CODE%
