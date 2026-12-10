/**
 * ==============================================================================
 * ZAPURSE FINTECH CRM - DYNAMIC SERVICES VIEW HANDLER (WITH DATE FILTERING,
 * COLUMN SORTING & LIVE ANALYTICS CHARTS)
 * ==============================================================================
 */

const Services = {
  currentService: '',
  allServiceSales: [],
  filteredServiceSales: [],
  activeDateFilter: 'yesterday', // 'yesterday' (Default) | 'custom' | 'all'
  systemYesterdayDate: '',
  systemTodayDate: '',
  customFromDate: '',
  customToDate: '',

  // Column Sorting State
  sortColumn: 'volume',
  sortDirection: 'desc',

  // Trend Chart State
  trendViewMode: 'monthly', // 'monthly' | 'daily'
  salesTrendChartInstance: null,
  clientStatusChartInstance: null,

  cleanSvc(s) {
    const raw = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (raw.includes('MOBILEAPP') || raw.includes('EMITRA')) return 'RISLMOBILEAPP';
    if (raw.includes('AEPS')) return 'ZAPAEPS';
    if (raw === 'RISLUPI') return 'RISLUPI';
    if (raw.includes('UPI')) return 'ZAPUPI';
    if (raw.includes('DMT')) return 'RISLDMT';
    if (raw.includes('RISLRECHARGE')) return 'RISLRECHARGE';
    if (raw.includes('RECHARGE')) return 'ZAPRECHARGE';
    if (raw.includes('B2C')) return 'B2C';
    return raw || 'ZAPAEPS';
  },

  async openService(serviceName) {
    this.currentService = serviceName;
    const targetClean = this.cleanSvc(serviceName);
    App.switchView('services', serviceName);

    // Update bottom nav active state & close mobile drawer if on mobile
    if (window.App) {
      if (typeof App.updateMobileBottomNav === 'function') {
        App.updateMobileBottomNav('services');
      }
      if (typeof App.closeMobileSidebar === 'function') {
        App.closeMobileSidebar();
      }
    }

    // Update screen title badge & headers
    const badge = document.getElementById('current-screen-badge');
    if (badge) badge.textContent = serviceName;
    const title = document.getElementById('service-view-title');
    if (title) title.textContent = serviceName;
    const subtitle = document.getElementById('service-view-subtitle');
    if (subtitle) subtitle.textContent = `Dedicated live monitoring & transactions matrix for ${serviceName}.`;

    // Strictly determine Calendar Today & Calendar Yesterday (No arbitrary fallbacks)
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    this.systemTodayDate = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

    const yDate = new Date(now);
    yDate.setDate(now.getDate() - 1);
    this.systemYesterdayDate = `${yDate.getFullYear()}-${pad(yDate.getMonth() + 1)}-${pad(yDate.getDate())}`;

    // Reset date filter and sorting state to default Yesterday
    this.activeDateFilter = 'yesterday';
    this.customFromDate = '';
    this.customToDate = '';
    this.sortColumn = 'volume';
    this.sortDirection = 'desc';
    this.trendViewMode = 'monthly';

    const fromInput = document.getElementById('service-from-date');
    const toInput = document.getElementById('service-to-date');
    const searchInput = document.getElementById('service-search-input');
    if (fromInput) fromInput.value = this.systemYesterdayDate;
    if (toInput) toInput.value = this.systemYesterdayDate;
    if (searchInput) searchInput.value = '';

    // Elements
    const volElem = document.getElementById('service-view-total-vol');
    const txnsElem = document.getElementById('service-view-total-txns');
    const tbody = document.getElementById('service-sales-tbody');

    // ⚡ ZERO-LATENCY PRE-RENDER: Check cache sources (Dashboard, Memory, SessionStorage)
    let hasPreRendered = false;
    let cachedSales = [];
    if (window.Dashboard && Array.isArray(Dashboard.allSalesData) && Dashboard.allSalesData.length > 0) {
      cachedSales = Dashboard.allSalesData;
    } else if (window.Api && Api._cache && Api._cache['getInitialData'] && Array.isArray(Api._cache['getInitialData'].recentSales)) {
      cachedSales = Api._cache['getInitialData'].recentSales;
    } else {
      try {
        const stored = sessionStorage.getItem('zap_cache_getInitialData');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed && parsed.data && Array.isArray(parsed.data.recentSales)) {
            cachedSales = parsed.data.recentSales;
          }
        }
      } catch (e) {}
    }

    if (cachedSales.length > 0) {
      const immediateSales = cachedSales.filter(s => {
        if (Config.isPaymentGatewayUser(s.clientName, s.mobile)) return false;
        const svc = this.cleanSvc(s.serviceName || serviceName);
        if (svc.includes('MOBILEAPP') || svc.includes('EMITRA')) {
          const st = String(s.status || s.transactionStatus || '').trim().toLowerCase();
          if (st !== 'success' && st !== 'successful' && st !== 'txn_success' && st !== 'completed' && st !== 'done') return false;
        }
        return svc === targetClean;
      });

      if (immediateSales.length > 0) {
        this.allServiceSales = immediateSales;
        this.updatePillUI();
        this.renderFilteredView();
        hasPreRendered = true;
      }
    }

    // Instant KPI pre-render from servicesMatrix if sales list was empty
    if (!hasPreRendered) {
      let matrixList = (window.Dashboard && (Dashboard.servicesMatrix || Dashboard.backendMatrix))
        ? (Dashboard.servicesMatrix || Dashboard.backendMatrix)
        : (window.Api && Api._cache?.['getInitialData']?.servicesMatrix ? Api._cache['getInitialData'].servicesMatrix : []);
      if (!matrixList || matrixList.length === 0) {
        try {
          const stored = sessionStorage.getItem('zap_cache_getInitialData');
          if (stored) {
            const parsed = JSON.parse(stored);
            if (parsed?.data?.servicesMatrix) matrixList = parsed.data.servicesMatrix;
          }
        } catch (e) {}
      }
      let matrixItem = Array.isArray(matrixList) ? matrixList.find(m => this.cleanSvc(m.serviceName) === targetClean) : null;
      if (matrixItem && volElem && txnsElem) {
        const vol = matrixItem.yesterday?.volume || matrixItem.yearly?.volume || 0;
        const cnt = matrixItem.yesterday?.count || matrixItem.yearly?.count || 0;
        volElem.textContent = '₹' + Number(vol).toLocaleString('en-IN');
        txnsElem.textContent = Number(cnt).toLocaleString('en-IN');
      } else {
        if (volElem) volElem.textContent = 'Loading...';
        if (txnsElem) txnsElem.textContent = 'Loading...';
      }

      if (tbody) tbody.innerHTML = `<tr><td colspan="9" class="text-center py-8 text-slate-400 font-medium"><i data-lucide="loader-2" class="w-5 h-5 animate-spin inline mr-2 text-brand-400"></i>Loading live ${serviceName} transactions...</td></tr>`;
      if (window.lucide) lucide.createIcons();
    }

    try {
      let data = await Api.get('getServiceData', { service: serviceName });

      // Fallback if needed
      if (!data || !Array.isArray(data.transactions) || data.transactions.length === 0) {
        if (!hasPreRendered) {
          const initData = await Api.get('getInitialData');
          const filtered = (initData.recentSales || []).filter(s => {
            if (Config.isPaymentGatewayUser(s.clientName, s.mobile)) return false;
            const svc = this.cleanSvc(s.serviceName || serviceName);
            if (svc.includes('MOBILEAPP') || svc.includes('EMITRA')) {
              const st = String(s.status || s.transactionStatus || '').trim().toLowerCase();
              if (st !== 'success' && st !== 'successful' && st !== 'txn_success' && st !== 'completed' && st !== 'done') return false;
            }
            return svc === targetClean;
          });
          let fVol = 0, fTxns = 0;
          filtered.forEach(s => { fVol += Number(s.volume) || 0; fTxns += Number(s.txnCount) || 0; });
          data = {
            serviceName: serviceName,
            totalVolume: fVol,
            totalTxnCount: fTxns,
            transactions: filtered
          };
        }
      }

      if (data && Array.isArray(data.transactions) && data.transactions.length > 0) {
        // Filter out internal Payment Gateway User and non-Success for Emitra Mobile App
        const sales = data.transactions.filter(item => {
          if (Config.isPaymentGatewayUser(item.clientName, item.mobile)) return false;
          const svc = this.cleanSvc(item.serviceName || serviceName);
          if (svc.includes('MOBILEAPP') || svc.includes('EMITRA')) {
            const st = String(item.status || item.transactionStatus || '').trim().toLowerCase();
            if (st !== 'success' && st !== 'successful' && st !== 'txn_success' && st !== 'completed' && st !== 'done') return false;
          }
          return true;
        });

        if (sales.length > 0) {
          this.allServiceSales = sales;
          this.lastServiceData = data;
          this.updatePillUI();
          this.renderFilteredView();
        }
      } else if (!hasPreRendered) {
        this.allServiceSales = [];
        this.renderFilteredView();
      }

    } catch (err) {
      console.error('Error loading service:', err);
      if (!hasPreRendered) {
        if (volElem) volElem.textContent = '₹0';
        if (txnsElem) txnsElem.textContent = '0';
        if (tbody) tbody.innerHTML = `<tr><td colspan="9" class="text-center py-6 text-rose-400 font-medium">Failed to load ${serviceName} data. Check network or reload.</td></tr>`;
      }
    }

    if (window.lucide) lucide.createIcons();
  },

  updatePillUI() {
    const yestBtn = document.getElementById('srv-pill-yesterday');
    if (yestBtn) {
      if (this.activeDateFilter === 'yesterday') {
        yestBtn.className = 'srv-pill-btn active px-3.5 py-1.5 rounded-xl text-xs font-bold bg-brand-600 text-white shadow-md shadow-brand-900/30 hover:bg-brand-500 transition flex items-center gap-1.5 cursor-pointer';
      } else {
        yestBtn.className = 'srv-pill-btn px-3.5 py-1.5 rounded-xl text-xs font-medium text-slate-400 hover:text-white bg-slate-900 border border-slate-700/80 hover:bg-slate-800 transition flex items-center gap-1.5 cursor-pointer';
      }
    }
  },

  async applyQuickFilter(range) {
    this.activeDateFilter = range;
    const fromInput = document.getElementById('service-from-date');
    const toInput = document.getElementById('service-to-date');

    if (range === 'yesterday') {
      if (fromInput) fromInput.value = this.systemYesterdayDate || '';
      if (toInput) toInput.value = this.systemYesterdayDate || '';
      this.customFromDate = '';
      this.customToDate = '';

      if (window.Api && this.systemYesterdayDate) {
        const tbody = document.getElementById('service-sales-tbody');
        if (tbody) {
          tbody.innerHTML = `<tr><td colspan="9" class="text-center py-8 text-slate-400 font-medium"><i data-lucide="loader-2" class="w-5 h-5 animate-spin inline mr-2 text-brand-400"></i>Loading Yesterday's records (${Config.formatDisplayDate(this.systemYesterdayDate)})...</td></tr>`;
          if (window.lucide) lucide.createIcons();
        }
        try {
          const remoteData = await Api.get('getServiceData', {
            service: this.currentService,
            fromDate: this.systemYesterdayDate,
            toDate: this.systemYesterdayDate
          }, { bypassCache: true });

          if (remoteData && Array.isArray(remoteData.transactions)) {
            this.allServiceSales = remoteData.transactions.filter(item => {
              if (Config.isPaymentGatewayUser(item.clientName, item.mobile)) return false;
              const svc = this.cleanSvc(item.serviceName || this.currentService);
              if (svc.includes('MOBILEAPP') || svc.includes('EMITRA')) {
                const st = String(item.status || item.transactionStatus || '').trim().toLowerCase();
                if (st !== 'success' && st !== 'successful' && st !== 'txn_success' && st !== 'completed' && st !== 'done') return false;
              }
              return true;
            });
          }
        } catch (e) {}
      }

    } else if (range === 'all') {
      this.customFromDate = '';
      this.customToDate = '';
      if (fromInput) fromInput.value = '';
      if (toInput) toInput.value = '';

      if (window.Api) {
        const tbody = document.getElementById('service-sales-tbody');
        if (tbody) {
          tbody.innerHTML = `<tr><td colspan="9" class="text-center py-8 text-slate-400 font-medium"><i data-lucide="loader-2" class="w-5 h-5 animate-spin inline mr-2 text-brand-400"></i>Loading all ${this.currentService} records from sheet...</td></tr>`;
          if (window.lucide) lucide.createIcons();
        }
        try {
          const remoteData = await Api.get('getServiceData', {
            service: this.currentService
          }, { bypassCache: true });

          if (remoteData && Array.isArray(remoteData.transactions)) {
            this.allServiceSales = remoteData.transactions.filter(item => {
              if (Config.isPaymentGatewayUser(item.clientName, item.mobile)) return false;
              const svc = this.cleanSvc(item.serviceName || this.currentService);
              if (svc.includes('MOBILEAPP') || svc.includes('EMITRA')) {
                const st = String(item.status || item.transactionStatus || '').trim().toLowerCase();
                if (st !== 'success' && st !== 'successful' && st !== 'txn_success' && st !== 'completed' && st !== 'done') return false;
              }
              return true;
            });
          }
        } catch (e) {}
      }
    }

    this.updatePillUI();
    this.renderFilteredView();
  },

  async applyCustomDateFilter() {
    const fromInput = document.getElementById('service-from-date');
    const toInput = document.getElementById('service-to-date');
    let from = fromInput?.value ? fromInput.value.trim() : '';
    let to = toInput?.value ? toInput.value.trim() : '';

    if (!from && !to) {
      if (window.Swal) {
        Swal.fire('Select Dates', 'Please choose From Date and/or To Date', 'info');
      } else {
        alert('Please choose From Date and/or To Date');
      }
      return;
    }

    // Auto-fill single-sided date selection
    if (from && !to) {
      to = from;
      if (toInput) toInput.value = to;
    } else if (!from && to) {
      from = to;
      if (fromInput) fromInput.value = from;
    }

    // Auto-swap if start date is after end date
    if (from && to && from > to) {
      const temp = from;
      from = to;
      to = temp;
      if (fromInput) fromInput.value = from;
      if (toInput) toInput.value = to;
    }

    this.customFromDate = from;
    this.customToDate = to;
    this.activeDateFilter = 'custom';

    this.updatePillUI();

    const tbody = document.getElementById('service-sales-tbody');
    const dispFrom = Config.formatDisplayDate(from);
    const dispTo = Config.formatDisplayDate(to);
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="9" class="text-center py-8 text-slate-400 font-medium"><i data-lucide="loader-2" class="w-5 h-5 animate-spin inline mr-2 text-brand-400"></i>Filtering live transactions from ${dispFrom} to ${dispTo}...</td></tr>`;
      if (window.lucide) lucide.createIcons();
    }

    // ALWAYS query live backend API for the exact custom date range
    if (window.Api) {
      try {
        const remoteData = await Api.get('getServiceData', {
          service: this.currentService,
          fromDate: from,
          toDate: to
        }, { bypassCache: true });

        if (remoteData && Array.isArray(remoteData.transactions)) {
          const validTxns = remoteData.transactions.filter(item => {
            if (Config.isPaymentGatewayUser(item.clientName, item.mobile)) return false;
            const svc = this.cleanSvc(item.serviceName || this.currentService);
            if (svc.includes('MOBILEAPP') || svc.includes('EMITRA')) {
              const st = String(item.status || item.transactionStatus || '').trim().toLowerCase();
              if (st !== 'success' && st !== 'successful' && st !== 'txn_success' && st !== 'completed' && st !== 'done') return false;
            }
            return true;
          });

          this.allServiceSales = validTxns;
        }
      } catch (e) {
        console.warn('Could not fetch custom date range from API:', e);
      }
    }

    this.renderFilteredView();
  },

  resetFilter() {
    const fromInput = document.getElementById('service-from-date');
    const toInput = document.getElementById('service-to-date');
    const searchInput = document.getElementById('service-search-input');
    if (fromInput) fromInput.value = this.systemYesterdayDate || '';
    if (toInput) toInput.value = this.systemYesterdayDate || '';
    if (searchInput) searchInput.value = '';

    this.customFromDate = '';
    this.customToDate = '';
    this.activeDateFilter = 'yesterday';
    this.sortColumn = 'volume';
    this.sortDirection = 'desc';
    this.applyQuickFilter('yesterday');
  },

  filterTable() {
    this.renderFilteredView();
  },

  // ==========================================
  // TABLE SORTING
  // ==========================================
  sortTable(column) {
    if (this.sortColumn === column) {
      this.sortDirection = this.sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortColumn = column;
      if (column === 'volume' || column === 'txnCount' || column === 'date') {
        this.sortDirection = 'desc';
      } else {
        this.sortDirection = 'asc';
      }
    }
    this.renderFilteredView();
  },

  updateSortIcons() {
    const columns = ['date', 'clientId', 'clientName', 'mobile', 'parentName', 'parentMobile', 'txnCount', 'volume'];
    columns.forEach(col => {
      const icon = document.getElementById(`sort-icon-${col}`);
      if (icon) {
        if (col === this.sortColumn) {
          icon.setAttribute('data-lucide', this.sortDirection === 'asc' ? 'arrow-up' : 'arrow-down');
          icon.className = 'w-3.5 h-3.5 text-brand-400 sort-icon';
        } else {
          icon.setAttribute('data-lucide', 'arrow-up-down');
          icon.className = 'w-3.5 h-3.5 text-slate-500 sort-icon';
        }
      }
    });
    if (window.lucide) {
      lucide.createIcons();
    }
  },

  // ==========================================
  // TREND CHART VIEW TOGGLE (MONTHLY / DAILY)
  // ==========================================
  switchTrendView(mode) {
    this.trendViewMode = mode;
    const monthlyBtn = document.getElementById('srv-trend-view-monthly');
    const dailyBtn = document.getElementById('srv-trend-view-daily');
    if (monthlyBtn && dailyBtn) {
      if (mode === 'monthly') {
        monthlyBtn.className = 'px-2.5 py-1 text-xs rounded-lg bg-brand-600 text-white font-semibold transition cursor-pointer';
        dailyBtn.className = 'px-2.5 py-1 text-xs rounded-lg text-slate-400 hover:text-white font-medium transition cursor-pointer';
      } else {
        dailyBtn.className = 'px-2.5 py-1 text-xs rounded-lg bg-brand-600 text-white font-semibold transition cursor-pointer';
        monthlyBtn.className = 'px-2.5 py-1 text-xs rounded-lg text-slate-400 hover:text-white font-medium transition cursor-pointer';
      }
    }
    this.renderSalesTrendChart();
  },

  // ==========================================
  // SALES TREND CHART (MONTH-WISE / DAILY)
  // ==========================================
  renderSalesTrendChart() {
    const canvas = document.getElementById('serviceSalesTrendChart');
    if (!canvas) return;

    if (this.salesTrendChartInstance) {
      this.salesTrendChartInstance.destroy();
      this.salesTrendChartInstance = null;
    }

    const mode = this.trendViewMode || 'monthly';
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    let labels = [];
    let values = [];

    if (mode === 'monthly') {
      const monthlyMap = {};
      (this.allServiceSales || []).forEach(s => {
        const iso = Config.toIsoDate(s.isoDate || s.date);
        if (!iso || iso.length < 7) return;
        const ym = iso.substring(0, 7);
        monthlyMap[ym] = (monthlyMap[ym] || 0) + (Number(s.volume) || 0);
      });

      const sortedYm = Object.keys(monthlyMap).sort();

      if (sortedYm.length === 0) {
        const now = new Date();
        for (let i = 5; i >= 0; i--) {
          const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
          labels.push(`${monthNames[d.getMonth()]} ${d.getFullYear()}`);
          values.push(0);
        }
      } else if (sortedYm.length === 1) {
        const [singleYear, singleMonth] = sortedYm[0].split('-').map(Number);
        for (let i = 5; i >= 0; i--) {
          const d = new Date(singleYear, (singleMonth - 1) - i, 1);
          const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
          labels.push(`${monthNames[d.getMonth()]} ${d.getFullYear()}`);
          values.push(monthlyMap[ym] || 0);
        }
      } else {
        const [startYear, startMonth] = sortedYm[0].split('-').map(Number);
        const [endYear, endMonth] = sortedYm[sortedYm.length - 1].split('-').map(Number);

        let currYear = startYear;
        let currMonth = startMonth;
        while (currYear < endYear || (currYear === endYear && currMonth <= endMonth)) {
          const ym = `${currYear}-${String(currMonth).padStart(2, '0')}`;
          labels.push(`${monthNames[currMonth - 1]} ${currYear}`);
          values.push(monthlyMap[ym] || 0);

          currMonth++;
          if (currMonth > 12) {
            currMonth = 1;
            currYear++;
          }
        }
      }
    } else {
      // Daily mode
      const dailyMap = {};
      const salesSource = (this.filteredServiceSales && this.filteredServiceSales.length > 0)
        ? this.filteredServiceSales
        : this.allServiceSales;

      salesSource.forEach(s => {
        const iso = Config.toIsoDate(s.isoDate || s.date);
        if (!iso) return;
        dailyMap[iso] = (dailyMap[iso] || 0) + (Number(s.volume) || 0);
      });

      const sortedDates = Object.keys(dailyMap).sort();
      if (sortedDates.length === 0) {
        const now = new Date();
        for (let i = 6; i >= 0; i--) {
          const d = new Date(now);
          d.setDate(now.getDate() - i);
          labels.push(`${d.getDate()} ${monthNames[d.getMonth()]}`);
          values.push(0);
        }
      } else {
        const displayDates = sortedDates.slice(-15);
        displayDates.forEach(dt => {
          const [y, m, d] = dt.split('-').map(Number);
          labels.push(`${d} ${monthNames[m - 1]}`);
          values.push(dailyMap[dt] || 0);
        });
      }
    }

    const isLight = document.documentElement.classList.contains('light');
    const gridColor = isLight ? '#e2e8f0' : '#1e293b';
    const tickColor = isLight ? '#64748b' : '#94a3b8';
    const tooltipBg = isLight ? '#ffffff' : '#0f172a';
    const tooltipBorder = isLight ? '#cbd5e1' : '#334155';
    const tooltipTitle = isLight ? '#0f172a' : '#f8fafc';
    const tooltipBody = isLight ? '#475569' : '#94a3b8';

    this.salesTrendChartInstance = new Chart(canvas, {
      type: 'line',
      data: {
        labels: labels,
        datasets: [{
          label: `${this.currentService} Sales`,
          data: values,
          borderColor: '#0284c7',
          backgroundColor: isLight ? 'rgba(2, 132, 199, 0.12)' : 'rgba(14, 165, 233, 0.15)',
          borderWidth: 2.5,
          tension: 0.35,
          fill: true,
          pointBackgroundColor: '#ffffff',
          pointBorderColor: '#0284c7',
          pointBorderWidth: 2,
          pointRadius: 4,
          pointHoverRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: tooltipBg,
            borderColor: tooltipBorder,
            borderWidth: 1,
            titleColor: tooltipTitle,
            bodyColor: tooltipBody,
            padding: 10,
            cornerRadius: 10,
            callbacks: {
              label: function(context) {
                return ' Sales: ₹' + Number(context.raw || 0).toLocaleString('en-IN');
              }
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: tickColor, font: { size: 10, weight: '500' } }
          },
          y: {
            beginAtZero: true,
            grid: { color: gridColor, drawBorder: false },
            ticks: {
              color: tickColor,
              font: { size: 10 },
              callback: function(value) {
                if (value >= 10000000) return '₹' + (value / 10000000).toFixed(1) + 'Cr';
                if (value >= 100000) return '₹' + (value / 100000).toFixed(1) + 'L';
                if (value >= 1000) return '₹' + (value / 1000).toFixed(0) + 'K';
                return '₹' + value;
              }
            }
          }
        }
      }
    });
  },

  // ==========================================
  // CLIENT STATUS PIE/DONUT CHART (ACTIVE VS INACTIVE)
  // ==========================================
  renderClientStatusChart() {
    const canvas = document.getElementById('serviceClientStatusChart');
    if (!canvas) return;

    if (this.clientStatusChartInstance) {
      this.clientStatusChartInstance.destroy();
      this.clientStatusChartInstance = null;
    }

    // 1. Active clients: distinct transacting merchants in current filtered view
    const activeIds = new Set();
    const sourceList = (this.filteredServiceSales && this.filteredServiceSales.length > 0)
      ? this.filteredServiceSales
      : this.allServiceSales;

    (sourceList || []).forEach(s => {
      const id = s.clientId || s.mobile || s.clientName;
      if (id && Number(s.volume) > 0) {
        activeIds.add(id);
      }
    });
    const activeCount = activeIds.size;

    // 2. Gather all unique merchants who have ever transacted in this service across allServiceSales
    const allServiceMerchantIds = new Set();
    if (Array.isArray(this.allServiceSales)) {
      this.allServiceSales.forEach(s => {
        const id = s.clientId || s.mobile || s.clientName;
        if (id) allServiceMerchantIds.add(id);
      });
    }

    // 3. Check registered clients for this service from Dashboard or Calling
    let serviceClientsFromBase = 0;
    const checkList = (window.Dashboard && Array.isArray(Dashboard.rawClients) && Dashboard.rawClients.length > 0)
      ? Dashboard.rawClients
      : (window.Calling && Array.isArray(Calling.currentClientList) && Calling.currentClientList.length > 0)
        ? Calling.currentClientList
        : [];

    if (checkList.length > 0) {
      const targetClean = this.cleanSvc(this.currentService);
      const svcMatches = checkList.filter(c => this.cleanSvc(c.primaryService || '') === targetClean);
      serviceClientsFromBase = svcMatches.length;
    }

    let backendTotal = 0;
    if (this.lastServiceData && this.lastServiceData.totalClients) {
      backendTotal = Number(this.lastServiceData.totalClients);
    }

    // Total client base: prefer backend total, historical service base, or registered base
    let totalClients = Math.max(backendTotal, allServiceMerchantIds.size, serviceClientsFromBase, activeCount);
    if (totalClients === 0) totalClients = activeCount || 1;
    let inactiveCount = Math.max(0, totalClients - activeCount);

    const activePct = totalClients > 0 ? ((activeCount / totalClients) * 100).toFixed(1) : '0';
    const inactivePct = totalClients > 0 ? ((inactiveCount / totalClients) * 100).toFixed(1) : '0';

    // Update DOM Badges
    const totalElem = document.getElementById('service-client-status-total');
    const activeElem = document.getElementById('service-status-active-count');
    const inactiveElem = document.getElementById('service-status-inactive-count');

    if (totalElem) totalElem.textContent = `${totalClients} Clients`;
    if (activeElem) activeElem.textContent = `${activeCount} (${activePct}%)`;
    if (inactiveElem) inactiveElem.textContent = `${inactiveCount} (${inactivePct}%)`;

    const isLight = document.documentElement.classList.contains('light');
    const tooltipBg = isLight ? '#ffffff' : '#0f172a';
    const tooltipBorder = isLight ? '#cbd5e1' : '#334155';
    const tooltipTitle = isLight ? '#0f172a' : '#f8fafc';
    const tooltipBody = isLight ? '#475569' : '#94a3b8';

    this.clientStatusChartInstance = new Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: ['Active Clients', 'Inactive Clients'],
        datasets: [{
          data: [activeCount, inactiveCount],
          backgroundColor: ['#10b981', '#f43f5e'],
          borderColor: isLight ? '#ffffff' : '#0f172a',
          borderWidth: 2,
          hoverOffset: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '72%',
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: tooltipBg,
            borderColor: tooltipBorder,
            borderWidth: 1,
            titleColor: tooltipTitle,
            bodyColor: tooltipBody,
            padding: 10,
            cornerRadius: 10,
            callbacks: {
              label: function(context) {
                const val = context.raw || 0;
                const pct = totalClients > 0 ? ((val / totalClients) * 100).toFixed(1) : 0;
                return ` ${context.label}: ${val} (${pct}%)`;
              }
            }
          }
        }
      }
    });
  },

  // ==========================================
  // RENDER FILTERED VIEW & DATA TABLE
  // ==========================================
  renderFilteredView() {
    const query = (document.getElementById('service-search-input')?.value || '').toLowerCase().trim();

    // Filter items
    this.filteredServiceSales = this.allServiceSales.filter(item => {
      const itemDate = Config.toIsoDate(item.isoDate || item.date);

      // Date Range Filter
      if (this.activeDateFilter === 'yesterday') {
        if (this.systemYesterdayDate && itemDate !== this.systemYesterdayDate) return false;
      } else if (this.activeDateFilter === 'today') {
        if (this.systemTodayDate && itemDate !== this.systemTodayDate) return false;
      } else if (this.activeDateFilter === 'custom') {
        if (this.customFromDate && itemDate < this.customFromDate) return false;
        if (this.customToDate && itemDate > this.customToDate) return false;
      }

      // Search Filter
      if (query) {
        const str = `${item.txnId || ''} ${item.clientId || ''} ${item.clientName || ''} ${item.mobile || ''} ${item.parentName || ''} ${item.parentMobile || ''}`.toLowerCase();
        if (!str.includes(query)) return false;
      }

      return true;
    });

    // Column Sorting
    const col = this.sortColumn || 'volume';
    const isAsc = this.sortDirection === 'asc';

    this.filteredServiceSales.sort((a, b) => {
      if (col === 'volume' || col === 'txnCount') {
        const aVal = Number(a[col]) || 0;
        const bVal = Number(b[col]) || 0;
        return isAsc ? aVal - bVal : bVal - aVal;
      }
      if (col === 'date') {
        const aTime = new Date(a.isoDate || a.date).getTime() || 0;
        const bTime = new Date(b.isoDate || b.date).getTime() || 0;
        return isAsc ? aTime - bTime : bTime - aTime;
      }
      const aStr = String(a[col] || '').toLowerCase();
      const bStr = String(b[col] || '').toLowerCase();
      return isAsc ? aStr.localeCompare(bStr) : bStr.localeCompare(aStr);
    });

    // Compute Totals
    let totalVol = 0;
    let totalTxns = 0;

    this.filteredServiceSales.forEach(s => {
      totalVol += Number(s.volume) || 0;
      totalTxns += Number(s.txnCount) || 1;
    });

    // Update Header Metric Cards
    const volElem = document.getElementById('service-view-total-vol');
    const txnsElem = document.getElementById('service-view-total-txns');
    if (volElem) volElem.textContent = '₹' + totalVol.toLocaleString('en-IN');
    if (txnsElem) txnsElem.textContent = totalTxns.toLocaleString('en-IN');

    // Update Date Filter Status Tag
    const filterTag = document.getElementById('service-filter-status-tag');
    if (filterTag) {
      let label = 'All Transactions';
      if (this.activeDateFilter === 'yesterday') {
        const dispYest = Config.formatDisplayDate ? Config.formatDisplayDate(this.systemYesterdayDate) : this.systemYesterdayDate;
        label = `Yesterday (${dispYest})`;
      } else if (this.activeDateFilter === 'today') {
        const dispToday = Config.formatDisplayDate ? Config.formatDisplayDate(this.systemTodayDate) : this.systemTodayDate;
        label = `Today (${dispToday})`;
      } else if (this.activeDateFilter === 'custom') {
        const dispFrom = Config.formatDisplayDate ? Config.formatDisplayDate(this.customFromDate) : this.customFromDate;
        const dispTo = Config.formatDisplayDate ? Config.formatDisplayDate(this.customToDate) : this.customToDate;
        if (dispFrom && dispTo && dispFrom === dispTo) {
          label = dispFrom;
        } else if (dispFrom && dispTo) {
          label = `${dispFrom} to ${dispTo}`;
        } else {
          label = dispFrom || dispTo || 'Custom Range';
        }
      }
      filterTag.textContent = `${label} • ${this.filteredServiceSales.length} records`;
    }

    // Render Charts
    this.renderSalesTrendChart();
    this.renderClientStatusChart();

    // Render Service Transactions Table
    const tbody = document.getElementById('service-sales-tbody');
    if (tbody) {
      if (this.filteredServiceSales.length === 0) {
        let msg = '';
        if (this.activeDateFilter === 'yesterday') {
          const dispYest = Config.formatDisplayDate ? Config.formatDisplayDate(this.systemYesterdayDate) : this.systemYesterdayDate;
          msg = `No records found for Yesterday (${dispYest}).`;
        } else if (this.activeDateFilter === 'custom') {
          const dispFrom = Config.formatDisplayDate ? Config.formatDisplayDate(this.customFromDate) : this.customFromDate;
          const dispTo = Config.formatDisplayDate ? Config.formatDisplayDate(this.customToDate) : this.customToDate;
          msg = `No records found for ${dispFrom === dispTo ? dispFrom : dispFrom + ' to ' + dispTo}.`;
        } else {
          msg = `No records found for ${this.currentService}.`;
        }

        tbody.innerHTML = `<tr><td colspan="9" class="text-center py-8 text-slate-400 font-medium">${msg} <button onclick="Services.applyQuickFilter('all')" class="underline text-brand-400 font-bold ml-1 cursor-pointer">Click here to view all ${this.currentService} records</button></td></tr>`;
      } else {
        tbody.innerHTML = this.filteredServiceSales.map(item => `
          <tr class="hover:bg-slate-800/40 transition border-b border-slate-800/50">
            <td class="py-3 px-3.5 text-slate-300 font-mono whitespace-nowrap text-xs">${item.date || '-'}</td>
            <td class="py-3 px-3.5 font-mono text-brand-400 font-semibold text-xs whitespace-nowrap">${item.clientId || '-'}</td>
            <td class="py-3 px-3.5 font-bold text-white text-xs">${item.clientName || '-'}</td>
            <td class="py-3 px-3.5 text-slate-300 font-mono text-xs whitespace-nowrap">${item.mobile || '-'}</td>
            <td class="py-3 px-3.5 text-slate-300 text-xs">${item.parentName || '-'}</td>
            <td class="py-3 px-3.5 text-slate-400 font-mono text-xs whitespace-nowrap">${item.parentMobile || '-'}</td>
            <td class="py-3 px-3.5 text-right font-mono font-semibold text-xs">${item.txnCount || 1}</td>
            <td class="py-3 px-3.5 text-right font-mono font-bold text-white text-xs whitespace-nowrap">₹${Number(item.volume).toLocaleString('en-IN')}</td>
            <td class="py-3 px-3.5 text-center">
              <button onclick="Calling.openCallModalById('${item.clientId}')" class="px-2.5 py-1 bg-lime-500/10 hover:bg-lime-500/25 text-lime-400 hover:text-white border border-lime-500/30 rounded-lg text-xs font-semibold transition flex items-center gap-1 mx-auto cursor-pointer" title="Call Merchant">
                <i data-lucide="phone" class="w-3 h-3"></i>
                <span>Call</span>
              </button>
            </td>
          </tr>
        `).join('');
      }
    }

    // Update Sort Icons in Table Header
    this.updateSortIcons();
  },

  exportCSV() {
    if (!this.filteredServiceSales || this.filteredServiceSales.length === 0) {
      if (window.Swal) {
        Swal.fire('No Data', 'No transactions to export for current filter', 'info');
      } else {
        alert('No transactions to export for current filter');
      }
      return;
    }

    const headers = ['TransactionDateTime', 'Kiosk ID', 'Client_Name', 'ClientMobileNo', 'Parent_Name', 'Parent Mobile No', 'Service', 'TotalNumberoftransaction', 'Amount'];
    const rows = this.filteredServiceSales.map(d => [
      `"${d.date}"`,
      `"${d.clientId}"`,
      `"${(d.clientName || '').replace(/"/g, '""')}"`,
      `"${d.mobile || ''}"`,
      `"${(d.parentName || '').replace(/"/g, '""')}"`,
      `"${d.parentMobile || ''}"`,
      `"${this.currentService}"`,
      d.txnCount || 1,
      d.volume
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `${this.currentService}_Sales_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
};
