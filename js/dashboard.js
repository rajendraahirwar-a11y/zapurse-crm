/**
 * ==============================================================================
 * ZAPURSE FINTECH CRM - HOME SALES OVERVIEW DASHBOARD CONTROLLER
 * ==============================================================================
 * Features:
 *  1. Default View: Yesterday's Sales Data Only with instant date switching.
 *  2. Custom Date Range: From / To picker updating all hero cards, tables, and charts.
 *  3. Hero KPI Cards: Total Sales, Transactions, Active Merchants, Avg Ticket.
 *  4. Service-wise Sales Analysis: Real-time table breakdown & comparison chart
 *     (Metrics: Volume ₹, Txns, Share % | Views: Bar, Doughnut).
 *  5. Client Performance Intelligence: Highest vs Lowest/Inactive merchants
 *     calculated against Admin-configurable window (Last 3, 4, 5, 15, 30 Days).
 *  6. Responsive, Stale-While-Revalidate caching, light/dark mode support.
 * ==============================================================================
 */

const Dashboard = {
  chartInstance: null,
  activeChartMetric: 'volume', // 'volume' | 'txns' | 'share'
  activeChartType: 'bar', // 'bar' | 'doughnut'
  activeDateFilter: 'yesterday', // 'yesterday' (default) | 'today' | '7days' | '30days' | 'all' | 'custom'
  systemYesterdayDate: '',
  systemTodayDate: '',
  customFromDate: '',
  customToDate: '',
  evalPeriodDays: 3, // Evaluation window in days for client performance

  // Cached data sets
  allSalesData: [],
  rawClients: [],
  backendKpis: null,
  backendMatrix: [],
  backendHighest: [],
  backendLowest: [],
  cachedChartData: [], // Store for theme changes and quick redraws

  // Brand colors mapped per service for charts & badges
  SERVICE_COLORS: {
    'ZAPAEPS': '#0284c7',       // Sky Blue
    'ZAPUPI': '#10b981',        // Emerald Green
    'ZAPRECHARGE': '#8b5cf6',   // Violet
    'B2C': '#f59e0b',           // Amber
    'RISLUPI': '#06b6d4',       // Cyan
    'RISLDMT': '#ec4899',       // Pink
    'RISLRECHARGE': '#14b8a6',  // Teal
    'RISLMOBILEAPP': '#6366f1'  // Indigo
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
    return '₹' + Number(num || 0).toLocaleString('en-IN');
  },

  formatCount(num) {
    return Number(num || 0).toLocaleString('en-IN');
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
      } else {
        const tbody = document.getElementById('services-matrix-tbody');
        if (tbody) {
          tbody.innerHTML = `<tr><td colspan="6" class="text-center py-8 text-slate-400 font-medium"><i data-lucide="loader-2" class="w-4 h-4 animate-spin inline mr-2 text-brand-400"></i>Loading live sales summary...</td></tr>`;
          if (window.lucide) lucide.createIcons();
        }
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
    this.backendHighest = data.highestPerforming || [];
    this.backendLowest = data.lowestPerforming || [];
    this.rawClients = data.rawClients || data.clients || [];

    // Client performance evaluation criteria window
    if (data.clientPerfConfig && data.clientPerfConfig.periodDays) {
      this.evalPeriodDays = Number(data.clientPerfConfig.periodDays) || 3;
    } else if (data.config && data.config.clientPerfPeriod) {
      this.evalPeriodDays = Number(data.config.clientPerfPeriod) || 3;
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

    // Auto-fallback: If yesterday date has 0 records in allSalesData, use latest recorded date
    if (this.allSalesData.length > 0) {
      const hasYesterday = this.allSalesData.some(d => this.toIso(d.isoDate || d.date).startsWith(this.systemYesterdayDate));
      if (!hasYesterday) {
        const dates = [...new Set(this.allSalesData.map(d => this.toIso(d.isoDate || d.date)).filter(Boolean))].sort().reverse();
        if (dates.length > 0) {
          this.systemYesterdayDate = dates[0];
        }
      }
    }

    // Initialize custom date inputs to Yesterday
    const fromInput = document.getElementById('dash-date-from');
    const toInput = document.getElementById('dash-date-to');
    if (fromInput) fromInput.value = this.systemYesterdayDate;
    if (toInput) toInput.value = this.systemYesterdayDate;

    // Set default view to Yesterday and run full calculation
    this.setDateFilter('yesterday', false);
    this.calculateAndRenderDashboard();

    // Render High & Low performing merchants
    this.computeClientPerformance();
  },

  // ============================================================================
  // 3. DATE FILTER CONTROLLERS
  // ============================================================================

  setDateFilter(type, shouldRender = true) {
    this.activeDateFilter = type;

    // Update pill buttons visual state
    const pills = ['yesterday', 'today', '7days', '30days', 'all'];
    pills.forEach(p => {
      const btn = document.getElementById(`dash-pill-${p}`);
      if (btn) {
        if (p === type) {
          btn.className = 'dash-pill-btn active px-3 py-1.5 rounded-lg text-xs font-bold bg-brand-600 text-white shadow-sm transition';
        } else {
          btn.className = 'dash-pill-btn px-3 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-white bg-slate-800/80 hover:bg-slate-700/80 transition';
        }
      }
    });

    // Sync custom date inputs when quick pill is selected
    const fromInput = document.getElementById('dash-date-from');
    const toInput = document.getElementById('dash-date-to');
    if (type === 'yesterday') {
      if (fromInput) fromInput.value = this.systemYesterdayDate;
      if (toInput) toInput.value = this.systemYesterdayDate;
    } else if (type === 'today') {
      if (fromInput) fromInput.value = this.systemTodayDate;
      if (toInput) toInput.value = this.systemTodayDate;
    }

    if (shouldRender) {
      this.calculateAndRenderDashboard();
    }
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
    this.activeDateFilter = 'custom';

    // Un-highlight all quick pills
    ['yesterday', 'today', '7days', '30days', 'all'].forEach(p => {
      const btn = document.getElementById(`dash-pill-${p}`);
      if (btn) {
        btn.className = 'dash-pill-btn px-3 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-white bg-slate-800/80 hover:bg-slate-700/80 transition';
      }
    });

    this.calculateAndRenderDashboard();
  },

  resetDateFilter() {
    const fromInput = document.getElementById('dash-date-from');
    const toInput = document.getElementById('dash-date-to');
    if (fromInput) fromInput.value = this.systemYesterdayDate || '';
    if (toInput) toInput.value = this.systemYesterdayDate || '';
    this.customFromDate = '';
    this.customToDate = '';
    this.setDateFilter('yesterday', true);
  },

  // ============================================================================
  // 4. CORE DASHBOARD CALCULATION & RENDERING ENGINE
  // ============================================================================

  calculateAndRenderDashboard() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');

    let startDate = '';
    let endDate = '';
    let periodLabel = 'Yesterday';

    if (this.activeDateFilter === 'yesterday') {
      startDate = this.systemYesterdayDate;
      endDate = this.systemYesterdayDate;
      periodLabel = `Yesterday (${this.formatDisplayDate(this.systemYesterdayDate)})`;
    } else if (this.activeDateFilter === 'today') {
      startDate = this.systemTodayDate;
      endDate = this.systemTodayDate;
      periodLabel = `Today (${this.formatDisplayDate(this.systemTodayDate)})`;
    } else if (this.activeDateFilter === '7days') {
      const d7 = new Date(now);
      d7.setDate(now.getDate() - 7);
      startDate = `${d7.getFullYear()}-${pad(d7.getMonth() + 1)}-${pad(d7.getDate())}`;
      endDate = this.systemTodayDate;
      periodLabel = 'Last 7 Days';
    } else if (this.activeDateFilter === '30days') {
      const d30 = new Date(now);
      d30.setDate(now.getDate() - 30);
      startDate = `${d30.getFullYear()}-${pad(d30.getMonth() + 1)}-${pad(d30.getDate())}`;
      endDate = this.systemTodayDate;
      periodLabel = 'Last 30 Days';
    } else if (this.activeDateFilter === 'all') {
      startDate = '';
      endDate = '';
      periodLabel = 'All Recorded Dates';
    } else if (this.activeDateFilter === 'custom') {
      startDate = this.customFromDate;
      endDate = this.customToDate;
      const fromFmt = this.formatDisplayDate(this.customFromDate) || 'Start';
      const toFmt = this.formatDisplayDate(this.customToDate) || 'End';
      periodLabel = `Custom: ${fromFmt} to ${toFmt}`;
    }

    // Update Header period subtitle
    const dashPeriodLabel = document.getElementById('dash-period-label');
    if (dashPeriodLabel) {
      dashPeriodLabel.textContent = `Live sales performance across all fintech services for ${periodLabel}.`;
    }

    // Update Service Table period badge
    const tablePeriodChip = document.getElementById('service-summary-period-chip');
    if (tablePeriodChip) {
      tablePeriodChip.textContent = periodLabel;
    }

    // 1. Filter transactions by date range
    let filtered = this.allSalesData.filter(item => {
      const itemDate = this.toIso(item.isoDate || item.date);
      if (!itemDate) return false;
      if (startDate && itemDate < startDate) return false;
      if (endDate && itemDate > endDate) return false;
      return true;
    });

    // Fallback: If 'yesterday' filter has 0 records in sliced allSalesData but backendKpis has yesterday sales,
    // construct service data from backendMatrix for complete accuracy!
    const useBackendYesterday = (this.activeDateFilter === 'yesterday' && filtered.length === 0 && this.backendKpis?.yesterday?.volume > 0);

    let totalVolume = 0;
    let totalTxns = 0;
    const activeMerchantsSet = new Set();
    const serviceMap = {};

    // Initialize all canonical services
    this.DEFAULT_SERVICES.forEach(s => {
      serviceMap[s] = { volume: 0, txnCount: 0 };
    });

    if (useBackendYesterday) {
      totalVolume = Number(this.backendKpis.yesterday.volume || 0);
      totalTxns = Number(this.backendKpis.yesterday.count || 0);

      (this.backendMatrix || []).forEach(m => {
        const s = m.serviceName;
        if (!serviceMap[s]) serviceMap[s] = { volume: 0, txnCount: 0 };
        serviceMap[s].volume += Number(m.yesterday?.volume || 0);
        serviceMap[s].txnCount += Number(m.yesterday?.count || 0);
      });
    } else {
      filtered.forEach(item => {
        const vol = Number(item.volume || item.amount || 0);
        const count = Number(item.txnCount || item.count || 1);
        const svc = String(item.serviceName || 'GENERAL').trim();

        totalVolume += vol;
        totalTxns += count;

        const clientId = item.clientId || item.mobile || item.clientName;
        if (clientId) activeMerchantsSet.add(clientId);

        if (!serviceMap[svc]) {
          serviceMap[svc] = { volume: 0, txnCount: 0 };
        }
        serviceMap[svc].volume += vol;
        serviceMap[svc].txnCount += count;
      });
    }

    const activeMerchantsCount = useBackendYesterday 
      ? Math.max(1, Math.round(totalTxns / 2)) 
      : activeMerchantsSet.size;

    const avgTicket = totalTxns > 0 ? Math.round(totalVolume / totalTxns) : 0;

    // 2. Render Hero KPI Cards
    const elHeroVol = document.getElementById('dash-hero-volume');
    const elHeroVolSub = document.getElementById('dash-hero-volume-sub');
    const elHeroTxns = document.getElementById('dash-hero-txns');
    const elHeroMerchants = document.getElementById('dash-hero-merchants');
    const elHeroAvg = document.getElementById('dash-hero-avg');

    if (elHeroVol) elHeroVol.textContent = this.formatRupee(totalVolume);
    if (elHeroVolSub) {
      elHeroVolSub.textContent = this.activeDateFilter === 'yesterday' ? 'Yesterday Volume' : 'Selected Period Volume';
    }
    if (elHeroTxns) elHeroTxns.textContent = this.formatCount(totalTxns);
    if (elHeroMerchants) elHeroMerchants.textContent = this.formatCount(activeMerchantsCount);
    if (elHeroAvg) elHeroAvg.textContent = this.formatRupee(avgTicket);

    // 3. Prepare Service-wise Summary Rows & Chart Items
    const serviceList = Object.keys(serviceMap).map(sName => {
      const data = serviceMap[sName];
      const vol = data.volume;
      const count = data.txnCount;
      const avg = count > 0 ? Math.round(vol / count) : 0;
      const share = totalVolume > 0 ? ((vol / totalVolume) * 100).toFixed(1) : '0.0';

      return {
        service: sName,
        volume: vol,
        txnCount: count,
        avgTicket: avg,
        share: share,
        shareNum: parseFloat(share) || 0
      };
    });

    // Sort service list: highest volume first
    serviceList.sort((a, b) => b.volume - a.volume);

    // Render Service Table Rows
    this.renderServicesTable(serviceList, totalVolume, totalTxns, avgTicket);

    // Render Service Comparison Chart
    this.cachedChartData = serviceList;
    this.renderServiceChart(serviceList, totalVolume);

    if (window.lucide) lucide.createIcons();
  },

  renderServicesTable(serviceList, totalVolume, totalTxns, overallAvgTicket) {
    const tbody = document.getElementById('services-matrix-tbody');
    if (!tbody) return;

    if (serviceList.length === 0 || totalVolume === 0 && totalTxns === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" class="text-center py-8 text-slate-500 font-medium">
            <i data-lucide="info" class="w-4 h-4 inline mr-1 text-slate-400"></i> No sales recorded for the selected date period.
          </td>
        </tr>
      `;
      this.updateTableFooter(0, 0, 0);
      return;
    }

    let rowsHtml = '';
    serviceList.forEach(item => {
      const sName = item.service;
      const meta = (Config.SERVICE_META && Config.SERVICE_META[sName]) || {
        title: sName,
        icon: 'layers',
        badge: 'Service'
      };

      const color = this.SERVICE_COLORS[sName] || '#0284c7';
      const volColor = item.volume > 0 ? 'text-white font-bold' : 'text-slate-400 font-normal';
      const countColor = item.txnCount > 0 ? 'text-emerald-400 font-semibold' : 'text-slate-500';

      rowsHtml += `
        <tr class="hover:bg-slate-800/40 transition group">
          <!-- Service Name & Icon -->
          <td class="py-3 px-3.5">
            <div class="flex items-center gap-2.5">
              <div class="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 transition" style="background-color: ${color}20; color: ${color};">
                <i data-lucide="${meta.icon || 'layers'}" class="w-3.5 h-3.5"></i>
              </div>
              <div>
                <div class="font-bold text-slate-100 group-hover:text-brand-400 transition cursor-pointer" onclick="Services.openService('${sName}')">
                  ${meta.title || sName}
                </div>
                <div class="text-[10px] text-slate-400 flex items-center gap-1">
                  <span class="px-1.5 py-0.2 rounded bg-slate-800 text-slate-300 border border-slate-700/60 font-mono">${sName}</span>
                </div>
              </div>
            </div>
          </td>

          <!-- Sales Amount (₹) -->
          <td class="py-3 px-3.5 text-right font-mono text-xs sm:text-sm ${volColor}">
            ${this.formatRupee(item.volume)}
          </td>

          <!-- Transactions -->
          <td class="py-3 px-3.5 text-right font-mono text-xs ${countColor}">
            ${this.formatCount(item.txnCount)}
          </td>

          <!-- Avg Ticket -->
          <td class="py-3 px-3.5 text-right font-mono text-xs text-amber-400">
            ${this.formatRupee(item.avgTicket)}
          </td>

          <!-- Contribution (%) -->
          <td class="py-3 px-3.5 text-center">
            <div class="inline-flex items-center gap-2 justify-center w-full max-w-[120px] mx-auto">
              <div class="flex-1 bg-slate-800 rounded-full h-1.5 overflow-hidden">
                <div class="h-1.5 rounded-full transition-all duration-500" style="width: ${Math.min(item.shareNum, 100)}%; background-color: ${color};"></div>
              </div>
              <span class="text-[11px] font-bold text-slate-300 font-mono min-w-[36px] text-right">${item.share}%</span>
            </div>
          </td>

          <!-- Action -->
          <td class="py-3 px-3.5 text-right">
            <button onclick="Services.openService('${sName}')" class="px-2.5 py-1 bg-slate-800 hover:bg-brand-600 text-slate-300 hover:text-white rounded-lg text-[11px] font-semibold border border-slate-700/80 hover:border-brand-500 transition inline-flex items-center gap-1 shadow-sm">
              <span>View</span>
              <i data-lucide="chevron-right" class="w-3 h-3"></i>
            </button>
          </td>
        </tr>
      `;
    });

    tbody.innerHTML = rowsHtml;
    this.updateTableFooter(totalVolume, totalTxns, overallAvgTicket);
  },

  updateTableFooter(totalVolume, totalTxns, overallAvgTicket) {
    const elFootVol = document.getElementById('matrix-foot-total-vol');
    const elFootTxns = document.getElementById('matrix-foot-total-txns');
    const elFootAvg = document.getElementById('matrix-foot-avg-ticket');

    if (elFootVol) elFootVol.textContent = this.formatRupee(totalVolume);
    if (elFootTxns) elFootTxns.textContent = `${this.formatCount(totalTxns)} txns`;
    if (elFootAvg) elFootAvg.textContent = this.formatRupee(overallAvgTicket);
  },

  // ============================================================================
  // 5. SERVICE-WISE COMPARISON CHART (BAR & DOUGHNUT)
  // ============================================================================

  renderServiceChart(chartData, totalVolume) {
    const ctx = document.getElementById('serviceSalesChart');
    if (!ctx) return;

    if (this.chartInstance) {
      this.chartInstance.destroy();
      this.chartInstance = null;
    }

    if (!chartData || chartData.length === 0) return;

    // Filter to services that have data or default list
    const visibleServices = chartData.filter(d => d.volume > 0 || d.txnCount > 0);
    const dataToRender = visibleServices.length > 0 ? visibleServices : chartData.slice(0, 5);

    // Update Top Service Indicator
    const topIndicator = document.getElementById('chart-top-service-indicator');
    if (topIndicator) {
      const top = dataToRender[0];
      if (top && top.volume > 0) {
        topIndicator.innerHTML = `
          <i data-lucide="sparkles" class="w-3.5 h-3.5 text-amber-400"></i>
          <span>Top Service: <strong class="text-white">${top.service}</strong> (${this.formatRupee(top.volume)} • ${top.share}%)</span>
        `;
      } else {
        topIndicator.innerHTML = `
          <i data-lucide="activity" class="w-3.5 h-3.5 text-slate-400"></i>
          <span>No transactions recorded</span>
        `;
      }
    }

    const labels = dataToRender.map(d => {
      const meta = Config.SERVICE_META && Config.SERVICE_META[d.service];
      return meta ? meta.title : d.service;
    });

    const values = dataToRender.map(d => {
      if (this.activeChartMetric === 'volume') return d.volume;
      if (this.activeChartMetric === 'txns') return d.txnCount;
      return d.shareNum;
    });

    const colors = dataToRender.map(d => this.SERVICE_COLORS[d.service] || '#0284c7');

    const isLight = document.documentElement.classList.contains('light');
    const gridColor = isLight ? '#e2e8f0' : '#1e293b';
    const tickColor = isLight ? '#64748b' : '#94a3b8';
    const tooltipBg = isLight ? '#ffffff' : '#0f172a';
    const tooltipBorder = isLight ? '#cbd5e1' : '#334155';
    const tooltipTitle = isLight ? '#0f172a' : '#f8fafc';
    const tooltipBody = isLight ? '#475569' : '#94a3b8';

    const metricLabel = this.activeChartMetric === 'volume' 
      ? 'Sales Volume (₹)' 
      : (this.activeChartMetric === 'txns' ? 'Transactions' : 'Contribution (%)');

    if (this.activeChartType === 'doughnut') {
      this.chartInstance = new Chart(ctx, {
        type: 'doughnut',
        data: {
          labels: labels,
          datasets: [{
            data: values,
            backgroundColor: colors,
            borderColor: isLight ? '#ffffff' : '#0f172a',
            borderWidth: 2,
            hoverOffset: 6
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              position: 'bottom',
              labels: {
                boxWidth: 10,
                padding: 12,
                color: tickColor,
                font: { size: 10, weight: 'bold' }
              }
            },
            tooltip: {
              backgroundColor: tooltipBg,
              borderColor: tooltipBorder,
              borderWidth: 1,
              titleColor: tooltipTitle,
              bodyColor: tooltipBody,
              callbacks: {
                label: (context) => {
                  const item = dataToRender[context.dataIndex];
                  return [
                    ` ${metricLabel}: ${this.activeChartMetric === 'volume' ? '₹' + Number(item.volume).toLocaleString('en-IN') : (this.activeChartMetric === 'txns' ? item.txnCount : item.share + '%')}`,
                    ` Volume: ₹${Number(item.volume).toLocaleString('en-IN')}`,
                    ` Txns: ${Number(item.txnCount).toLocaleString('en-IN')}`,
                    ` Share: ${item.share}%`
                  ];
                }
              }
            }
          },
          cutout: '62%'
        }
      });
    } else {
      // Bar Chart
      this.chartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: labels,
          datasets: [{
            label: metricLabel,
            data: values,
            backgroundColor: colors.map(c => c + 'cc'),
            borderColor: colors,
            borderWidth: 1.5,
            borderRadius: 6,
            barPercentage: 0.6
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
                title: (items) => {
                  const idx = items[0].dataIndex;
                  return dataToRender[idx].service;
                },
                label: (context) => {
                  const item = dataToRender[context.dataIndex];
                  return [
                    ` Volume: ₹${Number(item.volume).toLocaleString('en-IN')}`,
                    ` Txns: ${Number(item.txnCount).toLocaleString('en-IN')}`,
                    ` Contribution: ${item.share}%`
                  ];
                }
              }
            }
          },
          scales: {
            x: {
              grid: { display: false },
              ticks: { color: tickColor, font: { size: 10, weight: '600' } }
            },
            y: {
              grid: { color: gridColor },
              ticks: {
                color: tickColor,
                font: { size: 10 },
                callback: (val) => {
                  if (this.activeChartMetric === 'volume') {
                    return val >= 100000 ? `₹${(val / 100000).toFixed(1)}L` : `₹${val}`;
                  }
                  if (this.activeChartMetric === 'share') {
                    return `${val}%`;
                  }
                  return val;
                }
              }
            }
          }
        }
      });
    }
  },

  // Alias for theme toggle compatibility
  renderChart(chartData) {
    if (this.cachedChartData && this.cachedChartData.length > 0) {
      this.renderServiceChart(this.cachedChartData);
    }
  },

  switchChartMetric(metric) {
    this.activeChartMetric = metric;

    ['vol', 'txns', 'share'].forEach(m => {
      const btn = document.getElementById(`chart-metric-${m}`);
      if (btn) {
        if ((m === 'vol' && metric === 'volume') || m === metric) {
          btn.className = 'px-2 py-1 text-xs rounded-lg bg-brand-600 text-white font-semibold transition';
        } else {
          btn.className = 'px-2 py-1 text-xs rounded-lg text-slate-400 hover:text-white font-medium transition';
        }
      }
    });

    if (this.cachedChartData.length > 0) {
      this.renderServiceChart(this.cachedChartData);
    }
  },

  switchChartType(type) {
    this.activeChartType = type;

    const barBtn = document.getElementById('chart-type-bar');
    const donutBtn = document.getElementById('chart-type-doughnut');

    if (barBtn && donutBtn) {
      if (type === 'bar') {
        barBtn.className = 'p-1 rounded-lg bg-brand-600/30 text-brand-300 border border-brand-500/30 text-xs transition';
        donutBtn.className = 'p-1 rounded-lg bg-slate-800 text-slate-400 hover:text-white border border-slate-700 text-xs transition';
      } else {
        donutBtn.className = 'p-1 rounded-lg bg-brand-600/30 text-brand-300 border border-brand-500/30 text-xs transition';
        barBtn.className = 'p-1 rounded-lg bg-slate-800 text-slate-400 hover:text-white border border-slate-700 text-xs transition';
      }
    }

    if (this.cachedChartData.length > 0) {
      this.renderServiceChart(this.cachedChartData);
    }
  },

  // ============================================================================
  // 6. CLIENT PERFORMANCE INTELLIGENCE (HIGHEST & LOWEST PERFORMING MERCHANTS)
  // ============================================================================

  computeClientPerformance() {
    const periodBadge = document.getElementById('perf-period-badge');
    if (periodBadge) {
      periodBadge.textContent = `Last ${this.evalPeriodDays} Days`;
    }

    const now = new Date();
    const cutoff = new Date(now);
    cutoff.setDate(now.getDate() - this.evalPeriodDays);
    const pad = (n) => String(n).padStart(2, '0');
    const cutoffStr = `${cutoff.getFullYear()}-${pad(cutoff.getMonth() + 1)}-${pad(cutoff.getDate())}`;

    // 1. Aggregate client sales from allSalesData within the evaluation window
    const clientSalesMap = {};
    this.allSalesData.forEach(item => {
      const itemDate = this.toIso(item.isoDate || item.date);
      if (itemDate && itemDate >= cutoffStr) {
        const id = item.clientId || item.mobile || item.clientName;
        if (!id) return;

        if (!clientSalesMap[id]) {
          clientSalesMap[id] = {
            clientId: item.clientId || '',
            clientName: item.clientName || 'Merchant',
            mobile: item.mobile || '',
            primaryService: item.serviceName || 'General',
            cityState: item.cityState || 'India',
            volume: 0,
            txnCount: 0
          };
        }
        clientSalesMap[id].volume += Number(item.volume || 0);
        clientSalesMap[id].txnCount += Number(item.txnCount || 1);
      }
    });

    // 2. Determine Highest Performing Clients
    let highest = Object.values(clientSalesMap)
      .filter(c => c.volume > 0)
      .sort((a, b) => b.volume - a.volume)
      .slice(0, 5);

    // Fallback to backend pre-aggregated highest if clientSalesMap had insufficient window
    if (highest.length === 0 && this.backendHighest && this.backendHighest.length > 0) {
      highest = this.backendHighest.map(c => ({
        clientId: c.clientId,
        clientName: c.clientName,
        mobile: c.mobile,
        primaryService: c.primaryService || 'General',
        cityState: c.cityState || 'India',
        volume: Number(c.periodVolume || c.yearlySales || 0),
        txnCount: Number(c.periodTxnCount || 1)
      })).slice(0, 5);
    }

    // 3. Determine Lowest Performing Clients (0 or lowest sales in evaluation window)
    let lowest = [];
    if (this.rawClients && this.rawClients.length > 0) {
      // Find clients who transacted in the past but have 0 or lowest volume in evaluation window
      const evaluatedClients = this.rawClients.map(c => {
        const ps = clientSalesMap[c.clientId] || clientSalesMap[c.mobile] || { volume: 0, txnCount: 0 };
        return {
          clientId: c.clientId,
          clientName: c.clientName,
          mobile: c.mobile,
          primaryService: c.primaryService || 'General',
          cityState: c.cityState || 'India',
          volume: ps.volume,
          txnCount: ps.txnCount,
          yearlySales: Number(c.yearlySales || 0)
        };
      });

      // Sort by period volume ascending (0 first), then yearly sales descending (high-value lost clients first!)
      evaluatedClients.sort((a, b) => {
        if (a.volume !== b.volume) return a.volume - b.volume;
        return b.yearlySales - a.yearlySales;
      });

      lowest = evaluatedClients.slice(0, 5);
    } else if (this.backendLowest && this.backendLowest.length > 0) {
      lowest = this.backendLowest.map(c => ({
        clientId: c.clientId,
        clientName: c.clientName,
        mobile: c.mobile,
        primaryService: c.primaryService || 'General',
        cityState: c.cityState || 'India',
        volume: Number(c.periodVolume || 0),
        txnCount: Number(c.periodTxnCount || 0),
        yearlySales: Number(c.yearlySales || 0)
      })).slice(0, 5);
    }

    // Render both lists
    this.renderHighestClientsList(highest);
    this.renderLowestClientsList(lowest);
  },

  renderHighestClientsList(clients) {
    const container = document.getElementById('highest-clients-list');
    if (!container) return;

    if (!clients || clients.length === 0) {
      container.innerHTML = `<div class="text-center py-6 text-slate-500 text-xs">No merchant transaction recorded in this period.</div>`;
      return;
    }

    const rankBadges = [
      'bg-amber-500/20 text-amber-300 border-amber-500/40',
      'bg-slate-400/20 text-slate-200 border-slate-400/40',
      'bg-amber-700/20 text-amber-500 border-amber-700/40',
      'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
      'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
    ];

    container.innerHTML = clients.map((c, idx) => `
      <div class="p-3 bg-slate-900/80 border border-slate-800 hover:border-emerald-500/40 rounded-xl flex items-center justify-between transition group">
        <div class="flex items-center gap-3 truncate mr-2">
          <!-- Rank Badge -->
          <div class="w-6 h-6 rounded-lg border text-xs font-bold flex items-center justify-center shrink-0 ${rankBadges[idx] || rankBadges[3]}">
            #${idx + 1}
          </div>
          <div class="truncate space-y-0.5">
            <div class="flex items-center gap-2">
              <span class="font-bold text-white text-xs truncate group-hover:text-emerald-400 transition">${c.clientName}</span>
              ${c.clientId ? `<span class="px-1.5 py-0.2 rounded bg-slate-800 text-[10px] text-slate-400 font-mono border border-slate-700/60">${c.clientId}</span>` : ''}
            </div>
            <p class="text-[11px] text-slate-400 flex items-center gap-1.5">
              <span>${c.cityState || 'India'}</span>
              <span>•</span>
              <span class="text-emerald-400 font-semibold">${c.primaryService || 'Fintech'}</span>
              <span>•</span>
              <span>${this.formatCount(c.txnCount)} txns</span>
            </p>
          </div>
        </div>

        <div class="flex items-center gap-2.5 shrink-0">
          <div class="text-right">
            <div class="font-mono font-bold text-white text-xs sm:text-sm text-emerald-400">
              ${this.formatRupee(c.volume)}
            </div>
            <div class="text-[10px] text-slate-400 font-medium">Evaluation Sales</div>
          </div>
          <button onclick="Calling.openCallModalById('${c.clientId}')" class="p-2 bg-emerald-500/10 hover:bg-emerald-500 text-emerald-400 hover:text-white border border-emerald-500/30 rounded-lg text-xs font-semibold transition" title="Call Top Merchant">
            <i data-lucide="phone" class="w-3.5 h-3.5"></i>
          </button>
        </div>
      </div>
    `).join('');

    if (window.lucide) lucide.createIcons();
  },

  renderLowestClientsList(clients) {
    const container = document.getElementById('lowest-clients-list');
    if (!container) return;

    if (!clients || clients.length === 0) {
      container.innerHTML = `<div class="text-center py-6 text-slate-500 text-xs">All merchants meet healthy volume thresholds.</div>`;
      return;
    }

    container.innerHTML = clients.map((c, idx) => `
      <div class="p-3 bg-slate-900/80 border border-slate-800 hover:border-rose-500/40 rounded-xl flex items-center justify-between transition group">
        <div class="flex items-center gap-3 truncate mr-2">
          <!-- Warning Badge -->
          <div class="w-6 h-6 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 text-xs font-bold flex items-center justify-center shrink-0">
            !
          </div>
          <div class="truncate space-y-0.5">
            <div class="flex items-center gap-2">
              <span class="font-bold text-white text-xs truncate group-hover:text-rose-400 transition">${c.clientName}</span>
              ${c.clientId ? `<span class="px-1.5 py-0.2 rounded bg-slate-800 text-[10px] text-slate-400 font-mono border border-slate-700/60">${c.clientId}</span>` : ''}
            </div>
            <p class="text-[11px] text-slate-400 flex items-center gap-1.5">
              <span>${c.cityState || 'India'}</span>
              <span>•</span>
              <span class="text-slate-300 font-semibold">${c.primaryService || 'Fintech'}</span>
              ${c.yearlySales > 0 ? `<span>•</span> <span class="text-amber-400/90 font-mono">Lifetime: ${this.formatRupee(c.yearlySales)}</span>` : ''}
            </p>
          </div>
        </div>

        <div class="flex items-center gap-2.5 shrink-0">
          <div class="text-right">
            <div class="font-mono font-bold text-rose-400 text-xs sm:text-sm">
              ${this.formatRupee(c.volume)}
            </div>
            <div class="text-[10px] text-rose-300/80 font-medium">${c.volume === 0 ? 'Zero Txns' : 'Low Sales'}</div>
          </div>
          <button onclick="Calling.openCallModalById('${c.clientId}')" class="px-2.5 py-1.5 bg-rose-500/15 hover:bg-rose-500 text-rose-300 hover:text-white border border-rose-500/30 rounded-lg text-xs font-semibold transition flex items-center gap-1" title="Direct Retention Call">
            <i data-lucide="phone-outgoing" class="w-3.5 h-3.5"></i>
            <span class="hidden sm:inline">Call</span>
          </button>
        </div>
      </div>
    `).join('');

    if (window.lucide) lucide.createIcons();
  }
};
