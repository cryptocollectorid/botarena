// Built-in deterministic bots and the bot interface.
//
// BOT INTERFACE — a bot is an object { id, name, decide(state) }.
// decide receives ONLY the visible state and returns an integer bid, or
// null to pass:
//   state = {
//     seed, leg (1|2), seat ('A'|'B'), seatPriority ('A'),
//     orderIndex (0-29), orderNumber (1-30), ordersLeft (incl. current),
//     orderSize (1-5), ceiling (8-28), cost (= 3 * orderSize),
//     capacityLeft (own, starts 24 each leg), score (own, this leg),
//     history: [revealed past orders of this leg: bids, winner, why, ...]
//   }
// A bid counts only if cost < bid <= ceiling and capacityLeft >= orderSize.
// Lowest valid bid wins; equal bids go to Seat A. Bots must be deterministic:
// no Math.random, no Date — derive any pseudo-randomness from state.seed.

import { seededRandom } from './duel-engine.js';

const clampBid = (state, bid) => {
  const rounded = Math.round(bid);
  if (rounded <= state.cost || rounded > state.ceiling) return null;
  if (state.capacityLeft < state.orderSize) return null;
  return rounded;
};
const maxProfit = (state) => state.ceiling - state.cost;

// Sprint: bids near the minimum legal price (keeps ~30% of max profit) to
// win volume. Earns little per order and burns capacity fast, so it fades
// late in a leg; it skips 5-unit orders unless the profit is real.
export function botSprint(state) {
  if (state.orderSize >= 5 && maxProfit(state) < 6) return null; // skip capacity hogs
  return clampBid(state, state.cost + Math.max(1, Math.ceil(maxProfit(state) * 0.3)));
}

// Marge: bids for margin — keeps about 80% of the available profit and
// passes on thin orders. Wins rarely, earns a lot when it does.
export function botMarge(state) {
  const profit = maxProfit(state);
  if (profit < 6) return null;
  return clampBid(state, state.cost + Math.ceil(profit * 0.8));
}

// Taktik v1: adapts the margin it demands to capacity pressure. Plenty of
// capacity per remaining order -> bid low; scarce capacity -> demand more.
export function botTaktikV1(state) {
  const profit = maxProfit(state);
  if (profit < 1) return null;
  const capacityPerOrder = state.capacityLeft / state.ordersLeft;
  // ~3 units is an average order; below that, capacity is the bottleneck.
  const scarcity = Math.min(1, Math.max(0, (3 - capacityPerOrder) / 3));
  const keep = 0.32 + scarcity * 0.5;
  if (scarcity > 0.5 && profit < 4) return null; // save scarce capacity
  return clampBid(state, state.cost + Math.max(1, Math.round(profit * keep)));
}

// Taktik v2: v1 plus value-density awareness and an endgame dump. It prices
// profit per capacity unit, passes low-density orders while capacity is
// scarce, and bids cost+1 near the end so leftover capacity is not wasted.
export function botTaktikV2(state) {
  const profit = maxProfit(state);
  if (profit < 1) return null;
  const density = profit / state.orderSize; // max profit per capacity unit
  const capacityPerOrder = state.capacityLeft / state.ordersLeft;
  if (state.ordersLeft <= 4 && state.capacityLeft >= state.orderSize) {
    return clampBid(state, state.cost + 1); // endgame: spend it or lose it
  }
  if (capacityPerOrder < 2.2 && density < 1.6) return null;
  const scarcity = Math.min(1, Math.max(0, (3 - capacityPerOrder) / 3));
  const keep = 0.48 + scarcity * 0.4 - Math.min(0.12, density * 0.03);
  return clampBid(state, state.cost + Math.max(1, Math.round(profit * keep)));
}

// Zufall-fix: seeded pseudo-random. The stream is derived from seed + leg +
// order + seat, so the same duel always replays identically. Passes ~10% of
// orders, otherwise bids pseudo-randomly between cost+1 and the ceiling.
export function botZufallFix(state) {
  const profit = maxProfit(state);
  if (profit < 1) return null;
  const random = seededRandom(state.seed, `zufall:${state.leg}:${state.orderIndex}:${state.seat}`);
  if (random() < 0.1) return null;
  return clampBid(state, state.cost + 1 + Math.floor(Math.pow(random(), 0.7) * profit));
}

export const BOT_REGISTRY = [
  { id: 'sprint', name: 'Sprint', version: 'v1', decide: botSprint,
    description: 'Bids low to win volume; burns capacity early.' },
  { id: 'marge', name: 'Marge', version: 'v1', decide: botMarge,
    description: 'Keeps ~80% of max profit; passes thin orders.' },
  { id: 'taktik-v1', name: 'Taktik v1', version: 'v1', decide: botTaktikV1,
    description: 'Margin adapts to capacity vs orders left.' },
  { id: 'taktik-v2', name: 'Taktik v2', version: 'v2', decide: botTaktikV2,
    description: 'Taktik + profit-density filter + endgame dump.' },
  { id: 'zufall-fix', name: 'Zufall-fix', version: 'v1', decide: botZufallFix,
    description: 'Seeded pseudo-random bids; fully replayable.' },
];

export function botById(id) {
  return BOT_REGISTRY.find((bot) => bot.id === id) ?? BOT_REGISTRY[0];
}
