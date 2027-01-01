const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

(async function initDashboard() {
  let data = window.SPORT_BRAIN_DATA;
  if (!data) {
    try {
      const res = await fetch('data.json');
      data = await res.json();
    } catch {
      document.getElementById('kpi-grid').innerHTML =
        '<div class="empty-state">No data found. Run <code>npm run build</code> to generate dashboard/data.js.</div>';
      return;
    }
  }

  // Header metadata
  const latestMonth = data.months[data.months.length - 1];
  if (latestMonth) {
    document.getElementById('phase-subtitle').textContent =
      `Phase: ${latestMonth.phase || 'active'} — ${latestMonth.focus || ''}`;
  }
  const genDate = new Date(data.generatedAt);
  document.getElementById('updated-at').textContent =
    `Updated ${genDate.toLocaleDateString()} ${genDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

  renderKpis(data);
  renderWeeklyVolumeChart(data.weekly, data.days);
  renderTrendChart(data.days);

  const logState = { filter: 'all', page: 1, pageSize: 5 };
  const updateLog = () => renderLogTable(data.days, logState);
  updateLog();

  document.querySelectorAll('.filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      logState.filter = btn.dataset.filter;
      logState.page = 1;
      updateLog();
    });
  });
})();

function formatWeight(kg) {
  if (kg == null) return '0 kg';
  if (kg >= 1000) return `${(kg / 1000).toFixed(1)} t`;
  return `${Math.round(kg)} kg`;
}

function formatShortDate(dateStr) {
  if (!dateStr) return '';
  const parts = String(dateStr).split('-');
  if (parts.length < 3) return dateStr;
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const mod100 = day % 100;
  const suffix =
    mod100 >= 11 && mod100 <= 13
      ? 'th'
      : day % 10 === 1
        ? 'st'
        : day % 10 === 2
          ? 'nd'
          : day % 10 === 3
            ? 'rd'
            : 'th';
  return `${day}${suffix} ${SHORT_MONTHS[monthIdx] || parts[1]}`;
}

function lerpChannel(a, b, t) {
  return Math.round(a + (b - a) * t);
}

function interpolateStops(val, stops) {
  const v = Math.max(stops[0][0], Math.min(stops[stops.length - 1][0], Number(val) || 0));
  for (let i = 0; i < stops.length - 1; i++) {
    const [x0, c0] = stops[i];
    const [x1, c1] = stops[i + 1];
    if (v <= x1) {
      const t = x1 === x0 ? 0 : (v - x0) / (x1 - x0);
      const r = lerpChannel(c0[0], c1[0], t);
      const g = lerpChannel(c0[1], c1[1], t);
      const b = lerpChannel(c0[2], c1[2], t);
      return `rgb(${r}, ${g}, ${b})`;
    }
  }
  const last = stops[stops.length - 1][1];
  return `rgb(${last[0]}, ${last[1]}, ${last[2]})`;
}

function painColor(val) {
  // 0: steel blue -> 4: warm amber -> 8+: red
  return interpolateStops(val, [
    [0, [100, 165, 216]],
    [4, [232, 159, 88]],
    [8, [239, 68, 68]],
    [10, [220, 38, 38]],
  ]);
}

function rpeColor(val, kind = 'gym', runType = '') {
  const GREY = [148, 163, 184]; // muted slate (light / under-stimulated)
  const TEAL = [45, 212, 191]; // vibrant teal-emerald (productive sweet spot)
  const EMERALD = [52, 211, 153]; // intense emerald (optimal zone)
  const AMBER = [245, 158, 11]; // caution / high strain
  const RED = [239, 68, 68]; // overreaching

  if (kind === 'run') {
    const t = (runType || '').toLowerCase();
    if (t === 'easy' || t === 'recovery') {
      // Aerobic easy run: sweet spot 4–5.5, grey-zone drift >6, overreaching >7.5
      return interpolateStops(val, [
        [0, GREY],
        [3.5, TEAL],
        [5.0, EMERALD],
        [6.5, AMBER],
        [8.0, RED],
        [10, RED],
      ]);
    }
    if (t === 'long') {
      // Long run: sweet spot 5–6.5, overreaching >8
      return interpolateStops(val, [
        [0, GREY],
        [4.5, TEAL],
        [6.0, EMERALD],
        [7.5, AMBER],
        [8.5, RED],
        [10, RED],
      ]);
    }
    // Quality runs (tempo, intervals, hills, race): sweet spot 6.5–8.0, overreaching >8
    return interpolateStops(val, [
      [0, GREY],
      [5.0, TEAL],
      [7.2, EMERALD],
      [8.0, AMBER],
      [8.6, RED],
      [10, RED],
    ]);
  }

  // Gym: <4.5 light/test (grey), 6.5–8.5 productive hypertrophy/strength (intense emerald), >8.5 overreaching (amber -> red)
  return interpolateStops(val, [
    [0, GREY],
    [4.5, GREY],
    [6.5, TEAL],
    [7.8, EMERALD],
    [8.5, AMBER],
    [9.2, RED],
    [10, RED],
  ]);
}

function formatRpeSplit(split, sep = ', ') {
  if (!split) return '';
  const bits = [];
  if (split.push != null) bits.push(`Push ${split.push}`);
  if (split.pull != null) bits.push(`Pull ${split.pull}`);
  if (split.legs != null) bits.push(`Legs ${split.legs}`);
  return bits.join(sep);
}

function formatRpeSplitHtml(split, sep = ', ') {
  if (!split) return '';
  const item = (label, val) =>
    `${label} <strong style="color:${rpeColor(val, 'gym')}">${escapeHtml(val)}</strong>`;
  const bits = [];
  if (split.push != null) bits.push(item('Push', split.push));
  if (split.pull != null) bits.push(item('Pull', split.pull));
  if (split.legs != null) bits.push(item('Legs', split.legs));
  return bits.join(sep);
}

function renderKpis(data) {
  const s = data.summary;
  const latestWeek = data.weekly[data.weekly.length - 1];
  const lastRun = s.lastRun;
  const lastGym = s.lastGym;

  const painValues = [s.latestShoulderPain, s.latestBackPain, s.latestElbowPain].filter((v) => v != null);
  const maxPain = painValues.length ? Math.max(...painValues) : null;
  const painItem = (label, val) =>
    `${escapeHtml(label)} <strong style="color:${painColor(val)}">${escapeHtml(val)}</strong>`;
  const painBitsHtml = [];
  if (s.latestShoulderPain != null) painBitsHtml.push(painItem('Shoulder', s.latestShoulderPain));
  if (s.latestBackPain != null) painBitsHtml.push(painItem('Back', s.latestBackPain));
  if (s.latestElbowPain != null && s.latestElbowPain > 0) painBitsHtml.push(painItem('Elbow', s.latestElbowPain));

  const gymSplitHtml = formatRpeSplitHtml(lastGym?.rpeSplit, ', ');
  const lastRunDist = lastRun?.distance_km != null ? `, ${Number(lastRun.distance_km.toFixed(1))}km` : '';

  const cards = [
    {
      label: 'Total Run Volume',
      valueHtml: escapeHtml(`${s.totalRunKm} km`),
      subHtml: escapeHtml(
        latestWeek ? `${s.totalRuns} runs, last week ${latestWeek.runKm}km` : `${s.totalRuns} runs logged`
      ),
    },
    {
      label: 'Total Gym Sessions',
      valueHtml: escapeHtml(`${s.totalGyms}`),
      subHtml: escapeHtml(`${s.totalGymSets ?? 0} sets, ${formatWeight(s.totalGymVolumeKg ?? 0)}`),
    },
    {
      label: lastRun ? `Last Run RPE (${formatShortDate(lastRun.date)})` : 'Last Run RPE',
      valueHtml: lastRun
        ? `<span style="color:${rpeColor(lastRun.rpe, 'run', lastRun.type)}">${escapeHtml(`${lastRun.rpe}/10`)}</span>`
        : '—',
      subHtml: escapeHtml(lastRun ? `${lastRun.type}${lastRunDist}` : 'No run RPE yet'),
    },
    {
      label: lastGym ? `Last Gym RPE (${formatShortDate(lastGym.date)})` : 'Last Gym RPE',
      valueHtml: lastGym
        ? `<span style="color:${rpeColor(lastGym.rpe, 'gym')}">${escapeHtml(`${lastGym.rpe}/10`)}</span>`
        : '—',
      subHtml: lastGym ? gymSplitHtml || escapeHtml(lastGym.focus) : 'No gym RPE yet',
    },
    {
      label: 'Injuries',
      valueHtml:
        maxPain != null
          ? `<span style="color:${painColor(maxPain)}">${escapeHtml(`${maxPain}/10`)}</span>`
          : '—',
      subHtml: painBitsHtml.length ? painBitsHtml.join(', ') : 'No pain logged',
    },
  ];

  document.getElementById('kpi-grid').innerHTML = cards
    .map(
      (c) => `
      <div class="kpi-card">
        <div class="kpi-label">${escapeHtml(c.label)}</div>
        <div class="kpi-value">${c.valueHtml}</div>
        <div class="kpi-sub">${c.subHtml}</div>
      </div>`
    )
    .join('');
}

function renderWeeklyVolumeChart(weekly, days = []) {
  const el = document.getElementById('weekly-volume-chart');
  if (!weekly.length) {
    el.innerHTML = '<div class="empty-state">No weekly data yet.</div>';
    return;
  }

  const daysByWeek = new Map();
  for (const d of days) {
    if (!d.week) continue;
    if (!daysByWeek.has(d.week)) daysByWeek.set(d.week, []);
    daysByWeek.get(d.week).push(d);
  }

  const width = 520;
  const height = 220;
  const pad = { top: 24, right: 38, bottom: 34, left: 38 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const maxKm = Math.max(80, Math.ceil(Math.max(...weekly.map((w) => w.runKm || 0)) / 20) * 20);
  const rawMaxT = Math.max(...weekly.map((w) => w.gymTonnes || 0));
  const maxT = Math.max(40, Math.ceil(rawMaxT / 10) * 10);

  const step = innerW / weekly.length;
  const pairGap = 4;
  const groupW = Math.min(68, Math.max(28, step - 16));
  const barW = Math.max(10, (groupW - pairGap) / 2);

  const yForKm = (km) => pad.top + innerH - (km / maxKm) * innerH;
  const yForT = (t) => pad.top + innerH - (t / maxT) * innerH;
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  const weekMeta = weekly.map((w, i) => {
    const groupX = pad.left + i * step + (step - groupW) / 2;
    const centerX = pad.left + i * step + step / 2;
    const wDays = daysByWeek.get(w.week) || [];

    const runTypeCounts = new Map();
    const runRpes = [];
    let longestRun = 0;
    const gymRpes = [];
    let gymDurationMin = 0;
    let maxPain = null;

    for (const d of wDays) {
      for (const r of d.runs || []) {
        const t = (r.type || 'run').toLowerCase();
        runTypeCounts.set(t, (runTypeCounts.get(t) || 0) + 1);
        if (typeof r.rpe === 'number') runRpes.push(r.rpe);
        if (typeof r.distance_km === 'number' && r.distance_km > longestRun) longestRun = r.distance_km;
      }
      for (const g of d.gyms || []) {
        if (typeof g.rpe === 'number') gymRpes.push(g.rpe);
        if (typeof g.duration_min === 'number') gymDurationMin += g.duration_min;
      }
      for (const p of getDayPains(d.checkin)) {
        if (maxPain == null || p.value > maxPain) maxPain = p.value;
      }
    }

    const avgOf = (arr) => (arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : null);
    const dates = wDays.map((d) => d.date).filter(Boolean).sort();
    const dateRange =
      dates.length > 1
        ? `${formatShortDate(dates[0])} – ${formatShortDate(dates[dates.length - 1])}`
        : dates.length === 1
          ? formatShortDate(dates[0])
          : '';

    return {
      w,
      idx: i,
      colX: pad.left + i * step,
      groupX,
      centerX,
      dateRange,
      runTypes: [...runTypeCounts.entries()].map(([t, c]) => `${c} ${t}`),
      avgRunRpe: avgOf(runRpes),
      longestRun: longestRun > 0 ? Math.round(longestRun * 10) / 10 : null,
      avgGymRpe: avgOf(gymRpes),
      gymDurationMin: gymDurationMin > 0 ? Math.round(gymDurationMin) : null,
      maxPain: maxPain ?? w.maxShoulderPain ?? null,
    };
  });

  const svg = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Weekly running and gym volume">
      ${ticks
        .map((frac) => {
          const kmVal = Math.round(maxKm * frac);
          const tVal = Math.round(maxT * frac);
          const y = pad.top + innerH - frac * innerH;
          const isTarget = kmVal === 60;
          return `
          <line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}"
                stroke="currentColor" stroke-opacity="0.12" stroke-dasharray="${isTarget ? '4 4' : '0'}" />
          <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" font-size="10.5" fill="var(--muted)">${kmVal}</text>
          <text x="${width - pad.right + 8}" y="${y + 4}" text-anchor="start" font-size="10.5" fill="var(--gym)" opacity="0.85">${tVal}t</text>`;
        })
        .join('')}
      <rect class="vol-highlight" x="0" y="${pad.top - 4}" width="${Math.max(groupW + 12, step - 6)}" height="${innerH + 4}" rx="6"
            fill="var(--text)" fill-opacity="0.06" visibility="hidden" />
      ${weekMeta
        .map(({ w, groupX }) => {
          const runX = groupX;
          const gymX = groupX + barW + pairGap;

          const runKm = w.runKm || 0;
          const runY = yForKm(runKm);
          const runH = pad.top + innerH - runY;

          const gymT = w.gymTonnes || 0;
          const gymY = yForT(gymT);
          const gymH = pad.top + innerH - gymY;

          const runBar =
            runKm > 0
              ? `
            <rect x="${runX}" y="${runY}" width="${barW}" height="${runH}" rx="4" fill="var(--accent)" />
            <text x="${runX + barW / 2}" y="${runY - 5}" text-anchor="middle" font-size="9.5" font-weight="600" fill="var(--text)">${runKm}</text>`
              : '';

          const gymBar =
            gymT > 0
              ? `
            <rect x="${gymX}" y="${gymY}" width="${barW}" height="${gymH}" rx="4" fill="var(--gym)" />
            <text x="${gymX + barW / 2}" y="${gymY - 5}" text-anchor="middle" font-size="9.5" font-weight="600" fill="var(--text)">${gymT}t</text>`
              : '';

          return `
            ${runBar}
            ${gymBar}
            <text x="${groupX + groupW / 2}" y="${height - 12}" text-anchor="middle" font-size="11" fill="var(--muted)">${w.week.slice(5)}</text>`;
        })
        .join('')}
      <rect class="vol-hit" x="${pad.left}" y="${pad.top}" width="${innerW}" height="${innerH}" fill="transparent" style="cursor:pointer" />
    </svg>
    <div class="chart-tooltip" id="volume-tooltip"></div>`;
  el.innerHTML = svg;

  const svgEl = el.querySelector('svg');
  const hitEl = el.querySelector('.vol-hit');
  const highlight = el.querySelector('.vol-highlight');
  const tooltip = el.querySelector('#volume-tooltip');
  const highlightW = Math.max(groupW + 12, step - 6);
  let activeIdx = -1;

  const buildTooltipHtml = (m) => {
    const { w } = m;
    const header = `${escapeHtml(w.week)}${m.dateRange ? ` <span class="muted">· ${escapeHtml(m.dateRange)}</span>` : ''}`;
    const rows = [];

    if (w.runs > 0 || (w.runKm || 0) > 0) {
      const runLabel = `${w.runs} ${w.runs === 1 ? 'run' : 'runs'}`;
      rows.push(
        `<div class="chart-tooltip-row"><span class="dot dot-run"></span><span>Run <strong style="color:var(--text)">${w.runKm} km</strong> (${escapeHtml(runLabel)})</span></div>`
      );
      const runMix = [];
      if (m.runTypes.length) runMix.push(m.runTypes.join(', '));
      if (m.longestRun != null && w.runs > 1) runMix.push(`longest ${m.longestRun} km`);
      if (runMix.length) {
        rows.push(`<div class="chart-tooltip-sub">${escapeHtml(runMix.join(' · '))}</div>`);
      }
      const runStats = [];
      if (m.avgRunRpe != null) {
        runStats.push(`Avg RPE <strong style="color:${rpeColor(m.avgRunRpe, 'run')}">${m.avgRunRpe}</strong>/10`);
      }
      if (w.avgRunHr != null) {
        runStats.push(`${escapeHtml(w.avgRunHr)} bpm`);
      }
      if (runStats.length) {
        rows.push(`<div class="chart-tooltip-sub">${runStats.join(' · ')}</div>`);
      }
    }

    if (w.gyms > 0) {
      const gymLabel = `${w.gyms} ${w.gyms === 1 ? 'session' : 'sessions'}`;
      rows.push(
        `<div class="chart-tooltip-row"><span class="dot dot-gym"></span><span>Gym <strong style="color:var(--text)">${w.gymTonnes} t</strong> (${escapeHtml(gymLabel)})</span></div>`
      );
      const gymVol = [];
      if (w.gymSets) gymVol.push(`${w.gymSets} sets`);
      if (w.gymVolumeKg) gymVol.push(`${Number(w.gymVolumeKg).toLocaleString()} kg`);
      if (m.gymDurationMin) gymVol.push(`${m.gymDurationMin} min`);
      if (gymVol.length) {
        rows.push(`<div class="chart-tooltip-sub">${escapeHtml(gymVol.join(' · '))}</div>`);
      }
      if (m.avgGymRpe != null) {
        rows.push(
          `<div class="chart-tooltip-sub">Avg RPE <strong style="color:${rpeColor(m.avgGymRpe, 'gym')}">${m.avgGymRpe}</strong>/10</div>`
        );
      }
    }

    const metaBits = [];
    if (w.avgRested != null) metaBits.push(`Rested ${escapeHtml(w.avgRested)}/10`);
    if (m.maxPain != null) {
      metaBits.push(`Max pain <strong style="color:${painColor(m.maxPain)}">${m.maxPain}</strong>/10`);
    }
    if (metaBits.length) {
      const painDot = m.maxPain != null && m.maxPain > 0 ? '<span class="dot dot-pain"></span>' : '';
      rows.push(`<div class="chart-tooltip-row">${painDot}<span>${metaBits.join(' · ')}</span></div>`);
    }

    return `<div class="chart-tooltip-date">${header}</div>${rows.join('')}`;
  };

  const setActive = (idx) => {
    if (idx === activeIdx) return;
    activeIdx = idx;

    if (idx < 0) {
      highlight.setAttribute('visibility', 'hidden');
      tooltip.classList.remove('visible');
      return;
    }

    const m = weekMeta[idx];
    highlight.setAttribute('x', m.centerX - highlightW / 2);
    highlight.setAttribute('visibility', 'visible');

    tooltip.innerHTML = buildTooltipHtml(m);
    tooltip.classList.add('visible');

    const boxRect = el.getBoundingClientRect();
    const pxX = (m.centerX / width) * boxRect.width;
    const tipW = tooltip.offsetWidth || 200;
    const placeLeft = pxX + tipW + 18 > boxRect.width;
    const left = placeLeft ? Math.max(4, pxX - tipW - 14) : Math.min(boxRect.width - tipW - 4, pxX + 14);
    tooltip.style.transform = `translate(${Math.round(left)}px, 12px)`;
  };

  hitEl.addEventListener('pointermove', (e) => {
    const rect = svgEl.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * width;
    const rawIdx = Math.floor((svgX - pad.left) / step);
    const clamped = Math.max(0, Math.min(weekMeta.length - 1, rawIdx));
    setActive(clamped);
  });

  hitEl.addEventListener('pointerleave', () => setActive(-1));
}

function getDayPains(checkin) {
  if (!checkin) return [];
  const pains = [];
  for (const [key, val] of Object.entries(checkin)) {
    if (key.endsWith('_pain') && typeof val === 'number' && Number.isFinite(val)) {
      const label = key
        .replace(/_pain$/i, '')
        .split('_')
        .map(capitalize)
        .join(' ');
      pains.push({ key, label, value: val });
    }
  }
  return pains;
}

function renderTrendChart(days) {
  const el = document.getElementById('trend-chart');
  const recent = days.slice(-14);
  if (!recent.length) {
    el.innerHTML = '<div class="empty-state">No daily data yet.</div>';
    return;
  }

  const width = 520;
  const height = 220;
  const pad = { top: 20, right: 28, bottom: 34, left: 32 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const xFor = (i) =>
    recent.length === 1 ? pad.left + innerW / 2 : pad.left + (i / (recent.length - 1)) * innerW;
  const yFor = (val) => pad.top + innerH - (val / 10) * innerH;

  const dayMeta = recent.map((d, i) => {
    const run = d.runs[0] || null;
    const gym = d.gyms[0] || null;
    const pains = getDayPains(d.checkin);
    const maxPain = pains.length ? Math.max(...pains.map((p) => p.value)) : null;
    return { day: d, idx: i, x: xFor(i), run, gym, pains, maxPain };
  });

  const seriesDefs = [
    {
      key: 'run',
      color: 'var(--accent)',
      points: dayMeta
        .filter((m) => m.run?.rpe != null)
        .map((m) => ({ idx: m.idx, x: m.x, y: yFor(m.run.rpe) })),
    },
    {
      key: 'gym',
      color: 'var(--gym)',
      points: dayMeta
        .filter((m) => m.gym?.rpe != null)
        .map((m) => ({ idx: m.idx, x: m.x, y: yFor(m.gym.rpe) })),
    },
    {
      key: 'pain',
      color: 'var(--pain)',
      points: dayMeta
        .filter((m) => m.maxPain != null)
        .map((m) => ({ idx: m.idx, x: m.x, y: yFor(m.maxPain) })),
    },
  ];

  const svg = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="RPE and injury pain trend">
      ${[0, 2, 4, 6, 8, 10]
        .map(
          (v) => `
          <line x1="${pad.left}" y1="${yFor(v)}" x2="${width - pad.right}" y2="${yFor(v)}"
                stroke="currentColor" stroke-opacity="0.12" />
          <text x="${pad.left - 8}" y="${yFor(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${v}</text>`
        )
        .join('')}
      <line class="trend-crosshair" x1="0" y1="${pad.top}" x2="0" y2="${pad.top + innerH}"
            stroke="var(--muted)" stroke-opacity="0.45" stroke-dasharray="3 3" visibility="hidden" />
      ${seriesDefs
        .map((s) => {
          if (!s.points.length) return '';
          const polyline =
            s.points.length > 1
              ? `<polyline fill="none" stroke="${s.color}" stroke-width="2.2" points="${s.points
                  .map((p) => `${p.x},${p.y}`)
                  .join(' ')}" />`
              : '';
          const dots = s.points
            .map(
              (p) =>
                `<circle class="trend-dot" data-idx="${p.idx}" cx="${p.x}" cy="${p.y}" r="4" fill="${s.color}" />`
            )
            .join('');
          return polyline + dots;
        })
        .join('')}
      ${recent
        .map((d, i) => {
          const showLabel = recent.length <= 8 || (recent.length - 1 - i) % 2 === 0;
          if (!showLabel) return '';
          return `<text x="${xFor(i)}" y="${height - 12}" text-anchor="middle" font-size="10" fill="var(--muted)">${escapeHtml(
            formatShortDate(d.date)
          )}</text>`;
        })
        .join('')}
      <rect class="trend-hit" x="${pad.left}" y="${pad.top}" width="${innerW}" height="${innerH}" fill="transparent" style="cursor:crosshair" />
    </svg>
    <div class="chart-tooltip" id="trend-tooltip"></div>`;
  el.innerHTML = svg;

  const svgEl = el.querySelector('svg');
  const hitEl = el.querySelector('.trend-hit');
  const crosshair = el.querySelector('.trend-crosshair');
  const tooltip = el.querySelector('#trend-tooltip');
  const dots = el.querySelectorAll('.trend-dot');
  let activeIdx = -1;

  const buildTooltipHtml = (m) => {
    const header = `${escapeHtml(formatShortDate(m.day.date))}${m.day.weekday ? ` (${escapeHtml(m.day.weekday)})` : ''}`;
    const rows = [];

    if (m.run?.rpe != null) {
      const rColor = rpeColor(m.run.rpe, 'run', m.run.type);
      const extra = [
        m.run.type,
        m.run.distance_km != null ? `${m.run.distance_km} km` : '',
        m.run.avg_pace ? `${m.run.avg_pace}/km` : '',
        m.run.avg_hr != null ? `${m.run.avg_hr} bpm` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      rows.push(
        `<div class="chart-tooltip-row"><span class="dot dot-run"></span><span>Run RPE <strong style="color:${rColor}">${m.run.rpe}</strong>/10</span></div>` +
          (extra ? `<div class="chart-tooltip-sub">${escapeHtml(extra)}</div>` : '')
      );
    }

    if (m.gym?.rpe != null) {
      const gColor = rpeColor(m.gym.rpe, 'gym');
      const splitHtml = formatRpeSplitHtml(m.gym.rpeSplit, ', ');
      const gymVol = [
        m.gym.sets ? `${m.gym.sets} sets` : '',
        m.gym.volume_kg ? formatWeight(m.gym.volume_kg) : '',
        m.gym.duration_min != null ? `${m.gym.duration_min} min` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      rows.push(
        `<div class="chart-tooltip-row"><span class="dot dot-gym"></span><span>Gym RPE <strong style="color:${gColor}">${m.gym.rpe}</strong>/10</span></div>` +
          (splitHtml ? `<div class="chart-tooltip-sub">${splitHtml}</div>` : '') +
          (gymVol ? `<div class="chart-tooltip-sub">${escapeHtml(gymVol)}</div>` : '')
      );
    }

    if (m.pains.length) {
      const painBits = m.pains
        .map((p) => `${escapeHtml(p.label)} <strong style="color:${painColor(p.value)}">${p.value}</strong>/10`)
        .join(', ');
      rows.push(`<div class="chart-tooltip-row"><span class="dot dot-pain"></span><span>${painBits}</span></div>`);
    }

    const checkin = m.day.checkin || {};
    const checkinBits = [];
    if (checkin.sleep_h != null) checkinBits.push(`Sleep ${checkin.sleep_h}h`);
    if (checkin.rested != null) checkinBits.push(`Rested ${checkin.rested}/10`);
    if (checkinBits.length) {
      rows.push(`<div class="chart-tooltip-row"><span>${escapeHtml(checkinBits.join(' · '))}</span></div>`);
    }

    if (!rows.length) {
      rows.push('<div class="chart-tooltip-row">No RPE or pain logged</div>');
    }

    return `<div class="chart-tooltip-date">${header}</div>${rows.join('')}`;
  };

  const setActive = (idx) => {
    if (idx === activeIdx) return;
    activeIdx = idx;

    dots.forEach((dot) => {
      const match = Number(dot.dataset.idx) === idx;
      dot.setAttribute('r', match ? '6' : '4');
      dot.setAttribute('stroke', match ? 'var(--surface)' : 'none');
      dot.setAttribute('stroke-width', match ? '2' : '0');
    });

    if (idx < 0) {
      crosshair.setAttribute('visibility', 'hidden');
      tooltip.classList.remove('visible');
      return;
    }

    const m = dayMeta[idx];
    crosshair.setAttribute('x1', m.x);
    crosshair.setAttribute('x2', m.x);
    crosshair.setAttribute('visibility', 'visible');

    tooltip.innerHTML = buildTooltipHtml(m);
    tooltip.classList.add('visible');

    const boxRect = el.getBoundingClientRect();
    const pxX = (m.x / width) * boxRect.width;
    const tipW = tooltip.offsetWidth || 170;
    const placeLeft = pxX + tipW + 18 > boxRect.width;
    const left = placeLeft ? Math.max(4, pxX - tipW - 12) : Math.min(boxRect.width - tipW - 4, pxX + 12);
    tooltip.style.transform = `translate(${Math.round(left)}px, 12px)`;
  };

  hitEl.addEventListener('pointermove', (e) => {
    const rect = svgEl.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * width;
    let nearest = 0;
    let minDist = Infinity;
    for (let i = 0; i < dayMeta.length; i++) {
      const dist = Math.abs(dayMeta[i].x - svgX);
      if (dist < minDist) {
        minDist = dist;
        nearest = i;
      }
    }
    setActive(nearest);
  });

  hitEl.addEventListener('pointerleave', () => setActive(-1));
}

function capitalize(str) {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function getGymSubBadges(gym) {
  const tags = [];
  const text = `${gym.focus || ''} ${(gym.exercises || []).map((e) => `${e.name} ${e.sets}`).join(' ')}`.toLowerCase();
  if (/(calisthenics|lever|pull-?up|chin-?up|handstand|hspu|pistol|muscle-?up|planche|human\s+flag|sphinx)/.test(text)) {
    tags.push('Calisthenics');
  }
  if (/(dumbbell|barbell|machine|cable|goblet|\d+\s*kg)/.test(text)) {
    tags.push('Weights');
  }
  if (/(rehab|rotator|deload|shoulder\s+test)/.test(text)) {
    tags.push('Rehab');
  }
  return tags;
}

function renderLogRow(item) {
  const { day, kind, entry } = item;
  const checkinBits = [];
  if (day.checkin.sleep_h != null) checkinBits.push(escapeHtml(`Sleep ${day.checkin.sleep_h}h`));
  if (day.checkin.rested != null) checkinBits.push(escapeHtml(`Rested ${day.checkin.rested}/10`));
  for (const p of getDayPains(day.checkin)) {
    checkinBits.push(`${escapeHtml(p.label)} <strong style="color:${painColor(p.value)}">${escapeHtml(p.value)}/10</strong>`);
  }
  if (day.checkin.satiety) checkinBits.push(escapeHtml(`Fuel: ${day.checkin.satiety}`));
  const checkinHtml = checkinBits.length ? checkinBits.join(', ') : '<span class="muted">—</span>';
  const dateLabel = escapeHtml(formatShortDate(day.date));

  if (kind === 'run') {
    const run = entry;
    const hrText =
      run.avg_hr != null
        ? `${run.avg_hr}${run.max_hr != null ? `/${run.max_hr}` : ''} bpm`
        : run.max_hr != null
          ? `max ${run.max_hr} bpm`
          : '';
    const runTypeBadge = run.type ? `<span class="badge badge-sub">${escapeHtml(capitalize(run.type))}</span>` : '';
    return `
      <tr>
        <td title="${escapeHtml(day.date)}"><strong style="white-space:nowrap">${dateLabel}</strong><br><span class="muted">${escapeHtml(day.weekday)}</span></td>
        <td><div class="badge-stack"><span class="badge badge-run">Run</span>${runTypeBadge}</div></td>
        <td>${escapeHtml(run.planned || '—')}</td>
        <td>${run.distance_km != null ? `${run.distance_km} km` : '—'}${run.avg_pace ? `<br><span class="muted">${escapeHtml(run.avg_pace)}/km</span>` : ''}${hrText ? `<br><span class="muted">${escapeHtml(hrText)}</span>` : ''}</td>
        <td>${run.rpe != null ? `<strong style="color:${rpeColor(run.rpe, 'run', run.type)}">${run.rpe}</strong>/10` : '—'}</td>
        <td>${checkinHtml}</td>
        <td>
          ${escapeHtml(run.notes || '')}
          ${run.coach_feedback ? `<div class="coach-note">Jakub: "${escapeHtml(run.coach_feedback)}"</div>` : ''}
        </td>
      </tr>`;
  }

  const gym = entry;
  const exList = (gym.exercises || []).map((e) => `${e.name} (${e.sets})`).join('; ');
  const volBits = [];
  if (gym.sets) volBits.push(`${gym.sets} sets`);
  if (gym.volume_kg) volBits.push(formatWeight(gym.volume_kg));
  if (gym.duration_min != null) volBits.push(`${gym.duration_min} min`);
  const splitHtml = formatRpeSplitHtml(gym.rpeSplit, ', ');
  const gymSubBadges = getGymSubBadges(gym)
    .map((tag) => `<span class="badge badge-sub">${escapeHtml(tag)}</span>`)
    .join('');
  return `
    <tr>
      <td title="${escapeHtml(day.date)}"><strong style="white-space:nowrap">${dateLabel}</strong><br><span class="muted">${escapeHtml(day.weekday)}</span></td>
      <td><div class="badge-stack"><span class="badge badge-gym">Gym</span>${gymSubBadges}</div></td>
      <td><strong>${escapeHtml(gym.focus || 'Strength')}</strong>${exList ? `<br><span class="muted">${escapeHtml(exList)}</span>` : ''}</td>
      <td>${volBits.length ? volBits.map((b, i) => (i === 0 ? escapeHtml(b) : `<br><span class="muted">${escapeHtml(b)}</span>`)).join('') : '—'}</td>
      <td>${gym.rpe != null ? `<strong style="color:${rpeColor(gym.rpe, 'gym')}">${gym.rpe}</strong>/10` : '—'}${splitHtml ? `<br><span class="muted">${splitHtml}</span>` : ''}</td>
      <td>${checkinHtml}</td>
      <td>${escapeHtml(gym.notes || '')}</td>
    </tr>`;
}

function renderLogTable(days, state) {
  const tbody = document.getElementById('log-tbody');
  const paginationEl = document.getElementById('log-pagination');
  const tableWrap = tbody.closest('.table-wrap');

  const items = [];
  for (let i = days.length - 1; i >= 0; i--) {
    const day = days[i];
    if (state.filter === 'all' || state.filter === 'run') {
      for (const run of day.runs) items.push({ day, kind: 'run', entry: run });
    }
    if (state.filter === 'all' || state.filter === 'gym') {
      for (const gym of day.gyms) items.push({ day, kind: 'gym', entry: gym });
    }
  }

  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
  state.page = Math.min(Math.max(1, state.page), totalPages);

  const start = (state.page - 1) * state.pageSize;
  const pageItems = items.slice(start, start + state.pageSize);

  tbody.innerHTML = pageItems.length
    ? pageItems.map(renderLogRow).join('')
    : '<tr><td colspan="7" class="empty-state">No matching sessions logged yet.</td></tr>';

  if (tableWrap) tableWrap.scrollTop = 0;

  if (!paginationEl) return;
  if (total === 0) {
    paginationEl.innerHTML = '';
    return;
  }

  const from = start + 1;
  const to = Math.min(start + pageItems.length, total);
  paginationEl.innerHTML = `
    <span class="muted">Showing ${from}–${to} of ${total} sessions</span>
    <div class="pagination-controls">
      <button type="button" class="btn-secondary" id="log-prev" ${state.page <= 1 ? 'disabled' : ''}>Prev</button>
      <span class="muted">Page ${state.page} / ${totalPages}</span>
      <button type="button" class="btn-secondary" id="log-next" ${state.page >= totalPages ? 'disabled' : ''}>Next</button>
    </div>`;

  document.getElementById('log-prev')?.addEventListener('click', () => {
    if (state.page > 1) {
      state.page -= 1;
      renderLogTable(days, state);
    }
  });
  document.getElementById('log-next')?.addEventListener('click', () => {
    if (state.page < totalPages) {
      state.page += 1;
      renderLogTable(days, state);
    }
  });
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
