@echo off
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0publish.ps1"
if errorlevel 1 echo Publish failed. Check the output above.
pause
