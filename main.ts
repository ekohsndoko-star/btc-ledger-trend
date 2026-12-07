// BTC Ledger bot: "patient trend" — EMA-crossover trend following with a
// hysteresis band, a trailing stop, and a drawdown guard. One file, Node 22
// standard library only, no network, no clock, no randomness: every decision
// is a pure function of the candle lines seen so far, so two runs on the same
// candles give byte-identical answers.
//
// The market (see STRATEGY.md for the full reasoning): 15-minute candles in
// pBTC per unit, three assets (ETH, SOL, RAY) quoted in BTC, one line per
// asset per step in that order, starting from 1 BTC. A buy spends a percent
// of total holdings and fills at the next candle's open, less a 0.3% fee; a
// sell works the same way. Score = final BTC x (1 - worst drawdown), so a
// trade must earn more than its fee and its drawdown costs as much as its
// gain. The bot therefore trades rarely, only on a confirmed trend, and
// stops buying when its own equity is falling.
//
// What it tracks of its own ledger (mirroring the replay's rules exactly):
//   - BTC balance, quantity held per asset, and one pending order per asset.
//     An order decided on an asset's line fills at that asset's next
//     candle's open, but only when that next line closes exactly one step
//     later; otherwise the order was rejected and nothing changed.
//   - Total holdings E = balance + every position at its latest close.
//   - Equity peak, for the drawdown guard.
//
// Per asset, per line:
//   - Update the fast (6) and slow (18) EMAs of the closes.
//   - Flat and the fast EMA has crossed above the slow EMA by more than the
//     0.3% band: buy 20% of total holdings (never more than the BTC balance
//     less the buys still waiting to fill).
//   - Long and the fast EMA has crossed back below the slow EMA by more than
//     the band, or the close has fallen 4% from the highest close since
//     entry: sell everything.
//   - Equity 4% below its peak: no new buys; 8% below: sell everything held.
//   - No new buys in the last 12 steps (an order decided on the last step
//     never fills, and a late buy pays the fee twice for no time in market).
//   - Fallback: if no order has been issued by step 200, buy 20% of the
//     first asset's line, so the entry always clears the "at least one
//     filled trade" bar even in a window with no trend at all.

const STEP_MS = 15 * 60_000;
const TOTAL_STEPS = 288;
const QTY_PER_UNIT = 1000000000000n;
const START_PBTC = 1000000000000n;

// Strategy parameters. Chosen by a robustness sweep (see STRATEGY.md), not
// by the practice score alone: the practice window is one smooth uptrend,
// so a bigger buy looks better there and worse everywhere else. BUY_PCT 20
// (the smallest trade the rules allow) gives up ~1.2% of practice score for
// +1.6% on the mirrored downtrend and a better average across the four
// stress windows; every neighbour (buy 22-28, band 0.25-0.4%, fast 5-8,
// slow 14-24) scores within ~1%, so this is a broad plateau, not a spike.
const FAST_LEN = 6;
const SLOW_LEN = 18;
const BAND = 0.003; // 0.3% hysteresis around the slow EMA
const BUY_PCT = 20;
const TRAIL_PCT = 4; // trailing stop, % below the highest close since entry
const GUARD_PAUSE_PCT = 4; // equity drawdown that pauses new buys
const GUARD_EXIT_PCT = 8; // equity drawdown that sells everything held
const NO_BUY_TAIL = 12; // last steps in which no new buy is opened
const FALLBACK_STEP = 200; // step by which at least one order must exist
const FALLBACK_PCT = 20;
const HOLD = { action: 'hold' } as const;

interface AssetState {
  emaFast: number | null;
  emaSlow: number | null;
  above: boolean; // fast above slow (with band) on the previous line
  qty: bigint;
  latest: bigint;
  pending: { side: 'buy' | 'sell'; amount: bigint; t: number } | null;
  entryPeak: bigint;
}

const ASSETS = ['ETH', 'SOL', 'RAY'] as const;
const state = new Map<string, AssetState>();
for (const a of ASSETS) {
  state.set(a, { emaFast: null, emaSlow: null, above: false, qty: 0n, latest: 0n, pending: null, entryPeak: 0n });
}

let balance = START_PBTC;
let step = -1;
let lastT = 0;
let peakEquity = START_PBTC;
let flatMode = false;
let ordersIssued = 0;

const kFast = 2 / (FAST_LEN + 1);
const kSlow = 2 / (SLOW_LEN + 1);

/** Total holdings: BTC balance plus every position at its latest close. */
function equity(): bigint {
  let e = balance;
  for (const s of state.values()) if (s.qty > 0n) e += (s.qty * s.latest) / QTY_PER_UNIT;
  return e;
}

/** BTC still free to spend: balance less the buys still waiting to fill. */
function freeBalance(): bigint {
  let reserved = 0n;
  for (const s of state.values()) if (s.pending !== null && s.pending.side === 'buy') reserved += s.pending.amount;
  return balance - reserved;
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays
 * inside its line (the replay never sends one), an empty line is a line, and
 * a last line with no newline is yielded too. Each is answered before the
 * next is read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

/** Sell the whole position of one asset (or null when there is nothing to sell). */
function sellAll(asset: string, s: AssetState, eq: bigint, close: bigint): object | null {
  const want = eq; // 100% of holdings is at least the whole position
  let q = (want * QTY_PER_UNIT) / close;
  if (q > s.qty) q = s.qty;
  if (q <= 0n) return null;
  s.pending = { side: 'sell', amount: q, t: lastT };
  s.entryPeak = 0n;
  ordersIssued += 1;
  return { action: 'sell', pct: 100 };
}

/** Buy pct% of total holdings of one asset (or null when it cannot be afforded). */
function buySome(asset: string, s: AssetState, eq: bigint, pct: number): object | null {
  let spend = (eq * BigInt(pct)) / 100n;
  const room = freeBalance();
  if (spend > room) {
    const affordable = Number((room * 100n) / eq);
    if (affordable < 20) return null;
    pct = affordable;
    spend = (eq * BigInt(pct)) / 100n;
  }
  s.pending = { side: 'buy', amount: spend, t: lastT };
  s.entryPeak = 0n; // set from the close below by the caller when entering
  ordersIssued += 1;
  return { action: 'buy', pct };
}

/**
 * The decision for one candle line. A line it cannot read (never sent by the
 * replay: not JSON, a price that is not a U64 decimal of at most 20 digits)
 * is answered hold, so it stays in lockstep whatever comes.
 */
function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (typeof asset !== 'string' || !Number.isSafeInteger(t) || typeof open !== 'string' || typeof close !== 'string' || !/^[0-9]{1,20}$/.test(open) || !/^[0-9]{1,20}$/.test(close)) return HOLD;
  const s = state.get(asset);
  if (s === undefined) return HOLD; // only ETH, SOL, RAY are traded
  const o = BigInt(open);
  const k = BigInt(close);
  if (t as number !== lastT) {
    step += 1;
    lastT = t as number;
  }
  // The order decided on this asset's previous line filled at this candle's
  // open only when this is the very next step; otherwise it was rejected.
  if (s.pending !== null) {
    const p = s.pending;
    s.pending = null;
    if ((t as number) === p.t + STEP_MS) {
      if (p.side === 'buy') {
        const q = ((p.amount * 9970n) / 10000n) * QTY_PER_UNIT / o;
        if (q > 0n) {
          balance -= p.amount;
          s.qty += q;
        }
      } else {
        const gross = (p.amount * o) / QTY_PER_UNIT;
        balance += (gross * 9970n) / 10000n;
        s.qty -= p.amount;
      }
    }
  }
  s.latest = k;
  // EMA update (float; closes are ~1e10 pBTC, far inside float precision for a ratio).
  const cn = Number(k);
  s.emaFast = s.emaFast === null ? cn : cn * kFast + s.emaFast * (1 - kFast);
  s.emaSlow = s.emaSlow === null ? cn : cn * kSlow + s.emaSlow * (1 - kSlow);
  const above = s.emaFast > s.emaSlow * (1 + BAND);
  const below = s.emaFast < s.emaSlow * (1 - BAND);
  const wasAbove = s.above;
  s.above = above;

  const eq = equity();
  if (eq > peakEquity) peakEquity = eq;
  const dd = Number(peakEquity - eq) * 100 / Number(peakEquity); // % below peak
  const stepsLeft = TOTAL_STEPS - step - 1;
  const held = s.qty > 0n;

  // Drawdown guard: a deep fall sells everything; a moderate one pauses buys.
  if (dd >= GUARD_EXIT_PCT) {
    if (held) return sellAll(asset, s, eq, k) ?? HOLD;
    return HOLD;
  }
  if (dd >= GUARD_PAUSE_PCT) flatMode = true;
  if (dd < GUARD_PAUSE_PCT / 2) flatMode = false;

  if (held) {
    if (k > s.entryPeak) s.entryPeak = k;
    const drop = Number(s.entryPeak - k) * 100 / Number(s.entryPeak);
    if (drop >= TRAIL_PCT) return sellAll(asset, s, eq, k) ?? HOLD;
    if (below) return sellAll(asset, s, eq, k) ?? HOLD;
    return HOLD;
  }

  // Flat: buy only on a fresh crossover above the band, and not in the tail.
  if (above && !wasAbove && !flatMode && stepsLeft > NO_BUY_TAIL) {
    const r = buySome(asset, s, eq, BUY_PCT);
    if (r !== null) {
      s.entryPeak = k;
      return r;
    }
  }
  // Fallback: a window with no trend at all must still clear the "at least
  // one filled trade" bar, so open a small position once, late in the window.
  if (ordersIssued === 0 && step >= FALLBACK_STEP && stepsLeft > NO_BUY_TAIL && !flatMode) {
    const r = buySome(asset, s, eq, FALLBACK_PCT);
    if (r !== null) {
      s.entryPeak = k;
      return r;
    }
  }
  return HOLD;
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in, in lockstep.
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
