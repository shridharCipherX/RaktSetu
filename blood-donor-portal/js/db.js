/**
 * Blood Donor & Emergency Availability Portal - Database & API Layer (db.js)
 * Connects directly to Java backend (BloodBankServer) at /api/*
 * Handles Data Persistence, Authentication Sessions, and ACID-like Fallback
 */

const BloodPortalDB = {
  dbName: 'RaktSetuBloodBankDB',
  tokenKey: 'RaktSetu_AuthToken',
  userKey: 'RaktSetu_AuthUser',
  version: 3,
  backendUrl: (typeof window !== 'undefined' && window.location.origin.startsWith('http')) 
    ? `${window.location.origin}/api` 
    : 'http://localhost:8080/api',

  cachedData: null,
  isBackendConnected: false,
  lastError: null,
  currentUser: null,
  authToken: null,

  // Build headers with optional Bearer token
  getAuthHeaders(extra = {}) {
    const headers = { ...extra };
    if (this.authToken) {
      headers['Authorization'] = `Bearer ${this.authToken}`;
    }
    return headers;
  },

  // Check backend server health
  async checkBackendOnline() {
    try {
      const res = await fetch(`${this.backendUrl}/health`, { 
        method: 'GET', 
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(3000) 
      });
      if (res.ok) {
        this.isBackendConnected = true;
        this.lastError = null;
        return true;
      }
      this.isBackendConnected = false;
      this.lastError = `Server responded with status ${res.status}`;
      return false;
    } catch (e) {
      this.isBackendConnected = false;
      this.lastError = `Cannot connect to server at ${this.backendUrl}. (${e.message})`;
      return false;
    }
  },

  // Privacy-safe aggregate database stats
  async fetchStats() {
    const res = await fetch(`${this.backendUrl}/stats`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) {
      throw new Error(`Stats request failed (HTTP ${res.status})`);
    }
    return await res.json();
  },

  // Initialize and load database and user session
  async init() {
    this.loadLocalSession();
    if (this.authToken) {
      await this.verifySession().catch(() => {});
    }
    const dbResult = await this.loadFromBackend();
    return dbResult;
  },

  // Load session from localStorage
  loadLocalSession() {
    try {
      const token = localStorage.getItem(this.tokenKey) || null;
      if (token && token.startsWith('tok_offline_')) {
        this.saveLocalSession(null, null);
        return;
      }
      this.authToken = token;
      const rawUser = localStorage.getItem(this.userKey);
      this.currentUser = rawUser ? JSON.parse(rawUser) : null;
    } catch (e) {
      this.authToken = null;
      this.currentUser = null;
    }
  },

  // Save session to localStorage
  saveLocalSession(token, user) {
    this.authToken = token;
    this.currentUser = user;
    try {
      if (token) localStorage.setItem(this.tokenKey, token);
      else localStorage.removeItem(this.tokenKey);

      if (user) localStorage.setItem(this.userKey, JSON.stringify(user));
      else localStorage.removeItem(this.userKey);
    } catch (e) {}
  },

  // =========================================================================
  // AUTHENTICATION API
  // =========================================================================
  async login(username, password) {
    const res = await fetch(`${this.backendUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
      signal: AbortSignal.timeout(6000)
    });

    let data = {};
    try {
      data = await res.json();
    } catch (e) {}
    if (!res.ok) {
      throw new Error(data.error || `Login failed (HTTP ${res.status})`);
    }

    this.saveLocalSession(data.token, data.user);
    this.logAudit('AUTH_LOGIN', `User ${data.user.username} logged in as ${data.user.role}`);
    return { success: true, user: data.user, token: data.token };
  },

  async register(userObj) {
    try {
      const res = await fetch(`${this.backendUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(userObj),
        signal: AbortSignal.timeout(6000)
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Registration failed (HTTP ${res.status})`);
      }

      this.saveLocalSession(data.token, data.user);
      this.logAudit('AUTH_REGISTER', `New user registered: ${data.user.username} (${data.user.role})`);
      return { success: true, user: data.user, token: data.token };
    } catch (err) {
      throw err;
    }
  },

  async verifySession() {
    if (!this.authToken) return null;
    try {
      const res = await fetch(`${this.backendUrl}/auth/me`, {
        method: 'GET',
        headers: { 
          'Accept': 'application/json',
          'Authorization': `Bearer ${this.authToken}` 
        },
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) {
        const data = await res.json();
        if (data.authenticated && data.user) {
          this.currentUser = data.user;
          localStorage.setItem(this.userKey, JSON.stringify(data.user));
          return data.user;
        }
      }
      // If server explicitly invalidated token
      if (res.status === 401) {
        this.saveLocalSession(null, null);
      }
    } catch (e) {}
    return this.currentUser;
  },

  async logout() {
    if (this.authToken) {
      try {
        await fetch(`${this.backendUrl}/auth/logout`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${this.authToken}` },
          signal: AbortSignal.timeout(3000)
        });
      } catch (e) {}
    }
    const loggedOutUser = this.currentUser ? this.currentUser.username : 'User';
    this.saveLocalSession(null, null);
    this.logAudit('AUTH_LOGOUT', `User ${loggedOutUser} logged out`);
    return true;
  },

  // =========================================================================
  // DATABASE SYNCHRONIZATION
  // =========================================================================

  // Load database from backend's db_store.json
  async loadFromBackend() {
    try {
      const res = await fetch(`${this.backendUrl}/db`, {
        method: 'GET',
        headers: this.getAuthHeaders({ 'Accept': 'application/json' }),
        signal: AbortSignal.timeout(5000)
      });

      if (!res.ok) {
        throw new Error(`Server returned HTTP ${res.status} (${res.statusText})`);
      }

      const data = await res.json();
      if (!data || !data.hospitals || !data.donors) {
        throw new Error("Server database payload is incomplete or missing collections.");
      }

      this.cachedData = data;
      this.isBackendConnected = true;
      this.lastError = null;

      // Backup in localStorage
      try {
        localStorage.setItem(this.dbName, JSON.stringify(data));
      } catch (err) {}

      console.log("[BloodPortalDB] Successfully loaded database from server store:", {
        hospitals: data.hospitals.length,
        donorsVisible: data.donors.length,
        emergencyRequests: (data.emergencyRequests || []).length,
        camps: (data.camps || []).length
      });

      return { success: true, data };
    } catch (err) {
      this.isBackendConnected = false;
      this.lastError = err.message;
      console.warn("[BloodPortalDB] Backend load failed, using local cache:", err.message);

      const local = localStorage.getItem(this.dbName);
      if (local) {
        try {
          this.cachedData = JSON.parse(local);
        } catch (e) {
          this.cachedData = (typeof INITIAL_DATA !== 'undefined') ? JSON.parse(JSON.stringify(INITIAL_DATA)) : null;
        }
      } else if (typeof INITIAL_DATA !== 'undefined') {
        this.cachedData = JSON.parse(JSON.stringify(INITIAL_DATA));
      }

      return { success: false, error: err.message, data: this.cachedData };
    }
  },

  // Full database overwrite sync (Admin only)
  async syncToBackend() {
    if (!this.cachedData) {
      throw new Error("No database state available to save.");
    }

    try {
      const payload = JSON.stringify(this.cachedData);
      const res = await fetch(`${this.backendUrl}/db`, {
        method: 'POST',
        headers: this.getAuthHeaders({
          'Content-Type': 'application/json; charset=utf-8',
          'Accept': 'application/json'
        }),
        body: payload,
        signal: AbortSignal.timeout(10000)
      });

      if (!res.ok) {
        let errMessage = `HTTP ${res.status} ${res.statusText}`;
        try {
          const errJson = await res.json();
          if (errJson.error) errMessage = errJson.error;
        } catch (e) {}
        throw new Error(`Backend save failed: ${errMessage}`);
      }

      this.isBackendConnected = true;
      this.lastError = null;

      try {
        localStorage.setItem(this.dbName, payload);
      } catch (e) {}

      return { success: true };
    } catch (err) {
      this.isBackendConnected = false;
      this.lastError = err.message;
      console.error("[BloodPortalDB] Failed to sync to server:", err);
      throw err;
    }
  },

  getAll() {
    if (!this.cachedData) {
      const local = localStorage.getItem(this.dbName);
      if (local) {
        try {
          this.cachedData = JSON.parse(local);
        } catch (e) {
          this.cachedData = (typeof INITIAL_DATA !== 'undefined') ? JSON.parse(JSON.stringify(INITIAL_DATA)) : {};
        }
      } else if (typeof INITIAL_DATA !== 'undefined') {
        this.cachedData = JSON.parse(JSON.stringify(INITIAL_DATA));
      }
    }
    return this.cachedData || {};
  },

  async parseJsonResponse(res, defaultErr) {
    let data = {};
    try {
      data = await res.json();
    } catch (e) {}
    if (!res.ok) {
      throw new Error(data.error || `${defaultErr} (HTTP ${res.status})`);
    }
    return data;
  },

  // =========================================================================
  // EMERGENCY REQUESTS
  // =========================================================================
  getRequests() {
    return this.getAll().emergencyRequests || [];
  },

  async addRequest(req) {
    const db = this.getAll();
    if (!db.emergencyRequests) db.emergencyRequests = [];

    const newReq = {
      id: 'REQ-' + (Date.now().toString().slice(-4)),
      status: 'Active',
      verified: false,
      unitsFulfilled: 0,
      createdAt: new Date().toISOString(),
      ...req
    };

    try {
      const res = await fetch(`${this.backendUrl}/requests`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(newReq),
        signal: AbortSignal.timeout(6000)
      });
      const json = await this.parseJsonResponse(res, 'Failed to save emergency request');
      const savedReq = json.request || { ...newReq, id: json.id || newReq.id };
      db.emergencyRequests.unshift(savedReq);
      localStorage.setItem(this.dbName, JSON.stringify(db));
      this.logAudit('INSERT_REQUEST', `Broadcast SOS request ${savedReq.id} for ${savedReq.bloodGroup} at ${savedReq.hospitalName}`);
      return savedReq;
    } catch (err) {
      throw new Error(`Server failed to save emergency request: ${err.message}`);
    }
  },

  async pledgeToRequest(id, pledgeUnits = 1) {
    const db = this.getAll();
    const req = db.emergencyRequests.find(r => r.id === id);
    if (!req) throw new Error(`Request ${id} not found.`);

    try {
      const res = await fetch(`${this.backendUrl}/requests/resolve`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ requestId: id, action: 'pledge', pledgeUnits }),
        signal: AbortSignal.timeout(6000)
      });
      const json = await this.parseJsonResponse(res, 'Failed to record donation pledge');
      if (json.request) {
        Object.assign(req, json.request);
      } else {
        req.unitsFulfilled = Math.min(req.unitsNeeded || 1, (req.unitsFulfilled || 0) + pledgeUnits);
      }
      localStorage.setItem(this.dbName, JSON.stringify(db));
      this.logAudit('PLEDGE_REQUEST', `Pledged ${pledgeUnits} unit(s) for request ${id}`);
      return req;
    } catch (err) {
      throw new Error(`Server failed to record pledge: ${err.message}`);
    }
  },

  async verifyRequest(id, verified = true) {
    const db = this.getAll();
    const req = (db.emergencyRequests || []).find(item => item.id === id);
    if (!req) throw new Error(`Request ${id} not found.`);
    const res = await fetch(`${this.backendUrl}/requests/resolve`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ requestId: id, action: 'verify', verified }),
      signal: AbortSignal.timeout(6000)
    });
    const json = await this.parseJsonResponse(res, 'Failed to verify request');
    if (json.request) Object.assign(req, json.request);
    localStorage.setItem(this.dbName, JSON.stringify(db));
    this.logAudit('VERIFY_REQUEST', `Verification recorded for request ${id}`);
    return req;
  },

  async updateRequestStatus(id, status, unitsFulfilled) {
    const db = this.getAll();
    const req = db.emergencyRequests.find(r => r.id === id);
    if (!req) throw new Error(`Request ${id} not found.`);

    const oldStatus = req.status;
    const oldUnits = req.unitsFulfilled;

    req.status = status;
    if (typeof unitsFulfilled === 'number') {
      req.unitsFulfilled = unitsFulfilled;
    } else if (status === 'Fulfilled') {
      req.unitsFulfilled = req.unitsNeeded;
    }

    try {
      const res = await fetch(`${this.backendUrl}/requests/resolve`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ requestId: id, status, unitsFulfilled: req.unitsFulfilled }),
        signal: AbortSignal.timeout(6000)
      });
      const json = await this.parseJsonResponse(res, 'Failed to update request status');
      if (json.request) {
        Object.assign(req, json.request);
      }
      localStorage.setItem(this.dbName, JSON.stringify(db));
      this.logAudit('UPDATE_REQUEST', `Updated request ${id} status to ${status}`);
      return req;
    } catch (err) {
      req.status = oldStatus;
      req.unitsFulfilled = oldUnits;
      throw new Error(`Server failed to update request: ${err.message}`);
    }
  },

  // =========================================================================
  // VOLUNTARY DONORS
  // =========================================================================
  getDonors() {
    return this.getAll().donors || [];
  },

  async addDonor(donor) {
    const db = this.getAll();
    if (!db.donors) db.donors = [];

    const newDonor = {
      id: 'DNR-' + Math.floor(100 + Math.random() * 900),
      donationCount: (typeof donor.donationCount === 'number') ? donor.donationCount : (donor.lastDonated ? 1 : 0),
      badge: donor.badge || (donor.lastDonated ? 'Active Lifesaver' : 'First-Time Champion'),
      registeredAt: new Date().toISOString(),
      ...donor,
      status: 'Pending Review',
      verified: false,
      medicalReviewStatus: 'Pending'
    };

    try {
      const res = await fetch(`${this.backendUrl}/donors`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(newDonor),
        signal: AbortSignal.timeout(6000)
      });
      const json = await this.parseJsonResponse(res, 'Failed to register donor');
      const savedDonor = json.donor || { ...newDonor, id: json.id || newDonor.id };
      db.donors.unshift(savedDonor);
      localStorage.setItem(this.dbName, JSON.stringify(db));
      this.logAudit('INSERT_DONOR', `Registered donor ${savedDonor.id} (${savedDonor.bloodGroup})`);
      return savedDonor;
    } catch (err) {
      throw new Error(`Server failed to save donor registration: ${err.message}`);
    }
  },

  getDonorDataRequests() {
    return this.getAll().donorDataRequests || [];
  },

  async resolveDonorDataRequest(requestId, resolution) {
    const res = await fetch(`${this.backendUrl}/donors/manage/resolve`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ requestId, resolution }),
      signal: AbortSignal.timeout(6000)
    });
    const json = await this.parseJsonResponse(res, 'Could not resolve donor request');
    const db = this.getAll();
    if (!Array.isArray(db.donorDataRequests)) db.donorDataRequests = [];
    const index = db.donorDataRequests.findIndex(request => request.id === requestId);
    if (index !== -1 && json.request) db.donorDataRequests[index] = json.request;
    try {
      localStorage.setItem(this.dbName, JSON.stringify(db));
    } catch (e) {}
    this.logAudit('DONOR_DATA_REQUEST_RESOLVED', `${requestId} marked ${resolution}`);
    return json.request;
  },

  async manageDonorData({ donorId, phone, requestType, details }) {
    const db = this.getAll();
    if (!Array.isArray(db.donors)) db.donors = [];
    if (!Array.isArray(db.donorDataRequests)) db.donorDataRequests = [];

    const res = await fetch(`${this.backendUrl}/donors/manage`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ donorId, phone, requestType, details }),
      signal: AbortSignal.timeout(6000)
    });
    const json = await this.parseJsonResponse(res, 'Could not submit donor update request');

    if (json.donor) {
      const idx = db.donors.findIndex(item => item.id === json.donor.id);
      if (idx !== -1) {
        db.donors[idx] = { ...db.donors[idx], ...json.donor };
      } else if (json.donor.publicListingConsent === true) {
        db.donors.unshift(json.donor);
      }
      if (json.donor.publicListingConsent !== true && requestType === 'removal') {
        db.donors = db.donors.map(d => d.id === json.donor.id ? { ...d, publicListingConsent: false } : d);
      }
    }
    if (json.request) {
      db.donorDataRequests.unshift(json.request);
    }
    try {
      localStorage.setItem(this.dbName, JSON.stringify(db));
    } catch (e) {}
    this.logAudit('DONOR_DATA_REQUEST', `${requestType} request for donor ${donorId}`);
    return json;
  },

  async persistDonorChanges(action, details) {
    try {
      await this.syncToBackend();
    } catch (err) {
      try {
        localStorage.setItem(this.dbName, JSON.stringify(this.getAll()));
        this.isBackendConnected = false;
        this.lastError = err.message;
      } catch (localErr) {
        throw new Error(`Could not save changes to the server or browser storage: ${localErr.message}`);
      }
    }
    this.logAudit(action, details);
  },

  async submitDonorDataRequest(request) {
    return await this.manageDonorData(request);
  },

  async setDonorMedicalReview(donorId, approved) {
    const db = this.getAll();
    const donor = (db.donors || []).find(item => item.id === donorId);
    if (!donor) throw new Error('Donor record was not found.');
    const previous = { verified: donor.verified, status: donor.status, medicalReviewStatus: donor.medicalReviewStatus };

    const res = await fetch(`${this.backendUrl}/donors/review`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ donorId, approved: Boolean(approved) }),
      signal: AbortSignal.timeout(6000)
    });

    try {
      const json = await this.parseJsonResponse(res, 'Failed to save medical review');
      if (json.donor) {
        Object.assign(donor, json.donor);
      } else {
        donor.verified = Boolean(approved);
        donor.medicalReviewStatus = approved ? 'Approved' : 'Not approved';
        donor.status = approved ? 'Available' : 'Unavailable';
      }
      try {
        localStorage.setItem(this.dbName, JSON.stringify(db));
      } catch (e) {}
      this.logAudit('DONOR_MEDICAL_REVIEW', `${donorId} marked ${donor.medicalReviewStatus}`);
      return donor;
    } catch (err) {
      Object.assign(donor, previous);
      throw err;
    }
  },

  async setDonorAvailability(donorId, status) {
    const db = this.getAll();
    const donor = (db.donors || []).find(item => item.id === donorId);
    if (!donor) throw new Error('Donor record was not found.');
    const previous = donor.status;
    donor.status = status;
    try {
      await this.persistDonorChanges('DONOR_AVAILABILITY', `${donorId} availability set to ${status}`);
      return donor;
    } catch (err) {
      donor.status = previous;
      throw err;
    }
  },

  async setDonorPublicListingConsent(donorId, consent) {
    const db = this.getAll();
    const donor = (db.donors || []).find(item => item.id === donorId);
    if (!donor) throw new Error('Donor record was not found.');
    const previous = donor.publicListingConsent;
    donor.publicListingConsent = Boolean(consent);
    try {
      await this.persistDonorChanges('DONOR_LISTING_CONSENT', `${donorId} public listing consent set to ${Boolean(consent)}`);
      return donor;
    } catch (err) {
      donor.publicListingConsent = previous;
      throw err;
    }
  },

  // =========================================================================
  // HOSPITALS & BLOOD INVENTORY
  // =========================================================================
  getHospitals() {
    return this.getAll().hospitals || [];
  },

  async updateHospitalStock(hospitalId, bloodGroup, componentKey, delta) {
    const db = this.getAll();
    const hosp = db.hospitals.find(h => h.id === hospitalId);
    if (!hosp) throw new Error(`Hospital with ID ${hospitalId} not found.`);

    if (!hosp.stock[bloodGroup]) {
      hosp.stock[bloodGroup] = { wholeBlood: 0, prbc: 0, platelets: 0, plasma: 0 };
    }

    const currentVal = hosp.stock[bloodGroup][componentKey] || 0;
    const newVal = Math.max(0, currentVal + delta);
    hosp.stock[bloodGroup][componentKey] = newVal;

    try {
      const res = await fetch(`${this.backendUrl}/hospitals/stock`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ hospitalId, bloodGroup, component: componentKey, delta }),
        signal: AbortSignal.timeout(6000)
      });
      const json = await this.parseJsonResponse(res, 'Failed to update hospital stock');
      if (typeof json.newUnits === 'number') {
        hosp.stock[bloodGroup][componentKey] = json.newUnits;
      }
      localStorage.setItem(this.dbName, JSON.stringify(db));
      this.logAudit('UPDATE_STOCK', `Updated ${hosp.name}: ${bloodGroup} ${componentKey} set to ${hosp.stock[bloodGroup][componentKey]}`);
      return hosp;
    } catch (err) {
      hosp.stock[bloodGroup][componentKey] = currentVal;
      throw new Error(`Server failed to update hospital stock: ${err.message}`);
    }
  },

  // =========================================================================
  // DONATION CAMPS
  // =========================================================================
  getCamps() {
    return this.getAll().camps || [];
  },

  async bookCampSlot(campId, donorName, donorPhone) {
    const db = this.getAll();
    const camp = db.camps.find(c => c.id === campId);
    if (!camp) throw new Error(`Camp ${campId} not found.`);
    if (!donorName?.trim() || !donorPhone?.trim()) {
      throw new Error('Name and phone number are required.');
    }

    try {
      const res = await fetch(`${this.backendUrl}/camps/book`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ campId, donorName: donorName.trim(), donorPhone: donorPhone.trim() }),
        signal: AbortSignal.timeout(6000)
      });
      const json = await this.parseJsonResponse(res, 'Failed to save camp reservation');
      if (typeof json.slotsBooked === 'number') {
        camp.slotsBooked = json.slotsBooked;
      }
      localStorage.setItem(this.dbName, JSON.stringify(db));
      this.logAudit('BOOK_CAMP_SLOT', `Slot reserved for camp ${camp.id}`);
      return true;
    } catch (err) {
      throw new Error(`Server failed to save camp reservation: ${err.message}`);
    }
  },

  // =========================================================================
  // AUDIT LOGS
  // =========================================================================
  getAuditLogs() {
    const raw = localStorage.getItem('RaktSetu_AuditLogs');
    return raw ? JSON.parse(raw) : [];
  },

  logAudit(action, details) {
    const logs = this.getAuditLogs();
    const userStr = this.currentUser ? `${this.currentUser.username} (${this.currentUser.role})` : 'System / Guest';
    logs.unshift({
      id: 'LOG-' + Date.now().toString().slice(-6),
      action,
      details,
      user: userStr,
      timestamp: new Date().toISOString()
    });
    if (logs.length > 100) logs.pop();
    localStorage.setItem('RaktSetu_AuditLogs', JSON.stringify(logs));
  },

  // SQL Dump Generator
  generateSQLDump() {
    const db = this.getAll();
    const sqlText = value => value === null || value === undefined
      ? 'NULL'
      : `'${String(value).replace(/'/g, "''")}'`;
    const sqlNumber = value => {
      if (value === null || value === undefined || value === '') return 'NULL';
      const number = Number(value);
      return Number.isFinite(number) ? String(number) : 'NULL';
    };
    const sqlInteger = value => {
      const number = Number(value);
      return Number.isSafeInteger(number) ? String(number) : '0';
    };
    let sql = `-- ========================================================\n`;
    sql += `-- RaktSetu Blood Donor & Emergency Availability Database Dump\n`;
    sql += `-- Generated on: ${new Date().toISOString()}\n`;
    sql += `-- SQLite 3 format. User credentials and camp reservation contact details are not exported.\n`;
    sql += `-- ========================================================\n\n`;

    sql += `CREATE TABLE IF NOT EXISTS hospitals (\n`;
    sql += `  id VARCHAR(32) PRIMARY KEY,\n`;
    sql += `  name VARCHAR(255) NOT NULL,\n`;
    sql += `  type VARCHAR(64),\n`;
    sql += `  city VARCHAR(100) NOT NULL,\n`;
    sql += `  address TEXT,\n`;
    sql += `  phone VARCHAR(32),\n`;
    sql += `  emergency_contact VARCHAR(32),\n`;
    sql += `  lat DECIMAL(9,6),\n`;
    sql += `  lng DECIMAL(9,6),\n`;
    sql += `  timing VARCHAR(64),\n`;
    sql += `  license_no VARCHAR(64)\n`;
    sql += `);\n\n`;

    sql += `CREATE TABLE IF NOT EXISTS blood_inventory (\n`;
    sql += `  id INTEGER PRIMARY KEY AUTOINCREMENT,\n`;
    sql += `  hospital_id VARCHAR(32) REFERENCES hospitals(id),\n`;
    sql += `  blood_group VARCHAR(5) NOT NULL,\n`;
    sql += `  whole_blood INTEGER DEFAULT 0,\n`;
    sql += `  prbc INTEGER DEFAULT 0,\n`;
    sql += `  platelets INTEGER DEFAULT 0,\n`;
    sql += `  plasma INTEGER DEFAULT 0,\n`;
    sql += `  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP\n`;
    sql += `);\n\n`;

    sql += `CREATE TABLE IF NOT EXISTS donors (\n`;
    sql += `  id VARCHAR(32) PRIMARY KEY,\n`;
    sql += `  full_name VARCHAR(255) NOT NULL,\n`;
    sql += `  blood_group VARCHAR(5) NOT NULL,\n`;
    sql += `  city VARCHAR(100) NOT NULL,\n`;
    sql += `  phone VARCHAR(32) NOT NULL,\n`;
    sql += `  email VARCHAR(255),\n`;
    sql += `  age INTEGER,\n`;
    sql += `  gender VARCHAR(16),\n`;
    sql += `  weight DECIMAL(5,2) CHECK (weight IS NULL OR weight >= 50),\n`;
    sql += `  last_donated DATE,\n`;
    sql += `  donation_count INTEGER DEFAULT 0,\n`;
    sql += `  badge VARCHAR(64),\n`;
    sql += `  status VARCHAR(32) DEFAULT 'Pending Review',\n`;
    sql += `  ready_for_emergency_call INTEGER NOT NULL DEFAULT 0,\n`;
    sql += `  public_listing_consent INTEGER NOT NULL DEFAULT 0,\n`;
    sql += `  medical_review_status VARCHAR(32) NOT NULL DEFAULT 'Pending',\n`;
    sql += `  verified INTEGER NOT NULL DEFAULT 0\n`;
    sql += `);\n\n`;

    sql += `CREATE TABLE IF NOT EXISTS emergency_requests (\n`;
    sql += `  id VARCHAR(32) PRIMARY KEY,\n`;
    sql += `  patient_name VARCHAR(255) NOT NULL,\n`;
    sql += `  patient_age INTEGER,\n`;
    sql += `  blood_group VARCHAR(5) NOT NULL,\n`;
    sql += `  component VARCHAR(64) NOT NULL,\n`;
    sql += `  units_needed INTEGER NOT NULL,\n`;
    sql += `  units_fulfilled INTEGER DEFAULT 0,\n`;
    sql += `  urgency VARCHAR(32) NOT NULL,\n`;
    sql += `  hospital_id VARCHAR(32),\n`;
    sql += `  hospital_name VARCHAR(255) NOT NULL,\n`;
    sql += `  hospital_city VARCHAR(100) NOT NULL,\n`;
    sql += `  contact_person VARCHAR(255),\n`;
    sql += `  contact_phone VARCHAR(32),\n`;
    sql += `  case_details TEXT,\n`;
    sql += `  status VARCHAR(32) DEFAULT 'Active',\n`;
    sql += `  verified INTEGER NOT NULL DEFAULT 0,\n`;
    sql += `  requester_public_consent INTEGER NOT NULL DEFAULT 0,\n`;
    sql += `  created_at TIMESTAMP\n`;
    sql += `);\n\n`;

    sql += `CREATE TABLE IF NOT EXISTS donation_camps (\n`;
    sql += `  id VARCHAR(32) PRIMARY KEY, title VARCHAR(255), organizer VARCHAR(255), camp_date DATE,\n`;
    sql += `  timing VARCHAR(64), venue TEXT, city VARCHAR(100), slots_available INTEGER DEFAULT 0,\n`;
    sql += `  slots_booked INTEGER DEFAULT 0, perks TEXT\n`;
    sql += `);\n\n`;
    sql += `-- Camp reservation names and phone numbers are omitted from this export.\n\n`;

    if (db.hospitals) {
      db.hospitals.forEach(h => {
        sql += `INSERT INTO hospitals (id, name, type, city, address, phone, emergency_contact, lat, lng, timing, license_no) VALUES `;
        sql += `(${sqlText(h.id)}, ${sqlText(h.name)}, ${sqlText(h.type)}, ${sqlText(h.city)}, ${sqlText(h.address)}, ${sqlText(h.phone)}, ${sqlText(h.emergencyContact)}, ${sqlNumber(h.lat)}, ${sqlNumber(h.lng)}, ${sqlText(h.timing)}, ${sqlText(h.licenseNo)});\n`;

        if (h.stock) {
          Object.entries(h.stock).forEach(([bg, stock]) => {
            sql += `INSERT INTO blood_inventory (hospital_id, blood_group, whole_blood, prbc, platelets, plasma) VALUES `;
            sql += `(${sqlText(h.id)}, ${sqlText(bg)}, ${sqlInteger(stock.wholeBlood)}, ${sqlInteger(stock.prbc)}, ${sqlInteger(stock.platelets)}, ${sqlInteger(stock.plasma)});\n`;
          });
        }
      });
    }

    if (db.donors) {
      sql += `\n`;
      db.donors.forEach(d => {
        sql += `INSERT INTO donors (id, full_name, blood_group, city, phone, email, age, gender, weight, last_donated, donation_count, badge, status, ready_for_emergency_call, public_listing_consent, medical_review_status, verified) VALUES `;
        sql += `(${sqlText(d.id)}, ${sqlText(d.fullName)}, ${sqlText(d.bloodGroup)}, ${sqlText(d.city)}, ${sqlText(d.phone)}, ${sqlText(d.email)}, ${sqlNumber(d.age)}, ${sqlText(d.gender)}, ${sqlNumber(d.weight)}, ${sqlText(d.lastDonated)}, ${sqlInteger(d.donationCount)}, ${sqlText(d.badge)}, ${sqlText(d.status)}, ${d.readyForEmergencyCall === true ? 1 : 0}, ${d.publicListingConsent === true ? 1 : 0}, ${sqlText(d.medicalReviewStatus)}, ${d.verified === true ? 1 : 0});\n`;
      });
    }

    if (db.emergencyRequests) {
      sql += `\n`;
      db.emergencyRequests.forEach(r => {
        sql += `INSERT INTO emergency_requests (id, patient_name, patient_age, blood_group, component, units_needed, units_fulfilled, urgency, hospital_id, hospital_name, hospital_city, contact_person, contact_phone, case_details, status, verified, requester_public_consent, created_at) VALUES `;
        sql += `(${sqlText(r.id)}, ${sqlText(r.patientName)}, ${sqlNumber(r.patientAge)}, ${sqlText(r.bloodGroup)}, ${sqlText(r.component)}, ${sqlInteger(r.unitsNeeded)}, ${sqlInteger(r.unitsFulfilled)}, ${sqlText(r.urgency)}, ${sqlText(r.hospitalId)}, ${sqlText(r.hospitalName)}, ${sqlText(r.hospitalCity)}, ${sqlText(r.contactPerson)}, ${sqlText(r.contactPhone)}, ${sqlText(r.caseDetails)}, ${sqlText(r.status)}, ${r.verified === true ? 1 : 0}, ${r.requesterPublicConsent === true ? 1 : 0}, ${sqlText(r.createdAt)});\n`;
      });
    }

    if (db.camps) {
      db.camps.forEach(camp => {
        sql += `INSERT INTO donation_camps (id, title, organizer, camp_date, timing, venue, city, slots_available, slots_booked, perks) VALUES `;
        sql += `(${sqlText(camp.id)}, ${sqlText(camp.title)}, ${sqlText(camp.organizer)}, ${sqlText(camp.date)}, ${sqlText(camp.timing)}, ${sqlText(camp.venue)}, ${sqlText(camp.city)}, ${sqlInteger(camp.slotsAvailable)}, ${sqlInteger(camp.slotsBooked)}, ${sqlText(camp.perks)});\n`;
      });
    }

    return sql;
  },

  async resetToDefaults() {
    if (typeof INITIAL_DATA !== 'undefined') {
      this.cachedData = JSON.parse(JSON.stringify(INITIAL_DATA));
      await this.syncToBackend();
    }
    localStorage.removeItem('RaktSetu_AuditLogs');
    this.logAudit('RESET_DATABASE', 'Database reset to default seed records');
  }
};
