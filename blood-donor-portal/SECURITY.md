# 🛡️ RaktSetu — Cybersecurity & Threat Mitigation Guide

## 1. Security Architecture Principles
RaktSetu adheres to the **Principle of Least Privilege**, **Defense-in-Depth**, and **Zero-Trust Network Input Validation**.

---

## 2. Threat Vector Analysis & Implemented Defenses

| Threat Vector | Potential Impact | Implemented Defense Mechanism |
|:---|:---|:---|
| **Cross-Site Scripting (XSS)** | Malicious JavaScript injected via form inputs (e.g. donor name, patient diagnosis). | All user inputs are sanitized before DOM rendering. HTML entities are encoded. Modern textContent/DOM bindings are used instead of dangerous `innerHTML` concatenation where applicable. |
| **Path Traversal / Arbitrary File Read** | Attacker requesting `../../Windows/System32` or sensitive host files via static HTTP handler. | In `StaticFileHandler`, requested paths are canonicalized with `File.getCanonicalFile()` and validated to ensure they strictly reside inside the project root directory. |
| **Credential Compromise & Rainbow Tables** | Stolen password hashes decrypted via precomputed lookup tables. | Passwords are never stored in plaintext. They are hashed using **SHA-256** with a cryptographically generated **32-character hexadecimal salt** per user (`salt + password`). |
| **Unauthorized Administrative Action** | Unauthenticated visitors modifying hospital blood inventory or canceling critical SOS calls. | Role-Based Access Control (RBAC): The Hospital & Admin panel is protected by session tokens. Unauthenticated requests are rejected with `401 Unauthorized`. |
| **Denial of Service (DoS) via Oversized Payloads** | Malicious users sending multi-gigabyte POST requests to exhaust JVM heap memory. | Request payload size limits are enforced on all API endpoints (max 2 MB for DB sync, max 64 KB for individual records). |
| **Cross-Origin Resource Sharing (CORS) Abuse** | Unrestricted origin access allowing third-party sites to read sensitive emergency donor data. | Explicit CORS header configuration supporting configurable origins, allowed methods (`GET, POST, OPTIONS`), and proper preflight (`OPTIONS`) handling. |
| **Race Conditions in Concurrent File Writes** | Corrupted `db_store.json` when multiple donors register simultaneously. | Thread-safe synchronized access (`synchronized(DB_LOCK)`) across all file read/write operations in the Java server. |

---

## 3. Laptop & Host Safety Assurances
- **No System-Wide Changes**: Server operates strictly within `d:\cp projects\blood-donor-portal`.
- **Zero Elevated Privileges**: Runs under standard unprivileged user mode.
- **No External Dependency Downloads**: No npm or maven packages are fetched over the network.
