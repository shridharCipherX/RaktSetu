# 🧪 RaktSetu — Testing Strategy & Verification Procedures

## 1. Testing Scope & Methodology
To guarantee 100% operational reliability for life-saving emergency blood scenarios, the testing strategy spans:

1. **Unit & Logic Testing**: Compatibility matrix correctness, cooldown algorithms, date/age screener boundaries.
2. **REST API Endpoint Testing**: HTTP status codes, payload validations, error responses, JSON schema compliance.
3. **Authentication & Session Verification**: Registration, credential verification, token lifecycle, role isolation.
4. **Data Persistence & Restart Survivability**: Verifying disk writes to `db_store.json` survive hard server restarts.
5. **UI & Cross-Device Responsiveness**: Modals, forms, QR code generation, interactive map navigation on desktop and mobile viewports.

---

## 2. Test Plan & Matrix

| Test Suite | Target Component | Success Criteria |
|:---|:---|:---|
| **TS-01** | `/api/health` | Returns HTTP 200 with status `UP`, DB connected, and non-zero size. |
| **TS-02** | `/api/auth/login` | Valid credentials return token and user object; invalid credentials return 401. |
| **TS-03** | `/api/donors` (POST) | Saves new donor record with unique ID; verifies donor appears in `GET /api/db`. |
| **TS-04** | Medical Screener | Age < 18 or > 65 rejected; Weight < 50 kg rejected; Cooldown < 90 days rejected; Valid passes. |
| **TS-05** | `/api/requests` (POST) | New SOS request broadcasts immediately, appears in live ticker and map. |
| **TS-06** | `/api/hospitals/stock` | Blood component delta correctly updates inventory without affecting other groups. |
| **TS-07** | Server Restart | Server killed and restarted; newly registered donors and modified stocks persist 100%. |
| **TS-08** | Static File Delivery | Serves `index.html`, `css/styles.css`, `js/*.js` with exact MIME types and no traversal leaks. |
