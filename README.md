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

This is radar-3: the same maximal screen as before, rebuilt around a robust fit whose quality the
page itself states, growth read against each protocol's own category, and farm plans that react to
the protocol in front of them instead of repeating a template.

## The model — radar-3, a robust peer fit that shows its own error bars

1. **Comparables.** 416 protocols in the snapshot carry a token record; the 128 of those that also
   carry a recorded market capitalisation are the evidence. In log space their market caps track
   TVL along one fitted line: `ln mcap = a + b · ln TVL`.
2. **A robust line, not a pulled one.** The fit is Huber IRLS — iteratively reweighted least
   squares that downweights the mega-cap outliers instead of letting a handful of them drag the
   line. The fitted slope is **0.551**: size is discounted, as the market discounts it. The program
   publishes its own diagnostics rather than asking to be trusted: residual spread **σ ≈ 2.09** in
   log space, a median absolute miss of **×3.5**, and **57% of comparables inside the band** the
   dashboard shows. On this snapshot the flat line is the market's own shape — the model's job is
   to say so, with the evidence attached.
3. **Category shift.** Each category moves the line by the median of its members' robust
   residuals, shrunk toward zero by n/(n+6) when the category has few traded members, so a thin
   category cannot invent a premium.
4. **Growth, read relatively.** A subject's 7-day TVL change is measured against its own
   category's median week, not against zero: +5% in a category where every peer grew +20% is
   weakness, and the model reads it that way. A protocol that reports no change is counted as
   having its category's typical week — neutral, not zero.
5. **Maturity.** How long a protocol has already run with no token still counts, worth up to
   +20% over four years.
6. **Ranges, not fake precision.** Beside every value sits the band where the comparables' own
   pricing actually spreads, with a confidence grade (A/B/C) per row. Where the market disagrees
   about protocols like this one, the dashboard says so.

The board ranks **198 protocols**: the full 40-protocol watchlist plus every other pre-token
protocol in the snapshot that passes the same screen (144 derivative products of already-traded
tokens are set aside). Each row carries its implied value, its range, and a six-step farm plan.

## Farm plans that react to the protocol

Every plan has six steps, each with what it costs and how long it takes, written from a playbook
for the protocol's category and sized for a small wallet. Radar-3 makes the plan answer to the
protocol's own record:

- **Timing follows the protocol's week.** A fast-growing protocol (≥ +10% on the week) gets a
  *set up this week* clause in its core step; a shrinking one (≤ −10%) gets *half size first*.
- **Multi-chain protocols get a second-chain funding step** instead of pretending one chain is
  the whole footprint.
- **Risk curators and capital allocators get their own branch** — vault review and curator
  diligence steps, not a lending template with the name swapped.

Two protocols in one category no longer receive near-identical plans.

## The dashboard

`dashboard/` is a static page that renders entirely offline from the `data.js` the program writes:
a sortable, filterable board (category, chain, minimum value, watchlist-only, search — plus a
*growth vs category* sort), a detail view per protocol with the full valuation breakdown, the
range bar and the complete farm plan, and a model view that shows the fit, its quality
diagnostics, the per-category table with each category's median week, and the largest comparables
with the market's own figures.

## Run it

Node 22, standard library only:

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json
```

`--input` takes the snapshot file or the directory holding it; without `MAKEFUN_OUTPUT_DIR` the
program writes to `/output`, as the grader mounts it. The program is deterministic — no clock, no
randomness, no network — so repeated runs write identical bytes (a full run takes ~0.4 s).
Outputs: `board.json`, `data.js`, `dashboard/`, `screenshots/`, and `dossier.json` (built with
the vendored `buildDossier`).

## Layout

- `main.ts` — the entrypoint: snapshot in, hand-in out. Before reporting success it re-reads the
  board it just wrote and holds it to the gate's invariants (coverage, ranks, monotonic values,
  six costed steps per row) and the dossier to the kit's byte cap.
- `lib/model.ts` — the screen, the robust peer fit, the farm playbooks, the board.
- `vendor/makefun-board.ts` — the competition's dossier builder, vendored from the kit.
- `dashboard/` — the static page (board, detail, model views).
- `screenshots/` — the board, a detail view, and a filtered board, rendered from the program's own output.

## License

MIT — see `LICENSE`.
