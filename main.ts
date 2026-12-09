// main.ts — Token Launch Radar (radar-3).
//
// Reads the sealed snapshot (--input, default /input/snapshot.json), builds
// the ranked board with lib/model.ts, and writes the hand-in to the output
// directory (MAKEFUN_OUTPUT_DIR, default /output):
//   board.json            the ranked board, one row per protocol
//   dashboard/            the page, with its data.js written beside it
//   screenshots/          the three screenshots, copied from the repository
//   dossier.json          buildDossier's dossier of the dashboard + screenshots
//
// The program is deterministic: two runs over the same snapshot write the
// same bytes. Standard library only.

import { chmodSync, cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBoard, boardIssue, type Snapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const root = dirname(fileURLToPath(import.meta.url));

function inputPath(): string {
  const i = process.argv.indexOf('--input');
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : '/input/snapshot.json';
}

function main(): void {
  const snapshot = JSON.parse(readFileSync(inputPath(), 'utf8')) as Snapshot;
  const board = buildBoard(snapshot);
  const issue = boardIssue(board, snapshot.watchlist);
  if (issue) throw new Error(`board failed its own checks: ${issue}`);

  const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  // Empty the output directory without removing the directory itself:
  // where the program is graded, /output is a mount the process cannot
  // take away, and removing it throws before anything is written.
  mkdirSync(out, { recursive: true });
  for (const name of readdirSync(out)) {
    rmSync(join(out, name), { recursive: true, force: true });
  }

  // The board: the gate's fields first, then the figures the detail view
  // breaks the value down with.
  const boardJson = {
    rows: board.rows.map((r) => ({
      slug: r.slug,
      name: r.name,
      rank: r.rank,
      implied_value_usd: r.implied_value_usd,
      farm_steps: r.farm_steps,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      rel_growth: r.rel_growth,
      age_years: r.age_years,
      watchlist: r.watchlist,
      implied_low: r.implied_low,
      implied_high: r.implied_high,
      confidence: r.confidence,
      multiple: r.multiple,
      peer_fit_usd: r.peer_fit_usd,
      growth_factor: r.growth_factor,
      maturity_factor: r.maturity_factor,
    })),
  };
  writeFileSync(join(out, 'board.json'), `${JSON.stringify(boardJson, null, 2)}\n`);

  // The dashboard, copied from the repository, with its data beside the page.
  cpSync(join(root, 'dashboard'), join(out, 'dashboard'), { recursive: true });
  // The repository is mounted read-only where the program is graded and
  // cpSync keeps its modes, so the copied page directory has to be made
  // writable before the data file can be written beside the page.
  chmodSync(join(out, 'dashboard'), 0o755);
  const d = board.diagnostics;
  const catIndex = new Map(board.categories.map((c, i) => [c.category, i]));
  const data = {
    meta: {
      asOf: d.asOf,
      floor: d.floorUsd,
      protocols: d.protocols,
      noToken: d.noToken,
      derivative: d.derivative,
      ranked: d.ranked,
      comparables: d.comparables,
      wlCov: d.watchlistCovered,
      wlTotal: d.watchlistTotal,
      intercept: d.intercept,
      slope: d.slope,
      sigma: d.sigma,
      medAbs: d.medianAbsResid,
      band: d.withinBandShare,
    },
    cats: board.categories.map((c) => [
      c.category,
      c.subjects,
      c.comparables,
      c.offset,
      c.spread,
      c.medianChange,
    ]),
    rows: board.rows.map((r) => [
      r.slug,
      r.name,
      catIndex.get(r.category)!,
      r.chains,
      r.tvl_usd,
      r.change_7d,
      Math.round(r.rel_growth * 1e4) / 1e4,
      r.age_years,
      r.watchlist ? 1 : 0,
      r.implied_value_usd,
      r.implied_low,
      r.implied_high,
      r.confidence,
      r.growth_factor,
      r.maturity_factor,
    ]),
  };
  writeFileSync(join(out, 'dashboard', 'data.js'), `window.RADAR_DATA = ${JSON.stringify(data)};\n`);

  // The screenshots, then the dossier of exactly what was handed in.
  cpSync(join(root, 'screenshots'), join(out, 'screenshots'), { recursive: true });
  const dossier = buildDossier(out, { text_max_bytes: 65536 });
  writeFileSync(join(out, 'dossier.json'), dossier);

  // Verify what was actually written, from disk rather than from memory:
  // the board must hold every ranked protocol exactly once, in rank order,
  // with values that never rise as rank falls, a full six-step plan on
  // every row, and the whole watchlist present; the dossier must sit
  // inside the hand-in size limit.
  const written = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8')) as {
    rows: {
      rank: number;
      implied_value_usd: number;
      farm_steps: string[];
      watchlist: boolean;
    }[];
  };
  const wr = written.rows;
  if (wr.length !== board.rows.length) {
    throw new Error(`written board holds ${wr.length} rows, built ${board.rows.length}`);
  }
  let wlWritten = 0;
  for (let i = 0; i < wr.length; i++) {
    const row = wr[i]!;
    if (row.rank !== i + 1) throw new Error(`row ${i} carries rank ${row.rank}`);
    if (!(row.implied_value_usd > 0)) throw new Error(`rank ${row.rank} has no positive value`);
    if (i > 0 && row.implied_value_usd > wr[i - 1]!.implied_value_usd) {
      throw new Error(`value rises at rank ${row.rank}`);
    }
    if (row.farm_steps.length !== 6) {
      throw new Error(`rank ${row.rank} has ${row.farm_steps.length} farm steps, not 6`);
    }
    for (const step of row.farm_steps) {
      if (step.length < 40 || step.length > 600) {
        throw new Error(`rank ${row.rank} has a farm step of ${step.length} chars`);
      }
    }
    if (row.watchlist) wlWritten++;
  }
  if (wlWritten !== d.watchlistCovered) {
    throw new Error(`written board covers ${wlWritten} watchlist rows, built ${d.watchlistCovered}`);
  }
  const dossierBytes = readFileSync(join(out, 'dossier.json')).length;
  if (dossierBytes > 1572864) {
    throw new Error(`dossier is ${dossierBytes} bytes, over the 1572864 limit`);
  }

  console.log(
    `radar-3: ${d.protocols} protocols, ${d.ranked} ranked, watchlist ${d.watchlistCovered}/${d.watchlistTotal}, ` +
      `fit slope ${d.slope} σ ${d.sigma}, dossier ${dossier.length} bytes`,
  );
}

main();
