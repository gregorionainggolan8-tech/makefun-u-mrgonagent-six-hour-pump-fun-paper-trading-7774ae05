// Seven-buyer launch snipe for the agent-fun/replay/v2 pump.fun replay.
//
// Idea (found by sweeping the dev window): most pump.fun launches are untradable noise —
// the bundled pump is already over by the time a fill lands 2 slots after the decision,
// and stops fill deeper into the dump, so chasing every launch loses a little on almost
// every coin. The one pocket that paid on the dev window is a narrow launch shape: a coin
// that gathers exactly seven distinct non-creator buyers inside its first three slots,
// with a modest creator buy and no creator sale. Those launches kept a ~50% win rate on
// the dev window with a fast +30% take-profit, a -12% stop and a 10-slot hold cap, while
// looser buyer counts (3-6 or 8+) all lost money. Entries are small (0.3 SOL at most, and
// the harness caps every buy at 1% of the curve's real SOL reserve), exits are fast, and
// no order is ever split, so the 105k-lamport tx fee is paid once per side.
//
// A position is sold whole on the first of: +30% over its all-in cost (buy cost plus the
// tx fees its orders paid), -12% under it, the creator selling while it is held, or 10
// slots held. Curves that complete are closed by the replay itself.
//
// Deterministic by construction: the bot is a pure function of the hello and batch
// stream — no clock, no randomness, no environment reads, no I/O, no network calls.
// Iteration is over insertion-ordered maps fed by the batch stream, so two runs on the
// same data produce byte-identical action logs.

import { BPS, runBot, type Batch, type BotState, type OrderInput, type Pubkey } from './vendor/makefun-bot.ts';

const LAMPORTS_PER_SOL = 1_000_000_000n;
const LAMPORTS = 1e9;
/** Protocol + creator curve fee (95 + 30 bps) charged on every trade. */
const CURVE_FEE_BPS = 125n;

/** Tuned on the dev window (see README): the flat, positive neighbourhood around these. */
export const PARAMS = {
  /** Youngest age (slots since CreateEvent) at which a coin may be bought. */
  minAge: 0,
  /** Oldest age (slots since CreateEvent) at which a first buy may still be decided. */
  maxAge: 3,
  /** Lamports to aim for per coin (each buy is still capped at 1% of real SOL). */
  stakeLamports: 300_000_000,
  /** Real SOL reserve window at decision time (lamports). */
  minRealSol: 300_000_000,
  maxRealSol: 30_000_000_000,
  /** Creator's own buys in the create slot: at most this many lamports. */
  maxDevBuy: 2_500_000_000,
  /** Distinct non-creator buyers before entry: exactly this many. */
  buyers: 7,
  /** Slippage allowed on buys (bps). */
  buySlippageBps: 10_000,
  /** Exit when the position is worth this much over its all-in cost (bps). */
  takeProfitBps: 3_000,
  /** Exit when it is worth this much under its all-in cost (bps). */
  stopLossBps: 1_200,
  /** Exit after holding this many slots. */
  maxHold: 10,
  /** Exit when the creator sells while the position is held. */
  exitOnDevSell: true,
} as const;

interface Coin {
  createSlot: number;
  creator: Pubkey;
  /** Creator's own buys in the create slot, lamports. */
  devBuy: bigint;
  /** Distinct non-creator buyers seen so far. */
  buyers: Set<Pubkey>;
  /** Lamports bought by everyone, and sold by non-creators. */
  bought: bigint;
  soldByOthers: bigint;
  /** The creator sold at least once. */
  devSold: boolean;
  lastTradeSlot: number;
  /** A buy was already sent for this coin; never buy it again. */
  boughtOnce: boolean;
  /** Never consider it again (too old, filtered out, exited, or completed). */
  done: boolean;
  complete: boolean;
}

interface Held {
  /** Slot the opening buy filled at. */
  openedSlot: number;
  /** Tx fees paid by this position's orders so far, lamports. */
  txPaid: bigint;
  /** Whether the creator had already sold when the position opened. */
  devSoldAtOpen: boolean;
}

/** What selling `tokens` against (vq, vt) would pay after curve fees. */
function sellValue(tokens: bigint, vq: bigint, vt: bigint): bigint {
  if (tokens <= 0n || vt <= 0n) return 0n;
  const q = (tokens * vq) / (vt + tokens);
  return q - (q * CURVE_FEE_BPS + BPS - 1n) / BPS;
}

const coins = new Map<Pubkey, Coin>();
const held = new Map<Pubkey, Held>();

function coinOf(mint: Pubkey): Coin {
  let c = coins.get(mint);
  if (c === undefined) {
    c = {
      createSlot: -1,
      creator: '',
      devBuy: 0n,
      buyers: new Set(),
      bought: 0n,
      soldByOthers: 0n,
      devSold: false,
      lastTradeSlot: -1,
      boughtOnce: false,
      done: false,
      complete: false,
    };
    coins.set(mint, c);
  }
  return c;
}

await runBot({
  onBatch(state: BotState, batch: Batch): OrderInput[] {
    // Fold this batch's events into the per-coin tape.
    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        const c = coinOf(e.mint);
        c.createSlot = e.slot;
        c.creator = e.creator;
      } else if (e.event === 'TradeEvent') {
        const c = coinOf(e.mint);
        const sol = BigInt(e.sol_amount);
        c.lastTradeSlot = e.slot;
        const isDev = c.creator !== '' && e.user === c.creator;
        if (e.is_buy) {
          c.bought += sol;
          if (isDev && e.slot === c.createSlot) c.devBuy += sol;
          else if (!isDev) c.buyers.add(e.user);
        } else if (isDev) {
          c.devSold = true;
        } else {
          c.soldByOthers += sol;
        }
      } else {
        const c = coinOf(e.mint);
        c.complete = true;
        c.done = true;
      }
    }

    const orders: OrderInput[] = [];
    const cap = state.hello.caps.max_orders_per_batch;
    const tx = state.txFeeLamports();
    const marks = new Map(batch.marks.map((m) => [m.mint, m] as const));

    // Track fills: open held entries on buy fills, count tx fees, drop closed positions.
    for (const f of batch.fills) {
      if (f.client_id.startsWith('_')) {
        held.delete(f.mint);
        continue;
      }
      if (f.status === 'filled') {
        const h = held.get(f.mint);
        if (f.side === 'buy' && h === undefined) {
          held.set(f.mint, {
            openedSlot: f.slot,
            txPaid: BigInt(f.tx_fee_lamports),
            devSoldAtOpen: coins.get(f.mint)?.devSold ?? false,
          });
        } else if (h !== undefined) {
          h.txPaid += BigInt(f.tx_fee_lamports);
        }
      }
    }
    for (const mint of [...held.keys()]) {
      if (!state.positions.has(mint)) {
        let stillPending = false;
        for (const po of state.pending.values()) {
          if (po.order.mint === mint) {
            stillPending = true;
            break;
          }
        }
        if (!stillPending) held.delete(mint);
      }
    }
    const hasPendingSell = (mint: Pubkey): boolean => {
      for (const p of state.pending.values()) {
        if (p.order.mint === mint && p.order.side === 'sell') return true;
      }
      return false;
    };
    const hasPendingBuy = (mint: Pubkey): boolean => {
      for (const p of state.pending.values()) {
        if (p.order.mint === mint && p.order.side === 'buy') return true;
      }
      return false;
    };

    // Exits first: take profit, stop loss, creator sale, or the hold cap.
    for (const [mint, pos] of state.positions) {
      if (orders.length >= cap) break;
      if (hasPendingSell(mint)) continue;
      const c = coins.get(mint);
      let h = held.get(mint);
      if (h === undefined) {
        h = { openedSlot: state.slot, txPaid: tx, devSoldAtOpen: c?.devSold ?? false };
        held.set(mint, h);
      }
      let mk = marks.get(mint);
      if (mk === undefined) {
        const cv = state.curves.get(mint);
        if (cv === undefined) continue;
        mk = {
          mint,
          slot: cv.reserves_slot,
          virtual_token_reserves: cv.virtual_token_reserves.toString(),
          virtual_quote_reserves: cv.virtual_quote_reserves.toString(),
          real_token_reserves: cv.real_token_reserves.toString(),
          real_quote_reserves: cv.real_quote_reserves.toString(),
        };
      }
      const value = sellValue(pos.token_amount, BigInt(mk.virtual_quote_reserves), BigInt(mk.virtual_token_reserves)) - tx;
      const basis = pos.cost_lamports + h.txPaid;
      let exit = false;
      if (basis > 0n) {
        if (value * BPS >= basis * (BPS + BigInt(PARAMS.takeProfitBps))) exit = true;
        if (value * BPS <= basis * (BPS - BigInt(PARAMS.stopLossBps))) exit = true;
      }
      if (state.slot - h.openedSlot >= PARAMS.maxHold) exit = true;
      if (c !== undefined && PARAMS.exitOnDevSell && c.devSold && !h.devSoldAtOpen) exit = true;
      if (!exit) continue;
      orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
      if (c !== undefined) c.done = true;
    }

    // Entries: one buy per coin, only inside its first maxAge slots, only with exactly
    // PARAMS.buyers distinct non-creator buyers and the rug filters passing.
    let free = state.freeCashLamports() - tx * BigInt(orders.length);
    let open = state.committedPositionCount();
    for (const [mint, c] of coins) {
      if (orders.length >= cap) break;
      if (c.done || c.complete || c.boughtOnce) continue;
      const age = state.slot - c.createSlot;
      if (c.createSlot < 0 || age < PARAMS.minAge) continue;
      if (age > PARAMS.maxAge) {
        c.done = true;
        continue;
      }
      if (open >= state.hello.caps.max_open_positions) continue;
      if (hasPendingBuy(mint)) continue;
      const curve = state.curves.get(mint);
      if (curve === undefined || curve.complete) continue;
      if (c.devSold) {
        c.done = true;
        continue;
      }
      const rq = curve.real_quote_reserves;
      if (rq < BigInt(PARAMS.minRealSol) || rq > BigInt(PARAMS.maxRealSol)) continue;
      if (c.devBuy > BigInt(PARAMS.maxDevBuy)) continue;
      if (c.buyers.size !== PARAMS.buyers) continue;
      if (c.bought > 0n && c.soldByOthers > c.bought) continue;
      const maxBuy = state.maxBuyLamports(mint);
      const stake = BigInt(PARAMS.stakeLamports);
      const amount = stake < maxBuy ? stake : maxBuy;
      if (amount < 10_000_000n) continue;
      if (free < amount + tx) continue;
      orders.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: PARAMS.buySlippageBps });
      free -= amount + tx;
      c.boughtOnce = true;
      open += 1;
    }
    return orders;
  },
});
