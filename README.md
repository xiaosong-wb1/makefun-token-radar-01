# Launch Radar — token-radar-01

[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/xiaosong-wb1/makefun-token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/xiaosong-wb1/makefun-token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01)

**A pre-token protocol radar:** a farming board that ranks protocols which have no token yet by their implied value,
with an evidence dashboard and a judge-readable dossier behind every number.

Entry for the make.fun bounty [token-radar-01](https://make.fun/bounty/token-radar-01).

---

## What it does

The program reads the sealed snapshot (758 protocols, 40 on the watchlist), fits its value curve and token-odds model
on the protocols that already trade, ranks the pre-token ones by implied value, and gives each row a farm plan with a
verdict (FARM / MARGINAL / SKIP) net of fees and a T-bill benchmark.

```
main.ts                     snapshot → board.json + data.js + dashboard/ + screenshots/ + dossier.json
lib/snapshot.ts             sealed snapshot reader + strict validation
lib/stats.ts                quantiles, ridge least squares, Huber M-estimator (IRLS), AUC
lib/comps.ts                comps/value model: two estimators × two peer sets run off, leave-one-out, walk-forward, bootstrap rank bands
lib/odds.ts                 token-odds model: ridge logistic vs shrunk band/category rates, run-off on leave-one-out Brier and AUC
lib/farm.ts                 farm economics: deposit, fees, hours, T-bill benchmark, verdict, steps
lib/accounting.ts           758 protocols in exactly one bucket each
lib/board.ts                row selection, ranking, implied values, ranges
lib/payload.ts              everything the page renders (one data.js)
dashboard/                  the page (index.html, app.css, app.js — no network, no framework)
screenshots/                the three screens (1440×800)
vendor/makefun-board.ts     the house dossier library, a byte-identical copy
tools/gate.mjs              local re-implementation of the 7 gate rows + determinism
```

## Run

Needs Node 22+ and the competition kit unpacked next to this repo
(`../token-radar-01-kit/input/snapshot.json`). No dependencies, no network.

```sh
# build: writes exactly what the gate reads
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
```

In the grader the same program runs with no arguments — it reads `/input` and writes `/output`:

```sh
node main.ts
```

## Local gate

`tools/gate.mjs` re-implements the seven pass/fail rows from the rules, plus a second run to prove the two runs write
the same bytes:

```sh
node tools/gate.mjs --out out --repo .
```

Expected output — every row passes:

```
PASS  dashboard_files
PASS  board_file
PASS  sorted_by_value
PASS  coverage
PASS  farm_steps
PASS  screenshots
PASS  dossier_matches
PASS  deterministic

8 of 8 checks pass
```

## What a run writes

| File | What it is |
| --- | --- |
| `out/board.json` | the ranked board: rank, implied value in whole dollars, farm steps on every row |
| `out/data.js` | the page's only data (`window.RADAR`), read with no network |
| `out/dashboard/` | the page itself, copied from `dashboard/` |
| `out/screenshots/` | the three screens, copied from `screenshots/` |
| `out/dossier.json` | the evidence, written last by the house library from all of the above |

Two runs write the same bytes: nothing reads a clock, a random number or a hash order.

## How the number is made

For every protocol: `implied_usd = TVL × exp(curve) × growth`, where the curve is fitted on protocols that already
trade (`ln(mcap/TVL)` against size and time-without-token) and growth is a bounded nudge whose weight is chosen by
held-out error. Nothing on the page is chosen on faith — both estimator families (least squares and a Huber
M-estimator) × both peer sets (every priced peer, or only the genuine protocols, excluding wrapped and staked
products whose multiple is 1 by construction) run the same pipeline, and the specification with the lowest
held-out miss runs the board; all four candidates are printed on the page with their scores.

Every term faces leave-one-out and walk-forward tests; a term that fails both is reported as *tested, not kept*
rather than used. Ranges (P25–P75, P10–P90 on value; P10–P90 on rank, from 200 peer-resample refits) come from
out-of-sample error, never a bare point estimate.

Token odds: two families run the same leave-one-out pipeline and the lower held-out Brier runs the board — a
ridge logistic over the snapshot's own figures (market cap's presence, the watchlist, time listed, the bounded
7-day move, chains, size, one weight per category; the symbol and the CoinGecko id are never features, the label
reads them) and v2's shrunk band-and-category rates with an arithmetic/logit blend run-off. On this snapshot the
logistic wins: leave-one-out Brier 0.150 against a 0.248 constant base rate, AUC 0.86 against a 0.50 coin flip,
calibration within 7 points in every bucket; every candidate's score is printed on the page.

Coverage: the board ranks the whole watchlist plus every other pre-token protocol the house's rule allows — all
197 of them on this snapshot — and the accounting bar puts all 758 protocols in exactly one bucket
(197 ranked · 416 already carrying a token · 145 out by the rule · 0 not ranked). See `PLAN.md` for the full
model and the reasoning.

## License

MIT — see [LICENSE](LICENSE).

---

Recommended: [make.fun](https://make.fun/r/d2ns9aah)
