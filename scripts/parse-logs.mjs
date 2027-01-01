import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const LOGS_DIR = path.join(ROOT_DIR, 'training', 'logs');

const VALID_SATIETY = new Set(['under', 'ok', 'full', 'bloated']);
const VALID_RUN_TYPES = new Set(['easy', 'hills', 'intervals', 'tempo', 'long', 'race', 'recovery']);
const VALID_RUN_SOURCES = new Set(['coach', 'self']);
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const NUMERIC_FIELDS = {
  checkin: new Set(['sleep_h', 'rested', 'weight_kg', 'shoulder_pain', 'elbow_pain', 'back_pain']),
  run: new Set(['distance_km', 'duration_min', 'rpe', 'avg_hr', 'max_hr']),
  gym: new Set(['duration_min', 'rpe']),
  other: new Set(['duration_min', 'rpe']),
};

function getIsoWeek(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt - yearStart) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function stripQuotes(val) {
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { meta: {}, body: content };
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const val = stripQuotes(line.slice(idx + 1));
    if (key) meta[key] = val;
  }
  return { meta, body: content.slice(match[0].length) };
}

function parseExerciseLine(raw) {
  const parts = raw.split('|').map((s) => s.trim());
  const exercise = { name: parts[0] || '', sets: parts[1] || '', rpe: null };
  for (const extra of parts.slice(2)) {
    const m = extra.match(/^rpe\s*:\s*([0-9.]+)$/i);
    if (m) exercise.rpe = Number(m[1]);
  }
  return exercise;
}

export function parseMonthlyFile(filePath) {
  const relPath = path.relative(ROOT_DIR, filePath);
  const raw = fs.readFileSync(filePath, 'utf8');
  const { meta, body } = parseFrontmatter(raw);
  const lineOffset = raw.slice(0, raw.length - body.length).split(/\r?\n/).length - 1;
  const errors = [];
  const days = [];

  if (!meta.month || !/^\d{4}-\d{2}$/.test(meta.month)) {
    errors.push(`${relPath}: frontmatter missing valid 'month: YYYY-MM'`);
  }

  const lines = body.split(/\r?\n/);
  let currentDay = null;
  let currentSection = null; // { kind: 'checkin'|'run'|'gym'|'other', data: {} }
  let inExercises = false;
  let inHtmlComment = false;
  const seenDates = new Map();

  const commitSection = () => {
    if (!currentDay || !currentSection) return;
    if (currentSection.kind === 'checkin') {
      currentDay.checkin = { ...currentDay.checkin, ...currentSection.data };
    } else if (currentSection.kind === 'run') {
      if (
        typeof currentSection.data.avg_hr === 'number' &&
        typeof currentSection.data.max_hr === 'number' &&
        currentSection.data.max_hr < currentSection.data.avg_hr
      ) {
        errors.push(
          `${relPath} (${currentDay.date}): max_hr (${currentSection.data.max_hr}) cannot be lower than avg_hr (${currentSection.data.avg_hr})`
        );
      }
      currentDay.runs.push(currentSection.data);
    } else if (currentSection.kind === 'gym') {
      currentDay.gyms.push(currentSection.data);
    } else if (currentSection.kind === 'other') {
      currentDay.others.push(currentSection.data);
    }
    currentSection = null;
    inExercises = false;
  };

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1 + lineOffset;
    const line = lines[i];

    if (line.trim().startsWith('<!--')) inHtmlComment = true;
    if (inHtmlComment) {
      if (line.includes('-->')) inHtmlComment = false;
      continue;
    }

    const dayMatch = line.match(/^##\s+(\d{4}-\d{2}-\d{2})\s*(?:\(([^)]+)\))?\s*$/);
    if (dayMatch) {
      commitSection();
      const date = dayMatch[1];
      const weekday = dayMatch[2] ? dayMatch[2].trim() : '';
      if (Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
        errors.push(`${relPath}:${lineNo}: invalid date '${date}'`);
      } else {
        if (meta.month && date.slice(0, 7) !== meta.month) {
          errors.push(`${relPath}:${lineNo}: ${date} does not belong to month ${meta.month}`);
        }
        const expected = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
        if (weekday && weekday.slice(0, 3).toLowerCase() !== expected.toLowerCase()) {
          errors.push(`${relPath}:${lineNo}: ${date} is a ${expected}, not '${weekday}'`);
        }
      }
      if (seenDates.has(date)) {
        errors.push(`${relPath}:${lineNo}: duplicate day section for ${date} (first at line ${seenDates.get(date)})`);
      }
      seenDates.set(date, lineNo);
      currentDay = {
        date,
        weekday,
        week: getIsoWeek(date),
        month: date.slice(0, 7),
        phase: meta.phase || '',
        checkin: {},
        runs: [],
        gyms: [],
        others: [],
      };
      days.push(currentDay);
      continue;
    }

    const secMatch = line.match(/^###\s+(.+?)\s*$/);
    if (secMatch && currentDay) {
      commitSection();
      const label = secMatch[1].toLowerCase();
      if (label.startsWith('check-in') || label.startsWith('checkin')) {
        currentSection = { kind: 'checkin', data: {} };
      } else if (label.startsWith('run')) {
        currentSection = { kind: 'run', data: {} };
      } else if (label.startsWith('gym')) {
        currentSection = { kind: 'gym', data: { exercises: [] } };
      } else if (label.startsWith('other')) {
        currentSection = { kind: 'other', data: {} };
      } else {
        errors.push(`${relPath}:${lineNo}: unknown subsection '### ${secMatch[1]}'`);
      }
      continue;
    }

    if (!currentSection) continue;

    // Nested exercise line under "- exercises:"
    if (inExercises && /^\s{2,}-\s+/.test(line)) {
      const exText = line.replace(/^\s+-\s+/, '').trim();
      if (exText) {
        currentSection.data.exercises.push(parseExerciseLine(exText));
      }
      continue;
    }

    const kvMatch = line.match(/^-\s+([a-zA-Z0-9_]+)\s*:\s*(.*)$/);
    if (kvMatch) {
      inExercises = false;
      const key = kvMatch[1].trim();
      const rawVal = kvMatch[2].trim();

      if (currentSection.kind === 'gym' && key === 'exercises') {
        inExercises = true;
        continue;
      }

      if (rawVal === '') continue;

      let value = stripQuotes(rawVal);
      if (NUMERIC_FIELDS[currentSection.kind]?.has(key)) {
        const num = Number(value);
        if (Number.isNaN(num)) {
          errors.push(`${relPath}:${lineNo}: field '${key}' expected number, got '${value}'`);
          continue;
        }
        value = num;
      }

      // Range & enum validation
      if (key === 'rested' && (value < 1 || value > 10)) {
        errors.push(`${relPath}:${lineNo}: rested must be 1–10 (got ${value})`);
      }
      if ((key === 'shoulder_pain' || key === 'elbow_pain' || key === 'back_pain') && (value < 0 || value > 10)) {
        errors.push(`${relPath}:${lineNo}: ${key} must be 0–10 (got ${value})`);
      }
      if (key === 'rpe' && (value < 1 || value > 10)) {
        errors.push(`${relPath}:${lineNo}: rpe must be 1–10 (got ${value})`);
      }
      if (key === 'satiety' && !VALID_SATIETY.has(value)) {
        errors.push(`${relPath}:${lineNo}: satiety must be one of ${[...VALID_SATIETY].join(', ')} (got '${value}')`);
      }
      if (currentSection.kind === 'run' && key === 'type' && !VALID_RUN_TYPES.has(value)) {
        errors.push(`${relPath}:${lineNo}: run type must be one of ${[...VALID_RUN_TYPES].join(', ')} (got '${value}')`);
      }
      if (currentSection.kind === 'run' && (key === 'avg_hr' || key === 'max_hr') && (value < 30 || value > 240)) {
        errors.push(`${relPath}:${lineNo}: ${key} must be 30–240 bpm (got ${value})`);
      }
      if (currentSection.kind === 'run' && key === 'source' && !VALID_RUN_SOURCES.has(value)) {
        errors.push(`${relPath}:${lineNo}: run source must be one of ${[...VALID_RUN_SOURCES].join(', ')} (got '${value}')`);
      }

      currentSection.data[key] = value;
    }
  }

  commitSection();
  return { meta, days, errors };
}

function findLogFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findLogFiles(full));
    } else if (/^\d{4}-\d{2}\.md$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results.sort();
}

export function loadAllLogs() {
  const files = findLogFiles(LOGS_DIR);
  const months = [];
  const allDays = [];
  const allErrors = [];

  for (const file of files) {
    const { meta, days, errors } = parseMonthlyFile(file);
    months.push({ ...meta, file: path.relative(ROOT_DIR, file).replaceAll('\\', '/'), dayCount: days.length });
    allDays.push(...days);
    allErrors.push(...errors);
  }

  allDays.sort((a, b) => a.date.localeCompare(b.date));
  return { months, days: allDays, errors: allErrors };
}

// CLI execution for `npm run validate`
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const { months, days, errors } = loadAllLogs();
  if (errors.length > 0) {
    console.error(`Validation failed with ${errors.length} error(s):`);
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }
  const runCount = days.reduce((acc, d) => acc + d.runs.length, 0);
  const gymCount = days.reduce((acc, d) => acc + d.gyms.length, 0);
  console.log(`Validation passed: ${months.length} month file(s), ${days.length} day(s), ${runCount} run(s), ${gymCount} gym session(s).`);
}
