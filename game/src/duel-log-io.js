// Duel-log JSON export / import with replay verification. The hash alone
// cannot vouch for a log (anyone can recompute it after editing), so an
// imported log is re-derived from its own seed and bids before the replay
// screen will step through it: the 30 orders must be exactly the ones the
// seed generates, leg 2 must swap the seats, and every row's validity,
// winner, profit, capacity and score progression must match what the duel
// rules produce from the recorded bids. A forged winner, an inflated
// profit, orders that don't come from the seed, or a non-integer bid are
// all rejected even with a freshly recomputed hash.

import {
  COST_PER_UNIT, ORDER_COUNT, SEAT_PRIORITY, START_CAPACITY,
  createOrders, hashDuelLog, validateBid,
} from './duel-engine.js';

export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

const MAX_ERRORS = 10;

export function validateDuelLog(log) {
  const errors = [];
  const fail = (message) => { if (errors.length < MAX_ERRORS) errors.push(message); };
  if (!log || typeof log !== 'object' || Array.isArray(log)) return ['log is not a JSON object'];
  if (log.format !== 'botarena-duel-log') fail('format must be "botarena-duel-log"');
  if (log.version !== undefined && log.version !== 1) fail(`unsupported log version ${log.version}`);
  if (typeof log.seed !== 'string' && typeof log.seed !== 'number') fail('missing seed');
  for (const side of ['botA', 'botB']) {
    if (typeof log[side]?.id !== 'string' || !log[side].id) fail(`missing ${side}.id`);
    if (typeof log[side]?.name !== 'string' || !log[side].name) fail(`missing ${side}.name`);
  }
  if (log.seatPriority !== undefined && log.seatPriority !== SEAT_PRIORITY) {
    fail(`seatPriority must be "${SEAT_PRIORITY}"`);
  }
  if (log.rules !== undefined
    && (log.rules?.orders !== ORDER_COUNT
      || log.rules?.startCapacity !== START_CAPACITY
      || log.rules?.costPerUnit !== COST_PER_UNIT)) {
    fail('rules do not match this arena (30 orders, 24 capacity, cost 3/unit)');
  }
  if (errors.length) return errors;

  // The orders must be the ones this seed generates — not just in range.
  const expectedOrders = createOrders(log.seed);
  if (!Array.isArray(log.orders) || log.orders.length !== ORDER_COUNT) {
    fail(`orders must be an array of ${ORDER_COUNT}`);
  } else {
    log.orders.forEach((o, i) => {
      const want = expectedOrders[i];
      if (o?.order !== want.order || o?.size !== want.size || o?.ceiling !== want.ceiling) {
        fail(`order ${i + 1}: ${JSON.stringify(o)} is not the order seed ${log.seed} generates `
          + `(size ${want.size}, ceiling ${want.ceiling})`);
      }
    });
  }
  if (!Array.isArray(log.legs) || log.legs.length !== 2) {
    fail('legs must contain exactly 2 legs (seats swapped)');
    return errors;
  }

  // Replay each leg from the recorded bids and compare every derived field.
  const legTotals = [];
  log.legs.forEach((leg, li) => {
    const seatBots = li === 0 ? [log.botA, log.botB] : [log.botB, log.botA];
    if (leg?.leg !== li + 1) fail(`leg ${li + 1}: leg number is ${leg?.leg}`);
    if (leg?.seatA !== seatBots[0].id || leg?.seatB !== seatBots[1].id
      || leg?.seatAName !== seatBots[0].name || leg?.seatBName !== seatBots[1].name) {
      fail(`leg ${li + 1}: seats must be ${seatBots[0].name} (A) vs ${seatBots[1].name} (B)`);
    }
    if (!Array.isArray(leg?.results) || leg.results.length !== ORDER_COUNT) {
      fail(`leg ${li + 1}: results must be ${ORDER_COUNT} rows`);
      return;
    }
    const capacity = [START_CAPACITY, START_CAPACITY];
    const score = [0, 0];
    leg.results.forEach((row, i) => {
      const order = expectedOrders[i];
      const cost = COST_PER_UNIT * order.size;
      const at = `leg ${li + 1} order ${i + 1}`;
      if (row?.leg !== li + 1 || row?.order !== i + 1 || row?.size !== order.size
        || row?.ceiling !== order.ceiling || row?.cost !== cost) {
        fail(`${at}: row does not describe the seed's order (size ${order.size}, ceiling ${order.ceiling}, cost ${cost})`);
        return;
      }
      const bids = [row.bidA, row.bidB];
      bids.forEach((bid, s) => {
        if (bid !== null && !Number.isInteger(bid)) {
          fail(`${at}: bid${s === 0 ? 'A' : 'B'} must be an integer or null (pass)`);
        }
      });
      const checks = bids.map((bid, s) => validateBid(bid, order, capacity[s]));
      let winner = -1;
      if (checks[0].valid && checks[1].valid) winner = bids[0] <= bids[1] ? 0 : 1; // Seat A tie priority
      else if (checks[0].valid) winner = 0;
      else if (checks[1].valid) winner = 1;
      let profit = 0;
      let why;
      if (winner === -1) {
        why = 'No valid bid — order goes to nobody.';
      } else {
        profit = bids[winner] - cost;
        capacity[winner] -= order.size;
        score[winner] += profit;
        const loser = 1 - winner;
        if (!checks[loser].valid) {
          why = `${seatBots[winner].name} wins: only valid bid (${bids[winner]}); opponent ${checks[loser].reason}.`;
        } else if (bids[0] === bids[1]) {
          why = `Equal bids at ${bids[0]} — Seat A priority gives the order to ${seatBots[0].name}.`;
        } else {
          why = `${seatBots[winner].name} wins with the lower bid ${bids[winner]} vs ${bids[loser]}.`;
        }
      }
      const want = {
        validA: checks[0].valid, validB: checks[1].valid,
        reasonA: checks[0].reason, reasonB: checks[1].reason,
        winnerSeat: winner === -1 ? null : winner === 0 ? 'A' : 'B',
        winnerBot: winner === -1 ? null : seatBots[winner].id,
        profit, capacityA: capacity[0], capacityB: capacity[1],
        scoreA: score[0], scoreB: score[1], why,
      };
      for (const [field, value] of Object.entries(want)) {
        if (row[field] !== value) {
          fail(`${at}: ${field} is ${JSON.stringify(row[field])}, replay gives ${JSON.stringify(value)}`);
        }
      }
    });
    if (leg.scoreA !== score[0] || leg.scoreB !== score[1]
      || leg.capacityA !== capacity[0] || leg.capacityB !== capacity[1]) {
      fail(`leg ${li + 1}: final score/capacity do not match the replay `
        + `(${score[0]}-${score[1]}, capacity ${capacity[0]}/${capacity[1]})`);
    }
    legTotals.push({ scoreA: score[0], scoreB: score[1] });
  });
  if (errors.length || legTotals.length !== 2) return errors;

  const totalA = legTotals[0].scoreA + legTotals[1].scoreB;
  const totalB = legTotals[0].scoreB + legTotals[1].scoreA;
  if (log.totals?.botA !== totalA || log.totals?.botB !== totalB) {
    fail(`totals do not match legs (expected ${totalA}-${totalB})`);
  }
  const expectedWinner = totalA === totalB ? 'draw' : totalA > totalB ? 'A' : 'B';
  if (log.winner !== expectedWinner) fail(`winner should be "${expectedWinner}"`);
  if (errors.length === 0 && log.hash !== hashDuelLog(log)) {
    fail('hash does not match log contents (log was edited or corrupted)');
  }
  return errors;
}

export function importDuelLogJson(text) {
  let log;
  try {
    log = JSON.parse(text);
  } catch (error) {
    return { ok: false, errors: [`not valid JSON: ${error.message}`] };
  }
  const errors = validateDuelLog(log);
  return errors.length ? { ok: false, errors } : { ok: true, log };
}
