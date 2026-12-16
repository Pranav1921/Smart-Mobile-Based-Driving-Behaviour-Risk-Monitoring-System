@echo off
setlocal enabledelayedexpansion
title Export Complete Database and Secrets Bundle
echo ===================================================================
echo   SmartDrive / FleetGuard - Export Complete Database and Local Files
echo ===================================================================
echo.

set "BACKUP_DIR=%~dp0temp_db_export"
set "ZIP_FILE=%~dp0full_database_bundle.zip"

if exist "%BACKUP_DIR%" rd /s /q "%BACKUP_DIR%"
mkdir "%BACKUP_DIR%"

echo [1/4] Checking Docker status...
docker ps >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Docker is not running! Please start Docker Desktop first.
    if exist "%BACKUP_DIR%" rd /s /q "%BACKUP_DIR%"
    pause
    exit /b 1
)

echo.
echo [2/4] Checking and starting database containers if needed...

:: Ensure containers are running
docker ps --format "{{.Names}}" | findstr /i "smartdrive-postgres" >nul
if %errorlevel% neq 0 (
    echo   - Starting PostgreSQL and Redis containers...
    cd "%~dp0backend"
    docker-compose up -d db redis >nul 2>&1
    cd "%~dp0"
    echo   - Waiting 6 seconds for database services to ready...
    timeout /t 6 >nul
)

:: Export PostgreSQL
docker ps --format "{{.Names}}" | findstr /i "smartdrive-postgres" >nul
if %errorlevel% equ 0 (
    echo   - Dumping all PostgreSQL databases...
    docker exec -t smartdrive-postgres pg_dumpall -U postgres > "%BACKUP_DIR%\postgres_all.sql"
    echo     [OK] PostgreSQL exported successfully.
) else (
    echo   [WARNING] smartdrive-postgres container could not be started.
)

:: Export Redis
docker ps --format "{{.Names}}" | findstr /i "smartdrive-redis" >nul
if %errorlevel% equ 0 (
    echo   - Triggering Redis snapshot SAVE...
    docker exec smartdrive-redis redis-cli SAVE >nul 2>&1
    echo   - Copying dump.rdb from Redis container...
    docker cp smartdrive-redis:/data/dump.rdb "%BACKUP_DIR%\dump.rdb"
    echo     [OK] Redis exported successfully.
) else (
    echo   [WARNING] smartdrive-redis container could not be started.
)

echo.
echo [3/4] Copying files not in Git (.env, uploads)...

:: Copy backend .env
if exist "%~dp0backend\.env" (
    copy /y "%~dp0backend\.env" "%BACKUP_DIR%\backend.env" >nul
    echo   - [OK] backend\.env copied.
) else (
    echo   - [WARNING] backend\.env not found.
)

:: Copy uploads folder
if exist "%~dp0backend\uploads" (
    xcopy "%~dp0backend\uploads" "%BACKUP_DIR%\uploads\" /E /I /H /Y >nul 2>&1
    echo   - [OK] backend\uploads folder copied.
)

echo.
echo [4/4] Creating single package full_database_bundle.zip...
if exist "%ZIP_FILE%" del /q "%ZIP_FILE%"

powershell -NoProfile -Command "Compress-Archive -Path '%BACKUP_DIR%\*' -DestinationPath '%ZIP_FILE%' -Force"

if exist "%BACKUP_DIR%" rd /s /q "%BACKUP_DIR%"

if exist "%ZIP_FILE%" (
    echo.
    echo ===================================================================
    echo   SUCCESS! Everything has been bundled into:
    echo   %ZIP_FILE%
    echo ===================================================================
    echo.
    echo Contents of full_database_bundle.zip:
    echo   - Complete PostgreSQL database: postgres_all.sql
    echo   - Complete Redis cache and queue state: dump.rdb
    echo   - Secret environment keys: backend.env
    echo   - Local uploaded media: uploads folder
    echo.
    echo Next step:
    echo   Copy 'full_database_bundle.zip' to your other laptop via:
    echo   - USB flash drive recommended
    echo   - Google Drive / OneDrive
    echo   - Local network Wi-Fi share
    echo.
) else (
    echo.
    echo [ERROR] Failed to create full_database_bundle.zip.
    echo.
)

pause
