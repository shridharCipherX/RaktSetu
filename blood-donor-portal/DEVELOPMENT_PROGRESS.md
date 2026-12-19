# RaktSetu Development Progress

Last updated: 2026-12-16

## Current Stage

RaktSetu is a local, full-stack prototype with the main donor, emergency request, hospital stock, account, and donation camp workflows implemented. The current Java source compiles, and the main API flows passed a disposable synthetic-data smoke check. Deployment is outside the current scope.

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
| UI and responsive frontend | Implemented; visual review pending | Community dashboard, responsive layout, modals, search/filter controls, maps, donor pass, and animations are present. |
| Frontend and API integration | Implemented; syntax and assets checked | The UI uses the Java API, keeps a browser cache, and refreshes server data every 30 seconds while connected. |
| Backend workflows | Implemented; compile and API smoke passed | APIs cover authentication, donor registration and management, medical review, donor data request resolution, SOS requests, pledges, stock, camps, and static assets. |
| Data storage and schema | Implemented | JSON is the live store. The reference schema was updated to reflect consent, review state, request ownership, camp bookings, and account data. |
| Authentication and roles | Implemented; synthetic login checked | Public sign-up creates donor accounts. Admin and hospital staff accounts are separately assigned. Donors sign in to pledge; staff/admin sign in to manage records. |
| Security hardening | Implemented; key API rules checked | Server-side role and hospital ownership checks, password hashing, login throttling, consent checks, input limits, bounded request reads, JSON depth limits, static-file restrictions, and output escaping are present. |
| Integrations and exports | Implemented; verification pending | Map, QR donor pass, phone/WhatsApp links, donor CSV export, and SQLite-format SQL export are present. Phone links open a device calling app; the site does not place calls automatically. |
| Testing and final verification | API smoke passed; browser review pending | Disposable synthetic checks covered donor consent and derived fields, admin request resolution, role access, stock ownership, camp duplicates, SOS verification defaults, and blocked private files. JavaScript syntax and local assets passed. |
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

## Remaining Work

1. Review the interface visually in a normal browser on desktop and mobile. Automated browser control did not complete in this run.
2. For a larger deployment, plan persistent server-side audit records, session persistence, and a database that can handle multiple server instances. These are not part of the current local prototype.
3. Deployment remains a separate later stage. No domain, hosting, public service, or production configuration has been set up.

All write checks used disposable synthetic data. The real `database/db_store.json` was not changed.
