/**
 * ReelityCheck - Automated Test Suite (Node.js)
 * Creates a real deflated Instagram-like ZIP archive in memory and verifies:
 * 1. Pure-JS ZIP extraction (STORE + DEFLATE, ignores non-JSON and __MACOSX)
 * 2. Defensive Instagram JSON parsing (varying paths/schemas, mojibake UTF-8 fix, missing files report)
 * 3. Session-based hours estimation & gap sensitivity + Screen Time override priority
 * 4. Reels vs Posts separation ONLY when data explicitly proves it
 * 5. Screen Time CSV import/export (multiple formats)
 * 6. Demo data generator sanity & analytics edge cases ("No data" when missing)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ZipReader = require('../js/zip-reader.js');
const IgParser = require('../js/ig-parser.js');
const ScreenTime = require('../js/screentime.js');
const Analytics = require('../js/analytics.js');
const DemoData = require('../js/demo-data.js');
const Receipt = require('../js/receipt.js');

/**
 * Helper: Builds a real valid ZIP ArrayBuffer with STORE (0) and DEFLATE (8) entries.
 */
function buildTestZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  // CRC32 table
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[i] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  for (const item of entries) {
    const nameBuf = Buffer.from(item.name, 'utf8');
    const rawBuf = Buffer.from(item.content, 'utf8');
    const method = item.compress ? 8 : 0;
    const dataBuf = item.compress ? zlib.deflateRawSync(rawBuf) : rawBuf;
    const crc = crc32(rawBuf);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(rawBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    localParts.push(local, dataBuf);
    centralParts.push(central);
    offset += local.length + dataBuf.length;
  }

  const cdBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  const finalBuf = Buffer.concat([...localParts, cdBuf, eocd]);
  return finalBuf.buffer.slice(finalBuf.byteOffset, finalBuf.byteOffset + finalBuf.byteLength);
}

async function runTests() {
  let passed = 0;

  // 1. Test ZIP extraction + Instagram defensive parser (including missing files & mojibake)
  const day1Base = Math.floor(new Date(2026, 2, 10, 20, 0, 0).getTime() / 1000); // Mar 10 2026 8:00 PM
  const day2Base = Math.floor(new Date(2026, 2, 11, 21, 0, 0).getTime() / 1000); // Mar 11 2026 9:00 PM

  const sampleZip = buildTestZip([
    {
      name: 'your_instagram_activity/likes/liked_posts.json',
      compress: true,
      content: JSON.stringify({
        likes_media_likes: [
          { title: 'caf\u00c3\u00a9_photos', string_list_data: [{ href: 'https://www.instagram.com/reel/abc123/', timestamp: day1Base }] },
          { title: 'caf\u00c3\u00a9_photos', string_list_data: [{ href: 'https://www.instagram.com/p/xyz999/', timestamp: day1Base + 120 }] },
          { title: 'hiking_daily', string_list_data: [{ href: 'https://www.instagram.com/reel/def456/', timestamp: day2Base }] },
        ],
      }),
    },
    {
      name: 'your_instagram_activity/comments/reels_comments.json',
      compress: true,
      content: JSON.stringify({
        comments_reels_comments: [
          { string_map_data: { Comment: { value: 'PRIVATE COMMENT TEXT' }, Time: { timestamp: day1Base + 300 } } },
        ],
      }),
    },
    {
      name: 'ads_information/ads_and_topics/posts_viewed.json',
      compress: false,
      content: JSON.stringify({
        impressions_history_posts_seen: [
          { string_map_data: { Author: { value: 'someone' }, Time: { timestamp: day1Base } } },
          { string_map_data: { Author: { value: 'someone' }, Time: { timestamp: day1Base + 180 } } }, // +3 min (same session at 5m gap)
          { string_map_data: { Author: { value: 'someone' }, Time: { timestamp: day1Base + 600 } } }, // +7 min after prev (new session at 5m gap, same at 10m gap)
        ],
      }),
    },
    {
      name: 'media/photos/pic.jpg',
      compress: false,
      content: 'fake-binary-image-data',
    },
    {
      name: '__MACOSX/._liked_posts.json',
      compress: false,
      content: 'junk',
    },
  ]);

  const extracted = await ZipReader.readZipTextFiles(sampleZip);
  assert.equal(extracted.files.length, 3, 'Should extract only the 3 real JSON files');
  assert.equal(extracted.skippedEntries, 2, 'Should skip jpg and __MACOSX entry');
  passed++;

  const parsed = IgParser.parseInstagramFiles(extracted.files, {
    fileName: 'sample-export.zip',
    skippedEntries: extracted.skippedEntries,
  });

  assert.equal(parsed.events.likes.length, 3);
  assert.equal(parsed.events.likes[0].account, 'café_photos', 'Should fix Instagram Latin-1 mojibake UTF-8');
  assert.equal(parsed.events.comments.length, 1);
  assert.equal(parsed.events.comments[0].contentType, 'reel', 'reels_comments.json should mark contentType=reel');
  assert.equal(parsed.events.comments[0].comment, undefined, 'Should NEVER store comment text');
  assert.equal(parsed.events.posts_viewed[0].contentType, 'unknown', 'posts_viewed without /p/ or /reel/ URL should stay unknown');

  // Check import report (likes, comments, posts_viewed found; saves, videos_watched missing)
  assert.equal(parsed.report.found.length, 3);
  assert.equal(parsed.report.missing.length, 2);
  passed++;

  // 2. Test Analytics: session gap sensitivity & Estimate labeling
  const analysis5m = Analytics.analyze(parsed, {}, { period: 'all', gapMinutes: 5, dailyGoalHours: 1 });
  const analysis10m = Analytics.analyze(parsed, {}, { period: 'all', gapMinutes: 10, dailyGoalHours: 1 });

  assert.equal(analysis5m.hours.source, 'estimate');
  assert.equal(analysis5m.hours.isEstimate, true);
  assert.equal(analysis5m.hours.sessionCount, 2, '5-min gap should split the 7-min pause into 2 sessions');
  assert.equal(analysis10m.hours.sessionCount, 1, '10-min gap should keep all 3 views in 1 session');
  assert.ok(analysis10m.hours.totalHours > analysis5m.hours.totalHours, 'Wider gap should merge into longer session');

  // Missing categories must report hasData: false ("No data")
  assert.equal(analysis5m.metrics.saves.hasData, false);
  assert.equal(analysis5m.metrics.saves.count, null);
  assert.equal(analysis5m.metrics.likes.count, 3);
  assert.equal(analysis5m.contentBreakdowns.likes.available, true);
  assert.equal(analysis5m.contentBreakdowns.likes.reels, 2);
  assert.equal(analysis5m.contentBreakdowns.likes.posts, 1);
  assert.equal(analysis5m.contentBreakdowns.views.available, false, 'Views without explicit reel/post URLs must NOT fake a split');
  assert.equal(analysis5m.insights.longestStreak.days, 2);
  assert.equal(analysis5m.insights.topLikedAccounts[0].account, 'café_photos');
  passed++;

  // 3. Test Screen Time override priority
  const stOverride = { '2026-03-10': 90 }; // 1.5 hours typed
  const analysisSt = Analytics.analyze(parsed, stOverride, { period: 'all', gapMinutes: 5 });
  assert.equal(analysisSt.hours.source, 'screentime');
  assert.equal(analysisSt.hours.isEstimate, false);
  assert.equal(analysisSt.hours.totalHours, 1.5);
  passed++;

  // 4. Test Screen Time CSV import/export
  const csvSample = [
    'date,hours',
    '2026-03-10,1.5',
    '2026-03-11,0.75',
    '03/12/2026,1h 20m',
    'bad-date,30',
  ].join('\n');
  const csvRes = ScreenTime.parseCsv(csvSample);
  assert.equal(csvRes.importedCount, 3);
  assert.equal(csvRes.skippedCount, 1);
  assert.equal(csvRes.entries['2026-03-10'], 90);
  assert.equal(csvRes.entries['2026-03-11'], 45);
  assert.equal(csvRes.entries['2026-03-12'], 80);

  const exportedCsv = ScreenTime.toCsv(csvRes.entries);
  assert.ok(exportedCsv.includes('date,minutes,hours'));
  assert.ok(exportedCsv.includes('2026-03-10,90,1.50'));
  passed++;

  // 5. Test Demo Data generator
  const demo = DemoData.generateDemoDataset();
  const demoAnalysis = Analytics.analyze(demo, {}, { period: 'month', gapMinutes: 5 });
  assert.equal(demoAnalysis.hours.hasData, true);
  assert.equal(demoAnalysis.hours.source, 'estimate');
  assert.ok(demoAnalysis.metrics.likes.count > 0);
  assert.ok(demoAnalysis.metrics.views.count > 0);
  assert.ok(demoAnalysis.insights.busiestHour !== null);
  assert.ok(demoAnalysis.insights.busiestWeekday !== null);
  assert.ok(demoAnalysis.insights.longestStreak.days >= 1);
  assert.ok(demoAnalysis.insights.topLikedAccounts.length > 0);
  passed++;

  // 6. Test Receipt Privacy: render onto a mock canvas and verify NO usernames or comments appear
  const drawnTexts = [];
  const mockCtx = {
    scale() {},
    fillRect() {},
    save() {},
    restore() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() {},
    stroke() {},
    setLineDash() {},
    fillText(text) {
      drawnTexts.push(String(text));
    },
  };
  const mockCanvas = {
    width: 0,
    height: 0,
    style: {},
    getContext() {
      return mockCtx;
    },
  };
  Receipt.renderReceipt(mockCanvas, analysis5m, { accentColor: '#e1306c' });
  const receiptBlob = drawnTexts.join(' | ');
  assert.ok(receiptBlob.includes('REELITYCHECK'), 'Receipt should include title');
  assert.ok(receiptBlob.includes('Estimate'), 'Receipt should label estimated time as Estimate');
  assert.ok(!receiptBlob.includes('café_photos'), 'Receipt must NEVER include usernames');
  assert.ok(!receiptBlob.includes('hiking_daily'), 'Receipt must NEVER include usernames');
  assert.ok(!receiptBlob.includes('PRIVATE COMMENT TEXT'), 'Receipt must NEVER include comment text');
  passed++;

  // 7. Test DOM ID integrity between js/app.js and index.html
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(rootDir, 'js', 'app.js'), 'utf8');
  const referencedIds = [...new Set([...appJs.matchAll(/el\('([^']+)'\)/g)].map((m) => m[1]))];
  const cardIds = [...appJs.matchAll(/elementId:\s*'([^']+)'/g)].map((m) => m[1]);
  for (const id of [...referencedIds, ...cardIds]) {
    assert.ok(html.includes(`id="${id}"`), `index.html is missing id="${id}" referenced in js/app.js`);
  }
  passed++;

  // 8. Test HTML Instagram export ZIP fallback parsing
  const htmlZip = buildTestZip([
    {
      name: 'your_instagram_activity/likes/liked_posts.html',
      compress: true,
      content: `<html><body>
        <div class="pam _3-95 _2ph- _a6-g uiBoxWhite noborder">
          <h2 class="_3-95 _2pim _a6-h _a6-i">street.photo.club</h2>
          <div class="_a6-p">Born May 29, 2006! Event on Dec 17, 2027! <a href="https://www.instagram.com/reel/abc/">Link</a></div>
          <div class="_a6-o">Dec 20, 2026 9:15 pm</div>
        </div>
        <div class="pam _3-95 _2ph- _a6-g uiBoxWhite noborder">
          <h2 class="_3-95 _2pim _a6-h _a6-i">cozy.kitchens</h2>
          <div class="_a6-p"><a href="https://www.instagram.com/p/xyz/">Link</a></div>
          <div class="_a6-o">Dec 21, 2026 8:30 pm</div>
        </div>
      </body></html>`,
    },
    {
      name: 'ads_information/ads_and_topics/videos_watched.html',
      compress: true,
      content: `<html><body>
        <div class="pam _a6-g"><div>Author</div><div class="_a6-o">Dec 21, 2026 8:31 pm</div></div>
        <div class="pam _a6-g"><div>Author</div><div class="_a6-o">Dec 21, 2026 8:33 pm</div></div>
      </body></html>`,
    },
  ]);
  const extractedHtml = await ZipReader.readZipTextFiles(htmlZip, {
    filter: (name) => name.toLowerCase().endsWith('.json') || Boolean(IgParser.classifyFile(name)),
  });
  const parsedHtml = IgParser.parseInstagramFiles(extractedHtml.files, { fileName: 'html-export.zip' });
  assert.equal(parsedHtml.events.likes.length, 2, 'Should parse likes from Instagram HTML export');
  assert.equal(parsedHtml.events.likes[0].account, 'street.photo.club');
  assert.equal(parsedHtml.events.likes[0].contentType, 'reel');
  assert.equal(parsedHtml.events.videos_watched.length, 2, 'Should parse videos_watched from Instagram HTML export');
  passed++;

  console.log(`ALL ${passed} TEST GROUPS PASSED!`);
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
