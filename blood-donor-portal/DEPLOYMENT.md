# 🚀 RaktSetu — Deployment & Operations Manual

## 1. System Requirements & Prerequisites

- **Operating System**: Windows 10/11, Linux (Ubuntu/Debian/RHEL), or macOS.
- **Java Runtime**: Java Development Kit (JDK) 17 or higher. The project has been tested with Eclipse Adoptium OpenJDK 25, but any JDK 17+ that provides `java` and `javac` on the PATH will work.
- **Web Browser**: Any modern browser (Chrome, Edge, Firefox, Safari).
- **External Dependencies**: Zero external JAR files or package managers required.

**Important consent requirement**
- The donor‑registration endpoint now **rejects** any request where `publicListingConsent` is missing or `false`. The server returns HTTP 400 with the JSON error `"Donor must give public listing consent"`. All registration UI tests **must** run against a **disposable copy** of the project (including its `database/db_store.json`) so that real donor data is never altered during testing.

**Role‑based protection**
- All mutable API routes (`/api/donors/manage`, `/api/donors/review`, `/api/hospitals/stock`, `/api/requests/resolve`, `/api/camps/book`) enforce server‑side role checks (`isPrivileged` or ownership validation) before modifying the data store.

**CORS configuration**
- The server adds a wildcard `Access‑Control‑Allow‑Origin: *` header by default (see `addCorsHeaders` in `BloodBankServer.java`). For production deployments behind a custom domain, replace `*` with the exact origin (e.g., `https://mydomain.com`).
- **Operating System**: Windows 10/11, Linux (Ubuntu/Debian/RHEL), or macOS.
- **Java Runtime**: Standard Java JDK or JRE 17 or higher (tested with Eclipse Adoptium OpenJDK 25).
- **Web Browser**: Any modern web browser (Google Chrome, Microsoft Edge, Mozilla Firefox, Safari).
- **External Dependencies**: Zero external JAR files or package managers required.

---

## 2. Local Production Launch (Windows)

### Method A: One-Click Launcher (`run-server.bat`)
Simply double-click `run-server.bat` in the project directory:
```cmd
d:\cp projects\blood-donor-portal\run-server.bat
```
This batch script automatically:
1. Detects your local Java compiler and runtime.
2. Compiles `BloodBankServer.java` if updated.
3. Launches the server on port `8080`.
4. Launches your default web browser pointing to `http://localhost:8080`.

### Method B: Headless / Background Service Launch
To run without automatically launching a browser window:
```cmd
run-server.bat --no-browser
```
Or via direct Java invocation:
```powershell
& "C:\Users\Shridhar\AppData\Local\Programs\Eclipse Adoptium\jdk-25.0.5.8-hotspot\bin\java.exe" BloodBankServer
```

---

## 3. Production Hardening & Best Practices
1. **Reverse Proxy (NGINX / Caddy / Cloudflare)**:
   - For public internet deployment, place NGINX or Caddy in front of port 8080 to provide automatic TLS/SSL termination (`https://`), HTTP/2, and gzip compression.
2. **Automated Database Backups**:
   - Set up a scheduled task to copy `database/db_store.json` to a timestamped backup directory (e.g. `database/backups/db_store_YYYY-MM-DD.json`) daily.
3. **Environment Port Configuration**:
   - The default port is 8080. If another service occupies 8080, specify a custom port in `BloodBankServer.java`.
