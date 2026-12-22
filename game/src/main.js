// BotArena UI: five screens (Arena, Replay, Leaderboard, Compare, Developer)
// all driven by the real deterministic engine in duel-engine.js. No network,
// no external assets. Screenshot mode: ?shot=arena|replay|leaderboard|compare
// &seed=42 sets up a deterministic state (see shots.json).

import { runDuel, winnerName, START_CAPACITY } from './duel-engine.js';
import { BOT_REGISTRY, botById } from './bots.js';
import { runRoundRobin } from './leaderboard.js';
import { compareBotVersions } from './compare.js';
import { exportDuelLogJson, importDuelLogJson } from './duel-log-io.js';

const params = new URLSearchParams(location.search);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (Math.round(n * 10) / 10).toString();

const state = {
  tab: 'arena',
  arena: { a: 'taktik-v2', b: 'sprint', seed: '42', log: null, cursor: 0, playing: false, timer: null },
  replay: { a: 'taktik-v2', b: 'marge', seed: '42', log: null, cursor: 0, source: 'seed' },
  board: { seedCount: 20, baseSeed: 1000, result: null },
  compare: { x: 'taktik-v1', y: 'taktik-v2', baseSeed: 2000, seedCount: 10, result: null },
  dev: { message: '', importText: '' },
};

const flatRows = (log) => log.legs.flatMap((leg) => leg.results);
const botOptions = (selected) => BOT_REGISTRY.map((bot) =>
  `<option value="${bot.id}" ${bot.id === selected ? 'selected' : ''}>${esc(bot.name)}</option>`).join('');

function seedHashBanner(log) {
  return `<div class="banner">
    <div><div class="label">Seed</div><div class="bigseed">${esc(log.seed)}</div></div>
    <div><div class="label">Duel-log hash</div><div class="bighash">${esc(log.hash)}</div></div>
    <div class="rule">Same seed + same bots = identical log, every time.<br>
    Seat priority on equal bids: <b>Seat A</b>. Cost 3 pts/unit · start capacity ${START_CAPACITY} per leg.</div>
  </div>`;
}

// Bot-centric view after `cursor` revealed orders (0..60).
function viewAt(log, cursor) {
  const rows = flatRows(log);
  const legIndex = cursor > 30 ? 1 : 0;
  const leg = log.legs[legIndex];
  const inLeg = Math.min(cursor, 30) && cursor > 30 ? cursor - 30 : Math.min(cursor, 30);
  const last = inLeg > 0 ? leg.results[inLeg - 1] : null;
  const seatOf = (botId) => (leg.seatA === botId ? 'A' : 'B');
  const side = (bot) => {
    const seat = seatOf(bot.id);
    return {
      bot, seat,
      capacity: last ? (seat === 'A' ? last.capacityA : last.capacityB) : START_CAPACITY,
      legScore: last ? (seat === 'A' ? last.scoreA : last.scoreB) : 0,
      total: rows.slice(0, cursor).reduce((sum, r) => sum + (r.winnerBot === bot.id ? r.profit : 0), 0),
    };
  };
  return {
    legIndex, leg, inLeg,
    current: cursor > 0 ? rows[cursor - 1] : null,
    next: cursor < 60 ? rows[cursor] : null,
    a: side(log.botA), b: side(log.botB),
  };
}

function bidChip(row, seat) {
  const bid = seat === 'A' ? row.bidA : row.bidB;
  const valid = seat === 'A' ? row.validA : row.validB;
  const reason = seat === 'A' ? row.reasonA : row.reasonB;
  if (bid === null) return `<span class="bidchip invalid">PASS</span><div class="muted">${esc(reason)}</div>`;
  const cls = row.winnerSeat === seat ? 'win' : valid ? '' : 'invalid';
  return `<span class="bidchip ${cls}">${esc(bid)}</span><div class="muted">${esc(reason)}${row.winnerSeat === seat ? ` · +${row.profit} pts` : ''}</div>`;
}

function botCard(side, row) {
  const pct = Math.round((side.capacity / START_CAPACITY) * 100);
  return `<div class="card seat${side.seat}">
    <h3>Seat ${side.seat} ${side.seat === 'A' ? '· tie priority' : ''}</h3>
    <h2>${esc(side.bot.name)}</h2>
    <div class="score">${side.total} <span class="muted" style="font-size:16px">pts total · leg ${side.legScore}</span></div>
    <div class="muted">Capacity left: <b>${side.capacity}</b> / ${START_CAPACITY}</div>
    <div class="capbar"><i style="width:${pct}%"></i></div>
    ${row ? `<div class="muted">Bid this order</div>${bidChip(row, side.seat)}` : ''}
  </div>`;
}

function legTable(log, legIndex, cursor, clickable) {
  const leg = log.legs[legIndex];
  const rows = leg.results.map((r) => {
    const globalIndex = legIndex * 30 + r.order;
    const cls = globalIndex === cursor ? 'current' : globalIndex > cursor ? 'future' : '';
    const winner = r.winnerSeat === null ? '<span class="pill none">nobody</span>'
      : `<span class="pill ${r.winnerSeat.toLowerCase()}">${esc(r.winnerSeat === 'A' ? leg.seatAName : leg.seatBName)}</span>`;
    return `<tr class="${cls} ${clickable ? 'clickable' : ''}" ${clickable ? `data-act="jump" data-cursor="${globalIndex}"` : ''}>
      <td>#${r.order}</td><td>${r.size}u</td><td>≤${r.ceiling}</td><td>${r.cost}</td>
      <td>${esc(r.bidA ?? 'pass')}</td><td>${esc(r.bidB ?? 'pass')}</td><td>${winner}</td>
      <td>${r.profit ? '+' + r.profit : '—'}</td><td>${r.capacityA}/${r.capacityB}</td>
      <td>${r.scoreA}–${r.scoreB}</td></tr>`;
  }).join('');
  const revealed = Math.max(0, Math.min(30, cursor - legIndex * 30));
  const lastRow = revealed > 0 ? leg.results[revealed - 1] : null;
  const subtitle = revealed >= 30
    ? `Final leg score ${leg.scoreA}–${leg.scoreB} · capacity left ${leg.capacityA}/${leg.capacityB}`
    : revealed === 0 ? 'Not started yet — both bots at 24 capacity'
    : `After order #${revealed}: leg score ${lastRow.scoreA}–${lastRow.scoreB} · capacity left ${lastRow.capacityA}/${lastRow.capacityB}`;
  return `<div class="card"><h2>Leg ${legIndex + 1}: ${esc(leg.seatAName)} (Seat A) vs ${esc(leg.seatBName)} (Seat B)</h2>
    <div class="muted">${subtitle}</div>
    <table><tr><th>Order</th><th>Size</th><th>Ceil</th><th>Cost</th><th>Bid A</th><th>Bid B</th>
    <th>Winner</th><th>Profit</th><th>Cap A/B</th><th>Score</th></tr>${rows}</table></div>`;
}

function stepper(prefix, cursor, playing) {
  return `<button class="ghost" data-act="${prefix}-reset">⏮ Reset</button>
    <button class="ghost" data-act="${prefix}-back" ${cursor === 0 ? 'disabled' : ''}>◀ Step back</button>
    ${playing !== undefined ? `<button class="action" data-act="${prefix}-play">${playing ? '⏸ Pause' : '▶ Play'}</button>` : ''}
    <button class="ghost" data-act="${prefix}-fwd" ${cursor >= 60 ? 'disabled' : ''}>Step forward ▶</button>
    <input type="range" min="0" max="60" value="${cursor}" data-range="${prefix}" aria-label="Order">
    <span class="muted">Order ${cursor} / 60 (leg ${cursor > 30 ? 2 : 1})</span>`;
}

function duelStage(log, cursor) {
  const view = viewAt(log, cursor);
  const row = view.current;
  const orderCard = row ? `<div class="card"><h3>Leg ${row.leg} · Order #${row.order} of 30</h3>
      <div style="font-size:30px;font-weight:800">${row.size} units · ceiling ${row.ceiling} pts</div>
      <div class="muted">Cost ${row.cost} pts (3/unit) · max profit ${row.ceiling - row.cost} ·
      a valid bid is ${row.cost + 1}–${row.ceiling} with enough capacity</div>
      <div class="why">${esc(row.why)}</div>
      <div class="verdict">${cursor >= 60
        ? (log.winner === 'draw' ? `Draw ${log.totals.botA}–${log.totals.botB}`
          : `${esc(winnerName(log))} wins the duel ${log.totals.botA}–${log.totals.botB}`)
        : `Running total: ${esc(log.botA.name)} ${view.a.total} – ${view.b.total} ${esc(log.botB.name)}`}</div>
    </div>`
    : `<div class="card"><h3>Ready</h3><div class="why">Press Play or Step forward. Leg 1 seats
       ${esc(log.botA.name)} in Seat A; leg 2 replays the same 30 orders with seats swapped
       and both bots back at ${START_CAPACITY} capacity.</div></div>`;
  // Cards follow the current leg's seats: left = Seat A, right = Seat B.
  const left = view.a.seat === 'A' ? view.a : view.b;
  const right = view.a.seat === 'A' ? view.b : view.a;
  return `<div class="grid3">${botCard(left, row)}${orderCard}${botCard(right, row)}</div>
    <div class="grid">${legTable(log, 0, cursor, state.tab === 'replay')}${legTable(log, 1, cursor, state.tab === 'replay')}</div>`;
}

export function renderArena() {
  const s = state.arena;
  return `${seedHashBanner(s.log)}
  <div class="controls">
    <label>Bot A (Seat A, leg 1)<select id="arena-a">${botOptions(s.a)}</select></label>
    <label>Bot B (Seat B, leg 1)<select id="arena-b">${botOptions(s.b)}</select></label>
    <label>Seed<input type="text" id="arena-seed" value="${esc(s.seed)}" size="10"></label>
    <button class="action" data-act="arena-new">New duel</button>
    ${stepper('arena', s.cursor, s.playing)}
  </div>
  ${duelStage(s.log, s.cursor)}`;
}

export function renderReplay() {
  const s = state.replay;
  return `${seedHashBanner(s.log)}
  <div class="controls">
    <label>Bot A<select id="replay-a">${botOptions(s.a)}</select></label>
    <label>Bot B<select id="replay-b">${botOptions(s.b)}</select></label>
    <label>Seed<input type="text" id="replay-seed" value="${esc(s.seed)}" size="10"></label>
    <button class="action" data-act="replay-load">Load duel from seed</button>
    ${stepper('replay', s.cursor)}
    <span class="muted">${s.source === 'import' ? 'Imported log — click any order row to jump.' : 'Click any order row to jump to it.'}</span>
  </div>
  ${duelStage(s.log, s.cursor)}`;
}

export function renderLeaderboard() {
  const s = state.board;
  if (!s.result) s.result = runRoundRobin(BOT_REGISTRY, s.seedCount, s.baseSeed);
  const r = s.result;
  const rows = r.rows.map((row, i) => `<tr${i === 0 ? ' class="current"' : ''}>
    <td>${i + 1}. ${esc(row.name)}</td><td>${row.played}</td><td>${row.wins}</td><td>${row.draws}</td>
    <td>${row.losses}</td><td><b>${row.points}</b></td><td>${fmt(row.avgScore)}</td>
    <td>${row.avgMargin >= 0 ? '+' : ''}${fmt(row.avgMargin)}</td></tr>`).join('');
  return `<div class="controls">
      <label>Seeds per pair<input type="number" id="board-seeds" value="${s.seedCount}" min="1" max="100"></label>
      <label>Base seed<input type="number" id="board-base" value="${s.baseSeed}"></label>
      <button class="action" data-act="board-run">Run round-robin</button>
      <span class="muted">${r.duels} duels · every pair, ${r.seedCount} seeds from ${r.baseSeed} ·
      each duel plays both seat orders (leg 2 swaps seats) · 3 pts win / 1 draw</span>
    </div>
    <div class="card"><h2>Leaderboard — all built-in bots</h2>
    <table><tr><th>Bot</th><th>Played</th><th>W</th><th>D</th><th>L</th><th>League pts</th>
    <th>Avg score</th><th>Avg margin</th></tr>${rows}</table>
    <h3 style="margin-top:16px">Head-to-head (league points, row vs column)</h3>
    <table><tr><th>Bot</th>${BOT_REGISTRY.map((b) => `<th>${esc(b.name)}</th>`).join('')}</tr>
    ${BOT_REGISTRY.map((rowBot) => `<tr><td>${esc(rowBot.name)}</td>${BOT_REGISTRY.map((colBot) => {
      if (rowBot.id === colBot.id) return '<td class="muted">—</td>';
      const pair = r.pairs.find((p) => (p.a === rowBot.id && p.b === colBot.id) || (p.a === colBot.id && p.b === rowBot.id));
      const pts = pair.a === rowBot.id ? pair.pointsA : pair.pointsB;
      const opp = pair.a === rowBot.id ? pair.pointsB : pair.pointsA;
      return `<td class="${pts > opp ? 'good' : pts < opp ? 'bad' : ''}">${pts}–${opp}</td>`;
    }).join('')}</tr>`).join('')}</table>
    <p class="rule">Deterministic: re-running with the same base seed reproduces this table exactly.
    ${BOT_REGISTRY.map((b) => `<b>${esc(b.name)}</b> — ${esc(b.description)}`).join(' ')}</p></div>`;
}

export function renderCompare() {
  const s = state.compare;
  if (!s.result) runCompare();
  const r = s.result;
  const wdl = (v) => `${v.wins}W-${v.draws}D-${v.losses}L`;
  const rows = r.perOpponent.map((p) => `<tr><td>${esc(p.opponent.name)}</td>
    <td>${p.x.score}</td><td>${wdl(p.x)}</td><td>${p.y.score}</td><td>${wdl(p.y)}</td>
    <td class="${p.scoreDelta >= 0 ? 'delta-pos' : 'delta-neg'}">${p.scoreDelta >= 0 ? '+' : ''}${p.scoreDelta}</td></tr>`).join('');
  const name = (side, opponentName) => side === 'candidate' ? 'candidate' : side === 'nobody' ? 'nobody' : opponentName;
  const changed = r.changedOrders.slice(0, 40).map((c) => `<tr>
    <td>${esc(c.opponent)}</td><td>${c.seed}</td><td>leg ${c.leg} #${c.order}</td>
    <td>${c.size}u ≤${c.ceiling}</td>
    <td>${esc(name(c.beforeWinner, c.opponent))} (+${c.beforeProfit})</td>
    <td>${esc(name(c.afterWinner, c.opponent))} (+${c.afterProfit})</td></tr>`).join('');
  return `<div class="controls">
      <label>Version X (before)<select id="compare-x">${botOptions(s.x)}</select></label>
      <label>Version Y (after)<select id="compare-y">${botOptions(s.y)}</select></label>
      <label>Base seed<input type="number" id="compare-base" value="${s.baseSeed}"></label>
      <label>Seeds<input type="number" id="compare-seeds" value="${s.seedCount}" min="1" max="50"></label>
      <button class="action" data-act="compare-run">Compare versions</button>
      <span class="muted">Same 3 opponents, same ${r.seedCount} seeds (${r.baseSeed}–${r.baseSeed + r.seedCount - 1}) for both versions.</span>
    </div>
    <div class="card"><h2>${esc(r.botX.name)} → ${esc(r.botY.name)}:
      total score delta <span class="${r.totalDelta >= 0 ? 'delta-pos' : 'delta-neg'}">${r.totalDelta >= 0 ? '+' : ''}${r.totalDelta} pts</span></h2>
    <table><tr><th>Opponent</th><th>${esc(r.botX.name)} score</th><th>W-D-L</th>
    <th>${esc(r.botY.name)} score</th><th>W-D-L</th><th>Delta</th></tr>${rows}</table></div>
    <div class="card" style="margin-top:12px"><h2>Orders where the result changed (${r.changedOrders.length})</h2>
    <table><tr><th>Opponent</th><th>Seed</th><th>Order</th><th>Size/Ceil</th>
    <th>Before (${esc(r.botX.name)})</th><th>After (${esc(r.botY.name)})</th></tr>${changed}</table>
    ${r.changedOrders.length > 40 ? `<p class="rule">Showing first 40 of ${r.changedOrders.length} changed orders.</p>` : ''}</div>`;
}

function runCompare() {
  const s = state.compare;
  const opponents = BOT_REGISTRY.filter((b) => b.id !== s.x && b.id !== s.y).slice(0, 3);
  s.result = compareBotVersions(botById(s.x), botById(s.y), opponents, s.seedCount, s.baseSeed);
}

export function renderDeveloper() {
  const log = state.arena.log;
  return `<div class="grid">
  <div class="card"><h2>Bot interface</h2>
    <p>A bot is a JavaScript object <code>{ id, name, decide(state) }</code>. On every order
    <code>decide</code> receives only the visible state and returns an <b>integer bid</b> or
    <code>null</code> to pass. A bid counts only if <code>cost &lt; bid ≤ ceiling</code> and
    enough capacity remains; the lowest valid bid wins, equal bids go to <b>Seat A</b>.</p>
    <pre>state = {
  seed, leg,            // 1 or 2 (leg 2: seats swapped)
  seat, seatPriority,   // 'A' | 'B'; priority is 'A'
  orderIndex, orderNumber, ordersLeft,
  orderSize,            // 1-5 capacity units
  ceiling,              // 8-28 points
  cost,                 // 3 * orderSize
  capacityLeft,         // own, starts 24 each leg
  score,                // own score this leg
  history,              // revealed past orders this leg
}</pre>
    <h3>Example bot</h3>
    <pre>export const myBot = {
  id: 'my-bot', name: 'My Bot',
  decide(state) {
    const profit = state.ceiling - state.cost;
    if (profit &lt; 2) return null;          // pass thin orders
    if (state.capacityLeft &lt; state.orderSize) return null;
    // keep about half the available profit
    return state.cost + Math.max(1, Math.round(profit / 2));
  },
};</pre>
    <p class="rule">Add it to <code>BOT_REGISTRY</code> in <code>game/src/bots.js</code> and it appears
    in every screen. Bots must be deterministic — no <code>Math.random</code>/<code>Date</code>;
    derive pseudo-randomness from <code>state.seed</code> like Zufall-fix does.</p>
  </div>
  <div class="card"><h2>Duel-log export / import</h2>
    <p class="muted">Current arena duel: seed <b>${esc(log.seed)}</b> · hash <b>${esc(log.hash)}</b> ·
    ${esc(log.botA.name)} vs ${esc(log.botB.name)} (${log.totals.botA}–${log.totals.botB})</p>
    <textarea id="dev-export" readonly>${esc(exportDuelLogJson(log))}</textarea>
    <p><button class="action" data-act="dev-download">Download JSON</button>
    <button class="ghost" data-act="dev-copy">Copy</button></p>
    <h3>Import a duel log</h3>
    <textarea id="dev-import" placeholder="Paste a full duel-log JSON here…">${esc(state.dev.importText)}</textarea>
    <p><button class="action" data-act="dev-import">Validate &amp; replay import</button>
    <label style="display:inline-flex">or file <input type="file" id="dev-file" accept=".json,application/json"></label></p>
    ${state.dev.message ? `<div class="why">${esc(state.dev.message)}</div>` : ''}
    <p class="rule">Import replay-verifies the log before replaying: orders must match the seed, seats must swap in leg 2, and every winner/profit/capacity/score must re-derive from the recorded bids — a recomputed hash alone is not accepted.</p>
  </div></div>`;
}

const RENDER = { arena: renderArena, replay: renderReplay, leaderboard: renderLeaderboard,
  compare: renderCompare, developer: renderDeveloper };
const TABS = [['arena', '⚔ Arena'], ['replay', '⏪ Replay'], ['leaderboard', '🏆 Leaderboard'],
  ['compare', '⇄ Compare versions'], ['developer', '⌨ Developer']];

function render() {
  document.getElementById('tabs').innerHTML = TABS.map(([id, label]) =>
    `<button data-tab="${id}" class="${state.tab === id ? 'active' : ''}">${label}</button>`).join('');
  document.getElementById('app').innerHTML = RENDER[state.tab]();
}

function stopPlay() {
  state.arena.playing = false;
  if (state.arena.timer) clearInterval(state.arena.timer);
  state.arena.timer = null;
}

function newArenaDuel() {
  stopPlay();
  const s = state.arena;
  s.log = runDuel(botById(s.a), botById(s.b), s.seed);
  s.cursor = 0;
}

document.addEventListener('click', (event) => {
  const tab = event.target.closest('[data-tab]');
  if (tab) { state.tab = tab.dataset.tab; render(); return; }
  const el = event.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const arena = state.arena;
  const replay = state.replay;
  if (act === 'arena-new') {
    arena.a = document.getElementById('arena-a').value;
    arena.b = document.getElementById('arena-b').value;
    arena.seed = document.getElementById('arena-seed').value.trim() || '42';
    newArenaDuel();
  } else if (act === 'arena-play') {
    if (arena.playing) stopPlay();
    else {
      if (arena.cursor >= 60) arena.cursor = 0;
      arena.playing = true;
      arena.timer = setInterval(() => {
        arena.cursor = Math.min(60, arena.cursor + 1);
        if (arena.cursor >= 60) stopPlay();
        render();
      }, 650);
    }
  } else if (act === 'arena-fwd') { stopPlay(); arena.cursor = Math.min(60, arena.cursor + 1); }
  else if (act === 'arena-back') { stopPlay(); arena.cursor = Math.max(0, arena.cursor - 1); }
  else if (act === 'arena-reset') { stopPlay(); arena.cursor = 0; }
  else if (act === 'replay-load') {
    replay.a = document.getElementById('replay-a').value;
    replay.b = document.getElementById('replay-b').value;
    replay.seed = document.getElementById('replay-seed').value.trim() || '42';
    replay.log = runDuel(botById(replay.a), botById(replay.b), replay.seed);
    replay.cursor = 1; replay.source = 'seed';
  } else if (act === 'replay-fwd') replay.cursor = Math.min(60, replay.cursor + 1);
  else if (act === 'replay-back') replay.cursor = Math.max(0, replay.cursor - 1);
  else if (act === 'replay-reset') replay.cursor = 0;
  else if (act === 'jump') replay.cursor = Number(el.dataset.cursor);
  else if (act === 'board-run') {
    state.board.seedCount = Math.max(1, Math.min(100, Number(document.getElementById('board-seeds').value) || 20));
    state.board.baseSeed = Number(document.getElementById('board-base').value) || 1000;
    state.board.result = null;
  } else if (act === 'compare-run') {
    state.compare.x = document.getElementById('compare-x').value;
    state.compare.y = document.getElementById('compare-y').value;
    state.compare.baseSeed = Number(document.getElementById('compare-base').value) || 2000;
    state.compare.seedCount = Math.max(1, Math.min(50, Number(document.getElementById('compare-seeds').value) || 10));
    state.compare.result = null;
  } else if (act === 'dev-download') {
    const blob = new Blob([exportDuelLogJson(state.arena.log)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `botarena-duel-seed-${state.arena.log.seed}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
    return;
  } else if (act === 'dev-copy') {
    const area = document.getElementById('dev-export');
    area.select();
    if (navigator.clipboard) navigator.clipboard.writeText(area.value);
    state.dev.message = 'Duel log copied to clipboard.';
  } else if (act === 'dev-import') {
    state.dev.importText = document.getElementById('dev-import').value;
    const result = importDuelLogJson(state.dev.importText);
    if (result.ok) {
      replay.log = result.log;
      replay.seed = result.log.seed;
      replay.cursor = 30; replay.source = 'import';
      state.dev.message = `Import valid: seed ${result.log.seed}, hash ${result.log.hash}. Opening replay…`;
      state.tab = 'replay';
    } else {
      state.dev.message = `Import rejected: ${result.errors.join('; ')}`;
    }
  } else return;
  render();
});

document.addEventListener('input', (event) => {
  const range = event.target.closest('[data-range]');
  if (!range) return;
  if (range.dataset.range === 'arena') { stopPlay(); state.arena.cursor = Number(range.value); }
  if (range.dataset.range === 'replay') state.replay.cursor = Number(range.value);
  render();
});

document.addEventListener('change', (event) => {
  if (event.target.id !== 'dev-file') return;
  const file = event.target.files[0];
  if (!file) return;
  file.text().then((text) => { state.dev.importText = text; render(); });
});

// ---- initial state, including deterministic screenshot setups ----
function interestingCursor(log) {
  const rows = flatRows(log);
  let idx = rows.findIndex((r, i) => i >= 10 && /Equal bids|invalid/.test(r.why));
  if (idx === -1) idx = rows.findIndex((r, i) => i >= 10 && /No valid/.test(r.why));
  return idx === -1 ? 18 : idx + 1;
}

state.arena.seed = params.get('seed') ?? '42';
state.arena.a = params.get('a') ?? state.arena.a;
state.arena.b = params.get('b') ?? state.arena.b;
newArenaDuel();
state.replay.seed = state.arena.seed;
state.replay.a = params.get('a') ?? state.replay.a;
state.replay.b = params.get('b') ?? state.replay.b;
state.replay.log = runDuel(botById(state.replay.a), botById(state.replay.b), state.replay.seed);

const shot = params.get('shot');
if (shot === 'arena') { state.tab = 'arena'; state.arena.cursor = 37; }
else if (shot === 'replay') { state.tab = 'replay'; state.replay.cursor = interestingCursor(state.replay.log); }
else if (shot === 'leaderboard') state.tab = 'leaderboard';
else if (shot === 'compare') state.tab = 'compare';
else if (shot === 'developer') state.tab = 'developer';
else state.arena.cursor = 12; // land mid-duel so the arena is alive on open
render();
