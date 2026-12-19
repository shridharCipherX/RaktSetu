/**
 * RaktSetu: Blood Donor and Emergency Availability Portal
 * Main Application Logic (app.js)
 * Connected directly to Java Backend Server (database/db_store.json)
 */

const PortalApp = {
  db: BloodPortalDB,
  map: null,
  markers: [],
  pendingCampId: null,
  pollingLiveData: false,
  selectedCompatibilityGroup: 'O-',
  currentRequestFilter: 'all',

  // Escape dynamic values before inserting them into HTML templates.
  escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  // Build a safe tel: URI from phone text without allowing scheme or attribute injection.
  safeTelHref(value) {
    const cleaned = String(value ?? '').replace(/[^+\d\s\-()]/g, '').trim();
    return /\d/.test(cleaned) ? `tel:${cleaned}` : '#';
  },

  resolveHospitalIdFromName(name) {
    const normalize = value => String(value ?? '').toLowerCase().replace(/&/g, ' ').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const requested = normalize(name);
    if (!requested) return null;
    const hospitals = this.db.getHospitals();
    const exact = hospitals.filter(hospital => normalize(hospital.name) === requested);
    if (exact.length === 1) return exact[0].id;
    const core = hospitals.filter(hospital => {
      const known = normalize(hospital.name);
      return requested.length >= 8 && (known.startsWith(`${requested} `) || requested.startsWith(`${known} `));
    });
    return exact.length === 0 && core.length === 1 ? core[0].id : null;
  },

  canManageRequest(request) {
    const user = this.db.currentUser;
    if (user?.role === 'admin') return true;
    if (user?.role !== 'hospital_staff' || !user.hospitalId) return false;
    const ownerId = request.hospitalId || this.resolveHospitalIdFromName(request.hospitalName);
    return Boolean(ownerId && ownerId === user.hospitalId);
  },

  async init() {
    this.initEventListeners();

    // Load initial data from backend server
    const loadResult = await this.db.init();

    this.renderAll();
    this.initScrollReveal();
    this.initMap();
    this.updateBackendStatusUI(loadResult);
    this.updateAuthNavUi();

    // Refresh server data every 30 seconds so other open portal tabs see updates.
    setInterval(() => this.refreshLiveData(), 30000);
  },

  async refreshLiveData() {
    if (this.pollingLiveData) return;
    this.pollingLiveData = true;
    try {
      const result = await this.db.loadFromBackend();
      this.updateBackendStatusUI(result);
      if (!result.success) return;
      this.renderTicker();
      this.updateCounters();
      this.renderEmergencyRequests();
      this.renderHospitalStock();
      this.renderDonors();
      this.renderCamps();
      this.renderAdminHospitalSelect();
    } finally {
      this.pollingLiveData = false;
    }
  },

  initEventListeners() {
    // Esc key closes modals
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.closeAllModals();
      }
    });

    // Give every button and button-like control a small, accessible click response.
    // Delegation covers controls rendered later, such as request and donor cards.
    document.addEventListener('click', (event) => {
      const eventTarget = event.target instanceof Element ? event.target : event.target?.parentElement;
      const actionTarget = eventTarget?.closest('[data-portal-action]');
      if (actionTarget) {
        const action = actionTarget.dataset.portalAction;
        const recordId = actionTarget.dataset.recordId;
        if (action === 'book-camp') this.bookCamp(actionTarget.dataset.campId);
        else if (action === 'pledge-request') this.respondToRequest(recordId);
        else if (action === 'verify-request') this.verifyRequest(recordId);
        else if (action === 'resolve-request') this.resolveRequest(recordId);
        else if (action === 'stock-adjust') this.adjustStock(actionTarget.dataset.hospitalId, actionTarget.dataset.bloodGroup, Number(actionTarget.dataset.delta));
        else if (action === 'review-donor') this.recordDonorMedicalReview(recordId, actionTarget.dataset.approved === 'true');
        else if (action === 'resolve-donor-data-request') this.resolveDonorDataRequest(recordId, actionTarget.dataset.resolution);
        else if (action === 'show-donor') this.showDonorCard(recordId);
        else if (action === 'profile-donor-card') {
          this.closeModal('profileModal');
          this.showDonorCard(recordId);
        }
        else if (action === 'fly-to-location') this.flyToLocation(Number(actionTarget.dataset.lat), Number(actionTarget.dataset.lng));
      }
      const control = eventTarget?.closest('button:not(:disabled), [role="button"], a.button, summary, .dashboard-shortcut');
      if (!control) return;

      const rect = control.getBoundingClientRect();
      const x = event.detail === 0 ? rect.width / 2 : event.clientX - rect.left;
      const y = event.detail === 0 ? rect.height / 2 : event.clientY - rect.top;
      control.classList.add('interaction-ripple-host');
      control.style.setProperty('--ripple-x', `${Math.max(0, Math.min(rect.width, x))}px`);
      control.style.setProperty('--ripple-y', `${Math.max(0, Math.min(rect.height, y))}px`);
      control.classList.remove('is-interacting');
      if (control._interactionTimer) window.clearTimeout(control._interactionTimer);
      requestAnimationFrame(() => control.classList.add('is-interacting'));
      control._interactionTimer = window.setTimeout(() => {
        control.classList.remove('is-interacting');
      }, 560);
    });

    // Close the mobile navigation after choosing a destination or action.
    document.querySelectorAll('.mobile-nav-details nav a, .mobile-nav-details nav button').forEach((item) => {
      item.addEventListener('click', () => {
        const menu = item.closest('.mobile-nav-details');
        if (menu) menu.open = false;
      });
    });
  },

  initScrollReveal() {
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const targets = document.querySelectorAll(
      '#dashboard .dashboard-heading, #dashboard .dashboard-stat-card, #dashboard .dashboard-shortcut, ' +
      '#emergency .max-w-7xl > div:first-child, #stocks .max-w-7xl > div:first-child, ' +
      '#compatibility .max-w-7xl > div:first-child, #mapSection .max-w-7xl > div:first-child, ' +
      '#camps .max-w-7xl > div:first-child'
    );
    if (!targets.length) return;

    const observer = new IntersectionObserver((entries, activeObserver) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        activeObserver.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -24px 0px' });

    document.querySelectorAll('#dashboard .dashboard-stat-card').forEach((element, index) => {
      element.style.setProperty('--reveal-delay', `${index * 65}ms`);
    });
    document.querySelectorAll('#dashboard .dashboard-shortcut').forEach((element, index) => {
      element.style.setProperty('--reveal-delay', `${index * 55}ms`);
    });

    targets.forEach((element) => {
      element.classList.add('scroll-reveal');
      observer.observe(element);
    });
  },

  animateMetric(element, value) {
    if (!element) return;
    const target = Math.max(0, Number(value) || 0);
    const previous = Number(element.dataset.metricValue);
    if (Number.isFinite(previous) && previous === target) return;

    if (element._metricFrame) cancelAnimationFrame(element._metricFrame);
    element.dataset.metricValue = String(target);

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      element.textContent = new Intl.NumberFormat().format(target);
      return;
    }

    const startValue = Number.isFinite(previous) ? previous : 0;
    const startedAt = performance.now();
    const duration = 720;
    const formatter = new Intl.NumberFormat();
    const updateFrame = (now) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(startValue + (target - startValue) * eased);
      element.textContent = formatter.format(current);
      if (progress < 1) {
        element._metricFrame = requestAnimationFrame(updateFrame);
      } else {
        element.textContent = formatter.format(target);
        element._metricFrame = null;
      }
    };
    element._metricFrame = requestAnimationFrame(updateFrame);
  },

  updateBackendStatusUI(loadResult) {
    const statusEl = document.getElementById('backendStatusBadge');
    if (!statusEl) return;

    if (this.db.isBackendConnected) {
      statusEl.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse mr-1"></span> Java Server: Connected (Port 8080)`;
      statusEl.className = 'text-[11px] font-bold text-emerald-300 flex items-center bg-emerald-950/70 border border-emerald-500/30 px-2.5 py-0.5 rounded-full';
      statusEl.title = "Connected to Java backend. All updates persist in database/db_store.json";
      statusEl.onclick = null;
    } else {
      const errMsg = loadResult && loadResult.error ? loadResult.error : (this.db.lastError || "Server Offline");
      statusEl.innerHTML = `<span class="w-2 h-2 rounded-full bg-rose-400 mr-1"></span> Server offline · changes won't save`;
      statusEl.className = 'text-[11px] font-bold text-rose-300 flex items-center bg-rose-950/80 border border-rose-500/40 px-2.5 py-0.5 rounded-full cursor-pointer';
      statusEl.title = location.protocol === 'file:'
        ? `Backend unavailable (${errMsg}). Start run-server.bat, then open http://localhost:8080.`
        : `Backend connection error: ${errMsg}. Click to retry.`;
      statusEl.onclick = () => {
        if (location.protocol === 'file:') window.location.href = 'http://localhost:8080';
        else this.retryBackendConnection();
      };
    }
  },

  async retryBackendConnection() {
    const res = await this.db.loadFromBackend();
    this.updateBackendStatusUI(res);
    if (res.success) {
      this.renderAll();
      alert("✅ Successfully connected to Java Backend Server! Live data loaded from database/db_store.json.");
    } else {
      alert(`⚠️ Could not reach Java backend server at ${this.db.backendUrl}.\n\nError: ${res.error}\n\nPlease ensure BloodBankServer is running (run run-server.bat).`);
    }
  },

  updateAuthNavUi() {
    const user = this.db.currentUser;
    const label = document.getElementById('authNavLabel');
    const icon = document.getElementById('authNavIcon');
    if (label) label.textContent = user ? `${user.username} · ${user.role}` : 'Staff / Login';
    if (icon) icon.className = user ? 'fa-solid fa-user-check text-emerald-600' : 'fa-solid fa-user-lock text-brand-600';
  },

  handleAuthNavClick() {
    if (this.db.currentUser) {
      this.openProfileModal();
      return;
    }
    document.getElementById('authModal')?.classList.remove('hidden');
    this.switchAuthTab('login');
  },

  openProfileModal() {
    const user = this.db.currentUser;
    if (!user) {
      document.getElementById('authModal')?.classList.remove('hidden');
      this.switchAuthTab('login');
      return;
    }

    const roleLabels = {
      admin: 'Administrator',
      hospital_staff: 'Hospital Staff',
      donor: 'Voluntary Donor'
    };

    const fullNameEl = document.getElementById('profileFullName');
    const roleBadgeEl = document.getElementById('profileRoleBadge');
    const usernameEl = document.getElementById('profileUsername');
    const userIdEl = document.getElementById('profileUserId');
    const affiliationEl = document.getElementById('profileAffiliation');
    const actionsEl = document.getElementById('profileRoleActions');

    if (fullNameEl) fullNameEl.textContent = user.fullName || user.username;
    if (roleBadgeEl) roleBadgeEl.textContent = roleLabels[user.role] || user.role;
    if (usernameEl) usernameEl.textContent = user.username || '-';
    if (userIdEl) userIdEl.textContent = user.id || '-';
    if (affiliationEl) affiliationEl.textContent = user.hospitalId || user.donorId || 'Network Member';

    if (actionsEl) {
      const buttons = [];
      if (user.role === 'admin' || user.role === 'hospital_staff') {
        buttons.push(`<button onclick="PortalApp.closeModal('profileModal'); PortalApp.openAdminModal();" class="w-full bg-slate-900 hover:bg-slate-800 text-white font-bold py-2.5 px-4 rounded-xl text-xs transition flex items-center justify-center space-x-2"><i class="fa-solid fa-hospital-user text-rose-400"></i><span>Open Hospital &amp; Review Portal</span></button>`);
      }
      if (user.role === 'admin') {
        buttons.push(`<button onclick="PortalApp.closeModal('profileModal'); PortalApp.openDBModal();" class="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 px-4 rounded-xl text-xs transition flex items-center justify-center space-x-2"><i class="fa-solid fa-database"></i><span>Open Database Console</span></button>`);
      }
      if (user.donorId) {
        buttons.push(`<button data-portal-action="profile-donor-card" data-record-id="${this.escapeHtml(user.donorId)}" class="w-full bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 font-bold py-2.5 px-4 rounded-xl text-xs transition flex items-center justify-center space-x-2"><i class="fa-solid fa-id-badge"></i><span>View My Digital Donor Card</span></button>`);
      }
      actionsEl.innerHTML = buttons.join('');
    }

    document.getElementById('profileModal')?.classList.remove('hidden');
  },

  async handleLogout() {
    await this.db.logout();
    const loadResult = await this.db.loadFromBackend();
    this.closeAllModals();
    this.updateAuthNavUi();
    this.updateBackendStatusUI(loadResult);
    this.renderAll();
  },

  switchAuthTab(tab) {
    const register = tab === 'register';
    document.getElementById('loginForm')?.classList.toggle('hidden', register);
    document.getElementById('registerForm')?.classList.toggle('hidden', !register);
    document.getElementById('authTabLogin')?.classList.toggle('bg-white', !register);
    document.getElementById('authTabLogin')?.classList.toggle('text-slate-900', !register);
    document.getElementById('authTabRegister')?.classList.toggle('bg-white', register);
    document.getElementById('authTabRegister')?.classList.toggle('text-slate-900', register);
  },

  async handleLoginSubmit(e) {
    e.preventDefault();
    try {
      await this.db.login(document.getElementById('loginUsername').value.trim(), document.getElementById('loginPassword').value);
      const loadResult = await this.db.loadFromBackend();
      this.updateAuthNavUi();
      this.updateBackendStatusUI(loadResult);
      this.renderAll();
      this.closeModal('authModal');
      alert('Signed in successfully.');
    } catch (err) {
      alert(`Sign in failed: ${err.message}`);
    }
  },

  async handleRegisterSubmit(e) {
    e.preventDefault();
    const donorId = document.getElementById('regUserDonorId')?.value.trim() || '';
    const donorPhone = document.getElementById('regUserDonorPhone')?.value.trim() || '';
    if (Boolean(donorId) !== Boolean(donorPhone)) {
      alert('Enter both the donor ID and registered phone, or leave both empty.');
      return;
    }
    try {
      await this.db.register({
        fullName: document.getElementById('regUserFullName').value.trim(),
        username: document.getElementById('regUserUsername').value.trim(),
        password: document.getElementById('regUserPassword').value,
        role: 'donor',
        donorId,
        donorPhone
      });
      const loadResult = await this.db.loadFromBackend();
      this.updateAuthNavUi();
      this.updateBackendStatusUI(loadResult);
      this.renderAll();
      this.closeModal('authModal');
      alert(donorId ? 'Donor account created and linked to your existing donor record.' : 'Donor account created. You can now sign in to pledge for requests.');
    } catch (err) {
      alert(`Account creation failed: ${err.message}`);
    }
  },

  requireRole(roles, message) {
    if (this.db.currentUser && roles.includes(this.db.currentUser.role)) return true;
    alert(message);
    document.getElementById('authModal')?.classList.remove('hidden');
    this.switchAuthTab('login');
    return false;
  },

  renderAll() {
    this.renderTicker();
    this.updateCounters();
    this.renderEmergencyRequests();
    this.renderHospitalStock();
    this.renderCompatibilityExplorer();
    this.renderDonors();
    this.renderCamps();
    this.renderAdminHospitalSelect();
  },

  // 1. TOP LIVE TICKER
  renderTicker() {
    const requests = this.db.getRequests().filter(r => r.status === 'Active');
    const container = document.getElementById('tickerItemsContainer');
    if (!container) return;

    if (requests.length === 0) {
      container.innerHTML = `<span class="text-slate-500 italic">No critical emergency requests currently active. Network stable.</span>`;
    } else {
      container.innerHTML = requests.map(r => `
        <span class="inline-flex items-center mr-6 text-xs">
          <span class="font-extrabold px-1.5 py-0.5 rounded ${r.urgency === 'Critical' ? 'bg-red-600 text-white animate-pulse' : 'bg-amber-100 text-amber-800'} mr-1.5">
            ${this.escapeHtml((r.urgency || 'Urgent').toUpperCase())}
          </span>
          <b class="text-rose-700">${this.escapeHtml(r.bloodGroup)}</b> (${Math.max(0, (r.unitsNeeded || 1) - (r.unitsFulfilled || 0))} units needed) at 
          <span class="font-semibold text-slate-800 ml-1">${this.escapeHtml(r.hospitalName)}</span>
          <button data-portal-action="pledge-request" data-record-id="${this.escapeHtml(r.id)}" class="ml-2 underline text-brand-600 hover:text-brand-800 font-bold">Donate Now &rarr;</button>
        </span>
      `).join(' &bull; ');
    }

    const counter = document.getElementById('activeRequestsCounter');
    if (counter) {
      const critCount = requests.filter(r => r.urgency === 'Critical').length;
      counter.innerHTML = `<i class="fa-solid fa-triangle-exclamation text-amber-400 mr-1"></i> <b>${critCount}</b> Critical Requests Open`;
    }
  },

  // 2. COUNTERS & STATS
  updateCounters() {
    const hospitals = this.db.getHospitals();
    const donors = this.db.getDonors().filter(d => d.verified === true && d.status === 'Available' && d.publicListingConsent === true);
    let totalUnits = 0;

    hospitals.forEach(h => {
      if (h.stock) {
        Object.values(h.stock).forEach(st => {
          totalUnits += (st.wholeBlood || 0) + (st.prbc || 0) + (st.platelets || 0) + (st.plasma || 0);
        });
      }
    });

    const elUnits = document.getElementById('statUnitsAvailable');
    this.animateMetric(elUnits, totalUnits);

    const elDonors = document.getElementById('statDonorsRegistered');
    this.animateMetric(elDonors, donors.length);

    const elHosp = document.getElementById('statHospitalsConnected');
    this.animateMetric(elHosp, hospitals.length);

    const activeRequests = this.db.getRequests().filter(request => request.status === 'Active').length;
    const elActiveRequests = document.getElementById('statActiveRequests');
    this.animateMetric(elActiveRequests, activeRequests);
  },

  // 3. EMERGENCY REQUESTS
  renderEmergencyRequests() {
    const grid = document.getElementById('emergencyRequestsGrid');
    if (!grid) return;

    let requests = this.db.getRequests();
    if (this.currentRequestFilter !== 'all') {
      requests = requests.filter(r => r.urgency === this.currentRequestFilter || r.status === this.currentRequestFilter);
    }

    if (requests.length === 0) {
      grid.innerHTML = `
        <div class="col-span-full py-12 text-center text-slate-400 bg-slate-50 rounded-3xl border border-dashed border-slate-300">
          <i class="fa-solid fa-heart-circle-check text-4xl text-emerald-400 mb-3"></i>
          <p class="font-bold text-slate-700">No emergency requests in this category.</p>
          <p class="text-xs text-slate-500 mt-1">All current urgent demands have been attended to.</p>
        </div>
      `;
      return;
    }

    grid.innerHTML = requests.map(r => {
      const isCritical = r.urgency === 'Critical';
      const isFulfilled = r.status === 'Fulfilled';
      const urgency = String(r.urgency || 'Urgent');
      const verifyAction = r.verified !== true && this.canManageRequest(r)
        ? `<button data-portal-action="verify-request" data-record-id="${this.escapeHtml(r.id)}" class="border border-emerald-300 text-emerald-800 hover:bg-emerald-50 font-bold py-2.5 px-3 rounded-xl text-xs transition" title="Verify this SOS request">Verify</button>`
        : '';

      return `
        <div class="relative bg-white rounded-3xl p-6 border ${isCritical && !isFulfilled ? 'border-rose-400 shadow-xl shadow-rose-500/10' : 'border-slate-200 shadow-sm'} flex flex-col justify-between transition hover:-translate-y-1">
          
          <!-- Top Badge Bar -->
          <div class="flex items-center justify-between pb-3 mb-3 border-b border-slate-100">
            <span class="inline-flex items-center text-xs font-bold px-2.5 py-1 rounded-full ${
              isFulfilled 
                ? 'bg-emerald-100 text-emerald-800' 
                : isCritical 
                  ? 'bg-red-100 text-red-700 blink-urgent border border-red-300' 
                  : 'bg-amber-100 text-amber-800'
            }">
              <i class="fa-solid ${isFulfilled ? 'fa-check' : 'fa-bell'} mr-1.5"></i>
              ${isFulfilled ? 'FULFILLED' : this.escapeHtml(urgency.toUpperCase()) + ' NEED'}
            </span>

            <span class="text-[11px] text-slate-400 font-medium">
              ${this.timeAgo(r.createdAt)}
            </span>
          </div>

          ${r.verified === true
            ? '<p class="text-[11px] text-emerald-700 font-semibold mb-3"><i class="fa-solid fa-circle-check mr-1"></i>Verified by staff</p>'
            : '<p class="text-[11px] text-amber-700 font-semibold mb-3"><i class="fa-solid fa-clock mr-1"></i>Pending staff verification</p>'}

          <!-- Patient & Hospital Info -->
          <div>
            <div class="flex items-start justify-between">
              <div>
                <h3 class="text-lg font-black text-slate-900">${this.escapeHtml(r.patientName)}</h3>
                <p class="text-xs text-slate-500">${this.escapeHtml(r.patientAge)} yrs &bull; <i class="fa-solid fa-location-dot text-slate-400"></i> ${this.escapeHtml(r.hospitalCity)}</p>
              </div>
              <div class="text-center bg-rose-50 border border-rose-200 rounded-2xl px-3 py-1.5">
                <span class="block text-[10px] uppercase font-bold text-rose-500">Needed</span>
                <span class="text-2xl font-black text-rose-700">${this.escapeHtml(r.bloodGroup)}</span>
              </div>
            </div>

            <!-- Requirement Details -->
            <div class="mt-4 bg-slate-50 rounded-2xl p-3 border border-slate-100 space-y-1 text-xs">
              <div class="flex justify-between">
                <span class="text-slate-500">Component:</span>
                <span class="font-bold text-slate-800">${this.escapeHtml(r.component)}</span>
              </div>
              <div class="flex justify-between">
                <span class="text-slate-500">Required Units:</span>
                <span class="font-bold text-slate-800">${Number(r.unitsNeeded) || 1} Units (${Number(r.unitsFulfilled) || 0} Fulfilled)</span>
              </div>
              <div class="flex justify-between">
                <span class="text-slate-500">Hospital:</span>
                <span class="font-bold text-slate-800 truncate max-w-[180px]" title="${this.escapeHtml(r.hospitalName)}">${this.escapeHtml(r.hospitalName)}</span>
              </div>
            </div>

            ${r.caseDetails ? `<p class="mt-3 text-xs text-slate-600 line-clamp-2 italic bg-amber-50/50 p-2 rounded-xl border border-amber-100/60">"${this.escapeHtml(r.caseDetails)}"</p>` : ''}
          </div>

          <!-- Contact & Actions -->
          <div class="mt-5 pt-4 border-t border-slate-100 flex items-center gap-2">
            <a href="${this.safeTelHref(r.contactPhone)}" class="flex-1 bg-slate-900 hover:bg-slate-800 text-white font-bold py-2.5 px-3 rounded-xl text-xs flex items-center justify-center space-x-1 transition">
              <i class="fa-solid fa-phone text-rose-400"></i>
              <span>Call Attendant</span>
            </a>

            <a href="https://wa.me/?text=${encodeURIComponent('URGENT BLOOD NEED: ' + r.bloodGroup + ' required for ' + r.patientName + ' at ' + r.hospitalName + ', ' + r.hospitalCity + '. Contact: ' + r.contactPhone)}" target="_blank" rel="noopener noreferrer" class="p-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl transition" title="Share on WhatsApp">
              <i class="fa-brands fa-whatsapp text-lg"></i>
            </a>

            ${!isFulfilled ? `
              <button data-portal-action="pledge-request" data-record-id="${this.escapeHtml(r.id)}" class="bg-brand-600 hover:bg-brand-700 text-white font-bold py-2.5 px-3 rounded-xl text-xs transition" title="Pledge donation">
                I Can Donate
              </button>
            ` : ''}
            ${verifyAction}
          </div>

        </div>
      `;
    }).join('');
  },

  filterRequests(type) {
    this.currentRequestFilter = type;
    document.querySelectorAll('.req-tab-btn').forEach(btn => {
      if (btn.dataset.filter === type) {
        btn.className = 'req-tab-btn px-3 py-1.5 rounded-lg bg-white text-slate-900 shadow-sm transition font-bold';
      } else {
        btn.className = 'req-tab-btn px-3 py-1.5 rounded-lg text-slate-600 hover:text-rose-600 transition font-bold';
      }
    });
    this.renderEmergencyRequests();
  },

  // 4. HOSPITAL BLOOD BANK STOCK TRACKER
  renderHospitalStock() {
    const container = document.getElementById('hospitalCardsContainer');
    if (!container) return;

    const query = (document.getElementById('hospitalSearchInput')?.value || '').trim().toLowerCase();
    const cityFilter = document.getElementById('hospitalCityFilter')?.value || 'all';
    const compFilter = document.getElementById('hospitalComponentFilter')?.value || 'wholeBlood';

    let hospitals = this.db.getHospitals();
    if (cityFilter !== 'all') {
      hospitals = hospitals.filter(h => h.city === cityFilter);
    }
    if (query) {
      hospitals = hospitals.filter(h =>
        (h.name || '').toLowerCase().includes(query) ||
        (h.city || '').toLowerCase().includes(query) ||
        (h.type || '').toLowerCase().includes(query) ||
        (h.address || '').toLowerCase().includes(query)
      );
    }

    if (hospitals.length === 0) {
      container.innerHTML = `
        <div class="bg-white rounded-3xl p-10 border border-dashed border-slate-300 text-center text-slate-500">
          <i class="fa-solid fa-hospital text-3xl text-slate-300 mb-3"></i>
          <p class="font-bold text-slate-700">No hospitals or blood banks match your filters.</p>
          <p class="text-xs text-slate-500 mt-1">Try clearing the facility search or switching city filter to All Cities.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = hospitals.map(h => {
      const groups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

      return `
        <div class="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200 shadow-md">
          <div class="flex flex-col md:flex-row md:items-center justify-between pb-5 mb-5 border-b border-slate-100 gap-3">
            <div>
              <div class="flex items-center space-x-2">
                <span class="text-xs font-bold uppercase tracking-wider text-rose-600 bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-100">${this.escapeHtml(h.type)}</span>
                <span class="text-xs text-slate-400 font-medium"><i class="fa-solid fa-clock"></i> ${this.escapeHtml(h.timing)}</span>
              </div>
              <h3 class="text-xl font-black text-slate-900 mt-1">${this.escapeHtml(h.name)}</h3>
              <p class="text-xs text-slate-500 mt-0.5"><i class="fa-solid fa-location-dot text-rose-500"></i> ${this.escapeHtml(h.address)}, ${this.escapeHtml(h.city)}</p>
            </div>

            <div class="flex items-center space-x-3">
              <a href="${this.safeTelHref(h.emergencyContact)}" class="bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold px-4 py-2 rounded-xl text-xs border border-rose-200 flex items-center transition">
                <i class="fa-solid fa-phone-volume mr-1.5"></i> ${this.escapeHtml(h.emergencyContact)}
              </a>
              <button data-portal-action="fly-to-location" data-lat="${Number(h.lat)}" data-lng="${Number(h.lng)}" class="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-3 py-2 rounded-xl text-xs transition">
                <i class="fa-solid fa-map-pin mr-1"></i> View on Map
              </button>
            </div>
          </div>

          <!-- Stock Grid for this Hospital -->
          <div>
            <div class="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Reported Availability (${this.escapeHtml(this.getComponentLabel(compFilter))}):</div>
            <div class="grid grid-cols-4 sm:grid-cols-8 gap-2.5">
              ${groups.map(bg => {
                const count = (h.stock && h.stock[bg] && typeof h.stock[bg][compFilter] === 'number') ? h.stock[bg][compFilter] : 0;
                let badgeClass = 'bg-emerald-50 border-emerald-200 text-emerald-800';
                let indicator = 'bg-emerald-500';

                if (count <= 2) {
                  badgeClass = 'bg-rose-50 border-rose-300 text-rose-800 animate-pulse';
                  indicator = 'bg-rose-500';
                } else if (count <= 5) {
                  badgeClass = 'bg-amber-50 border-amber-200 text-amber-800';
                  indicator = 'bg-amber-400';
                }

                return `
                  <div class="rounded-2xl p-2.5 text-center border ${badgeClass} transition hover:scale-105">
                    <span class="text-xs font-black block">${bg}</span>
                    <span class="text-lg font-black block my-0.5">${count}</span>
                    <span class="text-[9px] uppercase font-bold text-slate-500 flex items-center justify-center">
                      <span class="w-1.5 h-1.5 rounded-full ${indicator} mr-1"></span> Units
                    </span>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        </div>
      `;
    }).join('');
  },

  filterHospitals() {
    this.renderHospitalStock();
  },

  // 5. INTERACTIVE BLOOD COMPATIBILITY
  renderCompatibilityExplorer() {
    const selector = document.getElementById('compatibilitySelector');
    if (!selector) return;

    const groups = BloodCompatibility.groups;
    selector.innerHTML = groups.map(g => `
      <button onclick="PortalApp.selectCompatibilityGroup('${g}')" class="px-4 py-2 rounded-xl font-black text-sm transition ${
        this.selectedCompatibilityGroup === g 
          ? 'bg-brand-600 text-white shadow-lg shadow-rose-600/40 scale-105 ring-2 ring-rose-400' 
          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
      }">
        ${g}
      </button>
    `).join('');

    const canReceive = BloodCompatibility.getCompatibleDonorsFor(this.selectedCompatibilityGroup);
    const canDonate = BloodCompatibility.getCompatibleRecipientsFor(this.selectedCompatibilityGroup);

    const receiveEl = document.getElementById('canReceiveBadges');
    if (receiveEl) {
      receiveEl.innerHTML = canReceive.map(g => `
        <span class="bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 px-3.5 py-1.5 rounded-xl font-black text-sm">
          ${g}
        </span>
      `).join('');
    }

    const donateEl = document.getElementById('canDonateBadges');
    if (donateEl) {
      donateEl.innerHTML = canDonate.map(g => `
        <span class="bg-rose-500/20 border border-rose-500/40 text-rose-300 px-3.5 py-1.5 rounded-xl font-black text-sm">
          ${g}
        </span>
      `).join('');
    }
  },

  selectCompatibilityGroup(g) {
    this.selectedCompatibilityGroup = g;
    this.renderCompatibilityExplorer();
  },

  // 6. DONORS DIRECTORY
  renderDonors() {
    const grid = document.getElementById('donorsGrid');
    if (!grid) return;

    const filterGroup = document.getElementById('donorGroupFilter')?.value || 'all';
    const query = (document.getElementById('donorSearchInput')?.value || '').trim().toLowerCase();
    let donors = this.db.getDonors().filter(d => d.publicListingConsent === true);

    if (query) donors = donors.filter(d => (d.fullName || '').toLowerCase().includes(query) || (d.city || '').toLowerCase().includes(query));

    if (filterGroup !== 'all') {
      donors = donors.filter(d => d.bloodGroup === filterGroup);
    }

    if (donors.length === 0) {
      grid.innerHTML = `
        <div class="col-span-full py-10 px-6 text-center bg-slate-50 rounded-3xl border border-dashed border-slate-300">
          <i class="fa-solid fa-user-shield text-3xl text-slate-300 mb-3"></i>
          <p class="font-bold text-slate-700">No consenting donors are publicly listed for this filter.</p>
          <p class="text-xs text-slate-500 mt-1 max-w-md mx-auto">Donor details appear here only when the donor gives listing consent. Existing donors can grant consent anytime via "Update / Remove My Details".</p>
        </div>
      `;
      return;
    }

    grid.innerHTML = donors.map(d => {
      const isAvailable = d.status === 'Available' && d.verified === true;
      const safeName = this.escapeHtml(d.fullName || 'Donor');

      return `
        <div class="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm flex flex-col justify-between transition hover:-translate-y-1">
          <div>
            <div class="flex items-start justify-between pb-3 border-b border-slate-100">
              <div class="flex items-center space-x-3">
                <div class="w-12 h-12 rounded-2xl bg-gradient-to-tr from-slate-800 to-slate-900 text-white flex items-center justify-center font-bold text-lg">
                  ${this.escapeHtml((d.fullName || 'D').charAt(0).toUpperCase())}
                </div>
                <div>
                  <h4 class="font-black text-slate-900">${safeName}</h4>
                  <span class="text-xs text-slate-400"><i class="fa-solid fa-location-dot"></i> ${this.escapeHtml(d.city)}</span>
                </div>
              </div>

              <!-- Blood Group -->
              <span class="bg-rose-100 border border-rose-200 text-rose-800 font-black px-3 py-1 rounded-xl text-lg">
                ${this.escapeHtml(d.bloodGroup)}
              </span>
            </div>

            <!-- Stats -->
            <div class="my-4 grid grid-cols-2 gap-2 text-xs">
              <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <span class="text-slate-400 block">Donations:</span>
                <span class="font-bold text-slate-800">${Number(d.donationCount) || 0} Times</span>
              </div>
              <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <span class="text-slate-400 block">Badge Level:</span>
                <span class="font-bold text-amber-600">${this.escapeHtml(d.badge || 'Active Donor')}</span>
              </div>
            </div>

            <div class="text-xs flex items-center space-x-2">
              <span class="w-2.5 h-2.5 rounded-full ${isAvailable ? 'bg-emerald-500 animate-pulse' : 'bg-amber-400'}"></span>
              <span class="font-bold ${isAvailable ? 'text-emerald-700' : 'text-amber-700'}">${this.escapeHtml(d.status || 'Pending Review')}</span>
            </div>
          </div>

          <div class="mt-5 pt-4 border-t border-slate-100 flex items-center space-x-2">
            ${isAvailable && d.readyForEmergencyCall && d.phone ? `<a href="${this.safeTelHref(d.phone)}" class="flex-1 bg-slate-900 hover:bg-slate-800 text-white font-bold py-2.5 px-3 rounded-xl text-xs flex items-center justify-center space-x-1.5 transition"><i class="fa-solid fa-phone text-rose-400"></i><span>Request Donor</span></a>` : `<span class="flex-1 text-center text-[11px] text-slate-500 py-2">Contact details kept private</span>`}
            <button data-portal-action="show-donor" data-record-id="${this.escapeHtml(d.id)}" class="p-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl transition" title="View Digital Pass">
              <i class="fa-solid fa-id-badge text-base"></i>
            </button>
          </div>
        </div>
      `;
    }).join('');
  },

  // 7. DONATION CAMPS
  renderCamps() {
    const container = document.getElementById('campsContainer');
    if (!container) return;

    const camps = this.db.getCamps();
    container.innerHTML = camps.map(c => {
      const avail = Math.max(1, Number(c.slotsAvailable) || 1);
      const booked = Math.min(avail, Number(c.slotsBooked) || 0);
      return `
      <div class="bg-white rounded-3xl p-6 border border-slate-200 shadow-md flex flex-col justify-between">
        <div>
          <div class="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
            <span class="text-xs font-bold text-amber-600 uppercase tracking-wider bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-200">
              <i class="fa-solid fa-calendar-day mr-1"></i> ${this.escapeHtml(c.date)}
            </span>
            <span class="text-xs text-slate-500 font-semibold">${this.escapeHtml(c.timing)}</span>
          </div>

          <h3 class="text-lg font-black text-slate-900">${this.escapeHtml(c.title)}</h3>
          <p class="text-xs text-slate-500 mt-1 font-medium">By: ${this.escapeHtml(c.organizer)}</p>

          <div class="mt-4 bg-slate-50 p-3 rounded-2xl border border-slate-100 text-xs space-y-1.5">
            <div class="flex items-start">
              <i class="fa-solid fa-location-dot text-rose-500 mt-0.5 mr-2"></i>
              <span class="text-slate-700 font-semibold">${this.escapeHtml(c.venue)}, ${this.escapeHtml(c.city)}</span>
            </div>
            <div class="flex items-center justify-between text-slate-500 pt-1">
              <span>Slots Reserved:</span>
              <span class="font-bold text-slate-800">${booked} / ${avail}</span>
            </div>
            <!-- Progress Bar -->
            <div class="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
              <div class="bg-amber-500 h-1.5 rounded-full" style="width: ${(booked / avail) * 100}%"></div>
            </div>
          </div>

          ${c.perks ? `<p class="mt-3 text-[11px] text-emerald-700 bg-emerald-50 p-2 rounded-xl border border-emerald-100"><i class="fa-solid fa-gift mr-1"></i> ${this.escapeHtml(c.perks)}</p>` : ''}
        </div>

        <div class="mt-5 pt-3">
              <button data-portal-action="book-camp" data-camp-id="${this.escapeHtml(c.id)}" class="w-full bg-slate-900 hover:bg-slate-800 text-white font-bold py-2.5 px-4 rounded-xl text-xs transition flex items-center justify-center space-x-1.5">
            <i class="fa-solid fa-bookmark text-amber-400"></i>
            <span>Reserve Donation Slot</span>
          </button>
        </div>
      </div>
    `;
    }).join('');
  },

  bookCamp(campId) {
    if (!campId) return;
    this.pendingCampId = campId;
    document.getElementById('campBookForm')?.reset();
    const camp = this.db.getCamps().find(item => item.id === campId);
    const description = document.getElementById('campBookDescription');
    if (description) description.textContent = camp?.title
      ? `Reserve one place at ${camp.title}. Your phone prevents duplicate bookings.`
      : 'Enter your name and phone number to reserve one place.';
    document.getElementById('campBookModal')?.classList.remove('hidden');
    document.getElementById('campBookName')?.focus();
  },

  async handleCampBookSubmit(event) {
    event.preventDefault();
    const campId = this.pendingCampId;
    const donorName = document.getElementById('campBookName')?.value.trim();
    const donorPhone = document.getElementById('campBookPhone')?.value.trim();
    const submit = document.getElementById('campBookSubmit');
    if (!campId || !donorName || !donorPhone) {
      alert('Enter your name and phone number to reserve a slot.');
      return;
    }
    if (submit) {
      submit.disabled = true;
      submit.textContent = 'Reserving…';
    }
    try {
      await this.db.bookCampSlot(campId, donorName, donorPhone);
      this.closeModal('campBookModal');
      this.pendingCampId = null;
      this.renderCamps();
      alert('Your donation camp slot is reserved.');
    } catch (err) {
      alert(`Could not reserve the slot: ${err.message}`);
    } finally {
      if (submit) {
        submit.disabled = false;
        submit.textContent = 'Reserve slot';
      }
    }
  },

  // 8. INTERACTIVE LEAFLET MAP
  initMap() {
    const mapEl = document.getElementById('portalMap');
    if (!mapEl) return;

    this.map = L.map('portalMap').setView([28.6139, 77.2090], 12);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(this.map);

    const hospitals = this.db.getHospitals();
    hospitals.forEach(h => {
      const marker = L.circleMarker([h.lat, h.lng], {
        radius: 9,
        fillColor: '#e11d48',
        color: '#ffffff',
        weight: 2,
        opacity: 1,
        fillOpacity: 0.9
      }).addTo(this.map);

      marker.bindPopup(`
        <div style="font-family: inherit; padding: 4px;">
          <h4 style="font-weight: 800; font-size: 14px; margin: 0 0 4px 0; color: #0f172a;">${this.escapeHtml(h.name)}</h4>
          <p style="font-size: 12px; margin: 0 0 6px 0; color: #64748b;">${this.escapeHtml(h.address)}</p>
          <div style="font-size: 12px; font-weight: 700; color: #e11d48;">📞 ${this.escapeHtml(h.emergencyContact)}</div>
        </div>
      `);
      this.markers.push(marker);
    });
  },

  flyToLocation(lat, lng, name) {
    if (!this.map) return;
    document.getElementById('mapSection').scrollIntoView({ behavior: 'smooth' });
    this.map.flyTo([lat, lng], 15, { duration: 1.5 });
  },

  // 9. QUICK SEARCH HANDLER
  handleQuickSearch(e) {
    e.preventDefault();
    const group = document.getElementById('quickBloodGroup').value;
    const comp = document.getElementById('quickComponent').value;
    const city = document.getElementById('quickCity').value;

    if (group) {
      this.selectedCompatibilityGroup = group;
      this.renderCompatibilityExplorer();
    }
    const donorFilter = document.getElementById('donorGroupFilter');
    if (donorFilter) donorFilter.value = group || 'all';
    this.renderDonors();

    const hospCity = document.getElementById('hospitalCityFilter');
    if (hospCity) hospCity.value = city || 'all';

    const hospComp = document.getElementById('hospitalComponentFilter');
    if (hospComp) hospComp.value = comp || 'all';

    this.renderHospitalStock();
    document.getElementById('stocks').scrollIntoView({ behavior: 'smooth' });
  },

  // 10. MODAL HANDLING & FORMS
  openSOSModal() {
    document.getElementById('sosModal').classList.remove('hidden');
  },

  openDonorModal() {
    document.getElementById('donorModal').classList.remove('hidden');
  },

  openDonorManageModal() {
    document.getElementById('donorManageModal').classList.remove('hidden');
  },

  openAdminModal() {
    if (!this.requireRole(['admin', 'hospital_staff'], 'Sign in as hospital staff or an administrator to manage records.')) return;
    document.getElementById('adminModal').classList.remove('hidden');
    this.renderAdminHospitalSelect();
    this.renderAdminStockEditor();
  },

  openDBModal() {
    if (!this.requireRole(['admin'], 'Sign in as an administrator to open the database console.')) return;
    document.getElementById('databaseModal').classList.remove('hidden');
    this.renderDBConsole();
  },

  closeModal(id) {
    document.getElementById(id).classList.add('hidden');
    if (id === 'campBookModal') this.pendingCampId = null;
  },

  closeAllModals() {
    ['sosModal', 'donorModal', 'donorManageModal', 'campBookModal', 'cardModal', 'adminModal', 'databaseModal', 'authModal', 'profileModal'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.classList.add('hidden');
    });
  },

  async handleSOSSubmit(e) {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const originalText = submitBtn ? submitBtn.innerHTML : '';

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-2"></i> Saving to server...`;
    }

    const req = {
      patientName: document.getElementById('sosPatientName').value,
      patientAge: parseInt(document.getElementById('sosPatientAge').value),
      bloodGroup: document.getElementById('sosBloodGroup').value,
      component: document.getElementById('sosComponent').value,
      unitsNeeded: parseInt(document.getElementById('sosUnits').value),
      urgency: document.getElementById('sosUrgency').value,
      hospitalName: document.getElementById('sosHospital').value,
      hospitalCity: document.getElementById('sosCity').value,
      contactPerson: document.getElementById('sosContactPerson').value,
      contactPhone: document.getElementById('sosPhone').value,
      caseDetails: document.getElementById('sosDetails').value,
      requesterPublicConsent: document.getElementById('sosPublicConsent').checked
    };

    try {
      const newReq = await this.db.addRequest(req);
      this.closeModal('sosModal');
      e.target.reset();

      this.renderTicker();
      this.renderEmergencyRequests();
      this.updateCounters();

      alert(`🚨 Emergency SOS Broadcasted & Saved to Server!\n\nRequest ID: ${newReq.id}\nUrgency: ${newReq.urgency}\nBlood Group: ${newReq.bloodGroup}\nSaved to database/db_store.json.`);
      document.getElementById('emergency').scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      alert(`❌ Server Error (Emergency Request):\n\n${err.message}\n\nPlease verify that the Java backend server is running.`);
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = originalText;
      }
    }
  },

  async handleDonorSubmit(e) {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const originalText = submitBtn ? submitBtn.innerHTML : '';

    const ageRaw = document.getElementById('regAge').value;
    const weight = parseFloat(document.getElementById('regWeight').value);
    const lastDate = document.getElementById('regLastDonated').value.trim();
    const isHealthy = document.getElementById('regHealthy').checked;
    const noTattoo = document.getElementById('regNoTattoo').checked;

    // Run eligibility checker with robust age and date parsing
    const check = BloodCompatibility.checkEligibility({
      age: ageRaw,
      weight,
      lastDonationDate: lastDate,
      hasChronicCondition: false,
      recentSurgeryOrTattoo: !noTattoo,
      feelingHealthy: isHealthy
    });

    if (!check.eligible) {
      alert("⚠️ Eligibility Screener Alert:\n\n" + check.reasons.join("\n"));
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-2"></i> Registering on server...`;
    }

    const donor = {
      fullName: document.getElementById('regFullName').value.trim(),
      bloodGroup: document.getElementById('regBloodGroup').value,
      phone: document.getElementById('regPhone').value.trim(),
      city: document.getElementById('regCity').value.trim(),
      age: check.calculatedAge || parseInt(ageRaw, 10),
      weight,
      lastDonated: lastDate ? lastDate : null,
      donationCount: lastDate ? 1 : 0,
      badge: lastDate ? 'Active Lifesaver' : 'First-Time Champion',
      readyForEmergencyCall: document.getElementById('regEmergencyCall').checked,
      publicListingConsent: document.getElementById('regPrivacyConsent').checked
    };

    try {
      const newDonor = await this.db.addDonor(donor);
      this.closeModal('donorModal');
      e.target.reset();

      this.renderDonors();
      this.updateCounters();
      this.showDonorCard(newDonor.id);
    } catch (err) {
      alert(`❌ Server Error (Donor Registration):\n\n${err.message}\n\nPlease verify that the Java backend server is running.`);
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = originalText;
      }
    }
  },

  async handleDonorDataRequest(e) {
    e.preventDefault();
    const donorId = document.getElementById('manageDonorId').value.trim();
    const phone = document.getElementById('manageDonorPhone').value.trim();
    const requestType = document.getElementById('manageRequestType').value;
    const details = document.getElementById('manageRequestDetails').value.trim();

    if (!donorId || !phone) {
      alert('Enter your Donor ID and registered phone number.');
      return;
    }
    if (requestType === 'correction' && !details) {
      alert('Describe the correction you want made.');
      return;
    }
    if (requestType === 'availability' && !['available', 'unavailable'].includes(details.toLowerCase())) {
      alert('For an availability update, enter Available or Unavailable in the details box.');
      return;
    }

    try {
      const res = await this.db.manageDonorData({ donorId, phone, requestType, details });
      const requestStatus = res?.requestStatus || 'Pending review';
      e.target.reset();
      this.closeModal('donorManageModal');
      this.renderDonors();
      this.updateCounters();
      alert(requestStatus === 'Completed'
        ? 'Your update has been saved.'
        : requestType === 'removal'
          ? 'Your donor listing has been hidden, and your removal request has been saved for review.'
          : 'Your correction request has been saved for review.');
    } catch (err) {
      alert(`Could not save your request: ${err.message}`);
    }
  },

  showDonorCard(donorId) {
    const donors = this.db.getDonors();
    const donor = donors.find(d => d.id === donorId) || donors[0];
    if (!donor) return;

    document.getElementById('cardDonorName').textContent = donor.fullName;
    document.getElementById('cardDonorId').textContent = donor.id;
    document.getElementById('cardDonorCity').textContent = donor.city;
    document.getElementById('cardBloodGroup').textContent = donor.bloodGroup;
    document.getElementById('cardBadgeLabel').textContent = donor.badge || 'Lifesaver Member';
    const reviewLabel = document.getElementById('donorReviewLabel');
    if (reviewLabel) reviewLabel.innerHTML = donor.verified === true
      ? '<i class="fa-solid fa-user-doctor mr-1.5"></i> Medical review recorded'
      : '<i class="fa-solid fa-clock mr-1.5"></i> Awaiting medical review';

    // Generate dynamic QR Code
    const qrContainer = document.getElementById('qrcode');
    qrContainer.innerHTML = '';
    const qrPayload = JSON.stringify({
      id: donor.id,
      name: donor.fullName,
      group: donor.bloodGroup,
      medicalReviewStatus: donor.medicalReviewStatus || 'Pending',
      portal: 'RaktSetu'
    });

    new QRCode(qrContainer, {
      text: qrPayload,
      width: 72,
      height: 72,
      colorDark: '#0f172a',
      colorLight: '#ffffff',
      correctLevel: QRCode.CorrectLevel.M
    });

    document.getElementById('cardModal').classList.remove('hidden');
  },

  async respondToRequest(reqId) {
    if (!this.requireRole(['donor', 'hospital_staff', 'admin'], 'Sign in to pledge a donation unit for an active request.')) return;
    const requests = this.db.getRequests();
    const r = requests.find(item => item.id === reqId);
    if (!r) return;
    if (r.status !== 'Active' || (r.unitsFulfilled || 0) >= (r.unitsNeeded || 1)) {
      alert('All needed units for this request have already been pledged or resolved.');
      return;
    }

    const confirmed = confirm(
      `PLEDGE TO DONATE:\n\n` +
      `Patient: ${r.patientName}\n` +
      `Required: ${r.bloodGroup} (${r.component})\n` +
      `Hospital: ${r.hospitalName}, ${r.hospitalCity}\n` +
      `Attendant Contact: ${r.contactPhone}\n\n` +
      `Would you like to mark 1 unit as committed and call the hospital?`
    );

    if (confirmed) {
      try {
        await this.db.pledgeToRequest(r.id, 1);
        this.renderTicker();
        this.renderEmergencyRequests();
        const telHref = this.safeTelHref(r.contactPhone);
        if (telHref !== '#') {
          window.location.href = telHref;
        }
      } catch (err) {
        alert(`❌ Server Error (Pledge):\n\n${err.message}`);
      }
    }
  },

  // 11. ADMIN / HOSPITAL PORTAL
  renderAdminHospitalSelect() {
    const select = document.getElementById('adminHospitalSelect');
    if (!select) return;

    const previousValue = select.value;
    const user = this.db.currentUser;
    const allHospitals = this.db.getHospitals();
    const hospitals = user?.role === 'hospital_staff'
      ? allHospitals.filter(hospital => hospital.id === user.hospitalId)
      : allHospitals;
    if (!hospitals.length) {
      select.innerHTML = '<option value="">No facility is assigned to this staff account</option>';
      return;
    }
    select.innerHTML = hospitals.map(h => `
      <option value="${this.escapeHtml(h.id)}">${this.escapeHtml(h.name)} (${this.escapeHtml(h.city)})</option>
    `).join('');
    select.value = hospitals.some(hospital => hospital.id === previousValue)
      ? previousValue
      : hospitals[0].id;
  },

  renderAdminStockEditor() {
    const select = document.getElementById('adminHospitalSelect');
    const container = document.getElementById('adminStockEditorGrid');
    if (!select || !container) return;

    const hospId = select.value;
    const hospitals = this.db.getHospitals();
    const hosp = hospitals.find(h => h.id === hospId);
    if (!hosp) {
      container.textContent = 'No assigned facility is available for this account.';
      const reqTable = document.getElementById('adminRequestsTable');
      if (reqTable) reqTable.textContent = 'No facility is assigned to this staff account.';
      const reviewTable = document.getElementById('adminDonorReviewTable');
      if (reviewTable) reviewTable.textContent = 'A hospital assignment is required to review records.';
      return;
    }

    const groups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
    const comp = document.getElementById('adminComponentSelect')?.value || 'wholeBlood';

    container.innerHTML = groups.map(bg => {
      const stockObj = (hosp.stock && hosp.stock[bg]) ? hosp.stock[bg] : { wholeBlood: 0, prbc: 0, platelets: 0, plasma: 0 };
      const current = (typeof stockObj[comp] === 'number') ? stockObj[comp] : 0;

      return `
        <div class="bg-slate-50 border border-slate-200 rounded-2xl p-3 text-center">
          <span class="text-xs font-black text-rose-700 block">${bg}</span>
          <div class="text-xl font-black text-slate-900 my-1">${current}</div>
          <div class="flex items-center justify-center space-x-2">
            <button data-portal-action="stock-adjust" data-hospital-id="${this.escapeHtml(hosp.id)}" data-blood-group="${bg}" data-delta="-1" class="w-7 h-7 bg-white hover:bg-rose-100 text-rose-700 border border-slate-300 rounded-lg font-bold text-xs" aria-label="Decrease ${bg} stock">
              -
            </button>
            <button data-portal-action="stock-adjust" data-hospital-id="${this.escapeHtml(hosp.id)}" data-blood-group="${bg}" data-delta="1" class="w-7 h-7 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-bold text-xs" aria-label="Increase ${bg} stock">
              +
            </button>
          </div>
        </div>
      `;
    }).join('');

    // Render assigned requests
    const reqTable = document.getElementById('adminRequestsTable');
    if (reqTable) {
      const requests = this.db.getRequests().filter(r => (r.hospitalId && r.hospitalId === hosp.id)
        || (!r.hospitalId && this.resolveHospitalIdFromName(r.hospitalName) === hosp.id));
      if (requests.length === 0) {
        reqTable.innerHTML = `<p class="text-xs text-slate-400 py-3 italic">No open requests currently filed for this hospital.</p>`;
      } else {
        reqTable.innerHTML = `
          <table class="w-full text-xs text-left text-slate-600">
            <thead class="bg-slate-100 text-slate-700 font-bold">
              <tr>
                <th class="p-2">ID</th>
                <th class="p-2">Patient</th>
                <th class="p-2">Blood</th>
                <th class="p-2">Units</th>
                <th class="p-2">Status</th>
                <th class="p-2">Action</th>
              </tr>
            </thead>
            <tbody>
              ${requests.map(r => `
                <tr class="border-b border-slate-100">
                  <td class="p-2 font-mono font-bold">${this.escapeHtml(r.id)}</td>
                  <td class="p-2 font-bold">${this.escapeHtml(r.patientName)}</td>
                  <td class="p-2 text-rose-600 font-bold">${this.escapeHtml(r.bloodGroup)}</td>
                  <td class="p-2">${Number(r.unitsFulfilled) || 0}/${Number(r.unitsNeeded) || 1}</td>
                  <td class="p-2"><span class="px-2 py-0.5 rounded text-[10px] font-bold ${r.status === 'Fulfilled' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}">${this.escapeHtml(r.status)}</span>${r.verified === true ? '' : '<div class="text-amber-700 text-[10px] mt-1">Pending verification</div>'}</td>
                  <td class="p-2">
                    ${r.verified !== true ? `<button data-portal-action="verify-request" data-record-id="${this.escapeHtml(r.id)}" class="bg-blue-700 text-white px-2 py-1 rounded text-[10px] font-bold hover:bg-blue-800 mr-1">Verify</button>` : ''}
                    ${r.status !== 'Fulfilled' && r.status !== 'Cancelled' ? `
                      <button data-portal-action="resolve-request" data-record-id="${this.escapeHtml(r.id)}" class="bg-emerald-600 text-white px-2 py-1 rounded text-[10px] font-bold hover:bg-emerald-700">Fulfill</button>
                    ` : '<span class="text-slate-400 text-[10px]">Closed</span>'}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        `;
      }
    }

    this.renderAdminDonorReviews();
    this.renderAdminDonorDataRequests();
  },

  renderAdminDonorReviews() {
    const container = document.getElementById('adminDonorReviewTable');
    if (!container) return;
    const pending = this.db.getDonors().filter(d => d.medicalReviewStatus === 'Pending' || d.status === 'Pending Review');
    if (!pending.length) {
      container.innerHTML = '<p class="text-xs text-slate-400 py-2">No donors are waiting for review.</p>';
      return;
    }
    container.innerHTML = `<table class="w-full text-xs text-left text-slate-600"><thead class="bg-slate-100 text-slate-700"><tr><th class="p-2">Donor</th><th class="p-2">Group</th><th class="p-2">City</th><th class="p-2">Review action</th></tr></thead><tbody>${pending.map(d => `<tr class="border-b"><td class="p-2">${this.escapeHtml(d.fullName)}<br><span class="text-[10px] text-slate-400">${this.escapeHtml(d.id)}</span></td><td class="p-2">${this.escapeHtml(d.bloodGroup)}</td><td class="p-2">${this.escapeHtml(d.city)}</td><td class="p-2 space-x-1"><button data-portal-action="review-donor" data-record-id="${this.escapeHtml(d.id)}" data-approved="true" class="bg-emerald-600 text-white rounded px-2 py-1">Approve</button><button data-portal-action="review-donor" data-record-id="${this.escapeHtml(d.id)}" data-approved="false" class="bg-rose-600 text-white rounded px-2 py-1">Decline</button></td></tr>`).join('')}</tbody></table>`;
  },

  renderAdminDonorDataRequests() {
    const section = document.getElementById('adminDonorDataRequestsSection');
    const container = document.getElementById('adminDonorDataRequestsTable');
    if (!section || !container) return;
    const isAdmin = this.db.currentUser?.role === 'admin';
    section.classList.toggle('hidden', !isAdmin);
    if (!isAdmin) return;

    const pending = this.db.getDonorDataRequests().filter(request => /^(pending review|pending)$/i.test(String(request.status || '')));
    if (!pending.length) {
      container.innerHTML = '<p class="text-xs text-slate-400 py-2">No donor correction or removal requests are waiting.</p>';
      return;
    }
    container.innerHTML = `<table class="w-full text-xs text-left text-slate-600"><thead class="bg-slate-100 text-slate-700"><tr><th class="p-2">Type</th><th class="p-2">Donor ID</th><th class="p-2">Details</th><th class="p-2">Submitted</th><th class="p-2">Decision</th></tr></thead><tbody>${pending.map(request => `<tr class="border-b"><td class="p-2">${this.escapeHtml(request.requestType)}</td><td class="p-2 font-mono">${this.escapeHtml(request.donorId)}</td><td class="p-2 break-words">${this.escapeHtml(request.details || 'No details provided')}</td><td class="p-2">${this.escapeHtml(request.submittedAt || '')}</td><td class="p-2 whitespace-nowrap"><button data-portal-action="resolve-donor-data-request" data-record-id="${this.escapeHtml(request.id)}" data-resolution="Completed" class="bg-emerald-600 text-white rounded px-2 py-1 mr-1">Completed</button><button data-portal-action="resolve-donor-data-request" data-record-id="${this.escapeHtml(request.id)}" data-resolution="Rejected" class="bg-slate-600 text-white rounded px-2 py-1">Reject</button></td></tr>`).join('')}</tbody></table>`;
  },

  async resolveDonorDataRequest(requestId, resolution) {
    if (!this.requireRole(['admin'], 'Only an administrator can resolve donor correction or removal requests.')) return;
    if (!confirm(`Mark this donor request as ${String(resolution).toLowerCase()}?`)) return;
    try {
      await this.db.resolveDonorDataRequest(requestId, resolution);
      this.renderAdminDonorDataRequests();
    } catch (err) {
      alert(`Could not resolve donor request: ${err.message}`);
    }
  },

  async recordDonorMedicalReview(donorId, approved) {
    if (!this.requireRole(['admin', 'hospital_staff'], 'Sign in with a staff account before recording a medical review.')) return;
    if (!confirm('Confirm that a qualified medical professional reviewed this donor and that this decision is accurate?')) return;
    try {
      await this.db.setDonorMedicalReview(donorId, approved);
      this.renderAdminStockEditor();
      this.renderDonors();
      this.updateCounters();
    } catch (err) {
      alert(`Could not save review: ${err.message}`);
    }
  },

  async adjustStock(hospId, bg, delta) {
    if (!this.requireRole(['admin', 'hospital_staff'], 'Sign in as hospital staff or an administrator to update stock.')) return;
    try {
      const comp = document.getElementById('adminComponentSelect')?.value || 'wholeBlood';
      await this.db.updateHospitalStock(hospId, bg, comp, delta);
      this.renderAdminStockEditor();
      this.renderHospitalStock();
      this.updateCounters();
    } catch (err) {
      alert(`❌ Server Error (Stock Update):\n\n${err.message}`);
    }
  },

  async resolveRequest(id) {
    if (!this.requireRole(['admin', 'hospital_staff'], 'Sign in as hospital staff or an administrator to resolve requests.')) return;
    try {
      await this.db.updateRequestStatus(id, 'Fulfilled');
      this.renderAdminStockEditor();
      this.renderEmergencyRequests();
      this.renderTicker();
      this.updateCounters();
    } catch (err) {
      alert(`❌ Server Error (Resolve Request):\n\n${err.message}`);
    }
  },

  async verifyRequest(id) {
    if (!this.requireRole(['admin', 'hospital_staff'], 'Sign in as hospital staff or an administrator to verify SOS requests.')) return;
    try {
      await this.db.verifyRequest(id, true);
      this.renderAdminStockEditor();
      this.renderEmergencyRequests();
      this.renderTicker();
    } catch (err) {
      alert(`Could not verify this request: ${err.message}`);
    }
  },

  // 12. DATABASE CONSOLE & SQL DUMP
  renderDBConsole() {
    if (!this.requireRole(['admin'], 'Database records are available to administrators only.')) return;
    const tableSelect = document.getElementById('dbTableSelect')?.value || 'donors';
    const outputEl = document.getElementById('dbRecordsViewer');
    if (!outputEl) return;

    const data = this.db.getAll();
    let records = [];

    if (tableSelect === 'donors') records = data.donors || [];
    else if (tableSelect === 'donor_data_requests') records = data.donorDataRequests || [];
    else if (tableSelect === 'emergency_requests') records = data.emergencyRequests || [];
    else if (tableSelect === 'hospitals') records = data.hospitals || [];
    else if (tableSelect === 'camps') records = data.camps || [];
    else if (tableSelect === 'audit_logs') records = this.db.getAuditLogs();

    outputEl.textContent = JSON.stringify(records, null, 2);
  },

  downloadSQLDump() {
    if (!this.requireRole(['admin'], 'Sign in as an administrator to export database records.')) return;
    const sql = this.db.generateSQLDump();
    const blob = new Blob([sql], { type: 'text/sql;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `raktsetu_database_${new Date().toISOString().split('T')[0]}.sql`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  },

  exportDonorsCSV() {
    if (!this.requireRole(['admin'], 'Sign in as an administrator to export donor records.')) return;
    const donors = this.db.getDonors();
    const csvCell = value => {
      let text = String(value ?? '');
      if (/^[\s\uFEFF]*[=+\-@]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const csvNumber = value => Number.isFinite(Number(value)) ? String(Number(value)) : '';
    const headers = ['ID', 'Full Name', 'Blood Group', 'City', 'Phone', 'Age', 'Gender', 'Donations', 'Badge', 'Status'];
    const rows = donors.map(d => [
      d.id, d.fullName, d.bloodGroup, d.city, d.phone,
      csvNumber(d.age), d.gender, csvNumber(d.donationCount), d.badge, d.status
    ].map(csvCell).join(','));
    const csv = `\uFEFF${headers.map(csvCell).join(',')}\n${rows.join('\n')}\n`;

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `donors_registry_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  },

  async resetDemoData() {
    if (!this.requireRole(['admin'], 'Sign in as an administrator to reset demo data.')) return;
    if (confirm("Reset all database records back to original demo values? This will update the server JSON store.")) {
      try {
        await this.db.resetToDefaults();
        this.renderAll();
        alert("✅ Database reset to defaults and saved to server JSON store.");
      } catch (err) {
        alert(`❌ Server Error (Reset):\n\n${err.message}`);
      }
    }
  },

  // Utilities
  timeAgo(isoDate) {
    if (!isoDate) return 'Just now';
    const diff = (Date.now() - new Date(isoDate).getTime()) / 1000;
    if (diff < 60) return 'Just now';
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return `${Math.floor(diff / 86400)}d ago`;
  },

  getComponentLabel(key) {
    const map = {
      wholeBlood: 'Whole Blood',
      prbc: 'Packed Red Cells (PRBC)',
      platelets: 'Platelets',
      plasma: 'Plasma (FFP)'
    };
    return map[key] || key;
  }
};

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  PortalApp.init();
});
