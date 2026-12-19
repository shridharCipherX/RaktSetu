# RaktSetu project guidance

These instructions apply to this project whenever an AI coding agent edits or reviews it.

## Project intent and architecture

- RaktSetu is a blood donor and emergency availability portal. The core brief is donor registration, blood-group and location search, emergency blood requests, blood-bank information, and administrator management, with donor privacy and medical review.
- Keep the existing implementation and visual design. The frontend is plain HTML, CSS, and JavaScript; the backend is the existing Java HTTP server; persistent application data is in `database/db_store.json`, with browser storage used as a local mirror/fallback and `database/schema.sql` as the relational schema/export reference.
- Preserve existing features outside the core brief (including compatibility, hospital stock, maps, donation camps, and donor passes) unless the user explicitly asks to remove or change them.
- Treat the current source files as authoritative. Read the relevant implementation before changing it; do not assume the README, security guide, progress tracker, compiled `.class` files, or earlier chat descriptions perfectly reflect current behavior.

## Keep changes narrow

- Make only the changes needed for the user’s request. Preserve existing files, names, behavior, and styling outside that scope.
- Do not replace `index.html`, `js/app.js`, `js/db.js`, or `BloodBankServer.java` wholesale. Do not reformat unrelated sections, reorganize folders, add frameworks/dependencies, or create a new architecture unless the user explicitly requests it.
- If the request appears to require a broad rewrite, database migration, deletion, reset, or new dependency, explain the specific reason and ask before doing that work. Routine, focused fixes do not need extra confirmation.
- Before a multi-file change, state a short plan and identify the files that need edits. Afterward, report exactly what changed and what was actually checked.

## Protect data and avoid surprise execution

- `database/db_store.json` and its backups contain application records, including donor contact details and account data. Do not edit, replace, reset, seed, reformat, print, or use real records as test fixtures unless the user explicitly asks for that exact data operation.
- Do not run `run-server.bat`, `BloodBankServer`, `test_browser_registration.ps1`, or any script that can write to the database or create donor/request records unless the user explicitly asks to run it. Do not launch the site or make network/API requests as part of an unrequested code edit.
- Do not edit compiled `.class` files. Change Java source only when necessary; compilation should be left to the project launcher when the user asks to run the project.
- Do not add donor details, passwords, hashes, tokens, or phone numbers to logs, examples, screenshots, documentation, or commits.

## Privacy, eligibility, and access rules

- A donor must explicitly consent before appearing in the public directory. Do not expose a phone/contact method unless the donor consented to public contact and the current availability/review rules allow it.
- Donor self-screening is not medical clearance. A new donor remains pending until a qualified professional records the review. Never mark a donor verified or available based only on self-reported form answers.
- Enforce administrative permissions in Java API handlers as well as in the UI. Hiding a button or modal is not authorization. Reuse the existing session and role-check helpers; do not weaken or bypass them.
- Keep account, donor, and emergency-request information out of public responses unless the existing product requirements explicitly need those fields and the donor consent permits their release.
- Do not describe the prototype as production-secure unless the server-side controls and data handling have been checked in the relevant source code.

## Working with the project brief

- Keep the website aligned with the supplied project presentation: simple donor registration; blood-group and location filtering; emergency request submission; blood-bank contacts; donor availability and correction/removal requests; and privacy-aware administration.
- Treat additional existing portal modules as additions to the brief, not as a reason to discard or rewrite the basic project.
- When a requested change conflicts with this guidance, follow the user’s specific request unless it would expose or damage saved data; explain the conflict before any data-affecting action.
