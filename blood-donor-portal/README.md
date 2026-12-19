# 🩸 RaktSetu — Blood Donor and Emergency Availability Portal

> **A local web application connecting emergency patients, voluntary blood donors, and hospital blood banks.**

---

## 🌟 Key Features

1. **🚨 Emergency SOS Blood Request Broadcast**:
   - Urgent broadcast system for critical cases (under 1 hr, under 6 hrs, scheduled).
   - Live request ticker and open request counter, refreshed from the local server every 30 seconds.
   - One-click WhatsApp sharing, direct phone calling, and "I Can Donate" donor pledge.

2. **🏥 Hospital & Blood Bank Stock Tracker**:
   - Live availability matrix across all 8 blood groups (`A+`, `A-`, `B+`, `B-`, `AB+`, `AB-`, `O+`, `O-`).
   - Component tracking: Whole Blood, Packed Red Blood Cells (PRBC), Platelets, Fresh Frozen Plasma (FFP).
   - Stock status indicators: Critical Shortage (≤ 2 units), Low (3–5 units), Available (> 5 units).

3. **🧬 Smart Blood Compatibility & Matching Engine**:
   - Interactive biological compatibility explorer: instantly visualizes who can donate to whom and who can receive from whom.
   - Highlights universal donor (`O-`) and universal recipient (`AB+`).

4. **🪪 Voluntary Donor Registry & Eligibility Screener**:
   - 60-second medical eligibility check (Age 18–65, weight ≥ 50 kg, 90-day cooldown period).
   - Instant dynamic **Digital Donor Pass** generated with verifiable QR Code and Lifesaver Badge.
   - Printable donor identification card.

5. **🗺️ Interactive Hospital & Center Locator (Leaflet Map)**:
   - Live interactive map with color-coded geolocation pins for hospitals and regional blood centers.
   - Instant "View on Map" fly-to navigation.

6. **📅 Donation Camps & Mobile Drives**:
   - View upcoming community blood drives and reserve voluntary donation slots.

7. **🛡️ Hospital & Facility Admin Panel**:
   - Inventory adjustment (increment or decrement blood units on the local server).
   - Emergency SOS request resolution and donor export to CSV.

8. **🗄️ Local Database and SQL Export**:
   - **JSON store (`database/db_store.json`)**: Persistent local data managed by the Java server.
   - **Client data layer (`js/db.js`)**: API access, browser cache, and `.sql` export.
   - **SQLite reference schema (`database/schema.sql`)**: Documentation for a possible future SQL migration; the current server does not connect to SQL.
   - **Embedded Java server (`BloodBankServer.java`)**: REST API and local disk storage at `http://localhost:8080`.
   - **In-App Database Console**: Live table inspector (`donors`, `emergency_requests`, `hospitals`, `camps`, `audit_logs`).

---

## 📁 Project Structure

```
d:\cp projects\blood-donor-portal\
├── index.html                 # Main web portal UI
├── BloodBankServer.java       # Embedded Java Database & REST Server
├── run-server.bat             # One-click launcher for backend server & web portal
├── README.md                  # Comprehensive documentation
├── css/
│   └── styles.css             # Glassmorphism, pulse SOS animations, print styles
├── js/
│   ├── app.js                 # Application orchestration & UI controller
│   ├── db.js                  # Database layer (CRUD, SQL dump, audit logging)
│   ├── data.js                # Initial seed data for hospitals, donors, and requests
│   └── compatibility.js       # Compatibility matrix & medical eligibility rules
└── database/
    ├── schema.sql             # Full relational SQL DDL schema & sample inserts
    └── db_store.json          # Local persistent backend store (created on first run if missing)
```

---

## 🚀 How to Run

### Option 1: Run with Java Database Server (Recommended)
Double-click `run-server.bat` or run the following in PowerShell / Command Prompt:
```cmd
cd "d:\cp projects\blood-donor-portal"
.\run-server.bat
```
This compiles `BloodBankServer.java` using Java 17 or newer, hosts the REST API and local JSON database at `http://localhost:8080`, and automatically opens your browser. If `database/db_store.json` is missing, the server creates an empty local store and never overwrites an existing database.

### Option 2: Run Directly in Any Browser (Zero Setup)
Opening `index.html` directly provides the browser's cached/demo view, but server-backed registration, login, stock updates, requests, and camp bookings require Option 1.

---

## 🗄️ Database Tables Overview

| Table Name | Description | Key Fields |
|---|---|---|
| `hospitals` | Registered hospitals & blood banks | `id`, `name`, `type`, `city`, `phone`, `emergency_contact`, `lat`, `lng` |
| `blood_inventory` | Real-time stock per hospital | `hospital_id`, `blood_group`, `whole_blood`, `prbc`, `platelets`, `plasma` |
| `donors` | Voluntary blood donors | `id`, `full_name`, `blood_group`, `city`, `phone`, `age`, `weight`, `last_donated`, `badge` |
| `emergency_requests` | Urgent SOS blood needs | `id`, `patient_name`, `blood_group`, `units_needed`, `urgency`, `hospital_name`, `status` |
| `donation_camps` | Community donation drives | `id`, `title`, `organizer`, `camp_date`, `venue`, `slots_available`, `slots_booked` |
| `audit_logs` | Audit trail of updates & transactions | `id`, `action`, `details`, `timestamp` |

---

## 🛡️ License
Designed for humanitarian, life-saving emergency blood availability.
