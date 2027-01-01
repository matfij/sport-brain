#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v']);

function parseArgs(argv) {
  const opts = {
    files: [],
    dir: path.join(os.homedir(), 'Downloads'),
    latest: 0,
    out: null,
    temp: false,
    height: 540,
    fps: 24,
    crf: 28,
    keepAudio: false,
    prefix: '',
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dir' && argv[i + 1]) opts.dir = argv[++i];
    else if (arg === '--latest' && argv[i + 1]) opts.latest = Number(argv[++i]);
    else if (arg === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (arg === '--temp') opts.temp = true;
    else if (arg === '--height' && argv[i + 1]) opts.height = Number(argv[++i]);
    else if (arg === '--fps' && argv[i + 1]) opts.fps = Number(argv[++i]);
    else if (arg === '--crf' && argv[i + 1]) opts.crf = Number(argv[++i]);
    else if (arg === '--keep-audio') opts.keepAudio = true;
    else if (arg === '--prefix' && argv[i + 1]) opts.prefix = argv[++i];
    else if (arg === '--help' || arg === '-h') {
      console.log(`Usage: node compress-video.mjs [files...] [options]

Options:
  --latest <N>     Pick N most recent videos from --dir (default: Downloads)
  --dir <path>     Source directory when using --latest (default: ~/Downloads)
  --out <path>     Output directory (default: data/videos/YYYY-MM)
  --temp           Write to OS temp folder instead of data/videos/
  --height <px>    Max video height in pixels (default: 540)
  --fps <n>        Target frames per second (default: 24)
  --crf <n>        H.264 CRF quality 18-35 (default: 28, lower = sharper)
  --keep-audio     Keep compressed mono audio (default: strip audio)
  --prefix <text>  Optional filename prefix for output file(s)
`);
      process.exit(0);
    } else if (!arg.startsWith('-')) {
      opts.files.push(arg);
    }
  }

  if (opts.files.length === 0 && opts.latest === 0) {
    opts.latest = 1;
  }
  return opts;
}

async function resolveFfmpeg() {
  const sysCheck = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  if (sysCheck.status === 0) return 'ffmpeg';

  try {
    const mod = await import('ffmpeg-static');
    const bin = mod.default || mod;
    if (typeof bin === 'string' && fs.existsSync(bin)) return bin;
  } catch {
    // fall through
  }

  console.error(
    'Error: ffmpeg not found on PATH and ffmpeg-static is not installed.\n' +
      'Run: npm install --save-dev ffmpeg-static'
  );
  process.exit(1);
}

function findLatestVideos(dir, count) {
  if (!fs.existsSync(dir)) {
    console.error(`Error: Source directory not found: ${dir}`);
    process.exit(1);
  }
  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && VIDEO_EXTS.has(path.extname(d.name).toLowerCase()))
    .map((d) => {
      const fullPath = path.join(dir, d.name);
      const stat = fs.statSync(fullPath);
      return { fullPath, mtimeMs: stat.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  if (entries.length === 0) {
    console.error(`Error: No video files found in ${dir}`);
    process.exit(1);
  }
  return entries.slice(0, count).map((e) => e.fullPath);
}

function formatMB(bytes) {
  return (bytes / (1024 * 1024)).toFixed(2);
}

function getDefaultOutDir() {
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return path.resolve(process.cwd(), 'data', 'videos', ym);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const ffmpegBin = await resolveFfmpeg();

  const inputs =
    opts.files.length > 0
      ? opts.files.map((f) => path.resolve(f))
      : findLatestVideos(opts.dir, opts.latest);

  const outDir = opts.out
    ? path.resolve(opts.out)
    : opts.temp
      ? path.join(os.tmpdir(), 'sport-brain-videos')
      : getDefaultOutDir();

  fs.mkdirSync(outDir, { recursive: true });

  const results = [];

  for (const input of inputs) {
    if (!fs.existsSync(input)) {
      console.error(`Error: File not found: ${input}`);
      process.exit(1);
    }

    const base = path.basename(input, path.extname(input));
    const safeName = `${opts.prefix ? `${opts.prefix}_` : ''}${base}_compressed.mp4`;
    const output = path.join(outDir, safeName);

    const inBytes = fs.statSync(input).size;

    // Scale preserving aspect ratio & orientation, ensuring even dimensions
    const vf = `scale=-2:'min(${opts.height},ih)',fps=${opts.fps}`;
    const args = [
      '-y',
      '-i',
      input,
      '-vf',
      vf,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      String(opts.crf),
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
    ];

    if (opts.keepAudio) {
      args.push('-c:a', 'aac', '-b:a', '64k', '-ac', '1');
    } else {
      args.push('-an');
    }

    args.push(output);

    const res = spawnSync(ffmpegBin, args, { stdio: 'pipe', encoding: 'utf-8' });
    if (res.status !== 0) {
      console.error(`ffmpeg failed for ${input}:\n${res.stderr}`);
      process.exit(1);
    }

    const outBytes = fs.statSync(output).size;
    const savedPct = ((1 - outBytes / inBytes) * 100).toFixed(1);

    results.push({
      input,
      output,
      inputMB: Number(formatMB(inBytes)),
      outputMB: Number(formatMB(outBytes)),
      reductionPct: Number(savedPct),
    });
  }

  console.log(JSON.stringify(results, null, 2));
}

main();
