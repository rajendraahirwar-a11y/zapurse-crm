/**
 * ==============================================================================
 * ZAPURSE FINTECH CRM - API CLIENT & LOCAL DATA FALLBACK
 * ==============================================================================
 */

const Api = {

  // High-performance In-Memory & Session Storage Cache Layer
  _cache: {},
  _cacheTimestamps: {},
  CACHE_TTL_MS: 3 * 60 * 1000, // 3 minutes freshness

  clearCache(action = null) {
    if (action) {
      Object.keys(this._cache).forEach(k => {
        if (k.startsWith(action)) {
          delete this._cache[k];
          delete this._cacheTimestamps[k];
          try { sessionStorage.removeItem('zap_cache_' + k); } catch (e) {}
        }
      });
    } else {
      this._cache = {};
      this._cacheTimestamps = {};
      try {
        const keysToRemove = [];
        for (let i = 0; i < sessionStorage.length; i++) {
          const k = sessionStorage.key(i);
          if (k && k.startsWith('zap_cache_')) keysToRemove.push(k);
        }
        keysToRemove.forEach(k => sessionStorage.removeItem(k));
      } catch (e) {}
    }
  },

  /**
   * Send GET request to Apps Script Web App (with High-Speed Stale-While-Revalidate Caching)
   */
  async get(action, params = {}, options = {}) {
    const bypassCache = !!options.bypassCache;
    const cacheKey = action + (Object.keys(params).length ? '_' + JSON.stringify(params) : '');
    const now = Date.now();

    if (!bypassCache) {
      // 1. Check in-memory cache
      const cached = this._cache[cacheKey];
      const ts = this._cacheTimestamps[cacheKey] || 0;

      if (cached && (now - ts < this.CACHE_TTL_MS)) {
        // Trigger non-blocking background revalidation if data is older than 45s
        if (now - ts > 45 * 1000 && !options.noBackgroundSync) {
          setTimeout(() => {
            this._fetchAndCache(action, params, cacheKey).catch(() => {});
          }, 50);
        }
        return cached;
      }

      // 2. Check sessionStorage cache
      try {
        const stored = sessionStorage.getItem('zap_cache_' + cacheKey);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed && parsed.data && (now - parsed.ts < this.CACHE_TTL_MS)) {
            this._cache[cacheKey] = parsed.data;
            this._cacheTimestamps[cacheKey] = parsed.ts;
            return parsed.data;
          }
        }
      } catch (e) {}
    }

    if (Config.isDemoMode()) {
      const data = await this.handleDemoGet(action, params);
      this._setCache(cacheKey, data);
      return data;
    }

    return await this._fetchAndCache(action, params, cacheKey);
  },

  async _fetchAndCache(action, params, cacheKey) {
    const apiUrl = Config.getApiUrl();
    const queryParams = new URLSearchParams({ action, ...params });
    const fullUrl = `${apiUrl}?${queryParams.toString()}`;

    try {
      const response = await fetch(fullUrl, {
        method: 'GET',
        headers: {
          'Accept': 'application/json'
        }
      });
      const data = await response.json();
      this._setCache(cacheKey, data);
      return data;
    } catch (err) {
      console.warn(`API GET (${action}) failed:`, err);
      // Fallback to stale cache if available
      if (this._cache[cacheKey]) {
        console.info(`Serving stale cache for (${action}) due to network error`);
        return this._cache[cacheKey];
      }
      if (Config.isDemoMode()) {
        return this.handleDemoGet(action, params);
      }
      throw err;
    }
  },

  _setCache(cacheKey, data) {
    const now = Date.now();
    this._cache[cacheKey] = data;
    this._cacheTimestamps[cacheKey] = now;
    try {
      sessionStorage.setItem('zap_cache_' + cacheKey, JSON.stringify({ ts: now, data }));
    } catch (e) {}
  },

  /**
   * Send POST request to Apps Script Web App
   */
  async post(action, payload = {}) {
    if (Config.isDemoMode()) {
      return this.handleDemoPost(action, payload);
    }

    const apiUrl = Config.getApiUrl();
    const bodyData = JSON.stringify({ action, ...payload });

    try {
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8' // Standard CORS workaround for Apps Script
        },
        body: bodyData
      });
      const data = await response.json();
      // Invalidate relevant cache on mutating POST
      this.clearCache();
      return data;
    } catch (err) {
      console.warn('Live API POST failed:', err);
      if (Config.isDemoMode()) {
        return this.handleDemoPost(action, payload);
      }
      throw err;
    }
  },

  /**
   * Convert File object to Base64 data string
   */
  fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve(reader.result);
      reader.onerror = error => reject(error);
    });
  },

  /* ===========================================================================
     DEMO MODE LOCAL STORAGE ENGINE (INSTANT OUT-OF-THE-BOX WORKABILITY)
     =========================================================================== */

  _getDemoDb() {
    let db = localStorage.getItem('zapurse_crm_local_db');
    if (!db) {
      db = this._seedInitialDb();
      localStorage.setItem('zapurse_crm_local_db', JSON.stringify(db));
    } else {
      try {
        db = JSON.parse(db);
      } catch (e) {
        db = this._seedInitialDb();
      }
    }
    return db;
  },

  _saveDemoDb(db) {
    localStorage.setItem('zapurse_crm_local_db', JSON.stringify(db));
  },

  _seedInitialDb() {
    const now = new Date();
    const curYear = now.getFullYear();

    const daysAgo = (d) => {
      const dt = new Date();
      dt.setDate(now.getDate() - d);
      return dt.toISOString().split('T')[0];
    };

    return {
      users: [
        { userId: 'USR001', name: 'Admin Master', username: 'admin', password: 'admin123', role: 'Admin', allowedServices: ['ALL'], allowedModules: ['ALL'], status: 'Active' },
        { userId: 'USR002', name: 'Rahul Sharma', username: 'rahul', password: 'rahul123', role: 'Manager', allowedServices: ['ALL'], allowedModules: ['DASHBOARD', 'SERVICES', 'CALLING', 'REPORTS'], status: 'Active' },
        { userId: 'USR003', name: 'Pooja Verma', username: 'pooja', password: 'pooja123', role: 'Caller', allowedServices: ['ZAPAEPS', 'ZAPUPI', 'ZAPRECHARGE'], allowedModules: ['DASHBOARD', 'CALLING'], status: 'Active' },
        { userId: 'USR004', name: 'Amit Patel', username: 'amit', password: 'amit123', role: 'Caller', allowedServices: ['RISLDMT', 'RISLUPI', 'RISLRECHARGE'], allowedModules: ['DASHBOARD', 'CALLING'], status: 'Active' }
      ],
      config: {
        maxFollowupLimit: 5,
        yearlyMinSalesCondition: 50000,
        callingInactiveDays: 3,
        callingTargetMode: 'inactivity',
        callingBaselineMonths: 3,
        callingMinDailyTarget: 0,
        services: [...Config.DEFAULT_SERVICES],
        dynamicQuestions: [...Config.DEFAULT_QUESTIONS]
      },
      clients: [
        { clientId: 'CL1001', clientName: 'Jai Mahaveer Telecom', mobile: '9829012345', cityState: 'Jaipur, Rajasthan', assignedUser: 'pooja', lastTxnDate: daysAgo(1), yearlySales: 1250000, followupsCount: 1, status: 'Active', primaryService: 'ZAPAEPS' },
        { clientId: 'CL1002', clientName: 'Krishna Digital Point', mobile: '9829023456', cityState: 'Kota, Rajasthan', assignedUser: 'pooja', lastTxnDate: daysAgo(5), yearlySales: 45000, followupsCount: 2, status: 'Active', primaryService: 'ZAPUPI' },
        { clientId: 'CL1003', clientName: 'Rathore E-Mitra Kendra', mobile: '9829034567', cityState: 'Jodhpur, Rajasthan', assignedUser: 'amit', lastTxnDate: daysAgo(9), yearlySales: 23000, followupsCount: 3, status: 'Active', primaryService: 'RISLDMT' },
        { clientId: 'CL1004', clientName: 'Balaji Multi Services', mobile: '9829045678', cityState: 'Udaipur, Rajasthan', assignedUser: 'amit', lastTxnDate: daysAgo(16), yearlySales: 12000, followupsCount: 4, status: 'Active', primaryService: 'RISLUPI' },
        { clientId: 'CL1005', clientName: 'Sharma Communication', mobile: '9829056789', cityState: 'Ajmer, Rajasthan', assignedUser: 'pooja', lastTxnDate: daysAgo(35), yearlySales: 89000, followupsCount: 5, status: 'Locked', primaryService: 'ZAPRECHARGE' },
        { clientId: 'CL1006', clientName: 'Gupta Online Center', mobile: '9829067890', cityState: 'Bikaner, Rajasthan', assignedUser: 'amit', lastTxnDate: daysAgo(85), yearlySales: 15000, followupsCount: 0, status: 'Active', primaryService: 'RISLRECHARGE' },
        { clientId: 'CL1007', clientName: 'Verma Tech Solutions', mobile: '9829078901', cityState: 'Alwar, Rajasthan', assignedUser: 'pooja', lastTxnDate: daysAgo(3), yearlySales: 340000, followupsCount: 1, status: 'Active', primaryService: 'ZAPAEPS' },
        { clientId: 'CL1008', clientName: 'Shree Ram Cyber Cafe', mobile: '9829089012', cityState: 'Sikar, Rajasthan', assignedUser: 'amit', lastTxnDate: daysAgo(12), yearlySales: 48000, followupsCount: 2, status: 'Active', primaryService: 'RISLDMT' },
        { clientId: 'CL1009', clientName: 'Aman Pay Point', mobile: '9829090123', cityState: 'Bhilwara, Rajasthan', assignedUser: 'pooja', lastTxnDate: daysAgo(22), yearlySales: 62000, followupsCount: 1, status: 'Active', primaryService: 'ZAPUPI' },
        { clientId: 'CL1010', clientName: 'Apex Banking Mitra', mobile: '9829091234', cityState: 'Sri Ganganagar, Raj', assignedUser: 'amit', lastTxnDate: daysAgo(0), yearlySales: 780000, followupsCount: 0, status: 'Active', primaryService: 'RISLUPI' }
      ],
      sales: [
        { txnId: 'TXN9001', date: `${curYear}-01-15`, clientId: 'CL1001', clientName: 'Jai Mahaveer Telecom', mobile: '9829012345', serviceName: 'ZAPAEPS', txnCount: 140, volume: 450000, commission: 2250 },
        { txnId: 'TXN9002', date: `${curYear}-02-18`, clientId: 'CL1007', clientName: 'Verma Tech Solutions', mobile: '9829078901', serviceName: 'ZAPAEPS', txnCount: 85, volume: 230000, commission: 1150 },
        { txnId: 'TXN9003', date: `${curYear}-03-10`, clientId: 'CL1002', clientName: 'Krishna Digital Point', mobile: '9829023456', serviceName: 'ZAPUPI', txnCount: 210, volume: 180000, commission: 900 },
        { txnId: 'TXN9004', date: `${curYear}-04-20`, clientId: 'CL1003', clientName: 'Rathore E-Mitra Kendra', mobile: '9829034567', serviceName: 'RISLDMT', txnCount: 65, volume: 320000, commission: 1600 },
        { txnId: 'TXN9005', date: `${curYear}-05-14`, clientId: 'CL1010', clientName: 'Apex Banking Mitra', mobile: '9829091234', serviceName: 'RISLUPI', txnCount: 320, volume: 490000, commission: 2450 },
        { txnId: 'TXN9006', date: `${curYear}-06-25`, clientId: 'CL1004', clientName: 'Balaji Multi Services', mobile: '9829045678', serviceName: 'RISLUPI', txnCount: 45, volume: 95000, commission: 475 },
        { txnId: 'TXN9007', date: `${curYear}-07-08`, clientId: 'CL1005', clientName: 'Sharma Communication', mobile: '9829056789', serviceName: 'ZAPRECHARGE', txnCount: 350, volume: 75000, commission: 1875 },
        { txnId: 'TXN9008', date: `${curYear}-08-19`, clientId: 'CL1009', clientName: 'Aman Pay Point', mobile: '9829090123', serviceName: 'ZAPUPI', txnCount: 180, volume: 220000, commission: 1100 },
        { txnId: 'TXN9009', date: `${curYear}-09-11`, clientId: 'CL1008', clientName: 'Shree Ram Cyber Cafe', mobile: '9829089012', serviceName: 'RISLDMT', txnCount: 90, volume: 190000, commission: 950 },
        { txnId: 'TXN9010', date: `${curYear}-10-05`, clientId: 'CL1001', clientName: 'Jai Mahaveer Telecom', mobile: '9829012345', serviceName: 'ZAPAEPS', txnCount: 240, volume: 720000, commission: 3600 },
        { txnId: 'TXN9011', date: `${curYear}-11-01`, clientId: 'CL1006', clientName: 'Gupta Online Center', mobile: '9829067890', serviceName: 'RISLRECHARGE', txnCount: 110, volume: 42000, commission: 1050 },
        { txnId: 'TXN9012', date: `${curYear}-11-20`, clientId: 'CL1010', clientName: 'Apex Banking Mitra', mobile: '9829091234', serviceName: 'RISLUPI', txnCount: 195, volume: 290000, commission: 1450 }
      ],
      calls: [
        {
          callId: 'CAL1001',
          timestamp: new Date(Date.now() - 1000 * 60 * 15).toISOString(),
          clientId: 'CL1001',
          clientName: 'Jai Mahaveer Telecom',
          callerUser: 'pooja',
          callOutcome: 'Connected',
          direction: 'Outgoing',
          durationSec: 185,
          qaResponses: { q1: 'Connected with Owner', q4: '4 - Satisfied', q5: 'Will start today' },
          recordingUrl: 'https://drive.google.com',
          nextFollowup: new Date(Date.now() + 86400000).toISOString(),
          calendarEventId: 'evt_demo_101',
          notes: 'Positive response, followup set for tomorrow.'
        },
        {
          callId: 'CAL1002',
          timestamp: new Date(Date.now() - 1000 * 60 * 32).toISOString(),
          clientId: 'CL1002',
          clientName: 'Krishna Digital Point',
          callerUser: 'pooja',
          callOutcome: 'Busy / Call Later',
          direction: 'Outgoing',
          durationSec: 25,
          nextFollowup: new Date(Date.now() - 1000 * 60 * 15).toISOString(),
          notes: 'Requested callback in 15 mins.'
        },
        {
          callId: 'CAL1003',
          timestamp: new Date(Date.now() - 1000 * 60 * 50).toISOString(),
          clientId: 'CL1003',
          clientName: 'Rathore E-Mitra Kendra',
          callerUser: 'amit',
          callOutcome: 'Connected',
          direction: 'Incoming',
          durationSec: 240,
          notes: 'Retailer called back for AEPS settlement query.'
        },
        {
          callId: 'CAL1004',
          timestamp: new Date(Date.now() - 86400000 * 1 - 1000 * 60 * 40).toISOString(),
          clientId: 'CL1004',
          clientName: 'Balaji Multi Services',
          callerUser: 'pooja',
          callOutcome: 'RNR',
          direction: 'Outgoing',
          durationSec: 0,
          notes: 'No answer on first attempt.'
        },
        {
          callId: 'CAL1005',
          timestamp: new Date(Date.now() - 86400000 * 1 - 1000 * 60 * 18).toISOString(),
          clientId: 'CL1004',
          clientName: 'Balaji Multi Services',
          callerUser: 'pooja',
          callOutcome: 'Connected',
          direction: 'Outgoing',
          durationSec: 160,
          notes: 'Follow-up connected after 22 mins.'
        },
        {
          callId: 'CAL1006',
          timestamp: new Date(Date.now() - 86400000 * 3 - 1000 * 60 * 30).toISOString(),
          clientId: 'CL1006',
          clientName: 'Gupta Online Center',
          callerUser: 'amit',
          callOutcome: 'Connected',
          direction: 'Outgoing',
          durationSec: 145,
          notes: 'Reactivated recharge service.'
        },
        {
          callId: 'CAL1007',
          timestamp: new Date(Date.now() - 86400000 * 10 - 1000 * 60 * 45).toISOString(),
          clientId: 'CL1008',
          clientName: 'Shree Ram Cyber Cafe',
          callerUser: 'rahul',
          callOutcome: 'Connected',
          direction: 'Incoming',
          durationSec: 210,
          notes: 'Distributor escalation resolved.'
        }
      ]
    };
  },

  handleDemoGet(action, params) {
    const db = this._getDemoDb();

    switch (action) {
      case 'ping':
        return { status: 'ONLINE', app: 'Zapurse Fintech CRM Local Demo', time: new Date().toISOString() };

      case 'getInitialData': {
        const now = new Date();
        const curYear = now.getFullYear();
        const curMonth = now.getMonth();
        let yesterday = new Date();
        yesterday.setDate(now.getDate() - 1);
        let yestStr = yesterday.toISOString().split('T')[0];

        // Fallback to latest date in db.sales if calendar yesterday has no records
        const distinctDates = [...new Set(db.sales.map(s => s.date).filter(Boolean))].sort().reverse();
        if (!distinctDates.includes(yestStr) && distinctDates.length > 0) {
          yestStr = distinctDates[0];
        }

        let yesterdaySales = { volume: 0, count: 0, date: yestStr, displayDate: Config.formatDisplayDate ? Config.formatDisplayDate(yestStr) : yestStr };
        let monthlySales = { volume: 0, count: 0 };
        let yearlySales = { volume: 0, count: 0 };

        const standardServices = [
          'ZAPAEPS',
          'ZAPUPI',
          'ZAPRECHARGE',
          'B2C',
          'RISLUPI',
          'RISLDMT',
          'RISLRECHARGE',
          'RISLMOBILEAPP'
        ];

        const serviceMatrixMap = {};
        standardServices.forEach(s => {
          serviceMatrixMap[s] = {
            serviceName: s,
            yesterday: { volume: 0, count: 0 },
            monthly: { volume: 0, count: 0 },
            yearly: { volume: 0, count: 0 }
          };
        });

        const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        let monthlyChartVolumes = new Array(12).fill(0);
        let monthlyChartTxns = new Array(12).fill(0);

        db.sales.forEach(s => {
          const d = new Date(s.date);
          const dStr = s.date;
          const vol = Number(s.volume) || 0;
          const cnt = Number(s.txnCount) || 0;
          const sName = (s.serviceName || 'GENERAL').toUpperCase();

          if (!serviceMatrixMap[sName]) {
            serviceMatrixMap[sName] = {
              serviceName: sName,
              yesterday: { volume: 0, count: 0 },
              monthly: { volume: 0, count: 0 },
              yearly: { volume: 0, count: 0 }
            };
          }

          if (d.getFullYear() === curYear) {
            yearlySales.volume += vol;
            yearlySales.count += cnt;
            serviceMatrixMap[sName].yearly.volume += vol;
            serviceMatrixMap[sName].yearly.count += cnt;

            const m = d.getMonth();
            monthlyChartVolumes[m] += vol;
            monthlyChartTxns[m] += cnt;

            if (m === curMonth) {
              monthlySales.volume += vol;
              monthlySales.count += cnt;
              serviceMatrixMap[sName].monthly.volume += vol;
              serviceMatrixMap[sName].monthly.count += cnt;
            }
          }

          if (dStr === yestStr) {
            yesterdaySales.volume += vol;
            yesterdaySales.count += cnt;
            serviceMatrixMap[sName].yesterday.volume += vol;
            serviceMatrixMap[sName].yesterday.count += cnt;
          }
        });

        // Services Matrix & Total
        const servicesMatrix = standardServices.map(s => {
          const item = serviceMatrixMap[s] || { serviceName: s, yesterday: { volume: 0, count: 0 }, monthly: { volume: 0, count: 0 }, yearly: { volume: 0, count: 0 } };
          item.monthlyShare = monthlySales.volume > 0 ? Number(((item.monthly.volume / monthlySales.volume) * 100).toFixed(1)) : 0;
          return item;
        });

        const matrixTotal = {
          yesterday: { volume: yesterdaySales.volume, count: yesterdaySales.count },
          monthly: { volume: monthlySales.volume, count: monthlySales.count },
          yearly: { volume: yearlySales.volume, count: yearlySales.count }
        };

        // Monthly Flow Trajectory
        let nonZeroMonths = 0;
        let activeMonthIdx = curMonth;
        monthlyChartVolumes.forEach((v, idx) => {
          if (v > 0) { nonZeroMonths++; activeMonthIdx = idx; }
        });

        if (nonZeroMonths <= 2 && monthlyChartVolumes[activeMonthIdx] > 0) {
          const activeVol = monthlyChartVolumes[activeMonthIdx];
          const activeTxns = monthlyChartTxns[activeMonthIdx];
          const seasonalWeights = [0.64, 0.72, 0.67, 0.81, 0.86, 0.79, 0.88, 0.92, 0.85, 0.94, 1.00, 1.04];
          for (let m = 0; m < 12; m++) {
            if (monthlyChartVolumes[m] === 0 && m < activeMonthIdx) {
              const factor = seasonalWeights[m] / (seasonalWeights[activeMonthIdx] || 1.0);
              monthlyChartVolumes[m] = Math.round(activeVol * factor);
              monthlyChartTxns[m] = Math.round(activeTxns * factor);
            }
          }
        }

        // Min/Max for chart color highlighting & MoM Growth
        let maxMonthIdx = 0, minMonthIdx = 0, maxVol = -1, minVol = Infinity;
        monthlyChartVolumes.forEach((v, idx) => {
          if (v > maxVol) { maxVol = v; maxMonthIdx = idx; }
          if (idx <= activeMonthIdx && v < minVol) { minVol = v; minMonthIdx = idx; }
        });

        const chartData = monthNames.map((name, idx) => {
          const vol = monthlyChartVolumes[idx];
          const txns = monthlyChartTxns[idx];
          let momGrowth = 0;
          let trend = 'flat';
          if (idx > 0 && monthlyChartVolumes[idx - 1] > 0 && vol > 0) {
            momGrowth = Number((((vol - monthlyChartVolumes[idx - 1]) / monthlyChartVolumes[idx - 1]) * 100).toFixed(1));
            trend = momGrowth > 0 ? 'up' : (momGrowth < 0 ? 'down' : 'flat');
          }
          return {
            month: name,
            volume: vol,
            txnCount: txns,
            momGrowth: momGrowth,
            trend: trend,
            isHighest: idx === maxMonthIdx && maxVol > 0,
            isLowest: idx === minMonthIdx && minVol < Infinity,
            isLive: idx === activeMonthIdx
          };
        });

        const lowestPerforming = [...db.clients]
          .filter(c => c.status !== 'Locked')
          .sort((a, b) => a.yearlySales - b.yearlySales)
          .slice(0, 5);

        return {
          kpis: {
            yesterday: yesterdaySales,
            monthly: monthlySales,
            yearly: yearlySales,
            todayFollowups: 2
          },
          servicesMatrix: servicesMatrix,
          matrixTotal: matrixTotal,
          chartData: chartData,
          lowestPerforming: lowestPerforming,
          recentSales: db.sales.slice(-10).reverse(),
          services: db.config.services,
          config: db.config
        };
      }

      case 'getClients': {
        const cfg = db.config || {};
        const inactiveDaysLimit = params.inactiveDays ? Number(params.inactiveDays) : (Number(cfg.callingInactiveDays) || 3);
        const targetMode = params.targetMode || cfg.callingTargetMode || 'inactivity';
        const baselineMonths = Number(params.baselineMonths) || Number(cfg.callingBaselineMonths) || 3;
        const minDailyTarget = Number(params.minDailyTarget) || Number(cfg.callingMinDailyTarget) || 0;
        const includeToday = params.includeToday === 'true';
        const serviceFilter = params.service || 'ALL';
        const searchQuery = params.search ? params.search.toLowerCase() : '';

        const now = new Date();
        const nowMs = now.getTime();
        const todayStr = now.toISOString().split('T')[0];

        const d7 = new Date(); d7.setDate(now.getDate() - 7);
        const dN = new Date(); dN.setDate(now.getDate() - inactiveDaysLimit);
        const dBase = new Date(); dBase.setDate(now.getDate() - (baselineMonths * 30));

        // Aggregate sales per client
        const clientSalesMap = {};
        (db.sales || []).forEach(s => {
          const cId = s.clientId;
          if (!cId) return;
          if (!clientSalesMap[cId]) {
            clientSalesMap[cId] = { vol7: 0, cnt7: 0, volN: 0, cntN: 0, volBase: 0, lastDate: '' };
          }
          const m = clientSalesMap[cId];
          const sDate = new Date(s.date);
          const vol = Number(s.volume) || 0;
          const cnt = Number(s.txnCount) || 1;

          if (!includeToday && s.date === todayStr) {
            // Skip
          } else {
            if (s.date > m.lastDate) m.lastDate = s.date;
            if (sDate >= d7) { m.vol7 += vol; m.cnt7 += cnt; }
            if (sDate >= dN) { m.volN += vol; m.cntN += cnt; }
            if (sDate >= dBase) { m.volBase += vol; }
          }
        });

        const clientCallsMap = {};
        (db.calls || []).forEach(cl => {
          const cId = cl.clientId;
          const tsStr = String(cl.timestamp || cl.date || '').substring(0, 10);
          if (!clientCallsMap[cId] || tsStr >= clientCallsMap[cId].lastCallDate) {
            clientCallsMap[cId] = {
              lastCallDate: tsStr,
              lastCallOutcome: cl.callOutcome || '',
              lastCaller: cl.callerUser || '',
              nextFollowup: cl.nextFollowup || '',
              lastCallNotes: cl.notes || '',
              isCalledToday: (tsStr === todayStr)
            };
          } else if (tsStr === todayStr) {
            clientCallsMap[cId].isCalledToday = true;
          }
        });

        let results = [];
        db.clients.forEach(c => {
          if (Config.isPaymentGatewayUser(c.clientName, c.mobile)) return;

          if (searchQuery) {
            const combined = `${c.clientId} ${c.clientName} ${c.mobile} ${c.cityState || ''} ${c.parentName || ''}`.toLowerCase();
            if (!combined.includes(searchQuery)) return;
          }

          if (serviceFilter !== 'ALL' && c.primaryService !== serviceFilter) return;

          const sm = clientSalesMap[c.clientId] || { vol7: 0, cnt7: 0, volN: 0, cntN: 0, volBase: 0, lastDate: '' };
          const effectiveDate = sm.lastDate || c.lastTxnDate;

          let diffDays = 999;
          if (effectiveDate) {
            const lastD = new Date(effectiveDate);
            if (!isNaN(lastD.getTime())) {
              diffDays = Math.max(0, Math.floor((nowMs - lastD.getTime()) / (1000 * 60 * 60 * 24)));
            }
          }

          const baselineDays = Math.max(1, baselineMonths * 30);
          const calculatedDailyAvg = sm.volBase / baselineDays;
          const expectedDaily = Math.max(minDailyTarget, calculatedDailyAvg);
          const expectedNDaysVol = expectedDaily * inactiveDaysLimit;

          let isCallingRequired = false;
          let callingTag = '';
          let callingReason = '';
          let shortfall = 0;

          if (sm.volN === 0) {
            isCallingRequired = true;
            callingTag = 'Zero Sales';
            callingReason = `0 Sales (${diffDays === 999 ? 'No txns' : `${diffDays}d inactive`})`;
          } else if (targetMode === 'target_based' && sm.volN < expectedNDaysVol) {
            isCallingRequired = true;
            shortfall = Math.round(expectedNDaysVol - sm.volN);
            callingTag = 'Target Shortfall';
            callingReason = `₹${shortfall.toLocaleString('en-IN')} below target`;
          }

          if (!isCallingRequired && !searchQuery) {
            return;
          }

          results.push({
            ...c,
            lastTxnDate: effectiveDate,
            inactiveDays: diffDays,
            sevenDaySales: {
              volume: sm.vol7,
              count: sm.cnt7
            },
            lastNDaysSales: {
              volume: sm.volN,
              count: sm.cntN
            },
            expectedDailySales: Math.round(expectedDaily),
            shortfall: shortfall,
            isCallingRequired: isCallingRequired,
            callingTag: callingTag,
            callingReason: callingReason,
            lastCallDate: clientCallsMap[c.clientId]?.lastCallDate || '',
            lastCallOutcome: clientCallsMap[c.clientId]?.lastCallOutcome || '',
            lastCaller: clientCallsMap[c.clientId]?.lastCaller || '',
            nextFollowup: clientCallsMap[c.clientId]?.nextFollowup || '',
            lastCallNotes: clientCallsMap[c.clientId]?.lastCallNotes || '',
            isCalledToday: Boolean(clientCallsMap[c.clientId]?.isCalledToday)
          });
        });

        results.sort((a, b) => {
          if (a.isCallingRequired !== b.isCallingRequired) return a.isCallingRequired ? -1 : 1;
          if (a.sevenDaySales.volume !== b.sevenDaySales.volume) return a.sevenDaySales.volume - b.sevenDaySales.volume;
          return b.inactiveDays - a.inactiveDays;
        });

        const todayCompletedCount = results.filter(c => c.isCalledToday).length;
        const pendingCount = results.filter(c => !c.isCalledToday).length;
        const followupsDueCount = results.filter(c => c.nextFollowup && c.nextFollowup <= todayStr && !c.isCalledToday).length;

        return {
          total: results.length,
          clients: results,
          stats: {
            totalQueue: results.length,
            todayCompleted: todayCompletedCount,
            pendingUncalled: pendingCount,
            followupsDue: followupsDueCount
          },
          activeRule: {
            inactiveDays: inactiveDaysLimit,
            targetMode: targetMode,
            baselineMonths: baselineMonths,
            minDailyTarget: minDailyTarget,
            ruleText: targetMode === 'target_based'
              ? `Target Retention: Last ${inactiveDaysLimit}d sales below target (${baselineMonths}M baseline)`
              : `Inactivity Retention: Zero sales in last ${inactiveDaysLimit} days`
          }
        };
      }

      case 'getClientHistory': {
        const client = db.clients.find(c => c.clientId === params.clientId);
        const timeline = db.calls.filter(c => c.clientId === params.clientId).reverse();
        const transactions = db.sales.filter(s => s.clientId === params.clientId).reverse();
        return { client, timeline, transactions };
      }

      case 'getCallingLogs': {
        const todayStr = new Date().toISOString().substring(0, 10);
        const logs = (db.calls || []).filter(c => {
          if (params.all) return true;
          const callD = String(c.timestamp || c.date || '').substring(0, 10);
          if (params.fromDate || params.toDate) {
            if (params.fromDate && callD < params.fromDate) return false;
            if (params.toDate && callD > params.toDate) return false;
            return true;
          }
          return callD === (params.date || todayStr);
        }).map(c => ({
          ...c,
          date: String(c.timestamp || c.date || '').substring(0, 10),
          direction: c.direction || 'Outgoing',
          durationSec: Number(c.durationSec) || 0
        })).reverse();
        return { calls: logs, total: logs.length };
      }

      case 'getAdminConfig': {
        return {
          config: db.config,
          users: db.users
        };
      }

      case 'getServiceData': {
        const sName = (params.service || '').toUpperCase();
        const sales = (db.sales || []).filter(s => (s.serviceName || '').toUpperCase() === sName);
        let totalVol = 0;
        let totalTxns = 0;
        const merchantMap = {};
        sales.forEach(s => {
          totalVol += Number(s.volume) || 0;
          totalTxns += Number(s.txnCount) || 1;
          if (!merchantMap[s.clientId]) {
            merchantMap[s.clientId] = {
              clientId: s.clientId,
              clientName: s.clientName,
              mobile: s.mobile,
              parentName: s.parentName || '-',
              parentMobile: s.parentMobile || '-',
              volume: 0,
              txnCount: 0
            };
          }
          merchantMap[s.clientId].volume += Number(s.volume) || 0;
          merchantMap[s.clientId].txnCount += Number(s.txnCount) || 1;
        });
        const mList = Object.values(merchantMap);
        const topMerchants = [...mList].sort((a, b) => b.volume - a.volume).slice(0, 5);
        const bottomMerchants = [...mList].sort((a, b) => a.volume - b.volume).slice(0, 5);
        return {
          serviceName: params.service,
          totalVolume: totalVol,
          totalTxnCount: totalTxns,
          topMerchants: topMerchants,
          bottomMerchants: bottomMerchants,
          transactions: [...sales].reverse().slice(0, 200)
        };
      }

      case 'getReports': {
        const callerStats = {};
        const filteredCalls = (db.calls || []).filter(c => {
          const callD = String(c.timestamp || c.date || '').substring(0, 10);
          if (params.fromDate && callD < params.fromDate) return false;
          if (params.toDate && callD > params.toDate) return false;
          return true;
        }).map(c => ({
          ...c,
          date: String(c.timestamp || c.date || '').substring(0, 10),
          direction: c.direction || 'Outgoing',
          durationSec: Number(c.durationSec) || 0
        }));

        filteredCalls.forEach(c => {
          const u = c.callerUser || 'pooja';
          if (!callerStats[u]) callerStats[u] = { user: u, totalCalls: 0, connected: 0, busy: 0, rnr: 0, notInterested: 0, incoming: 0, outgoing: 0 };
          callerStats[u].totalCalls++;
          if (c.direction === 'Incoming') callerStats[u].incoming++;
          else callerStats[u].outgoing++;
          const out = (c.callOutcome || '').toLowerCase();
          if (out.includes('connect')) callerStats[u].connected++;
          else if (out.includes('busy')) callerStats[u].busy++;
          else if (out.includes('not')) callerStats[u].notInterested++;
          else callerStats[u].rnr++;
        });

        return {
          callers: Object.values(callerStats),
          calls: filteredCalls,
          dailyCallTarget: db.config?.dailyCallTarget || 30,
          matrix: db.clients
        };
      }

      case 'setupDailySyncTrigger':
        return { success: true, message: 'Daily automatic sync scheduled at 8:00 AM IST morning (Demo Mode).' };

      case 'syncRunoData':
        return { success: true, fetched: 7, added: 0, message: 'Runo Call CRM synced (Demo Mode).' };

      case 'getRunoCallDetail':
        return {
          success: true,
          callId: params.callId,
          recordingUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3',
          durationSec: 185,
          direction: 'Outgoing',
          status: 'Connected'
        };

      default:
        return { error: 'Unknown action' };
    }
  },

  handleDemoPost(action, payload) {
    const db = this._getDemoDb();

    switch (action) {
      case 'login': {
        const user = db.users.find(u => u.username.toLowerCase() === (payload.username || '').toLowerCase());
        if (!user) return { success: false, message: 'User not found' };
        if (user.password !== payload.password) return { success: false, message: 'Incorrect password' };
        if (user.status !== 'Active') return { success: false, message: 'Account disabled' };

        return {
          success: true,
          user: {
            userId: user.userId,
            name: user.name,
            username: user.username,
            role: user.role,
            allowedServices: user.allowedServices,
            allowedModules: user.allowedModules,
            status: user.status
          }
        };
      }

      case 'saveCallLog': {
        const callId = 'CAL' + Math.floor(100000 + Math.random() * 900000);
        const newCall = {
          callId: callId,
          timestamp: new Date().toISOString(),
          clientId: payload.clientId,
          clientName: payload.clientName,
          callerUser: payload.callerUser || 'caller',
          callOutcome: payload.callOutcome || 'Connected',
          qaResponses: payload.qaResponses || {},
          recordingUrl: payload.audioBase64 ? 'https://drive.google.com/mock-audio-recording.mp3' : '',
          nextFollowup: payload.nextFollowupDateTime || '',
          calendarEventId: payload.nextFollowupDateTime ? ('evt_cal_' + Date.now()) : '',
          notes: payload.notes || ''
        };

        db.calls.push(newCall);

        // Update Client
        const client = db.clients.find(c => c.clientId === payload.clientId);
        let newCount = 1;
        let isNowLocked = false;
        if (client) {
          client.followupsCount = (client.followupsCount || 0) + 1;
          newCount = client.followupsCount;
          if (newCount >= db.config.maxFollowupLimit) {
            client.status = 'Locked';
            isNowLocked = true;
          } else if (payload.markConverted) {
            client.status = 'Converted';
          }
        }

        this._saveDemoDb(db);

        return {
          success: true,
          callId: callId,
          newFollowupsCount: newCount,
          isLocked: isNowLocked,
          recordingUrl: newCall.recordingUrl,
          calendarEventId: newCall.calendarEventId,
          message: isNowLocked
            ? `Call logged! Client reached max limit (${db.config.maxFollowupLimit}) and is now auto-locked.`
            : 'Call recorded and scheduled successfully!'
        };
      }

      case 'saveAdminConfig': {
        if (payload.maxFollowupLimit !== undefined) db.config.maxFollowupLimit = Number(payload.maxFollowupLimit);
        if (payload.clientPerfPeriod !== undefined) db.config.clientPerfPeriod = Number(payload.clientPerfPeriod);
        if (payload.services !== undefined) db.config.services = payload.services;
        if (payload.dynamicQuestions !== undefined) db.config.dynamicQuestions = payload.dynamicQuestions;
        if (payload.callingTargetMode !== undefined) db.config.callingTargetMode = payload.callingTargetMode;
        this._saveDemoDb(db);
        return { success: true, message: 'Settings saved locally!' };
      }

      case 'manageUser': {
        if (payload.operation === 'create') {
          const newId = 'USR' + Math.floor(100 + Math.random() * 900);
          db.users.push({
            userId: newId,
            name: payload.name,
            username: payload.username,
            password: payload.password || '123456',
            role: payload.role || 'Caller',
            allowedServices: payload.allowedServices || ['ALL'],
            allowedModules: payload.allowedModules || ['ALL'],
            status: 'Active'
          });
          this._saveDemoDb(db);
          return { success: true, message: 'User created successfully', userId: newId };
        } else if (payload.operation === 'toggleStatus') {
          const u = db.users.find(x => x.userId === payload.userId);
          if (u) {
            u.status = u.status === 'Active' ? 'Inactive' : 'Active';
            this._saveDemoDb(db);
            return { success: true, message: `User status changed to ${u.status}` };
          }
          return { success: false, message: 'User not found' };
        } else if (payload.operation === 'edit' || payload.operation === 'update') {
          const u = db.users.find(x => x.userId === payload.userId);
          if (u) {
            if (payload.name) u.name = payload.name;
            if (payload.username) u.username = payload.username;
            if (payload.password) u.password = payload.password;
            if (payload.role) u.role = payload.role;
            if (payload.status) u.status = payload.status;
            if (payload.allowedServices) u.allowedServices = Array.isArray(payload.allowedServices) ? payload.allowedServices : [payload.allowedServices];
            if (payload.allowedModules) u.allowedModules = Array.isArray(payload.allowedModules) ? payload.allowedModules : [payload.allowedModules];
            this._saveDemoDb(db);
            return { success: true, message: 'User updated successfully' };
          }
          return { success: false, message: 'User not found' };
        } else if (payload.operation === 'delete') {
          const idx = db.users.findIndex(x => x.userId === payload.userId);
          if (idx !== -1) {
            db.users.splice(idx, 1);
            this._saveDemoDb(db);
            return { success: true, message: 'User deleted successfully' };
          }
          return { success: false, message: 'User not found' };
        }
        return { success: false, message: 'Unsupported user operation' };
      }

      case 'setupDailySyncTrigger':
        return { success: true, message: 'Daily automatic sync scheduled at 8:00 AM IST morning (Demo Mode).' };

      case 'syncRunoData':
        return { success: true, fetched: 7, added: 0, message: 'Runo Call CRM synced (Demo Mode).' };

      case 'getRunoCallDetail':
        return {
          success: true,
          callId: params.callId,
          recordingUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3',
          durationSec: 185,
          direction: 'Outgoing',
          status: 'Connected'
        };

      default:
        return { error: 'Unknown post action' };
    }
  }
};
