/**
 * ReelityCheck - Built-in Demo Data Generator
 * Generates a realistic 90-day fictional Instagram export so beginners can try the app right away.
 */
(function (root) {
  'use strict';

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const DEMO_ACCOUNTS = [
    { name: 'cozy.kitchens', weight: 18 },
    { name: 'daily.pottery', weight: 15 },
    { name: 'street.photo.club', weight: 14 },
    { name: 'weekend.hikers', weight: 12 },
    { name: 'cat.loaf.archive', weight: 11 },
    { name: 'indie.design.lab', weight: 9 },
    { name: 'coffee.pour.over', weight: 8 },
    { name: 'tiny.plants.co', weight: 7 },
    { name: 'retro.synth.beats', weight: 6 },
  ];

  function pickWeightedAccount(rand) {
    const total = DEMO_ACCOUNTS.reduce((sum, a) => sum + a.weight, 0);
    let r = rand() * total;
    for (const acc of DEMO_ACCOUNTS) {
      r -= acc.weight;
      if (r <= 0) return acc.name;
    }
    return DEMO_ACCOUNTS[0].name;
  }

  /**
   * Generates a parsed dataset matching IgParser.parseInstagramFiles output.
   */
  function generateDemoDataset() {
    const rand = mulberry32(20260401);
    const now = new Date();
    // Anchor demo data to yesterday so it always feels fresh
    const endDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 23, 0, 0, 0);
    const totalDays = 90;

    const likes = [];
    const comments = [];
    const saves = [];
    const posts_viewed = [];
    const videos_watched = [];

    for (let dOffset = totalDays - 1; dOffset >= 0; dOffset--) {
      const dayDate = new Date(endDay.getFullYear(), endDay.getMonth(), endDay.getDate() - dOffset);
      const weekday = dayDate.getDay(); // 0=Sun, 6=Sat
      const isWeekend = weekday === 0 || weekday === 6;

      // Occasional 1-2 quiet days to make streaks realistic
      if (dOffset === 52 || dOffset === 24) continue;

      // 2 to 4 scrolling sessions per day (morning, lunch, evening)
      const sessionAnchors = [
        { hour: 8, prob: 0.7 },
        { hour: 13, prob: 0.8 },
        { hour: 18, prob: 0.75 },
        { hour: 21, prob: 0.95 }, // Evening peak!
      ];

      for (const anchor of sessionAnchors) {
        if (rand() > anchor.prob) continue;

        const startMinute = Math.floor(rand() * 40);
        let cursorMs = new Date(
          dayDate.getFullYear(),
          dayDate.getMonth(),
          dayDate.getDate(),
          anchor.hour,
          startMinute,
          Math.floor(rand() * 50)
        ).getTime();

        const viewCount = Math.floor((isWeekend ? 18 : 11) + rand() * (anchor.hour === 21 ? 22 : 12));

        for (let v = 0; v < viewCount; v++) {
          const isVideo = rand() < 0.62;
          const isExplicitReel = isVideo && rand() < 0.7;

          if (isVideo) {
            videos_watched.push({
              timestamp: cursorMs,
              category: 'videos_watched',
              contentType: isExplicitReel ? 'reel' : 'unknown',
              account: null,
            });
          } else {
            posts_viewed.push({
              timestamp: cursorMs,
              category: 'posts_viewed',
              contentType: 'post',
              account: null,
            });
          }

          // Like ~16% of viewed items
          if (rand() < 0.16) {
            likes.push({
              timestamp: cursorMs + 4000,
              category: 'likes',
              contentType: isVideo ? 'reel' : 'post',
              account: pickWeightedAccount(rand),
            });
          }

          // Save ~4.5% of viewed items
          if (rand() < 0.045) {
            saves.push({
              timestamp: cursorMs + 6000,
              category: 'saves',
              contentType: isVideo ? 'reel' : 'post',
              account: null,
            });
          }

          // Comment ~2% of viewed items
          if (rand() < 0.02) {
            comments.push({
              timestamp: cursorMs + 9000,
              category: 'comments',
              contentType: isVideo ? 'reel' : 'post',
              account: null,
            });
          }

          // Advance 20s to 110s within session; occasionally a 4-7 min pause
          const stepSec = rand() < 0.08 ? 240 + rand() * 180 : 18 + rand() * 85;
          cursorMs += Math.round(stepSec * 1000);
        }
      }
    }

    return {
      source: 'demo',
      fileName: 'Demo Instagram Export (90 days)',
      events: {
        likes,
        comments,
        saves,
        posts_viewed,
        videos_watched,
      },
      availability: {
        likes: true,
        comments: true,
        saves: true,
        posts_viewed: true,
        videos_watched: true,
      },
      report: {
        found: [
          { category: 'likes', label: 'Liked Posts', files: ['your_instagram_activity/likes/liked_posts.json'], count: likes.length },
          { category: 'comments', label: 'Comments', files: ['your_instagram_activity/comments/post_comments_1.json', 'your_instagram_activity/comments/reels_comments.json'], count: comments.length },
          { category: 'saves', label: 'Saved Posts', files: ['your_instagram_activity/saved/saved_posts.json'], count: saves.length },
          { category: 'posts_viewed', label: 'Posts Viewed', files: ['ads_information/ads_and_topics/posts_viewed.json'], count: posts_viewed.length },
          { category: 'videos_watched', label: 'Videos Watched', files: ['ads_information/ads_and_topics/videos_watched.json'], count: videos_watched.length },
        ],
        missing: [],
        otherJsonCount: 14,
        skippedNonJsonCount: 0,
        warnings: [],
      },
    };
  }

  /**
   * Generates a sample 14-day Screen Time map for users who want to test Screen Time / CSV features.
   */
  function generateSampleScreenTime() {
    const rand = mulberry32(9911);
    const now = new Date();
    const entries = {};
    for (let i = 1; i <= 14; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const isWeekend = d.getDay() === 0 || d.getDay() === 6;
      entries[key] = Math.round((isWeekend ? 75 : 42) + rand() * 55);
    }
    return entries;
  }

  const api = {
    generateDemoDataset,
    generateSampleScreenTime,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.ReelityCheck = root.ReelityCheck || {};
    root.ReelityCheck.DemoData = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
