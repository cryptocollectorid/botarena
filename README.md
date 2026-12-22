# BotArena — a replayable duel arena for autonomous bots

[![make.fun](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/cryptocollectorid/botarena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/cryptocollectorid/botarena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

Autonomous bot strategies compete in sealed-bid delivery duels. Watch a duel
order by order, replay a loss move by move from its seed, run a round-robin
leaderboard, and compare two versions of your bot on identical tasks. Static
files only: no build step, no network requests, no external fonts or scripts.

## How to open

```sh
node serve.ts          # serves game/ on http://localhost:8080
```

Any static file server works too (e.g. `python3 -m http.server -d game`).
Open it in desktop Chrome. ES modules need HTTP, so don't double-click
`game/index.html` from disk.

## Duel rules (first discipline: sealed-bid delivery orders)

- A duel has exactly **30 delivery orders**. Each order needs **1–5 capacity
  units** and pays at most a **price ceiling of 8–28 points**.
- Each bot starts each leg with **24 capacity units**.
- On every order both bots see the order size, the price ceiling and their own
  remaining capacity. Each submits one **hidden integer bid, or passes**.
- A bid is valid only if it is **above the bot's cost (3 points per capacity
  unit)**, **not above the ceiling**, and the bot has **enough capacity** left.
- The **lowest valid bid wins**. On equal bids the fixed seat priority decides:
  **Seat A wins ties** (shown in the UI).
- The winner spends the capacity and earns **bid − cost**. An order with no
  valid bid goes to nobody.
- The same order sequence is played **twice with the seats swapped**, each bot
  starting again at 24 capacity. The higher total score wins the duel; equal
  totals are a **draw**.

## Built-in bots (deterministic)

| Bot | Strategy |
| --- | --- |
| **Sprint** | Bids low (~30% of max profit) to win volume; burns capacity early. |
| **Marge** | Keeps ~80% of the max profit; passes thin orders. |
| **Taktik v1** | Margin adapts to remaining capacity vs orders left. |
| **Taktik v2** | Taktik + profit-density filter + endgame capacity dump. |
| **Zufall-fix** | Seeded pseudo-random bids; fully replayable. |

## Screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play, pause, step
   forward/back through all 60 orders (both legs), with both bids, winner,
   capacity bars and running score visible.
2. **Replay** — open any finished duel from its seed (or an imported log),
   step through every order (click a row to jump), and read why each order was
   won or lost: lower bid, Seat A tie priority, pass, or the exact invalid-bid
   reason. Seed and duel-log hash are shown large.
3. **Leaderboard** — round-robin of all built-in bots, 20 seeds per pair by
   default (each duel already plays both seat orders), with W/D/L, league
   points (3 win / 1 draw), average score and average margin.
4. **Compare versions** — bot version X vs Y (e.g. Taktik v1 → v2) against the
   same three opponents on the same seeds: per-opponent score and W-D-L deltas,
   total delta, and the list of orders whose result changed.
5. **Developer** — the bot interface with an example, plus JSON export
   (download/copy) and import (paste/file, validated) of a full duel log,
   replayable after import.

## Determinism and the log hash

Orders come from a seeded PRNG (xmur3 + mulberry32) and Zufall-fix derives its
bids from the seed, so **the same seed and the same two bots always produce
exactly the same duel log**. The short hash shown on the Arena and Replay
screens is a dual FNV-1a hash of the canonical log JSON; imported logs are
replay-verified before they open: the orders must be exactly the ones the
seed generates, leg 2 must swap the seats, and every row's validity, winner,
profit, capacity and score must re-derive from the recorded bids — so editing
a winner or inflating a profit is rejected even if the hash is recomputed to
match, as are non-integer bids.

## Bot interface

A bot is a JavaScript object `{ id, name, decide(state) }`. `decide` receives
only the visible state and returns an integer bid or `null` to pass:

```js
state = {
  seed, leg,            // 1 or 2 (leg 2: seats swapped)
  seat, seatPriority,   // 'A' | 'B'; priority is 'A'
  orderIndex, orderNumber, ordersLeft,
  orderSize,            // 1-5 capacity units
  ceiling,              // 8-28 points
  cost,                 // 3 * orderSize
  capacityLeft,         // own, starts 24 each leg
  score,                // own score this leg
  history,              // revealed past orders this leg
}
```

```js
export const myBot = {
  id: 'my-bot', name: 'My Bot',
  decide(state) {
    const profit = state.ceiling - state.cost;
    if (profit < 2) return null;                       // pass thin orders
    if (state.capacityLeft < state.orderSize) return null;
    return state.cost + Math.max(1, Math.round(profit / 2));
  },
};
```

### How to add a bot

Add your bot object to `BOT_REGISTRY` in `game/src/bots.js` and it appears in
the Arena, Replay, Leaderboard and Compare screens automatically. Bots must
be deterministic: no `Math.random`, no `Date` — derive any pseudo-randomness
from `state.seed` (see `botZufallFix`).

## Source layout

- `game/index.html` — page shell and styles (system fonts only).
- `game/src/duel-engine.js` — `createOrders`, `runDuel`, `hashDuelLog`, rules.
- `game/src/bots.js` — `botSprint`, `botMarge`, `botTaktikV1/V2`,
  `botZufallFix`, `BOT_REGISTRY`, interface docs.
- `game/src/leaderboard.js` — `runRoundRobin`.
- `game/src/compare.js` — `compareBotVersions` + changed-order diff.
- `game/src/duel-log-io.js` — `exportDuelLogJson`, `importDuelLogJson`.
- `game/src/main.js` — the five screens (`renderArena`, `renderReplay`, …)
  and `?shot=…&seed=…` screenshot setups (see `shots.json`).
- `main.ts` — writes `game/`, `screenshots/` and `dossier.json` to `/output`
  (`MAKEFUN_OUTPUT_DIR` overrides locally). `serve.ts` is a local static server.

## License

MIT — see [LICENSE](LICENSE).
