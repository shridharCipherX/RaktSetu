# RaktSetu Development Progress

Last updated: 2026-12-16

## Current Stage

RaktSetu is a local, full-stack prototype with the main donor, emergency request, hospital stock, account, and donation camp workflows implemented. Recent source changes add server-side access checks, request consent and verification, stronger password storage, camp booking details, and input limits.

The current source still needs a compile and end-to-end check before the project can be called verified. Deployment and publishing are outside the current scope.

## Architecture and Data

- **Frontend:** Single-page site in `index.html`, `css/styles.css`, and plain JavaScript modules in `js/`.
- **Backend:** `BloodBankServer.java`, using Java's built-in HTTP server and standard library. The local server binds to `127.0.0.1:8080`.
- **Live storage:** `database/db_store.json`, read and written by the Java server. The browser's `localStorage` is a cache, not the live database.
- **SQL:** `database/schema.sql` and the downloadable SQL dump are SQLite references/exports. The running site does not connect to a SQL database.
- **Browser libraries:** Leaflet, QRCode.js, Font Awesome, Tailwind Play CDN, and Google Fonts are loaded externally; some visual features need an internet connection.

## Phase Status

| Phase | Status | Current state |
|---|---|---|
| Project review and requirements | Complete | Existing project structure and core donor, SOS, hospital, and camp workflows are documented. |
| UI and responsive frontend | Implemented; review pending | Community dashboard, responsive layout, modals, search/filter controls, maps, donor pass, and button/scroll/count animations are present. |
| Frontend and API integration | Implemented; verification pending | The UI uses the Java API, keeps a browser cache, and refreshes server data every 30 seconds while connected. |
| Backend workflows | Implemented; compile pending | APIs cover authentication, donor registration and management, medical review, SOS requests, pledges, request verification/resolution, stock, camps, health, stats, and schema access. |
| Data storage and schema | Implemented | JSON is the live store. The reference schema was updated to reflect consent, review state, request ownership, camp bookings, and account data. |
| Authentication and roles | Implemented; verification pending | Public sign-up creates donor accounts. Admin and hospital staff accounts are separately assigned. Donor sign-in is needed to pledge; staff/admin sign-in is needed to manage records. |
| Security hardening | Implemented in source; review pending | Server-side role and hospital ownership checks, password hashing, login throttling, consent checks, input limits, bounded request reads, JSON depth limits, static-file restrictions, and output escaping are present. |
| Integrations and exports | Implemented; verification pending | Map, QR donor pass, phone/WhatsApp links, donor CSV export, and SQLite-format SQL export are present. Phone links open a device calling app; the site does not place calls automatically. |
| Testing and final verification | Pending | Earlier verification was reported against a disposable copy. The latest source changes have not been compiled or checked end to end. |
| Performance | Basic implementation | The server uses a fixed worker pool and the UI polls every 30 seconds. The JSON store is still read and rewritten as a whole under a shared lock; no load benchmark has been run. |
| Deployment | Not started | No hosting, domain, publishing, or production setup has been performed. |

## Implemented Behavior

- Donor registration requires explicit public-listing consent. New records begin pending medical review and are not treated as medically approved from the self-check alone.
- Donor contact details are filtered by consent, review, availability, and emergency-call preference.
- Donor accounts can optionally link an existing donor record using the donor ID and registered phone.
- Public SOS requests require permission to share patient/contact details. New public requests remain unverified until staff review.
- Donors can pledge units after signing in. Hospital staff can manage requests only for their assigned hospital; administrators can manage all facilities.
- Hospital staff stock changes are limited to their assigned facility. Camp reservations collect a name and phone and reject duplicate phone bookings for the same camp.
- Passwords use PBKDF2-HMAC-SHA256 with 600,000 iterations. Successful logins upgrade legacy SHA-256 password records. Repeated failed logins are temporarily throttled.
- Request bodies are read with size limits, JSON nesting is capped, and the server only listens on loopback for local use.

## Remaining Work Before Local Sign-off

1. Compile the current Java source through the project launcher when ready to run it.
2. Verify the latest donor, login, SOS consent/verification, hospital ownership, stock, camp booking, and browser flows using a disposable copy with synthetic data.
3. Review remaining product gaps, including a staff queue to resolve donor correction/removal requests, persistent sessions across server restarts, and audit history beyond the current browser-local log/stub.
4. Review current UI behavior in the browser and correct any issues found during that run.

Do not use the real donor database for write tests. Keep deployment and publishing as a separate later step.
