(async function initDashboard() {
  let data = window.SPORT_BRAIN_DATA;
  if (!data) {
    try {
      const res = await fetch('data.json');
      data = await res.json();
    } catch {
      document.getElementById('kpi-grid').innerHTML =
        '<div class="empty-state">No data found. Run <code>npm run build</code> to generate docs/data.js.</div>';
      return;
    }
  }

  // Theme toggle
  const toggleBtn = document.getElementById('theme-toggle');
  if (localStorage.getItem('sb-theme') === 'light') document.body.classList.add('light');
  toggleBtn.addEventListener('click', () => {
    document.body.classList.toggle('light');
    localStorage.setItem('sb-theme', document.body.classList.contains('light') ? 'light' : 'dark');
  });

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
  renderWeeklyVolumeChart(data.weekly);
  renderTrendChart(data.days);
  renderLogTable(data.days, 'all');

  document.querySelectorAll('.filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      renderLogTable(data.days, btn.dataset.filter);
    });
  });
})();

function renderKpis(data) {
  const s = data.summary;
  const latestWeek = data.weekly[data.weekly.length - 1];
  const cards = [
    {
      label: 'Total Run Volume',
      value: `${s.totalRunKm} km`,
      sub: `${s.totalRuns} runs logged`,
    },
    {
      label: 'Latest Week',
      value: latestWeek ? `${latestWeek.runKm} km` : '—',
      sub: latestWeek ? `${latestWeek.week} (${latestWeek.runs} runs, ${latestWeek.gyms} gym)` : 'No weeks yet',
    },
    {
      label: 'Gym Sessions',
      value: `${s.totalGyms}`,
      sub: s.avgGymRpe != null ? `Avg RPE ${s.avgGymRpe}/10` : 'No gym RPE yet',
    },
    {
      label: 'Avg Run RPE',
      value: s.avgRunRpe != null ? `${s.avgRunRpe}/10` : '—',
      sub: 'Subjective effort',
    },
    {
      label: 'Shoulder Pain',
      value: s.latestShoulderPain != null ? `${s.latestShoulderPain}/10` : '—',
      sub: s.latestShoulderPain != null && s.latestShoulderPain > 2 ? 'Deload / no push' : 'Latest check-in',
    },
    {
      label: 'Avg Restedness',
      value: s.avgRested != null ? `${s.avgRested}/10` : '—',
      sub: 'Morning readiness',
    },
  ];

  document.getElementById('kpi-grid').innerHTML = cards
    .map(
      (c) => `
      <div class="kpi-card">
        <div class="kpi-label">${escapeHtml(c.label)}</div>
        <div class="kpi-value">${escapeHtml(c.value)}</div>
        <div class="kpi-sub">${escapeHtml(c.sub)}</div>
      </div>`
    )
    .join('');
}

function renderWeeklyVolumeChart(weekly) {
  const el = document.getElementById('weekly-volume-chart');
  if (!weekly.length) {
    el.innerHTML = '<div class="empty-state">No weekly data yet.</div>';
    return;
  }

  const width = 520;
  const height = 220;
  const pad = { top: 24, right: 16, bottom: 34, left: 38 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const maxKm = Math.max(80, ...weekly.map((w) => w.runKm));
  const barGap = 14;
  const barW = Math.min(64, Math.max(20, innerW / weekly.length - barGap));

  const yFor = (km) => pad.top + innerH - (km / maxKm) * innerH;
  const gridLines = [0, 20, 40, 60, 80].filter((v) => v <= maxKm);

  const svg = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Weekly running volume">
      ${gridLines
        .map(
          (v) => `
          <line x1="${pad.left}" y1="${yFor(v)}" x2="${width - pad.right}" y2="${yFor(v)}"
                stroke="currentColor" stroke-opacity="0.12" stroke-dasharray="${v === 60 ? '4 4' : '0'}" />
          <text x="${pad.left - 8}" y="${yFor(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${v}</text>`
        )
        .join('')}
      ${weekly
        .map((w, i) => {
          const step = innerW / weekly.length;
          const x = pad.left + i * step + (step - barW) / 2;
          const y = yFor(w.runKm);
          const h = pad.top + innerH - y;
          return `
            <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="5" fill="var(--accent)" />
            <text x="${x + barW / 2}" y="${y - 6}" text-anchor="middle" font-size="11" font-weight="600" fill="var(--text)">${w.runKm} km</text>
            <text x="${x + barW / 2}" y="${height - 12}" text-anchor="middle" font-size="11" fill="var(--muted)">${w.week.slice(5)}</text>`;
        })
        .join('')}
    </svg>`;
  el.innerHTML = svg;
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
  const pad = { top: 20, right: 16, bottom: 34, left: 32 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const xFor = (i) =>
    recent.length === 1 ? pad.left + innerW / 2 : pad.left + (i / (recent.length - 1)) * innerW;
  const yFor = (val) => pad.top + innerH - (val / 10) * innerH;

  const seriesDefs = [
    {
      color: 'var(--accent)',
      points: recent
        .map((d, i) => (d.runs[0]?.rpe != null ? [xFor(i), yFor(d.runs[0].rpe), d.runs[0].rpe] : null))
        .filter(Boolean),
    },
    {
      color: 'var(--gym)',
      points: recent
        .map((d, i) => (d.gyms[0]?.rpe != null ? [xFor(i), yFor(d.gyms[0].rpe), d.gyms[0].rpe] : null))
        .filter(Boolean),
    },
    {
      color: 'var(--pain)',
      points: recent
        .map((d, i) =>
          d.checkin.shoulder_pain != null ? [xFor(i), yFor(d.checkin.shoulder_pain), d.checkin.shoulder_pain] : null
        )
        .filter(Boolean),
    },
  ];

  const svg = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="RPE and pain trend">
      ${[0, 2, 4, 6, 8, 10]
        .map(
          (v) => `
          <line x1="${pad.left}" y1="${yFor(v)}" x2="${width - pad.right}" y2="${yFor(v)}"
                stroke="currentColor" stroke-opacity="0.12" />
          <text x="${pad.left - 8}" y="${yFor(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${v}</text>`
        )
        .join('')}
      ${seriesDefs
        .map((s) => {
          if (!s.points.length) return '';
          const polyline =
            s.points.length > 1
              ? `<polyline fill="none" stroke="${s.color}" stroke-width="2.2" points="${s.points
                  .map((p) => `${p[0]},${p[1]}`)
                  .join(' ')}" />`
              : '';
          const dots = s.points
            .map(
              (p) =>
                `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="${s.color}"><title>${p[2]}/10</title></circle>`
            )
            .join('');
          return polyline + dots;
        })
        .join('')}
      ${recent
        .map((d, i) => {
          const showLabel = recent.length <= 8 || i % 2 === 0 || i === recent.length - 1;
          if (!showLabel) return '';
          return `<text x="${xFor(i)}" y="${height - 12}" text-anchor="middle" font-size="10" fill="var(--muted)">${d.date.slice(
            5
          )}</text>`;
        })
        .join('')}
    </svg>`;
  el.innerHTML = svg;
}

function renderLogTable(days, filter) {
  const tbody = document.getElementById('log-tbody');
  const rows = [];

  for (const day of [...days].reverse()) {
    const checkinBits = [];
    if (day.checkin.sleep_h != null) checkinBits.push(`Sleep ${day.checkin.sleep_h}h`);
    if (day.checkin.rested != null) checkinBits.push(`Rested ${day.checkin.rested}/10`);
    if (day.checkin.shoulder_pain != null) checkinBits.push(`Shoulder ${day.checkin.shoulder_pain}/10`);
    if (day.checkin.satiety) checkinBits.push(`Fuel: ${day.checkin.satiety}`);
    const checkinHtml = checkinBits.length ? escapeHtml(checkinBits.join(' · ')) : '<span class="muted">—</span>';

    if (filter === 'all' || filter === 'run') {
      for (const run of day.runs) {
        const hrText =
          run.avg_hr != null
            ? `${run.avg_hr}${run.max_hr != null ? `/${run.max_hr}` : ''} bpm`
            : run.max_hr != null
              ? `max ${run.max_hr} bpm`
              : '';
        rows.push(`
          <tr>
            <td><strong>${escapeHtml(day.date)}</strong><br><span class="muted">${escapeHtml(day.weekday)}</span></td>
            <td><span class="badge badge-run">Run · ${escapeHtml(run.type || 'run')}</span></td>
            <td>${escapeHtml(run.planned || '—')}</td>
            <td>${run.distance_km != null ? `${run.distance_km} km` : '—'}${run.avg_pace ? `<br><span class="muted">${escapeHtml(run.avg_pace)}/km</span>` : ''}${hrText ? `<br><span class="muted">${escapeHtml(hrText)}</span>` : ''}</td>
            <td>${run.rpe != null ? `<strong>${run.rpe}</strong>/10` : '—'}</td>
            <td>${checkinHtml}</td>
            <td>
              ${escapeHtml(run.notes || '')}
              ${run.coach_feedback ? `<div class="coach-note">Jakub: "${escapeHtml(run.coach_feedback)}"</div>` : ''}
            </td>
          </tr>`);
      }
    }

    if (filter === 'all' || filter === 'gym') {
      for (const gym of day.gyms) {
        const exList = (gym.exercises || []).map((e) => `${e.name} (${e.sets})`).join('; ');
        rows.push(`
          <tr>
            <td><strong>${escapeHtml(day.date)}</strong><br><span class="muted">${escapeHtml(day.weekday)}</span></td>
            <td><span class="badge badge-gym">Gym</span></td>
            <td><strong>${escapeHtml(gym.focus || 'Strength')}</strong>${exList ? `<br><span class="muted">${escapeHtml(exList)}</span>` : ''}</td>
            <td>${gym.duration_min != null ? `${gym.duration_min} min` : '—'}</td>
            <td>${gym.rpe != null ? `<strong>${gym.rpe}</strong>/10` : '—'}</td>
            <td>${checkinHtml}</td>
            <td>${escapeHtml(gym.notes || '')}</td>
          </tr>`);
      }
    }
  }

  tbody.innerHTML = rows.length
    ? rows.join('')
    : '<tr><td colspan="7" class="empty-state">No matching sessions logged yet.</td></tr>';
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
