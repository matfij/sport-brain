import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../../../..');
const LOGS_DIR = path.join(ROOT_DIR, 'training', 'logs');
const RAW_DIR = path.join(ROOT_DIR, 'data', 'runs');
const DOWNLOADS_DIR = path.join(os.homedir(), 'Downloads');

const FIT_EPOCH_MS = Date.UTC(1989, 11, 31, 0, 0, 0);
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const VALID_RUN_TYPES = new Set(['easy', 'hills', 'intervals', 'tempo', 'long', 'race', 'recovery']);
const VALID_RUN_SOURCES = new Set(['coach', 'self']);
const SUPPORTED_EXTS = new Set(['.fit', '.zip', '.csv', '.tcx']);

const FIT_SUB_SPORTS = {
  1: 'treadmill',
  3: 'trail',
  4: 'track',
  5: 'indoor',
  45: 'virtual',
};

const FIT_INTENSITIES = {
  0: 'active',
  1: 'rest',
  2: 'warmup',
  3: 'cooldown',
  4: 'recovery',
  5: 'interval',
};

function printHelp() {
  console.log(`Sport Brain — Single-Session Garmin Run Importer

Usage:
  npm run import:run -- <file> [options]
  npm run import:run -- --downloads [options]  (auto-picks newest Garmin .zip/.fit in ~/Downloads)
  npm run import:run -- [options]              (auto-picks newest file in data/runs/)

Supported files:
  .fit   Garmin FIT activity file
  .zip   Garmin Connect "Export File" archive (contains .fit)
  .csv   Garmin Connect "Export Splits to CSV" (EN/PL) or Activities CSV
  .tcx   Garmin Connect "Export to TCX" XML

Options:
  --downloads             Pick newest Garmin .zip (containing .fit) or .fit/.tcx in ~/Downloads
  --dir <path>            Pick newest Garmin file from a specific directory
  --write                 Insert/update the run in training/logs/YYYY/YYYY-MM.md and run build
  --force                 Overwrite existing ### Run on that date (with --write)
  --date YYYY-MM-DD       Override date (useful for Splits CSV which omits date)
  --type <type>           easy | hills | intervals | tempo | long | race | recovery
  --source <src>          coach (default) | self
  --rpe <1-10>            Session RPE
  --planned "<text>"      Planned workout description
  --surface "<text>"      Surface (auto-set to "treadmill" for treadmill FIT files)
  --json                  Output parsed metrics as JSON
  -h, --help              Show this help
`);
}

function parseArgs(argv) {
  const opts = {
    file: null,
    downloads: false,
    dir: null,
    write: false,
    force: false,
    json: false,
    help: false,
    date: null,
    type: null,
    source: 'coach',
    rpe: null,
    planned: null,
    surface: null,
  };

  for (let i = 0; i < argv.length; i++) {
    let arg = argv[i];
    let inlineVal = null;
    if (arg.startsWith('--') && arg.includes('=')) {
      const eq = arg.indexOf('=');
      inlineVal = arg.slice(eq + 1);
      arg = arg.slice(0, eq);
    }
    const nextVal = () => (inlineVal !== null ? inlineVal : argv[++i]);

    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '--downloads') {
      opts.downloads = true;
    } else if (arg === '--dir') {
      opts.dir = nextVal();
    } else if (arg === '--write') {
      opts.write = true;
    } else if (arg === '--force') {
      opts.force = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--date') {
      opts.date = nextVal();
    } else if (arg === '--type') {
      opts.type = nextVal();
    } else if (arg === '--source') {
      opts.source = nextVal();
    } else if (arg === '--rpe') {
      opts.rpe = Number(nextVal());
    } else if (arg === '--planned') {
      opts.planned = nextVal();
    } else if (arg === '--surface') {
      opts.surface = nextVal();
    } else if (!arg.startsWith('-') && !opts.file) {
      opts.file = arg;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (opts.type && !VALID_RUN_TYPES.has(opts.type)) {
    throw new Error(`Invalid --type '${opts.type}'. Expected one of: ${[...VALID_RUN_TYPES].join(', ')}`);
  }
  if (!VALID_RUN_SOURCES.has(opts.source)) {
    throw new Error(`Invalid --source '${opts.source}'. Expected: coach or self`);
  }
  if (opts.rpe !== null && (Number.isNaN(opts.rpe) || opts.rpe < 1 || opts.rpe > 10)) {
    throw new Error(`Invalid --rpe '${opts.rpe}'. Expected a number between 1 and 10.`);
  }
  if (opts.date && !/^\d{4}-\d{2}-\d{2}$/.test(opts.date)) {
    throw new Error(`Invalid --date '${opts.date}'. Expected YYYY-MM-DD.`);
  }

  return opts;
}

function zipContainsFit(filePath) {
  try {
    const buf = fs.readFileSync(filePath);
    let eocdOffset = -1;
    const minOffset = Math.max(0, buf.length - 65557);
    for (let i = buf.length - 22; i >= minOffset; i--) {
      if (buf.readUInt32LE(i) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) return false;
    const totalEntries = buf.readUInt16LE(eocdOffset + 10);
    let pos = buf.readUInt32LE(eocdOffset + 16);
    for (let i = 0; i < totalEntries; i++) {
      if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) break;
      const nameLen = buf.readUInt16LE(pos + 28);
      const extraLen = buf.readUInt16LE(pos + 30);
      const commentLen = buf.readUInt16LE(pos + 32);
      const name = buf.toString('utf8', pos + 46, pos + 46 + nameLen);
      if (name.toLowerCase().endsWith('.fit')) return true;
      pos += 46 + nameLen + extraLen + commentLen;
    }
    return false;
  } catch {
    return false;
  }
}

function findLatestRawFile(searchDir = RAW_DIR, { strictGarmin = false } = {}) {
  if (!fs.existsSync(searchDir)) return null;
  const allowedExts = strictGarmin ? new Set(['.zip', '.fit', '.tcx']) : SUPPORTED_EXTS;
  const candidates = fs
    .readdirSync(searchDir, { withFileTypes: true })
    .filter((e) => e.isFile() && allowedExts.has(path.extname(e.name).toLowerCase()))
    .map((e) => {
      const fullPath = path.join(searchDir, e.name);
      const stat = fs.statSync(fullPath);
      return { fullPath, ext: path.extname(e.name).toLowerCase(), mtimeMs: stat.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  if (!strictGarmin) {
    return candidates[0]?.fullPath ?? null;
  }

  for (const c of candidates) {
    if (c.ext === '.zip') {
      if (zipContainsFit(c.fullPath)) return c.fullPath;
    } else {
      return c.fullPath;
    }
  }
  return null;
}

// ============================================================================
// Formatting helpers
// ============================================================================

function formatPace(secondsPerKm) {
  if (!secondsPerKm || !Number.isFinite(secondsPerKm) || secondsPerKm <= 0) return null;
  const rounded = Math.round(secondsPerKm);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatHms(totalSeconds) {
  if (!totalSeconds || !Number.isFinite(totalSeconds) || totalSeconds <= 0) return null;
  const s = Math.round(totalSeconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }
  return `${m}:${String(sec).padStart(2, '0')}`;
}

function formatDateLocal(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDateUtc(dateObj) {
  const y = dateObj.getUTCFullYear();
  const m = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getWeekday(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

function round2(val) {
  return Math.round(val * 100) / 100;
}

function round1(val) {
  return Math.round(val * 10) / 10;
}

// ============================================================================
// Zero-dependency ZIP reader (for Garmin Connect "Export File" .zip -> .fit)
// ============================================================================

function extractFitFromZip(zipBuffer) {
  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuffer.length - 65557);
  for (let i = zipBuffer.length - 22; i >= minOffset; i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP archive: End of Central Directory not found.');
  }

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  let pos = cdOffset;
  const fitEntries = [];
  for (let i = 0; i < totalEntries; i++) {
    if (zipBuffer.readUInt32LE(pos) !== 0x02014b50) break;
    const method = zipBuffer.readUInt16LE(pos + 10);
    const compressedSize = zipBuffer.readUInt32LE(pos + 20);
    const nameLen = zipBuffer.readUInt16LE(pos + 28);
    const extraLen = zipBuffer.readUInt16LE(pos + 30);
    const commentLen = zipBuffer.readUInt16LE(pos + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(pos + 42);
    const name = zipBuffer.toString('utf8', pos + 46, pos + 46 + nameLen);

    if (name.toLowerCase().endsWith('.fit')) {
      fitEntries.push({ name, method, compressedSize, localHeaderOffset });
    }
    pos += 46 + nameLen + extraLen + commentLen;
  }

  if (fitEntries.length === 0) {
    throw new Error('No .fit file found inside ZIP archive.');
  }

  // Prefer *_ACTIVITY.fit if multiple .fit files exist
  const chosen =
    fitEntries.find((e) => /activity\.fit$/i.test(e.name)) || fitEntries[0];

  const lh = chosen.localHeaderOffset;
  if (zipBuffer.readUInt32LE(lh) !== 0x04034b50) {
    throw new Error(`Invalid ZIP local header for ${chosen.name}`);
  }
  const lhNameLen = zipBuffer.readUInt16LE(lh + 26);
  const lhExtraLen = zipBuffer.readUInt16LE(lh + 28);
  const dataStart = lh + 30 + lhNameLen + lhExtraLen;
  const compressed = zipBuffer.subarray(dataStart, dataStart + chosen.compressedSize);

  let data;
  if (chosen.method === 0) {
    data = Buffer.from(compressed);
  } else if (chosen.method === 8) {
    data = zlib.inflateRawSync(compressed);
  } else {
    throw new Error(`Unsupported ZIP compression method ${chosen.method} for ${chosen.name}`);
  }

  return { name: chosen.name, buffer: data };
}

// ============================================================================
// Zero-dependency Garmin FIT binary parser
// ============================================================================

function readFitFieldValue(buf, offset, size, baseType, isBigEndian) {
  const baseNum = baseType & 0x1f;
  const readU16 = (o) => (isBigEndian ? buf.readUInt16BE(o) : buf.readUInt16LE(o));
  const readI16 = (o) => (isBigEndian ? buf.readInt16BE(o) : buf.readInt16LE(o));
  const readU32 = (o) => (isBigEndian ? buf.readUInt32BE(o) : buf.readUInt32LE(o));
  const readI32 = (o) => (isBigEndian ? buf.readInt32BE(o) : buf.readInt32LE(o));
  const readF32 = (o) => (isBigEndian ? buf.readFloatBE(o) : buf.readFloatLE(o));

  if (baseNum === 7) {
    // string
    const raw = buf.toString('utf8', offset, offset + size);
    const nullIdx = raw.indexOf('\0');
    return nullIdx >= 0 ? raw.slice(0, nullIdx) : raw;
  }

  // Only decode scalar values for the fields we care about
  let val = null;
  let invalid = null;

  switch (baseNum) {
    case 0: // enum
    case 2: // uint8
    case 10: // uint8z
      if (size !== 1) return null;
      val = buf.readUInt8(offset);
      invalid = baseNum === 10 ? 0x00 : 0xff;
      break;
    case 1: // sint8
      if (size !== 1) return null;
      val = buf.readInt8(offset);
      invalid = 0x7f;
      break;
    case 3: // sint16
      if (size !== 2) return null;
      val = readI16(offset);
      invalid = 0x7fff;
      break;
    case 4: // uint16
    case 11: // uint16z
      if (size !== 2) return null;
      val = readU16(offset);
      invalid = baseNum === 11 ? 0x0000 : 0xffff;
      break;
    case 5: // sint32
      if (size !== 4) return null;
      val = readI32(offset);
      invalid = 0x7fffffff;
      break;
    case 6: // uint32
    case 12: // uint32z
      if (size !== 4) return null;
      val = readU32(offset);
      invalid = baseNum === 12 ? 0x00000000 : 0xffffffff;
      break;
    case 8: // float32
      if (size !== 4) return null;
      val = readF32(offset);
      if (!Number.isFinite(val)) return null;
      return val;
    default:
      return null;
  }

  return val === invalid ? null : val;
}

function parseFitBuffer(buf) {
  if (buf.length < 14) {
    throw new Error('FIT file is too short.');
  }
  const headerSize = buf.readUInt8(0);
  const sig = buf.toString('ascii', 8, 12);
  if (sig !== '.FIT') {
    throw new Error(`Invalid FIT signature '${sig}' (expected '.FIT').`);
  }
  const dataSize = buf.readUInt32LE(4);
  const dataEnd = Math.min(buf.length, headerSize + dataSize);

  const defs = new Map();
  const sessions = [];
  const laps = [];
  const activities = [];
  let pos = headerSize;

  while (pos < dataEnd) {
    const header = buf.readUInt8(pos++);

    if ((header & 0x80) !== 0) {
      // Compressed timestamp data message
      const localNum = (header >> 5) & 0x03;
      const def = defs.get(localNum);
      if (!def) break;
      const msg = {};
      for (const f of def.fields) {
        if (pos + f.size > dataEnd) break;
        if (def.globalNum === 18 || def.globalNum === 19 || def.globalNum === 34) {
          const val = readFitFieldValue(buf, pos, f.size, f.baseType, def.isBigEndian);
          if (val !== null) msg[f.num] = val;
        }
        pos += f.size;
      }
      pos += def.devByteSize;
      if (def.globalNum === 18) sessions.push(msg);
      else if (def.globalNum === 19) laps.push(msg);
      else if (def.globalNum === 34) activities.push(msg);
      continue;
    }

    const isDefinition = (header & 0x40) !== 0;
    const hasDevData = (header & 0x20) !== 0;
    const localNum = header & 0x0f;

    if (isDefinition) {
      if (pos + 5 > dataEnd) break;
      pos += 1; // reserved
      const arch = buf.readUInt8(pos++);
      const isBigEndian = arch === 1;
      const globalNum = isBigEndian ? buf.readUInt16BE(pos) : buf.readUInt16LE(pos);
      pos += 2;
      const fieldCount = buf.readUInt8(pos++);

      const fields = [];
      for (let i = 0; i < fieldCount; i++) {
        if (pos + 3 > dataEnd) break;
        const num = buf.readUInt8(pos++);
        const size = buf.readUInt8(pos++);
        const baseType = buf.readUInt8(pos++);
        fields.push({ num, size, baseType });
      }

      let devByteSize = 0;
      if (hasDevData && pos < dataEnd) {
        const devCount = buf.readUInt8(pos++);
        for (let i = 0; i < devCount; i++) {
          if (pos + 3 > dataEnd) break;
          pos += 1; // field num
          devByteSize += buf.readUInt8(pos++); // size
          pos += 1; // dev data index
        }
      }

      defs.set(localNum, { globalNum, isBigEndian, fields, devByteSize });
    } else {
      const def = defs.get(localNum);
      if (!def) break;
      const capture = def.globalNum === 18 || def.globalNum === 19 || def.globalNum === 34;
      const msg = capture ? {} : null;

      for (const f of def.fields) {
        if (pos + f.size > dataEnd) break;
        if (capture) {
          const val = readFitFieldValue(buf, pos, f.size, f.baseType, def.isBigEndian);
          if (val !== null) msg[f.num] = val;
        }
        pos += f.size;
      }
      pos += def.devByteSize;

      if (def.globalNum === 18) sessions.push(msg);
      else if (def.globalNum === 19) laps.push(msg);
      else if (def.globalNum === 34) activities.push(msg);
    }
  }

  if (sessions.length === 0) {
    throw new Error('No session record found in FIT file (is this a valid activity .fit?).');
  }

  // Prefer running session (sport === 1) if multi-sport, else last/only session
  const session = sessions.find((s) => s[5] === 1) || sessions[sessions.length - 1];
  const activity = activities[activities.length - 1] || null;

  // Determine local timezone offset from activity.local_timestamp - activity.timestamp
  let tzOffsetSec = null;
  if (activity && typeof activity[5] === 'number' && typeof activity[253] === 'number') {
    const diff = activity[5] - activity[253];
    if (Math.abs(diff) <= 14 * 3600) {
      tzOffsetSec = diff;
    }
  }

  let dateStr = null;
  const startFitSec = session[2] ?? session[253];
  if (typeof startFitSec === 'number') {
    const startUtcMs = FIT_EPOCH_MS + startFitSec * 1000;
    if (tzOffsetSec !== null) {
      dateStr = formatDateUtc(new Date(startUtcMs + tzOffsetSec * 1000));
    } else {
      dateStr = formatDateLocal(new Date(startUtcMs));
    }
  }

  const timerSec = typeof session[8] === 'number' ? session[8] / 1000 : null;
  const elapsedSec = typeof session[7] === 'number' ? session[7] / 1000 : null;
  const durationSec = timerSec ?? elapsedSec;
  const distanceKm = typeof session[9] === 'number' ? session[9] / 100000 : null;

  let avgPaceSec = null;
  const enhancedSpeed = typeof session[124] === 'number' ? session[124] / 1000 : null;
  const legacySpeed = typeof session[14] === 'number' ? session[14] / 1000 : null;
  const avgSpeedMs = enhancedSpeed || legacySpeed;
  if (distanceKm && durationSec && distanceKm > 0) {
    avgPaceSec = durationSec / distanceKm;
  } else if (avgSpeedMs && avgSpeedMs > 0) {
    avgPaceSec = 1000 / avgSpeedMs;
  }

  const subSportCode = session[6];
  const subSport = FIT_SUB_SPORTS[subSportCode] || null;
  const calories = typeof session[11] === 'number' ? session[11] : null;
  const avgHr = typeof session[16] === 'number' ? session[16] : null;
  const maxHr = typeof session[17] === 'number' ? session[17] : null;
  const avgCadence = typeof session[18] === 'number' ? session[18] * 2 : null;
  const totalAscent = typeof session[22] === 'number' ? session[22] : null;
  const aerobicTe = typeof session[24] === 'number' ? round1(session[24] / 10) : null;
  const anaerobicTe = typeof session[137] === 'number' ? round1(session[137] / 10) : null;
  const exerciseLoad =
    typeof session[168] === 'number' && session[168] > 0
      ? Math.round(session[168] / 65536)
      : null;

  const parsedLaps = laps
    .map((lap, idx) => {
      const lTime = typeof lap[8] === 'number' ? lap[8] / 1000 : null;
      const lDistKm = typeof lap[9] === 'number' ? lap[9] / 100000 : null;
      const lSpeed =
        (typeof lap[110] === 'number' ? lap[110] / 1000 : null) ||
        (typeof lap[13] === 'number' ? lap[13] / 1000 : null);
      const lPaceSec =
        lDistKm && lTime && lDistKm > 0.02
          ? lTime / lDistKm
          : lSpeed && lSpeed > 0
            ? 1000 / lSpeed
            : null;
      return {
        index: idx + 1,
        intensity: FIT_INTENSITIES[lap[23]] || 'active',
        distanceKm: lDistKm !== null ? round2(lDistKm) : null,
        durationSec: lTime !== null ? round1(lTime) : null,
        avgPace: formatPace(lPaceSec),
        avgHr: typeof lap[15] === 'number' ? lap[15] : null,
        maxHr: typeof lap[16] === 'number' ? lap[16] : null,
      };
    })
    .filter((l) => (l.durationSec ?? 0) > 0 || (l.distanceKm ?? 0) > 0);

  return {
    format: 'fit',
    date: dateStr,
    sport: session[5] === 1 ? 'running' : `sport_${session[5] ?? 'unknown'}`,
    subSport,
    distanceKm: distanceKm !== null ? round2(distanceKm) : null,
    durationSec,
    durationMin: durationSec !== null ? Math.round(durationSec / 60) : null,
    avgPace: formatPace(avgPaceSec),
    avgHr,
    maxHr,
    calories,
    aerobicTe,
    anaerobicTe,
    exerciseLoad,
    avgCadence,
    totalAscent,
    laps: parsedLaps,
  };
}

// ============================================================================
// CSV parser (Garmin Connect Splits CSV & Activities CSV, EN + PL headers)
// ============================================================================

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const clean = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell !== '')) rows.push(row);
  }
  return rows;
}

function parseDurationToSeconds(str) {
  if (!str || str === '--') return null;
  const clean = str.trim().replace(',', '.');
  const parts = clean.split(':').map(Number);
  if (parts.some((n) => Number.isNaN(n))) return null;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return null;
}

function parseNum(str) {
  if (!str || str === '--') return null;
  const normalized = str.replace(/\s+/g, '').replace(',', '.');
  const m = normalized.match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

function findCol(headers, patterns) {
  for (let i = 0; i < headers.length; i++) {
    const h = headers[i].toLowerCase();
    if (patterns.some((p) => p.test(h))) return i;
  }
  return -1;
}

function parseCsvFile(content, filePath, dateOverride) {
  const rows = parseCsvRows(content);
  if (rows.length < 2) {
    throw new Error('CSV file has fewer than 2 rows.');
  }
  const headers = rows[0];
  const dataRows = rows.slice(1);

  const lapCol = findCol(headers, [/^laps?$/, /^okrążeni/, /^split/]);
  const actTypeCol = findCol(headers, [/activity type/, /typ aktywności/]);

  const timeCol = findCol(headers, [/^time$/, /^czas$/, /moving time/]);
  const distCol = findCol(headers, [/^distance/, /^dystans/]);
  const paceCol = findCol(headers, [/avg pace/, /średnie tempo/]);
  const avgHrCol = findCol(headers, [/avg hr/, /średnie tętno/]);
  const maxHrCol = findCol(headers, [/max hr/, /maksymalne tętno/]);
  const calCol = findCol(headers, [/calories/, /kalorie/]);
  const teCol = findCol(headers, [/aerobic te/, /aerobowy/]);
  const ascentCol = findCol(headers, [/total ascent/, /całkowity wznios/, /elev gain/]);
  const dateCol = findCol(headers, [/^date$/, /^data$/]);

  // Case 1: Garmin Splits CSV (has Laps/Okrążenia column)
  if (lapCol !== -1) {
    const summaryRow = dataRows.find((r) => /^(summary|podsumowanie|total)$/i.test(r[lapCol] || ''));
    const lapRows = dataRows.filter((r) => r !== summaryRow);

    const parsedLaps = lapRows.map((r, idx) => {
      const lTime = timeCol !== -1 ? parseDurationToSeconds(r[timeCol]) : null;
      const lDist = distCol !== -1 ? parseNum(r[distCol]) : null;
      const lPaceSec =
        paceCol !== -1
          ? parseDurationToSeconds(r[paceCol])
          : lDist && lTime
            ? lTime / lDist
            : null;
      return {
        index: idx + 1,
        intensity: 'active',
        distanceKm: lDist !== null ? round2(lDist) : null,
        durationSec: lTime !== null ? round1(lTime) : null,
        avgPace: formatPace(lPaceSec),
        avgHr: avgHrCol !== -1 ? parseNum(r[avgHrCol]) : null,
        maxHr: maxHrCol !== -1 ? parseNum(r[maxHrCol]) : null,
      };
    });

    let distanceKm = summaryRow && distCol !== -1 ? parseNum(summaryRow[distCol]) : null;
    let durationSec = summaryRow && timeCol !== -1 ? parseDurationToSeconds(summaryRow[timeCol]) : null;
    let avgHr = summaryRow && avgHrCol !== -1 ? parseNum(summaryRow[avgHrCol]) : null;
    let maxHr = summaryRow && maxHrCol !== -1 ? parseNum(summaryRow[maxHrCol]) : null;
    let calories = summaryRow && calCol !== -1 ? parseNum(summaryRow[calCol]) : null;
    let totalAscent = summaryRow && ascentCol !== -1 ? parseNum(summaryRow[ascentCol]) : null;

    if (distanceKm === null) {
      const sum = parsedLaps.reduce((a, l) => a + (l.distanceKm || 0), 0);
      if (sum > 0) distanceKm = round2(sum);
    }
    if (durationSec === null) {
      const sum = parsedLaps.reduce((a, l) => a + (l.durationSec || 0), 0);
      if (sum > 0) durationSec = round1(sum);
    }

    const paceSec =
      summaryRow && paceCol !== -1
        ? parseDurationToSeconds(summaryRow[paceCol])
        : distanceKm && durationSec
          ? durationSec / distanceKm
          : null;

    // Try extracting YYYY-MM-DD from filename if present
    const fnDate = path.basename(filePath).match(/(\d{4}-\d{2}-\d{2})/)?.[1] || null;

    return {
      format: 'csv-splits',
      date: dateOverride || fnDate,
      sport: 'running',
      subSport: null,
      distanceKm: distanceKm !== null ? round2(distanceKm) : null,
      durationSec,
      durationMin: durationSec !== null ? Math.round(durationSec / 60) : null,
      avgPace: formatPace(paceSec),
      avgHr: avgHr !== null ? Math.round(avgHr) : null,
      maxHr: maxHr !== null ? Math.round(maxHr) : null,
      calories: calories !== null ? Math.round(calories) : null,
      aerobicTe: null,
      anaerobicTe: null,
      exerciseLoad: null,
      avgCadence: null,
      totalAscent: totalAscent !== null ? Math.round(totalAscent) : null,
      laps: parsedLaps,
    };
  }

  // Case 2: Garmin Activities CSV
  let chosen = null;
  const runRows =
    actTypeCol !== -1
      ? dataRows.filter((r) => /run|bieg/i.test(r[actTypeCol] || ''))
      : dataRows;

  if (dateOverride && dateCol !== -1) {
    chosen = runRows.find((r) => (r[dateCol] || '').startsWith(dateOverride));
  }
  if (!chosen) chosen = runRows[0] || dataRows[0];

  const rowDate =
    dateCol !== -1 ? (chosen[dateCol] || '').match(/(\d{4}-\d{2}-\d{2})/)?.[1] || null : null;
  const distanceKm = distCol !== -1 ? parseNum(chosen[distCol]) : null;
  const durationSec = timeCol !== -1 ? parseDurationToSeconds(chosen[timeCol]) : null;
  const paceSec =
    paceCol !== -1
      ? parseDurationToSeconds(chosen[paceCol])
      : distanceKm && durationSec
        ? durationSec / distanceKm
        : null;
  const actTypeStr = actTypeCol !== -1 ? (chosen[actTypeCol] || '').toLowerCase() : '';

  return {
    format: 'csv-activities',
    date: dateOverride || rowDate,
    sport: 'running',
    subSport: /treadmill|bieżni/.test(actTypeStr) ? 'treadmill' : null,
    distanceKm: distanceKm !== null ? round2(distanceKm) : null,
    durationSec,
    durationMin: durationSec !== null ? Math.round(durationSec / 60) : null,
    avgPace: formatPace(paceSec),
    avgHr: avgHrCol !== -1 && parseNum(chosen[avgHrCol]) !== null ? Math.round(parseNum(chosen[avgHrCol])) : null,
    maxHr: maxHrCol !== -1 && parseNum(chosen[maxHrCol]) !== null ? Math.round(parseNum(chosen[maxHrCol])) : null,
    calories: calCol !== -1 && parseNum(chosen[calCol]) !== null ? Math.round(parseNum(chosen[calCol])) : null,
    aerobicTe: teCol !== -1 ? parseNum(chosen[teCol]) : null,
    anaerobicTe: null,
    exerciseLoad: null,
    avgCadence: null,
    totalAscent: ascentCol !== -1 && parseNum(chosen[ascentCol]) !== null ? Math.round(parseNum(chosen[ascentCol])) : null,
    laps: [],
  };
}

// ============================================================================
// TCX parser (Garmin Connect "Export to TCX")
// ============================================================================

function parseTcxFile(content) {
  const idMatch = content.match(/<Id>([^<]+)<\/Id>/);
  let dateStr = null;
  if (idMatch) {
    const dt = new Date(idMatch[1].trim());
    if (!Number.isNaN(dt.getTime())) {
      dateStr = formatDateLocal(dt);
    }
  }

  const lapMatches = [...content.matchAll(/<Lap\b[^>]*>([\s\S]*?)<\/Lap>/g)];
  if (lapMatches.length === 0) {
    throw new Error('No <Lap> elements found in TCX file.');
  }

  let totalTime = 0;
  let totalDistM = 0;
  let totalCal = 0;
  let weightedHrSum = 0;
  let weightedHrTime = 0;
  let maxHr = null;

  const laps = lapMatches.map((m, idx) => {
    const body = m[1];
    const t = Number(body.match(/<TotalTimeSeconds>([^<]+)<\/TotalTimeSeconds>/)?.[1] || 0);
    const d = Number(body.match(/<DistanceMeters>([^<]+)<\/DistanceMeters>/)?.[1] || 0);
    const c = Number(body.match(/<Calories>([^<]+)<\/Calories>/)?.[1] || 0);
    const avgHrRaw = body.match(/<AverageHeartRateBpm>\s*<Value>([^<]+)<\/Value>/)?.[1];
    const maxHrRaw = body.match(/<MaximumHeartRateBpm>\s*<Value>([^<]+)<\/Value>/)?.[1];
    const intensityRaw = body.match(/<Intensity>([^<]+)<\/Intensity>/)?.[1]?.toLowerCase() || 'active';

    const lAvgHr = avgHrRaw ? Math.round(Number(avgHrRaw)) : null;
    const lMaxHr = maxHrRaw ? Math.round(Number(maxHrRaw)) : null;

    totalTime += t;
    totalDistM += d;
    totalCal += c;
    if (lAvgHr && t > 0) {
      weightedHrSum += lAvgHr * t;
      weightedHrTime += t;
    }
    if (lMaxHr && (maxHr === null || lMaxHr > maxHr)) {
      maxHr = lMaxHr;
    }

    const dKm = d / 1000;
    return {
      index: idx + 1,
      intensity: intensityRaw === 'resting' ? 'recovery' : 'active',
      distanceKm: round2(dKm),
      durationSec: round1(t),
      avgPace: dKm > 0.02 ? formatPace(t / dKm) : null,
      avgHr: lAvgHr,
      maxHr: lMaxHr,
    };
  });

  const distanceKm = totalDistM / 1000;
  const avgHr = weightedHrTime > 0 ? Math.round(weightedHrSum / weightedHrTime) : null;

  return {
    format: 'tcx',
    date: dateStr,
    sport: 'running',
    subSport: null,
    distanceKm: distanceKm > 0 ? round2(distanceKm) : null,
    durationSec: totalTime > 0 ? totalTime : null,
    durationMin: totalTime > 0 ? Math.round(totalTime / 60) : null,
    avgPace: distanceKm > 0 && totalTime > 0 ? formatPace(totalTime / distanceKm) : null,
    avgHr,
    maxHr,
    calories: totalCal > 0 ? Math.round(totalCal) : null,
    aerobicTe: null,
    anaerobicTe: null,
    exerciseLoad: null,
    avgCadence: null,
    totalAscent: null,
    laps,
  };
}

// ============================================================================
// Run classification & Markdown generation
// ============================================================================

function inferRunType(run) {
  const hasRecoveryLaps = run.laps.some(
    (l) => l.intensity === 'recovery' || l.intensity === 'rest'
  );
  if (hasRecoveryLaps) return 'intervals';
  if (run.distanceKm !== null && run.distanceKm >= 15) return 'long';
  return 'easy';
}

function buildSummaryNote(run) {
  const parts = [];
  if (run.durationSec) parts.push(formatHms(run.durationSec));
  if (run.calories) parts.push(`${run.calories} kcal`);
  if (run.aerobicTe !== null) parts.push(`Aerobic TE ${run.aerobicTe}`);
  if (run.anaerobicTe !== null && run.anaerobicTe > 0) parts.push(`Anaerobic TE ${run.anaerobicTe}`);
  if (run.exerciseLoad !== null) parts.push(`Exercise Load ${run.exerciseLoad}`);
  if (run.avgCadence !== null) parts.push(`avg cadence ${run.avgCadence} spm`);
  if (run.totalAscent !== null && run.totalAscent > 0) parts.push(`ascent ${run.totalAscent} m`);
  return parts.length > 0 ? `Garmin summary: ${parts.join(', ')}.` : '';
}

function buildRunSectionLines(run, opts) {
  const runType = opts.type || inferRunType(run);
  const surface = opts.surface || (run.subSport === 'treadmill' ? 'treadmill' : null);
  const lines = ['### Run'];
  lines.push(`- type: ${runType}`);
  lines.push(`- source: ${opts.source}`);
  if (opts.planned) lines.push(`- planned: ${opts.planned}`);
  if (run.distanceKm !== null) lines.push(`- distance_km: ${run.distanceKm}`);
  if (run.durationMin !== null) lines.push(`- duration_min: ${run.durationMin}`);
  if (run.avgPace) lines.push(`- avg_pace: ${run.avgPace}`);
  if (run.avgHr !== null) lines.push(`- avg_hr: ${run.avgHr}`);
  if (run.maxHr !== null) lines.push(`- max_hr: ${run.maxHr}`);
  if (opts.rpe !== null) lines.push(`- rpe: ${opts.rpe}`);
  if (surface) lines.push(`- surface: ${surface}`);
  const summaryNote = buildSummaryNote(run);
  if (summaryNote) lines.push(`- notes: ${summaryNote}`);
  return lines;
}

// ============================================================================
// Monthly log writer (reverse-chronological, preserves Check-in / Gym / Other)
// ============================================================================

function writeRunToMonthlyLog(dateStr, runLines, force) {
  const year = dateStr.slice(0, 4);
  const month = dateStr.slice(0, 7);
  const weekday = getWeekday(dateStr);
  const logDir = path.join(LOGS_DIR, year);
  const logPath = path.join(logDir, `${month}.md`);

  fs.mkdirSync(logDir, { recursive: true });

  let content;
  if (fs.existsSync(logPath)) {
    content = fs.readFileSync(logPath, 'utf8');
  } else {
    content = [
      '---',
      `month: ${month}`,
      'phase: base',
      'focus: Training log',
      '---',
      '',
      `# ${month} Training Log`,
      '',
    ].join('\n');
  }

  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = content.split(/\r?\n/);

  // Find all day headers (## YYYY-MM-DD ...)
  const dayPositions = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^##\s+(\d{4}-\d{2}-\d{2})\b/);
    if (m) dayPositions.push({ date: m[1], lineIdx: i });
  }

  const existingIdx = dayPositions.findIndex((d) => d.date === dateStr);

  if (existingIdx !== -1) {
    const startLine = dayPositions[existingIdx].lineIdx;
    const endLine =
      existingIdx + 1 < dayPositions.length
        ? dayPositions[existingIdx + 1].lineIdx
        : lines.length;

    // Check if ### Run already exists within this day
    let runStart = -1;
    let runEnd = -1;
    for (let i = startLine + 1; i < endLine; i++) {
      if (/^###\s+Run\b/i.test(lines[i])) {
        runStart = i;
        runEnd = endLine;
        for (let j = i + 1; j < endLine; j++) {
          if (/^###\s+/.test(lines[j])) {
            runEnd = j;
            break;
          }
        }
        break;
      }
    }

    if (runStart !== -1) {
      if (!force) {
        throw new Error(
          `${path.relative(ROOT_DIR, logPath)} already has a ### Run entry for ${dateStr}. Re-run with --force to replace it.`
        );
      }
      // Trim trailing blank lines inside old run block before replacing
      const replacement = [...runLines, ''];
      lines.splice(runStart, runEnd - runStart, ...replacement);
    } else {
      // Insert ### Run right after ### Check-in if present, else right after ## YYYY-MM-DD
      let insertAt = startLine + 1;
      for (let i = startLine + 1; i < endLine; i++) {
        if (/^###\s+Check-?in\b/i.test(lines[i])) {
          insertAt = endLine;
          for (let j = i + 1; j < endLine; j++) {
            if (/^###\s+/.test(lines[j])) {
              insertAt = j;
              break;
            }
          }
          break;
        }
      }
      // Ensure clean spacing
      const beforeNeedsBlank = insertAt > 0 && lines[insertAt - 1].trim() !== '';
      const toInsert = [...(beforeNeedsBlank ? [''] : []), ...runLines, ''];
      lines.splice(insertAt, 0, ...toInsert);
    }
  } else {
    // New day block — insert in reverse chronological order (newest first)
    const newDayBlock = [
      `## ${dateStr} (${weekday})`,
      '',
      '### Check-in',
      '- nutrition: baseline',
      '- satiety: ok',
      '',
      ...runLines,
      '',
    ];

    const firstOlder = dayPositions.find((d) => d.date < dateStr);
    if (firstOlder) {
      lines.splice(firstOlder.lineIdx, 0, ...newDayBlock);
    } else if (dayPositions.length > 0) {
      // Older than all existing days -> append at end
      if (lines[lines.length - 1].trim() !== '') lines.push('');
      lines.push(...newDayBlock);
    } else {
      // First day in file
      if (lines[lines.length - 1].trim() !== '') lines.push('');
      lines.push(...newDayBlock);
    }
  }

  // Normalize trailing newline
  while (lines.length > 1 && lines[lines.length - 1] === '' && lines[lines.length - 2] === '') {
    lines.pop();
  }
  const output = lines.join(eol) + (lines[lines.length - 1] === '' ? '' : eol);
  fs.writeFileSync(logPath, output, 'utf8');
  return logPath;
}

// ============================================================================
// Main CLI
// ============================================================================

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }

  if (opts.help) {
    printHelp();
    return;
  }

  let filePath = null;
  let searchLabel = path.relative(ROOT_DIR, RAW_DIR);
  if (opts.file) {
    filePath = path.resolve(opts.file);
  } else if (opts.dir) {
    const targetDir = path.resolve(opts.dir);
    searchLabel = targetDir;
    filePath = findLatestRawFile(targetDir, { strictGarmin: true });
  } else if (opts.downloads) {
    searchLabel = DOWNLOADS_DIR;
    filePath = findLatestRawFile(DOWNLOADS_DIR, { strictGarmin: true });
  } else {
    filePath = findLatestRawFile(RAW_DIR);
  }
  if (!filePath) {
    console.error(
      `Error: No input file specified and no Garmin activity file found in ${searchLabel}.`
    );
    console.error('Run with --help for usage (or pass --downloads to scan ~/Downloads).');
    process.exit(1);
  }
  if (!fs.existsSync(filePath)) {
    console.error(`Error: File not found: ${filePath}`);
    process.exit(1);
  }

  const ext = path.extname(filePath).toLowerCase();
  if (!SUPPORTED_EXTS.has(ext)) {
    console.error(`Error: Unsupported file extension '${ext}'. Supported: .fit, .zip, .csv, .tcx`);
    process.exit(1);
  }

  let run;
  let sourceLabel = path.basename(filePath);

  if (ext === '.fit') {
    run = parseFitBuffer(fs.readFileSync(filePath));
  } else if (ext === '.zip') {
    const extracted = extractFitFromZip(fs.readFileSync(filePath));
    sourceLabel = `${path.basename(filePath)} -> ${extracted.name}`;
    run = parseFitBuffer(extracted.buffer);
  } else if (ext === '.csv') {
    run = parseCsvFile(fs.readFileSync(filePath, 'utf8'), filePath, opts.date);
  } else if (ext === '.tcx') {
    run = parseTcxFile(fs.readFileSync(filePath, 'utf8'));
  }

  const finalDate = opts.date || run.date || formatDateLocal(new Date());
  run.date = finalDate;

  if (opts.json) {
    console.log(JSON.stringify(run, null, 2));
    return;
  }

  const runLines = buildRunSectionLines(run, opts);
  const weekday = getWeekday(finalDate);

  console.error(`Parsed ${sourceLabel} (${run.format}) — ${finalDate} (${weekday})`);
  if (run.laps.length > 1) {
    console.error(`Laps (${run.laps.length}):`);
    for (const lap of run.laps) {
      const tag = lap.intensity && lap.intensity !== 'active' ? ` [${lap.intensity}]` : '';
      const dist = lap.distanceKm !== null ? `${lap.distanceKm.toFixed(2)} km` : '—';
      const dur = lap.durationSec !== null ? formatHms(lap.durationSec) : '—';
      const pace = lap.avgPace ? `${lap.avgPace}/km` : '—';
      const hr =
        lap.avgHr !== null
          ? lap.maxHr !== null
            ? `${lap.avgHr}/${lap.maxHr} bpm`
            : `${lap.avgHr} bpm`
          : '';
      console.error(
        `  #${String(lap.index).padStart(2, ' ')}${tag.padEnd(11)} ${dist.padStart(8)} | ${dur.padStart(7)} | ${pace.padStart(8)}${hr ? ` | HR ${hr}` : ''}`
      );
    }
    console.error('');
  }

  if (opts.write) {
    const logPath = writeRunToMonthlyLog(finalDate, runLines, opts.force);
    console.log(`Wrote ### Run for ${finalDate} (${weekday}) to ${path.relative(ROOT_DIR, logPath)}`);
    execFileSync(process.execPath, [path.join(ROOT_DIR, 'scripts', 'build-data.mjs')], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
    });
  } else {
    console.log(`## ${finalDate} (${weekday})\n`);
    console.log(runLines.join('\n'));
  }
}

try {
  main();
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}
