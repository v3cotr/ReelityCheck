/**
 * ReelityCheck - Defensive Instagram JSON Export Parser
 * Handles shifting folder structures, field names, and Instagram's Latin-1 UTF-8 mojibake.
 * Never invents data or guesses reels vs posts unless the export explicitly indicates it.
 */
(function (root) {
  'use strict';

  const utf8StrictDecoder = new TextDecoder('utf-8', { fatal: true });

  /**
   * Instagram's JSON exports encode UTF-8 bytes as Latin-1 characters (e.g. "\u00f0\u009f\u0098\u0082").
   * Safely restores proper UTF-8 when valid, otherwise returns the original string.
   */
  function fixInstagramEncoding(str) {
    if (typeof str !== 'string' || !str) return str;
    // Only attempt decode if there are high Latin-1 bytes (0x80-0xFF) and no chars > 0xFF
    let hasHighLatin1 = false;
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code > 0xff) return str;
      if (code >= 0x80) hasHighLatin1 = true;
    }
    if (!hasHighLatin1) return str;

    try {
      const bytes = new Uint8Array(str.length);
      for (let i = 0; i < str.length; i++) {
        bytes[i] = str.charCodeAt(i);
      }
      return utf8StrictDecoder.decode(bytes);
    } catch {
      return str;
    }
  }

  // Instagram launched Oct 6, 2010. Reject impossible pre-Instagram or future dates.
  const MIN_IG_TIMESTAMP_MS = Date.UTC(2010, 9, 1); // Oct 1, 2010
  function isSaneInstagramTimestamp(ms) {
    if (typeof ms !== 'number' || !Number.isFinite(ms)) return false;
    const maxAllowed = Date.now() + 86400000 * 2; // allow small timezone skew, reject future years
    return ms >= MIN_IG_TIMESTAMP_MS && ms <= maxAllowed;
  }

  /**
   * Normalizes a timestamp into Unix milliseconds. Returns null if invalid or out of Instagram's valid range.
   */
  function normalizeTimestamp(value) {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'number' && Number.isFinite(value)) {
      if (value <= 0) return null;
      const ms = value > 1e11 ? Math.round(value) : Math.round(value * 1000);
      return isSaneInstagramTimestamp(ms) ? ms : null;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (/^\d{9,13}$/.test(trimmed)) {
        return normalizeTimestamp(Number(trimmed));
      }
      const parsed = Date.parse(trimmed);
      if (!Number.isNaN(parsed) && isSaneInstagramTimestamp(parsed)) {
        return parsed;
      }
    }
    return null;
  }

  /**
   * Detects whether an entry explicitly identifies a 'reel' or 'post'.
   * Returns 'reel', 'post', or 'unknown' (never guesses).
   */
  function detectContentType(href, filePath, category) {
    if (typeof href === 'string' && href) {
      const lowerHref = href.toLowerCase();
      if (lowerHref.includes('/reel/') || lowerHref.includes('/reels/')) {
        return 'reel';
      }
      if (lowerHref.includes('/p/')) {
        return 'post';
      }
    }

    const base = getBaseName(filePath);
    if (category === 'comments') {
      if (base.includes('reel')) return 'reel';
      if (base.startsWith('post_comment')) return 'post';
    }
    if (category === 'videos_watched') {
      if (base.includes('reel')) return 'reel';
    }

    return 'unknown';
  }

  function getBaseName(filePath) {
    const parts = String(filePath || '').toLowerCase().replace(/\\/g, '/').split('/');
    return parts[parts.length - 1] || '';
  }

  /**
   * Matches an Instagram JSON or HTML file path to one of the 5 supported activity categories.
   */
  function classifyFile(filePath) {
    const normalized = String(filePath || '').toLowerCase().replace(/\\/g, '/');
    const base = getBaseName(normalized);

    if (!base.endsWith('.json') && !base.endsWith('.html') && !base.endsWith('.htm')) return null;
    const stem = base.replace(/\.(json|html|htm)$/, '');

    // Likes
    if (
      stem === 'liked_posts' ||
      /^liked_posts_\d+$/.test(stem) ||
      stem === 'liked_comments' ||
      /^liked_comments_\d+$/.test(stem) ||
      stem === 'story_likes' ||
      (normalized.includes('/likes/') && stem.includes('like'))
    ) {
      return 'likes';
    }

    // Comments
    if (
      /^post_comments(_\d+)?$/.test(stem) ||
      /^reels_comments(_\d+)?$/.test(stem) ||
      stem === 'comments' ||
      (normalized.includes('/comments/') && stem.includes('comment') && !stem.includes('liked'))
    ) {
      return 'comments';
    }

    // Saved posts
    if (
      stem === 'saved_posts' ||
      /^saved_posts_\d+$/.test(stem) ||
      stem === 'saved_collections' ||
      /^saved_collections_\d+$/.test(stem) ||
      (normalized.includes('/saved/') && stem.includes('saved'))
    ) {
      return 'saves';
    }

    // Posts viewed
    if (
      stem === 'posts_viewed' ||
      /^posts_viewed_\d+$/.test(stem) ||
      stem === 'ads_viewed' ||
      stem.includes('posts_seen')
    ) {
      return 'posts_viewed';
    }

    // Videos watched
    if (
      stem === 'videos_watched' ||
      /^videos_watched_\d+$/.test(stem) ||
      stem === 'reels_watched' ||
      /^reels_watched_\d+$/.test(stem) ||
      stem.includes('videos_seen')
    ) {
      return 'videos_watched';
    }

    return null;
  }

  /**
   * Recursively finds arrays of item objects inside a parsed Instagram JSON structure (up to depth 4).
   */
  function findItemArrays(data, depth) {
    const d = depth || 0;
    if (d > 4 || !data) return [];
    if (Array.isArray(data)) {
      return [data];
    }
    if (typeof data !== 'object') {
      return [];
    }

    const arrays = [];
    for (const key of Object.keys(data)) {
      const val = data[key];
      if (Array.isArray(val)) {
        arrays.push(val);
      } else if (val && typeof val === 'object') {
        arrays.push(...findItemArrays(val, d + 1));
      }
    }
    return arrays;
  }

  /**
   * Safely extracts a value from string_map_data by trying candidate keys (case-insensitive).
   */
  function getFromStringMap(map, candidateKeys) {
    if (!map || typeof map !== 'object') return null;
    const keys = Object.keys(map);
    for (const candidate of candidateKeys) {
      const target = candidate.toLowerCase();
      for (const k of keys) {
        if (k.toLowerCase() === target || k.toLowerCase().includes(target)) {
          const entry = map[k];
          if (entry && typeof entry === 'object') {
            return entry;
          }
        }
      }
    }
    return null;
  }

  function extractTimestampFromItem(item) {
    if (!item || typeof item !== 'object') return null;

    // 1. Direct timestamp fields
    const directCandidates = ['timestamp', 'creation_timestamp', 'taken_at', 'time', 'date'];
    for (const key of directCandidates) {
      const ts = normalizeTimestamp(item[key]);
      if (ts !== null) return ts;
    }

    // 2. string_list_data array
    if (Array.isArray(item.string_list_data)) {
      for (const s of item.string_list_data) {
        if (s && typeof s === 'object') {
          const ts = normalizeTimestamp(s.timestamp ?? s.time);
          if (ts !== null) return ts;
        }
      }
    }

    // 3. string_map_data object
    if (item.string_map_data && typeof item.string_map_data === 'object') {
      const timeEntry = getFromStringMap(item.string_map_data, [
        'time',
        'timestamp',
        'saved on',
        'creation time',
        'date',
      ]);
      if (timeEntry) {
        const ts = normalizeTimestamp(timeEntry.timestamp ?? timeEntry.value);
        if (ts !== null) return ts;
      }
      // Fallback: any entry in string_map_data that has a valid timestamp
      for (const k of Object.keys(item.string_map_data)) {
        const entry = item.string_map_data[k];
        if (entry && typeof entry === 'object' && entry.timestamp) {
          const ts = normalizeTimestamp(entry.timestamp);
          if (ts !== null) return ts;
        }
      }
    }

    // 4. media_list_data
    if (Array.isArray(item.media_list_data)) {
      for (const m of item.media_list_data) {
        if (m && typeof m === 'object') {
          const ts = normalizeTimestamp(m.creation_timestamp ?? m.timestamp);
          if (ts !== null) return ts;
        }
      }
    }

    // 5. Meta newer unified export schema: label_values / timestamp_value
    if (item.timestamp_value !== undefined) {
      const ts = normalizeTimestamp(item.timestamp_value);
      if (ts !== null) return ts;
    }
    if (Array.isArray(item.label_values)) {
      for (const lv of item.label_values) {
        if (lv && typeof lv === 'object') {
          const ts = normalizeTimestamp(lv.timestamp_value ?? lv.timestamp ?? lv.value);
          if (ts !== null) return ts;
        }
      }
    }

    return null;
  }

  function extractHrefFromItem(item) {
    if (!item || typeof item !== 'object') return null;
    if (typeof item.href === 'string' && item.href) return item.href;

    if (Array.isArray(item.string_list_data)) {
      for (const s of item.string_list_data) {
        if (s && typeof s.href === 'string' && s.href) return s.href;
      }
    }

    if (item.string_map_data && typeof item.string_map_data === 'object') {
      for (const k of Object.keys(item.string_map_data)) {
        const entry = item.string_map_data[k];
        if (entry && typeof entry.href === 'string' && entry.href) {
          return entry.href;
        }
      }
    }
    return null;
  }

  function extractAccountFromItem(item) {
    if (!item || typeof item !== 'object') return null;

    // 1. Classic liked_posts & saved_posts put username in `title`
    if (typeof item.title === 'string' && item.title.trim()) {
      const cleaned = fixInstagramEncoding(item.title.trim());
      if (cleaned && cleaned.length <= 60 && !cleaned.includes(' ')) {
        return cleaned.replace(/^@/, '');
      }
    }

    // 2. string_map_data Author / Media Owner / Username
    if (item.string_map_data && typeof item.string_map_data === 'object') {
      const authorEntry = getFromStringMap(item.string_map_data, [
        'author',
        'media owner',
        'owner',
        'username',
        'account',
      ]);
      if (authorEntry && typeof authorEntry.value === 'string' && authorEntry.value.trim()) {
        return fixInstagramEncoding(authorEntry.value.trim()).replace(/^@/, '');
      }
    }

    // 3. Direct author/username field
    for (const key of ['username', 'author', 'owner', 'account']) {
      if (typeof item[key] === 'string' && item[key].trim()) {
        return fixInstagramEncoding(item[key].trim()).replace(/^@/, '');
      }
    }

    return null;
  }

  // Matches Instagram HTML export timestamps — REQUIRES a time component (HH:MM)
  // so dates mentioned in captions/bios (like birthdays "May 29, 2006") are never mistaken for activity timestamps!
  const HTML_DATETIME_REGEX =
    /\b(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?|\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}(?::\d{2})?)\b/i;

  function parseHtmlDateString(str) {
    if (!str) return null;
    const cleaned = str
      .replace(/,/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const parsed = Date.parse(cleaned);
    if (!Number.isNaN(parsed) && isSaneInstagramTimestamp(parsed)) {
      return parsed;
    }
    return null;
  }

  function cleanHtmlAccount(raw) {
    if (!raw) return null;
    const s = String(raw).trim().replace(/^@/, '');
    if (!s || s.length > 50 || /\s/.test(s)) return null;
    if (/^(time|date|author|owner|post|reel|video|media|liked|saved|comment|http)/i.test(s)) return null;
    return s;
  }

  function extractHtmlTimestampFromBlock(block) {
    // 1. Prefer Instagram's dedicated timestamp element (._a6-o)
    const dedicated = block.querySelector('._a6-o');
    if (dedicated) {
      const m = (dedicated.textContent || '').match(HTML_DATETIME_REGEX);
      if (m) {
        const ts = parseHtmlDateString(m[0]);
        if (ts !== null) return ts;
      }
    }

    // 2. Check table cells (newer Meta HTML exports put Time in <td>)
    const cells = block.querySelectorAll('td, div');
    for (let i = cells.length - 1; i >= 0; i--) {
      const txt = (cells[i].textContent || '').trim();
      if (txt.length > 45) continue; // timestamp cells are short
      const m = txt.match(HTML_DATETIME_REGEX);
      if (m) {
        const ts = parseHtmlDateString(m[0]);
        if (ts !== null) return ts;
      }
    }

    // 3. Fallback: last datetime match in block text
    const text = block.textContent || '';
    const allMatches = text.match(new RegExp(HTML_DATETIME_REGEX.source, 'gi'));
    if (allMatches && allMatches.length > 0) {
      for (let i = allMatches.length - 1; i >= 0; i--) {
        const ts = parseHtmlDateString(allMatches[i]);
        if (ts !== null) return ts;
      }
    }
    return null;
  }

  /**
   * Defensively parses an Instagram HTML export file into normalized activity events.
   * Never stores comment text.
   */
  function parseHtmlActivityFile(htmlText, filePath, category) {
    const events = [];

    if (typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(htmlText, 'text/html');
      // Prefer exact ._a6-g item cards first so we don't double-match nested .pam wrappers
      let blocks = Array.from(doc.querySelectorAll('._a6-g'));
      if (blocks.length === 0) {
        blocks = Array.from(doc.querySelectorAll('.pam'));
      }
      if (blocks.length === 0) {
        blocks = Array.from(doc.querySelectorAll('table tbody tr, main > div > div'));
      }

      for (const block of blocks) {
        const ts = extractHtmlTimestampFromBlock(block);
        if (ts === null) continue;

        const link = block.querySelector('a[href]');
        const href = link ? link.getAttribute('href') : null;
        const contentType = detectContentType(href, filePath, category);

        let account = null;
        if (category === 'likes') {
          const heading = block.querySelector('h2, h3, ._a6-h');
          account = cleanHtmlAccount(heading ? heading.textContent : null);
        }

        events.push({
          timestamp: ts,
          category,
          contentType,
          account,
        });
      }

      if (events.length > 0) return events;
    }

    // Fallback (also used in Node.js tests): split on Instagram item blocks
    const chunks = htmlText.split(/(?=<div[^>]+class="[^"]*(?:_a6-g|pam)[^"]*")/i);
    for (const chunk of chunks) {
      const allMatches = chunk.match(new RegExp(HTML_DATETIME_REGEX.source, 'gi'));
      if (!allMatches || allMatches.length === 0) continue;
      let ts = null;
      for (let i = allMatches.length - 1; i >= 0; i--) {
        ts = parseHtmlDateString(allMatches[i]);
        if (ts !== null) break;
      }
      if (ts === null) continue;

      const hrefMatch = chunk.match(/href="([^"]+)"/i);
      const href = hrefMatch ? hrefMatch[1] : null;
      const contentType = detectContentType(href, filePath, category);

      let account = null;
      if (category === 'likes') {
        const hMatch = chunk.match(/<h[23][^>]*>([^<]+)<\/h[23]>/i);
        account = cleanHtmlAccount(hMatch ? hMatch[1] : null);
      }

      events.push({
        timestamp: ts,
        category,
        contentType,
        account,
      });
    }

    return events;
  }

  /**
   * Parses an array of { name, text } JSON or HTML files into normalized activity events and an import report.
   * Note: We intentionally do NOT store comment text anywhere in the parsed output for privacy.
   */
  function parseInstagramFiles(files, meta) {
    const categories = {
      likes: {
        label: 'Liked Posts',
        expectedFiles: ['liked_posts.json'],
        files: [],
        events: [],
      },
      comments: {
        label: 'Comments',
        expectedFiles: ['post_comments_1.json', 'reels_comments.json'],
        files: [],
        events: [],
      },
      saves: {
        label: 'Saved Posts',
        expectedFiles: ['saved_posts.json'],
        files: [],
        events: [],
      },
      posts_viewed: {
        label: 'Posts Viewed',
        expectedFiles: ['posts_viewed.json'],
        files: [],
        events: [],
      },
      videos_watched: {
        label: 'Videos Watched',
        expectedFiles: ['videos_watched.json'],
        files: [],
        events: [],
      },
    };

    const warnings = [];
    let otherJsonCount = 0;
    const otherJsonSamples = [];
    let parsedHtmlFiles = 0;

    for (const file of files) {
      const category = classifyFile(file.name);
      if (!category) {
        if (file.name.toLowerCase().endsWith('.json')) {
          otherJsonCount++;
          if (otherJsonSamples.length < 12) {
            otherJsonSamples.push(file.name);
          }
        }
        continue;
      }

      const lowerName = file.name.toLowerCase();
      const bucket = categories[category];

      if (lowerName.endsWith('.html') || lowerName.endsWith('.htm')) {
        parsedHtmlFiles++;
        bucket.files.push(file.name);
        const htmlEvents = parseHtmlActivityFile(file.text, file.name, category);
        bucket.events.push(...htmlEvents);
        continue;
      }

      let parsed;
      try {
        parsed = JSON.parse(file.text);
      } catch (err) {
        warnings.push(`Could not parse JSON in ${file.name}: ${err.message}`);
        continue;
      }

      bucket.files.push(file.name);

      const arrays = findItemArrays(parsed);
      let missingTimestampCount = 0;

      for (const arr of arrays) {
        for (const item of arr) {
          if (!item || typeof item !== 'object') continue;
          const timestamp = extractTimestampFromItem(item);
          if (timestamp === null) {
            missingTimestampCount++;
            continue;
          }
          const href = extractHrefFromItem(item);
          const contentType = detectContentType(href, file.name, category);
          const account = category === 'likes' ? extractAccountFromItem(item) : null;

          // Privacy by design: we never store comment text or post captions
          bucket.events.push({
            timestamp,
            category,
            contentType, // 'reel' | 'post' | 'unknown'
            account,
          });
        }
      }

      if (missingTimestampCount > 0) {
        warnings.push(
          `Skipped ${missingTimestampCount} item(s) without valid timestamps in ${file.name}.`
        );
      }
    }

    // Build report of what WAS and WASN'T found
    const found = [];
    const missing = [];

    for (const key of Object.keys(categories)) {
      const cat = categories[key];
      if (cat.files.length > 0) {
        found.push({
          category: key,
          label: cat.label,
          files: cat.files,
          count: cat.events.length,
        });
      } else {
        missing.push({
          category: key,
          label: cat.label,
          expectedFiles: cat.expectedFiles,
        });
      }
    }

    return {
      source: (meta && meta.source) || 'instagram-zip',
      fileName: (meta && meta.fileName) || 'Instagram Export',
      events: {
        likes: categories.likes.events,
        comments: categories.comments.events,
        saves: categories.saves.events,
        posts_viewed: categories.posts_viewed.events,
        videos_watched: categories.videos_watched.events,
      },
      availability: {
        likes: categories.likes.files.length > 0,
        comments: categories.comments.files.length > 0,
        saves: categories.saves.files.length > 0,
        posts_viewed: categories.posts_viewed.files.length > 0,
        videos_watched: categories.videos_watched.files.length > 0,
      },
      report: {
        found,
        missing,
        otherJsonCount,
        otherJsonSamples,
        skippedNonJsonCount: (meta && meta.skippedEntries) || 0,
        htmlFileCount: (meta && meta.htmlFileCount) || 0,
        sampleFilePaths: (meta && meta.sampleFilePaths) || [],
        warnings,
      },
    };
  }

  const api = {
    fixInstagramEncoding,
    normalizeTimestamp,
    detectContentType,
    classifyFile,
    parseInstagramFiles,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.ReelityCheck = root.ReelityCheck || {};
    root.ReelityCheck.IgParser = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
