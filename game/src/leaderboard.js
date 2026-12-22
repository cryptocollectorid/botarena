// Round-robin leaderboard: every pair of built-in bots duels over several
// seeds. A duel already plays both seat orders (leg 2 swaps seats), so each
// pair meets in both seatings on every seed. League points: 3 win, 1 draw.

import { runDuel } from './duel-engine.js';

export function runRoundRobin(bots, seedCount = 20, baseSeed = 1000) {
  const table = new Map(bots.map((bot) => [bot.id, {
    id: bot.id, name: bot.name, played: 0, wins: 0, draws: 0, losses: 0,
    points: 0, scoreTotal: 0, marginTotal: 0,
  }]));
  let duels = 0;
  const pairs = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      const pair = { a: bots[i].id, b: bots[j].id, pointsA: 0, pointsB: 0 };
      for (let s = 0; s < seedCount; s++) {
        const log = runDuel(bots[i], bots[j], baseSeed + s);
        duels++;
        const a = table.get(bots[i].id);
        const b = table.get(bots[j].id);
        a.played++; b.played++;
        a.scoreTotal += log.totals.botA; b.scoreTotal += log.totals.botB;
        a.marginTotal += log.totals.botA - log.totals.botB;
        b.marginTotal += log.totals.botB - log.totals.botA;
        if (log.winner === 'draw') {
          a.draws++; b.draws++; a.points += 1; b.points += 1;
          pair.pointsA += 1; pair.pointsB += 1;
        } else if (log.winner === 'A') {
          a.wins++; b.losses++; a.points += 3; pair.pointsA += 3;
        } else {
          b.wins++; a.losses++; b.points += 3; pair.pointsB += 3;
        }
      }
      pairs.push(pair);
    }
  }
  const rows = [...table.values()].map((row) => ({
    ...row,
    avgScore: row.played ? row.scoreTotal / row.played : 0,
    avgMargin: row.played ? row.marginTotal / row.played : 0,
  })).sort((x, y) => y.points - x.points || y.avgMargin - x.avgMargin || y.avgScore - x.avgScore);
  return { rows, pairs, duels, seedCount, baseSeed };
}
