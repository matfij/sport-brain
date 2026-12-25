# Sport Brain — Future Ideas & Backlog

Low-friction improvements to consider later (keeping the 80/20 philosophy).

## Dashboard & Analytics
- **Aerobic efficiency chart**: Plot easy-run pace vs. `avg_hr` over time (now that `avg_hr` / `max_hr` are parsed) to track winter base progression.
- **Full pain visibility**: Aggregate and display `back_pain` and `elbow_pain` alongside `shoulder_pain` in KPI cards, trend chart, and the log table.
- **Render `### Other` sessions**: Show rehab/mobility sessions and off-day walks logged under `### Other` in the dashboard table (with an `Other` filter).
- **Fallback Gym RPE**: When a gym session logs per-exercise RPEs without a top-level `rpe`, derive a fallback session RPE for the table and trend chart.
- **Weekly intensity split**: Break down weekly running volume bars by easy/recovery vs. quality (intervals, tempo, hills) to check recovery balance.
- **Active week & guardrails card**: Bundle the current `plans/weeks/YYYY-WXX.md` and active `profile/injuries.md` guardrails into the top of `docs/index.html` as a live reference.
- **Calisthenics skill progression view (Jan 2027+)**: Group matching exercise entries chronologically (Front Lever, Back Lever Pull-up, Weighted Muscle-up, 90° HSPU, Pistol Squats) to visualize hold times, loads, and RPE trends.

## Data Ingestion & Automation
- ~~**Garmin run importer**: Add a helper script to parse recent runs from `garmin-export/` (or a dropped Garmin `.csv`/`.fit` file) into a pre-filled `### Run` markdown block (distance, duration, avg pace, `avg_hr`, `max_hr`).~~ (Done — see `scripts/import-garmin-run.mjs` / `npm run import:run`)
- **Parser hardening**: Validate against duplicate `## YYYY-MM-DD` entries and dates that don't match the file's `month: YYYY-MM`.
- **GitHub Actions + GitHub Pages**: Auto-run `npm run validate` on push and publish `docs/` so the dashboard (and current week's plan) is viewable from a phone browser.

## Mobile / Live Workout Cooperation
- **Gemini Gem + synced Google Doc**: Create a "Sport Brain" Gem using `AGENTS.md` instructions and auto-sync a compact compiled context packet (`profile/*` + current week plan + last 14 days of `logs/`) to a linked Google Doc for live voice/text coaching during workouts.
- **True two-way mobile bot (if ever needed)**: Lightweight private web app or Telegram bot using Gemini API + GitHub API to read context and commit finished workout logs directly.
