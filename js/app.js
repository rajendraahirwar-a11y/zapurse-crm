/**
 * ==============================================================================
 * ZAPURSE FINTECH CRM - MASTER APPLICATION CONTROLLER
 * ==============================================================================
 */

const App = {
  currentView: 'dashboard',

  init() {
    // 0. Initialize Theme (Dark / Light)
    this.initTheme();

    // 1. Initialize Auth
    Auth.init();

    // 2. Hash routing listener
    window.addEventListener('hashchange', () => {
      const hash = window.location.hash.replace('#', '');
      if (hash && hash !== this.currentView) {
        this.navigate(hash);
      }
    });

    // 3. Update API Status Pill
    this.updateApiStatusIndicator();
  },

  initTheme() {
    const saved = localStorage.getItem(Config.STORAGE_KEY_THEME) || 'dark';
    this.applyTheme(saved);
  },

  toggleTheme() {
    const isDark = document.documentElement.classList.contains('dark');
    const next = isDark ? 'light' : 'dark';
    this.applyTheme(next);
  },

  applyTheme(theme) {
    const html = document.documentElement;
    const icon = document.getElementById('theme-toggle-icon');
    const text = document.getElementById('theme-toggle-text');
    const btn = document.getElementById('theme-toggle-btn');

    if (theme === 'light') {
      html.classList.remove('dark');
      html.classList.add('light');
      localStorage.setItem(Config.STORAGE_KEY_THEME, 'light');
      if (icon) {
        icon.setAttribute('data-lucide', 'moon');
        icon.className = 'w-3.5 h-3.5 text-indigo-500';
      }
      if (text) text.textContent = 'Dark';
      if (btn) btn.title = 'Switch to Dark Mode';
    } else {
      html.classList.remove('light');
      html.classList.add('dark');
      localStorage.setItem(Config.STORAGE_KEY_THEME, 'dark');
      if (icon) {
        icon.setAttribute('data-lucide', 'sun');
        icon.className = 'w-3.5 h-3.5 text-amber-400';
      }
      if (text) text.textContent = 'Light';
      if (btn) btn.title = 'Switch to Light Mode';
    }

    if (window.lucide) lucide.createIcons();
    if (window.Dashboard && Dashboard.chartInstance && Dashboard.cachedChartData && Dashboard.cachedChartData.length > 0) {
      Dashboard.renderChart(Dashboard.cachedChartData);
    }
  },

  onUserLoggedIn() {
    // Populate Services in Sidebar
    const services = Config.DEFAULT_SERVICES;
    this.populateDynamicServicesNav(services);

    // Initial view load
    const hash = window.location.hash.replace('#', '') || 'dashboard';
    this.navigate(hash);
  },

  populateDynamicServicesNav(services) {
    const container = document.getElementById('dynamic-services-nav');
    const badge = document.getElementById('services-count-badge');
    if (!container) return;

    if (badge) badge.textContent = services.length;

    container.innerHTML = services.map(s => {
      const meta = (window.Config && Config.SERVICE_META && Config.SERVICE_META[s]);
      const title = meta ? meta.title : s;
      const isActiveSvc = (this.currentView === 'services' && window.Services && Services.currentService === s);
      return `
      <a href="#service-${encodeURIComponent(s)}" id="nav-service-${s}" data-service="${s}" onclick="Services.openService('${s}')"
        class="nav-link ${isActiveSvc ? 'active' : ''} flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800/60 transition group">
        <span class="flex items-center gap-2">
          <span class="w-1.5 h-1.5 rounded-full bg-brand-500 group-hover:scale-125 transition-transform"></span>
          <span>${title}</span>
        </span>
        <i data-lucide="chevron-right" class="w-3.5 h-3.5 text-slate-600 group-hover:text-slate-300"></i>
      </a>
    `;}).join('');

    // Also sync all service filter dropdowns across views
    ['calling-filter-service', 'sales-filter-service'].forEach(id => {
      const sel = document.getElementById(id);
      if (sel) {
        const cur = sel.value || 'ALL';
        sel.innerHTML = `<option value="ALL">All Services</option>` +
          services.map(s => `<option value="${s}" ${s === cur ? 'selected' : ''}>${s}</option>`).join('');
      }
    });

    // Populate Dedicated Services Picker Sheet (For mobile navigation)
    this.populateServicesPickerList(services);

    if (window.lucide) lucide.createIcons();
  },

  navigate(viewName, param) {
    if (viewName === 'services') {
      const serviceName = param || Services.currentService || Config.DEFAULT_SERVICES[0];
      Services.openService(serviceName);
      this.updateMobileBottomNav('services');
      this.closeMobileSidebar();
      return;
    }

    if (viewName.startsWith('service-')) {
      const serviceName = decodeURIComponent(viewName.replace('service-', ''));
      Services.openService(serviceName);
      this.updateMobileBottomNav('services');
      this.closeMobileSidebar();
      return;
    }

    this.switchView(viewName);

    // Load view module data
    if (viewName === 'dashboard') {
      Dashboard.load();
    } else if (viewName === 'calling') {
      Calling.load();
    } else if (viewName === 'reports') {
      Reports.load();
    } else if (viewName === 'admin') {
      Admin.load();
    }

    this.updateMobileBottomNav(viewName);

    // Close mobile drawer on navigation
    this.closeMobileSidebar();
  },

  updateMobileBottomNav(viewName) {
    const map = {
      'dashboard': 'mobile-btn-dashboard',
      'calling': 'mobile-btn-calling',
      'services': 'mobile-btn-services'
    };
    const activeBtnId = map[viewName];
    ['mobile-btn-dashboard', 'mobile-btn-calling', 'mobile-btn-services', 'mobile-btn-more'].forEach(id => {
      const b = document.getElementById(id);
      if (!b) return;
      if (id === activeBtnId) {
        b.classList.remove('text-slate-400');
        b.classList.add('text-brand-400', 'font-bold');
      } else {
        b.classList.remove('text-brand-400', 'font-bold');
        b.classList.add('text-slate-400');
      }
    });
  },

  toggleMobileMoreSheet() {
    const sheet = document.getElementById('mobile-more-sheet');
    if (!sheet) return;
    const isHidden = sheet.classList.contains('hidden');
    if (isHidden) {
      sheet.classList.remove('hidden');
      if (window.lucide) lucide.createIcons();
    } else {
      sheet.classList.add('hidden');
    }
  },

  openServicesPicker() {
    const sheet = document.getElementById('services-picker-sheet');
    if (!sheet) return;
    this.populateServicesPickerList();
    sheet.classList.remove('hidden');
    if (window.lucide) lucide.createIcons();
  },

  closeServicesPicker() {
    const sheet = document.getElementById('services-picker-sheet');
    if (sheet) sheet.classList.add('hidden');
  },

  populateServicesPickerList(services) {
    const list = document.getElementById('services-picker-list');
    if (!list) return;
    const servs = services || Config.DEFAULT_SERVICES;
    const current = (window.Services && Services.currentService) || servs[0];

    list.innerHTML = servs.map(s => {
      const meta = (Config.SERVICE_META && Config.SERVICE_META[s]) || {
        title: s,
        icon: 'layers',
        badge: 'Fintech Service',
        desc: `Dedicated live monitoring & transactions for ${s}`
      };
      const isActive = (s === current);
      return `
        <div onclick="Services.openService('${s}'); App.closeServicesPicker(); App.updateMobileBottomNav('services');"
          class="service-picker-card ${isActive ? 'service-picker-card-active' : ''} p-3.5 rounded-2xl cursor-pointer transition-all border ${
            isActive 
              ? 'bg-emerald-500/15 border-emerald-500/50 shadow-md ring-1 ring-emerald-500/30' 
              : 'bg-slate-800/80 hover:bg-slate-800 border-slate-700/60 hover:border-slate-600'
          } group flex items-start gap-3">
          <div class="w-10 h-10 rounded-xl ${
            isActive ? 'service-picker-icon-active bg-emerald-600 text-white shadow-sm' : 'service-picker-icon-idle bg-slate-900 border border-slate-700/60 text-sky-400 group-hover:text-sky-300'
          } flex items-center justify-center shrink-0">
            <i data-lucide="${meta.icon}" class="w-5 h-5"></i>
          </div>
          <div class="flex-1 min-w-0">
            <div class="flex items-center justify-between gap-1.5">
              <h4 class="text-xs font-bold text-white group-hover:text-brand-300 transition truncate">${meta.title}</h4>
              <span class="service-picker-badge ${isActive ? 'service-picker-badge-active' : 'service-picker-badge-idle'} text-[9px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap shrink-0 ${
                isActive ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-slate-700/70 text-slate-300 border border-slate-600/50'
              }">${meta.badge}</span>
            </div>
            <p class="text-[11px] text-slate-400 line-clamp-2 mt-1 leading-snug">${meta.desc}</p>
          </div>
          <div class="shrink-0 self-center">
            <i data-lucide="chevron-right" class="w-4 h-4 ${isActive ? 'text-emerald-400' : 'text-slate-500 group-hover:text-slate-300'}"></i>
          </div>
        </div>
      `;
    }).join('');

    if (window.lucide) lucide.createIcons();
  },

  switchView(viewName, serviceName) {
    this.currentView = viewName;

    // View containers
    ['dashboard', 'services', 'calling', 'reports', 'admin'].forEach(v => {
      const el = document.getElementById(`view-${v}`);
      if (v === viewName) {
        el?.classList.remove('hidden');
      } else {
        el?.classList.add('hidden');
      }
    });

    // Update screen badge
    const badge = document.getElementById('current-screen-badge');
    if (badge) {
      badge.textContent = viewName === 'services' && serviceName
        ? serviceName
        : viewName.charAt(0).toUpperCase() + viewName.slice(1);
    }

    // Update Sidebar active link
    document.querySelectorAll('.nav-link').forEach(link => {
      link.classList.remove('active');
    });
    if (viewName === 'services') {
      const svc = serviceName || (window.Services && Services.currentService) || '';
      const svcLink = document.getElementById(`nav-service-${svc}`) ||
        document.querySelector(`#dynamic-services-nav a[data-service="${svc}"]`);
      if (svcLink) svcLink.classList.add('active');
    } else {
      const activeLink = document.getElementById(`nav-${viewName}`);
      if (activeLink) {
        activeLink.classList.add('active');
      }
    }

    if (window.lucide) lucide.createIcons();
  },

  toggleMobileSidebar() {
    const sidebar = document.getElementById('app-sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    sidebar.classList.toggle('-translate-x-full');
    backdrop.classList.toggle('hidden');
  },

  closeMobileSidebar() {
    const sidebar = document.getElementById('app-sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    sidebar.classList.add('-translate-x-full');
    backdrop.classList.add('hidden');
  },

  updateApiStatusIndicator() {
    const pill = document.getElementById('api-status-pill');
    const text = document.getElementById('api-status-text');
    if (!pill || !text) return;

    if (Config.isDemoMode()) {
      pill.className = 'flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20 cursor-pointer';
      text.textContent = 'Demo Mode (Click to connect live API)';
    } else {
      pill.className = 'flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 cursor-pointer';
      text.textContent = 'Live Sheets API';
    }
  },

  showApiConfigModal() {
    const modal = document.getElementById('api-config-modal');
    modal.classList.remove('hidden');
    document.getElementById('modal-api-url').value = Config.getApiUrl();
  },

  hideApiConfigModal() {
    document.getElementById('api-config-modal').classList.add('hidden');
  },

  saveApiUrlFromModal() {
    const url = document.getElementById('modal-api-url').value.trim();
    if (url) {
      Config.setApiUrl(url);
      Swal.fire('Saved', 'Google Apps Script Web App URL updated successfully!', 'success');
    }
    this.hideApiConfigModal();
    this.updateApiStatusIndicator();
    this.navigate(this.currentView);
  },

  saveApiUrlFromAdmin() {
    const url = document.getElementById('admin-api-url-input').value.trim();
    if (url) {
      Config.setApiUrl(url);
      Swal.fire('Connected', 'API URL saved! Backend connection is active.', 'success');
    }
    this.updateApiStatusIndicator();
  },

  useDemoMode() {
    Config.setDemoMode(true);
    this.hideApiConfigModal();
    this.updateApiStatusIndicator();
    Swal.fire('Demo Mode Active', 'Operating on fast local storage dataset with sample Zapurse transactions.', 'info');
    this.navigate(this.currentView);
  },

  async testApiConnection() {
    const url = document.getElementById('modal-api-url')?.value || Config.getApiUrl();
    if (!url) {
      Swal.fire('Missing URL', 'Please enter a valid Google Apps Script Web App URL first.', 'warning');
      return;
    }

    Swal.fire({
      title: 'Testing Connection...',
      text: 'Pinging Google Apps Script Web App',
      allowOutsideClick: false,
      didOpen: () => {
        Swal.showLoading();
      }
    });

    try {
      const res = await fetch(`${url}?action=ping`);
      const data = await res.json();
      if (data.status === 'ONLINE') {
        Swal.fire({
          icon: 'success',
          title: 'Connection Successful!',
          text: `Connected to: ${data.app}`
        });
      } else {
        Swal.fire('Warning', 'Received response but status not ONLINE', 'warning');
      }
    } catch (err) {
      Swal.fire({
        icon: 'error',
        title: 'Connection Failed',
        text: 'Could not connect: ' + err.message + '. Make sure Web App deployment has "Who has access: Anyone".'
      });
    }
  },

  async triggerManualSync() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const yDate = new Date(now);
    yDate.setDate(now.getDate() - 1);
    const defaultYestIso = `${yDate.getFullYear()}-${pad(yDate.getMonth() + 1)}-${pad(yDate.getDate())}`;

    const { value: formValues } = await Swal.fire({
      title: '🔄 Sync Zapurse MIS Data',
      html: `
        <div class="space-y-3 text-left text-xs">
          <p class="text-slate-300">Live MIS report CSV sync across all Fintech Services (AEPS, UPI, Recharge, RISL, Mobile App):</p>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block text-slate-400 font-semibold mb-1">From Date:</label>
              <input type="date" id="swal-sync-from" value="${defaultYestIso}" class="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-white text-xs focus:ring-1 focus:ring-brand-500">
            </div>
            <div>
              <label class="block text-slate-400 font-semibold mb-1">To Date:</label>
              <input type="date" id="swal-sync-to" value="${defaultYestIso}" class="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-white text-xs focus:ring-1 focus:ring-brand-500">
            </div>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap pt-1">
            <button type="button" onclick="document.getElementById('swal-sync-from').value='${defaultYestIso}'; document.getElementById('swal-sync-to').value='${defaultYestIso}';" class="px-2 py-1 bg-brand-600/20 hover:bg-brand-600/40 text-brand-400 rounded text-[11px] font-semibold border border-brand-500/30 transition">Yesterday (Default)</button>
            <button type="button" onclick="const n=new Date(); const pad=(x)=>String(x).padStart(2,'0'); const tStr=\`\${n.getFullYear()}-\${pad(n.getMonth()+1)}-\${pad(n.getDate())}\`; document.getElementById('swal-sync-from').value=tStr; document.getElementById('swal-sync-to').value=tStr;" class="px-2 py-1 bg-slate-800 hover:bg-slate-700 rounded text-[11px] text-slate-300 font-medium border border-slate-700 transition">Today</button>
            <button type="button" onclick="const n=new Date(); const p7=new Date(); p7.setDate(n.getDate()-7); const pad=(x)=>String(x).padStart(2,'0'); document.getElementById('swal-sync-from').value=\`\${p7.getFullYear()}-\${pad(p7.getMonth()+1)}-\${pad(p7.getDate())}\`; document.getElementById('swal-sync-to').value=\`\${n.getFullYear()}-\${pad(n.getMonth()+1)}-\${pad(n.getDate())}\`;" class="px-2 py-1 bg-slate-800 hover:bg-slate-700 rounded text-[11px] text-slate-300 font-medium border border-slate-700 transition">7 Days</button>
            <button type="button" onclick="const n=new Date(); const p30=new Date(); p30.setDate(n.getDate()-30); const pad=(x)=>String(x).padStart(2,'0'); document.getElementById('swal-sync-from').value=\`\${p30.getFullYear()}-\${pad(p30.getMonth()+1)}-\${pad(p30.getDate())}\`; document.getElementById('swal-sync-to').value=\`\${n.getFullYear()}-\${pad(n.getMonth()+1)}-\${pad(n.getDate())}\`;" class="px-2 py-1 bg-slate-800 hover:bg-slate-700 rounded text-[11px] text-slate-300 font-medium border border-slate-700 transition">30 Days</button>
          </div>
          <div class="pt-2 border-t border-slate-800">
            <label class="inline-flex items-center gap-2 cursor-pointer text-slate-300 text-xs">
              <input type="checkbox" id="swal-sync-clean" class="rounded bg-slate-800 border-slate-700 text-brand-600 focus:ring-0">
              <span>🧹 Clean & Resync (Clear old duplicates and rebuild master)</span>
            </label>
          </div>
        </div>
      `,
      icon: 'info',
      showCancelButton: true,
      confirmButtonText: '⚡ Start Live Sync',
      cancelButtonText: 'Cancel',
      confirmButtonColor: '#0284c7',
      focusConfirm: false,
      preConfirm: () => {
        const fromVal = document.getElementById('swal-sync-from')?.value;
        const toVal = document.getElementById('swal-sync-to')?.value;
        const cleanVal = document.getElementById('swal-sync-clean')?.checked;
        if (!fromVal || !toVal) {
          Swal.showValidationMessage('Please select both From Date and To Date');
          return false;
        }
        return { from: fromVal, to: toVal, clean: cleanVal };
      }
    });

    if (!formValues) return; // Cancelled

    const toDdMmYyyy = (isoStr) => {
      const parts = isoStr.split('-');
      return `${parts[2]}-${parts[1]}-${parts[0]}`;
    };
    const fromDate = toDdMmYyyy(formValues.from);
    const toDate = toDdMmYyyy(formValues.to);
    const isClean = formValues.clean;

    const icon = document.getElementById('sync-icon');
    if (icon) icon.classList.add('animate-spin');

    Swal.fire({
      title: isClean ? '🧹 Clean Resyncing Database...' : '🔄 Connecting to Zapurse MIS API...',
      text: `Syncing range: ${fromDate} to ${toDate} across all services...`,
      allowOutsideClick: false,
      didOpen: () => {
        Swal.showLoading();
      }
    });

    try {
      const res = await Api.get('syncExternalSalesAPI', { 
        fromDate: fromDate, 
        toDate: toDate, 
        clean: isClean ? 'true' : 'false' 
      });
      
      if (window.Api && typeof Api.clearCache === 'function') {
        Api.clearCache();
      }

      Swal.fire({
        icon: res.success ? 'success' : 'warning',
        title: isClean ? 'Clean Resync Completed!' : 'API Sync Completed!',
        html: `
          <div class="text-xs text-left space-y-1">
            <p><strong>Status:</strong> ${res.success ? 'Success' : 'Error'}</p>
            <p><strong>Date Range Synced:</strong> ${fromDate} to ${toDate}</p>
            <p><strong>Processed Rows:</strong> ${res.totalRowsProcessed || 0}</p>
            <p><strong>Clean Records Added:</strong> ${res.recordsAdded || 0}</p>
            <p><strong>Active Clients:</strong> ${res.clientsCount || 0}</p>
            <p class="text-emerald-400 font-semibold mt-2">✓ Master Sales & Analytics Updated!</p>
          </div>
        `,
        confirmButtonText: 'OK, Reload',
        confirmButtonColor: '#0284c7'
      }).then(() => {
        Dashboard.load();
        if (Services.currentService) {
          Services.openService(Services.currentService);
        }
      });
    } catch (err) {
      Swal.fire('Sync Error', err.message, 'error');
    } finally {
      if (icon) icon.classList.remove('animate-spin');
    }
  }
};

// Start application when DOM is ready
window.addEventListener('DOMContentLoaded', () => {
  App.init();
});
