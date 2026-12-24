/**
 * ReelityCheck - Screen Time / Digital Wellbeing Manager
 * Stores manual daily time spent in localStorage and supports CSV import/export.
 */
(function (root) {
  'use strict';

  const STORAGE_KEY = 'reelitycheck_screentime_v1';

  function isValidDateKey(str) {
    return typeof str === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(str);
  }

  function normalizeDateInput(raw) {
    if (!raw) return null;
    const s = String(raw).trim().replace(/^"|"$/g, '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

    // Support YYYY/MM/DD
    const slashYmd = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
    if (slashYmd) {
      return `${slashYmd[1]}-${slashYmd[2].padStart(2, '0')}-${slashYmd[3].padStart(2, '0')}`;
    }

    // Support MM/DD/YYYY
    const mdy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (mdy) {
      return `${mdy[3]}-${mdy[1].padStart(2, '0')}-${mdy[2].padStart(2, '0')}`;
    }

    const parsed = Date.parse(s);
    if (!Number.isNaN(parsed)) {
      const d = new Date(parsed);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    return null;
  }

  /**
   * Parses a duration value into minutes.
   * Supports: "1h 30m", "1:30", "90m", "1.5h", or plain numbers (interpreted according to unitHint).
   */
  function parseDurationToMinutes(raw, unitHint) {
    if (raw === null || raw === undefined) return null;
    const s = String(raw).trim().replace(/^"|"$/g, '').toLowerCase();
    if (!s) return null;

    // "1h 30m" or "2h" or "45m"
    const hm = s.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+(?:\.\d+)?)\s*m(?:ins?|inutes?)?)?$/);
    if (hm && (hm[1] !== undefined || hm[2] !== undefined)) {
      const hours = hm[1] ? parseFloat(hm[1]) : 0;
      const mins = hm[2] ? parseFloat(hm[2]) : 0;
      const total = Math.round(hours * 60 + mins);
      return total >= 0 && total <= 1440 ? total : null;
    }

    // "HH:MM"
    const colon = s.match(/^(\d{1,2}):(\d{2})$/);
    if (colon) {
      const total = parseInt(colon[1], 10) * 60 + parseInt(colon[2], 10);
      return total >= 0 && total <= 1440 ? total : null;
    }

    // Plain number
    const num = Number(s);
    if (Number.isFinite(num) && num >= 0) {
      const minutes = unitHint === 'hours' ? Math.round(num * 60) : Math.round(num);
      return minutes >= 0 && minutes <= 1440 ? minutes : null;
    }

    return null;
  }

  function loadEntries(storage) {
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return {};
    try {
      const raw = store.getItem(STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return {};
      const clean = {};
      for (const k of Object.keys(parsed)) {
        const v = Number(parsed[k]);
        if (isValidDateKey(k) && Number.isFinite(v) && v >= 0 && v <= 1440) {
          clean[k] = Math.round(v);
        }
      }
      return clean;
    } catch {
      return {};
    }
  }

  function saveEntries(entries, storage) {
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return;
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {
      // Ignore storage quota errors
    }
  }

  function splitCsvLine(line) {
    const result = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        result.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    result.push(current.trim());
    return result;
  }

  /**
   * Parses CSV text into { entries: { 'YYYY-MM-DD': minutes }, importedCount, skippedCount, errors }.
   */
  function parseCsv(csvText) {
    const lines = String(csvText || '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length === 0) {
      return { entries: {}, importedCount: 0, skippedCount: 0, errors: ['CSV file is empty.'] };
    }

    const entries = {};
    const errors = [];
    let importedCount = 0;
    let skippedCount = 0;

    let startIndex = 0;
    let dateCol = 0;
    let valueCol = 1;
    let unitHint = 'minutes';

    // Detect header row
    const firstCols = splitCsvLine(lines[0]).map((c) => c.toLowerCase().replace(/^"|"$/g, ''));
    const looksLikeHeader =
      firstCols.some((c) => c.includes('date') || c.includes('day') || c.includes('min') || c.includes('hour') || c.includes('time'));

    if (looksLikeHeader) {
      startIndex = 1;
      const foundDate = firstCols.findIndex((c) => c.includes('date') || c.includes('day'));
      if (foundDate !== -1) dateCol = foundDate;

      const foundMin = firstCols.findIndex((c) => c.includes('min'));
      const foundHour = firstCols.findIndex((c) => c.includes('hour') || c.includes('hr'));
      const foundTime = firstCols.findIndex((c) => c.includes('time') || c.includes('duration'));

      if (foundMin !== -1) {
        valueCol = foundMin;
        unitHint = 'minutes';
      } else if (foundHour !== -1) {
        valueCol = foundHour;
        unitHint = 'hours';
      } else if (foundTime !== -1) {
        valueCol = foundTime;
        unitHint = 'minutes';
      }
    }

    for (let i = startIndex; i < lines.length; i++) {
      const cols = splitCsvLine(lines[i]);
      if (cols.length < 2) {
        skippedCount++;
        errors.push(`Line ${i + 1}: expected at least 2 columns.`);
        continue;
      }

      const dateKey = normalizeDateInput(cols[dateCol]);
      const minutes = parseDurationToMinutes(cols[valueCol], unitHint);

      if (!dateKey) {
        skippedCount++;
        errors.push(`Line ${i + 1}: invalid date "${cols[dateCol]}".`);
        continue;
      }
      if (minutes === null) {
        skippedCount++;
        errors.push(`Line ${i + 1}: invalid duration "${cols[valueCol]}".`);
        continue;
      }

      entries[dateKey] = minutes;
      importedCount++;
    }

    return { entries, importedCount, skippedCount, errors };
  }

  /**
   * Exports entries object { 'YYYY-MM-DD': minutes } as a clean CSV string.
   */
  function toCsv(entries) {
    const keys = Object.keys(entries || {})
      .filter(isValidDateKey)
      .sort();
    const lines = ['date,minutes,hours'];
    for (const dateKey of keys) {
      const mins = Math.round(entries[dateKey]);
      const hrs = (mins / 60).toFixed(2);
      lines.push(`${dateKey},${mins},${hrs}`);
    }
    return lines.join('\n') + '\n';
  }

  const api = {
    STORAGE_KEY,
    isValidDateKey,
    normalizeDateInput,
    parseDurationToMinutes,
    loadEntries,
    saveEntries,
    parseCsv,
    toCsv,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.ReelityCheck = root.ReelityCheck || {};
    root.ReelityCheck.ScreenTime = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
