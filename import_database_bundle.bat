@echo off
setlocal enabledelayedexpansion
title Import Complete Database and Secrets Bundle
echo ===================================================================
echo   SmartDrive / FleetGuard - Import Database and Local Files
echo ===================================================================
echo.

set "ZIP_FILE=%~dp0full_database_bundle.zip"
set "IMPORT_DIR=%~dp0temp_db_import"

if not exist "%ZIP_FILE%" (
    echo [ERROR] Could not find 'full_database_bundle.zip' in this directory!
    echo Please place 'full_database_bundle.zip' in:
    echo %~dp0
    echo and run this script again.
    pause
    exit /b 1
)

echo [1/5] Checking Docker status...
docker ps >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Docker is not running! Please start Docker Desktop first.
    pause
    exit /b 1
)

echo.
echo [2/5] Extracting full_database_bundle.zip...
if exist "%IMPORT_DIR%" rd /s /q "%IMPORT_DIR%"
powershell -NoProfile -Command "Expand-Archive -Path '%ZIP_FILE%' -DestinationPath '%IMPORT_DIR%' -Force"

echo.
echo [3/5] Restoring non-Git files (.env and uploads)...
if exist "%IMPORT_DIR%\backend.env" (
    copy /y "%IMPORT_DIR%\backend.env" "%~dp0backend\.env" >nul
    echo   - [OK] backend\.env restored.
)

if exist "%IMPORT_DIR%\uploads" (
    if not exist "%~dp0backend\uploads" mkdir "%~dp0backend\uploads"
    xcopy "%IMPORT_DIR%\uploads" "%~dp0backend\uploads\" /E /I /H /Y >nul 2>&1
    echo   - [OK] backend\uploads restored.
)

echo.
echo [4/5] Starting Docker containers (PostgreSQL and Redis)...
cd "%~dp0backend"
docker compose up -d db redis >nul 2>&1
if %errorlevel% neq 0 (
    docker-compose up -d db redis >nul 2>&1
)
cd "%~dp0"

echo Waiting 7 seconds for database initialization...
timeout /t 7 >nul

echo.
echo [5/5] Restoring database contents...

:: Restore PostgreSQL
if exist "%IMPORT_DIR%\postgres_all.sql" (
    echo   - Restoring PostgreSQL database...
    docker exec -i smartdrive-postgres psql -U postgres < "%IMPORT_DIR%\postgres_all.sql" >nul 2>&1
    :: Ensure credentials match backend .env
    docker exec -i smartdrive-postgres psql -U postgres -c "ALTER USER postgres WITH PASSWORD 'pranavv';" >nul 2>&1
    echo   - [OK] PostgreSQL database restored.
) else (
    echo   - [WARNING] postgres_all.sql not found in bundle.
)

:: Restore Redis
if exist "%IMPORT_DIR%\dump.rdb" (
    echo   - Restoring Redis database...
    docker compose -f "%~dp0backend\docker-compose.yml" stop redis >nul 2>&1
    if %errorlevel% neq 0 docker-compose -f "%~dp0backend\docker-compose.yml" stop redis >nul 2>&1
    docker cp "%IMPORT_DIR%\dump.rdb" smartdrive-redis:/data/dump.rdb
    docker compose -f "%~dp0backend\docker-compose.yml" start redis >nul 2>&1
    if %errorlevel% neq 0 docker-compose -f "%~dp0backend\docker-compose.yml" start redis >nul 2>&1
    echo   - [OK] Redis database restored.
) else (
    echo   - [WARNING] dump.rdb not found in bundle.
)

:: Clean up temporary directory
if exist "%IMPORT_DIR%" rd /s /q "%IMPORT_DIR%"

echo.
echo [Post-Setup] Installing dependencies & Generating Prisma Client...
cd "%~dp0backend"
if not exist "node_modules\" (
    echo   - Installing backend dependencies...
    call npm install
)
call npx prisma generate --schema=src/prisma/schema.prisma
cd "%~dp0"

echo.
echo ===================================================================
echo   SUCCESS! Complete database and environment setup restored!
echo ===================================================================
echo.
pause
