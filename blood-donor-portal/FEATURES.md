# 🩸 RaktSetu — Comprehensive Feature Specification

## 1. Core Modules & User Capabilities

### 🚨 Module 1: Emergency SOS Blood Request Broadcast
- **Instant Patient SOS Dispatch**: Submit urgent blood requirements with patient age, required units, hospital location, and primary contact phone.
- **Urgency Classification**:
  - `Critical` (immediate transfusion required, e.g. severe trauma, ICU hemorrhages).
  - `Urgent` (scheduled within 6-12 hours).
  - `Normal` (standard voluntary reserve).
- **Live Visual Ticker**: High-visibility sticky alert banner at the top of the portal updating every 30 seconds with open critical requests.
- **Direct Donor Response**: Donors can click "I Can Donate" on any active request, displaying patient contact details and immediate hospital coordination steps.
- **Request Resolution Lifecycle**: Healthcare providers can mark requests as `Fulfilled` or `Cancelled` once units are delivered, archiving them with an audit timestamp.

---

### 🏥 Module 2: Hospital & Blood Bank Inventory Management
- **Real-Time Stock Grid**: Multi-facility matrix tracking units across all 8 blood groups (`A+`, `A-`, `B+`, `B-`, `AB+`, `AB-`, `O+`, `O-`).
- **Four-Component Separation**:
  1. Whole Blood
  2. Packed Red Blood Cells (PRBC)
  3. Single Donor / Random Donor Platelets (RDP/SDP)
  4. Fresh Frozen Plasma (FFP)
- **Stock Threshold Badges**:
  - `Critical Shortage` (0–2 units): Red pulse alert.
  - `Low Stock` (3–5 units): Amber warning.
  - `Sufficient Stock` (>5 units): Emerald badge.
- **Live Inventory Editor**: Authorized hospital staff can increase or decrease stock levels with instant server persistence.

---

### 🧬 Module 3: Biological Compatibility Engine
- **Universal Matching Matrix**: Comprehensive medical compatibility rules detailing exact donor-to-recipient relationships.
- **Universal Donor / Recipient Highlighting**: Instant visual clarification of `O-` (Universal Red Cell Donor) and `AB+` (Universal Plasma Recipient).
- **Interactive Compatibility Explorer**: Select any blood group to visually see which groups can safely donate to that patient and which groups that patient can receive from.

---

### 🪪 Module 4: Voluntary Donor Registry & Eligibility Screener
- **Automated Medical Screener**:
  - Minimum Age: 18 years; Maximum Age: 65 years (supports date of birth or direct age).
  - Minimum Body Weight: 50 kg.
  - Cooldown Verification: Strict 90-day cooldown enforcement for whole blood donations; rejects future dates.
  - Health Declarations: Fever-free verification, absence of recent surgery, piercing, or tattoos within 6 months.
- **Dynamic Digital Donor Pass**:
  - Generated immediately upon successful registration.
  - Includes unique Donor ID (`DNR-XXX`), Blood Group, City, and Milestone Lifesaver Badge.
  - Integrated dynamic QR Code encoding verifiable identity payload for blood drive admission.

---

### 🗺️ Module 5: Interactive Center Locator & Geo-Mapping
- **OpenStreetMap & Leaflet Integration**:
  - Real-time interactive map with custom color-coded map pins for all registered blood centers.
  - Popup info cards with hospital name, 24x7 helpline phone, and direct "View Inventory" link.
  - "Fly To" interactive view from the stock table directly focuses on the selected facility's geographical coordinates.

---

### 📅 Module 6: Mobile Blood Donation Camps & Drives
- **Upcoming Drive Directory**: Displays upcoming community donation camps, organizing bodies (Rotary, Red Cross, Lions Club), and venues.
- **Real-Time Slot Reservation**: Donors can reserve a voluntary time slot; system increments booked slots and persists reservations to the database.

---

### 🔐 Module 7: Role-Based Authentication & Security
- **Multi-Role Authentication**:
  - Secure login for Donors, Hospital Staff, and Administrators.
  - Cryptographically hashed passwords (SHA-256 with unique per-user salts).
  - Secure token-based session management.
- **Protected Administrative Panel**: Prevents unauthorized inventory manipulation by requiring verified hospital staff or admin authentication.
- **Audit Trail**: Every stock change, SOS resolution, and donor registration is stamped with an action log and timestamp.
