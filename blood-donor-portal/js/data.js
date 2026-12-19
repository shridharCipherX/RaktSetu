// Initial Seed Data for Blood Donor & Emergency Availability Portal (LifePulse / RaktSetu)

const INITIAL_DATA = {
  bloodGroups: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'],
  components: ['Whole Blood', 'Packed Red Cells (PRBC)', 'Platelets (Single Donor/Random)', 'Fresh Frozen Plasma (FFP)'],

  // Compatibility matrix for Red Blood Cells
  compatibility: {
    'A+': { canReceiveFrom: ['A+', 'A-', 'O+', 'O-'], canDonateTo: ['A+', 'AB+'] },
    'A-': { canReceiveFrom: ['A-', 'O-'], canDonateTo: ['A+', 'A-', 'AB+', 'AB-'] },
    'B+': { canReceiveFrom: ['B+', 'B-', 'O+', 'O-'], canDonateTo: ['B+', 'AB+'] },
    'B-': { canReceiveFrom: ['B-', 'O-'], canDonateTo: ['B+', 'B-', 'AB+', 'AB-'] },
    'AB+': { canReceiveFrom: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'], canDonateTo: ['AB+'] }, // Universal Recipient
    'AB-': { canReceiveFrom: ['A-', 'B-', 'AB-', 'O-'], canDonateTo: ['AB+', 'AB-'] },
    'O+': { canReceiveFrom: ['O+', 'O-'], canDonateTo: ['O+', 'A+', 'B+', 'AB+'] },
    'O-': { canReceiveFrom: ['O-'], canDonateTo: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] } // Universal Donor
  },

  // Seed Hospitals & Blood Banks
  hospitals: [
    {
      id: 'hosp-1',
      name: 'City Apex Multi-Specialty Hospital & Blood Bank',
      type: 'Government Super-Specialty',
      city: 'Metro City',
      address: 'Plot 42, Health City Avenue, Central Zone',
      phone: '+91 98765 43210',
      emergencyContact: '011-23456789',
      lat: 28.6139,
      lng: 77.2090,
      timing: '24x7 Open',
      licenseNo: 'BB-LIC-88421',
      stock: {
        'A+': { wholeBlood: 14, prbc: 9, platelets: 6, plasma: 12 },
        'A-': { wholeBlood: 3, prbc: 2, platelets: 1, plasma: 4 },
        'B+': { wholeBlood: 18, prbc: 11, platelets: 8, plasma: 15 },
        'B-': { wholeBlood: 2, prbc: 1, platelets: 0, plasma: 2 },
        'AB+': { wholeBlood: 8, prbc: 5, platelets: 4, plasma: 7 },
        'AB-': { wholeBlood: 1, prbc: 1, platelets: 0, plasma: 1 },
        'O+': { wholeBlood: 22, prbc: 15, platelets: 9, plasma: 20 },
        'O-': { wholeBlood: 2, prbc: 1, platelets: 1, plasma: 3 }
      }
    },
    {
      id: 'hosp-2',
      name: 'LifeCare Rotary Regional Blood Center',
      type: 'Rotary Charitable Trust',
      city: 'Metro City',
      address: '7th Sector, Rotary Complex, West Ring Road',
      phone: '+91 98220 11223',
      emergencyContact: '011-27891234',
      lat: 28.6328,
      lng: 77.2197,
      timing: '24x7 Open',
      licenseNo: 'BB-LIC-90112',
      stock: {
        'A+': { wholeBlood: 8, prbc: 6, platelets: 3, plasma: 7 },
        'A-': { wholeBlood: 1, prbc: 0, platelets: 0, plasma: 1 },
        'B+': { wholeBlood: 12, prbc: 8, platelets: 5, plasma: 9 },
        'B-': { wholeBlood: 0, prbc: 0, platelets: 0, plasma: 1 },
        'AB+': { wholeBlood: 6, prbc: 4, platelets: 2, plasma: 5 },
        'AB-': { wholeBlood: 0, prbc: 0, platelets: 0, plasma: 0 },
        'O+': { wholeBlood: 16, prbc: 10, platelets: 6, plasma: 14 },
        'O-': { wholeBlood: 1, prbc: 1, platelets: 0, plasma: 1 }
      }
    },
    {
      id: 'hosp-3',
      name: 'Grace Memorial Medical Institute & Trauma Center',
      type: 'Private Medical College',
      city: 'Metro City',
      address: 'Outer Bypass, Institutional Area, South Ext.',
      phone: '+91 97654 32109',
      emergencyContact: '011-29988776',
      lat: 28.5355,
      lng: 77.2410,
      timing: '24x7 Open',
      licenseNo: 'BB-LIC-77401',
      stock: {
        'A+': { wholeBlood: 20, prbc: 14, platelets: 8, plasma: 18 },
        'A-': { wholeBlood: 5, prbc: 3, platelets: 2, plasma: 4 },
        'B+': { wholeBlood: 25, prbc: 17, platelets: 10, plasma: 22 },
        'B-': { wholeBlood: 4, prbc: 2, platelets: 1, plasma: 3 },
        'AB+': { wholeBlood: 10, prbc: 7, platelets: 5, plasma: 9 },
        'AB-': { wholeBlood: 2, prbc: 1, platelets: 1, plasma: 2 },
        'O+': { wholeBlood: 30, prbc: 21, platelets: 12, plasma: 25 },
        'O-': { wholeBlood: 4, prbc: 2, platelets: 2, plasma: 5 }
      }
    },
    {
      id: 'hosp-4',
      name: 'Sanjeevani Red Cross Blood Bank & Lab',
      type: 'Red Cross Society',
      city: 'Green Valley',
      address: 'Near Civil Lines, Old Court Road',
      phone: '+91 99887 76655',
      emergencyContact: '0124-4567890',
      lat: 28.4595,
      lng: 77.0266,
      timing: '8:00 AM - 10:00 PM',
      licenseNo: 'BB-LIC-65431',
      stock: {
        'A+': { wholeBlood: 7, prbc: 4, platelets: 2, plasma: 6 },
        'A-': { wholeBlood: 0, prbc: 0, platelets: 0, plasma: 1 },
        'B+': { wholeBlood: 9, prbc: 5, platelets: 3, plasma: 8 },
        'B-': { wholeBlood: 1, prbc: 1, platelets: 0, plasma: 1 },
        'AB+': { wholeBlood: 3, prbc: 2, platelets: 1, plasma: 3 },
        'AB-': { wholeBlood: 0, prbc: 0, platelets: 0, plasma: 0 },
        'O+': { wholeBlood: 11, prbc: 7, platelets: 4, plasma: 10 },
        'O-': { wholeBlood: 0, prbc: 0, platelets: 0, plasma: 0 }
      }
    }
  ],

  // Seed Emergency Requests
  emergencyRequests: [
    {
      id: 'REQ-101',
      patientName: 'Kavita Verma',
      patientAge: 34,
      bloodGroup: 'O-',
      component: 'Packed Red Cells (PRBC)',
      unitsNeeded: 3,
      unitsFulfilled: 1,
      urgency: 'Critical', // Critical (< 1 hr), Urgent (< 6 hrs), Normal
      hospitalName: 'Grace Memorial Trauma Center',
      hospitalCity: 'Metro City',
      contactPerson: 'Dr. Ramesh (Attending Physician)',
      contactPhone: '+91 98765 00112',
      caseDetails: 'Emergency postpartum hemorrhage in ICU. O- negative blood urgently required.',
      createdAt: new Date(Date.now() - 42 * 60 * 1000).toISOString(), // 42 mins ago
      status: 'Active',
      verified: true
    },
    {
      id: 'REQ-102',
      patientName: 'Aarav Malhotra',
      patientAge: 12,
      bloodGroup: 'B-',
      component: 'Platelets (Single Donor/Random)',
      unitsNeeded: 2,
      unitsFulfilled: 0,
      urgency: 'Critical',
      hospitalName: 'City Apex Multi-Specialty Hospital',
      hospitalCity: 'Metro City',
      contactPerson: 'Sunita Malhotra (Mother)',
      contactPhone: '+91 98112 33445',
      caseDetails: 'Dengue with severe thrombocytopenia. Platelet count dropped to 14,000.',
      createdAt: new Date(Date.now() - 75 * 60 * 1000).toISOString(),
      status: 'Active',
      verified: true
    },
    {
      id: 'REQ-103',
      patientName: 'Mohd. Tariq',
      patientAge: 48,
      bloodGroup: 'AB-',
      component: 'Whole Blood',
      unitsNeeded: 2,
      unitsFulfilled: 1,
      urgency: 'Urgent',
      hospitalName: 'LifeCare Rotary Regional Blood Center',
      hospitalCity: 'Metro City',
      contactPerson: 'Hamid Tariq (Brother)',
      contactPhone: '+91 98451 99881',
      caseDetails: 'Scheduled cardiac bypass surgery scheduled for tomorrow morning.',
      createdAt: new Date(Date.now() - 180 * 60 * 1000).toISOString(),
      status: 'Active',
      verified: true
    },
    {
      id: 'REQ-104',
      patientName: 'Sneha Patel',
      patientAge: 27,
      bloodGroup: 'A+',
      component: 'Whole Blood',
      unitsNeeded: 1,
      unitsFulfilled: 1,
      urgency: 'Normal',
      hospitalName: 'Sanjeevani Red Cross Blood Bank',
      hospitalCity: 'Green Valley',
      contactPerson: 'Vikram Patel',
      contactPhone: '+91 97110 55667',
      caseDetails: 'Orthopedic reconstruction after road mishap.',
      createdAt: new Date(Date.now() - 360 * 60 * 1000).toISOString(),
      status: 'Fulfilled',
      verified: true
    }
  ],

  // Registered Voluntary Donors
  donors: [
    {
      id: 'DNR-801',
      fullName: 'Rahul Sharma',
      bloodGroup: 'O-',
      city: 'Metro City',
      phone: '+91 98111 22334',
      email: 'rahul.sharma@example.com',
      age: 29,
      gender: 'Male',
      weight: 72,
      lastDonated: '2026-07-15', // eligible now (>90 days)
      donationCount: 6,
      badge: 'Gold Hero',
      status: 'Available', // Available, In Cooldown, Busy
      verified: true,
      readyForEmergencyCall: true
    },
    {
      id: 'DNR-802',
      fullName: 'Priya Iyer',
      bloodGroup: 'B+',
      city: 'Metro City',
      phone: '+91 98222 33445',
      email: 'priya.iyer@example.com',
      age: 26,
      gender: 'Female',
      weight: 58,
      lastDonated: '2026-05-10',
      donationCount: 4,
      badge: 'Silver Lifesaver',
      status: 'Available',
      verified: true,
      readyForEmergencyCall: true
    },
    {
      id: 'DNR-803',
      fullName: 'Ananya Deshmukh',
      bloodGroup: 'A-',
      city: 'Metro City',
      phone: '+91 98333 44556',
      email: 'ananya.d@example.com',
      age: 31,
      gender: 'Female',
      weight: 62,
      lastDonated: '2026-10-25', // within 90 days - Cooldown!
      donationCount: 9,
      badge: 'Legendary Donor',
      status: 'In Cooldown',
      verified: true,
      readyForEmergencyCall: false
    },
    {
      id: 'DNR-804',
      fullName: 'Vikram Singh Chauhan',
      bloodGroup: 'AB+',
      city: 'Green Valley',
      phone: '+91 98444 55667',
      email: 'vikram.singh@example.com',
      age: 35,
      gender: 'Male',
      weight: 80,
      lastDonated: '2026-03-20',
      donationCount: 12,
      badge: 'Legendary Donor',
      status: 'Available',
      verified: true,
      readyForEmergencyCall: true
    },
    {
      id: 'DNR-805',
      fullName: 'Dr. Sameer Siddiqui',
      bloodGroup: 'O+',
      city: 'Metro City',
      phone: '+91 98555 66778',
      email: 'dr.sameer@example.com',
      age: 41,
      gender: 'Male',
      weight: 76,
      lastDonated: '2026-08-01',
      donationCount: 15,
      badge: 'Legendary Donor',
      status: 'Available',
      verified: true,
      readyForEmergencyCall: true
    },
    {
      id: 'DNR-806',
      fullName: 'Meera Nambiar',
      bloodGroup: 'B-',
      city: 'Metro City',
      phone: '+91 98666 77889',
      email: 'meera.n@example.com',
      age: 24,
      gender: 'Female',
      weight: 55,
      lastDonated: '2026-06-12',
      donationCount: 3,
      badge: 'Bronze Donor',
      status: 'Available',
      verified: true,
      readyForEmergencyCall: true
    }
  ],

  // Upcoming Donation Drives & Mobile Camps
  camps: [
    {
      id: 'CAMP-501',
      title: 'Mega Red Ribbon Blood Drive 2026',
      organizer: 'Lions Club & Rotary International',
      date: '2026-11-28',
      timing: '9:00 AM - 5:00 PM',
      venue: 'City Central Town Hall, Gandhi Memorial Square',
      city: 'Metro City',
      slotsAvailable: 120,
      slotsBooked: 74,
      perks: 'Health checkup, Donor badge, Certificate & Nutrition Hamper'
    },
    {
      id: 'CAMP-502',
      title: 'Youth Pulse Campus Blood Donation Drive',
      organizer: 'National Youth Council & Red Cross',
      date: '2026-12-05',
      timing: '10:00 AM - 4:00 PM',
      venue: 'Techno University Main Auditorium, Academic Block A',
      city: 'Metro City',
      slotsAvailable: 200,
      slotsBooked: 138,
      perks: 'Thalassemia screening, Refreshment kit, Digital Certificate'
    },
    {
      id: 'CAMP-503',
      title: 'Community Life-Saver Mobile Van Camp',
      organizer: 'Sanjeevani Health Trust',
      date: '2026-12-12',
      timing: '8:30 AM - 2:30 PM',
      venue: 'Green Valley Community Park, Club House',
      city: 'Green Valley',
      slotsAvailable: 80,
      slotsBooked: 45,
      perks: 'Complete Hemogram test, Free Refreshment, Lifesaver Card'
    }
  ]
};
