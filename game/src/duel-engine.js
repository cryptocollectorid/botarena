// BotArena duel engine: sealed-bid delivery orders, fully deterministic.
// A duel is exactly 30 orders (size 1-5, ceiling 8-28). Each bot starts a leg
// with 24 capacity. A bid is valid only if cost < bid <= ceiling and the bot
// has enough capacity, where cost = 3 points per capacity unit. The lowest
// valid bid wins; equal bids go to Seat A (fixed seat priority, shown in the
// UI). The same order sequence is played twice with seats swapped and fresh
// capacity; the higher combined total wins, equal totals are a draw.

export const ORDER_COUNT = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const SEAT_PRIORITY = 'A'; // fixed: Seat A wins equal bids

// xmur3 string hash -> seed generator, mulberry32 PRNG. Same seed string or
// number always yields the same stream, in every browser and in Node.
export function xmur3(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return function nextSeed() {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

export function mulberry32(seed32) {
  let a = seed32 >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededRandom(seed, salt = '') {
  return mulberry32(xmur3(`botarena:${seed}:${salt}`)());
}

// The 30 orders for a seed: size 1-5 capacity units, ceiling 8-28 points.
export function createOrders(seed) {
  const random = seededRandom(seed, 'orders');
  const orders = [];
  for (let i = 0; i < ORDER_COUNT; i++) {
    orders.push({
      order: i + 1,
      size: 1 + Math.floor(random() * 5),
      ceiling: 8 + Math.floor(random() * 21),
    });
  }
  return orders;
}

// Why a bid counts or not. Returns { valid, reason } with a human reason the
// replay screen shows verbatim.
export function validateBid(bid, order, capacityLeft) {
  const cost = COST_PER_UNIT * order.size;
  if (bid === null || bid === undefined) return { valid: false, reason: 'pass' };
  if (!Number.isInteger(bid)) return { valid: false, reason: `invalid: bid ${bid} is not an integer` };
  if (capacityLeft < order.size) {
    return { valid: false, reason: `invalid: needs ${order.size} capacity, only ${capacityLeft} left` };
  }
  if (bid <= cost) return { valid: false, reason: `invalid: bid ${bid} is not above cost ${cost}` };
  if (bid > order.ceiling) return { valid: false, reason: `invalid: bid ${bid} exceeds ceiling ${order.ceiling}` };
  return { valid: true, reason: 'valid bid' };
}

// One leg: botSeatA and botSeatB play all 30 orders, each from 24 capacity.
// Bots only ever see their own visible state (see bots.js for the interface).
export function runLeg(botSeatA, botSeatB, orders, seed, leg) {
  const seats = [
    { seat: 'A', bot: botSeatA, capacity: START_CAPACITY, score: 0 },
    { seat: 'B', bot: botSeatB, capacity: START_CAPACITY, score: 0 },
  ];
  const results = [];
  const history = [];
  orders.forEach((order, index) => {
    const cost = COST_PER_UNIT * order.size;
    const bids = seats.map((side) => {
      const state = {
        seed, leg, seat: side.seat,
        orderIndex: index, orderNumber: index + 1,
        orderSize: order.size, ceiling: order.ceiling, cost,
        capacityLeft: side.capacity, ordersLeft: ORDER_COUNT - index,
        score: side.score, seatPriority: SEAT_PRIORITY,
        history: history.slice(),
      };
      let bid;
      try { bid = side.bot.decide(state); } catch { bid = null; }
      return bid === undefined ? null : bid;
    });
    const checks = seats.map((side, i) => validateBid(bids[i], order, side.capacity));
    let winner = -1;
    if (checks[0].valid && checks[1].valid) {
      winner = bids[0] <= bids[1] ? 0 : 1; // equal bids: Seat A priority
    } else if (checks[0].valid) winner = 0;
    else if (checks[1].valid) winner = 1;

    let profit = 0;
    let why;
    if (winner === -1) {
      why = 'No valid bid — order goes to nobody.';
    } else {
      profit = bids[winner] - cost;
      seats[winner].capacity -= order.size;
      seats[winner].score += profit;
      const loser = 1 - winner;
      if (!checks[loser].valid) {
        why = `${seats[winner].bot.name} wins: only valid bid (${bids[winner]}); opponent ${checks[loser].reason}.`;
      } else if (bids[0] === bids[1]) {
        why = `Equal bids at ${bids[0]} — Seat A priority gives the order to ${seats[0].bot.name}.`;
      } else {
        why = `${seats[winner].bot.name} wins with the lower bid ${bids[winner]} vs ${bids[loser]}.`;
      }
    }
    const row = {
      leg, order: index + 1, size: order.size, ceiling: order.ceiling, cost,
      bidA: bids[0], bidB: bids[1],
      validA: checks[0].valid, validB: checks[1].valid,
      reasonA: checks[0].reason, reasonB: checks[1].reason,
      winnerSeat: winner === -1 ? null : seats[winner].seat,
      winnerBot: winner === -1 ? null : seats[winner].bot.id,
      profit,
      capacityA: seats[0].capacity, capacityB: seats[1].capacity,
      scoreA: seats[0].score, scoreB: seats[1].score,
      why,
    };
    results.push(row);
    history.push({ ...row });
  });
  return {
    leg,
    seatA: botSeatA.id, seatB: botSeatB.id,
    seatAName: botSeatA.name, seatBName: botSeatB.name,
    results,
    scoreA: seats[0].score, scoreB: seats[1].score,
    capacityA: seats[0].capacity, capacityB: seats[1].capacity,
  };
}

// Full duel: leg 1 as seated, leg 2 same orders with seats swapped and both
// bots back at 24 capacity. Totals decide; equal totals are a draw.
export function runDuel(botA, botB, seed) {
  const orders = createOrders(seed);
  const leg1 = runLeg(botA, botB, orders, seed, 1);
  const leg2 = runLeg(botB, botA, orders, seed, 2);
  const totalA = leg1.scoreA + leg2.scoreB; // botA sits in Seat B in leg 2
  const totalB = leg1.scoreB + leg2.scoreA;
  const log = {
    format: 'botarena-duel-log', version: 1,
    seed: String(seed),
    botA: { id: botA.id, name: botA.name },
    botB: { id: botB.id, name: botB.name },
    seatPriority: SEAT_PRIORITY,
    rules: { orders: ORDER_COUNT, startCapacity: START_CAPACITY, costPerUnit: COST_PER_UNIT },
    orders,
    legs: [leg1, leg2],
    totals: { botA: totalA, botB: totalB },
    winner: totalA === totalB ? 'draw' : totalA > totalB ? 'A' : 'B',
  };
  log.hash = hashDuelLog(log);
  return log;
}

// Canonical JSON: stable key order, hash field excluded, so the same duel
// always hashes identically regardless of how the object was assembled.
export function canonicalLogJson(log) {
  const { hash, ...rest } = log;
  const sort = (value) => {
    if (Array.isArray(value)) return value.map(sort);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.keys(value).sort().map((k) => [k, sort(value[k])]));
    }
    return value;
  };
  return JSON.stringify(sort(rest));
}

// Short readable hash: two FNV-1a passes (different offsets) -> 16 hex chars.
export function hashDuelLog(log) {
  const text = canonicalLogJson(log);
  const fnv = (offset) => {
    let h = offset >>> 0;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  };
  return fnv(2166136261) + fnv(4242424242);
}

export function winnerName(log) {
  if (log.winner === 'draw') return 'Draw';
  return log.winner === 'A' ? log.botA.name : log.botB.name;
}
