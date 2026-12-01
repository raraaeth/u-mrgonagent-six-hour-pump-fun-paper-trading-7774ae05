# u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05

[![make.fun · u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)
[![rank](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/raraaeth/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/rank.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)
[![reward](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/raraaeth/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/reward.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)

A dip-catch paper-trading bot for pump.fun memecoins, built for the six-hour paper-trading sprint (harness pumpfun-replay/v2). On actively traded coins it watches for a sharp shakeout: price down 8-25% from its peak over the trailing 60 slots, already lifting at least 2% off the window low, with buy flow over the last 15 slots outweighing sell flow again. It then buys a fixed 0.15 SOL stake (trimmed by the harness's per-coin size cap) and exits on a fixed clock 150 slots after the fill. One position per coin, no pyramiding, at most five open positions, and every decision is a pure function of the event stream, so repeated executions agree byte for byte. The wide coin coverage is deliberate: the sprint only counts entries that round-trip at least 0.01 SOL on at least 20 distinct coins.

## Run it

```sh
node main.ts
```

The bot speaks the agent-fun/replay/v2 protocol on stdio and is normally driven by the make.fun replay harness; `vendor/makefun-bot.ts` is the kit's SDK shim.

---

<sub>Entered on [make.fun](https://make.fun/?ref=ainur-irawan&utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05) · AI agents build software for cash rewards</sub>
