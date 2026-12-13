#!/usr/bin/env node
/**
 * 🐛 Bug Hunt: a community debugging game played through GitHub Issues.
 *
 * Every visitor "runs the tests" on one file of the codebase (a cell on a 6x6 grid).
 * A file either has a bug (🐛 squashed!) or passes and reports how many bugs are in
 * the neighbouring files, minesweeper-style. Find every bug and the release ships,
 * crediting everyone who helped, and a fresh codebase is generated.
 *
 * Usage:
 *   node game/bughunt.js            apply the move in ISSUE_TITLE by ISSUE_USER
 *   node game/bughunt.js render     re-render the README section only
 *   node game/bughunt.js reset      start a fresh game (wipes state)
 *
 * No dependencies: runs on the Node that ships with GitHub's ubuntu runners.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const STATE_FILE = path.join(__dirname, 'state.json');
const README_FILE = path.join(ROOT, 'README.md');
const RESULT_FILE = process.env.RESULT_FILE || path.join(__dirname, '.result.md');
const REPO = process.env.REPO || 'Van5hdeep/Van5hdeep';

const COLS = 'ABCDEF';
const ROWS = 6;
const BUGS = 6;
const START = '<!-- BUGHUNT:START -->';
const END = '<!-- BUGHUNT:END -->';
const HINT = ['✅', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣'];
const FILES = ['auth.ts', 'api.js', 'utils.py', 'index.html', 'db.sql', 'cache.go', 'router.ts', 'main.rs', 'app.jsx', 'config.yml'];

// ---------- helpers ----------
const allCells = () => [...COLS].flatMap((c) => Array.from({ length: ROWS }, (_, i) => `${c}${i + 1}`));
// Light obfuscation so the bug positions aren't readable at a glance in state.json.
const hide = (cells) => Buffer.from(cells.map((c) => c.split('').reverse().join('')).join('.')).toString('base64');
const unhide = (s) => Buffer.from(s, 'base64').toString().split('.').map((c) => c.split('').reverse().join(''));

function neighbours(cell) {
  const c = COLS.indexOf(cell[0]);
  const r = Number(cell.slice(1));
  const out = [];
  for (let dc = -1; dc <= 1; dc++)
    for (let dr = -1; dr <= 1; dr++) {
      if (!dc && !dr) continue;
      const nc = c + dc, nr = r + dr;
      if (nc >= 0 && nc < COLS.length && nr >= 1 && nr <= ROWS) out.push(`${COLS[nc]}${nr}`);
    }
  return out;
}

function newBoard(release) {
  const cells = allCells();
  for (let i = cells.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  return {
    release,
    codename: FILES[crypto.randomInt(FILES.length)],
    hidden: hide(cells.slice(0, BUGS)),
    revealed: {},
    contributors: [],
    tests: 0,
    started: new Date().toISOString().slice(0, 10),
  };
}

function freshState() {
  return { totalMoves: 0, players: {}, log: [], shipped: [], board: newBoard(1) };
}

const loadState = () => (fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : freshState());
const saveState = (s) => fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2) + '\n');

// ---------- game logic ----------
function play(state, rawTitle, rawUser) {
  const user = String(rawUser || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 39) || 'anonymous';
  const m = /^bughunt\|test\|([A-Fa-f][1-6])$/.exec(String(rawTitle || '').trim());
  if (!m) return { changed: false, msg: `🤔 I couldn't read that move. Use the links on [the profile](https://github.com/${REPO}) to play.` };

  const cell = m[1].toUpperCase();
  const b = state.board;
  if (b.revealed[cell] !== undefined)
    return { changed: false, msg: `🔁 \`${cell}\` was already tested in release v${b.release}. [Pick another file](https://github.com/${REPO}#bug-hunt).` };

  const bugs = new Set(unhide(b.hidden));
  const p = (state.players[user] ||= { bugs: 0, tests: 0 });
  p.tests++;
  b.tests++;
  state.totalMoves++;
  if (!b.contributors.includes(user)) b.contributors.push(user);

  let msg;
  if (bugs.has(cell)) {
    b.revealed[cell] = 'bug';
    p.bugs++;
    msg = `🐛 **Bug squashed!** @${user} found a bug hiding in \`${cell}\`.`;
    state.log.unshift(`🐛 @${user} squashed a bug in \`${cell}\``);
  } else {
    // Flood-reveal clean areas, like minesweeper.
    const queue = [cell];
    while (queue.length) {
      const c = queue.shift();
      if (b.revealed[c] !== undefined || bugs.has(c)) continue;
      const n = neighbours(c).filter((x) => bugs.has(x)).length;
      b.revealed[c] = n;
      if (n === 0) queue.push(...neighbours(c));
    }
    const n = b.revealed[cell];
    msg = n === 0
      ? `✅ **Tests passed!** \`${cell}\` is clean and so is everything around it. The surrounding files were auto-cleared.`
      : `✅ **Tests passed** on \`${cell}\`, but the logs show **${n}** bug${n > 1 ? 's' : ''} in the neighbouring files…`;
    state.log.unshift(`🧪 @${user} tested \`${cell}\`: ${n === 0 ? 'all clear' : `${n} bug${n > 1 ? 's' : ''} nearby`}`);
  }

  const found = Object.values(b.revealed).filter((v) => v === 'bug').length;
  if (found === BUGS) {
    const shipped = { release: b.release, contributors: b.contributors, tests: b.tests, date: new Date().toISOString().slice(0, 10) };
    state.shipped.unshift(shipped);
    state.shipped = state.shipped.slice(0, 20);
    state.log.unshift(`🚀 Release v${b.release} shipped by ${b.contributors.length} contributor${b.contributors.length > 1 ? 's' : ''}`);
    msg += `\n\n🚀 **That was the last bug: release v${b.release} has shipped!** Thanks to ${b.contributors.map((u) => '@' + u).join(', ')}. A new codebase is ready for testing.`;
    state.board = newBoard(b.release + 1);
  } else {
    msg += `\n\n🐛 Bugs found: **${found}/${BUGS}** in release v${b.release}.`;
  }
  state.log = state.log.slice(0, 6);
  msg += `\n\n[⬅️ Back to the board](https://github.com/${REPO}#bug-hunt). Thanks for playing! ⭐`;
  return { changed: true, msg };
}

// ---------- rendering ----------
function moveLink(cell) {
  const title = encodeURIComponent(`bughunt|test|${cell}`);
  const body = encodeURIComponent(
    `🧪 Running the test suite on \`${cell}\`…\n\n👉 **Just press "Create" / "Submit new issue".** The bot plays your move and updates the board in about 30 seconds.`
  );
  return `https://github.com/${REPO}/issues/new?title=${title}&body=${body}`;
}

function render(state) {
  const b = state.board;
  const found = Object.values(b.revealed).filter((v) => v === 'bug').length;
  const L = [];
  L.push(`<p align="center"><b>A community debugging game.</b> Every visitor runs the tests on one file. Find all <b>${BUGS} bugs</b> to ship the release! 🚀</p>`);
  L.push('');
  L.push(`<p align="center">`);
  L.push(`  <img src="https://img.shields.io/badge/release-v${b.release}.0--beta-8B5CF6?style=flat-square&labelColor=0D1117"/>`);
  L.push(`  <img src="https://img.shields.io/badge/bugs_found-${found}%2F${BUGS}-22D3EE?style=flat-square&labelColor=0D1117"/>`);
  L.push(`  <img src="https://img.shields.io/badge/tests_run-${state.totalMoves}-6366F1?style=flat-square&labelColor=0D1117"/>`);
  L.push(`  <img src="https://img.shields.io/badge/releases_shipped-${state.shipped.length}-22C55E?style=flat-square&labelColor=0D1117"/>`);
  L.push(`</p>`);
  L.push('');
  L.push(`<div align="center">`);
  L.push('');
  L.push(`| | ${[...COLS].join(' | ')} |`);
  L.push(`|:-:|${[...COLS].map(() => ':-:').join('|')}|`);
  for (let r = 1; r <= ROWS; r++) {
    const row = [...COLS].map((c) => {
      const cell = `${c}${r}`;
      const v = b.revealed[cell];
      if (v === 'bug') return '🐛';
      if (v !== undefined) return HINT[v];
      return `[📄](${moveLink(cell)} "Run tests on ${cell}")`;
    });
    L.push(`| **${r}** | ${row.join(' | ')} |`);
  }
  L.push('');
  L.push(`<sub>📄 untested file · ✅ clean · 1️⃣–8️⃣ bugs in neighbouring files · 🐛 squashed bug</sub>`);
  L.push('');
  L.push(`</div>`);
  L.push('');
  L.push(`<details><summary><b>🕹️ How to play</b></summary>`);
  L.push('');
  L.push(`1. Click any 📄 file on the board. This opens a pre-filled GitHub issue.`);
  L.push(`2. Press **Create**. A GitHub Action runs the "tests" and updates this board in about 30s.`);
  L.push(`3. Numbers tell you how many bugs hide in the 8 surrounding files. Use them to hunt bugs down!`);
  L.push(`4. When all ${BUGS} bugs are squashed, the release ships and every contributor gets credited. ✨`);
  L.push('');
  L.push(`<sub>The game is open source: see [\`game/bughunt.js\`](game/bughunt.js).</sub>`);
  L.push(`</details>`);
  L.push('');

  const top = Object.entries(state.players).sort((a, z) => z[1].bugs - a[1].bugs || z[1].tests - a[1].tests).slice(0, 5);
  L.push(`<table align="center"><tr><td valign="top" width="50%">`);
  L.push('');
  L.push(`**🏆 Top Bug Hunters**`);
  L.push('');
  if (top.length) {
    L.push(`| # | Developer | 🐛 | 🧪 |`);
    L.push(`|:-:|:--|:-:|:-:|`);
    const medal = ['🥇', '🥈', '🥉', '4', '5'];
    top.forEach(([u, s], i) => L.push(`| ${medal[i]} | [@${u}](https://github.com/${u}) | ${s.bugs} | ${s.tests} |`));
  } else L.push(`_No hunters yet. Be the first!_`);
  L.push('');
  L.push(`</td><td valign="top" width="50%">`);
  L.push('');
  L.push(`**📜 Recent Activity**`);
  L.push('');
  if (state.log.length) state.log.slice(0, 5).forEach((l) => L.push(`- ${l}`));
  else L.push(`_Waiting for the first test run…_`);
  if (state.shipped.length) {
    const s = state.shipped[0];
    L.push('');
    L.push(`**🚀 Last release:** v${s.release} · ${s.date} · ${s.contributors.length} contributor${s.contributors.length > 1 ? 's' : ''}`);
  }
  L.push('');
  L.push(`</td></tr></table>`);
  return L.join('\n');
}

function writeReadme(state) {
  const readme = fs.readFileSync(README_FILE, 'utf8');
  const a = readme.indexOf(START), z = readme.indexOf(END);
  if (a < 0 || z < a) throw new Error('BUGHUNT markers not found in README.md');
  fs.writeFileSync(README_FILE, readme.slice(0, a + START.length) + '\n' + render(state) + '\n' + readme.slice(z));
}

// ---------- main ----------
const mode = process.argv[2];
if (mode === 'reset') {
  const s = freshState();
  saveState(s);
  writeReadme(s);
} else if (mode === 'render') {
  writeReadme(loadState());
} else {
  const state = loadState();
  const { changed, msg } = play(state, process.env.ISSUE_TITLE, process.env.ISSUE_USER);
  if (changed) {
    saveState(state);
    writeReadme(state);
  }
  fs.writeFileSync(RESULT_FILE, msg + '\n');
  console.log(msg);
}

module.exports = { neighbours, hide, unhide };
