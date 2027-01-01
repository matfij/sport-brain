---
name: form-check
description: >-
  Locate workout videos (defaulting to the user's Downloads folder if no path is
  specified), compress heavy raw footage locally with ffmpeg, analyze exercise
  form against injury guardrails, recommend targeted supporting exercises, and
  advise whether to keep compressed clips gitignored in the repo for future
  progression tracking. Use whenever the user asks to review, check, or analyze
  exercise form from video.
---

# Exercise Form Analysis Skill

Analyze workout videos for technique, range of motion, sticking points, and
injury-guardrail compliance without bloating context or git history.

## Workflow

### 1. Locate & Compress the Video(s)
Raw phone footage is typically 40–200+ MB. Always compress locally first using
[compress-video.mjs](./scripts/compress-video.mjs) (also exposed as
`npm run compress:video`).

- **Default source**: User's `Downloads` folder (`--latest <N>` picks the N most
  recent `.mp4`/`.mov`/`.mkv`/`.webm`/`.m4v` files).
- **Specific file(s)**: Pass one or more paths directly.
- **Default output**: `data/videos/YYYY-MM/` (gitignored). Pass `--temp` to
  output to a temporary folder instead if the user does not want to keep the
  clip.

Examples:
```bash
# Compress the 2 most recent videos from Downloads
node .agents/skills/form-check/scripts/compress-video.mjs --latest 2

# Compress a specific file with a descriptive label
node .agents/skills/form-check/scripts/compress-video.mjs "C:\Users\mateu\Downloads\5199.mp4" --prefix 2026-12-31_chinup-70kg
```

> **Sandbox note (Windows)**: Accessing `Downloads` outside the workspace
> requires running the command with elevated filesystem access, or copying the
> raw clip into `data/videos/` first.

### 2. Inspect Context & Guardrails
Before giving feedback, read:
- `profile/injuries.md` — check active/historical guardrails (shoulder, right
  elbow, lower back / scoliosis, right ankle).
- `profile/athlete.md` — check current goals (Front Lever, Back Lever pull-up,
  Weighted Muscle-ups, 90° HSPU, Pistol Squats) and PRs.

### 3. Watch & Analyze the Compressed Video(s)
Open each compressed `.mp4` with `read_file` and evaluate:
1. **What's working well** — bar path, control, lockout/top hold, bracing,
   tempo, strength reserves.
2. **Form & guardrail flags** — joint alignment, shoulder elevation/impingement
   risk, lumbar flexion/extension, knee/ankle tracking, symmetry, sticking
   points, or compensation patterns.
3. **Actionable cues (1–3 max)** — concise, concrete cues to apply next session.
4. **Supporting exercises** — 2–4 targeted drills addressing the observed
   bottleneck (e.g., ankle dorsiflexion / hip-flexor compression drills for
   pistol squats; scapular control / rotator cuff prehab for pushing; isometric
   holds / partial ROM work for sticking points), strictly filtered through
   `profile/injuries.md`.

### 4. Repo Storage Recommendation
Always give a clear, context-aware recommendation on whether to keep the
compressed clip locally in `data/videos/YYYY-MM/` (gitignored) or delete it:
- **Keep (gitignored in `data/videos/YYYY-MM/`)** when the clip is a **PR**,
  **technique baseline** (e.g., pistol squat depth, lever body line), or
  **rehab/form-check benchmark** worth comparing 1–3 months later.
  - *Why gitignored*: Compressed clips are small (~1–4 MB), stay private, and
    never bloat git history — but note they are **local-only** (not backed up by
    `git push`).
  - Rename kept clips clearly (e.g., `2026-12-31_weighted-chinup-70kg-pr.mp4`)
    so they are easy to reference from `training/logs/YYYY/YYYY-MM.md`.
- **Delete after review** when it's a routine one-off set with no future
  comparison value, or if the user already archives clips elsewhere (e.g.,
  Google Photos / iCloud).
- **Never commit raw or compressed videos to git.**
