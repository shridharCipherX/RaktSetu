-- =====================================================================
-- RaktSetu: Blood Donor and Emergency Availability Portal
-- SQLite reference schema. The live application stores JSON and does not execute this file.
-- =====================================================================

-- 1. HOSPITALS & BLOOD CENTERS
CREATE TABLE IF NOT EXISTS hospitals (
    id VARCHAR(32) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    type VARCHAR(64) DEFAULT 'General Hospital',
    city VARCHAR(100) NOT NULL,
    address TEXT NOT NULL,
    phone VARCHAR(32) NOT NULL,
    emergency_contact VARCHAR(32) NOT NULL,
    lat DECIMAL(9,6) NOT NULL,
    lng DECIMAL(9,6) NOT NULL,
    timing VARCHAR(64) DEFAULT '24x7 Open',
    license_no VARCHAR(64) UNIQUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_hospitals_city ON hospitals(city);

-- 2. BLOOD INVENTORY (REAL-TIME STOCK)
CREATE TABLE IF NOT EXISTS blood_inventory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hospital_id VARCHAR(32) NOT NULL,
    blood_group VARCHAR(5) NOT NULL, -- 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'
    whole_blood INTEGER DEFAULT 0 CHECK (whole_blood >= 0),
    prbc INTEGER DEFAULT 0 CHECK (prbc >= 0),              -- Packed Red Blood Cells
    platelets INTEGER DEFAULT 0 CHECK (platelets >= 0),        -- Platelet Concentrates
    plasma INTEGER DEFAULT 0 CHECK (plasma >= 0),            -- Fresh Frozen Plasma (FFP)
    last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id) REFERENCES hospitals(id) ON DELETE CASCADE,
    UNIQUE (hospital_id, blood_group)
);

CREATE INDEX IF NOT EXISTS idx_inventory_group ON blood_inventory(blood_group);

-- 3. VOLUNTARY BLOOD DONORS
CREATE TABLE IF NOT EXISTS donors (
    id VARCHAR(32) PRIMARY KEY,
    full_name VARCHAR(255) NOT NULL,
    blood_group VARCHAR(5) NOT NULL,
    city VARCHAR(100) NOT NULL,
    phone VARCHAR(32) NOT NULL,
    email VARCHAR(255),
    age INTEGER CHECK (age BETWEEN 18 AND 65),
    gender VARCHAR(16),
    weight DECIMAL(5,2) CHECK (weight >= 50),
    last_donated DATE,
    donation_count INTEGER DEFAULT 0,
    badge VARCHAR(64) DEFAULT 'First-Time Champion',
    status VARCHAR(32) DEFAULT 'Pending Review',
    ready_for_emergency_call BOOLEAN NOT NULL DEFAULT FALSE,
    public_listing_consent BOOLEAN NOT NULL DEFAULT FALSE,
    medical_review_status VARCHAR(32) NOT NULL DEFAULT 'Pending',
    verified BOOLEAN NOT NULL DEFAULT FALSE,
    reviewed_by VARCHAR(32),
    reviewed_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_donors_group ON donors(blood_group);
CREATE INDEX IF NOT EXISTS idx_donors_city ON donors(city);
CREATE INDEX IF NOT EXISTS idx_donors_status ON donors(status);

-- 4. EMERGENCY SOS BLOOD REQUESTS
CREATE TABLE IF NOT EXISTS emergency_requests (
    id VARCHAR(32) PRIMARY KEY,
    hospital_id VARCHAR(32),
    patient_name VARCHAR(255) NOT NULL,
    patient_age INTEGER CHECK (patient_age BETWEEN 1 AND 120),
    blood_group VARCHAR(5) NOT NULL,
    component VARCHAR(64) NOT NULL,
    units_needed INTEGER NOT NULL CHECK (units_needed > 0),
    units_fulfilled INTEGER NOT NULL DEFAULT 0 CHECK (units_fulfilled >= 0 AND units_fulfilled <= units_needed),
    urgency VARCHAR(32) NOT NULL, -- 'Critical', 'Urgent', 'Normal'
    hospital_name VARCHAR(255) NOT NULL,
    hospital_city VARCHAR(100) NOT NULL,
    contact_person VARCHAR(255) NOT NULL,
    contact_phone VARCHAR(32) NOT NULL,
    case_details TEXT,
    status VARCHAR(32) DEFAULT 'Active', -- 'Active', 'Fulfilled', 'Cancelled'
    verified BOOLEAN NOT NULL DEFAULT FALSE,
    requester_public_consent BOOLEAN NOT NULL DEFAULT FALSE,
    verified_by VARCHAR(64),
    verified_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_requests_urgency ON emergency_requests(urgency);
CREATE INDEX IF NOT EXISTS idx_requests_status ON emergency_requests(status);
CREATE INDEX IF NOT EXISTS idx_requests_group ON emergency_requests(blood_group);

-- 5. DONATION DRIVES & MOBILE CAMPS
CREATE TABLE IF NOT EXISTS donation_camps (
    id VARCHAR(32) PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    organizer VARCHAR(255) NOT NULL,
    camp_date DATE NOT NULL,
    timing VARCHAR(64) NOT NULL,
    venue TEXT NOT NULL,
    city VARCHAR(100) NOT NULL,
    slots_available INTEGER DEFAULT 100,
    slots_booked INTEGER DEFAULT 0,
    perks TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 6. CAMP APPOINTMENTS / RESERVATIONS
CREATE TABLE IF NOT EXISTS camp_bookings (
    id VARCHAR(32) PRIMARY KEY,
    camp_id VARCHAR(32) NOT NULL,
    donor_name VARCHAR(100) NOT NULL,
    donor_phone VARCHAR(32) NOT NULL,
    normalized_phone VARCHAR(15) NOT NULL,
    booked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (camp_id) REFERENCES donation_camps(id),
    UNIQUE (camp_id, normalized_phone)
);

-- 7. USER ACCOUNTS (password_hash uses the PBKDF2 format stored by the Java server)
CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(32) PRIMARY KEY,
    username VARCHAR(100) NOT NULL UNIQUE,
    email VARCHAR(255) UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    salt VARCHAR(128) NOT NULL,
    role VARCHAR(32) NOT NULL CHECK (role IN ('admin', 'hospital_staff', 'donor')),
    full_name VARCHAR(255) NOT NULL,
    hospital_id VARCHAR(32),
    donor_id VARCHAR(32),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 8. DONOR SELF-SERVICE REQUESTS
CREATE TABLE IF NOT EXISTS donor_data_requests (
    id VARCHAR(32) PRIMARY KEY,
    donor_id VARCHAR(32) NOT NULL,
    request_type VARCHAR(32) NOT NULL,
    details TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'Pending review',
    submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    resolved_by VARCHAR(64),
    resolved_at TIMESTAMP
);

-- 9. AUDIT & ACTIVITY LOGS
CREATE TABLE IF NOT EXISTS audit_logs (
    id VARCHAR(32) PRIMARY KEY,
    action VARCHAR(64) NOT NULL,
    details TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- =====================================================================
-- SEED DATA INSERTS
-- =====================================================================

INSERT OR REPLACE INTO hospitals (id, name, type, city, address, phone, emergency_contact, lat, lng, timing, license_no) VALUES
('hosp-1', 'City Apex Multi-Specialty Hospital & Blood Bank', 'Government Super-Specialty', 'Metro City', 'Plot 42, Health City Avenue, Central Zone', '+91 98765 43210', '011-23456789', 28.6139, 77.2090, '24x7 Open', 'BB-LIC-88421'),
('hosp-2', 'LifeCare Rotary Regional Blood Center', 'Rotary Charitable Trust', 'Metro City', '7th Sector, Rotary Complex, West Ring Road', '+91 98220 11223', '011-27891234', 28.6328, 77.2197, '24x7 Open', 'BB-LIC-90112'),
('hosp-3', 'Grace Memorial Medical Institute & Trauma Center', 'Private Medical College', 'Metro City', 'Outer Bypass, Institutional Area, South Ext.', '+91 97654 32109', '011-29988776', 28.5355, 77.2410, '24x7 Open', 'BB-LIC-77401'),
('hosp-4', 'Sanjeevani Red Cross Blood Bank & Lab', 'Red Cross Society', 'Green Valley', 'Near Civil Lines, Old Court Road', '+91 99887 76655', '0124-4567890', 28.4595, 77.0266, '8:00 AM - 10:00 PM', 'BB-LIC-65431');

INSERT OR REPLACE INTO donors (id, full_name, blood_group, city, phone, email, age, gender, weight, last_donated, donation_count, badge, status, ready_for_emergency_call, public_listing_consent, verified) VALUES
('DNR-801', 'Rahul Sharma', 'O-', 'Metro City', '+91 98111 22334', 'rahul.sharma@example.com', 29, 'Male', 72.0, '2026-07-15', 6, 'Gold Hero', 'Pending Review', 1, 0, 0),
('DNR-802', 'Priya Iyer', 'B+', 'Metro City', '+91 98222 33445', 'priya.iyer@example.com', 26, 'Female', 58.0, '2026-05-10', 4, 'Silver Lifesaver', 'Pending Review', 1, 0, 0),
('DNR-803', 'Ananya Deshmukh', 'A-', 'Metro City', '+91 98333 44556', 'ananya.d@example.com', 31, 'Female', 62.0, '2026-10-25', 9, 'Legendary Donor', 'Pending Review', 0, 0, 0),
('DNR-804', 'Vikram Singh Chauhan', 'AB+', 'Green Valley', '+91 98444 55667', 'vikram.singh@example.com', 35, 'Male', 80.0, '2026-03-20', 12, 'Legendary Donor', 'Pending Review', 1, 0, 0),
('DNR-805', 'Dr. Sameer Siddiqui', 'O+', 'Metro City', '+91 98555 66778', 'dr.sameer@example.com', 41, 'Male', 76.0, '2026-08-01', 15, 'Legendary Donor', 'Pending Review', 1, 0, 0),
('DNR-806', 'Meera Nambiar', 'B-', 'Metro City', '+91 98666 77889', 'meera.n@example.com', 24, 'Female', 55.0, '2026-06-12', 3, 'Bronze Donor', 'Pending Review', 1, 0, 0);

INSERT OR REPLACE INTO emergency_requests (id, patient_name, patient_age, blood_group, component, units_needed, units_fulfilled, urgency, hospital_id, hospital_name, hospital_city, contact_person, contact_phone, case_details, status, verified) VALUES
('REQ-101', 'Kavita Verma', 34, 'O-', 'Packed Red Cells (PRBC)', 3, 1, 'Critical', 'hosp-3', 'Grace Memorial Trauma Center', 'Metro City', 'Dr. Ramesh (Attending Physician)', '+91 98765 00112', 'Emergency postpartum hemorrhage in ICU. O- negative blood urgently required.', 'Active', 0),
('REQ-102', 'Aarav Malhotra', 12, 'B-', 'Platelets (Single Donor/Random)', 2, 0, 'Critical', 'hosp-1', 'City Apex Multi-Specialty Hospital', 'Metro City', 'Sunita Malhotra (Mother)', '+91 98112 33445', 'Dengue with severe thrombocytopenia. Platelet count dropped to 14,000.', 'Active', 0),
('REQ-103', 'Mohd. Tariq', 48, 'AB-', 'Whole Blood', 2, 1, 'Urgent', 'hosp-2', 'LifeCare Rotary Regional Blood Center', 'Metro City', 'Hamid Tariq (Brother)', '+91 98451 99881', 'Scheduled cardiac bypass surgery scheduled for tomorrow morning.', 'Active', 0);

INSERT OR REPLACE INTO donation_camps (id, title, organizer, camp_date, timing, venue, city, slots_available, slots_booked, perks) VALUES
('CAMP-501', 'Mega Red Ribbon Blood Drive 2026', 'Lions Club & Rotary International', '2026-11-28', '9:00 AM - 5:00 PM', 'City Central Town Hall, Gandhi Memorial Square', 'Metro City', 120, 74, 'Health checkup, Donor badge, Certificate & Nutrition Hamper'),
('CAMP-502', 'Youth Pulse Campus Blood Donation Drive', 'National Youth Council & Red Cross', '2026-12-05', '10:00 AM - 4:00 PM', 'Techno University Main Auditorium, Academic Block A', 'Metro City', 200, 138, 'Thalassemia screening, Refreshment kit, Digital Certificate'),
('CAMP-503', 'Community Life-Saver Mobile Van Camp', 'Sanjeevani Health Trust', '2026-12-12', '8:30 AM - 2:30 PM', 'Green Valley Community Park, Club House', 'Green Valley', 80, 45, 'Complete Hemogram test, Free Refreshment, Lifesaver Card');
