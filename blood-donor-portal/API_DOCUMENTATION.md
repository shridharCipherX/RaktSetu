# 🌐 RaktSetu — REST API Documentation

Base URL: `http://localhost:8080/api`

JSON endpoints use `Content-Type: application/json`. CORS is limited to the local portal origins; the server listens on `127.0.0.1` only.

---

## 1. System & Health Endpoints

### `GET /api/health`
Checks server status, uptime, and database storage availability.
- **Response `200 OK`**:
```json
{
  "status": "UP",
  "database": "Connected",
  "storage": "Local JSON Persistence",
  "dbFileExists": true,
  "dbSizeBytes": 11426,
  "timestamp": "2026-11-22T13:58:41.276Z"
}
```

### `GET /api/schema`
Returns the relational SQL DDL schema (`schema.sql`).
- **Response `200 OK`**: `text/plain` SQL script.

---

## 2. Authentication & Session Endpoints

### `POST /api/auth/register`
Creates a public donor account. Administrator and hospital staff accounts are assigned separately.
- **Request Body**:
```json
{
  "username": "donor.arjun",
  "password": "SecurePassword123",
  "role": "donor",
  "fullName": "Arjun Singhal",
  "phone": "+91 98111 22334"
}
```
- **Response `201 Created`**:
```json
{
  "status": "SUCCESS",
  "message": "User registered successfully",
  "user": {
    "id": "USR-948",
    "username": "donor.arjun",
    "role": "donor",
    "fullName": "Arjun Singhal"
  },
  "token": "tok_948fbc28e..."
}
```

### `POST /api/auth/login`
Authenticates a user and issues a bearer session token.
- **Request Body**:
```json
{
  "username": "admin",
  "password": "AdminPassword123"
}
```
- **Response `200 OK`**:
```json
{
  "status": "SUCCESS",
  "message": "Authentication successful",
  "token": "tok_3289ab74e...",
  "user": {
    "id": "USR-ADM-01",
    "username": "admin",
    "role": "admin",
    "fullName": "System Administrator"
  }
}
```

### `GET /api/auth/me`
Retrieves current session user details based on `Authorization: Bearer <token>`.
- **Response `200 OK`**: User profile object.
- **Response `401 Unauthorized`**: If token is invalid or expired.

### `POST /api/auth/logout`
Invalidates active session token.

---

## 3. Database Core Endpoints

### `GET /api/db`
Fetches a privacy-filtered snapshot for portal hydration. Public users see only consented donor listings; private user credentials are never returned. Donor correction/removal requests are returned only to administrators.
- **Response `200 OK`**: Safe database view containing portal data such as hospitals, consent-eligible donors, emergency requests, camps, and blood groups.

### `POST /api/db`
Overwrites the full database store (administrator-only operation).
- **Headers**: `Content-Type: application/json`
- **Body**: Complete valid database JSON object.

---

## 4. Donors Endpoints

### `GET /api/donors`
Retrieves list of all voluntary donors.

### `POST /api/donors`
Registers a new voluntary donor into the database.
- **Request Body**:
```json
{
  "fullName": "Vikram Malhotra",
  "bloodGroup": "O+",
  "phone": "+91 98765 00000",
  "city": "Metro City",
  "age": 28,
  "weight": 70,
  "lastDonated": "2026-06-15",
  "readyForEmergencyCall": true
}
```
- **Response `200 OK`**:
```json
{
  "status": "SUCCESS",
  "message": "Donor registered and persisted to server store",
  "donor": {
    "id": "DNR-482",
    "fullName": "Vikram Malhotra",
    "bloodGroup": "O+",
    "status": "Available",
    "badge": "Active Lifesaver"
  }
}
```

### `POST /api/donors/manage/resolve`
Administrator-only endpoint for marking a donor correction or removal request as completed or rejected. Send a bearer token in the `Authorization` header.
- **Request Body**:
```json
{
  "requestId": "DRQ-example",
  "resolution": "Completed"
}
```
- `resolution` must be `Completed` or `Rejected`. The server records the administrator and review time, and prevents a request from being resolved twice.

---

## 5. Emergency Requests Endpoints

### `GET /api/requests`
Retrieves all emergency SOS blood requests.

### `POST /api/requests`
Broadcasts a new emergency blood demand.
- **Request Body**:
```json
{
  "patientName": "Aarav Malhotra",
  "patientAge": 12,
  "bloodGroup": "B-",
  "component": "Platelets",
  "unitsNeeded": 2,
  "urgency": "Critical",
  "hospitalName": "City Apex Multi-Specialty Hospital",
  "hospitalCity": "Metro City",
  "contactPerson": "Sunita Malhotra",
  "contactPhone": "+91 98112 33445",
  "caseDetails": "Severe Dengue with Thrombocytopenia"
}
```

### `POST /api/requests/resolve`
Updates status of an emergency request (`Fulfilled` or `Cancelled`).
- **Request Body**:
```json
{
  "requestId": "REQ-102",
  "status": "Fulfilled",
  "unitsFulfilled": 2
}
```

---

## 6. Hospital Stock & Camps Endpoints

### `POST /api/hospitals/stock`
Adjusts blood component units for a hospital (requires staff or admin role).
- **Request Body**:
```json
{
  "hospitalId": "hosp-1",
  "bloodGroup": "O-",
  "component": "prbc",
  "delta": 2
}
```

### `POST /api/camps/book`
Reserves a voluntary appointment slot for an upcoming blood camp.
- **Request Body**:
```json
{
  "campId": "CAMP-501",
  "donorName": "Arjun Singhal",
  "donorPhone": "+91 98111 22334",
  "bloodGroup": "O-"
}
```
