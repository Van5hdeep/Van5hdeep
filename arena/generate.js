#!/usr/bin/env node
/**
 * DEV COMBAT: three original pixel-art fighters powered by live GitHub activity.
 *
 *   EMBER (fire)      commits this week + current streak
 *   FROST (ice)       issues closed + pull requests opened/merged this week
 *   VOLT  (lightning) deployments + releases shipped this week
 *
 * Usage:  GITHUB_TOKEN=... node arena/generate.js [out.svg]
 *         node arena/generate.js out.svg --demo     (sample numbers, no API calls)
 * No dependencies: needs Node 18+ for fetch.
 */
const fs = require('fs');
const path = require('path');

const LOGIN = process.env.ARENA_USER || 'Van5hdeep';
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
const OUT = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist/dev-combat.svg';
const DEMO = process.argv.includes('--demo');
const SKIP_REPOS = new Set([`${LOGIN}/${LOGIN}`.toLowerCase()]); // the profile repo's own bot activity
const GOALS = { ember: 25, frost: 8, volt: 10 }; // weekly targets for a full power bar

// ───────────────────────────── data ─────────────────────────────
const DAY = 864e5;
const now = new Date();
const weekStart = new Date(now - 7 * DAY);
const prevStart = new Date(now - 14 * DAY);
const isoDay = (d) => d.toISOString().slice(0, 10);

async function gh(url, body) {
  const res = await fetch(url.startsWith('http') ? url : `https://api.github.com${url}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'dev-combat',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${res.status} ${url}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function fetchStats() {
  const skip = [...SKIP_REPOS].map((r) => `-repo:${r}`).join(' ');
  const q = `query($login:String!,$from:DateTime!,$to:DateTime!,$pfrom:DateTime!,$yfrom:DateTime!,
      $ci:String!,$pci:String!,$pm:String!,$ppm:String!){
    user(login:$login){
      week: contributionsCollection(from:$from,to:$to){ totalCommitContributions totalPullRequestContributions }
      prev: contributionsCollection(from:$pfrom,to:$from){ totalCommitContributions totalPullRequestContributions }
      year: contributionsCollection(from:$yfrom,to:$to){ contributionCalendar{ weeks{ contributionDays{ date contributionCount } } } }
    }
    closed: search(query:$ci,type:ISSUE){ issueCount }
    pclosed: search(query:$pci,type:ISSUE){ issueCount }
    merged: search(query:$pm,type:ISSUE){ issueCount }
    pmerged: search(query:$ppm,type:ISSUE){ issueCount }
  }`;
  const w = isoDay(weekStart), p = isoDay(prevStart);
  const { data, errors } = await gh('/graphql', {
    query: q,
    variables: {
      login: LOGIN,
      from: weekStart.toISOString(),
      to: now.toISOString(),
      pfrom: prevStart.toISOString(),
      yfrom: new Date(now - 365 * DAY).toISOString(),
      ci: `user:${LOGIN} is:issue is:closed closed:>=${w} ${skip}`,
      pci: `user:${LOGIN} is:issue is:closed closed:${p}..${w} ${skip}`,
      pm: `author:${LOGIN} is:pr is:merged merged:>=${w}`,
      ppm: `author:${LOGIN} is:pr is:merged merged:${p}..${w}`,
    },
  });
  if (errors) throw new Error(JSON.stringify(errors).slice(0, 300));
  const u = data.user;

  // Current streak from the contribution calendar (today may still be empty).
  const days = u.year.contributionCalendar.weeks.flatMap((x) => x.contributionDays).sort((a, b) => (a.date < b.date ? 1 : -1));
  let streak = 0;
  for (let i = 0; i < days.length; i++) {
    if (days[i].contributionCount > 0) streak++;
    else if (i === 0) continue;
    else break;
  }

  // Ships: deployments (e.g. Vercel) + releases in repos pushed during the last two weeks.
  const repos = (await gh(`/users/${LOGIN}/repos?per_page=100&type=owner&sort=pushed`)).filter(
    (r) => !r.fork && new Date(r.pushed_at) >= prevStart && !SKIP_REPOS.has(r.full_name.toLowerCase())
  );
  let ships = 0, prevShips = 0;
  const inWeek = (t) => new Date(t) >= weekStart;
  const inPrev = (t) => new Date(t) >= prevStart && new Date(t) < weekStart;
  await Promise.all(
    repos.map(async (r) => {
      const [deps, rels] = await Promise.all([
        gh(`/repos/${r.full_name}/deployments?per_page=100`).catch(() => []),
        gh(`/repos/${r.full_name}/releases?per_page=30`).catch(() => []),
      ]);
      for (const d of deps) { if (inWeek(d.created_at)) ships++; else if (inPrev(d.created_at)) prevShips++; }
      for (const x of rels) { const t = x.published_at || x.created_at; if (inWeek(t)) ships++; else if (inPrev(t)) prevShips++; }
    })
  );

  return {
    ember: { value: u.week.totalCommitContributions, prev: u.prev.totalCommitContributions, streak },
    frost: {
      value: data.closed.issueCount + data.merged.issueCount + u.week.totalPullRequestContributions,
      prev: data.pclosed.issueCount + data.pmerged.issueCount + u.prev.totalPullRequestContributions,
      issues: data.closed.issueCount,
      prs: u.week.totalPullRequestContributions,
      merged: data.merged.issueCount,
    },
    volt: { value: ships, prev: prevShips, repos: repos.length },
  };
}

const demoStats = () => ({
  ember: { value: 31, prev: 22, streak: 9 },
  frost: { value: 5, prev: 6, issues: 2, prs: 2, merged: 1 },
  volt: { value: 7, prev: 3, repos: 4 },
});

// ───────────────────────────── sprites ─────────────────────────────
// Original fighters, 20x26 pixel grids. '.' is transparent; other chars map to the palette.
const BODY = [
  '.ss.....KnnK.....ss.',
  'ssss..KKBBBBKK..ssss',
  '.ssB.KBBBBBBBBK.Bss.',
  '..BBKBBBbBBbBBBKBB..',
  '...BBBBBbBBbBBBBB...',
  '....KBBBbbbbBBBK....',
  '.....KBBBBBBBBK.....',
  '.....WWWWWWWWWW.....',
  '.....WWWwWWwWWW.....',
  '.....PPPPPPPPPP.....',
  '....PPPPP..PPPPP....',
  '....PPPP....PPPP....',
  '...PPPP......PPPP...',
  '...PPP........PPP...',
  '..PPPP........PPPP..',
  '..FFFF........FFFF..',
  '.FFFFF........FFFFF.',
];

const FIGHTERS = {
  ember: {
    name: 'EMBER', title: 'Commit Inferno', element: 'fire',
    head: [
      '....y...o..y...o....',
      '...yoy.oyo.oyo.y....',
      '.....oooooooooo.....',
      '.....RRRRRRRRRR.....',
      '.....nnnnnnnnnn.....',
      '.....nEEnnnnEEn.....',
      '.....MMMMMMMMMM.....',
      '......MMMMMMMM......',
      '.......KnnnnK.......',
    ],
    pal: { y: '#FDE047', o: '#F97316', R: '#DC2626', n: '#F2C29B', E: '#FB923C', M: '#7F1D1D', K: '#1C1917', B: '#EA580C', b: '#9A3412', s: '#F2C29B', W: '#1C1917', w: '#FDE047', P: '#431407', F: '#292524' },
    accent: '#F97316', accent2: '#FDE047',
  },
  frost: {
    name: 'FROST', title: 'Bug Freeze', element: 'ice',
    head: [
      '....c....c....c.....',
      '....cc..ccc..cc.....',
      '.....HHHHHHHHHH.....',
      '....HHHHHHHHHHHH....',
      '....HhEEhhhhEEhH....',
      '....HhhhhhhhhhhH....',
      '.....HHhhhhhhHH.....',
      '......HHHHHHHH......',
      '.......KnnnnK.......',
    ],
    pal: { c: '#E0F2FE', H: '#7DD3FC', h: '#0C4A6E', E: '#F0F9FF', K: '#082F49', n: '#BAE6FD', B: '#38BDF8', b: '#0369A1', s: '#E0F2FE', W: '#F0F9FF', w: '#7DD3FC', P: '#0C4A6E', F: '#E0F2FE' },
    accent: '#38BDF8', accent2: '#E0F2FE',
  },
  volt: {
    name: 'VOLT', title: 'Deploy Strike', element: 'lightning',
    head: [
      '.........HH.........',
      '.......HHHHHH.......',
      '......HHHHHHHH......',
      '.....HHKKKKKKHH.....',
      '.....HKEEKKEEKH.....',
      '.....HKKKKKKKKH.....',
      '.....HHKKzzKKHH.....',
      '......HHHHHHHH......',
      '.......KnnnnK.......',
    ],
    pal: { H: '#6D28D9', K: '#0F0A1E', E: '#67E8F9', z: '#FACC15', n: '#C4B5FD', B: '#7C3AED', b: '#4C1D95', s: '#C4B5FD', W: '#FACC15', w: '#0F0A1E', P: '#5B21B6', F: '#1E1B4B' },
    accent: '#A78BFA', accent2: '#67E8F9',
  },
};

const PX = 6;
function sprite(f) {
  const rows = [...f.head, ...BODY];
  let out = '';
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      let run = 1;
      while (x + run < row.length && row[x + run] === ch) run++;
      if (ch !== '.' && f.pal[ch]) out += `<rect x="${x * PX}" y="${y * PX}" width="${run * PX}" height="${PX}" fill="${f.pal[ch]}"/>`;
      x += run;
    }
  });
  return { svg: out, w: 20 * PX, h: rows.length * PX };
}

// ───────────────────────────── effects ─────────────────────────────
// Effect intensity scales with the stat, so a busy week literally looks more powerful.
const rnd = (() => { let s = 7; return () => ((s = (s * 9301 + 49297) % 233280) / 233280); })();

function fireFx(n, w, h) {
  let out = '';
  const count = Math.min(16, 3 + n);
  for (let i = 0; i < count; i++) {
    const x = 10 + rnd() * (w - 20), r = 3 + rnd() * 4, d = (1.2 + rnd() * 1.4).toFixed(2), delay = (rnd() * 2).toFixed(2);
    out += `<circle class="flame" cx="${x.toFixed(1)}" cy="${h - 10}" r="${r.toFixed(1)}" fill="${i % 3 ? '#F97316' : '#FDE047'}" style="animation-duration:${d}s;animation-delay:-${delay}s"/>`;
  }
  return out;
}

function iceFx(n, w, h) {
  let out = '';
  const count = Math.min(14, 3 + n * 2);
  for (let i = 0; i < count; i++) {
    const x = rnd() * w, y = rnd() * h * 0.8, d = (3 + rnd() * 3).toFixed(2), delay = (rnd() * 4).toFixed(2), s = 3 + rnd() * 3;
    out += `<g class="snow" style="animation-duration:${d}s;animation-delay:-${delay}s"><path d="M${x} ${y - s}V${y + s}M${x - s} ${y}H${x + s}M${x - s * 0.7} ${y - s * 0.7}L${x + s * 0.7} ${y + s * 0.7}M${x + s * 0.7} ${y - s * 0.7}L${x - s * 0.7} ${y + s * 0.7}" stroke="#E0F2FE" stroke-width="1.4"/></g>`;
  }
  return out;
}

function boltFx(n, w, h) {
  let out = '';
  const count = Math.min(8, 1 + n);
  for (let i = 0; i < count; i++) {
    const x = 10 + rnd() * (w - 20);
    let y = 0, pts = `${x.toFixed(0)},0`;
    let cx = x;
    while (y < h * 0.7) { y += 12 + rnd() * 14; cx += (rnd() - 0.5) * 26; pts += ` ${cx.toFixed(0)},${y.toFixed(0)}`; }
    const d = (1.6 + rnd() * 2).toFixed(2), delay = (rnd() * 3).toFixed(2);
    out += `<polyline class="bolt" points="${pts}" fill="none" stroke="${i % 2 ? '#67E8F9' : '#FACC15'}" stroke-width="2.5" stroke-linejoin="round" style="animation-duration:${d}s;animation-delay:-${delay}s"/>`;
  }
  return out;
}

// ───────────────────────────── layout ─────────────────────────────
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function isoWeek(d) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  return Math.ceil(((t - new Date(Date.UTC(t.getUTCFullYear(), 0, 1))) / DAY + 1) / 7);
}

function delta(v, p) {
  if (!p) return v ? 'NEW' : '—';
  const pct = Math.round(((v - p) / p) * 100);
  return pct === 0 ? '±0%' : `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}%`;
}

function render(st) {
  const W = 960, H = 500;
  const keys = ['ember', 'frost', 'volt'];
  const ratio = (k) => st[k].value / GOALS[k];
  const best = keys.reduce((a, k) => (ratio(k) > ratio(a) ? k : a), keys[0]);
  const hasChamp = ratio(best) > 0;

  const lines = {
    ember: [`${st.ember.value} commits`, `${st.ember.streak}-day streak`],
    frost: [`${st.frost.issues ?? 0} issues closed`, `${st.frost.prs ?? 0} PRs · ${st.frost.merged ?? 0} merged`],
    volt: [`${st.volt.value} deploys + releases`, `across ${st.volt.repos} active repos`],
  };
  const fx = { ember: fireFx, frost: iceFx, volt: boltFx };

  let cols = '';
  keys.forEach((k, i) => {
    const f = FIGHTERS[k], s = sprite(f);
    const cx = 160 + i * 320, top = 110;
    const sx = cx - s.w / 2;
    const pct = Math.min(1, ratio(k));
    const barW = 220, bx = cx - barW / 2, by = top + s.h + 46;
    const maxed = st[k].value >= GOALS[k];
    const champ = hasChamp && k === best;
    cols += `
  <g>
    ${champ ? `<g class="champ"><rect x="${cx - 92}" y="${top - 30}" width="184" height="22" rx="4" fill="#FACC15"/><text x="${cx}" y="${top - 14}" class="t champ-t">★ FIGHTER OF THE WEEK ★</text></g>` : ''}
    <ellipse cx="${cx}" cy="${top + s.h + 4}" rx="70" ry="9" fill="${f.accent}" opacity="0.25"/>
    <g transform="translate(${sx} ${top})">
      <g class="fx">${fx[k](st[k].value, s.w, s.h)}</g>
      <g class="idle" style="animation-delay:-${i * 0.3}s">${s.svg}</g>
    </g>
    <text x="${cx}" y="${top + s.h + 30}" class="t name" fill="${f.accent}">${f.name}</text>
    <rect x="${bx - 2}" y="${by - 2}" width="${barW + 4}" height="18" rx="3" fill="#0B0B12" stroke="#3F3F46"/>
    <rect x="${bx}" y="${by}" width="${Math.max(2, barW * pct).toFixed(1)}" height="14" rx="2" fill="url(#g-${k})" class="bar"/>
    <text x="${cx}" y="${by + 11}" class="t bar-t">${Math.round(pct * 100)}% · GOAL ${GOALS[k]}/WK</text>
    <text x="${cx}" y="${by + 38}" class="t stat">${esc(lines[k][0])}</text>
    <text x="${cx}" y="${by + 56}" class="t sub">${esc(lines[k][1])}</text>
    <text x="${cx}" y="${by + 76}" class="t move" fill="${f.accent2}">${f.title.toUpperCase()} ${esc(delta(st[k].value, st[k].prev))}</text>
    ${maxed ? `<text x="${cx}" y="${by + 102}" class="t maxed">GOAL MAXED!</text>` : ''}
  </g>`;
  });

  const stamp = `${now.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges" role="img" aria-label="Dev Combat: ${LOGIN}'s GitHub activity this week">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0D1117"/><stop offset="0.75" stop-color="#140F26"/><stop offset="1" stop-color="#1E1238"/></linearGradient>
    <linearGradient id="title" x1="0" x2="1"><stop offset="0" stop-color="#F97316"/><stop offset="0.5" stop-color="#FDE047"/><stop offset="1" stop-color="#22D3EE"/></linearGradient>
    <linearGradient id="g-ember" x1="0" x2="1"><stop offset="0" stop-color="#DC2626"/><stop offset="1" stop-color="#FDE047"/></linearGradient>
    <linearGradient id="g-frost" x1="0" x2="1"><stop offset="0" stop-color="#0369A1"/><stop offset="1" stop-color="#E0F2FE"/></linearGradient>
    <linearGradient id="g-volt" x1="0" x2="1"><stop offset="0" stop-color="#6D28D9"/><stop offset="1" stop-color="#67E8F9"/></linearGradient>
  </defs>
  <style>
    .t{font-family:'Courier New',Consolas,monospace;font-weight:700;text-anchor:middle}
    .head{font-size:40px;letter-spacing:6px} .round{font-size:14px;fill:#A1A1AA;letter-spacing:3px}
    .name{font-size:22px;letter-spacing:4px} .bar-t{font-size:10px;fill:#fff;stroke:#0B0B12;stroke-width:2.5px;paint-order:stroke}
    .stat{font-size:14px;fill:#F4F4F5} .sub{font-size:12px;fill:#A1A1AA} .move{font-size:11px;letter-spacing:1px}
    .champ-t{font-size:11px;fill:#1C1917} .foot{font-size:11px;fill:#71717A}
    .maxed{font-size:18px;letter-spacing:3px;fill:#FACC15;stroke:#7C2D12;stroke-width:1;animation:flash 1.6s steps(2) infinite}
    .idle{animation:bob 1.2s steps(2) infinite}
    .flame{animation:rise 1.8s ease-out infinite}
    .snow{animation:drift 4s linear infinite}
    .bolt{opacity:0;animation:zap 2s steps(1) infinite}
    .champ{animation:pulse 1.4s ease-in-out infinite}
    .bar{animation:fill 1.4s ease-out}
    @keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}
    @keyframes rise{0%{transform:translateY(0) scale(1);opacity:.95}100%{transform:translateY(-150px) scale(.2);opacity:0}}
    @keyframes drift{0%{transform:translate(0,-20px);opacity:0}20%{opacity:1}100%{transform:translate(-14px,70px);opacity:0}}
    @keyframes zap{0%,82%{opacity:0}84%{opacity:1}88%{opacity:.2}91%{opacity:1}96%{opacity:0}}
    @keyframes flash{0%{opacity:1}50%{opacity:.25}}
    @keyframes pulse{0%,100%{opacity:1}50%{opacity:.7}}
    @keyframes fill{from{width:0}}
  </style>
  <rect width="${W}" height="${H}" rx="12" fill="url(#bg)"/>
  <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="12" fill="none" stroke="#30363D"/>
  <text x="${W / 2}" y="52" class="t head" fill="url(#title)">DEV COMBAT</text>
  <text x="${W / 2}" y="76" class="t round">ROUND ${isoWeek(now)} · LAST 7 DAYS · @${esc(LOGIN.toUpperCase())}</text>
  ${cols}
  <text x="${W / 2}" y="${H - 14}" class="t foot">powered by live GitHub data · ▲▼ vs previous 7 days · updated ${stamp}</text>
</svg>
`;
}

(async () => {
  let stats;
  if (DEMO) stats = demoStats();
  else {
    if (!TOKEN) throw new Error('Set GITHUB_TOKEN (or run with --demo).');
    stats = await fetchStats();
  }
  fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
  fs.writeFileSync(OUT, render(stats));
  console.log(JSON.stringify(stats));
  console.log(`wrote ${OUT}`);
})().catch((e) => { console.error(e); process.exit(1); });
