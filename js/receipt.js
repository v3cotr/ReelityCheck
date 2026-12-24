/**
 * ReelityCheck - Shareable Receipt Image Generator
 * Renders a privacy-safe PNG receipt with TOTALS ONLY.
 * Strictly NO usernames, NO account names, and NO comment text ever enter this renderer.
 */
(function (root) {
  'use strict';

  function formatNumber(n) {
    if (n === null || n === undefined) return 'No data';
    return Number(n).toLocaleString();
  }

  function formatHours(h) {
    if (h === null || h === undefined) return 'No data';
    if (h < 1) return `${Math.round(h * 60)} min`;
    return `${h.toFixed(1)} hrs`;
  }

  /**
   * Draws a receipt-style summary image onto a canvas element.
   * Only accepts sanitized totals — no usernames or comments.
   */
  function renderReceipt(canvas, analysis, options) {
    const opts = options || {};
    const accent = opts.accentColor || '#e1306c';
    const scale = 2;
    const width = 440;
    const height = 700;

    canvas.width = width * scale;
    canvas.height = height * scale;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);

    // Outer subtle backdrop
    ctx.fillStyle = '#f1efe9';
    ctx.fillRect(0, 0, width, height);

    // Paper receipt card with zigzag bottom edge
    const padX = 24;
    const topY = 20;
    const paperW = width - padX * 2;
    const paperH = height - 44;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.10)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;

    ctx.fillStyle = '#fffdf8';
    ctx.beginPath();
    ctx.moveTo(padX, topY);
    ctx.lineTo(padX + paperW, topY);
    ctx.lineTo(padX + paperW, topY + paperH - 10);

    // Zigzag edge at bottom
    const teeth = 22;
    const toothW = paperW / teeth;
    for (let i = teeth; i > 0; i--) {
      const xMid = padX + (i - 0.5) * toothW;
      const xLeft = padX + (i - 1) * toothW;
      ctx.lineTo(xMid, topY + paperH);
      ctx.lineTo(xLeft, topY + paperH - 10);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Accent top bar
    ctx.fillStyle = accent;
    ctx.fillRect(padX, topY, paperW, 6);

    const left = padX + 24;
    const right = padX + paperW - 24;
    let y = topY + 42;

    const mono = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    const sans = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

    // Header
    ctx.fillStyle = '#18181b';
    ctx.font = `800 22px ${sans}`;
    ctx.textAlign = 'center';
    ctx.fillText('REELITYCHECK', width / 2, y);

    y += 19;
    ctx.fillStyle = '#71717a';
    ctx.font = `600 11px ${mono}`;
    ctx.fillText('INSTAGRAM HABIT RECEIPT · TOTALS ONLY', width / 2, y);

    y += 22;
    ctx.fillStyle = '#3f3f46';
    ctx.font = `500 12px ${mono}`;
    const rangeLabel = (analysis && analysis.range && analysis.range.label) || 'No data';
    ctx.fillText(rangeLabel.length > 42 ? rangeLabel.slice(0, 41) + '…' : rangeLabel, width / 2, y);

    const drawDivider = () => {
      y += 16;
      ctx.strokeStyle = '#d4d4d8';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
      ctx.stroke();
      ctx.setLineDash([]);
      y += 22;
    };

    const drawRow = (label, value, highlight) => {
      ctx.textAlign = 'left';
      ctx.fillStyle = highlight ? '#18181b' : '#52525b';
      ctx.font = highlight ? `700 13px ${mono}` : `500 13px ${mono}`;
      ctx.fillText(label, left, y);

      ctx.textAlign = 'right';
      ctx.fillStyle = highlight ? accent : '#18181b';
      ctx.font = highlight ? `800 15px ${mono}` : `700 13px ${mono}`;
      ctx.fillText(String(value), right, y);
      y += 24;
    };

    drawDivider();

    // Time section
    const hrs = analysis.hours;
    const sourceBadge =
      hrs.source === 'screentime'
        ? 'Screen Time'
        : hrs.source === 'estimate'
        ? 'Estimate'
        : hrs.source === 'mixed'
        ? 'Mixed / Estimate'
        : 'No data';

    drawRow('HOURS SCROLLED', hrs.hasData ? formatHours(hrs.totalHours) : 'No data', true);
    drawRow('TIME SOURCE', sourceBadge, false);
    drawRow('DAILY AVERAGE', hrs.hasData ? formatHours(hrs.avgDailyHours) : 'No data', false);
    drawRow('DAILY GOAL', `${analysis.dailyGoalHours.toFixed(1)} hrs/day`, false);

    drawDivider();

    // Activity totals (strictly totals only)
    const m = analysis.metrics;
    drawRow('LIKES', m.likes.hasData ? formatNumber(m.likes.count) : 'No data', false);
    drawRow('COMMENTS', m.comments.hasData ? formatNumber(m.comments.count) : 'No data', false);
    drawRow('SAVED POSTS', m.saves.hasData ? formatNumber(m.saves.count) : 'No data', false);
    drawRow('POSTS & VIDEOS VIEWED', m.views.hasData ? formatNumber(m.views.count) : 'No data', false);

    // Reels vs Posts only when data explicitly separates them
    const bd = analysis.contentBreakdowns.overall;
    if (bd && bd.available) {
      drawRow('REELS (EXPLICIT)', formatNumber(bd.reels), false);
      drawRow('POSTS (EXPLICIT)', formatNumber(bd.posts), false);
    }

    drawDivider();

    // Habit highlights (strictly NO usernames!)
    const ins = analysis.insights;
    drawRow('BUSIEST HOUR', ins.busiestHour ? ins.busiestHour.label : 'No data', false);
    drawRow('BUSIEST DAY', ins.busiestWeekday ? ins.busiestWeekday.label : 'No data', false);
    drawRow(
      'LONGEST STREAK',
      ins.longestStreak ? `${ins.longestStreak.days} day${ins.longestStreak.days === 1 ? '' : 's'}` : 'No data',
      false
    );

    drawDivider();

    // Decorative barcode
    const barY = y - 2;
    const barW = right - left;
    const bars = 46;
    ctx.fillStyle = '#27272a';
    for (let i = 0; i < bars; i++) {
      const pattern = ((i * 17 + 7) % 5);
      const w = pattern === 0 ? 3 : pattern === 1 ? 2 : 1;
      const x = left + (i / bars) * barW;
      ctx.fillRect(x, barY, w, 34);
    }

    y = barY + 52;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#71717a';
    ctx.font = `500 10px ${mono}`;
    ctx.fillText('100% PRIVATE · GENERATED LOCALLY IN BROWSER', width / 2, y);
    y += 15;
    ctx.fillText('NO USERNAMES OR COMMENT TEXT INCLUDED', width / 2, y);

    return canvas;
  }

  const api = {
    renderReceipt,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.ReelityCheck = root.ReelityCheck || {};
    root.ReelityCheck.Receipt = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
