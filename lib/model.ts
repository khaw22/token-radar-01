// Token Launch Radar — the model (radar-3, "robust peer-fit").
//
// One sealed DefiLlama snapshot in, one ranked board out. Nothing here reaches for the network and
// nothing is read from the clock or a random source: the same snapshot always writes the same board.
//
// What the board ranks
// --------------------
// A protocol is a subject when its snapshot record carries no token (gecko_id and symbol both null)
// and it is not a wrapped, staked or bridged product of a token that already trades. The screen is
// the watchlist's own, applied to the whole snapshot, below the floor as above it: the categories
// Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC and CEX are set aside,
// a name carrying the whole word wrapped, staked or staking is set aside, a name that begins with an
// exchange's name is set aside, and a name ending in a version marker (V2, v2, 2.0) is a pool of
// another protocol and is set aside. Every watchlist slug is ranked whatever the screen says.
//
// How a subject is valued
// -----------------------
// The snapshot's token-bearing protocols are the comparables: the market has already priced them.
// In log space their market caps follow their TVL, so the model fits one line through them,
//
//   ln(mcap) = a + b * ln(tvl)
//
// by iteratively reweighted least squares with Huber weights: a comparable whose price sits far
// from the line (a bridge or an exchange token the market prices on other grounds) pulls the line
// less the further out it sits, instead of dragging it the way plain least squares lets it. Each
// category then shifts the line by its own median residual, shrunk toward zero by n / (n + 6) so a
// category with three comparables barely moves the line and one with sixty moves it most of the
// way. A subject's fitted value is the line read at its own TVL with its category's shift. Two
// bounded adjustments follow, both from the subject's own record:
//
//   growth    the subject's 7-day TVL change measured against its own category's median week —
//             outgrowing your peers is the signal, not merely growing — clamped, worth at most
//             x1.35 and at least x0.65; an unreported change counts as the category's typical
//             week, neither rewarded nor punished
//   maturity  0.80 + 0.20 * min(age_days, 1460) / 1460, age unknown counts as 365 days
//
// The board's implied_value_usd is that product, rounded. The range a dashboard shows beside it is
// not decoration: it is the fit's own residual spread, the interquartile band of the comparables'
// log residuals (the subject category's spread blended with the global one), so a category the
// market prices erratically gets a wide band and a steady one a narrow band. A confidence grade
// (A, B or C) states how much comparable evidence stands behind the row. The fit's diagnostics —
// its residual spread, its median miss and the share of comparables that land inside the band the
// dashboard shows — are published with the board, so the model's quality is itself on the record.
//
// No protocol name is special-cased anywhere in this file: one function screens, one function
// values, and every row passes through both.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The robust peer fit: one line through the comparables, one shift and one spread per category. */
export interface PeerFit {
  intercept: number;
  slope: number;
  sigma: number;
  median_abs_resid: number;
  within_band_share: number;
  comparables: number;
  category_offset: Map<string, number>;
  category_sigma: Map<string, number>;
  category_comps: Map<string, number>;
}

/** One row of board.json: the ranked board's row, with the model's working shown beside the rank. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  token_status: 'pre-token';
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  fitted_multiple: number;
  growth_multiplier: number;
  growth_vs_category_pp: number | null;
  maturity_multiplier: number;
  confidence: 'A' | 'B' | 'C';
  farm_steps: string[];
}

/** The dashboard's view of one ranked row: everything the detail view shows. */
export interface RadarRow extends BoardRow {
  farm_plan: FarmStep[];
}

/** A comparable: a protocol whose token already trades, with the market's own figures. */
export interface CompRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  multiple: number;
}

/** One category's place in the fit, for the dashboard's model view. */
export interface CategoryStat {
  category: string;
  comparables: number;
  subjects: number;
  median_multiple: number;
  median_change_7d: number | null;
  offset: number;
  sigma: number;
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  scanned: number;
  floor_usd: number;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  screened_out: number;
  comparables: number;
  fit: { intercept: number; slope: number; sigma: number; median_abs_resid: number; within_band_share: number };
  categories: CategoryStat[];
  rows: RadarRow[];
  comps: CompRow[];
}

/** A farm step before it is flattened: the action, what it costs, how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

export const MODEL_VERSION = 'radar-3 robust peer-fit';

const DAY_MS = 86_400_000;
const GROWTH_FLOOR = -50;
const GROWTH_CAP = 100;
const GROWTH_WEIGHT = 0.45;
const GROWTH_MIN_MULT = 0.65;
const GROWTH_MAX_MULT = 1.35;
const MATURITY_BASE = 0.8;
const MATURITY_RANGE = 0.2;
const MATURITY_DAYS = 1460;
const UNKNOWN_AGE_DAYS = 365;
const OFFSET_SHRINK = 6;
const SIGMA_BLEND = 12;
const IQR_Z = 0.6745;
const HUBER_K = 1.345;
const HUBER_ITERS = 12;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from `listedAt` to `asOf`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty list, computed on a sorted copy so the input order never matters. */
function median(values: number[]): number {
  const s = [...values].sort((x, y) => x - y);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Whether the record carries no token: DefiLlama names neither a CoinGecko id nor a symbol. */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

const DERIVATIVE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** Whether a protocol is a wrapped, staked or bridged product of a token that already trades. */
export function isDerivativeProduct(p: SnapshotProtocol): boolean {
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return true;
  if (WRAPPED_WORD.test(p.name)) return true;
  if (VERSIONED.test(p.name)) return true;
  return EXCHANGE_PREFIXES.some((x) => p.name === x || p.name.startsWith(`${x} `) || p.name.startsWith(`${x}-`) || p.name.startsWith(`${x}_`));
}

/** Whether the board may rank a protocol: it records no token and is no derivative product. */
export function isRankable(p: SnapshotProtocol): boolean {
  return recordsNoToken(p) && !isDerivativeProduct(p);
}

/** The category key the fit and the dashboard share. */
function categoryKey(p: SnapshotProtocol): string {
  return p.category ?? 'Uncategorised';
}

/** One weighted least-squares pass over log points, in the order given. */
function wls(points: { x: number; y: number }[], weights: number[]): { a: number; b: number } {
  let sw = 0;
  let sx = 0;
  let sy = 0;
  points.forEach((p, i) => {
    sw += weights[i]!;
    sx += weights[i]! * p.x;
    sy += weights[i]! * p.y;
  });
  const mx = sx / sw;
  const my = sy / sw;
  let sxx = 0;
  let sxy = 0;
  points.forEach((p, i) => {
    sxx += weights[i]! * (p.x - mx) * (p.x - mx);
    sxy += weights[i]! * (p.x - mx) * (p.y - my);
  });
  const b = sxx > 0 ? sxy / sxx : 1;
  return { a: my - b * mx, b };
}

/**
 * Fit the peer line over the snapshot's comparables: every protocol whose token already trades,
 * with a positive market cap and TVL. The line is fitted by Huber IRLS — start from least squares,
 * then reweight each comparable by how far its price sits from the line, twelve fixed passes, so a
 * handful of outliers the market prices on other grounds cannot drag the line the way they drag a
 * plain fit. Deterministic: points in slug order, a fixed pass count, no iteration to convergence.
 */
export function fitPeers(snapshot: Snapshot): PeerFit {
  const comps = snapshot.protocols
    .filter((p) => !recordsNoToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const points = comps.map((p) => ({ x: Math.log(p.tvl_usd), y: Math.log(p.mcap_usd!) }));
  const n = points.length;

  let line = wls(points, points.map(() => 1));
  for (let pass = 0; pass < HUBER_ITERS; pass++) {
    const residuals = points.map((p) => p.y - (line.a + line.b * p.x));
    const centre = median(residuals);
    const mad = median(residuals.map((e) => Math.abs(e - centre))) * 1.4826;
    const scale = mad > 0 ? mad : Math.sqrt(residuals.reduce((t, e) => t + e * e, 0) / Math.max(1, n - 2)) || 1;
    const k = HUBER_K * scale;
    const weights = residuals.map((e) => {
      const u = Math.abs(e - centre) / k;
      return u <= 1 ? 1 : 1 / u;
    });
    line = wls(points, weights);
  }
  const { a: intercept, b: slope } = line;

  const residuals = points.map((p) => p.y - (intercept + slope * p.x));
  const sigma = Math.sqrt(residuals.reduce((t, e) => t + e * e, 0) / Math.max(1, n - 2));
  const medianAbs = median(residuals.map((e) => Math.abs(e)));

  const byCategory = new Map<string, number[]>();
  comps.forEach((p, i) => {
    const key = categoryKey(p);
    const list = byCategory.get(key);
    if (list === undefined) byCategory.set(key, [residuals[i]!]);
    else list.push(residuals[i]!);
  });

  const category_offset = new Map<string, number>();
  const category_sigma = new Map<string, number>();
  const category_comps = new Map<string, number>();
  for (const [key, list] of byCategory) {
    category_comps.set(key, list.length);
    category_offset.set(key, median(list) * (list.length / (list.length + OFFSET_SHRINK)));
    const mean = list.reduce((x, y) => x + y, 0) / list.length;
    const sd = Math.sqrt(list.reduce((t, e) => t + (e - mean) * (e - mean), 0) / Math.max(1, list.length - 1));
    category_sigma.set(key, Math.sqrt((list.length * sd * sd + SIGMA_BLEND * sigma * sigma) / (list.length + SIGMA_BLEND)));
  }

  let inside = 0;
  comps.forEach((p, i) => {
    const key = categoryKey(p);
    const centre = category_offset.get(key) ?? 0;
    const band = IQR_Z * (category_sigma.get(key) ?? sigma);
    if (Math.abs(residuals[i]! - centre) <= band) inside++;
  });

  return {
    intercept,
    slope,
    sigma,
    median_abs_resid: medianAbs,
    within_band_share: n > 0 ? inside / n : 0,
    comparables: n,
    category_offset,
    category_sigma,
    category_comps,
  };
}

/** A subject's 7-day change, clamped to the model's working range; null when DefiLlama reports none. */
function clampedChange(p: SnapshotProtocol): number | null {
  if (typeof p.change_7d !== 'number' || !Number.isFinite(p.change_7d)) return null;
  return Math.min(GROWTH_CAP, Math.max(GROWTH_FLOOR, p.change_7d));
}

/**
 * Each category's median week: the median reported 7-day change across the board's own subjects in
 * that category. A category with fewer than three reported subjects borrows the whole board's
 * median, so a thin category cannot set its own bar from one protocol's week.
 */
export function categoryGrowthMedians(subjects: SnapshotProtocol[]): Map<string, number> {
  const all: number[] = [];
  const byCategory = new Map<string, number[]>();
  for (const p of subjects) {
    const c = clampedChange(p);
    if (c === null) continue;
    all.push(c);
    const key = categoryKey(p);
    const list = byCategory.get(key);
    if (list === undefined) byCategory.set(key, [c]);
    else list.push(c);
  }
  const global = all.length > 0 ? median(all) : 0;
  const out = new Map<string, number>();
  for (const [key, list] of byCategory) out.set(key, list.length >= 3 ? median(list) : global);
  return out;
}

/** One protocol's valuation under the fit: the fitted value, its band, and every multiplier used. */
export function valueOf(
  p: SnapshotProtocol,
  asOf: string,
  fit: PeerFit,
  growthMedians: Map<string, number>,
): { implied: number; low: number; high: number; multiple: number; growthMult: number; growthRel: number | null; maturityMult: number; age: number | null; confidence: 'A' | 'B' | 'C' } {
  const key = categoryKey(p);
  const offset = fit.category_offset.get(key) ?? 0;
  const fitted = Math.exp(fit.intercept + fit.slope * Math.log(Math.max(1, p.tvl_usd)) + offset);
  const change = clampedChange(p);
  const rel = change === null ? null : change - (growthMedians.get(key) ?? 0);
  const growthMult = rel === null ? 1 : Math.min(GROWTH_MAX_MULT, Math.max(GROWTH_MIN_MULT, 1 + (rel / 100) * GROWTH_WEIGHT));
  const age = ageDays(asOf, p.listed_at);
  const ageForModel = age ?? UNKNOWN_AGE_DAYS;
  const maturityMult = MATURITY_BASE + (Math.min(Math.max(ageForModel, 0), MATURITY_DAYS) / MATURITY_DAYS) * MATURITY_RANGE;
  const implied = Math.max(1, Math.round(fitted * growthMult * maturityMult));
  const spread = fit.category_sigma.get(key) ?? fit.sigma;
  const low = Math.max(1, Math.round(implied * Math.exp(-IQR_Z * spread)));
  const high = Math.round(implied * Math.exp(IQR_Z * spread));
  const comps = fit.category_comps.get(key) ?? 0;
  const confidence: 'A' | 'B' | 'C' = comps >= 15 && spread <= 1.0 ? 'A' : comps >= 6 ? 'B' : 'C';
  return {
    implied,
    low,
    high,
    multiple: Math.round((fitted / Math.max(1, p.tvl_usd)) * 1000) / 1000,
    growthMult: round4(growthMult),
    growthRel: rel === null ? null : Math.round(rel * 10) / 10,
    maturityMult: round4(maturityMult),
    age,
    confidence,
  };
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The gas asset a chain's fees are paid in, for the chains DefiLlama names most. */
const GAS_ASSET: Record<string, string> = {
  Ethereum: 'ETH', Base: 'ETH', Arbitrum: 'ETH', Optimism: 'ETH', Linea: 'ETH', Scroll: 'ETH',
  'zkSync Era': 'ETH', Mantle: 'MNT', 'BNB Chain': 'BNB', Avalanche: 'AVAX', Solana: 'SOL',
  Polygon: 'POL', Gnosis: 'xDAI', Fantom: 'FTM', Cronos: 'CRO', Tron: 'TRX', TON: 'TON',
  Sui: 'SUI', Aptos: 'APT', Near: 'NEAR', Bitcoin: 'BTC', Litecoin: 'LTC', Starknet: 'STRK',
  Blast: 'ETH', Mode: 'ETH', Zora: 'ETH', Fraxtal: 'ETH', Taiko: 'ETH', Boba: 'ETH', Celo: 'CELO',
  Moonbeam: 'GLMR', Moonriver: 'MOVR', Kava: 'KAVA', Sei: 'SEI', Injective: 'INJ', Osmosis: 'OSMO',
  Cosmos: 'ATOM', Polkadot: 'DOT', Cardano: 'ADA', Algorand: 'ALGO', Tezos: 'XTZ', Hedera: 'HBAR',
  Sonic: 'S', Berachain: 'BERA', Monad: 'MON', Hyperliquid: 'HYPE', Plasma: 'XPL', Eclipse: 'ETH',
};

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The gas asset on that chain, or a neutral phrase. */
function gasOf(chain: string): string {
  return GAS_ASSET[chain] ?? 'its native gas token';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 250_000_000) return 100;
  if (p.tvl_usd >= 50_000_000) return 75;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get the longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** A whole per-cent figure for plan text: 18, -4. */
function pctText(v: number): string {
  return String(Math.round(v));
}

/**
 * What the protocol's own week says about timing, appended to the plan's core step: a protocol
 * outgrowing its category is gathering the activity a launch counts, and one shrinking against
 * its peers argues for half size first. Derived from the record, never a name.
 */
function timingNote(p: SnapshotProtocol): string {
  const c = clampedChange(p);
  if (c === null) return '';
  if (c >= 10) return ` ${p.name}'s TVL grew ${pctText(c)}% in the last seven days, so set the position up this week rather than next: the early weekly snapshots are the ones a launch counts.`;
  if (c <= -10) return ` ${p.name}'s TVL fell ${pctText(-c)}% in the last seven days, so start at half the size above and add the rest only after a steadier week.`;
  return '';
}

/** The category playbooks: the core action and the follow-up action a farmer actually performs. */
function playbook(p: SnapshotProtocol, capital: number, chain: string): { core: string; follow: string } {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('dex')) return {
    core: `Provide $${capital} of liquidity to ${name}'s deepest pool on ${chain}, split evenly across both sides of the pair.`,
    follow: `Route one swap of about $${Math.max(10, Math.round(capital / 5))} through ${name} itself each week, so the wallet shows both a liquidity position and real trading volume.`,
  };
  if (c.includes('lending') || c.includes('uncollateralized')) return {
    core: `Supply $${capital} of USDC to ${name} on ${chain} and leave the deposit untouched once it lands.`,
    follow: `Borrow no more than 25% against the deposit once, repay it within the week, and repeat monthly: a borrow-and-repay record is the activity lending markets weight most.`,
  };
  if (c.includes('cdp')) return {
    core: `Open a collateral position on ${name} on ${chain} with $${capital} of collateral and mint a small amount of its stablecoin against it.`,
    follow: `Hold the minted stablecoin in the same wallet and adjust the position monthly so it stays well above the liquidation line.`,
  };
  if (c.includes('curator') || c.includes('allocator')) return {
    core: `Deposit $${capital} of USDC into one of ${name}'s curated vaults on ${chain} — the one whose asset list and curator notes are published, not the one with the highest advertised yield — and keep the vault shares in the wallet.`,
    follow: `Read the curator's allocation note each month and check the vault against it; move only if the curator exits a market, since churn between vaults resets most activity counters.`,
  };
  if (c.includes('yield') || c.includes('liquidity manager') || c.includes('leveraged farming') || c.includes('farm')) return {
    core: `Deposit $${capital} of USDC into ${name}'s main vault on ${chain} and keep the vault shares in the wallet.`,
    follow: `Harvest or compound the vault's yield once a month and leave the shares in place; an unmoved position across snapshots is what counts.`,
  };
  if (c.includes('collateral')) return {
    core: `Deposit $${capital} of USDC as collateral on ${name} on ${chain} and keep the position open.`,
    follow: `Check the position's health monthly and top it up rather than letting it drift toward any liquidation line.`,
  };
  if (c.includes('rwa')) return {
    core: `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it in the wallet.`,
    follow: `Let one full yield period pass before redeeming anything, then redeem a small part once so both a mint and a redemption are on record.`,
  };
  if (c.includes('derivative') || c.includes('option') || c.includes('perpetual')) return {
    core: `Deposit $${capital} of USDC as margin on ${name} and open one small position you can explain, then close it the same day.`,
    follow: `Trade one small position a week rather than one large one: regular, modest volume is the pattern these markets reward.`,
  };
  if (c.includes('basis')) return {
    core: `Fund $${capital} on ${name} and open the basis position it offers on ${chain}, keeping both legs as the product sets them.`,
    follow: `Rebalance only when the product prompts it and review the funding it has collected once a month.`,
  };
  if (c === 'chain') return {
    core: `Bridge $${capital} of USDC onto ${name} and make it the wallet's home chain for a month.`,
    follow: `Use two or three of the chain's own applications each week, so the wallet's activity sits on ${name} itself and not only in the bridge.`,
  };
  if (c.includes('index')) return {
    core: `Buy $${capital} of ${name}'s index product on ${chain} and hold the index token.`,
    follow: `Add a small amount monthly rather than trading in and out; index products count holders, not turnover.`,
  };
  if (c.includes('privacy')) return {
    core: `Deposit $${capital} through ${name}'s shielded pool on ${chain} and keep the note the deposit issues.`,
    follow: `Make one further shielded transfer a month and keep every amount modest and lawful; privacy pools reward steady use, not size.`,
  };
  if (c.includes('payment') || c.includes('card')) return {
    core: `Fund $${capital} on ${name} and make one real payment or transfer through it on ${chain}.`,
    follow: `Use it for one small payment a week; payment products count active weeks, so regularity beats a single large transfer.`,
  };
  if (c.includes('prediction')) return {
    core: `Fund $${capital} on ${name} and take one position in a market you have actually read.`,
    follow: `Settle every position you open and open one new market position a week; abandoned positions count against the account.`,
  };
  if (c.includes('insurance')) return {
    core: `Buy $${capital} of cover from ${name} on ${chain} for an asset you really hold.`,
    follow: `Renew the cover when it lapses rather than letting the policy expire; an unbroken cover history is the record that matters.`,
  };
  if (c.includes('staking') || c.includes('restaking')) return {
    core: `Stake $${capital} of the staking asset through ${name} on ${chain} and keep the receipt token in the wallet.`,
    follow: `Claim and restake the rewards monthly, and never hold the receipt in a second protocol at the same time: one clear staking record is safer than two tangled ones.`,
  };
  if (c.includes('stablecoin') || c.includes('stable')) return {
    core: `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it.`,
    follow: `Use the stable asset once a month inside the protocol's own app, a redemption or a transfer, so the holding is active and not just parked.`,
  };
  if (c.includes('governance')) return {
    core: `Deposit $${capital} into ${name} on ${chain} to take part in its incentive program.`,
    follow: `Vote in every governance round that opens while you hold the position; votes are the cheapest qualifying activity there is.`,
  };
  return {
    core: `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`,
    follow: `Make one qualifying action each week inside ${name}'s own app, such as a deposit, a swap or a vote, and keep each one small.`,
  };
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time, derived from the
 * protocol's own record (category, chains, TVL, age, its week against its category's) by the
 * playbook above — never a list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const gas = gasOf(chain);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const { core, follow } = playbook(p, capital, chain);
  const second = p.chains.length >= 2 ? p.chains[1]! : null;
  return [
    {
      text: `Use a fresh wallet for ${p.name} that holds only the funds this farm needs, and keep its seed phrase offline.`,
      cost: 'nothing to create; never pay anyone for a wallet',
      time: '5 minutes',
    },
    {
      text: second === null
        ? `Fund the wallet with $${capital} of USDC plus a little ${gas} for gas on ${chain}, bought or bridged from an exchange account you already hold.`
        : `Fund the wallet with $${capital} of USDC plus a little ${gas} for gas on ${chain}, bought or bridged from an exchange account you already hold, and keep a little ${gasOf(second)} on ${second} too: ${p.name} runs there as well, and a position on a second chain is a second record.`,
      cost: `$${capital} of capital and about $3 of ${gas}`,
      time: '10 minutes',
    },
    {
      text: core + timingNote(p),
      cost: `$${capital} in the position and about $4 of gas`,
      time: '15 minutes to set up',
    },
    {
      text: follow,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity spans more than one weekly snapshot of the protocol.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Follow only the announcements ${p.name} itself publishes, claim only from a link on its own page, and log the wallet, the dates and every transaction so the position can be repeated or unwound.`,
      cost: 'nothing to check; never pay a fee to claim an airdrop',
      time: '5 minutes a week',
    },
  ];
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The ranked board: every watchlist slug, plus every rankable pre-token protocol in the snapshot. */
export function buildBoard(snapshot: Snapshot, fit: PeerFit): BoardRow[] {
  const watch = new Set(snapshot.watchlist);
  const chosen = snapshot.protocols.filter((p) => watch.has(p.slug) || isRankable(p));
  const growthMedians = categoryGrowthMedians(chosen);
  const scored = chosen.map((p) => ({ p, v: valueOf(p, snapshot.as_of, fit, growthMedians) }));
  scored.sort((a, b) => b.v.implied - a.v.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.v.age,
    watchlist: watch.has(s.p.slug),
    token_status: 'pre-token' as const,
    implied_value_usd: s.v.implied,
    implied_low_usd: s.v.low,
    implied_high_usd: s.v.high,
    fitted_multiple: s.v.multiple,
    growth_multiplier: s.v.growthMult,
    growth_vs_category_pp: s.v.growthRel,
    maturity_multiplier: s.v.maturityMult,
    confidence: s.v.confidence,
    farm_steps: farmSteps(s.p, s.v.age).map(stepText),
  }));
}

/** The dashboard's comparables: the largest token-bearing protocols, the market's own figures. */
export function compRows(snapshot: Snapshot): CompRow[] {
  return snapshot.protocols
    .filter((p) => !recordsNoToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd! || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, 30)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      multiple: Math.round((p.mcap_usd! / p.tvl_usd) * 1000) / 1000,
    }));
}

/** Per-category fit statistics for the dashboard's model view. */
export function categoryStats(snapshot: Snapshot, fit: PeerFit, board: BoardRow[]): CategoryStat[] {
  const subjects = new Map<string, number>();
  for (const r of board) {
    const key = r.category ?? 'Uncategorised';
    subjects.set(key, (subjects.get(key) ?? 0) + 1);
  }
  const multiples = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (recordsNoToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const key = p.category ?? 'Uncategorised';
    const list = multiples.get(key);
    if (list === undefined) multiples.set(key, [p.mcap_usd / p.tvl_usd]);
    else list.push(p.mcap_usd / p.tvl_usd);
  }
  const subjectProtocols = snapshot.protocols.filter((p) => {
    const slugs = new Set(board.map((r) => r.slug));
    return slugs.has(p.slug);
  });
  const growthMedians = categoryGrowthMedians(subjectProtocols);
  const keys = new Set<string>([...subjects.keys(), ...multiples.keys()]);
  return [...keys]
    .map((key) => ({
      category: key,
      comparables: fit.category_comps.get(key) ?? 0,
      subjects: subjects.get(key) ?? 0,
      median_multiple: multiples.has(key) ? Math.round(median(multiples.get(key)!) * 1000) / 1000 : 0,
      median_change_7d: growthMedians.has(key) ? Math.round(growthMedians.get(key)! * 10) / 10 : null,
      offset: Math.round((fit.category_offset.get(key) ?? 0) * 1000) / 1000,
      sigma: Math.round((fit.category_sigma.get(key) ?? fit.sigma) * 1000) / 1000,
    }))
    .sort((a, b) => b.subjects - a.subjects || b.comparables - a.comparables || (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));
}

/** Everything the entry writes: the board for the gate, the dataset for the dashboard. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const fit = fitPeers(snapshot);
  const board = buildBoard(snapshot, fit);
  const watch = new Set(snapshot.watchlist);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const rows: RadarRow[] = board.map((r) => ({ ...r, farm_plan: farmSteps(bySlug.get(r.slug)!, r.age_days) }));
  const screened = snapshot.protocols.filter((p) => recordsNoToken(p) && !isRankable(p) && !watch.has(p.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    scanned: snapshot.protocols.length,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.watchlist).length,
    screened_out: screened,
    comparables: fit.comparables,
    fit: {
      intercept: round4(fit.intercept),
      slope: round4(fit.slope),
      sigma: round4(fit.sigma),
      median_abs_resid: round4(fit.median_abs_resid),
      within_band_share: Math.round(fit.within_band_share * 1000) / 1000,
    },
    categories: categoryStats(snapshot, fit, board),
    rows,
    comps: compRows(snapshot),
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, farm steps, values. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
