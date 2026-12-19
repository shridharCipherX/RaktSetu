# 🗄️ RaktSetu — Database Architecture & Data Dictionary

## 1. Storage Architecture Overview
RaktSetu implements a **hybrid dual-tier database architecture**:

1. **Active Application Store (`database/db_store.json`)**:
   - High-performance, human-readable, schema-less JSON document store.
   - Synchronized with atomic disk-write locks in `BloodBankServer.java`.
   - Backed by an in-memory client database layer (`BloodPortalDB`) in `js/db.js`.

2. **Enterprise Relational Specification (`database/schema.sql`)**:
   - Complete SQL DDL with ANSI-standard `CREATE TABLE`, `FOREIGN KEY`, and `INDEX` statements.
   - Compatible with SQLite, PostgreSQL, and MySQL for immediate cloud database deployment.

---

## 2. Entity-Relationship Model & Collections

### A. Collection: `users`
Stores user accounts for portal authentication, access control, and hospital staff associations.

| Field | Type | Description |
|:---|:---|:---|
| `id` | String | Unique User ID (e.g., `USR-101`, `USR-ADM-01`) |
| `username` | String | Unique username or email address |
| `passwordHash` | String | PBKDF2-HMAC-SHA256 hash (600,000 iterations) with legacy SHA-256 upgraded after successful login |
| `salt` | String | Cryptographic hex salt (32 chars) |
| `role` | String | `admin`, `hospital_staff`, or `donor` |
| `fullName` | String | User's full display name |
| `hospitalId` | String | Reference to `hospitals.id` (if role is `hospital_staff`) |
| `createdAt` | ISO-8601 | Registration timestamp |

---

### B. Collection: `hospitals`
Stores registered healthcare centers, blood banks, and facilities.

| Field | Type | Description |
|:---|:---|:---|
| `id` | String (PK) | Facility ID (e.g. `hosp-1`) |
| `name` | String | Registered hospital/blood bank title |
| `type` | String | Category (e.g. Government, Rotary, Private) |
| `city` | String | Operating municipality/city |
| `address` | String | Physical address |
| `phone` | String | Primary landline/inquiry contact |
| `emergencyContact` | String | 24x7 Emergency hotline |
| `lat`, `lng` | Float | Geolocation coordinates for interactive mapping |
| `timing` | String | Operating hours (e.g. `24x7 Open`) |
| `licenseNo` | String | Government blood bank registration number |
| `stock` | Object | Nested inventory object per blood group (`A+`, `A-`, `B+`, `B-`, `AB+`, `AB-`, `O+`, `O-`) with component breakdown (`wholeBlood`, `prbc`, `platelets`, `plasma`) |

---

### C. Collection: `donors`
Stores registered voluntary blood donors.

| Field | Type | Description |
|:---|:---|:---|
| `id` | String (PK) | Unique Donor ID (e.g. `DNR-801`, `DNR-API-001`) |
| `fullName` | String | Donor's full legal name |
| `bloodGroup` | String | Blood group (`A+`, `A-`, `B+`, `B-`, `AB+`, `AB-`, `O+`, `O-`) |
| `city` | String | Donor's home city |
| `phone` | String | Direct contact phone |
| `email` | String | Email address (optional) |
| `age` | Integer | Validated age (18 to 65 years) |
| `weight` | Float | Body weight in kg (≥ 50 kg required) |
| `lastDonated` | Date String | Date of last donation (`YYYY-MM-DD` or null) |
| `donationCount` | Integer | Total verified donations recorded |
| `badge` | String | Recognition tier (e.g. `Gold Hero`, `Active Lifesaver`) |
| `status` | String | `Available`, `In Cooldown`, or `Busy` |
| `readyForEmergencyCall` | Boolean | Donor consent for emergency SOS dispatches |
| `verified` | Boolean | Medical screener verified |

---

### D. Collection: `emergencyRequests`
Stores active and resolved emergency blood demands.

| Field | Type | Description |
|:---|:---|:---|
| `id` | String (PK) | Request ID (e.g. `REQ-101`) |
| `patientName` | String | Anonymized or legal patient identifier |
| `patientAge` | Integer | Patient age |
| `bloodGroup` | String | Required blood group |
| `component` | String | Required blood component (Whole Blood, PRBC, etc.) |
| `unitsNeeded` | Integer | Total units prescribed |
| `unitsFulfilled` | Integer | Units pledged or transfused |
| `urgency` | String | `Critical`, `Urgent`, or `Normal` |
| `hospitalName` | String | Name of admitting hospital |
| `hospitalCity` | String | Admitting facility city |
| `contactPerson` | String | Attending physician or relative |
| `contactPhone` | String | Emergency contact phone |
| `caseDetails` | String | Medical case diagnosis |
| `status` | String | `Active`, `Fulfilled`, or `Cancelled` |
| `createdAt` | ISO-8601 | Broadcast timestamp |

---

### E. Collection: `camps` & `camp_bookings`
Stores mobile donation camps, blood drives, and donor appointment reservations.

| Field | Type | Description |
|:---|:---|:---|
| `id` | String (PK) | Camp ID (e.g. `CAMP-501`) |
| `title` | String | Event headline |
| `organizer` | String | Organizing NGO or Hospital |
| `campDate` | Date String | Date of camp |
| `timing` | String | Hours of operation |
| `venue` | String | Physical venue location |
| `city` | String | City |
| `slotsAvailable` | Integer | Maximum capacity |
| `slotsBooked` | Integer | Currently reserved slots |
| `perks` | String | Donor amenities (e.g. health checkup, certificate) |

---

### F. Collection: `audit_logs`
Chronological transaction history of all administrative and emergency operations.

| Field | Type | Description |
|:---|:---|:---|
| `id` | String | Log entry ID (e.g. `LOG-884210`) |
| `action` | String | Action verb (`UPDATE_STOCK`, `INSERT_DONOR`, `RESOLVE_REQ`, `AUTH_LOGIN`) |
| `details` | String | Human-readable transaction explanation |
| `timestamp` | ISO-8601 | Server timestamp |
| `user` | String | Acting user or session role |
