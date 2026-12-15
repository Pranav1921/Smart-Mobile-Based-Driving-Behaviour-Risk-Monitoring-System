@echo off
title SmartDrive Master Video Demo Studio & Mock Simulation Lab
echo ========================================================
echo   SmartDrive Video Demonstration Studio & Simulation Lab
echo   Standalone Video Presentation & Simulation Hub
echo ========================================================
echo.

echo [1/2] Starting Gateway Server (Port 3000)...
powershell -Command "if ((Test-NetConnection -ComputerName 127.0.0.1 -Port 3000 -InformationLevel Quiet) -eq $false) { Start-Process cmd -ArgumentList '/k cd backend && node dist/server.js' -WindowStyle Minimized }"

timeout /t 2 >nul

echo [2/2] Opening SmartDrive Video Demo Studio in Browser...
start "" "http://localhost:3000/demo/"

echo.
echo ========================================================
echo   ✅ Demonstration Studio & Simulation Lab is Online!
echo   Simulation Studio URL: http://localhost:3000/demo/
echo   Alternate URL:         http://localhost:3000/sim-lab/
echo ========================================================
echo.
