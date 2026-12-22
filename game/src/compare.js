// Version comparison: bot X and bot Y face the SAME three opponents on the
// SAME seeds, so every difference is the version change, not the draw. The
// report shows per-opponent score / W-D-L deltas and lists every order whose
// winner or profit changed between the two versions.

import { runDuel } from './duel-engine.js';

function summarise(logs) {
  const out = { wins: 0, draws: 0, losses: 0, score: 0, opponentScore: 0 };
  for (const log of logs) {
    out.score += log.totals.botA;
    out.opponentScore += log.totals.botB;
    if (log.winner === 'A') out.wins++;
    else if (log.winner === 'draw') out.draws++;
    else out.losses++;
  }
  return out;
}

// Orders where X's duel and Y's duel disagree (winner bot or profit), aligned
// by seed + leg + order number. Winner is reported from the candidate's side:
// 'candidate', the opponent id, or 'nobody'.
function changedOrders(opponent, seed, logX, logY) {
  const changed = [];
  for (let leg = 0; leg < 2; leg++) {
    for (let i = 0; i < 30; i++) {
      const x = logX.legs[leg].results[i];
      const y = logY.legs[leg].results[i];
      const side = (row, log) => row.winnerBot === null ? 'nobody'
        : row.winnerBot === log.botA.id ? 'candidate' : opponent.id;
      if (side(x, logX) !== side(y, logY) || x.profit !== y.profit) {
        changed.push({
          opponent: opponent.name, seed, leg: leg + 1, order: i + 1,
          size: x.size, ceiling: x.ceiling,
          beforeWinner: side(x, logX), beforeProfit: x.profit,
          afterWinner: side(y, logY), afterProfit: y.profit,
        });
      }
    }
  }
  return changed;
}

export function compareBotVersions(botX, botY, opponents, seedCount = 10, baseSeed = 2000) {
  const perOpponent = [];
  const allChanged = [];
  let totalDelta = 0;
  for (const opponent of opponents) {
    const logsX = [];
    const logsY = [];
    for (let s = 0; s < seedCount; s++) {
      const seed = baseSeed + s;
      const logX = runDuel(botX, opponent, seed);
      const logY = runDuel(botY, opponent, seed);
      logsX.push(logX); logsY.push(logY);
      allChanged.push(...changedOrders(opponent, seed, logX, logY));
    }
    const x = summarise(logsX);
    const y = summarise(logsY);
    totalDelta += y.score - x.score;
    perOpponent.push({ opponent, x, y, scoreDelta: y.score - x.score });
  }
  return { botX, botY, opponents, seedCount, baseSeed, perOpponent, totalDelta, changedOrders: allChanged };
}
