// Blood Compatibility Rules, Eligibility Verification & Utilities

const BloodCompatibility = {
  // Blood Groups
  groups: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'],

  // Compatibility matrix
  rules: {
    'A+': { canReceiveFrom: ['A+', 'A-', 'O+', 'O-'], canDonateTo: ['A+', 'AB+'] },
    'A-': { canReceiveFrom: ['A-', 'O-'], canDonateTo: ['A+', 'A-', 'AB+', 'AB-'] },
    'B+': { canReceiveFrom: ['B+', 'B-', 'O+', 'O-'], canDonateTo: ['B+', 'AB+'] },
    'B-': { canReceiveFrom: ['B-', 'O-'], canDonateTo: ['B+', 'B-', 'AB+', 'AB-'] },
    'AB+': { canReceiveFrom: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'], canDonateTo: ['AB+'] },
    'AB-': { canReceiveFrom: ['A-', 'B-', 'AB-', 'O-'], canDonateTo: ['AB+', 'AB-'] },
    'O+': { canReceiveFrom: ['O+', 'O-'], canDonateTo: ['O+', 'A+', 'B+', 'AB+'] },
    'O-': { canReceiveFrom: ['O-'], canDonateTo: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] }
  },

  // Check if donor can donate to recipient
  canDonate(donorGroup, recipientGroup) {
    if (!this.rules[recipientGroup]) return false;
    return this.rules[recipientGroup].canReceiveFrom.includes(donorGroup);
  },

  // Get all donors who can donate to a patient
  getCompatibleDonorsFor(recipientGroup) {
    return this.rules[recipientGroup] ? this.rules[recipientGroup].canReceiveFrom : [];
  },

  // Get all recipients a donor can donate to
  getCompatibleRecipientsFor(donorGroup) {
    return this.rules[donorGroup] ? this.rules[donorGroup].canDonateTo : [];
  },

  // Parse YYYY-MM-DD in local timezone to avoid UTC off-by-one shifts
  parseCalendarDate(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') return null;
    const trimmed = dateStr.trim();
    const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
    if (isoMatch) {
      const y = parseInt(isoMatch[1], 10);
      const m = parseInt(isoMatch[2], 10);
      const d = parseInt(isoMatch[3], 10);
      const dt = new Date(y, m - 1, d);
      if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
        return dt;
      }
      return null;
    }
    const parsed = new Date(trimmed);
    return isNaN(parsed.getTime()) ? null : parsed;
  },

  // Donor Eligibility Screener
  checkEligibility({ age, weight, lastDonationDate, hasChronicCondition, recentSurgeryOrTattoo, feelingHealthy }) {
    const reasons = [];

    // Parse age if passed as string, DOB, or birth year
    let numAge = age;
    if (typeof age === 'string') {
      const trimmed = age.trim();
      if (trimmed.includes('-') || trimmed.includes('/')) {
        const dob = this.parseCalendarDate(trimmed);
        if (dob) {
          const today = new Date();
          numAge = today.getFullYear() - dob.getFullYear();
          const m = today.getMonth() - dob.getMonth();
          if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) {
            numAge--;
          }
        }
      } else {
        numAge = parseInt(trimmed, 10);
      }
    }
    if (typeof numAge === 'number' && numAge > 1900 && numAge <= new Date().getFullYear()) {
      numAge = new Date().getFullYear() - numAge;
    }

    // Age Check (18 to 65 years)
    if (isNaN(numAge) || numAge < 18) {
      reasons.push("Must be at least 18 years old to donate blood.");
    } else if (numAge > 65) {
      reasons.push("Upper age limit for voluntary donation is 65 years.");
    }

    // Weight Check (min 50 kg)
    if (isNaN(weight) || weight < 50) {
      reasons.push("Minimum body weight required is 50 kg.");
    }

    // Cooldown check (90 days for whole blood)
    let daysSinceLastDonation = null;
    let daysRemaining = 0;
    if (lastDonationDate && typeof lastDonationDate === 'string' && lastDonationDate.trim() !== '') {
      const lastDate = this.parseCalendarDate(lastDonationDate);
      if (lastDate) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        lastDate.setHours(0, 0, 0, 0);

        if (lastDate > today) {
          reasons.push("Last donation date cannot be in the future.");
        } else {
          const diffMs = today.getTime() - lastDate.getTime();
          daysSinceLastDonation = Math.floor(diffMs / (1000 * 60 * 60 * 24));
          if (daysSinceLastDonation < 90) {
            daysRemaining = 90 - daysSinceLastDonation;
            reasons.push(`Mandatory 90-day cooldown period. Eligible in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'}.`);
          }
        }
      }
    }

    if (hasChronicCondition) {
      reasons.push("Cannot donate with active untreated chronic health conditions.");
    }

    if (recentSurgeryOrTattoo) {
      reasons.push("Need to wait 6 months following major surgery, dental procedure, or tattoo/piercing.");
    }

    if (!feelingHealthy) {
      reasons.push("You must feel healthy and fever-free on the day of donation.");
    }

    return {
      eligible: reasons.length === 0,
      reasons,
      calculatedAge: numAge,
      daysSinceLastDonation,
      daysRemaining
    };
  },

  // Calculate Donor Badge
  getDonorBadge(donationCount) {
    if (donationCount >= 10) return { title: 'Legendary Lifesaver', color: 'from-amber-400 to-yellow-600', icon: 'crown' };
    if (donationCount >= 7) return { title: 'Gold Guardian', color: 'from-yellow-400 to-amber-500', icon: 'medal' };
    if (donationCount >= 4) return { title: 'Silver Hero', color: 'from-slate-300 to-slate-500', icon: 'award' };
    if (donationCount >= 1) return { title: 'Bronze Lifesaver', color: 'from-amber-600 to-amber-800', icon: 'heart' };
    return { title: 'First-Time Champion', color: 'from-rose-400 to-red-500', icon: 'sparkles' };
  },

  // Distance calculation (Haversine formula in KM)
  calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371; // Radius of the Earth in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return (R * c).toFixed(1); // distance in km with 1 decimal
  }
};
