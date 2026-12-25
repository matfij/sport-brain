# Sport Brain — Agent Operating Guide

This repository is the single source of truth for training logs, planning, injury guardrails, nutrition, and analytics.

## Core Principles
1. **Single source of truth**: Human-readable monthly Markdown logs (`logs/YYYY/YYYY-MM.md`) are the canonical record. All JSON datasets and dashboard files (`data/derived/`, `docs/data.json`, `docs/data.js`) are generated from them via `npm run build`.
2. **80/20 friction**: Never ask the user to log every macro or wear a watch 24/7. Track rough `sleep_h`, subjective `rested` (1–10), pain scores (0–10), `nutrition` as `baseline` + deltas, and `satiety` (`under | ok | full | bloated`).
3. **Safety first**: Always check `profile/injuries.md` before programming or modifying gym/calisthenics work.
   - Shoulder pain > 2/10 → stop/swap pushing movements immediately.
   - Right elbow → stick to kickbacks (safest) or monitored cable extensions; avoid skullcrushers / deep stretched extensions.
   - Lower back / scoliosis → avoid human flag on the sensitive side and asymmetric high-torque lateral spine loads.
4. **Respect schedule anchors**:
   - **Mon & Thu**: Gym/calisthenics with friends (keep these days whenever possible for the social boost).
   - **4 weekly runs** from coach Jakub (typically Tue, Wed, Fri, Sat; movable when weather/readiness demands).
5. **Language**: Keep repo files, logs, and plans in **English**. Use **Polish** only for Jakub's raw feedback, raw chat imports, or when drafting feedback messages to send to Jakub.

## Standard Workflows

### A. Logging a Day / Workout
1. Open the current month's file: `logs/YYYY/YYYY-MM.md`.
2. Prepend or update the `## YYYY-MM-DD (Day)` section at the top of the file (reverse chronological — newest first) following `templates/monthly-log.md`.
3. Run `npm run build` to validate the schema and refresh `data/derived/` and `docs/`.
4. If it was a coach running session, offer a concise 1–2 sentence Polish summary ready to paste to Jakub (matching the user's style: conditions + feel + RPE `/10`).

### B. Weekly Planning
1. Read `profile/athlete.md`, `profile/injuries.md`, `plans/macrocycle.md`, and the last 7–14 days of `logs/`.
2. Take Jakub's 4 running sessions for the week and slot them into `plans/weeks/YYYY-WXX.md` around Mon/Thu gym.
3. Minimize interference: avoid heavy lower-body fatigue right before intervals/tempo; adjust leg volume if needed.
4. Design the 2 gym/calisthenics sessions to progress current goals while respecting active deloads/injuries.

### C. On-the-Fly Session Adjustment
When the user reports current conditions (sleep, restedness, weather/snow/wind, shoulder/elbow/back pain, nutrition/satiety, time constraints):
1. **Weather/surface**: Convert pace targets to equivalent effort/RPE on snow, ice, or strong wind.
2. **Readiness/fueling**: If `rested <= 5` or `satiety: under` / low carbs, trim volume or swap intensity before grinding through.
3. **Pain**: Follow `profile/injuries.md` guardrails strictly.

## Commands
- `npm run validate` — Parse and validate all monthly logs without writing output.
- `npm run build` — Validate logs and regenerate `data/derived/workouts.json`, `docs/data.json`, and `docs/data.js`.
- `npm run import:run -- <file>` — Parse a single Garmin session (`.fit`, `.zip`, `.csv`, `.tcx`; or auto-pick latest in `data/raw/`) into a `### Run` block (pass `--write` to insert into `logs/YYYY/YYYY-MM.md` and rebuild).
