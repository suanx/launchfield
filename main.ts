// Launchfield — a token launch radar.
//
// Reads the sealed DefiLlama snapshot, separates protocols that already
// record a token (used only as valuation benchmarks) from protocols that
// record no token (the ranked board), prices each candidate with a model
// calibrated from the snapshot itself, and writes board.json plus a static
// dashboard. Deterministic: same snapshot in, same bytes out.
//
// Value model (every input is a snapshot field, nothing is hand-listed):
//   implied = TVL x categoryMultiple x momentum x seasoning x breadth
// - categoryMultiple: median market-cap/TVL of already-token protocols in
//   the same category, shrunk toward the global median by sample size
//   (weight n/(n+8) in log space) and clamped to [0.04, 0.85], so a thin
//   category can never dominate the board on one outlier.
// - momentum: 1 + 0.32*tanh(change_7d/16); unreported change scores 0.97.
// - seasoning: 0.84 + 0.26*(1-exp(-ageYears/1.7)) — running longer with no
//   token recorded means more accumulated users, with diminishing returns;
//   an unreported listing date scores a neutral 0.96.
// - breadth: 1 + 0.055*log2(chain count), capped at 1.28.

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

interface Protocol {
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

interface Snapshot {
  as_of: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

const here = dirname(fileURLToPath(import.meta.url));
const argInput = process.argv.indexOf('--input');
const inputPath =
  process.env.MAKEFUN_INPUT ??
  (argInput >= 0 ? process.argv[argInput + 1] : undefined) ??
  (existsSync('/input/snapshot.json') ? '/input/snapshot.json' : join(here, 'input', 'snapshot.json'));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const snap = JSON.parse(readFileSync(inputPath, 'utf8')) as Snapshot;
const asOfMs = Date.parse(`${snap.as_of}T00:00:00Z`);
const watch = new Set(snap.watchlist);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const round = (v: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};

// ---- benchmarks: protocols whose token already trades ---------------------
// They never enter the board; their market-cap/TVL ratios calibrate what a
// launch in each category has historically been worth per TVL dollar.
const tokened = snap.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
const globalMultiple = median(tokened.map((p) => (p.mcap_usd as number) / p.tvl_usd));
const ratiosByCategory = new Map<string, number[]>();
for (const p of tokened) {
  const key = p.category ?? 'Uncategorised';
  const list = ratiosByCategory.get(key) ?? [];
  list.push((p.mcap_usd as number) / p.tvl_usd);
  ratiosByCategory.set(key, list);
}
function categoryMultiple(category: string | null): { multiple: number; samples: number } {
  const ratios = ratiosByCategory.get(category ?? 'Uncategorised') ?? [];
  if (ratios.length === 0) return { multiple: clamp(globalMultiple, 0.04, 0.85), samples: 0 };
  const n = ratios.length;
  const shrunk = Math.exp((n * Math.log(median(ratios)) + 8 * Math.log(globalMultiple)) / (n + 8));
  return { multiple: clamp(shrunk, 0.04, 0.85), samples: n };
}

// ---- candidate pool: records no token, not a wrapper of one that trades ---
const EXCLUDED_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Cross Chain Bridge',
  'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX',
]);
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const WRAPPER_WORD = /\b(wrapped|staked|staking)\b/i;
const VERSION_SUFFIX = /\s(v\d+(\.\d+)?|\d+\.\d+)$/i;

function isCandidate(p: Protocol): boolean {
  if (p.gecko_id !== null || p.symbol !== null) return false; // token recorded
  if (watch.has(p.slug)) return true; // the watchlist is a floor, always in
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (WRAPPER_WORD.test(p.name) || VERSION_SUFFIX.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

// ---- scoring ---------------------------------------------------------------
function ageDays(p: Protocol): number | null {
  if (!p.listed_at) return null;
  const listed = Date.parse(`${p.listed_at}T00:00:00Z`);
  if (!Number.isFinite(listed)) return null;
  return clamp(Math.floor((asOfMs - listed) / 86_400_000), 0, 3650);
}

interface Scored {
  p: Protocol;
  implied: number;
  multiple: number;
  samples: number;
  momentum: number;
  seasoning: number;
  breadth: number;
  age: number | null;
  signal: number;
  tier: string;
}

function score(p: Protocol): Scored {
  const { multiple, samples } = categoryMultiple(p.category);
  const momentum = p.change_7d === null ? 0.97 : 1 + 0.32 * Math.tanh(clamp(p.change_7d, -60, 120) / 16);
  const age = ageDays(p);
  const seasoning = age === null ? 0.96 : 0.84 + 0.26 * (1 - Math.exp(-age / 365 / 1.7));
  const breadth = Math.min(1.28, 1 + 0.055 * Math.log2(Math.max(1, p.chains.length)));
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * momentum * seasoning * breadth));
  // Signal (0-100) is a confidence read, separate from value: size, time
  // running with no token recorded, positive momentum, chain breadth.
  const sizePts = clamp((Math.log10(Math.max(1, p.tvl_usd)) - 6.7) / 2.6, 0, 1) * 42;
  const agePts = age === null ? 9 : clamp(age / 900, 0, 1) * 24;
  const momPts = p.change_7d === null ? 7 : clamp(0.5 + p.change_7d / 40, 0, 1) * 20;
  const chainPts = clamp(Math.log2(Math.max(1, p.chains.length)) / 4, 0, 1) * 14;
  const signal = Math.round(sizePts + agePts + momPts + chainPts);
  const tier = signal >= 72 ? 'Prime' : signal >= 56 ? 'Strong' : signal >= 40 ? 'Watch' : 'Early';
  return { p, implied, multiple, samples, momentum, seasoning, breadth, age, signal, tier };
}

const scored = snap.protocols
  .filter(isCandidate)
  .map(score)
  .sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));

// ---- farm plans -------------------------------------------------------------
// Concrete, category-shaped steps. Capital and cadence scale with the
// protocol's size and signal; the cheapest listed chain is named so gas
// budgets are honest. Every step carries a cost and a time.
const CHEAP_CHAINS = ['Base', 'Arbitrum', 'Optimism', 'Polygon', 'Solana', 'Avalanche', 'Mantle', 'Linea', 'Sonic', 'Berachain', 'Monad', 'Ethereum'];
function homeChain(p: Protocol): string {
  for (const c of CHEAP_CHAINS) if (p.chains.includes(c)) return c;
  return p.chains[0] ?? 'its home chain';
}
const money = (v: number) =>
  v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1e3)}K`;

const CATEGORY_ACTION: Record<string, string> = {
  'Dexs': 'provide liquidity in a major pair and route a few swaps through the pools each week',
  'Lending': 'supply a blue-chip asset, borrow a small amount against it, and repay on a rolling cycle',
  'Yield': 'deposit into a core vault and let the position compound without touching it',
  'Yield Aggregator': 'deposit into a flagship strategy vault and add a second strategy for breadth',
  'Onchain Capital Allocator': 'allocate to a flagship vault and keep the receipt token rather than exiting early',
  'Risk Curators': 'deposit into a curated vault this curator manages and hold through at least one rebalance',
  'RWA': 'buy and hold the tokenised asset position, completing any identity check the issuer requires',
  'Derivatives': 'open small, hedged positions and close them cleanly so volume and open interest both register',
  'Basis Trading': 'run a delta-neutral basis position sized so funding, not direction, is the exposure',
  'CDP': 'mint a modest amount of the stablecoin against collateral and keep the health factor above 1.6',
  'Restaking': 'restake through the protocol and delegate to an operator instead of leaving stake idle',
  'Collateral Markets': 'post collateral, borrow against it once, and keep the position open across epochs',
  'Prediction Market': 'trade several markets with small tickets and hold at least one position to resolution',
  'Payments': 'route real payments through it weekly rather than one test transfer',
  'Chain': 'bridge in, use two or three native apps, and keep a balance on the chain between visits',
  'Launchpad': 'join launches with small tickets and hold allocations instead of flipping on day one',
  'Privacy': 'make a few shielded deposits and withdrawals spread over separate weeks',
  'Indexes': 'buy the index token and hold it; add a second index product if one exists',
};
const DEFAULT_ACTION = 'use the core product with real size — deposit, trade or stake — and keep the position open';

function farmSteps(s: Scored, rank: number): string[] {
  const p = s.p;
  const chain = homeChain(p);
  const capital = rank <= 15 ? 2500 : rank <= 50 ? 1000 : rank <= 120 ? 500 : 250;
  const weeks = s.tier === 'Prime' ? 12 : s.tier === 'Strong' ? 10 : 8;
  const gas = chain === 'Ethereum' ? 60 : chain === 'Bitcoin' ? 25 : 8;
  const action = CATEGORY_ACTION[p.category ?? ''] ?? DEFAULT_ACTION;
  const second = p.chains.find((c) => c !== chain);
  const steps = [
    `Verify ${p.name} from its official site and docs before connecting a wallet — 20 minutes, $0; bookmark the real app domain and never follow airdrop links from social posts.`,
    `Set up a fresh wallet for farming and fund it with about $${capital.toLocaleString('en-US')} plus a $${gas} gas buffer on ${chain} — 30 minutes; keep this wallet separate from long-term holdings.`,
    `On ${chain}, ${action}. Start near $${capital.toLocaleString('en-US')}: at ${money(p.tvl_usd)} TVL that is a real position, not dust. Allow 1 hour for the first deposit and approvals.`,
    `Stay active for at least ${weeks} weeks: one genuine interaction every 7–10 days (top up, rebalance, or a second feature), about 10 minutes and under $${Math.max(1, Math.round(gas / 6))} gas each time. Snapshots reward duration, not one big day.`,
  ];
  if (second) {
    steps.push(
      `Repeat a smaller position (about $${Math.round(capital / 4).toLocaleString('en-US')}) on ${second} if the product exists there — 45 minutes plus bridge fees of roughly $2–$15; multi-chain users are usually counted separately.`,
    );
  }
  steps.push(
    `Track the position weekly in a spreadsheet (date, amount, fees paid) — 5 minutes a week; if TVL falls more than 40% from ${money(p.tvl_usd)} or the team goes silent for a month, exit and redeploy the capital.`,
    `If a token is announced, claim only through the official site, check the contract address twice, and budget 1 hour plus $${Math.max(2, Math.round(gas / 3))} gas for the claim window; never pay a "claim fee" to a third party.`,
  );
  return steps;
}

// ---- board ------------------------------------------------------------------
const rows = scored.map((s, i) => ({
  slug: s.p.slug,
  name: s.p.name,
  rank: i + 1,
  implied_value_usd: s.implied,
  farm_steps: farmSteps(s, i + 1),
  category: s.p.category,
  chains: s.p.chains,
  tvl_usd: s.p.tvl_usd,
  change_7d: s.p.change_7d,
  listed_at: s.p.listed_at,
  watchlist: watch.has(s.p.slug),
  signal: s.signal,
  tier: s.tier,
}));

const board = {
  as_of: snap.as_of,
  model:
    'implied = TVL x category multiple (median mcap/TVL of already-token protocols in the category, shrunk to the global median) x momentum (7d change) x seasoning (time running with no token recorded) x chain breadth',
  rows,
};

// ---- dashboard data (compact tuples; app.js expands them) -------------------
// [rank, slug, name, category, chains(|), tvl, change7d, ageDays, implied,
//  multiple, momentum, seasoning, breadth, signal, tier, watchlist, samples]
const tuples = scored.map((s, i) => [
  i + 1, s.p.slug, s.p.name, s.p.category ?? 'Uncategorised', s.p.chains.join('|'),
  s.p.tvl_usd, s.p.change_7d === null ? null : round(s.p.change_7d, 2),
  s.age, s.implied, round(s.multiple, 4), round(s.momentum, 3),
  round(s.seasoning, 3), round(s.breadth, 3), s.signal, s.tier,
  watch.has(s.p.slug) ? 1 : 0, s.samples,
]);
const meta = {
  asOf: snap.as_of,
  floor: snap.floor_usd,
  universe: snap.protocols.length,
  tokened: tokened.length,
  watchlist: snap.watchlist.length,
  globalMultiple: round(globalMultiple, 4),
  totalImplied: scored.reduce((a, s) => a + s.implied, 0),
  totalTvl: scored.reduce((a, s) => a + s.p.tvl_usd, 0),
};
const dataJs = `window.RADAR_META=${JSON.stringify(meta)};\nwindow.RADAR_ROWS=${JSON.stringify(tuples)};\n`;

// ---- write outputs ------------------------------------------------------------
mkdirSync(outputDir, { recursive: true });
for (const dir of ['dashboard', 'screenshots']) {
  rmSync(join(outputDir, dir), { recursive: true, force: true });
  cpSync(join(here, dir), join(outputDir, dir), { recursive: true });
}
writeFileSync(join(outputDir, 'board.json'), `${JSON.stringify(board, null, 1)}\n`);
writeFileSync(join(outputDir, 'dashboard', 'data.js'), dataJs);
writeFileSync(join(outputDir, 'dossier.json'), buildDossier(outputDir, { text_max_bytes: 65536 }));

const covered = snap.watchlist.filter((slug) => rows.some((r) => r.slug === slug)).length;
console.log(
  `launchfield: ${rows.length} rows, watchlist ${covered}/${snap.watchlist.length}, ` +
    `top ${rows[0].name} ${money(rows[0].implied_value_usd)}, data.js ${dataJs.length} bytes`,
);
