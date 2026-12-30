import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAllLogs } from './parse-logs.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const DEFAULT_BODYWEIGHT_KG = 70;

function round1(val) {
  return Math.round(val * 10) / 10;
}

function avg(arr) {
  if (!arr.length) return null;
  return round1(arr.reduce((a, b) => a + b, 0) / arr.length);
}

function classifyExercise(name) {
  const n = (name || '').toLowerCase();
  if (/(rehab|rotator|band\s+pull|scapular|mobility|stretch|cat-cow|bird-dog|aborted)/.test(n)) {
    return 'rehab';
  }
  if (/(squat|calf|calves|step-up|lunge|deadlift|rdl|leg\s+(ext|curl|press)|hamstring|quad|glute|pistol|bulgarian)/.test(n)) {
    return 'legs';
  }
  if (/(pull-?up|chin-?up|row|front\s+lever|back\s+lever|muscle-?up|bicep|curl|lat\s+pulldown|shrug|face\s+pull|human\s+flag)/.test(n)) {
    return 'pull';
  }
  if (/(push-?up|bench|dip|ohp|overhead\s+press|shoulder\s+press|handstand|hspu|planche|tricep|kickback|chest|fly|press)/.test(n)) {
    return 'push';
  }
  return 'other';
}

function isBodyweightExercise(name) {
  const n = (name || '').toLowerCase();
  return /(pull-?up|chin-?up|push-?up|dip|front\s+lever|back\s+lever|muscle-?up|handstand|hspu|planche|human\s+flag|pistol|squat|calf|calves|step-up|lunge|bulgarian)/.test(n);
}

function parseRangeAvg(str) {
  const m = str.match(/(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)/);
  if (m) return (Number(m[1]) + Number(m[2])) / 2;
  const single = str.match(/(\d+(?:\.\d+)?)/);
  return single ? Number(single[1]) : null;
}

function estimateSegmentVolume(segment, exerciseName, bwKg) {
  // Strip note parentheses except when followed by xN (e.g., "BW (1 pull-up + 5s hold) x2")
  const clean = segment
    .replace(/\(([^)]*)\)(?=\s*x\d)/gi, ' $1 ')
    .replace(/\([^)]*\)/g, ' ')
    .trim();
  if (!clean || /\bpartial\b/i.test(clean)) return { sets: /\b1\b/.test(clean) ? 1 : 0, volumeKg: 0 };

  // Handle drop-sets like "35kg x10 -> 25kg x10"
  if (clean.includes('->')) {
    const parts = clean.split('->').map((p) => p.trim()).filter(Boolean);
    let volumeKg = 0;
    for (const part of parts) {
      const sub = estimateSegmentVolume(part, exerciseName, bwKg);
      volumeKg += sub.volumeKg;
    }
    return { sets: 1, volumeKg };
  }

  const unilateral = /\/(?:arm|leg|side)\b/i.test(clean);
  const limbMult = unilateral ? 2 : 1;

  // Determine load (kg)
  let loadKg = 0;
  const plusKgMatch = clean.match(/\+\s*(\d+(?:\.\d+)?(?:\s*[-–]\s*\d+(?:\.\d+)?)?)\s*kg/i);
  const kgMatch = clean.match(/(\d+(?:\.\d+)?(?:\s*[-–]\s*\d+(?:\.\d+)?)?)\s*kg/i);
  const hasBw = /\bbw\b/i.test(clean);
  const hasBand = /\bband\b/i.test(clean);
  const isBwEx = isBodyweightExercise(exerciseName);

  if (plusKgMatch) {
    const added = parseRangeAvg(plusKgMatch[1]) || 0;
    loadKg = isBwEx ? bwKg + added : added;
  } else if (kgMatch) {
    const ext = parseRangeAvg(kgMatch[1]) || 0;
    // For single-leg calf raise / squats / step-ups with external weight, include BW
    const includeBwWithExt = /(calf|calves|pistol|step-up|lunge|bulgarian|pull-?up|chin-?up|dip)/i.test(exerciseName);
    loadKg = includeBwWithExt ? bwKg + ext : ext;
  } else if (hasBw) {
    loadKg = bwKg;
  } else if (hasBand && isBwEx) {
    loadKg = bwKg * 0.85;
  } else if (isBwEx) {
    loadKg = bwKg;
  } else {
    loadKg = 0;
  }

  // Extract xN tokens (reps and sets) and timed holds (Ns)
  const holdMatch = clean.match(/~?\s*(\d+(?:\.\d+)?(?:\s*[-–]\s*\d+(?:\.\d+)?)?)\s*s\b/i);
  const xTokens = [...clean.matchAll(/x\s*(\d+(?:\.\d+)?(?:\s*[-–]\s*\d+(?:\.\d+)?)?)/gi)].map((m) =>
    parseRangeAvg(m[1])
  );

  let sets = 1;
  let reps = 1;

  if (holdMatch) {
    const avgSec = parseRangeAvg(holdMatch[1]) || 5;
    // Treat ~3s of isometric hold as ~1 rep equivalent for tonnage estimation
    reps = Math.max(1, Math.round(avgSec / 3));
    sets = xTokens.length ? Math.round(xTokens[xTokens.length - 1]) : 1;
  } else if (xTokens.length >= 2) {
    reps = xTokens[0];
    sets = Math.round(xTokens[1]);
  } else if (xTokens.length === 1) {
    reps = xTokens[0];
    sets = 1;
  }

  return { sets, volumeKg: Math.round(sets * reps * loadKg * limbMult) };
}

function enrichGymSession(gym, bwKg) {
  const exercises = gym.exercises || [];
  const splitBuckets = { push: [], pull: [], legs: [] };
  const workingRpes = [];
  const allRpes = [];
  let totalSets = 0;
  let totalVolumeKg = 0;

  for (const ex of exercises) {
    const category = classifyExercise(ex.name);
    ex.category = category;

    const segments = String(ex.sets || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    let exSets = 0;
    let exVol = 0;
    for (const seg of segments) {
      const est = estimateSegmentVolume(seg, ex.name, bwKg);
      exSets += est.sets;
      exVol += est.volumeKg;
    }
    ex.est_sets = exSets;
    ex.est_volume_kg = exVol;
    totalSets += exSets;
    totalVolumeKg += exVol;

    if (typeof ex.rpe === 'number') {
      allRpes.push(ex.rpe);
      if (category !== 'rehab') {
        workingRpes.push(ex.rpe);
        if (category === 'push' || category === 'pull' || category === 'legs') {
          splitBuckets[category].push(ex.rpe);
        }
      }
    }
  }

  gym.sets = totalSets;
  gym.volume_kg = Math.round(totalVolumeKg);
  gym.rpeSplit = {
    push: avg(splitBuckets.push),
    pull: avg(splitBuckets.pull),
    legs: avg(splitBuckets.legs),
  };

  if (typeof gym.rpe === 'number') {
    gym.rpeSource = 'explicit';
  } else {
    const derived = avg(workingRpes.length ? workingRpes : allRpes);
    gym.rpe = derived;
    gym.rpeSource = derived != null ? 'derived' : null;
  }
}

function buildAggregates(days) {
  const weeklyMap = new Map();
  const runRpes = [];
  const runHrs = [];
  const gymRpes = [];
  const restedScores = [];
  let totalRunKm = 0;
  let totalRuns = 0;
  let totalGyms = 0;
  let totalGymSets = 0;
  let totalGymVolumeKg = 0;
  let currentBwKg = DEFAULT_BODYWEIGHT_KG;
  let latestShoulderPain = null;
  let latestBackPain = null;
  let latestElbowPain = null;
  let latestPainDate = null;
  let lastRun = null;
  let lastGym = null;

  for (const day of days) {
    if (typeof day.checkin.weight_kg === 'number') {
      currentBwKg = day.checkin.weight_kg;
    }

    if (!weeklyMap.has(day.week)) {
      weeklyMap.set(day.week, {
        week: day.week,
        runKm: 0,
        runs: 0,
        gyms: 0,
        gymSets: 0,
        gymVolumeKg: 0,
        rpes: [],
        runHrs: [],
        shoulderPains: [],
        rested: [],
      });
    }
    const w = weeklyMap.get(day.week);

    if (typeof day.checkin.rested === 'number') {
      restedScores.push(day.checkin.rested);
      w.rested.push(day.checkin.rested);
    }
    if (typeof day.checkin.shoulder_pain === 'number') {
      latestShoulderPain = day.checkin.shoulder_pain;
      latestPainDate = day.date;
      w.shoulderPains.push(day.checkin.shoulder_pain);
    }
    if (typeof day.checkin.back_pain === 'number') {
      latestBackPain = day.checkin.back_pain;
      latestPainDate = day.date;
    }
    if (typeof day.checkin.elbow_pain === 'number') {
      latestElbowPain = day.checkin.elbow_pain;
      latestPainDate = day.date;
    }

    for (const run of day.runs) {
      totalRuns += 1;
      w.runs += 1;
      if (typeof run.distance_km === 'number') {
        totalRunKm += run.distance_km;
        w.runKm += run.distance_km;
      }
      if (typeof run.rpe === 'number') {
        runRpes.push(run.rpe);
        w.rpes.push(run.rpe);
        lastRun = { date: day.date, type: run.type || 'run', rpe: run.rpe, distance_km: run.distance_km ?? null };
      }
      if (typeof run.avg_hr === 'number') {
        runHrs.push(run.avg_hr);
        w.runHrs.push(run.avg_hr);
      }
    }

    for (const gym of day.gyms) {
      enrichGymSession(gym, currentBwKg);
      totalGyms += 1;
      w.gyms += 1;
      w.gymSets += gym.sets || 0;
      w.gymVolumeKg += gym.volume_kg || 0;
      totalGymSets += gym.sets || 0;
      totalGymVolumeKg += gym.volume_kg || 0;
      if (typeof gym.rpe === 'number') {
        gymRpes.push(gym.rpe);
        w.rpes.push(gym.rpe);
        lastGym = {
          date: day.date,
          focus: gym.focus || 'Gym',
          rpe: gym.rpe,
          rpeSplit: gym.rpeSplit,
          sets: gym.sets,
          volume_kg: gym.volume_kg,
        };
      }
    }
  }

  const weekly = [...weeklyMap.values()]
    .sort((a, b) => a.week.localeCompare(b.week))
    .map((w) => ({
      week: w.week,
      runKm: round1(w.runKm),
      runs: w.runs,
      gyms: w.gyms,
      gymSets: w.gymSets,
      gymVolumeKg: Math.round(w.gymVolumeKg),
      gymTonnes: round1(w.gymVolumeKg / 1000),
      avgRpe: avg(w.rpes),
      avgRunHr: avg(w.runHrs),
      maxShoulderPain: w.shoulderPains.length ? Math.max(...w.shoulderPains) : null,
      avgRested: avg(w.rested),
    }));

  return {
    summary: {
      totalDays: days.length,
      totalRuns,
      totalGyms,
      totalRunKm: round1(totalRunKm),
      totalGymSets,
      totalGymVolumeKg: Math.round(totalGymVolumeKg),
      approxBwKg: currentBwKg,
      avgRunRpe: avg(runRpes),
      avgRunHr: avg(runHrs),
      avgGymRpe: avg(gymRpes),
      avgRested: avg(restedScores),
      lastRun,
      lastGym,
      latestShoulderPain,
      latestBackPain,
      latestElbowPain,
      latestPainDate,
    },
    weekly,
  };
}

function main() {
  const { months, days, errors } = loadAllLogs();
  if (errors.length > 0) {
    console.error(`Build aborted — ${errors.length} validation error(s):`);
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  const { summary, weekly } = buildAggregates(days);
  const payload = {
    generatedAt: new Date().toISOString(),
    months,
    summary,
    weekly,
    days,
  };

  const jsonStr = JSON.stringify(payload, null, 2) + '\n';
  const derivedDir = path.join(ROOT_DIR, 'data', 'derived');
  const docsDir = path.join(ROOT_DIR, 'docs');

  fs.mkdirSync(derivedDir, { recursive: true });
  fs.mkdirSync(docsDir, { recursive: true });

  fs.writeFileSync(path.join(derivedDir, 'workouts.json'), jsonStr, 'utf8');
  fs.writeFileSync(path.join(docsDir, 'data.json'), jsonStr, 'utf8');
  fs.writeFileSync(
    path.join(docsDir, 'data.js'),
    `// Auto-generated by scripts/build-data.mjs — do not edit manually.\nwindow.SPORT_BRAIN_DATA = ${jsonStr};\n`,
    'utf8'
  );

  console.log(
    `Built dataset: ${days.length} day(s), ${summary.totalRuns} run(s) (${summary.totalRunKm} km), ${summary.totalGyms} gym session(s).`
  );
  console.log('Updated: data/derived/workouts.json, docs/data.json, docs/data.js');
}

main();
