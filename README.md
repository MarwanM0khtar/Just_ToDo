# Daily Tracker — Awrad, Habits & To-Dos

A personal, offline-friendly tracker for daily awrad (أوراد), dhikr, habits, study tasks and one-off to-dos.
Plain **HTML + CSS + vanilla JavaScript** — no build step, no dependencies. All data stays in your browser (`localStorage`).

## Features

- **Create anything**: title, optional note, free-form category (Awrad, Study/Dev, Personal, or your own), recurrence (Daily / Weekly on chosen days / One-time) and a numeric daily target.
- **Counters**: `+1`, `+10` (for targets ≥ 30), `−`, and a one-tap quick-complete / undo check button.
- **Green = done**: completed items get a green border, badge and check; everything else stays monochrome.
- **Automatic daily reset**: progress is stored per calendar day (local device date). When the day changes, recurring items start fresh while history and streaks are kept. The app also notices midnight while open, after sleep, and when you return to the tab.
- **Profile**: first-run onboarding (name + motto), then a Screen-Time-style dashboard:
  completion rate (7d / 30d / all), items accomplished, repetitions counted, current & best streak, perfect days,
  a 7-day bar chart with week-over-week change, per-category breakdown, a 12-week consistency heatmap,
  and a day-by-day activity log ("On Saturday, November 28, you completed 3 items…").
- **Light / dark theme**: follows your OS by default, with a manual toggle (saved).
- **Backup**: export / import JSON from the Profile tab.
- RTL-friendly: Arabic text in titles, notes and categories renders correctly (`dir="auto"`).

## Project structure

```
index.html   Semantic markup (views, dialogs, icon sprite)
style.css    Design tokens (:root), monochrome + green states, light/dark, responsive layout
app.js       State, scheduling, counters, stats, rendering, events (single IIFE, no modules)
README.md    This file
```

## Run locally (VS Code)

1. Open the folder in VS Code.
2. Open `index.html` directly in a browser, **or** install the *Live Server* extension and click **Go Live**.

No install or build is needed.

## Deploy to GitHub Pages

```bash
git init
git add .
git commit -m "Daily Tracker"
git branch -M main
git remote add origin https://github.com/<your-user>/<your-repo>.git
git push -u origin main
```

Then on GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**.
Your app will be live at `https://<your-user>.github.io/<your-repo>/` within a minute or two.

## How the data works

Stored under the key `dailytracker.v1` (theme under `dailytracker.theme`):

```js
{
  profile: { name, motto, createdAt },
  items:   [{ id, title, note, category, recur: 'daily'|'weekly'|'once', days: [0-6], target, createdAt, archivedAt, doneOn }],
  log:     { 'YYYY-MM-DD': { [itemId]: { c: count, t: target, n: title, g: category } } }
}
```

- A day is **perfect** when every item due that day is completed; the current streak counts consecutive perfect days (today never breaks it while still in progress). Days with nothing due are skipped.
- One-time items stay on *Today* until completed, then count on the day they were finished.
- Deleting an item that has history keeps that history (the item is just retired from today onward).

## Notes & limits

- `localStorage` is per browser and per device — use **Export** to back up or move data between devices.
- Editing an item's recurrence or weekdays applies to its whole history (stats are calculated from the current definition); past counts and targets recorded in the log are not changed.
- Clearing site data in your browser erases the app's data.
