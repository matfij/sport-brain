---
name: log-run
description: >-
  Log a Garmin running session from an exported .zip/.fit/.tcx/.csv file
  (defaulting to the latest Garmin .zip in the user's Downloads folder if no
  path is specified), match it against the active weekly plan, update the
  monthly training log with check-in and run details, rebuild dashboard data,
  and provide quick coaching feedback plus next-session tips. Use whenever the
  user asks to log a run or import a Garmin run export.
---

# Log Run Skill

Import a Garmin Connect running export, merge subjective feel/check-in context
into the canonical monthly Markdown log, rebuild dashboard data, and deliver
concise coaching feedback plus actionable tips for the upcoming session.

## Workflow

### 1. Locate & Parse the Garmin Export
Use [import-garmin-run.mjs](./scripts/import-garmin-run.mjs) (exposed as
`npm run import:run`):

- **Default source (no path given)**: Scan the user's `Downloads` folder
  (`C:\Users\mateu\Downloads\` / `~/Downloads`) for the newest Garmin `.zip`
  archive containing a `.fit` file (or `.fit`/`.tcx`) using `--downloads`.
- **Specific file**: Pass the file path directly.
- **Drop-zone fallback**: Without `--downloads` or a path, the script checks
  `data/runs/`.

Examples:
```bash
# Dry-run parse of the newest Garmin export in Downloads
npm run import:run -- --downloads

# Dry-run parse of a specific file
npm run import:run -- "C:\Users\mateu\Downloads\25579358584.zip"

# Optional JSON output for inspecting laps/splits in detail
npm run import:run -- --downloads --json
```

> **Sandbox note (Windows)**: Accessing `Downloads` outside the workspace
> requires running the command with elevated filesystem access, or copying the
> export into `data/runs/` first.

### 2. Match Against Active Weekly Plan & Existing Day Entry
Before writing to the log:
1. Read the current weekly plan in `training/plans/weeks/YYYY-WXX.md` to confirm:
   - `- planned:` workout target (e.g., `12km @ 5:30/km`, `5x2km @ 4:10-4:15/km`).
   - `- type:` (`easy | hills | intervals | tempo | long | race | recovery`).
   - `- source:` (`coach` by default for Jakub's runs, or `self`).
2. Read `training/logs/YYYY/YYYY-MM.md` for the run's date (create the file from
   `training/templates/monthly-log.md` if it is a new month).

### 3. Update Monthly Log (`training/logs/YYYY/YYYY-MM.md`)
Keep entries in reverse chronological order (newest day at the top):

- **`### Check-in`**: Merge any user-reported readiness details (`sleep_h`,
  `rested`, `weather`, pain scores, nutrition/satiety, energy/hangover/soreness
  notes) into the day's `### Check-in` without overwriting existing notes on
  that date.
- **`### Run`**: Insert or update the `### Run` section with:
  - Parsed Garmin metrics (`distance_km`, `duration_min`, `avg_pace`, `avg_hr`,
    `max_hr`)
  - Matched `type`, `source`, `planned`, and user-reported `rpe` (and `surface`
    if treadmill/trail/snow/ice)
  - `- notes:` combining conditions, subjective feel, key lap splits (for
    intervals/tempo/hills), and the `Garmin summary: ...` tail from the importer.

### 4. Validate & Rebuild Dashboard
Run:
```bash
npm run build
```
Verify that `parse-logs.mjs` passes with zero errors and regenerates
`dashboard/data.json` and `dashboard/data.js`.

### 5. Quick Coaching Feedback & Next-Session Tips
After rebuilding, check `profile/injuries.md` and the upcoming session in
`training/plans/weeks/YYYY-WXX.md`, then provide:
- **Session takeaway (2–3 bullets)**: Actual vs. planned execution (pace, HR
  efficiency, load/RPE) and any readiness or injury-guardrail signals (e.g.,
  back tension, fading ankle tightness, sleep/hydration).
- **Next-session tips (2–3 bullets)**: Concrete, tailored preparation for the
  next planned run or gym session (warm-up drills, pacing/RPE adjustments,
  fueling, or guardrail reminders).
