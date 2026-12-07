# btc-ledger-trend

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/ekohsndoko-star/btc-ledger-trend/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/ekohsndoko-star/btc-ledger-trend/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A patient trend-following bot for make.fun's "BTC Ledger: Trade 3 Assets, Keep the Most BTC" bounty: it reads 15-minute candles for ETH, SOL and RAY quoted in BTC, trades only on a confirmed EMA(6/18) crossover through a 0.3% hysteresis band, sizes each buy at 20% of total holdings, and protects the score's drawdown multiplier with a 4% trailing stop and an equity guard. On the practice window it makes 9 trades, finishes with 1.038 BTC at a 1.22% worst drawdown, score 1.025 — against 0.621 for the candle-momentum baseline. The 30% version scored 1.037 on practice but only 0.955 on the same window mirrored into a downtrend; the 20% version trades ~1.2% of practice score for a better worst case (0.970) — see STRATEGY.md for the full robustness evidence.

## Run it

```sh
# feed 15-minute candles (one JSON line per candle) on stdin; one decision per line on stdout
node main.ts < candles.ndjson
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=pvs15004&utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
