# ReelityCheck

> **Live App:** https://v3cotr.github.io/ReelityCheck/ *(runs 100% in your browser — try it with one click using Demo Data!)*

A simple, **100% private** web app that turns your official Instagram data export (and optional phone Screen Time) into a clean, easy-to-read dashboard of your Instagram habits.

Everything runs locally inside your web browser. There is **no server, no login, no tracking, no scraping, and no Instagram API** — your data never leaves your device.

---

## Features

- **Drag & Drop Instagram ZIP**: Drop your official Instagram JSON export `.zip` directly into the page (no unzipping required).
- **Defensive File Parsing**: Automatically locates likes, comments, saved posts, posts viewed, and videos watched even when Meta changes folder or field names — and shows a **Data Import Report** of what was and wasn't found.
- **Screen Time / Digital Wellbeing Input**: Type your real daily time spent from iOS Screen Time or Android Digital Wellbeing, with **CSV import and export**.
- **Transparent Time Estimates**: Uses your typed Screen Time whenever available; otherwise estimates hours scrolled by grouping view timestamps into sessions (default **5-minute gap**, adjustable with a slider) and always labels them **Estimate**.
- **Flexible Periods**: View habits by **Day, Week, Month, Year, All Data, or Custom Date Range**, with a clear badge showing the date range your data covers.
- **Honest Metrics**: Shows `"No data"` instead of fake zeros, and only separates **Reels vs. Posts** when the export data actually proves which is which.
- **Habit Insights**: Busiest hour of the day, busiest weekday, longest active streak, and most-liked accounts.
- **Customization (Saved Locally)**: Toggle which cards to show, set a daily time goal, switch between Light and Dark mode, and pick your accent color.
- **Privacy-Safe "Share My Receipt"**: Generates a downloadable receipt-style PNG image with **totals only** — strictly no usernames, account names, or comment text.
- **Built-in Demo Data**: Click **"Try demo data"** on first visit to explore the dashboard before requesting your own export.

---

## Screenshots

*All screenshots below use built-in Demo Data (zero personal info).*

| Onboarding & Export Guide | Habit Dashboard (Demo Data) | Privacy-Safe Shareable Receipt |
| --- | --- | --- |
| ![ReelityCheck Onboarding](docs/screenshot-onboarding.png) | ![ReelityCheck Dashboard](docs/screenshot-dashboard.png) | ![ReelityCheck Receipt](docs/screenshot-receipt.png) |

---

## How to Run Locally (Beginner-Friendly)

ReelityCheck has **zero build steps** and **zero external dependencies**.

### Option 1: Double-Click (Easiest)
1. Download or clone this folder to your computer.
2. Open the `reelitycheck` folder and **double-click `index.html`**.
3. It will open right in your browser (Chrome, Edge, Firefox, or Safari). Click **Try demo data** or drop your Instagram `.zip` file!

### Option 2: Run a Local Web Server (Optional)
If you prefer running it on `http://localhost`:
```bash
# Using Node.js (if installed):
npx serve .
```
Then open the URL printed in your terminal (usually `http://localhost:3000`).

### Run the Automated Tests (Optional)
```bash
node tests/test-suite.mjs
```

---

## How to Get Your Instagram Data (JSON Format)

1. Open the Instagram app (or instagram.com) and go to **Settings** → **Meta Account** → **Info and permissions** → **Select data**.
2. Tap **Export your information** (or **Download your information**) → **Download to device** and select your Instagram account.
3. Under **Format**, select **JSON** *(important — HTML exports will not work)*.
4. Choose your desired **Date range** (for example, *Last year* or *All time*) and submit your request.
5. Wait for Meta's email (usually a few minutes to a few hours), download the `.zip` file to your computer, and drag & drop it into ReelityCheck.

---

## Privacy Notes

- **100% Client-Side**: All ZIP extraction, JSON parsing, charts, and receipt image rendering happen locally in your browser.
- **Zero Network Requests**: ReelityCheck does not load external scripts, analytics, or fonts. You can verify this by opening your browser's DevTools → Network tab (or even disconnecting from Wi-Fi after opening the page!).
- **No Comment Text Stored**: The parser counts your comments and timestamps, and intentionally discards comment text.
- **Local Storage Only**: Only your theme/card preferences and any Screen Time numbers you type are saved in your browser's `localStorage` (you can clear them anytime).
- **Protected by `.gitignore`**: The included `.gitignore` blocks `.zip`, `.csv`, and Instagram export folders/files so you don't accidentally commit personal data to GitHub.

---

## Limitations

- **Meta Export Gaps**: Instagram sometimes omits `posts_viewed.json` or `videos_watched.json` depending on your account region, privacy settings, or export options. When a file is missing, ReelityCheck skips it cleanly and shows `"No data"`.
- **Session Estimates Are Approximate**: View timestamps only record when an item was seen, not how long you lingered on it. ReelityCheck groups views into sessions (default 5-minute gap + 30 seconds for the final item) and always marks these numbers as **Estimate**. For exact time spent, enter your phone's Screen Time or Digital Wellbeing numbers.
- **Reels vs. Posts**: Instagram exports don't always label whether a viewed item was a Reel or a regular Post. ReelityCheck only shows a Reels vs. Posts split when the URL (`/reel/` vs `/p/`) or filename (`reels_comments.json`) explicitly confirms it.
- **Very Large Media Exports**: If your Instagram export includes gigabytes of photos/videos, ReelityCheck skips non-JSON files automatically, though requesting a JSON-only or activity-only export is faster to download.

---

## Free GitHub Pages Deployment

You can host your own live copy of ReelityCheck for free on GitHub Pages in 2 minutes:

1. Create a new public repository on GitHub (for example, `reelitycheck`).
2. Upload/push the project files (`index.html`, `css/`, `js/`, `README.md`, `.gitignore`).
   - **Double-check**: Never upload your personal `.zip` or `.csv` files!
3. In your GitHub repository, click **Settings** → **Pages** (in the left sidebar).
4. Under **Build and deployment** → **Source**, choose **Deploy from a branch**.
5. Select branch **`main`** and folder **`/ (root)`**, then click **Save**.
6. Wait 1–2 minutes and refresh the page — GitHub will display your live URL:
   `https://<your-username>.github.io/reelitycheck/`

Because ReelityCheck runs 100% in the browser, anyone visiting your GitHub Pages link analyzes only their own local files — nothing is ever sent to you or to GitHub.
