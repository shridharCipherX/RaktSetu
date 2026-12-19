@echo off
echo =======================================================================
echo   RaktSetu: Blood Donor and Emergency Availability Portal
echo   Starting Embedded Java Database Server (Port 8080)...
echo =======================================================================

cd /d "%~dp0"

REM Find Java
set "JAVA_EXE=C:\Users\Shridhar\AppData\Local\Programs\Eclipse Adoptium\jdk-25.0.5.8-hotspot\bin\java.exe"
if not exist "%JAVA_EXE%" (
    set "JAVA_EXE=java"
)

echo Checking Java installation...
"%JAVA_EXE%" -version >nul 2>&1
if %errorlevel% neq 0 (
    echo [WARNING] Java not found in PATH or standard directory. Opening portal directly in browser...
    start "" "index.html"
    exit /b 0
)

REM Compile if class not present or updated
set "JAVAC_EXE=C:\Users\Shridhar\AppData\Local\Programs\Eclipse Adoptium\jdk-25.0.5.8-hotspot\bin\javac.exe"
if not exist "%JAVAC_EXE%" (
    set "JAVAC_EXE=javac"
)

echo Compiling BloodBankServer.java...
"%JAVAC_EXE%" BloodBankServer.java
if %errorlevel% neq 0 (
    echo [ERROR] Compilation failed. Opening static site in browser...
    start "" "index.html"
    exit /b 1
)

echo Server compiled successfully!
echo Launching Server on http://localhost:8080 ...
if not "%1"=="--no-browser" start "" "http://localhost:8080"
"%JAVA_EXE%" BloodBankServer
pause
