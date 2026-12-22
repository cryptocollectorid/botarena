// Duel-log JSON export / import with validation. An imported log is checked
// structurally (30 orders, two legs of 30 results, totals match the legs, hash
// matches the contents) before the replay screen will step through it.

import { ORDER_COUNT, hashDuelLog } from './duel-engine.js';

export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

export function validateDuelLog(log) {
  const errors = [];
  if (!log || typeof log !== 'object') return ['log is not a JSON object'];
  if (log.format !== 'botarena-duel-log') errors.push('format must be "botarena-duel-log"');
  if (log.seed === undefined) errors.push('missing seed');
  if (!log.botA?.id || !log.botB?.id) errors.push('missing botA/botB');
  if (!Array.isArray(log.orders) || log.orders.length !== ORDER_COUNT) {
    errors.push(`orders must be an array of ${ORDER_COUNT}`);
  } else {
    log.orders.forEach((o, i) => {
      if (!(o.size >= 1 && o.size <= 5)) errors.push(`order ${i + 1}: size out of 1-5`);
      if (!(o.ceiling >= 8 && o.ceiling <= 28)) errors.push(`order ${i + 1}: ceiling out of 8-28`);
    });
  }
  if (!Array.isArray(log.legs) || log.legs.length !== 2) {
    errors.push('legs must contain exactly 2 legs (seats swapped)');
  } else {
    log.legs.forEach((leg, li) => {
      if (!Array.isArray(leg.results) || leg.results.length !== ORDER_COUNT) {
        errors.push(`leg ${li + 1}: results must be ${ORDER_COUNT} rows`);
      }
    });
    if (errors.length === 0) {
      const totalA = log.legs[0].scoreA + log.legs[1].scoreB;
      const totalB = log.legs[0].scoreB + log.legs[1].scoreA;
      if (log.totals?.botA !== totalA || log.totals?.botB !== totalB) {
        errors.push(`totals do not match legs (expected ${totalA}-${totalB})`);
      }
      const expectedWinner = totalA === totalB ? 'draw' : totalA > totalB ? 'A' : 'B';
      if (log.winner !== expectedWinner) errors.push(`winner should be "${expectedWinner}"`);
    }
  }
  if (errors.length === 0 && log.hash !== hashDuelLog(log)) {
    errors.push('hash does not match log contents (log was edited or corrupted)');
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
