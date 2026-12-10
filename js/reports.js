/**
 * ==============================================================================
 * ZAPURSE FINTECH CRM - ANALYTICS, TELECALLER PRODUCTIVITY & REPORTS CONTROLLER
 * ==============================================================================
 */

const Reports = {
  cachedMatrix: [],
  allCalls: [],
  activePeriod: 'month', // 'today' | 'week' | 'month' | 'all' | 'custom'
  activeGrouping: 'day', // 'day' | 'week' | 'month'
  customFromDate: '',
  customToDate: '',
  dailyCallTarget: 30,

  formatIsoDate(d) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  },

  formatDuration(sec) {
    if (!sec || sec <= 0 || isNaN(sec)) return '--';
    const totalSec = Math.round(sec);
    if (totalSec < 60) return `${totalSec}s`;
    const mins = Math.floor(totalSec / 60);
    const remSec = totalSec % 60;
    if (mins < 60) return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
  },

  getWeekKey(isoDate) {
    if (!isoDate) return 'Unknown';
    const parts = isoDate.split('-');
    if (parts.length !== 3) return isoDate;
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1); // Monday start
    const monday = new Date(d);
    monday.setDate(diff);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    const fmt = (dt) => `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
    return `${fmt(monday)} - ${fmt(sunday)}`;
  },

  getMonthKey(isoDate) {
    if (!isoDate) return 'Unknown';
    const parts = isoDate.split('-');
    if (parts.length !== 3) return isoDate;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[Number(parts[1]) - 1] || parts[1]} ${parts[0]}`;
  },

  async load() {
    try {
      const savedTarget = localStorage.getItem('zapurse_daily_call_target');
      if (savedTarget && Number(savedTarget) > 0) {
        this.dailyCallTarget = Number(savedTarget);
      }

      const res = await Api.get('getReports');
      if (res.dailyCallTarget && !savedTarget) {
        this.dailyCallTarget = Number(res.dailyCallTarget) || 30;
      }

      const tgtInput = document.getElementById('reports-daily-target-input');
      if (tgtInput) tgtInput.value = this.dailyCallTarget;

      // Store raw calls (normalize date & timestamp)
      this.allCalls = (res.calls || []).map(c => {
        const dateStr = c.date || String(c.timestamp || '').substring(0, 10);
        return {
          ...c,
          date: dateStr,
          callerUser: c.callerUser || 'Staff',
          direction: c.direction || 'Outgoing',
          tsMs: c.timestamp ? new Date(c.timestamp).getTime() : (dateStr ? new Date(dateStr + 'T10:00:00').getTime() : 0)
        };
      });

      // Fallback if backend returned aggregated callers without raw calls array
      this.fallbackCallers = res.callers || [];

      this.populateCallerDropdown();
      this.setPeriod(this.activePeriod, false);
      this.renderAnalytics();

      // Render Client Performance Matrix
      this.cachedMatrix = res.matrix || [];
      this.renderMatrix(this.cachedMatrix);
    } catch (err) {
      console.error('Failed to load reports:', err);
    }
  },

  populateCallerDropdown() {
    const sel = document.getElementById('reports-caller-filter');
    if (!sel) return;
    const cur = sel.value || 'ALL';
    const names = [...new Set([
      ...this.allCalls.map(c => c.callerUser),
      ...(this.fallbackCallers || []).map(c => c.user)
    ].filter(Boolean))].sort();

    sel.innerHTML = `<option value="ALL">All Telecallers</option>` +
      names.map(n => `<option value="${n}" ${n === cur ? 'selected' : ''}>${n}</option>`).join('');
  },

  setPeriod(period, shouldRender = true) {
    this.activePeriod = period;
    const now = new Date();
    const todayIso = this.formatIsoDate(now);

    ['today', 'week', 'month', 'all'].forEach(p => {
      const btn = document.getElementById(`rep-pill-${p}`);
      if (!btn) return;
      if (p === period) {
        btn.className = 'rep-pill-btn active px-3 py-1.5 rounded-xl text-xs font-bold bg-brand-600 text-white shadow-sm transition cursor-pointer';
      } else {
        btn.className = 'rep-pill-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800 text-slate-300 border border-slate-700 hover:text-white transition cursor-pointer';
      }
    });

    const fromEl = document.getElementById('reports-from-date');
    const toEl = document.getElementById('reports-to-date');

    if (period === 'today') {
      this.customFromDate = todayIso;
      this.customToDate = todayIso;
    } else if (period === 'week') {
      const d = new Date(now);
      d.setDate(now.getDate() - 6);
      this.customFromDate = this.formatIsoDate(d);
      this.customToDate = todayIso;
    } else if (period === 'month') {
      const d = new Date(now);
      d.setDate(now.getDate() - 29);
      this.customFromDate = this.formatIsoDate(d);
      this.customToDate = todayIso;
    } else if (period === 'all') {
      this.customFromDate = '';
      this.customToDate = '';
    }

    if (fromEl && period !== 'custom') fromEl.value = this.customFromDate;
    if (toEl && period !== 'custom') toEl.value = this.customToDate;

    if (shouldRender) this.renderAnalytics();
  },

  applyCustomDateFilter() {
    const fromVal = document.getElementById('reports-from-date')?.value || '';
    const toVal = document.getElementById('reports-to-date')?.value || '';
    if (!fromVal && !toVal) {
      this.setPeriod('all');
      return;
    }
    this.activePeriod = 'custom';
    this.customFromDate = fromVal;
    this.customToDate = toVal;
    ['today', 'week', 'month', 'all'].forEach(p => {
      const btn = document.getElementById(`rep-pill-${p}`);
      if (btn) btn.className = 'rep-pill-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800 text-slate-300 border border-slate-700 hover:text-white transition cursor-pointer';
    });
    this.renderAnalytics();
  },

  setGrouping(grp) {
    this.activeGrouping = grp;
    ['day', 'week', 'month'].forEach(g => {
      const btn = document.getElementById(`rep-grp-${g}`);
      if (!btn) return;
      if (g === grp) {
        btn.className = 'px-2.5 py-1 text-xs rounded-lg bg-brand-600 text-white font-semibold transition cursor-pointer';
      } else {
        btn.className = 'px-2.5 py-1 text-xs rounded-lg text-slate-400 hover:text-white font-medium transition cursor-pointer';
      }
    });
    this.renderAnalytics();
  },

  async updateDailyTarget() {
    const val = Number(document.getElementById('reports-daily-target-input')?.value) || 30;
    this.dailyCallTarget = Math.max(1, val);
    localStorage.setItem('zapurse_daily_call_target', String(this.dailyCallTarget));
    this.renderAnalytics();
    if (window.Auth && Auth.isAdmin()) {
      try {
        await Api.post('saveAdminConfig', { dailyCallTarget: this.dailyCallTarget });
      } catch (e) {}
    }
    if (window.Swal) {
      Swal.fire({ toast: true, position: 'top-end', icon: 'success', title: `Daily target set to ${this.dailyCallTarget} calls/day`, showConfirmButton: false, timer: 1800 });
    }
  },

  getFilteredCalls() {
    const callerFilter = document.getElementById('reports-caller-filter')?.value || 'ALL';
    return this.allCalls.filter(c => {
      if (callerFilter !== 'ALL' && c.callerUser !== callerFilter) return false;
      if (this.customFromDate && (!c.date || c.date < this.customFromDate)) return false;
      if (this.customToDate && (!c.date || c.date > this.customToDate)) return false;
      return true;
    });
  },

  getPeriodDayCount(filteredCalls) {
    if (this.customFromDate && this.customToDate) {
      const d1 = new Date(this.customFromDate);
      const d2 = new Date(this.customToDate);
      if (!isNaN(d1) && !isNaN(d2)) {
        return Math.max(1, Math.round((d2 - d1) / 86400000) + 1);
      }
    }
    const uniqueDays = new Set(filteredCalls.map(c => c.date).filter(Boolean));
    return Math.max(1, uniqueDays.size);
  },

  /**
   * Shared analytics calculator for both Reports & Calling Leaderboard
   */
  computeTelecallerMetrics(callsList, dailyTarget = 30, periodDays = 1) {
    const callersMap = {};
    const callsByClient = {};

    (callsList || []).forEach(c => {
      const u = c.callerUser || 'Staff';
      if (!callersMap[u]) {
        callersMap[u] = {
          user: u,
          totalCalls: 0,
          connected: 0,
          busy: 0,
          rnr: 0,
          callbacks: 0,
          notInterested: 0,
          outgoing: 0,
          incoming: 0,
          timestampsByDay: {},
          responseDelaysSec: []
        };
      }
      const st = callersMap[u];
      st.totalCalls++;
      if (c.direction === 'Incoming') st.incoming++;
      else st.outgoing++;

      const out = String(c.callOutcome || '').toLowerCase();
      if (out.includes('connect')) st.connected++;
      else if (out.includes('busy')) { st.busy++; st.callbacks++; }
      else if (out.includes('not') || out.includes('switch')) st.notInterested++;
      else st.rnr++;

      if (c.tsMs > 0 && c.date) {
        if (!st.timestampsByDay[c.date]) st.timestampsByDay[c.date] = [];
        st.timestampsByDay[c.date].push(c.tsMs);
      }

      if (c.clientId && c.tsMs > 0) {
        if (!callsByClient[c.clientId]) callsByClient[c.clientId] = [];
        callsByClient[c.clientId].push(c);
      }
    });

    // Compute Next Response Time per client (time between consecutive calls on the same client)
    Object.values(callsByClient).forEach(list => {
      list.sort((a, b) => a.tsMs - b.tsMs);
      for (let i = 1; i < list.length; i++) {
        const prev = list[i - 1];
        const curr = list[i];
        const diffSec = (curr.tsMs - prev.tsMs) / 1000;
        if (diffSec > 10 && diffSec <= 86400 * 7 && callersMap[curr.callerUser]) {
          callersMap[curr.callerUser].responseDelaysSec.push(diffSec);
        }
      }
    });

    // Finalize Avg Call Gap & Avg Response Time for each caller
    const allGaps = [];
    const allResponses = [];

    const callers = Object.values(callersMap).map(st => {
      const gapsSec = [];
      Object.values(st.timestampsByDay).forEach(dayTs => {
        dayTs.sort((a, b) => a - b);
        for (let i = 1; i < dayTs.length; i++) {
          const gap = (dayTs[i] - dayTs[i - 1]) / 1000;
          // Count intra-day intervals between 10s and 3 hours
          if (gap >= 10 && gap <= 10800) {
            gapsSec.push(gap);
            allGaps.push(gap);
          }
        }
      });

      st.responseDelaysSec.forEach(r => allResponses.push(r));

      const avgGapSec = gapsSec.length > 0 ? gapsSec.reduce((a, b) => a + b, 0) / gapsSec.length : 0;
      const avgRespSec = st.responseDelaysSec.length > 0
        ? st.responseDelaysSec.reduce((a, b) => a + b, 0) / st.responseDelaysSec.length
        : 0;
      const targetForPeriod = dailyTarget * Math.max(1, periodDays);

      return {
        ...st,
        avgGapSec,
        avgRespSec,
        target: targetForPeriod,
        targetPct: targetForPeriod > 0 ? Math.min(100, Math.round((st.totalCalls / targetForPeriod) * 100)) : 0
      };
    }).sort((a, b) => b.totalCalls - a.totalCalls);

    const overallAvgGapSec = allGaps.length > 0 ? allGaps.reduce((a, b) => a + b, 0) / allGaps.length : 0;
    const overallAvgRespSec = allResponses.length > 0 ? allResponses.reduce((a, b) => a + b, 0) / allResponses.length : 0;

    return { callers, overallAvgGapSec, overallAvgRespSec };
  },

  renderAnalytics() {
    const filtered = this.getFilteredCalls();
    const periodDays = this.getPeriodDayCount(filtered);
    const { callers, overallAvgGapSec, overallAvgRespSec } = this.computeTelecallerMetrics(
      filtered,
      this.dailyCallTarget,
      periodDays
    );

    // Update Summary KPIs
    const totalCalls = filtered.length;
    const totalConnected = filtered.filter(c => String(c.callOutcome || '').toLowerCase().includes('connect')).length;
    const totalOutgoing = filtered.filter(c => c.direction !== 'Incoming').length;
    const totalIncoming = filtered.filter(c => c.direction === 'Incoming').length;
    const totalRnrBusy = totalCalls - totalConnected;
    const callerCount = Math.max(1, callers.length);
    const totalTarget = this.dailyCallTarget * periodDays * callerCount;
    const connectRate = totalCalls > 0 ? Math.round((totalConnected / totalCalls) * 100) : 0;

    const setEl = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    setEl('rep-kpi-total', totalCalls);
    setEl('rep-kpi-target-sub', `/ ${totalTarget} Target`);
    setEl('rep-kpi-inout-sub', `${totalOutgoing} Outgoing • ${totalIncoming} Incoming`);
    setEl('rep-kpi-connect-rate', `${connectRate}%`);
    setEl('rep-kpi-connected-count', `${totalConnected} connected`);
    setEl('rep-kpi-rnr-sub', `${totalRnrBusy} RNR / Busy / Other`);
    setEl('rep-kpi-avg-gap', this.formatDuration(overallAvgGapSec));
    setEl('rep-kpi-avg-response', this.formatDuration(overallAvgRespSec));

    // Render Caller Cards
    this.renderCallerProductivity(callers);

    // Render Day/Week/Month Breakdown Table
    this.renderBreakdownTable(filtered);

    // Render Detailed Runo + CRM Call Logs & Recordings Table
    this.renderCallLogsTable(filtered);

    if (window.lucide) lucide.createIcons();
  },

  async syncRunoCalls() {
    const icon = document.getElementById('icon-sync-runo-reports');
    if (icon) icon.classList.add('animate-spin');

    try {
      const params = {};
      if (this.customFromDate && this.customToDate) {
        params.fromDate = this.customFromDate;
        params.toDate = this.customToDate;
      } else {
        params.days = 3;
      }
      const res = await Api.get('syncRunoData', params, { bypassCache: true });
      if (res && res.success) {
        if (window.Api && typeof Api.clearCache === 'function') Api.clearCache('getReports');
        if (window.Swal) {
          Swal.fire({
            icon: 'success',
            title: 'Runo Sync Complete',
            text: res.message || `Synced ${res.added || 0} new interactions from Runo.`,
            timer: 2000,
            showConfirmButton: false
          });
        }
        await this.load();
      } else {
        Swal.fire('Runo Sync Notice', res?.message || 'Could not sync Runo interactions.', 'warning');
      }
    } catch (err) {
      Swal.fire('Runo Sync Error', err.message || 'Network error while syncing Runo.', 'error');
    } finally {
      if (icon) icon.classList.remove('animate-spin');
    }
  },

  async fetchRunoRecording(callId) {
    if (!callId) return;
    Swal.fire({
      title: 'Fetching Recording...',
      text: 'Connecting to Runo Call Detail API',
      allowOutsideClick: false,
      didOpen: () => Swal.showLoading()
    });

    try {
      const res = await Api.get('getRunoCallDetail', { callId }, { bypassCache: true });
      if (res && res.recordingUrl) {
        // Update local cache
        const target = this.allCalls.find(c => String(c.callId) === String(callId));
        if (target) {
          target.recordingUrl = res.recordingUrl;
          if (res.durationSec) target.durationSec = res.durationSec;
        }
        this.renderCallLogsTable(this.getFilteredCalls());

        Swal.fire({
          title: 'Call Recording',
          html: `
            <div class="space-y-3 text-xs text-left">
              <p class="text-slate-300"><strong>Call ID:</strong> <span class="font-mono">${callId}</span></p>
              ${res.durationSec ? `<p class="text-slate-300"><strong>Duration:</strong> ${this.formatDuration(res.durationSec)}</p>` : ''}
              <audio controls autoplay class="w-full" src="${res.recordingUrl}"></audio>
              <a href="${res.recordingUrl}" target="_blank" class="inline-block text-brand-400 underline font-semibold">Open / Download Recording</a>
            </div>
          `,
          showConfirmButton: true,
          confirmButtonText: 'Close'
        });
      } else {
        Swal.fire('No Recording', res?.message || 'Recording URL not available for this Call ID in Runo.', 'info');
      }
    } catch (err) {
      Swal.fire('Error', err.message || 'Failed to fetch recording from Runo.', 'error');
    }
  },

  renderCallLogsTable(callsList) {
    const tbody = document.getElementById('reports-call-logs-tbody');
    const badge = document.getElementById('reports-logs-count-badge');
    if (!tbody) return;

    const sorted = [...(callsList || [])].sort((a, b) => (b.tsMs || 0) - (a.tsMs || 0)).slice(0, 150);
    if (badge) badge.textContent = `${callsList.length} calls`;

    if (sorted.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="text-center py-6 text-slate-500">No calls found. Click "Sync Runo Calls" to pull interactions from Runo.</td></tr>`;
      return;
    }

    tbody.innerHTML = sorted.map(c => {
      const isIn = c.direction === 'Incoming';
      const dirBadge = isIn
        ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/15 text-indigo-400 border border-indigo-500/30">Incoming</span>`
        : `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/15 text-sky-400 border border-sky-500/30">Outgoing</span>`;

      const timeStr = c.timestamp
        ? new Date(c.timestamp).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
        : (c.date || '-');

      const recBtn = c.recordingUrl
        ? `<a href="${c.recordingUrl}" target="_blank" class="px-2 py-1 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 rounded-lg text-[10px] font-bold inline-flex items-center gap-1"><i data-lucide="play" class="w-3 h-3"></i>Play</a>`
        : (c.source === 'Runo' && c.callId
          ? `<button type="button" onclick="Reports.fetchRunoRecording('${String(c.callId).replace(/'/g, "\\'")}')" class="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded-lg text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"><i data-lucide="headphones" class="w-3 h-3"></i>Fetch</button>`
          : `<span class="text-slate-600 text-[10px]">--</span>`);

      const prioTag = c.priority ? `<span class="ml-1 px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-500/15 text-amber-400">${c.priority}</span>` : '';
      const followupLine = c.nextFollowup ? `<div class="text-[10px] text-amber-400 mt-0.5">Followup: ${String(c.nextFollowup).substring(0, 16).replace('T', ' ')}</div>` : '';

      return `
        <tr class="hover:bg-slate-800/40 transition">
          <td class="py-2.5 px-3 font-mono text-[11px] text-slate-300 whitespace-nowrap">${timeStr}</td>
          <td class="py-2.5 px-3 font-bold text-brand-400 capitalize whitespace-nowrap">${c.callerUser || '-'}</td>
          <td class="py-2.5 px-3">
            <div class="font-bold text-white">${c.clientName || 'Customer'}</div>
            <div class="text-[10px] text-slate-400 font-mono">${c.phone || c.clientId || '-'}</div>
          </td>
          <td class="py-2.5 px-3 text-center">${dirBadge}</td>
          <td class="py-2.5 px-3 text-right font-mono text-slate-200">${this.formatDuration(c.durationSec)}</td>
          <td class="py-2.5 px-3 whitespace-nowrap">
            <span class="font-semibold text-emerald-400">${c.callOutcome || '-'}</span>${prioTag}
          </td>
          <td class="py-2.5 px-3 max-w-[220px]">
            <div class="truncate text-slate-300" title="${String(c.notes || '').replace(/"/g, '&quot;')}">${c.notes || '-'}</div>
            ${followupLine}
          </td>
          <td class="py-2.5 px-3 text-center whitespace-nowrap">${recBtn}</td>
        </tr>
      `;
    }).join('');
  },

  renderCallerProductivity(callers) {
    const container = document.getElementById('caller-productivity-grid');
    if (!container) return;

    if (!callers || callers.length === 0) {
      container.innerHTML = `<div class="col-span-full text-center py-8 text-slate-500 text-xs">No telecaller activity found for the selected date range.</div>`;
      return;
    }

    container.innerHTML = callers.map((c, idx) => {
      const total = c.totalCalls || 1;
      const connectRate = Math.round(((c.connected || 0) / total) * 100);
      const pctColor = c.targetPct >= 100 ? 'bg-emerald-500' : (c.targetPct >= 60 ? 'bg-brand-500' : 'bg-amber-500');

      return `
        <div class="p-4 bg-slate-950/80 border border-slate-800 rounded-xl space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0">
              <div class="w-8 h-8 rounded-full bg-brand-600/20 text-brand-400 font-extrabold flex items-center justify-center text-xs shrink-0">
                #${idx + 1}
              </div>
              <div class="min-w-0">
                <span class="font-bold text-white text-sm capitalize block truncate">${c.user}</span>
                <span class="text-[10px] text-slate-400">Out: ${c.outgoing} • In: ${c.incoming}</span>
              </div>
            </div>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
              ${connectRate}% Connected
            </span>
          </div>

          <!-- Target Progress -->
          <div class="space-y-1">
            <div class="flex items-center justify-between text-[11px]">
              <span class="text-slate-400 font-medium">Target Progress</span>
              <span class="font-mono font-bold text-white">${c.totalCalls} / ${c.target} (${c.targetPct}%)</span>
            </div>
            <div class="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div class="h-full ${pctColor} rounded-full transition-all" style="width: ${c.targetPct}%"></div>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-2 text-center pt-1.5 border-t border-slate-800/80">
            <div class="p-1.5 bg-slate-900/70 rounded-lg">
              <span class="text-[10px] text-slate-400 block">Connected</span>
              <span class="text-sm font-bold text-emerald-400">${c.connected}</span>
            </div>
            <div class="p-1.5 bg-slate-900/70 rounded-lg">
              <span class="text-[10px] text-slate-400 block">Avg Gap</span>
              <span class="text-xs font-bold text-amber-400 font-mono">${this.formatDuration(c.avgGapSec)}</span>
            </div>
            <div class="p-1.5 bg-slate-900/70 rounded-lg">
              <span class="text-[10px] text-slate-400 block">Next Resp</span>
              <span class="text-xs font-bold text-purple-400 font-mono">${this.formatDuration(c.avgRespSec)}</span>
            </div>
          </div>
        </div>
      `;
    }).join('');
  },

  renderBreakdownTable(callsList) {
    const tbody = document.getElementById('reports-breakdown-tbody');
    if (!tbody) return;

    if (!callsList || callsList.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9" class="text-center py-6 text-slate-500">No calls logged in the selected period.</td></tr>`;
      return;
    }

    const groups = {};
    callsList.forEach(c => {
      let periodLabel = c.date || 'Unknown';
      let periodDays = 1;
      if (this.activeGrouping === 'week') {
        periodLabel = this.getWeekKey(c.date);
        periodDays = 7;
      } else if (this.activeGrouping === 'month') {
        periodLabel = this.getMonthKey(c.date);
        periodDays = 30;
      }
      const key = `${periodLabel}__${c.callerUser}`;
      if (!groups[key]) {
        groups[key] = { periodLabel, periodSort: c.date || '', user: c.callerUser, periodDays, calls: [] };
      }
      groups[key].calls.push(c);
    });

    const rows = Object.values(groups)
      .sort((a, b) => b.periodSort.localeCompare(a.periodSort) || b.calls.length - a.calls.length)
      .map(g => {
        const { callers } = this.computeTelecallerMetrics(g.calls, this.dailyCallTarget, g.periodDays);
        const st = callers[0] || { totalCalls: 0, connected: 0, outgoing: 0, incoming: 0, avgGapSec: 0, avgRespSec: 0, target: this.dailyCallTarget };
        const metTarget = st.totalCalls >= st.target;
        return `
          <tr class="hover:bg-slate-800/40 transition">
            <td class="py-2.5 px-3 font-mono font-semibold text-white whitespace-nowrap">${g.periodLabel}</td>
            <td class="py-2.5 px-3 font-bold text-brand-400 capitalize">${g.user}</td>
            <td class="py-2.5 px-3 text-right font-mono text-slate-400">${st.target}</td>
            <td class="py-2.5 px-3 text-right font-mono font-bold ${metTarget ? 'text-emerald-400' : 'text-white'}">${st.totalCalls}</td>
            <td class="py-2.5 px-3 text-right font-mono text-emerald-400">${st.connected}</td>
            <td class="py-2.5 px-3 text-right font-mono text-sky-400">${st.outgoing}</td>
            <td class="py-2.5 px-3 text-right font-mono text-indigo-400">${st.incoming}</td>
            <td class="py-2.5 px-3 text-right font-mono text-amber-400">${this.formatDuration(st.avgGapSec)}</td>
            <td class="py-2.5 px-3 text-right font-mono text-purple-400">${this.formatDuration(st.avgRespSec)}</td>
          </tr>
        `;
      });

    tbody.innerHTML = rows.join('');
  },

  exportTelecallerCSV() {
    const filtered = this.getFilteredCalls();
    if (!filtered.length) {
      Swal.fire('No Data', 'No telecaller calls in selected period to export.', 'info');
      return;
    }
    const headers = ['Date', 'Timestamp', 'Caller', 'Direction', 'Client ID', 'Client Name', 'Outcome', 'Notes'];
    const rows = filtered.map(c => [
      `"${c.date}"`,
      `"${c.timestamp || ''}"`,
      `"${c.callerUser}"`,
      `"${c.direction || 'Outgoing'}"`,
      `"${c.clientId}"`,
      `"${String(c.clientName || '').replace(/"/g, '""')}"`,
      `"${c.callOutcome || ''}"`,
      `"${String(c.notes || '').replace(/"/g, '""')}"`
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute('download', `Telecaller_Report_${this.activePeriod}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  },

  renderMatrix(matrix) {
    const tbody = document.getElementById('matrix-tbody');
    if (!tbody) return;

    if (!matrix || matrix.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="text-center py-6 text-slate-500">No client records available.</td></tr>`;
      return;
    }

    tbody.innerHTML = matrix.map(m => {
      const followups = m.followupsCount !== undefined ? m.followupsCount : (m.followups || 0);
      const isLocked = m.status === 'Locked' || followups >= 5;

      return `
        <tr class="hover:bg-slate-800/40 transition">
          <td class="py-3 px-3.5 font-mono text-brand-400 font-semibold">${m.clientId}</td>
          <td class="py-3 px-3.5 font-bold text-white">${m.clientName}</td>
          <td class="py-3 px-3.5 text-slate-400 font-mono">${m.mobile}</td>
          <td class="py-3 px-3.5 text-slate-300 font-medium">${m.cityState || m.city || 'India'}</td>
          <td class="py-3 px-3.5 whitespace-nowrap">
            ${Config.getServiceBadgeHtml(m.primaryService || m.service || 'General')}
          </td>
          <td class="py-3 px-3.5 text-right font-mono font-bold text-white">
            ₹${Number(m.yearlySales || 0).toLocaleString('en-IN')}
          </td>
          <td class="py-3 px-3.5 text-center font-bold">
            <span class="${isLocked ? 'text-rose-400 font-extrabold' : 'text-slate-300'}">
              ${followups} / 5
            </span>
          </td>
          <td class="py-3 px-3.5 text-center">
            <span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold ${isLocked ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20' : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'}">
              ${isLocked ? 'Locked' : (m.status || 'Active')}
            </span>
          </td>
        </tr>
      `;
    }).join('');
  },

  exportReportCSV() {
    if (!this.cachedMatrix || this.cachedMatrix.length === 0) {
      Swal.fire('No Data', 'No matrix data available to export', 'info');
      return;
    }

    const headers = ['Client ID', 'Client Name', 'Mobile', 'City/State', 'Primary Service', 'Yearly Sales (INR)', 'Followups Count', 'Status'];
    const rows = this.cachedMatrix.map(m => [
      `"${m.clientId}"`,
      `"${m.clientName.replace(/"/g, '""')}"`,
      `"${m.mobile}"`,
      `"${m.cityState || m.city || ''}"`,
      `"${m.primaryService || m.service || ''}"`,
      m.yearlySales || 0,
      m.followupsCount || 0,
      `"${m.status || 'Active'}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Zapurse_Client_Matrix_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
};
