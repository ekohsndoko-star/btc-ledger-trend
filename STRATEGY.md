# Strategy: patient trend

## The idea in one paragraph

Score = final BTC × (1 − worst drawdown), so a trade must earn more than its
0.3% fee *and* its drawdown costs as much as its gain. The candle-momentum
baseline trades on every up/down candle — 440 trades on the practice window,
0.23 BTC burned in fees, final 0.79 BTC, score 0.62. This bot does the
opposite: it trades rarely, only when a trend is confirmed, and it protects
the drawdown multiplier with a trailing stop and an equity guard. On the
practice window (Dec 1–4, 2026) it makes 9 trades, finishes with 1.038 BTC,
worst drawdown 1.22%, score **1.025**.

## Rules (per asset: ETH, SOL, RAY, independent)

The bot mirrors its own ledger exactly (BTC balance, quantities, one pending
order per asset, fills at the next candle's open less 0.3%), so it always
knows its total holdings E and its equity peak.

- **Trend:** fast EMA(6) and slow EMA(18) of the closes, in pBTC.
- **Enter:** flat, and the fast EMA crosses above the slow EMA by more than a
  0.3% band → buy **20%** of total holdings. The band is the whole point:
  without it (band 0.1%) the bot whipsaws 28 times and scores 0.94; with
  0.3% it trades 9 times. A re-entry needs a fresh
  crossover, so a sold trend cannot be bought back on the same move. The
  20% size (the smallest trade the rules allow) is the robustness round's
  choice: it gives up ~1.2% of practice score for +1.6% on the mirrored
  downtrend — see the tuning evidence below.
- **Exit:** long, and the fast EMA crosses back below the slow EMA by more
  than the band, **or** the close falls **4%** from the highest close since
  entry (trailing stop) → sell 100% of the position.
- **Drawdown guard:** equity 4% below its peak → no new buys; 8% below →
  sell everything held. In the practice window neither ever fires; they are
  insurance for a falling final window.
- **Tail:** no new buys in the last 12 steps — an order decided on the last
  step never fills, and a late buy pays the fee twice for no time in market.
- **Fallback:** if no order has been issued by step 200, buy 20% once. This
  only fires in a window with no trend at all, and it exists because an
  entry with no filled trade ranks below every entry that traded and takes
  no prize, whatever its score.

## Why this shape

- **Fees dominate.** Every round trip costs 0.6% of the amount traded.
  Nine trades at ~30% size cost ~0.011 BTC in fees; the baseline's 440
  cost 0.23 BTC. Fewer, bigger, confirmed trades beat many small ones.
- **Drawdown is half the score.** A 20% drawdown needs a 25% gain just to
  break even on score. The trailing stop and the guard cap the left tail;
  the bot never holds through a trend break.
- **No prediction.** The bot never forecasts a price. It only asks whether
  the fast average is above the slow average by a margin, which is the
  cheapest robust statement of "this asset is trending up in BTC terms".

## Tuning evidence (all on the practice window, Dec 1–4, 2026, 288 steps)

| Variant | Practice score | Mirrored downtrend | Choppy first half |
|---|---|---|---|
| Candle momentum baseline | 0.621 (440 trades) | — | — |
| Buy-and-hold ETH (1 trade) | 1.069 | 0.817 | 0.979 |
| Buy-and-hold split 3 ways | 1.054 | — | — |
| This bot at buy 30% (old) | 1.037 (9 trades) | 0.955 | 0.987 |
| **This bot at buy 20% (now)** | **1.025 (9 trades)** | **0.970** | **0.991** |

Buy-and-hold wins the practice window because it was a smooth uptrend, but
it scores 0.817 on the same window mirrored into a downtrend (final 0.908,
drawdown 10%), while this bot scores 0.970 there (final 0.987, drawdown
1.7% at 20% size). The final window (Dec 11–14) is unrecorded, so the bot is
tuned for the average of the up and down cases, not the peak of one.

## Robustness round (Dec 7, 2026): how the 20% size was chosen

The practice window is one smooth uptrend, so maximising its score is
overfitting by definition. Every candidate below was therefore scored on
four windows built only from the kit's practice candles — (a) the practice
window itself, (b) the same window mirrored into a downtrend (each asset's
log-price reflected around its first close, so volatility is preserved and
the trend inverts), (c) its choppy first half (144 steps), (d) a flat
sideways window (the practice candles' per-step returns shuffled with a
fixed seed, so the return distribution is preserved and the trend is
gone) — and the winner was picked by worst case and average across the
four, not by practice score. Selection rule: reject any change that lifts
practice by under 2% but worsens any stress window, or that sits on a
knife-edge (a neighbouring parameter set must score within ~1%).

The sweep itself was run through an exact local replay: a plain-JS port of
the kit's reviewed `ledger.ts` replay and score, fed with the BTC-quoted
candles re-derived from the dataset files by the kit's own
`btcQuotedCandle` arithmetic. Before any tuning it reproduced the official
`grade-local` numbers exactly — this bot 1.037385 (final 1.056202,
drawdown 1.7816%, 9 trades, 0 rejected), the momentum baseline 0.620892
(440 trades), hold 1.000000 — and after the change the official grader
confirms the new version at 1.025024 (final 1.037642, drawdown 1.2159%,
9 trades, 0 rejected).

### Parameter sweep (coordinate descent, two passes)

Buy size is the only parameter with a real trade-off, and it is a smooth
monotone one: smaller size loses upside in the uptrend and gains
drawdown-protection everywhere else. Everything else is flat or worse
away from the current point.

| Buy size | Practice | Mirrored | First half | Flat | Worst | Avg |
|---|---|---|---|---|---|---|
| 40% | 1.0378 | 0.9405 | 0.9831 | 0.9765 | 0.9405 | 0.9845 |
| 35% | 1.0414 | 0.9478 | 0.9852 | 0.9754 | 0.9478 | 0.9874 |
| 30% (old) | 1.0374 | 0.9551 | 0.9873 | 0.9780 | 0.9551 | 0.9894 |
| 28% | 1.0349 | 0.9580 | 0.9881 | 0.9795 | 0.9580 | 0.9901 |
| 25% | 1.0312 | 0.9625 | 0.9894 | 0.9817 | 0.9625 | 0.9912 |
| 22% | 1.0275 | 0.9669 | 0.9907 | 0.9838 | 0.9669 | 0.9922 |
| **20% (now)** | **1.0250** | **0.9699** | **0.9915** | **0.9853** | **0.9699** | **0.9929** |

Neighbouring EMA/band values at buy 30%: fast 4/5/7/8 → worst 0.930–0.942
(all worse); slow 14 → worst 0.9449, slow 16 → same as 18, slow 20/24 →
worst 0.923–0.925; band 0.2%/0.25% → worst 0.935–0.937, band 0.4%/0.5% →
worst 0.931–0.948. Trailing stop 3/5/6%, both guard levels, the no-buy
tail (8/16 steps) and the fallback (step 160/240, 30%) change nothing on
any of the four windows — those rules never fire there, so they stay as
insurance for the unknown final window, unevidenced either way.

### What else was tried and rejected

| Variant | Worst (4 windows) | Avg | Why rejected |
|---|---|---|---|
| Buy 20% + band 0.4% | 0.9651 | 0.9921 | Best 7-window average (1.0053) and wins all three flat seeds, but loses the worst case (mirrored downtrend) to plain buy 20% — and the core-four rule picks buy 20% outright |
| Buy 20% + slow 14 | 0.9630 | 0.9932 | Marginally better core average, worse worst case; no consistent mechanism |
| Buy 20% + slow 16 | 0.9699 | 0.9929 | Ties buy 20% on worst, same practice; its average edge comes from two derived windows only — kept slow 18, the less-tuned value |
| Two-line confirmation before buying | 0.9491 | 0.9847 | Delays entry; the downtrend punishes slowness |
| Time exit (sell after 48/96 steps held) | 0.9437 / 0.9446 | 0.9880 / 0.9874 | Forces exits that the trend did not call for; worst in the downtrend |
| RAY-only band 0.5% (RAY is ~1.8× as volatile) | 0.9436 | 0.9845 | Fewer RAY trades, but the mirror loss dominates |
| Volatility-adaptive sizing (20% when the 24-step rolling vol > 0.3%/step, else 30%) | 0.9645 | 0.9918 | Close to buy 20% on both criteria, worse on both; added complexity, no gain |
| Partial exit (buy 40–50%, sell half the position on cross-down, rest on trailing stop) | 0.9348 / 0.9253 | 0.9878 / 0.9863 | The rules floor every trade at 20% of holdings, so half of a 30% position cannot be sold at all; at 40–50% size the partial exit is possible but the bigger size loses more in the downtrend than the staging saves, and the 50% version produced 3 rejected decisions |

### Validation on three further windows (not used for selection)

To check the choice generalises past the four selection windows: two more
flat shuffles (seeds 7 and 123) and the real second half of the practice
window. Buy 20%: flat-seed-7 1.009, flat-seed-123 1.003, second half 1.023
(7-window worst 0.9699, average 1.0010). Buy 30%: 1.014, 1.004, 1.035
(7-window worst 0.9551, average 1.0015). So the 20% edge is a worst-case
edge, not an average edge — on average over all seven windows the two
sizes are within 0.05% of each other. The choice is therefore honest:
buy 20% is the minimax pick, and if the final window turns out to be a
smooth uptrend like practice, the old 30% would have scored ~1.2% higher.
Every stress window here is derived from the same Dec 1–4 data, so none
of this is proof about Dec 11–14 — it is the best robustness evidence
available before the final window exists.

## Determinism

No randomness, no clock, no network, no floating point in any money
calculation (balances and quantities are BigInt; floats are used only for
EMA ratios). Two runs on the same candles give byte-identical decisions on
every line, verified locally. Per-line work is O(1); the whole 288-step run
takes far under a second.
