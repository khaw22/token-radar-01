# Token Launch Radar — radar-3

[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounties/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/khaw22/token-radar-01/rank.svg)](https://make.fun/bounties/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/khaw22/token-radar-01/reward.svg)](https://make.fun/bounties/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**Which pre-token protocol is worth farming next, and what do you do about it?**
This entry reads the sealed DefiLlama snapshot the bounty ships (758 protocols,
fetched 2026-11-14), works out which of them still record no token and are not a
wrapped or staked product of one that trades, ranks those by what their launch
would be worth, and hands in a dashboard that shows the board, a detail view for
every protocol, and the six concrete steps to farm each one.

## The screen

- 758 protocols at or above $5,000,000 TVL.
- 342 record no token (no CoinGecko id, no symbol).
- 144 of those are set aside as derivative products — the bridge, canonical
  bridge, liquid staking, liquid restaking, restaked BTC and CEX categories,
  versioned re-launches, exchange house products, and names carrying a whole
  word *wrapped*, *staked* or *staking*. A wrapped token is not a launch still
  to come.
- **198 are ranked**, and all 40 watchlist protocols are among them.

## The value model

Protocols whose tokens already trade are the evidence: 128 of them carry both a
market cap and a TVL. A **Huber IRLS peer fit** — least squares that downweights
the outliers a plain line would chase — fits log market cap on log TVL:

```
log value = 6.4732 + 0.5513 × log TVL
```

Each category then shifts the line by the median of its own peers' residuals,
shrunk by n/(n+6) so a category with one traded peer borrows most of the
market's line instead of inventing its own. Two readings of the snapshot's own
figures adjust the result:

- **Growth is read against the category.** A protocol's clamped 7-day change
  minus its category's median week: +5% in a category where every peer grew
  20% counts as falling behind. An unreported week counts as a typical one.
- **Maturity** adds up to +20% across four years of running with no token.

Fit quality is computed by the program and printed on the dashboard, not
asserted: **σ 2.0944** of log scatter, a **typical miss of ×3.5**, and **76.6%
of traded peers land inside the range the board prints for them**. The line is
flat because the market's own launches are flat against TVL; the radar says so.
Ranges are each category's own scatter blended toward the market's, and
confidence follows the evidence — A needs eight or more traded peers and a
tight scatter, and on this snapshot no category earns one; the honest top
grade here is B.

## Farm plans

Every row carries six steps generated from the protocol's own figures — its
category's playbook (lending loops, LP ranges, vault deposits, curator and
allocator branches, RWA onboarding, CDP minting, trading cadence, chain use),
its chains (a second-chain funding step for multi-chain protocols, depth for
single-chain ones), its size (the starting stake follows its TVL), and its
week (the timing clause: growing against peers → set up this week; shrinking →
half size first). Each step names what it costs and how long it takes. The
dashboard's detail view regenerates the same plan from the same templates, so
the plan a reader sees is the plan the board hands in.

## The dashboard

A static page (`dashboard/`) that renders with no network: a sortable,
filterable board, a detail view per protocol with the full valuation
breakdown and a range bar, and a model view carrying the fit-quality section
and the per-category table. Its source is written to be read whole — the
dossier shows every file.

## Running it

```
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json
```

Node 22.18 or later, standard library only. The program writes `board.json`,
the dashboard with its `data.js`, the screenshots and `dossier.json` to the
output directory, verifies its own board against the gate's invariants
(coverage, ranks, ordering, step lengths, dossier cap) before reporting
success, and is deterministic: two runs write the same bytes.

## Layout

- `main.ts` — the program: snapshot in, board + dashboard + dossier out.
- `lib/model.ts` — the screen, the robust peer fit, the adjustments, the
  farm-plan generator, and the board's self-checks.
- `dashboard/` — the page: `index.html`, `app.css`, `app.js`, and the
  `data.js` the program writes beside it at run time.
- `screenshots/` — the board, a detail view (OnRe, rank 9, confidence B,
  9 traded RWA comparables) and the filtered Lending view, rendered from the
  program's own output at 1440×1440.
- `vendor/makefun-board.ts` — the kit's dossier library, byte for byte.
