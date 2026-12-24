/**
 * ReelityCheck - Clean Responsive SVG Charts
 * Zero dependencies, accessible, supports hover tooltips and daily goal line.
 */
(function (root) {
  'use strict';

  function escHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatHoursShort(h) {
    if (h === null || h === undefined) return 'No data';
    if (h < 1) return `${Math.round(h * 60)}m`;
    return `${h.toFixed(1)}h`;
  }

  /**
   * Renders the Hours Scrolled bar chart into container.
   */
  function renderHoursChart(container, timeSeries, options) {
    const opts = options || {};
    const goalHours = opts.dailyGoalHours || 1;
    const isDaily = timeSeries.length <= 35;

    const validPoints = timeSeries.filter((p) => p.hours !== null && p.hours > 0);
    if (!timeSeries.length || validPoints.length === 0) {
      container.innerHTML = `<div class="chart-empty">No time data for this period.</div>`;
      return;
    }

    const maxDataVal = Math.max(...validPoints.map((p) => p.hours));
    const maxVal = Math.max(maxDataVal, isDaily ? goalHours * 1.15 : maxDataVal * 1.1, 0.5);

    const svgW = 680;
    const svgH = 210;
    const padL = 42;
    const padR = 14;
    const padT = 16;
    const padB = 34;
    const plotW = svgW - padL - padR;
    const plotH = svgH - padT - padB;

    const n = timeSeries.length;
    const step = plotW / Math.max(1, n);
    const barW = Math.max(4, Math.min(34, step * 0.68));

    // Horizontal grid lines (3 ticks)
    const ticks = [0, maxVal / 2, maxVal];
    let gridSvg = '';
    for (const t of ticks) {
      const y = padT + plotH - (t / maxVal) * plotH;
      gridSvg += `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${svgW - padR}" y2="${y.toFixed(1)}" class="chart-grid-line" />
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="chart-axis-text">${formatHoursShort(t)}</text>
      `;
    }

    // Daily goal line (only meaningful on daily bars)
    let goalSvg = '';
    if (isDaily && goalHours <= maxVal) {
      const gy = padT + plotH - (goalHours / maxVal) * plotH;
      goalSvg = `
        <line x1="${padL}" y1="${gy.toFixed(1)}" x2="${svgW - padR}" y2="${gy.toFixed(1)}" class="chart-goal-line" />
        <text x="${svgW - padR - 2}" y="${(gy - 5).toFixed(1)}" text-anchor="end" class="chart-goal-text">Goal: ${goalHours.toFixed(1)}h</text>
      `;
    }

    // Label thinning so x-axis never crowds
    const labelEvery = n <= 8 ? 1 : n <= 16 ? 2 : Math.ceil(n / 7);

    let barsSvg = '';
    let xLabelsSvg = '';

    for (let i = 0; i < n; i++) {
      const p = timeSeries[i];
      const cx = padL + i * step + step / 2;
      const x = cx - barW / 2;
      const val = p.hours || 0;
      const h = val > 0 ? Math.max(3, (val / maxVal) * plotH) : 0;
      const y = padT + plotH - h;

      const sourceLabel =
        p.source === 'screentime'
          ? 'Screen Time'
          : p.source === 'estimate'
          ? 'Estimate'
          : p.source === 'mixed'
          ? 'Mixed (Screen Time + Estimate)'
          : 'No data';

      const barClass =
        p.source === 'screentime'
          ? 'chart-bar chart-bar-actual'
          : p.source === 'estimate'
          ? 'chart-bar chart-bar-estimate'
          : 'chart-bar chart-bar-mixed';

      if (h > 0) {
        const tooltip = `${p.label}: ${formatHoursShort(val)} (${sourceLabel})`;
        const delayMs = Math.min(360, i * 18);
        barsSvg += `
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="5" class="${barClass}" style="animation-delay:${delayMs}ms" data-tooltip="${escHtml(tooltip)}">
            <title>${escHtml(tooltip)}</title>
          </rect>
        `;
      }

      if (i % labelEvery === 0 || i === n - 1) {
        xLabelsSvg += `
          <text x="${cx.toFixed(1)}" y="${svgH - 10}" text-anchor="middle" class="chart-axis-text">${escHtml(p.label)}</text>
        `;
      }
    }

    container.innerHTML = `
      <div class="chart-wrap">
        <svg viewBox="0 0 ${svgW} ${svgH}" class="chart-svg" role="img" aria-label="Hours scrolled over time">
          <defs>
            <linearGradient id="accentBarGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="var(--accent)" />
              <stop offset="100%" stop-color="var(--accent-2)" />
            </linearGradient>
          </defs>
          ${gridSvg}
          ${barsSvg}
          ${goalSvg}
          ${xLabelsSvg}
        </svg>
        <div class="chart-legend">
          <span class="legend-item"><span class="legend-dot legend-actual"></span> Screen Time</span>
          <span class="legend-item"><span class="legend-dot legend-estimate"></span> Estimate (from view timestamps)</span>
        </div>
      </div>
    `;
  }

  /**
   * Renders a compact 24-hour distribution bar chart.
   */
  function renderHourlyChart(container, hourlyCounts, peakHour) {
    const maxVal = Math.max(...hourlyCounts, 0);
    if (maxVal === 0) {
      container.innerHTML = `<div class="chart-empty">No activity timestamps in this period.</div>`;
      return;
    }

    const svgW = 360;
    const svgH = 116;
    const padL = 8;
    const padR = 8;
    const padT = 10;
    const padB = 24;
    const plotW = svgW - padL - padR;
    const plotH = svgH - padT - padB;
    const step = plotW / 24;
    const barW = Math.max(6, step * 0.72);

    const labels = [0, 6, 12, 18, 23];
    const fmt = (h) => (h === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? `${h}a` : `${h - 12}p`);

    let bars = '';
    let xAxis = '';
    for (let h = 0; h < 24; h++) {
      const count = hourlyCounts[h];
      const bh = count > 0 ? Math.max(3, (count / maxVal) * plotH) : 2;
      const x = padL + h * step + (step - barW) / 2;
      const y = padT + plotH - bh;
      const isPeak = peakHour !== null && h === peakHour;
      const cls = isPeak ? 'mini-bar mini-bar-peak' : count > 0 ? 'mini-bar' : 'mini-bar mini-bar-zero';
      const tip = `${fmt(h)}: ${count.toLocaleString()} actions`;
      bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" class="${cls}" style="animation-delay:${h * 16}ms" data-tooltip="${escHtml(tip)}"><title>${escHtml(tip)}</title></rect>`;

      if (labels.includes(h)) {
        xAxis += `<text x="${(x + barW / 2).toFixed(1)}" y="${svgH - 6}" text-anchor="middle" class="chart-axis-text">${fmt(h)}</text>`;
      }
    }

    container.innerHTML = `
      <svg viewBox="0 0 ${svgW} ${svgH}" class="chart-svg" role="img" aria-label="Activity by hour of day">
        ${bars}
        ${xAxis}
      </svg>
    `;
  }

  /**
   * Renders a compact 7-day weekday distribution bar chart.
   */
  function renderWeekdayChart(container, weekdayCounts, peakDayIndex) {
    const maxVal = Math.max(...weekdayCounts, 0);
    if (maxVal === 0) {
      container.innerHTML = `<div class="chart-empty">No activity timestamps in this period.</div>`;
      return;
    }

    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const svgW = 360;
    const svgH = 116;
    const padL = 12;
    const padR = 12;
    const padT = 10;
    const padB = 24;
    const plotW = svgW - padL - padR;
    const plotH = svgH - padT - padB;
    const step = plotW / 7;
    const barW = Math.min(30, step * 0.62);

    let bars = '';
    let xAxis = '';
    for (let d = 0; d < 7; d++) {
      const count = weekdayCounts[d];
      const bh = count > 0 ? Math.max(3, (count / maxVal) * plotH) : 2;
      const cx = padL + d * step + step / 2;
      const x = cx - barW / 2;
      const y = padT + plotH - bh;
      const isPeak = peakDayIndex !== null && d === peakDayIndex;
      const cls = isPeak ? 'mini-bar mini-bar-peak' : count > 0 ? 'mini-bar' : 'mini-bar mini-bar-zero';
      const tip = `${days[d]}: ${count.toLocaleString()} actions`;
      bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="5" class="${cls}" style="animation-delay:${d * 40}ms" data-tooltip="${escHtml(tip)}"><title>${escHtml(tip)}</title></rect>`;
      xAxis += `<text x="${cx.toFixed(1)}" y="${svgH - 6}" text-anchor="middle" class="chart-axis-text">${days[d]}</text>`;
    }

    container.innerHTML = `
      <svg viewBox="0 0 ${svgW} ${svgH}" class="chart-svg" role="img" aria-label="Activity by day of week">
        ${bars}
        ${xAxis}
      </svg>
    `;
  }

  const api = {
    renderHoursChart,
    renderHourlyChart,
    renderWeekdayChart,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.ReelityCheck = root.ReelityCheck || {};
    root.ReelityCheck.Charts = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
