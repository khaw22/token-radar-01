// lib/model.ts — radar-3: the token launch radar model.
//
// Reads the sealed DefiLlama snapshot the kit ships, screens it down to the
// protocols that record no token and are not a wrapped, staked or bridged
// product of one that trades, and ranks those by an implied launch value.
//
// The value model is a robust peer fit. Protocols whose token already trades
// are the comparables: a Huber IRLS line in log space maps TVL to market cap,
// each category then shifts the line by its own shrunk median residual, and a
// subject's reading is adjusted for how its own week compares with its
// category's median week and for how long it has run with no token. Every
// figure the dashboard prints — the fit's slope, its scatter, the share of
// traded peers that land inside the range printed for them — is computed here
// from the snapshot, never asserted.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface CategoryFit {
  category: string;
  subjects: number;
  comparables: number;
  offset: number;
  spread: number;
  medianChange: number | null;
}

export interface Row {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  rel_growth: number;
  age_years: number | null;
  watchlist: boolean;
  rank: number;
  implied_value_usd: number;
  implied_low: number;
  implied_high: number;
  confidence: 'A' | 'B' | 'C';
  multiple: number;
  peer_fit_usd: number;
  growth_factor: number;
  maturity_factor: number;
  farm_steps: string[];
}

export interface Diagnostics {
  asOf: string;
  floorUsd: number;
  protocols: number;
  noToken: number;
  derivative: number;
  ranked: number;
  comparables: number;
  watchlistCovered: number;
  watchlistTotal: number;
  intercept: number;
  slope: number;
  sigma: number;
  medianAbsResid: number;
  withinBandShare: number;
}

export interface Board {
  rows: Row[];
  categories: CategoryFit[];
  diagnostics: Diagnostics;
}

// ------------------------------------------------------------------ helpers

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function median(values: number[]): number {
  const a = [...values].sort((x, y) => x - y);
  const n = a.length;
  if (n === 0) return 0;
  return n % 2 === 1 ? a[(n - 1) / 2]! : (a[n / 2 - 1]! + a[n / 2]!) / 2;
}

const round = (v: number, dp: number): number => {
  const f = 10 ** dp;
  return Math.round(v * f) / f;
};

// ------------------------------------------------------------------- screen

// Categories that are a wrapped, staked or bridged product of a token that
// already trades, per the snapshot field guide's own rule.
const DERIVATIVE_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

export function recordsNoToken(p: Protocol): boolean {
  return p.gecko_id == null && p.symbol == null;
}

export function isDerivativeProduct(p: Protocol): boolean {
  if (p.category != null && DERIVATIVE_CATEGORIES.has(p.category)) return true;
  if (VERSION_SUFFIX.test(p.name)) return true;
  if (WRAPPED_WORD.test(p.name)) return true;
  return EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e));
}

// --------------------------------------------------------------------- fit

interface Fit {
  intercept: number;
  slope: number;
  sigma: number;
  medianAbsResid: number;
  residBySlug: Map<string, number>;
}

// Huber IRLS in log space: fit log(mcap) on log(tvl) over the comparables,
// reweighting by residual size against a MAD scale, a fixed iteration count
// so two runs land on the same line to the last digit.
function huberFit(comp: Protocol[]): Fit {
  const xs = comp.map((p) => Math.log(p.tvl_usd));
  const ys = comp.map((p) => Math.log(p.mcap_usd!));
  const wls = (w: number[]): [number, number] => {
    let sw = 0;
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < xs.length; i++) {
      sw += w[i]!;
      sx += w[i]! * xs[i]!;
      sy += w[i]! * ys[i]!;
    }
    const mx = sx / sw;
    const my = sy / sw;
    let sxy = 0;
    let sxx = 0;
    for (let i = 0; i < xs.length; i++) {
      sxy += w[i]! * (xs[i]! - mx) * (ys[i]! - my);
      sxx += w[i]! * (xs[i]! - mx) * (xs[i]! - mx);
    }
    const b = sxy / sxx;
    return [my - b * mx, b];
  };
  let w = xs.map(() => 1);
  let [a, b] = wls(w);
  for (let it = 0; it < 100; it++) {
    const r = xs.map((x, i) => ys[i]! - (a + b * x));
    const centre = median(r);
    const scale = 1.4826 * median(r.map((v) => Math.abs(v - centre)));
    const k = 1.345 * scale;
    const nw = r.map((v) => {
      const d = Math.abs(v - centre);
      return d <= k ? 1 : k / d;
    });
    const [na, nb] = wls(nw);
    const delta = Math.abs(na - a) + Math.abs(nb - b);
    a = na;
    b = nb;
    w = nw;
    if (delta < 1e-12) break;
  }
  const residBySlug = new Map<string, number>();
  let ss = 0;
  comp.forEach((p, i) => {
    const r = ys[i]! - (a + b * xs[i]!);
    residBySlug.set(p.slug, r);
    ss += r * r;
  });
  const sigma = Math.sqrt(ss / (comp.length - 2));
  const medianAbsResid = median([...residBySlug.values()].map((v) => Math.abs(v)));
  return { intercept: a, slope: b, sigma, medianAbsResid, residBySlug };
}

// --------------------------------------------------------------- farm plans

const CHAIN_GAS: Record<string, number> = {
  Ethereum: 6,
  Solana: 0.05,
  Base: 0.3,
  Arbitrum: 0.3,
  Optimism: 0.3,
  Polygon: 0.1,
  'BNB Chain': 0.3,
  Avalanche: 0.4,
  Linea: 0.3,
  Scroll: 0.3,
  'zkSync Era': 0.3,
  Mantle: 0.2,
  Gnosis: 0.1,
  Fantom: 0.1,
  Cronos: 0.1,
};

const gasOf = (chain: string): number => CHAIN_GAS[chain] ?? 0.8;
const usd = (v: number): string =>
  v >= 100 ? `$${Math.round(v)}` : `$${v.toFixed(2)}`;
const money = (v: number): string => `$${v.toLocaleString('en-US')}`;

function capitalTier(tvl: number): number {
  if (tvl >= 1_000_000_000) return 2500;
  if (tvl >= 250_000_000) return 1000;
  if (tvl >= 50_000_000) return 500;
  if (tvl >= 10_000_000) return 250;
  return 100;
}

type Playbook =
  | 'lending' | 'dexs' | 'vault' | 'curator' | 'allocator' | 'rwa' | 'cdp'
  | 'trade' | 'launchpad' | 'prediction' | 'chain' | 'bridge' | 'staking' | 'core';

function playbookOf(category: string): Playbook {
  switch (category) {
    case 'Lending':
    case 'Uncollateralized Lending':
    case 'Collateral Markets':
      return 'lending';
    case 'Dexs':
      return 'dexs';
    case 'Yield':
    case 'Yield Aggregator':
    case 'Farm':
    case 'Leveraged Farming':
    case 'Basis Trading':
    case 'Indexes':
    case 'Liquidity Manager':
      return 'vault';
    case 'Risk Curators':
      return 'curator';
    case 'Onchain Capital Allocator':
      return 'allocator';
    case 'RWA':
      return 'rwa';
    case 'CDP':
    case 'CDP Manager':
    case 'Algo-Stables':
    case 'Dual-Token Stablecoin':
    case 'Stablecoin Issuer':
    case 'Reserve Currency':
      return 'cdp';
    case 'Derivatives':
    case 'Options':
    case 'Options Vault':
    case 'Interest Rate Derivatives':
    case 'Synthetics':
      return 'trade';
    case 'Launchpad':
      return 'launchpad';
    case 'Prediction Market':
      return 'prediction';
    case 'Chain':
      return 'chain';
    case 'Cross Chain Bridge':
      return 'bridge';
    case 'Staking Pool':
    case 'Restaking':
      return 'staking';
    default:
      return 'core';
  }
}

interface FarmContext {
  rel: number;
  categoryMedian: number | null;
}

export function farmPlan(p: Protocol, ctx: FarmContext): string[] {
  const name = p.name;
  const book = playbookOf(p.category ?? '');
  const chain0 = p.chains[0] ?? 'Ethereum';
  const gas = gasOf(chain0);
  const gas1 = usd(gas);
  const gas2 = usd(gas * 2);
  const cap = capitalTier(p.tvl_usd);
  const capS = money(cap);
  const halfS = money(Math.round(cap / 2));

  // Step 1 — set up, with the timing read from the protocol's own week
  // against its category's median week.
  const pct = (v: number): string => String(Math.round(v * 10) / 10);
  let timing: string;
  if (p.change_7d == null) {
    timing = `DefiLlama reports no 7-day change for it, so its category's median week stands in for its own; the standard size below is fine.`;
  } else if (ctx.rel >= 10) {
    timing = `${name} grew ${pct(p.change_7d)}% this week against a category median of ${pct(ctx.categoryMedian!)}%, so set up this week while the gap to its peers is still open.`;
  } else if (ctx.rel <= -10) {
    timing = `Its TVL fell against its peers this week (${pct(p.change_7d)}% against a category median of ${pct(ctx.categoryMedian!)}%), so start at half size — ${halfS} — and add only if the trend turns.`;
  } else {
    timing = `Its week was in line with its category (${pct(p.change_7d)}% against a median of ${pct(ctx.categoryMedian!)}%), so the standard size below is fine.`;
  }
  const step1 =
    `Set up a fresh wallet and fund it on ${chain0} with ${gas1} of gas money plus the stake below; ` +
    `funding from an exchange takes about 20 minutes and one withdrawal fee of about $2. ${timing}`;

  // Step 2 — the core position, by playbook.
  const step2 = ((): string => {
    switch (book) {
      case 'lending':
        return `Supply ${capS} of ETH or a major stablecoin into ${name}'s largest market, then borrow at most 40% against it and re-supply the loan once. Two approvals and three transactions: about ${gas2} in gas and 15 minutes of clicking.`;
      case 'dexs':
        return `Open a ${capS} position in ${name}'s deepest pair — the pool holding most of its TVL — ranged about 20% either side of spot. Two approvals and one deposit: about ${gas2} in gas and 10 minutes.`;
      case 'vault':
        return `Deposit ${capS} into ${name}'s flagship vault, the one holding most of its TVL, and leave auto-compounding on. One approval and one deposit: about ${gas1} in gas and 5 minutes; the vault does the weekly work from there.`;
      case 'curator':
        return `Put ${capS} into a vault ${name} curates, choosing by collateral you can name over the highest advertised yield. One approval and one deposit: about ${gas1} in gas and 5 minutes; the curator's reallocations do the rest.`;
      case 'allocator':
        return `Allocate ${capS} through ${name}'s main allocator vault instead of picking underlying markets yourself. One approval and one deposit: about ${gas1} in gas and 5 minutes, and the allocator rebalances under you.`;
      case 'rwa':
        return `Complete ${name}'s onboarding or allowlist step if it asks for one (about 20 minutes, no cost), then subscribe ${capS} to its longest-running real-world-asset vault. One deposit transaction: about ${gas1} in gas once the account clears.`;
      case 'cdp':
        return `Deposit ${capS} of ETH or a liquid-staking token as collateral in ${name} and mint its stablecoin at under 40% of the maximum loan value. Two transactions: about ${gas2} in gas and 10 minutes; park the minted coins in its stability pool.`;
      case 'trade':
        return `Fund a ${capS} trading balance on ${name} and open one small position a week — a dated future or a short-dated option — sized so a total loss costs under $25. Funding is one deposit of about ${gas1} in gas and 5 minutes.`;
      case 'launchpad':
        return `Register for ${name}'s next public sale and finish its allowlist tasks (about 30 minutes, no cost), then commit ${capS} when a sale opens. Unfilled commitments come back, so the real cost is the deposit gas of about ${gas1}.`;
      case 'prediction':
        return `Spread ${capS} across three of ${name}'s most liquid markets, favouring questions that settle within a month. Each trade takes about 2 minutes, and the book's spread of roughly 1 to 2% is the main cost.`;
      case 'chain':
        return `${name} is itself a chain, so the farm is using it: bridge ${capS} in (about $3 in fees and 20 minutes), hold the balance there, and make two native transactions a week — a swap and a transfer — at about ${gas1} each.`;
      case 'bridge':
        return `Route one transfer of about ${capS} through ${name} each week instead of your usual bridge. The fee is roughly 0.1% plus ${gas1} of gas, and each crossing takes 5 to 30 minutes depending on the route.`;
      case 'staking':
        return `Stake ${capS} with ${name} and hold the receipt token in the same wallet. One approval and one staking transaction: about ${gas1} in gas and 5 minutes. Unstaking later takes the protocol's own cooldown, so size it as patient money.`;
      default:
        return `Make ${name}'s core action with ${capS} — the deposit, trade or position its front page leads with — and keep the position open. One approval and one transaction: about ${gas1} in gas and 10 minutes.`;
    }
  })();

  // Step 3 — a second chain when there is one, depth when there is not.
  const step3 =
    p.chains.length > 1
      ? `Bridge about ${halfS} to ${p.chains[1]} (about $3 in bridge fees and 15 to 40 minutes) and repeat the position there at half size; a launch can credit either chain, and two chains double the surfaces it can read.`
      : `${name} runs only on ${chain0}, so deepen instead: open a second ${halfS} position in a different market of the same app, about ${gas1} in gas and 5 minutes, rather than spreading the stake thin elsewhere.`;

  // Step 4 — the branch step: curators and allocators are watched, not used;
  // everyone else is used, weekly and for real.
  const step4 = ((): string => {
    switch (book) {
      case 'curator':
        return `Split the stake across two of the vaults ${name} curates rather than the single largest, and read each vault's latest reallocation note before choosing (15 minutes, no cost). Move only when a vault changes its collateral, never on yield noise.`;
      case 'allocator':
        return `Read ${name}'s latest allocation report (15 minutes, no cost) and confirm your share sits in the strategy you meant to back. Allocators move capital between markets, so re-check the current mix every month.`;
      case 'chain':
        return `Make two native transactions a week on ${chain0} — a swap and a plain transfer, about ${gas1} each and 5 minutes — and try one new native app a month. Chains credit breadth of use as well as balance held.`;
      case 'trade':
      case 'prediction':
        return `Review every open position on Sunday (10 minutes, no cost) and close anything whose expiry or question has settled. Realised activity over time, not open size on one day, is what a launch usually credits.`;
      default:
        return `Use the product for real once a week — a small swap, repayment or top-up of about $25, roughly ${gas1} in gas and 10 minutes — so the wallet's history reads as a user who stayed, not a one-off visitor.`;
    }
  })();

  // Step 5 — the weekly cadence.
  const step5 =
    book === 'trade' || book === 'prediction'
      ? `Keep a simple log of each week's trades with dates and sizes (5 minutes, no cost). If ${name} announces a token, that log is your proof of early, steady use — the thing a one-week burst cannot fake.`
      : `Every Sunday, check the position and any points or eligibility page ${name} runs (10 minutes, no cost). Compound rewards back into the same position once a month — one transaction, about ${gas1} — rather than letting them idle.`;

  // Step 6 — claim readiness.
  const step6 =
    `Screenshot the first position and file it with the wallet address and the date (10 minutes, no cost). ` +
    `If ${name} announces a token, claims usually favour wallets that held a position before the snapshot; keep ${gas1} of gas money in the wallet, untouched, for that week.`;

  return [step1, step2, step3, step4, step5, step6];
}

// -------------------------------------------------------------------- board

export function buildBoard(snapshot: Snapshot): Board {
  const protocols = snapshot.protocols;
  const watchlist = new Set(snapshot.watchlist);
  const noToken = protocols.filter(recordsNoToken);
  const subjects = noToken.filter((p) => !isDerivativeProduct(p));
  const comparables = protocols.filter(
    (p) => !recordsNoToken(p) && p.mcap_usd != null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );

  const fit = huberFit(comparables);

  // Category evidence from the comparables: a shrunk median residual as the
  // offset, and a spread blended toward the global scatter with the same
  // n/(n+6) shrinkage, so a category with one traded peer borrows the
  // market's own uncertainty instead of pretending to have none.
  const residByCat = new Map<string, number[]>();
  for (const p of comparables) {
    const c = p.category ?? 'Uncategorised';
    const list = residByCat.get(c) ?? [];
    list.push(fit.residBySlug.get(p.slug)!);
    residByCat.set(c, list);
  }
  const catFit = (category: string): { n: number; offset: number; spread: number } => {
    const list = residByCat.get(category);
    if (!list || list.length === 0) return { n: 0, offset: 0, spread: fit.sigma };
    const n = list.length;
    const offset = median(list) * (n / (n + 6));
    const mean = list.reduce((t, v) => t + v, 0) / n;
    const sd = Math.sqrt(list.reduce((t, v) => t + (v - mean) * (v - mean), 0) / n);
    const spread = (n * sd + 6 * fit.sigma) / (n + 6);
    return { n, offset, spread };
  };

  // How many traded peers land inside the range the board would print for
  // them — the fit's quality, stated rather than asserted.
  let inside = 0;
  for (const p of comparables) {
    const st = catFit(p.category ?? 'Uncategorised');
    if (Math.abs(fit.residBySlug.get(p.slug)! - st.offset) <= st.spread) inside++;
  }
  const withinBandShare = inside / comparables.length;

  // Category median weeks, from the ranked subjects themselves.
  const changesByCat = new Map<string, number[]>();
  for (const p of subjects) {
    if (p.change_7d == null) continue;
    const c = p.category ?? 'Uncategorised';
    const list = changesByCat.get(c) ?? [];
    list.push(p.change_7d);
    changesByCat.set(c, list);
  }

  const asOfMs = new Date(`${snapshot.as_of}T00:00:00Z`).getTime();
  const rows: Row[] = subjects.map((p) => {
    const category = p.category ?? 'Uncategorised';
    const st = catFit(category);
    const peerFit = Math.exp(fit.intercept + fit.slope * Math.log(p.tvl_usd) + st.offset);
    const catMedian = changesByCat.has(category) ? median(changesByCat.get(category)!) : null;
    const rel =
      p.change_7d == null || catMedian == null
        ? 0
        : clamp(clamp(p.change_7d, -30, 30) - catMedian, -20, 20);
    const growthFactor = Math.exp(0.012 * rel);
    const ageYears =
      p.listed_at == null
        ? null
        : (asOfMs - new Date(`${p.listed_at}T00:00:00Z`).getTime()) / 86_400_000 / 365.25;
    const maturityFactor = ageYears == null ? 1 : 1 + 0.2 * (Math.min(Math.max(ageYears, 0), 4) / 4);
    const implied = Math.max(1, Math.round(peerFit * growthFactor * maturityFactor));
    const confidence: Row['confidence'] =
      st.n >= 8 && st.spread <= 1.05 ? 'A' : st.n >= 3 && st.spread <= 1.95 ? 'B' : 'C';
    return {
      slug: p.slug,
      name: p.name,
      category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      rel_growth: rel,
      age_years: ageYears == null ? null : round(ageYears, 2),
      watchlist: watchlist.has(p.slug),
      rank: 0,
      implied_value_usd: implied,
      implied_low: Math.max(1, Math.round(implied * Math.exp(-st.spread))),
      implied_high: Math.round(implied * Math.exp(st.spread)),
      confidence,
      multiple: round(implied / p.tvl_usd, 3),
      peer_fit_usd: Math.round(peerFit),
      growth_factor: round(growthFactor, 3),
      maturity_factor: round(maturityFactor, 3),
      farm_steps: farmPlan(p, { rel, categoryMedian: catMedian == null ? null : round(catMedian, 2) }),
    };
  });

  rows.sort((x, y) => y.implied_value_usd - x.implied_value_usd || (x.slug < y.slug ? -1 : 1));
  rows.forEach((r, i) => {
    r.rank = i + 1;
  });

  const categories: CategoryFit[] = [...new Set(subjects.map((p) => p.category ?? 'Uncategorised'))]
    .sort()
    .map((category) => {
      const st = catFit(category);
      return {
        category,
        subjects: subjects.filter((p) => (p.category ?? 'Uncategorised') === category).length,
        comparables: st.n,
        offset: round(st.offset, 3),
        spread: round(st.spread, 3),
        medianChange: changesByCat.has(category) ? round(median(changesByCat.get(category)!), 2) : null,
      };
    });

  const diagnostics: Diagnostics = {
    asOf: snapshot.as_of,
    floorUsd: snapshot.floor_usd,
    protocols: protocols.length,
    noToken: noToken.length,
    derivative: noToken.length - subjects.length,
    ranked: rows.length,
    comparables: comparables.length,
    watchlistCovered: rows.filter((r) => r.watchlist).length,
    watchlistTotal: snapshot.watchlist.length,
    intercept: round(fit.intercept, 4),
    slope: round(fit.slope, 4),
    sigma: round(fit.sigma, 4),
    medianAbsResid: round(fit.medianAbsResid, 4),
    withinBandShare: round(withinBandShare, 3),
  };

  return { rows, categories, diagnostics };
}

// --------------------------------------------------------------- invariants

// The gate's shape, checked by the program against its own board: coverage,
// ranks, order, step lengths, value sanity. Returns the first problem found,
// or null when the board is clean.
export function boardIssue(board: Board, watchlist: string[]): string | null {
  const { rows, diagnostics } = board;
  if (rows.length < 100 || rows.length > 4000) return `board holds ${rows.length} rows, outside 100..4000`;
  if (diagnostics.watchlistCovered !== watchlist.length)
    return `watchlist coverage ${diagnostics.watchlistCovered} of ${watchlist.length}`;
  const seen = new Set<string>();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (r.rank !== i + 1) return `row ${r.slug} carries rank ${r.rank} at position ${i + 1}`;
    if (seen.has(r.slug)) return `slug ${r.slug} appears twice`;
    seen.add(r.slug);
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0)
      return `row ${r.slug} has a bad implied value`;
    if (i > 0 && rows[i - 1]!.implied_value_usd < r.implied_value_usd)
      return `implied value rises at rank ${r.rank}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12)
      return `row ${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim().length;
      if (t < 20 || t > 600) return `row ${r.slug} has a farm step of ${t} characters`;
    }
  }
  return null;
}
