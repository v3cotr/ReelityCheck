/**
 * ReelityCheck - Main UI Controller
 */
(function () {
  'use strict';

  const { ZipReader, IgParser, ScreenTime, Analytics, DemoData, Charts, Receipt } = window.ReelityCheck;

  const SETTINGS_KEY = 'reelitycheck_settings_v1';

  const CARD_DEFINITIONS = [
    { id: 'hours', label: 'Hours Scrolled & Chart', elementId: 'cardHours' },
    { id: 'activity', label: 'Likes, Comments, Saves & Views', elementId: 'cardActivity' },
    { id: 'busiestHour', label: 'Busiest Hour', elementId: 'cardBusiestHour' },
    { id: 'busiestWeekday', label: 'Busiest Weekday', elementId: 'cardBusiestWeekday' },
    { id: 'streak', label: 'Longest Streak', elementId: 'cardStreak' },
    { id: 'topAccounts', label: 'Most-Liked Accounts', elementId: 'cardTopAccounts' },
    { id: 'screenTime', label: 'Daily Screen Time Input & CSV', elementId: 'cardScreenTime' },
    { id: 'report', label: 'Data Import Report', elementId: 'cardReport' },
  ];

  const DEFAULT_SETTINGS = {
    theme: 'dark',
    accentColor: '#e1306c',
    dailyGoalHours: 1.0,
    gapMinutes: 5,
    visibleCards: {
      hours: true,
      activity: true,
      busiestHour: true,
      busiestWeekday: true,
      streak: true,
      topAccounts: true,
      screenTime: true,
      report: true,
    },
  };

  let settings = loadSettings();
  let screenTimeEntries = ScreenTime.loadEntries();
  let dataset = null;
  let currentPeriod = 'month';
  let customStart = '';
  let customEnd = '';
  let latestAnalysis = null;

  const el = (id) => document.getElementById(id);

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return structuredClone(DEFAULT_SETTINGS);
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        visibleCards: {
          ...DEFAULT_SETTINGS.visibleCards,
          ...(parsed.visibleCards || {}),
        },
      };
    } catch {
      return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage errors
    }
  }

  function hexToRgba(hex, alpha) {
    const clean = String(hex || '#e1306c').replace('#', '');
    if (clean.length !== 6) return `rgba(225, 48, 108, ${alpha})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  const ACCENT_PAIRS = {
    '#e1306c': '#ff7a45',
    '#6366f1': '#38bdf8',
    '#5b5ce6': '#38bdf8',
    '#10b981': '#06b6d4',
    '#f59e0b': '#ef4444',
    '#0ea5e9': '#6366f1',
    '#8b5cf6': '#ec4899',
  };

  function getAccentPair(hex) {
    const key = String(hex || '#e1306c').toLowerCase();
    if (ACCENT_PAIRS[key]) return ACCENT_PAIRS[key];
    return key;
  }

  const activeNumberFrames = new WeakMap();

  function animateNumber(targetEl, targetNum, formatter, instant) {
    if (!targetEl || targetNum === null || targetNum === undefined) return;
    const prevId = activeNumberFrames.get(targetEl);
    if (prevId) cancelAnimationFrame(prevId);

    if (instant || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
      targetEl.textContent = formatter(targetNum);
      return;
    }
    const duration = 380;
    const startTime = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      targetEl.textContent = formatter(targetNum * eased);
      if (t < 1) {
        activeNumberFrames.set(targetEl, requestAnimationFrame(tick));
      } else {
        activeNumberFrames.delete(targetEl);
        targetEl.textContent = formatter(targetNum);
      }
    };
    activeNumberFrames.set(targetEl, requestAnimationFrame(tick));
  }

  function applyThemeAndCustomization() {
    const accent2 = getAccentPair(settings.accentColor);
    document.documentElement.setAttribute('data-theme', settings.theme);
    document.documentElement.style.setProperty('--accent', settings.accentColor);
    document.documentElement.style.setProperty('--accent-2', accent2);
    document.documentElement.style.setProperty('--accent-soft', hexToRgba(settings.accentColor, 0.14));
    document.documentElement.style.setProperty('--accent-glow', hexToRgba(settings.accentColor, 0.28));

    el('btnThemeLight').classList.toggle('btn-primary', settings.theme === 'light');
    el('btnThemeDark').classList.toggle('btn-primary', settings.theme === 'dark');
    el('customAccentInput').value = settings.accentColor;
    el('goalInput').value = settings.dailyGoalHours;
    el('gapSlider').value = settings.gapMinutes;
    el('gapValueNum').textContent = `${settings.gapMinutes} min`;
    el('gapMinutesLabel').textContent = `${settings.gapMinutes}-minute`;

    document.querySelectorAll('#accentSwatches .swatch').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.color.toLowerCase() === settings.accentColor.toLowerCase());
    });

    for (const def of CARD_DEFINITIONS) {
      const cardEl = el(def.elementId);
      if (cardEl) {
        cardEl.classList.toggle('hidden', !settings.visibleCards[def.id]);
      }
    }
  }

  let toastTimer = null;
  function showToast(msg) {
    const t = el('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), 3200);
  }

  function showDashboard() {
    el('onboardingSection').classList.add('hidden');
    el('dashboardSection').classList.remove('hidden');
    el('btnLoadNew').classList.remove('hidden');
    el('btnReceipt').classList.remove('hidden');
    renderDashboard();
  }

  function showOnboarding() {
    dataset = null;
    el('dashboardSection').classList.add('hidden');
    el('onboardingSection').classList.remove('hidden');
    el('btnLoadNew').classList.add('hidden');
    el('btnReceipt').classList.add('hidden');
  }

  async function handleFiles(fileList) {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);

    try {
      const zipFile = files.find((f) => f.name.toLowerCase().endsWith('.zip'));
      if (zipFile) {
        showToast(`Reading ${zipFile.name} locally…`);
        const buffer = await zipFile.arrayBuffer();
        const extracted = await ZipReader.readZipTextFiles(buffer, {
          filter: (name) => {
            const lower = name.toLowerCase();
            return lower.endsWith('.json') || Boolean(IgParser.classifyFile(name));
          },
        });
        dataset = IgParser.parseInstagramFiles(extracted.files, {
          source: 'instagram-zip',
          fileName: zipFile.name,
          skippedEntries: extracted.skippedEntries,
          htmlFileCount: extracted.htmlFileCount,
          sampleFilePaths: extracted.sampleFilePaths,
        });
        if (extracted.errors.length > 0) {
          dataset.report.warnings.push(...extracted.errors);
        }
        initCustomDatesFromDataset();
        showDashboard();
        showToast(`Loaded ${zipFile.name} (${dataset.report.found.length}/5 categories found)`);
        return;
      }

      // Allow dropping one or more JSON files directly
      const jsonFiles = files.filter((f) => f.name.toLowerCase().endsWith('.json'));
      if (jsonFiles.length > 0) {
        const textFiles = [];
        for (const jf of jsonFiles) {
          textFiles.push({ name: jf.name, text: await jf.text() });
        }
        dataset = IgParser.parseInstagramFiles(textFiles, {
          source: 'instagram-json',
          fileName: `${jsonFiles.length} JSON file(s)`,
        });
        initCustomDatesFromDataset();
        showDashboard();
        showToast(`Loaded ${jsonFiles.length} JSON file(s)`);
        return;
      }

      showToast('Please drop an Instagram .zip export or .json files.');
    } catch (err) {
      showToast(`Error reading file: ${err.message}`);
    }
  }

  function initCustomDatesFromDataset() {
    const cov = Analytics.getDataCoverage(dataset, screenTimeEntries);
    if (cov.hasAnyData) {
      customStart = cov.minDate;
      customEnd = cov.maxDate;
      el('customStart').value = customStart;
      el('customEnd').value = customEnd;
      el('stDate').value = cov.maxDate;
    }
  }

  function renderSplitHtml(breakdown, fallbackNote) {
    if (!breakdown || !breakdown.available) {
      return fallbackNote || '';
    }
    const knownTotal = breakdown.reels + breakdown.posts;
    if (knownTotal === 0) return '';
    const reelPct = Math.round((breakdown.reels / knownTotal) * 100);
    const postPct = 100 - reelPct;
    return `
      <div class="split-bar">
        <div class="split-track">
          <div class="split-reels" style="width:${reelPct}%"></div>
          <div class="split-posts" style="width:${postPct}%"></div>
        </div>
        <div class="split-labels">
          <span>Reels: ${breakdown.reels.toLocaleString()}</span>
          <span>Posts: ${breakdown.posts.toLocaleString()}</span>
        </div>
      </div>
    `;
  }

  function renderDashboard(renderOpts) {
    const instant = Boolean(renderOpts && renderOpts.instant);
    const analysis = Analytics.analyze(dataset, screenTimeEntries, {
      period: currentPeriod,
      customStart,
      customEnd,
      gapMinutes: settings.gapMinutes,
      dailyGoalHours: settings.dailyGoalHours,
    });
    latestAnalysis = analysis;

    // Header coverage & source
    const srcTag = el('datasetSourceTag');
    if (!dataset) {
      srcTag.textContent = 'Screen Time Only';
    } else if (dataset.source === 'demo') {
      srcTag.textContent = 'Demo Data';
    } else {
      srcTag.textContent = dataset.fileName || 'Instagram Export';
    }

    el('coverageRangeText').textContent = analysis.coverage.hasAnyData
      ? `${Analytics.formatDateNice(analysis.coverage.minDate)} – ${Analytics.formatDateNice(analysis.coverage.maxDate)}`
      : 'No data';

    el('activeRangeLabel').textContent = analysis.range.label;

    // Hours Scrolled Card
    const hrs = analysis.hours;
    const hoursBig = el('hoursBigValue');
    if (hrs.hasData) {
      animateNumber(hoursBig, hrs.totalHours, (v) => Analytics.formatHoursValue(v), instant);
      hoursBig.classList.remove('no-data');
    } else {
      hoursBig.textContent = 'No data';
      hoursBig.classList.add('no-data');
    }

    const badge = el('hoursSourceBadge');
    badge.className = 'badge';
    if (hrs.source === 'screentime') {
      badge.classList.add('badge-actual');
      badge.textContent = 'Screen Time';
    } else if (hrs.source === 'estimate') {
      badge.classList.add('badge-estimate');
      badge.textContent = 'Estimate';
    } else if (hrs.source === 'mixed') {
      badge.classList.add('badge-estimate');
      badge.textContent = 'Mixed · Estimate';
    } else {
      badge.classList.add('badge-neutral');
      badge.textContent = 'No data';
    }

    el('hoursAvgValue').textContent = hrs.hasData
      ? `${Analytics.formatHoursValue(hrs.avgDailyHours)}/day${hrs.isEstimate ? ' (Est.)' : ''}`
      : 'No data';
    el('hoursGoalValue').textContent = `${settings.dailyGoalHours.toFixed(1)}h/day`;
    el('hoursOverGoalValue').textContent = hrs.hasData
      ? `${hrs.daysOverGoal} of ${hrs.activeTimeDays} day${hrs.activeTimeDays === 1 ? '' : 's'}`
      : 'No data';

    // Update Goal Progress Ring & Habit Verdict Pill
    const ringFill = el('goalRingFill');
    const ringPctEl = el('goalRingPct');
    const verdictEl = el('habitVerdictPill');
    const circumference = 2 * Math.PI * 48; // 301.59

    if (hrs.hasData && hrs.avgDailyHours !== null) {
      const ratio = hrs.avgDailyHours / Math.max(0.1, settings.dailyGoalHours);
      const pct = Math.round(ratio * 100);
      const clamped = Math.min(1, Math.max(0.03, ratio));
      ringFill.style.strokeDashoffset = (circumference * (1 - clamped)).toFixed(1);
      ringPctEl.textContent = `${pct}%`;

      let verdict = pct <= 85 ? 'Under Goal' : pct <= 115 ? 'Right on Goal' : 'Over Daily Goal';
      if (analysis.insights.busiestHour && (analysis.insights.busiestHour.hour >= 21 || analysis.insights.busiestHour.hour <= 2)) {
        verdict += ' · Night Owl';
      } else if (analysis.insights.busiestHour && analysis.insights.busiestHour.hour >= 5 && analysis.insights.busiestHour.hour <= 9) {
        verdict += ' · Early Bird';
      }
      verdictEl.textContent = verdict;
      verdictEl.classList.remove('hidden');
    } else {
      ringFill.style.strokeDashoffset = circumference.toFixed(1);
      ringPctEl.textContent = '—';
      verdictEl.classList.add('hidden');
    }

    const hoursChartEl = el('hoursChartContainer');
    hoursChartEl.classList.toggle('no-bar-anim', instant);
    Charts.renderHoursChart(hoursChartEl, hrs.timeSeries, {
      dailyGoalHours: settings.dailyGoalHours,
    });

    // Activity KPIs
    renderKpi('statLikes', 'statLikesMeta', analysis.metrics.likes, analysis.contentBreakdowns.likes, 'File not found in export', '', instant);
    renderKpi('statComments', 'statCommentsMeta', analysis.metrics.comments, analysis.contentBreakdowns.comments, 'File not found in export', '', instant);
    renderKpi('statSaves', 'statSavesMeta', analysis.metrics.saves, analysis.contentBreakdowns.saves, 'File not found in export', '', instant);

    const viewsMetaFallback = analysis.metrics.views.hasData
      ? `${analysis.metrics.postsViewed.hasData ? `${analysis.metrics.postsViewed.count.toLocaleString()} posts viewed` : ''}${
          analysis.metrics.postsViewed.hasData && analysis.metrics.videosWatched.hasData ? ' · ' : ''
        }${analysis.metrics.videosWatched.hasData ? `${analysis.metrics.videosWatched.count.toLocaleString()} videos watched` : ''}`
      : '';
    renderKpi('statViews', 'statViewsMeta', analysis.metrics.views, analysis.contentBreakdowns.views, 'View files not found in export', viewsMetaFallback, instant);

    // Busiest Hour
    const bh = analysis.insights.busiestHour;
    const bhEl = el('busiestHourValue');
    if (bh) {
      bhEl.textContent = bh.label;
      bhEl.classList.remove('no-data');
    } else {
      bhEl.textContent = 'No data';
      bhEl.classList.add('no-data');
    }
    Charts.renderHourlyChart(el('busiestHourChart'), analysis.insights.hourlyCounts, bh ? bh.hour : null);

    // Busiest Weekday
    const bw = analysis.insights.busiestWeekday;
    const bwEl = el('busiestWeekdayValue');
    if (bw) {
      bwEl.textContent = bw.label;
      bwEl.classList.remove('no-data');
    } else {
      bwEl.textContent = 'No data';
      bwEl.classList.add('no-data');
    }
    Charts.renderWeekdayChart(el('busiestWeekdayChart'), analysis.insights.weekdayCounts, bw ? bw.dayIndex : null);

    // Longest Streak + 14-day activity strip
    const st = analysis.insights.longestStreak;
    const stEl = el('streakValue');
    if (st) {
      stEl.textContent = `${st.days} day${st.days === 1 ? '' : 's'}`;
      stEl.classList.remove('no-data');
      el('streakMeta').textContent = `${Analytics.formatDateNice(st.startDate)} – ${Analytics.formatDateNice(st.endDate)}`;
    } else {
      stEl.textContent = 'No data';
      stEl.classList.add('no-data');
      el('streakMeta').textContent = 'No active days in this range.';
    }

    const dotsEl = el('streakDots');
    const recentDays = (hrs.dailyRecords || []).slice(-14);
    if (recentDays.length > 0) {
      dotsEl.innerHTML = recentDays
        .map((r) => {
          const isActive = r.source !== 'none' && r.hours > 0;
          const tip = `${r.dateKey}: ${isActive ? Analytics.formatHoursValue(r.hours) : 'No activity'}`;
          return `<span class="streak-dot${isActive ? ' active' : ''}" data-tooltip="${escapeHtml(tip)}" title="${escapeHtml(tip)}"></span>`;
        })
        .join('');
    } else {
      dotsEl.innerHTML = '';
    }

    // Most-Liked Accounts (with rank badges)
    const accList = el('topAccountsList');
    const topAccs = analysis.insights.topLikedAccounts;
    if (!topAccs.length) {
      accList.innerHTML = `<div class="chart-empty">No data</div>`;
    } else {
      const maxCount = topAccs[0].count;
      accList.innerHTML = topAccs
        .map((item, idx) => {
          const pct = Math.max(6, Math.round((item.count / maxCount) * 100));
          return `
            <div class="account-row">
              <span class="account-rank${idx < 3 ? ' top-rank' : ''}">${idx + 1}</span>
              <div class="account-info">
                <div class="account-row-top">
                  <span>@${escapeHtml(item.account)}</span>
                  <span>${item.count.toLocaleString()}</span>
                </div>
                <div class="account-bar-track">
                  <div class="account-bar-fill" style="width:${pct}%"></div>
                </div>
              </div>
            </div>
          `;
        })
        .join('');
    }

    renderScreenTimeList();
    renderImportReport();
    renderDiagnosticBanner(analysis);
  }

  function renderDiagnosticBanner(analysis) {
    const banner = el('importDiagnosticBanner');
    if (!dataset || !dataset.report || dataset.source === 'demo') {
      banner.classList.add('hidden');
      banner.innerHTML = '';
      return;
    }

    const totalEvents =
      dataset.events.likes.length +
      dataset.events.comments.length +
      dataset.events.saves.length +
      dataset.events.posts_viewed.length +
      dataset.events.videos_watched.length;

    if (totalEvents > 0) {
      banner.classList.add('hidden');
      banner.innerHTML = '';
      return;
    }

    const rep = dataset.report;
    let html = '';

    if (rep.htmlFileCount > 0 && rep.found.length === 0 && rep.otherJsonCount === 0) {
      html = `
        <strong>Looks like an HTML export (not JSON)</strong>
        We found <b>${rep.htmlFileCount.toLocaleString()} .html file(s)</b> and <b>0 .json files</b> inside <code>${escapeHtml(dataset.fileName)}</code>.
        Instagram defaults to HTML — please go to <b>Settings → Meta Account → Info and permissions → Select data</b>, set <b>Format = JSON</b>, and download again.
      `;
    } else if (rep.found.length === 0) {
      const sampleList = (rep.otherJsonSamples && rep.otherJsonSamples.length
        ? rep.otherJsonSamples
        : rep.sampleFilePaths || []
      )
        .slice(0, 8)
        .map((p) => `<code>${escapeHtml(p)}</code>`)
        .join(', ');

      html = `
        <strong>No Instagram activity files matched in this ZIP</strong>
        We scanned <code>${escapeHtml(dataset.fileName)}</code> (${rep.otherJsonCount} JSON file(s), ${rep.skippedNonJsonCount} other file(s)), but didn't find likes, comments, saves, posts viewed, or videos watched.
        Make sure those categories were checked under <b>Select data</b> when requesting the export.
        ${sampleList ? `<div style="margin-top:6px; opacity:0.85;">Sample files inside ZIP: ${sampleList}</div>` : ''}
      `;
    } else {
      html = `
        <strong>Activity files were found, but contained 0 timestamped items</strong>
        Files matched: ${rep.found.map((f) => `<code>${escapeHtml(f.files.join(', '))}</code>`).join(', ')}.
        ${rep.warnings.length ? `<div style="margin-top:4px;">${escapeHtml(rep.warnings.join(' | '))}</div>` : ''}
      `;
    }

    banner.innerHTML = html;
    banner.classList.remove('hidden');
  }

  function renderKpi(valId, metaId, metric, breakdown, missingText, extraNote, instant) {
    const valEl = el(valId);
    const metaEl = el(metaId);
    if (metric.hasData) {
      animateNumber(valEl, metric.count, (v) => Math.round(v).toLocaleString(), instant);
      valEl.classList.remove('no-data');
      const split = renderSplitHtml(breakdown, extraNote || '');
      metaEl.innerHTML = split || (extraNote ? escapeHtml(extraNote) : 'Reels &amp; posts not separated in export');
    } else {
      valEl.textContent = 'No data';
      valEl.classList.add('no-data');
      metaEl.textContent = metric.sourceAvailable ? 'No activity in this date range' : missingText;
    }
  }

  function renderScreenTimeList() {
    const container = el('stList');
    const keys = Object.keys(screenTimeEntries).sort().reverse();
    if (keys.length === 0) {
      container.innerHTML = `<div style="padding:14px; font-size:13px; color:var(--text-muted); text-align:center;">No Screen Time entries saved yet. Add a day above or import a CSV.</div>`;
      return;
    }
    container.innerHTML = keys
      .map((dateKey) => {
        const mins = screenTimeEntries[dateKey];
        const h = Math.floor(mins / 60);
        const m = mins % 60;
        const formatted = h > 0 ? `${h}h ${m}m` : `${m}m`;
        return `
          <div class="st-item">
            <span><strong>${escapeHtml(dateKey)}</strong> — ${formatted} (${(mins / 60).toFixed(2)}h)</span>
            <button class="btn btn-sm btn-ghost" data-del-date="${escapeHtml(dateKey)}" type="button">Delete</button>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('[data-del-date]').forEach((btn) => {
      btn.addEventListener('click', () => {
        delete screenTimeEntries[btn.dataset.delDate];
        ScreenTime.saveEntries(screenTimeEntries);
        renderDashboard();
      });
    });
  }

  function renderImportReport() {
    const foundEl = el('reportFoundList');
    const missingEl = el('reportMissingList');
    const warnEl = el('reportWarnings');

    if (!dataset || !dataset.report) {
      el('reportSummary').textContent = 'No Instagram ZIP loaded yet (showing Screen Time only).';
      foundEl.innerHTML = `<li><span>No Instagram files loaded</span></li>`;
      missingEl.innerHTML = `<li><span>All 5 Instagram categories</span><span>Not loaded</span></li>`;
      warnEl.textContent = '';
      return;
    }

    const rep = dataset.report;
    el('reportSummary').textContent = `Found ${rep.found.length} of 5 activity categories. Skipped ${rep.otherJsonCount} unrelated JSON file(s) and ${rep.skippedNonJsonCount} non-JSON file(s).`;

    foundEl.innerHTML = rep.found.length
      ? rep.found
          .map(
            (f) => `
          <li>
            <div>
              <strong>${escapeHtml(f.label)}</strong>
              <span class="report-file">${escapeHtml(f.files.join(', '))}</span>
            </div>
            <span class="badge badge-actual">${f.count.toLocaleString()}</span>
          </li>`
          )
          .join('')
      : `<li><span>None found</span></li>`;

    missingEl.innerHTML = rep.missing.length
      ? rep.missing
          .map(
            (m) => `
          <li>
            <div>
              <strong>${escapeHtml(m.label)}</strong>
              <span class="report-file">Expected: ${escapeHtml(m.expectedFiles.join(' or '))}</span>
            </div>
            <span class="badge badge-neutral">Missing</span>
          </li>`
          )
          .join('')
      : `<li><span>All 5 categories were found!</span></li>`;

    warnEl.textContent = rep.warnings.length ? `Notes: ${rep.warnings.join(' | ')}` : '';
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function buildCardToggles() {
    const list = el('cardToggleList');
    list.innerHTML = CARD_DEFINITIONS.map(
      (def) => `
      <label class="toggle-row">
        <span>${escapeHtml(def.label)}</span>
        <input type="checkbox" data-card-toggle="${def.id}" ${settings.visibleCards[def.id] ? 'checked' : ''} />
      </label>
    `
    ).join('');

    list.querySelectorAll('[data-card-toggle]').forEach((cb) => {
      cb.addEventListener('change', () => {
        settings.visibleCards[cb.dataset.cardToggle] = cb.checked;
        saveSettings();
        applyThemeAndCustomization();
      });
    });
  }

  function bindEvents() {
    // Dropzone & file pickers
    const dropzone = el('dropzone');
    const zipInput = el('zipInput');

    dropzone.addEventListener('click', () => zipInput.click());
    dropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        zipInput.click();
      }
    });

    ['dragenter', 'dragover'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
      });
    });

    ['dragleave', 'drop'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
      });
    });

    dropzone.addEventListener('drop', (e) => {
      handleFiles(e.dataTransfer.files);
    });

    // Also allow drag-and-drop anywhere on the dashboard
    document.body.addEventListener('dragover', (e) => e.preventDefault());
    document.body.addEventListener('drop', (e) => {
      if (e.target.closest('#dropzone')) return;
      e.preventDefault();
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleFiles(e.dataTransfer.files);
      }
    });

    zipInput.addEventListener('change', (e) => {
      handleFiles(e.target.files);
      zipInput.value = '';
    });

    el('btnLoadNew').addEventListener('click', () => zipInput.click());
    el('btnDropAnother').addEventListener('click', () => zipInput.click());
    el('btnClearSession').addEventListener('click', showOnboarding);

    // Clickable logo/brand -> Home page
    const brandHome = el('brandHome');
    brandHome.addEventListener('click', () => {
      showOnboarding();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    brandHome.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        showOnboarding();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });

    // Demo data
    el('btnTryDemo').addEventListener('click', () => {
      dataset = DemoData.generateDemoDataset();
      initCustomDatesFromDataset();
      showDashboard();
      showToast('Demo data loaded (90 days of sample habits)');
    });

    el('btnOpenScreenTimeOnly').addEventListener('click', () => {
      dataset = null;
      const today = Analytics.toDateKey(Date.now());
      el('stDate').value = today;
      showDashboard();
    });

    // Period selector
    document.querySelectorAll('.period-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentPeriod = btn.dataset.period;
        document.querySelectorAll('.period-pill').forEach((b) => b.classList.toggle('active', b === btn));
        el('customRangeControls').classList.toggle('hidden', currentPeriod !== 'custom');
        renderDashboard();
      });
    });

    el('customStart').addEventListener('change', (e) => {
      customStart = e.target.value;
      renderDashboard();
    });
    el('customEnd').addEventListener('change', (e) => {
      customEnd = e.target.value;
      renderDashboard();
    });

    // Session gap slider (instant updates while dragging so charts/numbers never flicker)
    el('gapSlider').addEventListener('input', (e) => {
      settings.gapMinutes = Math.max(1, parseInt(e.target.value, 10) || 5);
      saveSettings();
      applyThemeAndCustomization();
      renderDashboard({ instant: true });
    });

    // Screen Time form
    el('stForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const dateKey = el('stDate').value;
      const hours = parseInt(el('stHours').value, 10) || 0;
      const mins = parseInt(el('stMinutes').value, 10) || 0;
      const totalMins = Math.min(1440, Math.max(0, hours * 60 + mins));
      if (!ScreenTime.isValidDateKey(dateKey)) {
        showToast('Please select a valid date.');
        return;
      }
      screenTimeEntries[dateKey] = totalMins;
      ScreenTime.saveEntries(screenTimeEntries);
      renderDashboard();
      showToast(`Saved Screen Time for ${dateKey}`);
    });

    // CSV import/export
    const csvInput = el('csvInput');
    el('btnImportCsv').addEventListener('click', () => csvInput.click());
    csvInput.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      csvInput.value = '';
      if (!file) return;
      const text = await file.text();
      const res = ScreenTime.parseCsv(text);
      Object.assign(screenTimeEntries, res.entries);
      ScreenTime.saveEntries(screenTimeEntries);
      renderDashboard();
      showToast(`Imported ${res.importedCount} day(s) from CSV${res.skippedCount ? ` (${res.skippedCount} skipped)` : ''}`);
    });

    el('btnExportCsv').addEventListener('click', () => {
      const csv = ScreenTime.toCsv(screenTimeEntries);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'reelitycheck-screentime.csv';
      a.click();
      URL.revokeObjectURL(url);
      showToast('Exported Screen Time CSV');
    });

    el('btnSampleSt').addEventListener('click', () => {
      Object.assign(screenTimeEntries, DemoData.generateSampleScreenTime());
      ScreenTime.saveEntries(screenTimeEntries);
      renderDashboard();
      showToast('Added 14 sample Screen Time days');
    });

    el('btnClearSt').addEventListener('click', () => {
      screenTimeEntries = {};
      ScreenTime.saveEntries(screenTimeEntries);
      renderDashboard();
      showToast('Cleared all saved Screen Time entries');
    });

    // Customize modal
    el('btnCustomize').addEventListener('click', () => el('customizeModal').classList.remove('hidden'));
    el('btnCloseCustomize').addEventListener('click', () => el('customizeModal').classList.add('hidden'));
    el('customizeModal').addEventListener('click', (e) => {
      if (e.target === el('customizeModal')) el('customizeModal').classList.add('hidden');
    });

    el('btnThemeLight').addEventListener('click', () => {
      settings.theme = 'light';
      saveSettings();
      applyThemeAndCustomization();
    });
    el('btnThemeDark').addEventListener('click', () => {
      settings.theme = 'dark';
      saveSettings();
      applyThemeAndCustomization();
    });

    document.querySelectorAll('#accentSwatches .swatch').forEach((btn) => {
      btn.addEventListener('click', () => {
        settings.accentColor = btn.dataset.color;
        saveSettings();
        applyThemeAndCustomization();
      });
    });

    el('customAccentInput').addEventListener('input', (e) => {
      settings.accentColor = e.target.value;
      saveSettings();
      applyThemeAndCustomization();
    });

    el('goalInput').addEventListener('change', (e) => {
      const val = parseFloat(e.target.value);
      if (Number.isFinite(val) && val >= 0.1 && val <= 12) {
        settings.dailyGoalHours = val;
        saveSettings();
        applyThemeAndCustomization();
        if (latestAnalysis) renderDashboard();
      }
    });

    // Receipt modal
    el('btnReceipt').addEventListener('click', () => {
      if (!latestAnalysis) return;
      Receipt.renderReceipt(el('receiptCanvas'), latestAnalysis, {
        accentColor: settings.accentColor,
      });
      el('receiptModal').classList.remove('hidden');
    });
    el('btnCloseReceipt').addEventListener('click', () => el('receiptModal').classList.add('hidden'));
    el('receiptModal').addEventListener('click', (e) => {
      if (e.target === el('receiptModal')) el('receiptModal').classList.add('hidden');
    });

    el('btnDownloadReceipt').addEventListener('click', () => {
      const canvas = el('receiptCanvas');
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = 'reelitycheck-receipt.png';
      a.click();
      showToast('Receipt PNG downloaded');
    });

    // Guide modal
    el('btnGuide').addEventListener('click', () => el('guideModal').classList.remove('hidden'));
    el('btnCloseGuide').addEventListener('click', () => el('guideModal').classList.add('hidden'));
    el('guideModal').addEventListener('click', (e) => {
      if (e.target === el('guideModal')) el('guideModal').classList.add('hidden');
    });

    // Instant floating chart tooltip (mouse hover + mobile tap)
    const tipEl = el('chartTooltip');
    const showTip = (target, clientX, clientY) => {
      const text = target && target.getAttribute && target.getAttribute('data-tooltip');
      if (!text) {
        tipEl.classList.add('hidden');
        return;
      }
      tipEl.textContent = text;
      const clampedX = Math.max(80, Math.min(window.innerWidth - 80, clientX));
      const clampedY = Math.max(44, clientY);
      tipEl.style.left = `${clampedX}px`;
      tipEl.style.top = `${clampedY}px`;
      tipEl.classList.remove('hidden');
    };

    document.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const hit = e.target && e.target.closest ? e.target.closest('[data-tooltip]') : null;
      if (hit) showTip(hit, e.clientX, e.clientY);
      else tipEl.classList.add('hidden');
    });

    document.addEventListener('click', (e) => {
      const hit = e.target && e.target.closest ? e.target.closest('[data-tooltip]') : null;
      if (hit) {
        const rect = hit.getBoundingClientRect();
        showTip(hit, rect.left + rect.width / 2, rect.top);
      } else {
        tipEl.classList.add('hidden');
      }
    });
  }

  // Initialize
  buildCardToggles();
  applyThemeAndCustomization();
  bindEvents();
  el('stDate').value = Analytics.toDateKey(Date.now());
})();
