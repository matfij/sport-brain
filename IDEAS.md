# Sport Brain — Future Ideas & Backlog

Low-friction improvements to consider later (keeping the 80/20 philosophy).

## Dashboard & Analytics
- **Aerobic efficiency chart**: Plot easy-run pace vs. `avg_hr` over time to track winter base progression.
- **Full pain visibility**: Aggregate and display `back_pain` and `elbow_pain` alongside `shoulder_pain` in KPI cards, trend chart, and the log table.
- **Render `### Other` sessions**: Show rehab/mobility sessions and off-day walks logged under `### Other` in the dashboard table (with an `Other` filter).
- **Weekly intensity split**: Break down weekly running volume bars by easy/recovery vs. quality (intervals, tempo, hills) to check recovery balance.
- **Active week & guardrails card**: Bundle the current `training/plans/weeks/YYYY-WXX.md` and active `profile/injuries.md` guardrails into the top of `dashboard/index.html` as a live reference.
- **Calisthenics skill progression view (Jan 2027+)**: Group matching exercise entries chronologically (Front Lever, Back Lever Pull-up, Weighted Muscle-up, 90° HSPU, Pistol Squats) to visualize hold times, loads, and RPE trends.

## Data Ingestion & Automation
- **Garmin export history parser**: Parse `data/garmin-export/` (summarized activities, training history, sleep) into long-term HR/pace/VO2max trends for the dashboard.
- **Scaffolding commands**: `npm run new:month` / `npm run new:week` to create the next log/plan file from `training/templates/`.

## Mobile / Live Workout Cooperation
- **Gemini Gem + synced Google Doc**: Create a "Sport Brain" Gem using `AGENTS.md` instructions and auto-sync a compact compiled context packet (`profile/*` + current week plan + last 14 days of `training/logs/`) to a linked Google Doc for live voice/text coaching during workouts.
- **True two-way mobile bot (if ever needed)**: Lightweight private web app or Telegram bot using Gemini API + GitHub API to read context and commit finished workout logs directly.

## Done
- ~~Garmin run importer~~ — `scripts/import-garmin-run.mjs` / `npm run import:run`.
- ~~GitHub Actions + GitHub Pages~~ — `.github/workflows/deploy-pages.yml` publishes `dashboard/`.
- ~~Fallback gym RPE~~ — `build-data.mjs` derives session RPE from per-exercise RPEs (`rpeSource: derived`).
- ~~Parser hardening~~ — validator rejects duplicate dates, dates outside the file's month, and wrong weekday labels (error line numbers now match the file).
- ~~Repo restructure (2027-01)~~ — `logs/`, `plans/`, `templates/` → `training/`; `docs/` → `dashboard/`; `garmin-export/`, `data/raw/` → `data/` (fully gitignored); dropped duplicate `data/derived/workouts.json`.
