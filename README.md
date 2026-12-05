# Launchfield — Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/suanx/launchfield/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/suanx/launchfield/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for the make.fun bounty **Build the best token launch
radar** (`token-radar-01`). It reads the sealed DefiLlama snapshot, separates
protocols that already record a token from protocols that record no token,
prices each candidate's hypothetical launch from the snapshot's own figures,
and writes a ranked board plus a static dashboard with a concrete farm plan
for every protocol.

## The model

```
implied value = TVL x category multiple x momentum x seasoning x breadth
```

- **Category multiple** — calibrated, not guessed. For each category it is
  the median market-cap/TVL of protocols in the snapshot whose token already
  trades, shrunk toward the global median (weight `n/(n+8)` in log space) and
  clamped to `[0.04, 0.85]`, so a thin category cannot dominate the board on
  one outlier. Already-token protocols are the yardstick; they never enter
  the board.
- **Momentum** — `1 + 0.32 * tanh(change_7d / 16)`; an unreported 7-day
  change scores 0.97.
- **Seasoning** — `0.84 + 0.26 * (1 - exp(-ageYears / 1.7))`: running longer
  with no token recorded means more accumulated users, with diminishing
  returns. An unreported listing date scores a neutral 0.96.
- **Breadth** — `1 + 0.055 * log2(chain count)`, capped at 1.28.

The candidate pool is every protocol that records no token (no gecko id, no
symbol), minus wrapped/staked/bridged products and exchange balances
(Bridge, Canonical Bridge, Cross Chain Bridge, Liquid Staking, Liquid
Restaking, Restaked BTC and CEX categories, wrapper words in the name,
version suffixes, exchange prefixes). The house watchlist is a floor, never
a ceiling: every watchlist protocol is on the board, and so are the early
protocols below the $50M floor that the radar exists to find. A separate
signal score (0–100: size, seasoning, momentum, breadth) tiers each protocol
Prime / Strong / Watch / Early.

Each row's farm plan is category-shaped and concrete: capital sized to the
protocol's rank, the cheapest listed chain named for honest gas budgets, a
weekly cadence over 8–12 weeks, a second-chain position where one exists,
and an exit rule. Every step carries a cost and a time.

"Records no token" is a statement about the snapshot's record, not proof
that no token exists. Implied values are this radar's own claim about what a
launch would be worth if the record stayed as it is; they predict neither
whether nor when a token is issued.

## Run it

Node 22.18 or later, standard library only:

```
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
```

Without `--input` it reads `/input/snapshot.json` (the grader's mount), or
`$MAKEFUN_INPUT`. It writes `out/board.json`, `out/dashboard/` (with the
generated `data.js` beside the page), `out/screenshots/` and
`out/dossier.json` via `buildDossier` from `vendor/makefun-board.ts`.
Two runs on the same snapshot write identical bytes.

## Layout

- `main.ts` — snapshot in, board + dashboard data + dossier out
- `dashboard/` — `index.html`, `app.css`, `app.js` (no network references;
  sortable, filterable, detail view per protocol, deep-linkable state such
  as `?cat=RWA&detail=<slug>`)
- `screenshots/` — the board, a detail view, a filtered view
- `vendor/makefun-board.ts` — the kit's dossier library, copied byte for byte

## License

MIT — see `LICENSE`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=0g1hb653&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
