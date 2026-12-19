# 🛡️ RaktSetu — Cybersecurity & Threat Mitigation Guide

## 1. Security Architecture Principles
RaktSetu adheres to the **Principle of Least Privilege**, **Defense-in-Depth**, and **Zero-Trust Network Input Validation**.

---

## 2. Threat Vector Analysis & Implemented Defenses

| Threat Vector | Potential Impact | Implemented Defense Mechanism |
|:---|:---|:---|
| **Cross-Site Scripting (XSS)** | Untrusted values rendered as HTML. | Reviewed dynamic table and donor-request values are HTML-escaped before rendering. Continue escaping any new dynamic UI content. |
| **Path Traversal / Arbitrary File Read** | Requests attempting to read files outside the project. | `StaticFileHandler` normalizes and checks path containment and blocks private data and source/build file extensions. |
| **Password Guessing and Stolen Hashes** | Attackers try repeated passwords or obtain stored hashes. | Passwords use PBKDF2-HMAC-SHA256 with 600,000 iterations and per-user salts. Legacy SHA-256 hashes upgrade after successful login; repeated failed logins are temporarily throttled. |
| **Unauthorized Administrative Action** | Visitors attempt to change donor, stock, request, or review records. | API handlers enforce bearer-session authentication and role checks. Hospital staff are limited to their assigned facility; the donor request resolution queue is admin-only. |
| **Oversized or Deeply Nested Requests** | Large or deeply nested JSON consumes memory or stack space. | Request bodies are read with limits (64 KB for records and 5 MB for database sync); JSON nesting is capped at 64 levels. |
| **Cross-Origin Requests** | A foreign website attempts to call the local API. | The server binds only to `127.0.0.1:8080` and permits the local portal origins. CORS origins are not configurable in the current prototype. |
| **Concurrent File Writes** | Simultaneous updates corrupt the JSON store. | Server reads and writes are serialized with `DB_LOCK`; writes use a temporary file and replace the store atomically where the file system supports it. This is a single-process local store, not a multi-server database. |

---

## 3. Laptop & Host Safety Assurances
- **No System-Wide Changes**: Server operates strictly within `d:\cp projects\blood-donor-portal`.
- **Zero Elevated Privileges**: Runs under standard unprivileged user mode.
- **Build dependencies**: The Java backend has no external JAR dependency. Frontend fonts and libraries are loaded from CDNs when the page opens, so they need internet access.

## 4. Current Limits
- The server is local-only; this guide does not certify the site for public deployment.
- Login sessions are held in memory and are cleared when the server restarts.
- Audit history in the browser is local to that browser; it is not a tamper-resistant server audit log.
- Medical eligibility details are user-supplied and still require qualified professional review.
