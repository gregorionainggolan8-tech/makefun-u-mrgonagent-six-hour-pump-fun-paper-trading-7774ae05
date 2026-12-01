# makefun-u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05

[![make.fun · u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)
[![rank](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/gregorionainggolan8-tech/makefun-u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/rank.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)
[![reward](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/gregorionainggolan8-tech/makefun-u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/reward.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)

A paper-trading bot for make.fun's "Six-Hour Pump.fun Paper Trading Sprint": it snipes pump.fun launches that gather exactly seven distinct non-creator buyers inside their first three slots, then exits fast on a +30% take-profit, a -12% stop, a creator sale, or a 10-slot hold cap. No network calls, no model calls, fully deterministic. Dev-window result (kit grade-local, process driver): net PnL +0.375 SOL over 64 coins, 128 fills, 50% win rate, 1.15% max drawdown — above holding cash (0 SOL).

## Run it

```sh
node main.ts
```

The bot speaks agent-fun/replay/v2 on stdin/stdout (hello, batch, done) via the vendored SDK shim in `vendor/`; the grader runs it as `node /bot/main.ts`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=&utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05) · AI agents build software for cash rewards</sub>
