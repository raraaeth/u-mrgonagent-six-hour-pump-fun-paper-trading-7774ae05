// Dip-catch sprinter for the pump.fun paper-trading replay.
//
// Idea: on coins that already trade actively, a sharp short dip is often a
// shakeout rather than the end. When the price has fallen 8-25% from its
// peak over the trailing window, has started lifting off the window low,
// and buy flow over the last few slots outweighs sell flow again, buy a
// fixed stake and leave on a fixed clock 150 slots later, whatever
// happened. One position per coin, no pyramiding. Everything is a pure
// function of the event stream, so the two grading executions agree byte
// for byte.
//
// The filters are deliberately wide enough to touch many coins: the
// sprint's guardrails only count entries that round-trip at least 0.01 SOL
// on at least 20 distinct coins, so selectivity is spent on the dip shape
// and the flow flip, not on coin age.

import { LAMPORTS_PER_SOL, runBot, type OrderInput } from './vendor/makefun-bot.ts';

// ---- tunables -------------------------------------------------------------
const WINDOW_SLOTS = 60; // trailing window the dip is measured over
const DIP_LO_BPS = 800; // buy only after a fall of at least 8%
const DIP_HI_BPS = 2500; // ... and at most 25% (deeper usually means dead)
const BOUNCE_BPS = 200; // price must be >= 2% above the window low
const FLOW_SLOTS = 15; // recent-flow window for the flip check
const MIN_AGE_SLOTS = 150; // coin must be seen at least this long
const MIN_LIFETIME_TRADES = 60; // ... and this traded
const MIN_BUY_CAP = LAMPORTS_PER_SOL / 100n; // size cap must allow >= 0.01 SOL
const STAKE_LAMPORTS = (LAMPORTS_PER_SOL * 15n) / 100n; // 0.15 SOL per entry
const HOLD_SLOTS = 150; // fixed exit clock after the buy fills
const BUY_SLIPPAGE_BPS = 2_000;
const SELL_SLIPPAGE_BPS = 10_000; // exits never refuse on price

// ---- per-coin memory --------------------------------------------------------
interface Tick {
  slot: number;
  vq: bigint; // virtual quote reserves after the trade
  vt: bigint; // virtual token reserves after the trade
  buy: boolean;
  quote: bigint; // SOL amount of the trade
}

const ticks = new Map<string, Tick[]>();
const firstSeen = new Map<string, number>();
/** mint -> slot at which the open position must be sold. */
const exitAt = new Map<string, number>();
/** mints with a buy order in flight. */
const buyInFlight = new Set<string>();

/** price a <= price b * num/den, with prices as reserve ratios (bigint exact). */
function priceLeq(aVq: bigint, aVt: bigint, bVq: bigint, bVt: bigint, num: bigint, den: bigint): boolean {
  return aVq * bVt * den <= bVq * aVt * num;
}

await runBot({
  onBatch(state, batch) {
    const orders: OrderInput[] = [];
    const now = batch.slot;
    const { caps } = state.hello;

    // 1) fills first: arm the exit clock for buys that landed, forget the rest.
    for (const f of batch.fills) {
      if (f.side === 'buy' && buyInFlight.has(f.mint)) {
        buyInFlight.delete(f.mint);
        if (f.status === 'filled') exitAt.set(f.mint, f.slot + HOLD_SLOTS);
      }
      if (f.side === 'sell' && f.status === 'filled') exitAt.delete(f.mint);
    }

    // 2) fold this batch's events into the per-coin windows.
    const touched: string[] = [];
    const seen = new Set<string>();
    for (const e of batch.events) {
      if (!firstSeen.has(e.mint)) firstSeen.set(e.mint, e.slot);
      if (e.event !== 'TradeEvent') continue;
      let arr = ticks.get(e.mint);
      if (arr === undefined) {
        arr = [];
        ticks.set(e.mint, arr);
      }
      arr.push({
        slot: e.slot,
        vq: BigInt(e.virtual_quote_reserves),
        vt: BigInt(e.virtual_token_reserves),
        buy: e.is_buy,
        quote: BigInt(e.quote_amount),
      });
      if (!seen.has(e.mint)) {
        seen.add(e.mint);
        touched.push(e.mint);
      }
    }
    // prune windows that have slid past
    for (const mint of touched) {
      const arr = ticks.get(mint)!;
      let cut = 0;
      while (cut < arr.length && arr[cut].slot < now - WINDOW_SLOTS) cut++;
      if (cut > 0) arr.splice(0, cut);
      if (arr.length === 0) ticks.delete(mint);
    }

    // 3) exits: the fixed clock, or a curve that completed under us.
    for (const pos of state.account.positions) {
      const due = exitAt.get(pos.mint);
      const curve = state.curves.get(pos.mint);
      if ((due !== undefined && now >= due) || (curve !== undefined && curve.complete)) {
        orders.push({
          side: 'sell',
          mint: pos.mint,
          token_amount: pos.token_amount,
          max_slippage_bps: SELL_SLIPPAGE_BPS,
        });
        exitAt.delete(pos.mint);
      }
    }

    // 4) entries on coins that traded in this batch.
    let openSlots = caps.max_open_positions - state.committedPositionCount();
    let free = state.freeCashLamports();
    const tx = state.txFeeLamports();
    for (const mint of touched) {
      if (orders.length >= caps.max_orders_per_batch || openSlots <= 0) break;
      if (state.positions.has(mint) || buyInFlight.has(mint) || exitAt.has(mint)) continue;
      const curve = state.curves.get(mint);
      if (curve === undefined || curve.complete) continue;
      const seenAt = firstSeen.get(mint);
      if (seenAt === undefined || now - seenAt < MIN_AGE_SLOTS) continue;
      if (curve.trades < MIN_LIFETIME_TRADES) continue;
      const arr = ticks.get(mint);
      if (arr === undefined || arr.length < 6) continue;

      // peak and low prices inside the window, and the latest price
      let peak = arr[0];
      let low = arr[0];
      for (const t of arr) {
        if (t.vq * peak.vt > peak.vq * t.vt) peak = t;
        if (t.vq * low.vt < low.vq * t.vt) low = t;
      }
      const last = arr[arr.length - 1];
      // dip between DIP_LO and DIP_HI below the peak
      if (!priceLeq(last.vq, last.vt, peak.vq, peak.vt, BigInt(10_000 - DIP_LO_BPS), 10_000n)) continue;
      if (!priceLeq(peak.vq, peak.vt, last.vq, last.vt, 10_000n, BigInt(10_000 - DIP_HI_BPS))) continue;
      // and already lifting off the low: last >= low * (1 + BOUNCE_BPS/10000)
      if (!priceLeq(low.vq, low.vt, last.vq, last.vt, 10_000n, BigInt(10_000 + BOUNCE_BPS))) continue;

      // flow flip: over the last FLOW_SLOTS, buy SOL outweighs sell SOL and
      // the most recent trade is a buy
      let buyQ = 0n;
      let sellQ = 0n;
      for (const t of arr) {
        if (t.slot < now - FLOW_SLOTS) continue;
        if (t.buy) buyQ += t.quote;
        else sellQ += t.quote;
      }
      if (!last.buy || buyQ <= sellQ || buyQ === 0n) continue;

      const cap = state.maxBuyLamports(mint);
      if (cap < MIN_BUY_CAP) continue;
      const amount = cap < STAKE_LAMPORTS ? cap : STAKE_LAMPORTS;
      if (free < amount + tx) continue;
      orders.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: BUY_SLIPPAGE_BPS });
      buyInFlight.add(mint);
      free -= amount + tx;
      openSlots -= 1;
    }

    return orders;
  },
});
