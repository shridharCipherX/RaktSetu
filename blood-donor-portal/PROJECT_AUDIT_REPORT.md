# RaktSetu Project Audit Report

**Audit date:** 16 December 2026
**Scope:** Read-only review of project source and documentation. This report does not certify that the site is bug-free.

## Summary

RaktSetu is a **local full-stack prototype**. The main donor, emergency request, hospital stock, account, and camp workflows are implemented in the source. The current project is **not yet locally signed off**: the latest Java changes still need compilation and the latest app needs end-to-end checks in a disposable copy. Deployment has not started.

One concrete data-integrity defect was found: the donor-registration API accepts `donationCount` and `badge` values from the browser instead of calculating or validating them on the server. Other items below are incomplete features or readiness risks, rather than confirmed runtime failures.

## Findings

| Priority | Finding | Effect and next action |
|---|---|---|
| **Medium — confirmed** | Donor registration trusts client-supplied `donationCount` and `badge` values. | A caller can submit an inflated count or arbitrary badge while the server creates the record. Calculate these fields on the server or strictly validate allowed values. See `DonorsHandler` in `BloodBankServer.java` around the donor creation block. |
| **High — release blocker** | The latest Java source has not been compiled, and the latest full application flow has not been verified. | A static review cannot establish that the current Java source compiles or that all UI/API flows work together. Compile and run the checks against a disposable database before local sign-off. |
| **Medium — incomplete workflow** | Donor correction/removal requests do not yet have a complete staff review and resolution queue. | Requests can be submitted, but staff need a clear way to inspect, resolve, and record the outcome of correction requests. |
| **Medium — incomplete audit trail** | Audit history is not a dependable server-side record; the API endpoint is a stub and some records are browser-local. | Browser storage can be cleared or is device-specific. Add persistent server-side audit records if actions must be traceable. |
| **Medium — operational limitation** | Login sessions are held in memory. | A server restart signs users out. Persistent sessions are needed only if keeping sessions across restarts is a requirement. |
| **Medium — scale limitation** | The live JSON database is read and rewritten as a whole under a shared lock. | This is suitable for a small local prototype, but may slow down with larger data or concurrent use. No load benchmark has been run. |
| **Low — documentation drift** | `SECURITY.md` describes older security behavior in places, including password hashing and CORS. | Bring it into line with the current source so operators and reviewers are not given outdated guidance. |
| **Low — version-control readiness** | The parent folder's Git status reports the project, demo, and verification folders as untracked. | Changes may not be recorded in Git history. Confirm which folder is the intended repository and track only the intended project files. |

### Important operating limits

- The Java server binds to `127.0.0.1:8080`, so it is intended for use on the same computer. It is not a public website and other users cannot reach it over the internet in this configuration.
- The site creates phone links that let a user choose a calling app. It does not automatically call or text requesters.
- The running database is `database/db_store.json`; the SQL file is a reference/export, not a connected SQL database.
- Some visual features load libraries and fonts from external CDNs, so those features may be limited without internet access.
- Medical details such as last donation date are supplied by the user. The site can apply its screening rules, but the data itself is not independently verified.

## Remaining project stages

1. **Fix the confirmed registration data issue.** Have the server derive the badge and donation count, or validate them against an explicit rule.
2. **Compile the current Java source.** Resolve any compiler errors before considering the current build ready.
3. **Run disposable-copy verification.** Use synthetic data to check registration, login and legacy password migration, donor self-service/review, SOS consent and verification, pledge limits, hospital ownership, camp booking/duplicate prevention, and static-file restrictions.
4. **Check the browser experience.** Review desktop and mobile layout, forms, navigation, dashboard, map, donor pass, and offline/error messages. Fix any issues uncovered.
5. **Complete the remaining admin and operations gaps.** Decide whether to implement the donor request queue, persistent audit history, and persistent login sessions; update security documentation and confirm Git tracking.
6. **Local sign-off.** Back up the real data separately, then accept the local version only after the disposable-copy checks pass. Do not use real donor data for write tests.
7. **Deployment is a later, separate stage.** No domain, hosting, public publishing, or production configuration is included in this audit.

## Checks and limits of this audit

- Read the progress, architecture, security, API, database, testing, deployment, and feature documentation and reviewed the relevant current source files.
- Ran JavaScript syntax checks with `node --check` for `js/app.js`, `js/db.js`, `js/data.js`, and `js/compatibility.js`; all passed.
- Did **not** compile or start the Java server, run browser/API tests, inspect or modify the live donor database, or deploy the site. The project instructions reserve those operational checks for an explicitly authorized run, and a disposable test environment should be used.
- A static audit can identify visible code risks, but it cannot prove there are no other bugs. The next decisive step is compilation followed by disposable-copy verification.

## Overall status

**Implementation:** Main local features are present.
**Known code issue:** Donor registration trusts two client-controlled profile fields.
**Verification:** Incomplete for the latest source.
**Deployment:** Not started.
