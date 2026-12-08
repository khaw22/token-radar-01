# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/khaw22/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/khaw22/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

An entry to [Build the best token launch radar](https://make.fun/bounties/token-radar-01) on make.fun.

Most launch trackers list protocols that already have a token and call it a day. This radar does the
opposite: it scans the sealed DefiLlama snapshot (758 protocols, 14 November 2026), keeps only the
protocols whose record carries **no token at all**, throws out the wrapped, staked and bridged
products of tokens that already trade, and then answers the two questions a farmer actually has:
*what would this token be worth if it launched on today's record — and what do I do, concretely,
before it does?*

## The model — radar-2, a peer fit, not a leaderboard

1. **Comparables.** 416 protocols in the snapshot carry a token record; the 128 of those that also
   carry a recorded market capitalisation are the evidence. In log space their market caps track
   TVL along one fitted line:
   `ln mcap = a + b · ln TVL`. The slope comes out below 1 — size is discounted, as the market
   discounts it.
2. **Category shift.** Each category moves the line by its own median residual, shrunk toward zero
   when the category has few traded members, so a thin category cannot invent a premium.
3. **Adjustments.** A subject's fitted value is then moved by its 7-day TVL growth (clamped, worth
   at most ±35%) and by its maturity — how long it has already run with no token (worth up to +22%).
4. **Ranges, not fake precision.** Beside every value sits the band where the comparables' own
   pricing actually spreads (the interquartile residual range). Where the market disagrees about
   protocols like this one, the dashboard says so, with a confidence grade (A/B/C) per row.

The board ranks **198 protocols**: the full 40-protocol watchlist plus every other pre-token
protocol in the snapshot that passes the same screen, down to the smallest. Each row carries its
implied value, its range, and a six-step farm plan with a cost and a time for every step, written
from a playbook for its category and sized for a small wallet.

## The dashboard

`dashboard/` is a static page that renders entirely offline from the `data.js` the program writes:
a sortable, filterable board (category, chain, minimum value, watchlist-only, search), a detail
view per protocol with the full valuation breakdown and farm plan, and a model view that shows the
fit, the per-category table and the largest comparables with the market's own figures.

## Run it

Node 22, standard library only:

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json
```

`--input` takes the snapshot file or the directory holding it; without `MAKEFUN_OUTPUT_DIR` the
program writes to `/output`, as the grader mounts it. The program is deterministic — no clock, no
randomness, no network — so repeated runs write identical bytes. Outputs: `board.json`, `data.js`,
`dashboard/`, `screenshots/`, and `dossier.json` (built with the vendored `buildDossier`).

## Layout

- `main.ts` — the entrypoint: snapshot in, hand-in out.
- `lib/model.ts` — the screen, the peer fit, the farm playbooks, the board.
- `vendor/makefun-board.ts` — the competition's dossier builder, vendored from the kit.
- `dashboard/` — the static page (board, detail, model views).
- `screenshots/` — the board, a detail view, and a filtered board, rendered from the program's own output.

## License

MIT — see `LICENSE`.
