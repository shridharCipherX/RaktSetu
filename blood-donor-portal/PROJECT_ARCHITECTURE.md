# 🏛️ RaktSetu — System Architecture & Design Specification

## 1. Executive Summary & Platform Objectives
**RaktSetu** is a mission-critical, real-time blood donor and emergency availability portal. Its primary objective is to eliminate life-threatening delays in securing compatible blood components during medical emergencies by providing:
- Real-time stock transparency across hospital blood banks.
- An instant SOS broadcasting network for critical blood requests.
- An automated medical eligibility screener and digital pass for voluntary donors.
- Secure, role-based administration for healthcare providers.

---

## 2. Target Users & Role-Based Access Control (RBAC)

| Role | Responsibilities & Capabilities | Permissions |
|:---|:---|:---|
| **Public / Guest** | Search blood stock, view map of hospitals, check blood compatibility, submit emergency SOS request, register as donor, view donation drives. | Read-only for stock & donors; Create SOS requests; Create donor profile. |
| **Voluntary Donor** | Access personal Digital Donor Pass, view donation history & badges, toggle emergency availability, RSVP for mobile blood donation camps. | Manage own donor profile & reservations. |
| **Hospital Staff** | Update facility blood component units (Whole Blood, PRBC, Platelets, Plasma), resolve assigned emergency SOS requests, verify incoming donors. | Facility-specific inventory management & request resolution. |
| **Portal Administrator** | Full platform oversight, system audit logs, database export/backup, managing hospital master records and user permissions. | Full read/write access across all collections and system consoles. |

---

## 3. High-Level Architecture Diagram

```
+---------------------------------------------------------------------------+
|                          CLIENT APPLICATION LAYER                         |
|  - index.html (Responsive Tailwind UI, Accessible Modals, Glassmorphism)  |
|  - js/app.js (UI Orchestrator, Event Controller, Dynamic Render Engine)    |
|  - js/db.js (Data Access Layer, Client Cache, REST API Client)           |
|  - js/compatibility.js (Biological Compatibility Matrix & Screener)       |
|  - Leaflet Map (Geolocated Hospital Markers & Radius Search)              |
|  - QRCode.js (Instant Verifiable Digital Donor Pass)                      |
+---------------------------------------------------------------------------+
                                     |
                          RESTful HTTP / JSON
                        (Bearer Token Auth & CORS)
                                     |
+---------------------------------------------------------------------------+
|                     EMBEDDED JAVA REST SERVER (Port 8080)                 |
|  - BloodBankServer.java (Multi-Threaded com.sun.net.httpserver)           |
|  - StaticFileHandler (MIME-typed asset delivery, traversal protection)    |
|  - AuthHandler (/api/auth/*: Register, Login, Logout, Session Verify)     |
|  - DonorsHandler (/api/donors: List, Register, Update Status)             |
|  - RequestsHandler (/api/requests: SOS Broadcast, Resolution)             |
|  - InventoryHandler (/api/hospitals/stock: Real-Time Unit Adjustments)    |
|  - CampsHandler (/api/camps: Drives & Slot Bookings)                      |
|  - Security Layer (SHA-256 + Salt hashing, SecureRandom tokens, XSS San.) |
+---------------------------------------------------------------------------+
                                     |
                           Synchronized Disk I/O
                                     |
+---------------------------------------------------------------------------+
|                          PERSISTENT DATA LAYER                            |
|  - database/db_store.json (Live ACID-like persistent JSON store)          |
|  - database/schema.sql (Relational DDL for SQLite/PostgreSQL/MySQL)       |
|  - LocalStorage / Memory Mirror (Zero-latency fallback on client)         |
+---------------------------------------------------------------------------+
```

---

## 4. Key Architectural Decisions

1. **Zero External Dependencies in Java Backend**:
   - Uses built-in Java standard library (`com.sun.net.httpserver`, `java.security`, `java.nio`).
   - Ensures any laptop with standard Java 17+ or 25 can run the server immediately without Maven/Gradle compilation hurdles.

2. **Dual-Tier Database Strategy**:
   - Primary runtime storage is a clean, structured JSON store (`database/db_store.json`) with in-memory synchronization and atomic thread-safe write locks.
   - Comprehensive relational schema (`database/schema.sql`) and export tools allow turnkey migration to PostgreSQL/MySQL/SQLite whenever enterprise scaling is desired.

3. **Client-Side Resiliency & Offline Grace**:
   - `BloodPortalDB` maintains a local mirror in browser storage. If the server is momentarily unreachable, the portal clearly notifies the user with status badges and maintains offline capabilities without crashing.
