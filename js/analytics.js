/**
 * ReelityCheck - Habit Analytics Engine
 * Computes hours scrolled (Screen Time + session-based Estimates), activity totals,
 * reels vs posts breakdowns (only when explicit), busiest times, streaks, and top accounts.
 */
(function (root) {
  'use strict';

  const SESSION_TAIL_SECONDS = 30; // Estimated viewing time for the final item in a session
  const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toDateKey(timestampMs) {
    const d = new Date(timestampMs);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function parseDateKeyLocal(dateKey) {
    const [y, m, d] = dateKey.split('-').map(Number);
    return new Date(y, m - 1, d, 0, 0, 0, 0);
  }

  function addDays(dateKey, deltaDays) {
    const d = parseDateKeyLocal(dateKey);
    d.setDate(d.getDate() + deltaDays);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function diffDays(startKey, endKey) {
    const a = parseDateKeyLocal(startKey);
    const b = parseDateKeyLocal(endKey);
    return Math.round((b - a) / 86400000);
  }

  function formatDateNice(dateKey) {
    if (!dateKey) return 'No data';
    const d = parseDateKeyLocal(dateKey);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function formatHourLabel(hour) {
    const h12 = hour % 12 === 0 ? 12 : hour % 12;
    const ampm = hour < 12 ? 'AM' : 'PM';
    const nextHour = (hour + 1) % 24;
    const nextH12 = nextHour % 12 === 0 ? 12 : nextHour % 12;
    const nextAmpm = nextHour < 12 ? 'AM' : 'PM';
    return `${h12} ${ampm} – ${nextH12} ${nextAmpm}`;
  }

  function formatHourShort(hour) {
    if (hour === 0) return '12a';
    if (hour === 12) return '12p';
    return hour < 12 ? `${hour}a` : `${hour - 12}p`;
  }

  function formatHoursValue(hours) {
    if (hours === null || hours === undefined || Number.isNaN(hours)) return 'No data';
    if (hours < 1) {
      const mins = Math.round(hours * 60);
      return `${mins}m`;
    }
    return `${hours.toFixed(1)}h`;
  }

  /**
   * Computes overall date coverage across Instagram events and Screen Time entries.
   */
  function getDataCoverage(dataset, screenTimeEntries) {
    let minKey = null;
    let maxKey = null;

    const considerKey = (key) => {
      if (!key) return;
      if (!minKey || key < minKey) minKey = key;
      if (!maxKey || key > maxKey) maxKey = key;
    };

    if (dataset && dataset.events) {
      const allBuckets = ['likes', 'comments', 'saves', 'posts_viewed', 'videos_watched'];
      for (const bucket of allBuckets) {
        const list = dataset.events[bucket] || [];
        for (let i = 0; i < list.length; i++) {
          considerKey(toDateKey(list[i].timestamp));
        }
      }
    }

    if (screenTimeEntries && typeof screenTimeEntries === 'object') {
      for (const key of Object.keys(screenTimeEntries)) {
        considerKey(key);
      }
    }

    return {
      hasAnyData: Boolean(minKey && maxKey),
      minDate: minKey,
      maxDate: maxKey,
    };
  }

  /**
   * Resolves startDate and endDate for the selected period ('day' | 'week' | 'month' | 'year' | 'all' | 'custom').
   */
  function resolvePeriodRange(period, coverage, customStart, customEnd) {
    if (!coverage || !coverage.hasAnyData) {
      return { startDate: null, endDate: null, label: 'No data' };
    }

    const anchor = coverage.maxDate;

    if (period === 'custom' && customStart && customEnd) {
      const start = customStart <= customEnd ? customStart : customEnd;
      const end = customStart <= customEnd ? customEnd : customStart;
      return {
        startDate: start,
        endDate: end,
        label: `${formatDateNice(start)} – ${formatDateNice(end)}`,
      };
    }

    if (period === 'day') {
      return {
        startDate: anchor,
        endDate: anchor,
        label: `Latest Day (${formatDateNice(anchor)})`,
      };
    }

    if (period === 'week') {
      const start = addDays(anchor, -6);
      const clampedStart = start < coverage.minDate ? coverage.minDate : start;
      return {
        startDate: clampedStart,
        endDate: anchor,
        label: `Last 7 Days (${formatDateNice(clampedStart)} – ${formatDateNice(anchor)})`,
      };
    }

    if (period === 'month') {
      const start = addDays(anchor, -29);
      const clampedStart = start < coverage.minDate ? coverage.minDate : start;
      return {
        startDate: clampedStart,
        endDate: anchor,
        label: `Last 30 Days (${formatDateNice(clampedStart)} – ${formatDateNice(anchor)})`,
      };
    }

    if (period === 'year') {
      const start = addDays(anchor, -364);
      const clampedStart = start < coverage.minDate ? coverage.minDate : start;
      return {
        startDate: clampedStart,
        endDate: anchor,
        label: `Last 365 Days (${formatDateNice(clampedStart)} – ${formatDateNice(anchor)})`,
      };
    }

    return {
      startDate: coverage.minDate,
      endDate: coverage.maxDate,
      label: `All Data (${formatDateNice(coverage.minDate)} – ${formatDateNice(coverage.maxDate)})`,
    };
  }

  /**
   * Groups sorted view timestamps into sessions.
   * Ends a session when the gap between consecutive views exceeds `gapMinutes`.
   */
  function estimateSessionsByDay(viewEvents, gapMinutes) {
    const gapMs = Math.max(1, Number(gapMinutes) || 5) * 60 * 1000;
    const sorted = viewEvents
      .map((e) => e.timestamp)
      .filter((ts) => typeof ts === 'number' && Number.isFinite(ts))
      .sort((a, b) => a - b);

    const minutesByDay = {};
    const sessions = [];

    if (sorted.length === 0) {
      return { minutesByDay, sessions };
    }

    let sessionStart = sorted[0];
    let sessionEnd = sorted[0];
    let itemCount = 1;

    const flushSession = () => {
      const durationMs = Math.max(0, sessionEnd - sessionStart) + SESSION_TAIL_SECONDS * 1000;
      const durationMinutes = durationMs / 60000;
      const dayKey = toDateKey(sessionStart);
      minutesByDay[dayKey] = (minutesByDay[dayKey] || 0) + durationMinutes;
      sessions.push({
        start: sessionStart,
        end: sessionEnd,
        dayKey,
        itemCount,
        durationMinutes,
      });
    };

    for (let i = 1; i < sorted.length; i++) {
      const ts = sorted[i];
      if (ts - sessionEnd <= gapMs) {
        sessionEnd = ts;
        itemCount++;
      } else {
        flushSession();
        sessionStart = ts;
        sessionEnd = ts;
        itemCount = 1;
      }
    }
    flushSession();

    // Cap estimated daily minutes at 24h (1440m) for sanity
    for (const dayKey of Object.keys(minutesByDay)) {
      minutesByDay[dayKey] = Math.min(1440, minutesByDay[dayKey]);
    }

    return { minutesByDay, sessions };
  }

  function filterEventsByRange(events, startDate, endDate) {
    if (!events || !events.length || !startDate || !endDate) return [];
    const out = [];
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      const key = toDateKey(ev.timestamp);
      if (key >= startDate && key <= endDate) {
        out.push(ev);
      }
    }
    return out;
  }

  /**
   * Computes Reels vs Posts breakdown ONLY when the data explicitly distinguishes them.
   */
  function computeContentBreakdown(events) {
    let reels = 0;
    let posts = 0;
    let unspecified = 0;

    for (let i = 0; i < events.length; i++) {
      const ct = events[i].contentType;
      if (ct === 'reel') reels++;
      else if (ct === 'post') posts++;
      else unspecified++;
    }

    const hasExplicitSplit = reels > 0 || posts > 0;
    return {
      available: hasExplicitSplit,
      reels,
      posts,
      unspecified,
      total: events.length,
    };
  }

  /**
   * Computes longest streak of consecutive active days.
   */
  function computeLongestStreak(activeDateKeys) {
    const uniqueSorted = Array.from(new Set(activeDateKeys)).sort();
    if (uniqueSorted.length === 0) return null;

    let bestLen = 1;
    let bestStart = uniqueSorted[0];
    let bestEnd = uniqueSorted[0];

    let curLen = 1;
    let curStart = uniqueSorted[0];

    for (let i = 1; i < uniqueSorted.length; i++) {
      const prev = uniqueSorted[i - 1];
      const curr = uniqueSorted[i];
      if (diffDays(prev, curr) === 1) {
        curLen++;
      } else {
        if (curLen > bestLen) {
          bestLen = curLen;
          bestStart = curStart;
          bestEnd = prev;
        }
        curLen = 1;
        curStart = curr;
      }
    }
    if (curLen > bestLen) {
      bestLen = curLen;
      bestStart = curStart;
      bestEnd = uniqueSorted[uniqueSorted.length - 1];
    }

    return {
      days: bestLen,
      startDate: bestStart,
      endDate: bestEnd,
    };
  }

  /**
   * Builds chart buckets (daily, weekly, or monthly depending on span) for hours scrolled.
   */
  function buildTimeSeries(dailyRecords) {
    if (dailyRecords.length === 0) return [];

    // Up to 35 days: show daily bars
    if (dailyRecords.length <= 35) {
      return dailyRecords.map((r) => {
        const d = parseDateKeyLocal(r.dateKey);
        return {
          label: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
          key: r.dateKey,
          hours: r.hours,
          source: r.source,
          daysWithData: r.source !== 'none' ? 1 : 0,
        };
      });
    }

    // Up to 180 days: group by week (Monday start)
    if (dailyRecords.length <= 180) {
      const map = new Map();
      for (const r of dailyRecords) {
        const d = parseDateKeyLocal(r.dateKey);
        const day = d.getDay();
        const diffToMon = (day + 6) % 7;
        const monKey = addDays(r.dateKey, -diffToMon);
        if (!map.has(monKey)) {
          map.set(monKey, { key: monKey, hours: 0, sources: new Set(), daysWithData: 0 });
        }
        const bucket = map.get(monKey);
        if (r.source !== 'none') {
          bucket.hours += r.hours;
          bucket.sources.add(r.source);
          bucket.daysWithData++;
        }
      }
      return Array.from(map.values()).map((b) => {
        const d = parseDateKeyLocal(b.key);
        const source =
          b.sources.size === 0
            ? 'none'
            : b.sources.size > 1
            ? 'mixed'
            : Array.from(b.sources)[0];
        return {
          label: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
          key: b.key,
          hours: b.daysWithData > 0 ? b.hours : null,
          source,
          daysWithData: b.daysWithData,
        };
      });
    }

    // > 180 days: group by month
    const map = new Map();
    for (const r of dailyRecords) {
      const monthKey = r.dateKey.slice(0, 7); // YYYY-MM
      if (!map.has(monthKey)) {
        map.set(monthKey, { key: monthKey, hours: 0, sources: new Set(), daysWithData: 0 });
      }
      const bucket = map.get(monthKey);
      if (r.source !== 'none') {
        bucket.hours += r.hours;
        bucket.sources.add(r.source);
        bucket.daysWithData++;
      }
    }
    return Array.from(map.values()).map((b) => {
      const [y, m] = b.key.split('-').map(Number);
      const d = new Date(y, m - 1, 1);
      const source =
        b.sources.size === 0
          ? 'none'
          : b.sources.size > 1
          ? 'mixed'
          : Array.from(b.sources)[0];
      return {
        label: d.toLocaleDateString(undefined, { month: 'short', year: '2-digit' }),
        key: b.key,
        hours: b.daysWithData > 0 ? b.hours : null,
        source,
        daysWithData: b.daysWithData,
      };
    });
  }

  /**
   * Main analytics computation for the dashboard.
   */
  function analyze(dataset, screenTimeEntries, options) {
    const opts = options || {};
    const period = opts.period || 'month';
    const gapMinutes = Math.max(1, Number(opts.gapMinutes) || 5);
    const dailyGoalHours = Math.max(0.1, Number(opts.dailyGoalHours) || 1);

    const st = screenTimeEntries || {};
    const coverage = getDataCoverage(dataset, st);
    const range = resolvePeriodRange(period, coverage, opts.customStart, opts.customEnd);

    const avail = (dataset && dataset.availability) || {
      likes: false,
      comments: false,
      saves: false,
      posts_viewed: false,
      videos_watched: false,
    };

    const events = (dataset && dataset.events) || {
      likes: [],
      comments: [],
      saves: [],
      posts_viewed: [],
      videos_watched: [],
    };

    const likesInRange = filterEventsByRange(events.likes, range.startDate, range.endDate);
    const commentsInRange = filterEventsByRange(events.comments, range.startDate, range.endDate);
    const savesInRange = filterEventsByRange(events.saves, range.startDate, range.endDate);
    const postsViewedInRange = filterEventsByRange(events.posts_viewed, range.startDate, range.endDate);
    const videosWatchedInRange = filterEventsByRange(events.videos_watched, range.startDate, range.endDate);
    const allViewsInRange = postsViewedInRange.concat(videosWatchedInRange);

    const hasViewsSource = avail.posts_viewed || avail.videos_watched;
    const { minutesByDay: estimatedMinutesByDay, sessions } = estimateSessionsByDay(
      allViewsInRange,
      gapMinutes
    );

    // Build day-by-day series across the range (never drops recent days even on 10+ year spans)
    const dailyRecords = [];
    let totalHours = 0;
    let screenTimeDays = 0;
    let estimatedDays = 0;
    let daysOverGoal = 0;

    if (range.startDate && range.endDate) {
      const span = diffDays(range.startDate, range.endDate) + 1;
      const keysToProcess = [];

      if (span <= 2000) {
        for (let i = 0; i < span; i++) {
          keysToProcess.push(addDays(range.startDate, i));
        }
      } else {
        // For multi-year spans > ~5.5 years, include every day that has actual Screen Time or estimated views
        const keySet = new Set();
        for (const k of Object.keys(st)) {
          if (k >= range.startDate && k <= range.endDate) keySet.add(k);
        }
        for (const k of Object.keys(estimatedMinutesByDay)) {
          if (k >= range.startDate && k <= range.endDate) keySet.add(k);
        }
        keySet.add(range.startDate);
        keySet.add(range.endDate);
        keysToProcess.push(...Array.from(keySet).sort());
      }

      for (const dayKey of keysToProcess) {
        let hours = null;
        let source = 'none';

        if (typeof st[dayKey] === 'number' && Number.isFinite(st[dayKey])) {
          hours = st[dayKey] / 60;
          source = 'screentime';
          screenTimeDays++;
        } else if (typeof estimatedMinutesByDay[dayKey] === 'number') {
          hours = estimatedMinutesByDay[dayKey] / 60;
          source = 'estimate';
          estimatedDays++;
        }

        if (hours !== null) {
          totalHours += hours;
          if (hours > dailyGoalHours) daysOverGoal++;
        }

        dailyRecords.push({
          dateKey: dayKey,
          hours,
          source,
        });
      }
    }

    const activeTimeDays = screenTimeDays + estimatedDays;
    const hoursSource =
      activeTimeDays === 0
        ? 'none'
        : screenTimeDays > 0 && estimatedDays > 0
        ? 'mixed'
        : screenTimeDays > 0
        ? 'screentime'
        : 'estimate';

    const avgDailyHours = activeTimeDays > 0 ? totalHours / activeTimeDays : null;

    // Activity distributions (hourly & weekday) across all Instagram events in range
    const allActivityEvents = likesInRange
      .concat(commentsInRange)
      .concat(savesInRange)
      .concat(allViewsInRange);

    const hourlyCounts = new Array(24).fill(0);
    const weekdayCounts = new Array(7).fill(0);
    const activeDateKeys = [];

    for (let i = 0; i < allActivityEvents.length; i++) {
      const d = new Date(allActivityEvents[i].timestamp);
      hourlyCounts[d.getHours()]++;
      weekdayCounts[d.getDay()]++;
      activeDateKeys.push(toDateKey(allActivityEvents[i].timestamp));
    }

    // Include days with Screen Time > 0 in streak calculation
    for (const r of dailyRecords) {
      if (r.source === 'screentime' && r.hours > 0) {
        activeDateKeys.push(r.dateKey);
      }
    }

    let busiestHour = null;
    if (allActivityEvents.length > 0) {
      let maxVal = -1;
      let maxIdx = 0;
      for (let h = 0; h < 24; h++) {
        if (hourlyCounts[h] > maxVal) {
          maxVal = hourlyCounts[h];
          maxIdx = h;
        }
      }
      if (maxVal > 0) {
        busiestHour = {
          hour: maxIdx,
          label: formatHourLabel(maxIdx),
          count: maxVal,
        };
      }
    }

    let busiestWeekday = null;
    if (allActivityEvents.length > 0) {
      let maxVal = -1;
      let maxIdx = 0;
      for (let w = 0; w < 7; w++) {
        if (weekdayCounts[w] > maxVal) {
          maxVal = weekdayCounts[w];
          maxIdx = w;
        }
      }
      if (maxVal > 0) {
        busiestWeekday = {
          dayIndex: maxIdx,
          label: WEEKDAY_NAMES[maxIdx],
          count: maxVal,
        };
      }
    }

    const longestStreak = computeLongestStreak(activeDateKeys);

    // Most-liked accounts
    const accountCounts = new Map();
    for (let i = 0; i < likesInRange.length; i++) {
      const acc = likesInRange[i].account;
      if (acc) {
        accountCounts.set(acc, (accountCounts.get(acc) || 0) + 1);
      }
    }
    const topLikedAccounts = Array.from(accountCounts.entries())
      .map(([account, count]) => ({ account, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    // Reels vs Posts combined across all activity events that explicitly specify it
    const contentBreakdowns = {
      overall: computeContentBreakdown(allActivityEvents),
      likes: computeContentBreakdown(likesInRange),
      comments: computeContentBreakdown(commentsInRange),
      saves: computeContentBreakdown(savesInRange),
      views: computeContentBreakdown(allViewsInRange),
    };

    const metricObj = (available, count) => ({
      hasData: available && count > 0,
      sourceAvailable: available,
      count: available && count > 0 ? count : null,
    });

    return {
      coverage,
      range,
      gapMinutes,
      dailyGoalHours,
      hours: {
        hasData: activeTimeDays > 0,
        totalHours: activeTimeDays > 0 ? totalHours : null,
        avgDailyHours,
        source: hoursSource, // 'screentime' | 'estimate' | 'mixed' | 'none'
        isEstimate: hoursSource === 'estimate' || hoursSource === 'mixed',
        screenTimeDays,
        estimatedDays,
        activeTimeDays,
        daysOverGoal,
        sessionCount: sessions.length,
        timeSeries: buildTimeSeries(dailyRecords),
        dailyRecords,
      },
      metrics: {
        likes: metricObj(avail.likes, likesInRange.length),
        comments: metricObj(avail.comments, commentsInRange.length),
        saves: metricObj(avail.saves, savesInRange.length),
        views: metricObj(hasViewsSource, allViewsInRange.length),
        postsViewed: metricObj(avail.posts_viewed, postsViewedInRange.length),
        videosWatched: metricObj(avail.videos_watched, videosWatchedInRange.length),
      },
      contentBreakdowns,
      insights: {
        busiestHour,
        busiestWeekday,
        longestStreak,
        topLikedAccounts,
        hourlyCounts,
        weekdayCounts,
        hasActivityData: allActivityEvents.length > 0,
      },
    };
  }

  const api = {
    SESSION_TAIL_SECONDS,
    WEEKDAY_NAMES,
    WEEKDAY_SHORT,
    toDateKey,
    parseDateKeyLocal,
    addDays,
    diffDays,
    formatDateNice,
    formatHourLabel,
    formatHourShort,
    formatHoursValue,
    getDataCoverage,
    resolvePeriodRange,
    estimateSessionsByDay,
    computeContentBreakdown,
    computeLongestStreak,
    analyze,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.ReelityCheck = root.ReelityCheck || {};
    root.ReelityCheck.Analytics = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
