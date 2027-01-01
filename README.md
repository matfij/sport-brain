# Sport Brain

Personal training hub for running + weighted calisthenics/gym: structured monthly logs, weekly planning, injury guardrails, on-the-fly session adjustments, and a static HTML analytics dashboard.

## Repo Layout
- `profile/` — Slow-changing baseline: [athlete.md](profile/athlete.md), [injuries.md](profile/injuries.md), [nutrition.md](profile/nutrition.md), [history.md](profile/history.md).
- `training/` — Hand-edited Markdown:
  - `logs/YYYY/YYYY-MM.md` — monthly logs, the single source of truth.
  - `plans/` — [macrocycle.md](training/plans/macrocycle.md) and weekly plans (`plans/weeks/YYYY-WXX.md`).
  - `templates/` — fixed-shape templates for monthly logs and weekly plans.
- `dashboard/` — Static HTML dashboard (open `dashboard/index.html` locally; deployed via GitHub Pages). `data.json` / `data.js` are generated.
- `scripts/` — Zero-dependency Node.js (ESM) parser, validator, dataset builder, and Garmin run importer.
- `data/` — Private local files (Garmin export, single-run drops, form-check videos). Gitignored.

See [AGENTS.md](AGENTS.md) for the full tree, agent rules, and workflows, and [IDEAS.md](IDEAS.md) for the backlog.

## Quickstart
```bash
npm run validate   # Validate all monthly logs against the fixed schema
npm run build      # Rebuild dashboard/data.json + dashboard/data.js
npm run import:run -- --write   # Import newest Garmin file from data/runs/ into the log
```

Then open `dashboard/index.html` directly in your browser (no dev server required).

## GitHub Pages Deployment
Deployment is automated via [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml):
1. In GitHub repo **Settings → Pages**, set **Source** to **GitHub Actions**.
2. Every push to `main` (or manual workflow run) validates logs, runs `npm run build`, and deploys `dashboard/` to GitHub Pages.
