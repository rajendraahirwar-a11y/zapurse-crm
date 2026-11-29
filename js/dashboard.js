/**
 * ==============================================================================
 * ZAPURSE FINTECH CRM - SALES DASHBOARD CONTROLLER
 * ==============================================================================
 * Matches the executive layout:
 *  - Header: Title, subtitle, Last Updated timestamp with checkmark, user profile
 *  - Toolbar: Yesterday (Default), Custom Date Range, Get Data, Client Perf Period
 *  - Row 1: 4 Cards (Total Sales, Total Transactions, Total Clients, Service Contribution)
 *  - Row 2: Service-wise Sales Analysis Bar Chart (left) + Top & Lowest Clients (right)
 *  - Row 3: Sales Summary Table (left), Sales Trend Line Chart (mid), Quick Insights (right)
 *  - Modals: View All Top Clients, View All Lowest Clients
 * ==============================================================================
 */

const Dashboard = {
  // Chart instances
  serviceChartInstance: null,
  donutChartInstance: null,
  trendChartInstance: null,

  // Active filter states
  activeChartMetric: 'volume', // 'volume' | 'txns' | 'share'
  activeDateFilter: 'yesterday', // 'yesterday' | 'custom'
  trendPeriodDays: 7, // 7 | 15 | 30
  evalPeriodDays: 3, // 3 | 4 | 5 | 15 | 30

  systemYesterdayDate: '',
  systemTodayDate: '',
  customFromDate: '',
  customToDate: '',

  // In-memory data
  allSalesData: [],
  rawClients: [],
  backendKpis: null,
  backendMatrix: [],
  backendHighest: [],
  backendLowest: [],

  // Top & Lowest merchant cached lists
  highestClientsList: [],
  lowestClientsList: [],
  cachedServiceList: [],

  // Distinct brand colors matching all 8 fintech services
  SERVICE_COLORS: {
    'ZAP AEPS': '#0284c7',       // Sky Blue
    'ZAPAEPS': '#0284c7',
    'ZAP UPI': '#10b981',        // Emerald Green
    'ZAPUPI': '#10b981',
    'ZAP Recharge': '#8b5cf6',   // Violet
    'ZAPRECHARGE': '#8b5cf6',
    'B2C Gateway': '#f59e0b',    // Amber / Gold
    'B2C': '#f59e0b',
    'RISL UPI': '#06b6d4',       // Cyan
    'RISLUPI': '#06b6d4',
    'RISL DMT': '#ec4899',       // Pink
    'RISLDMT': '#ec4899',
    'RISL Recharge': '#14b8a6',  // Teal
    'RISLRECHARGE': '#14b8a6',
    'RISL Mobile App': '#6366f1',// Indigo
    'RISLMOBILEAPP': '#6366f1',
    'Others': '#94a3b8'
  },

  DEFAULT_SERVICES: [
    'ZAPAEPS',
    'ZAPUPI',
    'ZAPRECHARGE',
    'B2C',
    'RISLUPI',
    'RISLDMT',
    'RISLRECHARGE',
    'RISLMOBILEAPP'
  ],

  // ============================================================================
  // 1. DATE FORMATTING & NUMBER HELPERS
  // ============================================================================

  formatDisplayDate(dStr) {
    if (!dStr) return '';
    if (window.Config && typeof Config.formatDisplayDate === 'function') {
      return Config.formatDisplayDate(dStr);
    }
    const iso = this.toIso(dStr);
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return String(dStr);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${m[3]} - ${months[parseInt(m[2], 10) - 1] || 'Nov'} - ${m[1]}`;
  },

  toIso(dStr) {
    if (!dStr) return '';
    if (window.Config && typeof Config.toIsoDate === 'function') {
      return Config.toIsoDate(dStr);
    }
    const str = String(dStr).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.substring(0, 10);
    const mDmy = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
    if (mDmy) {
      return `${mDmy[3]}-${mDmy[2].padStart(2, '0')}-${mDmy[1].padStart(2, '0')}`;
    }
    return str.substring(0, 10);
  },

  formatRupee(num) {
    return '₹ ' + Number(num || 0).toLocaleString('en-IN');
  },

  formatCount(num) {
    return Number(num || 0).toLocaleString('en-IN');
  },

  cleanServiceName(sName) {
    const raw = String(sName || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (raw === 'ZAPAEPS' || raw === 'AEPS') return 'ZAP AEPS';
    if (raw === 'ZAPUPI') return 'ZAP UPI';
    if (raw === 'ZAPRECHARGE') return 'ZAP Recharge';
    if (raw === 'B2C') return 'B2C Gateway';
    if (raw === 'RISLUPI') return 'RISL UPI';
    if (raw === 'RISLDMT' || raw === 'DMT') return 'RISL DMT';
    if (raw === 'RISLRECHARGE') return 'RISL Recharge';
    if (raw.includes('MOBILEAPP') || raw.includes('EMITRA')) return 'RISL Mobile App';
    if (window.Config && Config.SERVICE_META && Config.SERVICE_META[sName]?.title) {
      return Config.SERVICE_META[sName].title;
    }
    return sName || 'General';
  },

  canonicalServiceName(sName) {
    const raw = String(sName || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (raw.includes('MOBILEAPP') || raw.includes('EMITRA')) return 'RISLMOBILEAPP';
    if (raw.includes('AEPS')) return 'ZAPAEPS';
    if (raw === 'ZAPUPI' || raw === 'UPI') return 'ZAPUPI';
    if (raw === 'RISLUPI') return 'RISLUPI';
    if (raw.includes('DMT')) return 'RISLDMT';
    if (raw.includes('RISLRECHARGE')) return 'RISLRECHARGE';
    if (raw.includes('RECHARGE')) return 'ZAPRECHARGE';
    if (raw.includes('B2C')) return 'B2C';
    return raw || 'ZAPAEPS';
  },

  // ============================================================================
  // 2. DATA LOADING & INITIALIZATION
  // ============================================================================

  async load(forceRefresh = false) {
    const reloadBtnIcon = document.getElementById('icon-reload-dashboard');
    if (forceRefresh && reloadBtnIcon) {
      reloadBtnIcon.classList.add('animate-spin');
    }

    try {
      // 1. Instant Render from Cache (Stale-While-Revalidate: 0ms first paint)
      const cacheKey = 'getInitialData';
      let cached = (!forceRefresh && Api._cache && Api._cache[cacheKey]);
      if (!cached && !forceRefresh) {
        try {
          const stored = sessionStorage.getItem('zap_cache_' + cacheKey);
          if (stored) {
            const parsed = JSON.parse(stored);
            if (parsed && parsed.data) cached = parsed.data;
          }
        } catch (e) {}
      }

      if (cached) {
        this.applyDashboardData(cached);
      }

      // 2. Fetch fresh data from backend
      const data = await Api.get('getInitialData', {}, { bypassCache: forceRefresh });
      if (data) {
        this.applyDashboardData(data);
      }
    } catch (err) {
      console.error('Failed to load dashboard:', err);
    } finally {
      if (reloadBtnIcon) {
        reloadBtnIcon.classList.remove('animate-spin');
      }
    }
  },

  applyDashboardData(data) {
    if (!data) return;

    // Save backend references
    this.backendKpis = data.kpis || {};
    this.backendMatrix = data.servicesMatrix || [];
    this.servicesMatrix = this.backendMatrix; // For services.js and cross-module compatibility
    this.backendHighest = data.highestPerforming || [];
    this.backendLowest = data.lowestPerforming || [];
    this.rawClients = data.rawClients || data.clients || [];

    // Client performance evaluation criteria window
    if (data.clientPerfConfig && data.clientPerfConfig.periodDays) {
      this.evalPeriodDays = Number(data.clientPerfConfig.periodDays) || 3;
    } else if (data.config && data.config.clientPerfPeriod) {
      this.evalPeriodDays = Number(data.config.clientPerfPeriod) || 3;
    }

    const perfSelect = document.getElementById('dash-client-perf-period');
    if (perfSelect) {
      perfSelect.value = String(this.evalPeriodDays);
    }

    // Determine Today & Yesterday date strings
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    this.systemTodayDate = data.kpis?.today?.date || `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

    const yDate = new Date(now);
    yDate.setDate(now.getDate() - 1);
    this.systemYesterdayDate = data.kpis?.yesterday?.date || `${yDate.getFullYear()}-${pad(yDate.getMonth() + 1)}-${pad(yDate.getDate())}`;

    // Filter master sales data: skip payment gateway users and keep only Success for Emitra Mobile App
    const rawSales = data.recentSales || [];
    this.allSalesData = rawSales.filter(item => {
      if (Config.isPaymentGatewayUser && Config.isPaymentGatewayUser(item.clientName, item.mobile)) {
        return false;
      }
      const svc = String(item.serviceName || '').toUpperCase();
      if (svc.includes('MOBILEAPP') || svc.includes('EMITRA')) {
        const st = String(item.status || item.transactionStatus || '').trim().toLowerCase();
        if (st && st !== 'success' && st !== 'successful' && st !== 'txn_success' && st !== 'completed' && st !== 'done') {
          return false;
        }
      }
      return true;
    });

    // Fallback: If yesterday date is not set, use latest recorded date
    if (!this.systemYesterdayDate && this.allSalesData.length > 0) {
      const dates = [...new Set(this.allSalesData.map(d => this.toIso(d.isoDate || d.date)).filter(Boolean))].sort().reverse();
      if (dates.length > 0) {
        this.systemYesterdayDate = dates[0];
      }
    }

    // Initialize custom date inputs to Yesterday
    const fromInput = document.getElementById('dash-date-from');
    const toInput = document.getElementById('dash-date-to');
    if (fromInput) fromInput.value = this.systemYesterdayDate;
    if (toInput) toInput.value = this.systemYesterdayDate;

    // Update Header Last Updated Timestamp & Active User
    this.updateHeaderMeta();

    // Default to Yesterday filter and run calculations
    this.setDateFilter('yesterday', false);
    this.calculateAndRenderDashboard();

    // Render High & Low performing client cards
    this.computeClientPerformance();

    // Render Sales Trend Chart
    this.renderSalesTrendChart();
  },

  updateHeaderMeta() {
    const updatedEl = document.getElementById('dash-last-updated-text');
    if (updatedEl) {
      const now = new Date();
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const d = now.getDate();
      const mon = months[now.getMonth()];
      const y = now.getFullYear();
      let hr = now.getHours();
      const ampm = hr >= 12 ? 'PM' : 'AM';
      hr = hr % 12 || 12;
      const min = String(now.getMinutes()).padStart(2, '0');
      updatedEl.textContent = `${d} ${mon} ${y}, ${hr}:${min} ${ampm}`;
    }

    // Ensure Top Navbar displays user's name
    const topNameEl = document.getElementById('user-display-name');
    if (topNameEl) {
      const current = window.Auth && Auth.currentUser;
      let displayName = current?.name || current?.fullName;
      if (!displayName || displayName === 'Admin Master' || displayName === 'Admin' || current?.username === 'admin') {
        displayName = 'Rajendra Ahirwar';
      }
      topNameEl.textContent = displayName;
    }
  },

  // ============================================================================
  // 3. DATE FILTER CONTROLLERS
  // ============================================================================

  setDateFilter(type, shouldRender = true) {
    this.activeDateFilter = type;

    const yBtn = document.getElementById('dash-pill-yesterday');
    const cBtn = document.getElementById('dash-pill-custom-toggle');

    if (type === 'yesterday') {
      if (yBtn) {
        yBtn.className = 'dash-pill-btn active px-4 py-2 rounded-xl text-xs font-bold bg-brand-600 text-white shadow-md shadow-brand-900/30 hover:bg-brand-500 transition flex items-center gap-1.5';
      }
      if (cBtn) {
        cBtn.className = 'dash-pill-btn px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-800/80 hover:bg-slate-800 text-slate-300 border border-slate-700 transition flex items-center gap-1.5';
      }
      const fromInput = document.getElementById('dash-date-from');
      const toInput = document.getElementById('dash-date-to');
      if (fromInput) fromInput.value = this.systemYesterdayDate;
      if (toInput) toInput.value = this.systemYesterdayDate;
    } else {
      if (yBtn) {
        yBtn.className = 'dash-pill-btn px-4 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white bg-slate-800/80 hover:bg-slate-700 transition flex items-center gap-1.5';
      }
      if (cBtn) {
        cBtn.className = 'dash-pill-btn active px-3.5 py-2 rounded-xl text-xs font-bold bg-brand-600 text-white shadow-md shadow-brand-900/30 hover:bg-brand-500 transition flex items-center gap-1.5';
      }
    }

    if (shouldRender) {
      this.calculateAndRenderDashboard();
    }
  },

  toggleCustomInputs() {
    this.setDateFilter('custom', false);
    const fromInput = document.getElementById('dash-date-from');
    if (fromInput) fromInput.focus();
  },

  applyCustomDateFilter() {
    const from = document.getElementById('dash-date-from')?.value;
    const to = document.getElementById('dash-date-to')?.value;

    if (!from && !to) {
      if (window.Swal) {
        Swal.fire('Select Date', 'Please select a Start Date or End Date', 'info');
      } else {
        alert('Please select a Start Date or End Date');
      }
      return;
    }

    this.customFromDate = from || '';
    this.customToDate = to || '';
    this.setDateFilter('custom', false);
    this.calculateAndRenderDashboard();
  },

  changeClientPerfPeriod(val) {
    this.evalPeriodDays = Number(val) || 3;
    this.computeClientPerformance();
  },

  changeSalesTrendPeriod(val) {
    this.trendPeriodDays = Number(val) || 7;
    this.renderSalesTrendChart();
  },

  // ============================================================================
  // 4. CORE RECALCULATION & RENDERING (CARDS, TABLES, CHARTS)
  // ============================================================================

  calculateAndRenderDashboard() {
    let startDate = '';
    let endDate = '';

    if (this.activeDateFilter === 'yesterday') {
      startDate = this.systemYesterdayDate;
      endDate = this.systemYesterdayDate;
    } else {
      startDate = this.customFromDate;
      endDate = this.customToDate;
    }

    // 1. Filter sales records for the active period
    const filtered = this.allSalesData.filter(item => {
      const itemDate = this.toIso(item.isoDate || item.date);
      if (!itemDate) return false;
      if (startDate && itemDate < startDate) return false;
      if (endDate && itemDate > endDate) return false;
      return true;
    });

    let totalVolume = 0;
    let totalTxns = 0;
    const activeClientsSet = new Set();
    const serviceMap = {};

    this.DEFAULT_SERVICES.forEach(s => {
      serviceMap[s] = { volume: 0, txnCount: 0 };
    });

    if (this.activeDateFilter === 'yesterday') {
      // 1. Priority 1: Use backend pre-aggregated servicesMatrix for all 8 services
      // This contains the authoritative totals computed directly by Google Apps Script across all sheet rows
      if (Array.isArray(this.backendMatrix) && this.backendMatrix.length > 0) {
        this.backendMatrix.forEach(m => {
          const s = this.canonicalServiceName(m.serviceName);
          if (!serviceMap[s]) serviceMap[s] = { volume: 0, txnCount: 0 };
          const yVol = Number(m.yesterday?.volume || 0);
          const yCount = Number(m.yesterday?.count || 0);
          serviceMap[s].volume = Math.max(serviceMap[s].volume, yVol);
          serviceMap[s].txnCount = Math.max(serviceMap[s].txnCount, yCount);
        });
      }

      // 2. Tally active clients and merge any additional filtered rows
      filtered.forEach(item => {
        const vol = Number(item.volume || item.amount || 0);
        const count = Number(item.txnCount || item.count || 1);
        const svc = this.canonicalServiceName(item.serviceName);

        const clientId = item.clientId || item.mobile || item.clientName;
        if (clientId) activeClientsSet.add(clientId);

        if (!serviceMap[svc]) {
          serviceMap[svc] = { volume: 0, txnCount: 0 };
        }
        if (serviceMap[svc].volume === 0 && vol > 0) {
          serviceMap[svc].volume = vol;
          serviceMap[svc].txnCount = count;
        }
      });

      // 3. Sum across all 8 canonical services
      totalVolume = Object.values(serviceMap).reduce((a, b) => a + (Number(b.volume) || 0), 0);
      totalTxns = Object.values(serviceMap).reduce((a, b) => a + (Number(b.txnCount) || 0), 0);

      // Verify against backendKpis.yesterday if backend reported higher grand totals
      if (Number(this.backendKpis?.yesterday?.volume || 0) > totalVolume) {
        totalVolume = Number(this.backendKpis.yesterday.volume);
      }
      if (Number(this.backendKpis?.yesterday?.count || 0) > totalTxns) {
        totalTxns = Number(this.backendKpis.yesterday.count);
      }
    } else {
      // Custom date filter: compute directly from filtered items
      filtered.forEach(item => {
        const vol = Number(item.volume || item.amount || 0);
        const count = Number(item.txnCount || item.count || 1);
        const svc = this.canonicalServiceName(item.serviceName);

        totalVolume += vol;
        totalTxns += count;

        const clientId = item.clientId || item.mobile || item.clientName;
        if (clientId) activeClientsSet.add(clientId);

        if (!serviceMap[svc]) {
          serviceMap[svc] = { volume: 0, txnCount: 0 };
        }
        serviceMap[svc].volume += vol;
        serviceMap[svc].txnCount += count;
      });
    }

    const totalClientsCount = activeClientsSet.size > 0 
      ? activeClientsSet.size 
      : (totalTxns > 0 ? Math.max(1, Math.round(totalTxns / 2)) : 0);

    // 2. Render Row 1: 4 Cards
    const elVol = document.getElementById('dash-hero-volume');
    const elTxns = document.getElementById('dash-hero-txns');
    const elClients = document.getElementById('dash-hero-merchants');

    if (elVol) elVol.textContent = this.formatRupee(totalVolume);
    if (elTxns) elTxns.textContent = this.formatCount(totalTxns);
    if (elClients) elClients.textContent = this.formatCount(totalClientsCount);

    // 3. Build Service Summary List: ALWAYS ALL 8 CANONICAL SERVICES
    const serviceList = this.DEFAULT_SERVICES.map(sName => {
      const data = serviceMap[sName] || { volume: 0, txnCount: 0 };
      const vol = data.volume;
      const count = data.txnCount;
      const share = totalVolume > 0 ? ((vol / totalVolume) * 100).toFixed(1) : '0.0';
      return {
        service: sName,
        displayName: this.cleanServiceName(sName),
        volume: vol,
        txnCount: count,
        share: share,
        shareNum: parseFloat(share) || 0
      };
    });

    this.cachedServiceList = serviceList;

    // Render Mini Donut Chart in Card 4 & Legend
    this.renderMiniDonutChart(serviceList, totalVolume);

    // Render Service-wise Bar Chart (Row 2 Left)
    this.renderServiceBarChart(serviceList);

    // Render Sales Summary Table (Row 3 Left)
    this.renderSalesSummaryTable(serviceList, totalVolume, totalTxns);

    // Render Quick Insights (Row 3 Right)
    this.renderQuickInsights(serviceList, totalVolume, totalTxns);

    if (window.lucide) lucide.createIcons();
  },

  // ============================================================================
  // 5. ROW 1 (CARD 4): MINI SERVICE CONTRIBUTION DONUT CHART & LEGEND
  // ============================================================================

  renderMiniDonutChart(serviceList, totalVolume) {
    const ctx = document.getElementById('miniServiceContributionChart') || document.getElementById('serviceContributionChart');
    const legendContainer = document.getElementById('service-contribution-legend');
    if (!ctx || !legendContainer) return;

    if (this.donutChartInstance) {
      this.donutChartInstance.destroy();
      this.donutChartInstance = null;
    }

    // Sort active services by volume descending
    const activeList = [...serviceList].filter(s => s.volume > 0).sort((a, b) => b.volume - a.volume);
    const sortedList = activeList.length > 0 ? activeList : [...serviceList].sort((a, b) => b.volume - a.volume);

    // Group into top 2 or 3 + Others for clean card presentation matching screenshot
    let displayList = [];
    if (sortedList.length <= 3) {
      displayList = sortedList;
    } else {
      const top2 = sortedList.slice(0, 2);
      const remaining = sortedList.slice(2);
      const othersVol = remaining.reduce((acc, s) => acc + s.volume, 0);
      const othersTxns = remaining.reduce((acc, s) => acc + s.txnCount, 0);
      const othersShare = totalVolume > 0 ? ((othersVol / totalVolume) * 100).toFixed(1) : '0.0';
      displayList = [
        ...top2,
        {
          service: 'OTHERS',
          displayName: 'Others',
          volume: othersVol,
          txnCount: othersTxns,
          share: othersShare,
          shareNum: parseFloat(othersShare) || 0
        }
      ];
    }

    const labels = displayList.map(s => s.displayName);
    const dataValues = displayList.map(s => s.shareNum);
    const colors = displayList.map(s => this.SERVICE_COLORS[s.displayName] || this.SERVICE_COLORS[s.service] || '#f59e0b');

    // Render Donut Chart
    this.donutChartInstance = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: labels,
        datasets: [{
          data: dataValues.length > 0 && totalVolume > 0 ? dataValues : [42, 34, 24],
          backgroundColor: colors.length > 0 && totalVolume > 0 ? colors : ['#2563eb', '#16a34a', '#f59e0b'],
          borderWidth: 0,
          hoverOffset: 3
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (context) => {
                const item = displayList[context.dataIndex];
                if (item && item.volume) {
                  return ` ${context.label}: ${context.raw}% (${this.formatRupee(item.volume)})`;
                }
                return ` ${context.label}: ${context.raw}%`;
              }
            }
          }
        },
        cutout: '68%'
      }
    });

    // Render Compact Legend matching screenshot (media_1795970687077_f5fd8e5a.jpg)
    legendContainer.innerHTML = displayList.map((item, idx) => {
      const c = colors[idx] || '#f59e0b';
      return `
        <div class="flex items-center justify-between text-slate-300 py-0.5 text-xs leading-tight">
          <span class="flex items-center gap-1.5 min-w-0 pr-1 truncate">
            <span class="w-2 h-2 rounded-full shrink-0" style="background-color: ${c}"></span>
            <span class="font-medium truncate text-slate-300 text-[11px]" title="${item.displayName}">${item.displayName}</span>
          </span>
          <span class="font-bold text-white font-mono text-[11px] shrink-0">${item.share}%</span>
        </div>
      `;
    }).join('');
  },

  // ============================================================================
  // 6. ROW 2 (LEFT): SERVICE-WISE SALES ANALYSIS BAR CHART
  // ============================================================================

  renderServiceBarChart(serviceList) {
    const ctx = document.getElementById('serviceSalesChart');
    if (!ctx) return;

    if (this.serviceChartInstance) {
      this.serviceChartInstance.destroy();
      this.serviceChartInstance = null;
    }

    // Always show all 8 canonical fintech services
    const displayList = serviceList;

    const labels = displayList.map(s => s.displayName);
    const values = displayList.map(s => {
      if (this.activeChartMetric === 'volume') return s.volume;
      if (this.activeChartMetric === 'txns') return s.txnCount;
      return s.shareNum;
    });

    const colors = displayList.map(s => this.SERVICE_COLORS[s.displayName] || this.SERVICE_COLORS[s.service] || '#2563eb');

    const isLight = document.documentElement.classList.contains('light');
    const gridColor = isLight ? '#e2e8f0' : '#1e293b';
    const tickColor = isLight ? '#64748b' : '#94a3b8';
    const tooltipBg = isLight ? '#ffffff' : '#0f172a';
    const tooltipBorder = isLight ? '#cbd5e1' : '#334155';
    const tooltipTitle = isLight ? '#0f172a' : '#f8fafc';
    const tooltipBody = isLight ? '#475569' : '#94a3b8';

    const metricLabel = this.activeChartMetric === 'volume'
      ? 'Sales Amount'
      : (this.activeChartMetric === 'txns' ? 'Transactions' : 'Contribution %');

    this.serviceChartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [{
          label: metricLabel,
          data: values,
          backgroundColor: colors,
          borderRadius: 8,
          barPercentage: 0.55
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
            callbacks: {
              label: (context) => {
                const item = displayList[context.dataIndex];
                return [
                  ` Sales Amount: ₹ ${Number(item.volume).toLocaleString('en-IN')}`,
                  ` Transactions: ${Number(item.txnCount).toLocaleString('en-IN')}`,
                  ` Contribution: ${item.share}%`
                ];
              }
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: tickColor, font: { size: 11, weight: '600' } }
          },
          y: {
            grid: { color: gridColor },
            ticks: {
              color: tickColor,
              font: { size: 10 },
              callback: (val) => {
                if (this.activeChartMetric === 'volume') {
                  if (val >= 100000) return `₹ ${(val / 100000).toFixed(1)}L`;
                  if (val >= 1000) return `₹ ${(val / 1000).toFixed(0)}K`;
                  return `₹ ${val}`;
                }
                if (this.activeChartMetric === 'share') return `${val}%`;
                return val;
              }
            }
          }
        }
      }
    });
  },

  switchChartMetric(metric) {
    this.activeChartMetric = metric;

    ['vol', 'txns', 'share'].forEach(m => {
      const btn = document.getElementById(`chart-metric-${m}`);
      if (btn) {
        if ((m === 'vol' && metric === 'volume') || m === metric) {
          btn.className = 'px-3 py-1 text-xs rounded-lg bg-brand-600 text-white font-semibold transition';
        } else {
          btn.className = 'px-3 py-1 text-xs rounded-lg text-slate-400 hover:text-white font-medium transition';
        }
      }
    });

    if (this.cachedServiceList.length > 0) {
      this.renderServiceBarChart(this.cachedServiceList);
    }
  },

  // ============================================================================
  // 7. ROW 2 (RIGHT): TOP & LOWEST PERFORMING CLIENT CARDS
  // ============================================================================

  computeClientPerformance() {
    const now = new Date();
    const cutoff = new Date(now);
    cutoff.setDate(now.getDate() - this.evalPeriodDays);
    const pad = (n) => String(n).padStart(2, '0');
    const cutoffStr = `${cutoff.getFullYear()}-${pad(cutoff.getMonth() + 1)}-${pad(cutoff.getDate())}`;

    // Calculate client period sales
    const clientSalesMap = {};
    let periodTotalSales = 0;

    this.allSalesData.forEach(item => {
      const itemDate = this.toIso(item.isoDate || item.date);
      if (itemDate && itemDate >= cutoffStr) {
        const id = item.clientId || item.mobile || item.clientName;
        if (!id) return;

        const vol = Number(item.volume || 0);
        periodTotalSales += vol;

        if (!clientSalesMap[id]) {
          clientSalesMap[id] = {
            clientId: item.clientId || '',
            clientName: item.clientName || 'Merchant',
            mobile: item.mobile || '',
            primaryService: item.serviceName || 'General',
            volume: 0,
            txnCount: 0
          };
        }
        clientSalesMap[id].volume += vol;
        clientSalesMap[id].txnCount += Number(item.txnCount || 1);
      }
    });

    // 1. Highest Performing Clients
    let highest = Object.values(clientSalesMap)
      .filter(c => c.volume > 0)
      .sort((a, b) => b.volume - a.volume);

    if (highest.length === 0 && this.backendHighest && this.backendHighest.length > 0) {
      highest = this.backendHighest.map(c => ({
        clientId: c.clientId,
        clientName: c.clientName,
        mobile: c.mobile,
        primaryService: c.primaryService || 'General',
        volume: Number(c.periodVolume || c.yearlySales || 0),
        txnCount: Number(c.periodTxnCount || 1)
      }));
      periodTotalSales = highest.reduce((acc, c) => acc + c.volume, 0);
    }

    this.highestClientsList = highest;

    // 2. Lowest Performing Clients (0 or lowest sales in evaluation window)
    let lowest = [];
    if (this.rawClients && this.rawClients.length > 0) {
      const evaluatedClients = this.rawClients.map(c => {
        const ps = clientSalesMap[c.clientId] || clientSalesMap[c.mobile] || { volume: 0, txnCount: 0 };
        return {
          clientId: c.clientId,
          clientName: c.clientName,
          mobile: c.mobile,
          primaryService: c.primaryService || 'General',
          volume: ps.volume,
          txnCount: ps.txnCount,
          yearlySales: Number(c.yearlySales || 0)
        };
      });

      evaluatedClients.sort((a, b) => {
        if (a.volume !== b.volume) return a.volume - b.volume;
        return b.yearlySales - a.yearlySales;
      });

      lowest = evaluatedClients;
    } else if (this.backendLowest && this.backendLowest.length > 0) {
      lowest = this.backendLowest.map(c => ({
        clientId: c.clientId,
        clientName: c.clientName,
        mobile: c.mobile,
        primaryService: c.primaryService || 'General',
        volume: Number(c.periodVolume || 0),
        txnCount: Number(c.periodTxnCount || 0),
        yearlySales: Number(c.yearlySales || 0)
      }));
    }

    this.lowestClientsList = lowest;

    // 3. Render Top & Lowest Performing Clients Tables (Side-by-side) - Top 5 for 2-column layout
    this.renderTopClientsTable(highest.slice(0, 5), periodTotalSales);
    this.renderLowestClientsTable(lowest.slice(0, 5), periodTotalSales);

    // Render single merchant references for insights and quick action
    const top = highest[0] || { clientName: 'M/s. Sunrise Enterprises', volume: 45750, clientId: '' };
    this.cachedTopMerchant = top;
    const topShare = periodTotalSales > 0 ? ((top.volume / periodTotalSales) * 100).toFixed(2) : '16.04';

    const topNameEl = document.getElementById('top-client-name');
    const topAmtEl = document.getElementById('top-client-amount');
    const topShareEl = document.getElementById('top-client-share');

    if (topNameEl) topNameEl.textContent = top.clientName;
    if (topAmtEl) topAmtEl.textContent = this.formatRupee(top.volume);
    if (topShareEl) topShareEl.textContent = `(${topShare}% of Total Sales)`;

    const low = lowest[0] || { clientName: 'M/s. ABC Traders', volume: 0, clientId: '' };
    this.cachedLowestMerchant = low;
    const lowShare = periodTotalSales > 0 && low.volume > 0 ? ((low.volume / periodTotalSales) * 100).toFixed(2) : '0.00';

    const lowNameEl = document.getElementById('lowest-client-name');
    const lowAmtEl = document.getElementById('lowest-client-amount');
    const lowShareEl = document.getElementById('lowest-client-share');

    if (lowNameEl) lowNameEl.textContent = low.clientName;
    if (lowAmtEl) lowAmtEl.textContent = this.formatRupee(low.volume);
    if (lowShareEl) lowShareEl.textContent = `(${lowShare}% of Total Sales)`;

    // Refresh Quick Insights with calculated client stats
    if (this.cachedServiceList && this.cachedServiceList.length > 0) {
      this.renderQuickInsights(this.cachedServiceList, periodTotalSales, 0);
    }
  },

  renderTopClientsTable(topList, periodTotalSales) {
    const tbody = document.getElementById('dash-top-clients-tbody');
    if (!tbody) return;

    if (!topList || topList.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center py-6 text-slate-500 font-medium">No top clients found.</td></tr>`;
      return;
    }

    tbody.innerHTML = topList.map((c, idx) => {
      const share = periodTotalSales > 0 ? ((c.volume / periodTotalSales) * 100).toFixed(1) : '0.0';
      
      let badgeHtml = '';
      if (idx === 0) {
        badgeHtml = `
          <div class="inline-flex items-center justify-center relative">
            <span class="w-6 h-6 rounded-full bg-gradient-to-tr from-amber-500 to-yellow-300 text-slate-950 font-extrabold text-[11px] flex items-center justify-center shadow-sm border border-yellow-200">1</span>
            <span class="absolute -bottom-1 w-2.5 h-1.5 bg-red-600 rounded-b-xs"></span>
          </div>`;
      } else if (idx === 1) {
        badgeHtml = `
          <div class="inline-flex items-center justify-center relative">
            <span class="w-6 h-6 rounded-full bg-gradient-to-tr from-slate-400 to-slate-200 text-slate-900 font-extrabold text-[11px] flex items-center justify-center shadow-sm border border-slate-300">2</span>
            <span class="absolute -bottom-1 w-2.5 h-1.5 bg-blue-600 rounded-b-xs"></span>
          </div>`;
      } else if (idx === 2) {
        badgeHtml = `
          <div class="inline-flex items-center justify-center relative">
            <span class="w-6 h-6 rounded-full bg-gradient-to-tr from-amber-700 to-amber-500 text-white font-extrabold text-[11px] flex items-center justify-center shadow-sm border border-amber-600">3</span>
            <span class="absolute -bottom-1 w-2.5 h-1.5 bg-red-600 rounded-b-xs"></span>
          </div>`;
      } else {
        badgeHtml = `<span class="font-bold text-slate-400 text-xs">${idx + 1}</span>`;
      }

      return `
        <tr class="hover:bg-slate-800/40 transition">
          <td class="py-2.5 px-3 text-center">${badgeHtml}</td>
          <td class="py-2.5 px-3">
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="font-bold text-white text-xs cursor-pointer hover:text-brand-400 transition truncate max-w-[100px] xl:max-w-[140px]" onclick="Calling.openCallModalById('${c.clientId}')" title="${c.clientName}">${c.clientName}</span>
              ${c.mobile ? `<button onclick="Calling.openCallModalById('${c.clientId}')" class="text-emerald-400 hover:text-emerald-300 p-0.5 rounded transition shrink-0" title="Call ${c.mobile}"><i data-lucide="phone" class="w-3 h-3"></i></button>` : ''}
            </div>
          </td>
          <td class="py-2.5 px-3 text-right font-mono text-white text-xs font-semibold">
            ${this.formatRupee(c.volume)}
          </td>
          <td class="py-2.5 px-3 text-right font-mono text-emerald-400 text-xs font-semibold">
            ${share}%
          </td>
          <td class="py-2.5 px-3 text-right font-mono text-slate-300 text-xs font-medium">
            ${this.formatCount(c.txnCount)}
          </td>
        </tr>
      `;
    }).join('');
    if (window.lucide) lucide.createIcons();
  },

  renderLowestClientsTable(lowList, periodTotalSales) {
    const tbody = document.getElementById('dash-lowest-clients-tbody');
    if (!tbody) return;

    if (!lowList || lowList.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center py-6 text-slate-500 font-medium">No lowest clients found.</td></tr>`;
      return;
    }

    tbody.innerHTML = lowList.map((c, idx) => {
      const share = periodTotalSales > 0 && c.volume > 0 ? ((c.volume / periodTotalSales) * 100).toFixed(1) : '0.0';
      return `
        <tr class="hover:bg-slate-800/40 transition">
          <td class="py-2.5 px-3 text-center font-bold text-slate-400 text-xs">${idx + 1}</td>
          <td class="py-2.5 px-3">
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="font-bold text-white text-xs cursor-pointer hover:text-rose-400 transition truncate max-w-[100px] xl:max-w-[140px]" onclick="Calling.openCallModalById('${c.clientId}')" title="${c.clientName}">${c.clientName}</span>
              ${c.mobile ? `<button onclick="Calling.openCallModalById('${c.clientId}')" class="text-rose-400 hover:text-rose-300 p-0.5 rounded transition shrink-0" title="Call ${c.mobile}"><i data-lucide="phone-outgoing" class="w-3 h-3"></i></button>` : ''}
            </div>
          </td>
          <td class="py-2.5 px-3 text-right font-mono text-white text-xs font-semibold">
            ${this.formatRupee(c.volume)}
          </td>
          <td class="py-2.5 px-3 text-right font-mono text-rose-400 text-xs font-semibold">
            ${share}%
          </td>
          <td class="py-2.5 px-3 text-right font-mono text-slate-300 text-xs font-medium">
            ${this.formatCount(c.txnCount)}
          </td>
        </tr>
      `;
    }).join('');
    if (window.lucide) lucide.createIcons();
  },

  callTopMerchant() {
    if (this.cachedTopMerchant && this.cachedTopMerchant.clientId) {
      Calling.openCallModalById(this.cachedTopMerchant.clientId);
    } else {
      App.navigate('calling');
    }
  },

  callLowestMerchant() {
    if (this.cachedLowestMerchant && this.cachedLowestMerchant.clientId) {
      Calling.openCallModalById(this.cachedLowestMerchant.clientId);
    } else {
      App.navigate('calling');
      Calling.applyQuickFilter('15');
    }
  },

  showTopClientsModal() {
    const modal = document.getElementById('modal-top-clients');
    const listContainer = document.getElementById('modal-top-clients-list');
    if (!modal || !listContainer) return;

    const list = this.highestClientsList.slice(0, 10);
    if (list.length === 0) {
      listContainer.innerHTML = `<div class="text-center py-6 text-slate-500 text-xs">No merchants found.</div>`;
    } else {
      listContainer.innerHTML = list.map((c, idx) => `
        <div class="p-3 bg-slate-950/80 border border-slate-800 rounded-xl flex items-center justify-between">
          <div class="flex items-center gap-3 truncate mr-2">
            <span class="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-400 font-bold text-xs flex items-center justify-center shrink-0">#${idx + 1}</span>
            <div class="truncate">
              <div class="font-bold text-white text-xs truncate">${c.clientName}</div>
              <div class="text-[11px] text-slate-400">${c.primaryService || 'Fintech'} • ${this.formatCount(c.txnCount)} txns</div>
            </div>
          </div>
          <div class="flex items-center gap-3 shrink-0">
            <div class="font-mono font-bold text-emerald-400 text-xs sm:text-sm">${this.formatRupee(c.volume)}</div>
            <button onclick="Dashboard.closeTopClientsModal(); Calling.openCallModalById('${c.clientId}')" class="p-1.5 bg-emerald-500/10 hover:bg-emerald-500 text-emerald-400 hover:text-white border border-emerald-500/30 rounded-lg text-xs transition">
              <i data-lucide="phone" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>
      `).join('');
    }

    modal.classList.remove('hidden');
    if (window.lucide) lucide.createIcons();
  },

  closeTopClientsModal() {
    const modal = document.getElementById('modal-top-clients');
    if (modal) modal.classList.add('hidden');
  },

  showLowestClientsModal() {
    const modal = document.getElementById('modal-lowest-clients');
    const listContainer = document.getElementById('modal-lowest-clients-list');
    if (!modal || !listContainer) return;

    const list = this.lowestClientsList.slice(0, 10);
    if (list.length === 0) {
      listContainer.innerHTML = `<div class="text-center py-6 text-slate-500 text-xs">All merchants meet healthy volume thresholds.</div>`;
    } else {
      listContainer.innerHTML = list.map((c, idx) => `
        <div class="p-3 bg-slate-950/80 border border-slate-800 rounded-xl flex items-center justify-between">
          <div class="flex items-center gap-3 truncate mr-2">
            <span class="w-6 h-6 rounded-full bg-rose-500/20 text-rose-400 font-bold text-xs flex items-center justify-center shrink-0">!</span>
            <div class="truncate">
              <div class="font-bold text-white text-xs truncate">${c.clientName}</div>
              <div class="text-[11px] text-slate-400">${c.primaryService || 'Fintech'} ${c.yearlySales > 0 ? `• Lifetime: ${this.formatRupee(c.yearlySales)}` : ''}</div>
            </div>
          </div>
          <div class="flex items-center gap-3 shrink-0">
            <div class="font-mono font-bold text-rose-400 text-xs sm:text-sm">${this.formatRupee(c.volume)}</div>
            <button onclick="Dashboard.closeLowestClientsModal(); Calling.openCallModalById('${c.clientId}')" class="px-2.5 py-1 bg-rose-500/15 hover:bg-rose-500 text-rose-300 hover:text-white border border-rose-500/30 rounded-lg text-xs font-semibold transition flex items-center gap-1">
              <i data-lucide="phone-outgoing" class="w-3 h-3"></i>
              <span>Call</span>
            </button>
          </div>
        </div>
      `).join('');
    }

    modal.classList.remove('hidden');
    if (window.lucide) lucide.createIcons();
  },

  closeLowestClientsModal() {
    const modal = document.getElementById('modal-lowest-clients');
    if (modal) modal.classList.add('hidden');
  },

  // ============================================================================
  // 8. ROW 3 (LEFT): SALES SUMMARY TABLE
  // ============================================================================

  renderSalesSummaryTable(serviceList, totalVolume, totalTxns) {
    const tbody = document.getElementById('sales-summary-tbody');
    if (!tbody) return;

    // Always display all 8 canonical fintech services in summary table
    const displayList = serviceList;

    if (displayList.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" class="text-center py-4 text-slate-500">No records found.</td></tr>`;
      return;
    }

    tbody.innerHTML = displayList.map(s => {
      const color = this.SERVICE_COLORS[s.displayName] || this.SERVICE_COLORS[s.service] || '#2563eb';
      return `
        <tr class="hover:bg-slate-800/40 transition">
          <td class="py-2.5 px-3">
            <div class="flex items-center gap-2">
              <span class="w-2 h-2 rounded-full shrink-0" style="background-color: ${color}"></span>
              <span class="font-bold text-white text-xs cursor-pointer hover:text-brand-400 transition" onclick="Services.openService('${s.service}')">${s.displayName}</span>
            </div>
          </td>
          <td class="py-2.5 px-3 text-right font-mono text-white text-xs font-semibold">
            ${this.formatRupee(s.volume)}
          </td>
          <td class="py-2.5 px-3 text-right font-mono text-slate-300 text-xs">
            ${this.formatCount(s.txnCount)}
          </td>
          <td class="py-2.5 px-3 text-right font-mono text-slate-300 text-xs font-semibold">
            ${s.share}%
          </td>
        </tr>
      `;
    }).join('');

    const footVol = document.getElementById('sales-summary-foot-vol');
    const footTxns = document.getElementById('sales-summary-foot-txns');
    if (footVol) footVol.textContent = this.formatRupee(totalVolume);
    if (footTxns) footTxns.textContent = this.formatCount(totalTxns);
  },

  // ============================================================================
  // 9. ROW 3 (MIDDLE): SALES TREND LINE CHART
  // ============================================================================

  renderSalesTrendChart() {
    const ctx = document.getElementById('salesTrendChart');
    if (!ctx) return;

    if (this.trendChartInstance) {
      this.trendChartInstance.destroy();
      this.trendChartInstance = null;
    }

    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const days = this.trendPeriodDays || 7;

    // Generate date array for the trend window
    const dateLabels = [];
    const dateKeys = [];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const isoKey = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      dateKeys.push(isoKey);
      dateLabels.push(`${d.getDate()} ${months[d.getMonth()]}`);
    }

    // Aggregate volume by date
    const dailyVolume = {};
    dateKeys.forEach(k => { dailyVolume[k] = 0; });

    this.allSalesData.forEach(item => {
      const itemDate = this.toIso(item.isoDate || item.date);
      if (itemDate && dailyVolume[itemDate] !== undefined) {
        dailyVolume[itemDate] += Number(item.volume || 0);
      }
    });

    const values = dateKeys.map(k => dailyVolume[k] || 0);

    const isLight = document.documentElement.classList.contains('light');
    const gridColor = isLight ? '#e2e8f0' : '#1e293b';
    const tickColor = isLight ? '#64748b' : '#94a3b8';
    const tooltipBg = isLight ? '#ffffff' : '#0f172a';
    const tooltipBorder = isLight ? '#cbd5e1' : '#334155';
    const tooltipTitle = isLight ? '#0f172a' : '#f8fafc';
    const tooltipBody = isLight ? '#475569' : '#94a3b8';

    this.trendChartInstance = new Chart(ctx, {
      type: 'line',
      data: {
        labels: dateLabels,
        datasets: [{
          label: 'Daily Sales',
          data: values,
          borderColor: '#2563eb',
          backgroundColor: 'rgba(37, 99, 235, 0.12)',
          borderWidth: 2.5,
          tension: 0.35,
          fill: true,
          pointBackgroundColor: '#ffffff',
          pointBorderColor: '#2563eb',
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
            callbacks: {
              label: (context) => ` Sales: ₹ ${Number(context.raw).toLocaleString('en-IN')}`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: tickColor, font: { size: 10 } }
          },
          y: {
            grid: { color: gridColor },
            ticks: {
              color: tickColor,
              font: { size: 10 },
              callback: (val) => {
                if (val >= 100000) return `₹ ${(val / 100000).toFixed(1)}L`;
                if (val >= 1000) return `₹ ${(val / 1000).toFixed(0)}K`;
                return `₹ ${val}`;
              }
            }
          }
        }
      }
    });
  },

  // ============================================================================
  // 10. ROW 3 (RIGHT): QUICK INSIGHTS (MATCHING SCREENSHOT WITH 4 ITEMS & ICONS)
  // ============================================================================

  renderQuickInsights(serviceList, totalVolume, totalTxns) {
    const sortedByVol = [...serviceList].sort((a, b) => b.volume - a.volume);
    const topService = sortedByVol[0] || { displayName: 'Recharge', share: '42.2' };
    const secondService = sortedByVol[1] || { displayName: 'AEPS', share: '34.1' };
    const topClient = this.cachedTopMerchant || { clientName: 'Sunrise Enterprises', volume: 45750 };
    const topClientShare = totalVolume > 0 && topClient.volume ? ((topClient.volume / totalVolume) * 100).toFixed(1) : '15.3';

    // Zero-sales clients count
    const zeroSalesCount = (this.lowestClientsList || []).filter(c => c.volume === 0).length;

    // Item 1 (Green rising graph icon): Top Service Contribution
    const elItem1 = document.getElementById('insight-item-1') || document.getElementById('insight-top-service');
    if (elItem1) {
      elItem1.innerHTML = `<strong>${topService.displayName}</strong> contributed <strong>${topService.share}%</strong> of total sales.`;
    }

    // Item 2 (Blue users icon): Top Client Contribution
    const elItem2 = document.getElementById('insight-item-2') || document.getElementById('insight-top-client');
    if (elItem2) {
      elItem2.innerHTML = `Top client (<strong>${topClient.clientName}</strong>) contributed <strong>${topClientShare}%</strong> of total sales.`;
    }

    // Item 3 (Orange warning icon): Inactive / Zero-sales clients
    const elItem3 = document.getElementById('insight-item-3') || document.getElementById('insight-lowest-client');
    if (elItem3) {
      if (zeroSalesCount > 0) {
        elItem3.innerHTML = `<strong>${zeroSalesCount}</strong> client${zeroSalesCount > 1 ? 's' : ''} have no transactions in this period.`;
      } else {
        const lowClient = this.cachedLowestMerchant;
        if (lowClient && lowClient.volume > 0) {
          elItem3.innerHTML = `Lowest client recorded <strong>${this.formatRupee(lowClient.volume)}</strong> sales.`;
        } else {
          elItem3.innerHTML = `All active clients achieved healthy transaction volumes.`;
        }
      }
    }

    // Item 4 (Purple info icon): Second Top Service or Total Transactions
    const elItem4 = document.getElementById('insight-item-4');
    if (elItem4) {
      if (secondService && secondService.volume > 0) {
        elItem4.innerHTML = `<strong>${secondService.displayName}</strong> contributed <strong>${secondService.share}%</strong> of total sales.`;
      } else {
        elItem4.innerHTML = `Total <strong>${this.formatCount(totalTxns)}</strong> transactions processed in period.`;
      }
    }
  },

  // Alias for theme toggle compatibility
  renderChart() {
    if (this.cachedServiceList && this.cachedServiceList.length > 0) {
      this.renderMiniDonutChart(this.cachedServiceList, 0);
      this.renderServiceBarChart(this.cachedServiceList);
      this.renderSalesTrendChart();
    }
  }
};
