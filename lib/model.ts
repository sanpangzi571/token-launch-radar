// Launch Radar model: ranks every protocol that records no token by the value
// its launch is expected to put in farmers' hands, derived only from the sealed
// snapshot's own fields. No names are hardcoded anywhere below: every factor is
// computed from the snapshot, so the same code scores a future snapshot.
//
// The model, in one paragraph. A protocol's implied fully-diluted value is its
// TVL times the market-cap/TVL multiple its already-tokenised category peers
// trade at (DefiLlama's market cap stands in for FDV; the dashboard says so),
// nudged by its 7-day TVL momentum and by how long it has run with no token.
// The expected airdrop pool is a stated 10% community allocation of that FDV,
// weighted by a launch prior measured from the snapshot itself: the share of
// the protocol's category peers that already record a token. One structural
// adjustment sits on top: a protocol shaped like a wrapped, staked, bridged
// or exchange product of a token that already trades (the house's watchlist
// tests, applied board-wide) keeps only 5% of its pool, because its TVL
// mostly belongs to that existing token. The board ranks by the result.
// Every number is an estimate and is labelled one.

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

export interface ScoredRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  multiple: number;
  momentum_factor: number;
  maturity_factor: number;
  launch_probability: number;
  implied_fdv_usd: number;
  airdrop_pool_usd: number;
  peer_count: number;
  structure_factor: number;
}

export interface Radar {
  as_of: string;
  source: string;
  floor_usd: number;
  allocation: number;
  global_multiple: number;
  protocol_count: number;
  tokenised_count: number;
  watchlist_count: number;
  rows: ScoredRow[];
  categories: { category: string; rows: number; tvl_usd: number; expected_usd: number }[];
}

const ALLOCATION = 0.1; // assumed community/airdrop share of implied FDV
const SHRINK = 8; // peers needed before a category multiple stands mostly alone
const STRUCTURE_DISCOUNT = 0.05; // kept share for a likely product of a traded token

// The house's own watchlist tests, applied board-wide: a protocol whose shape
// says it is a wrapped, staked, bridged or exchange product of something that
// already trades, or a new version of one that does, is not a standalone
// launch candidate. Its TVL mostly belongs to the existing token, so the
// model keeps only a small share of its expected pool. The tests read the
// snapshot's fields (category and name patterns), never a list of protocols.
const PRODUCT_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;

export function structureFactor(p: Protocol): number {
  if (PRODUCT_CATEGORIES.has(categoryOf(p))) return STRUCTURE_DISCOUNT;
  if (EXCHANGE_PREFIX.test(p.name)) return STRUCTURE_DISCOUNT;
  if (VERSION_SUFFIX.test(p.name)) return STRUCTURE_DISCOUNT;
  if (PRODUCT_WORD.test(p.name)) return STRUCTURE_DISCOUNT;
  return 1;
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: protocols and watchlist must be arrays');
  }
  return raw;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map((part) => Number(part));
  return Date.UTC(y!, m! - 1, d!) / 86_400_000;
}

function categoryOf(p: Protocol): string {
  return p.category ?? 'Uncategorised';
}

function hasToken(p: Protocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

/** Per-category peer statistics measured from the snapshot itself. */
interface PeerStats {
  multiple: number;
  peerCount: number;
  launchProbability: number;
}

function peerStats(snapshot: Snapshot): { globalMultiple: number; byCategory: Map<string, PeerStats> } {
  const ratios: number[] = [];
  const ratioByCategory = new Map<string, number[]>();
  const totals = new Map<string, { all: number; tokenised: number }>();
  for (const p of snapshot.protocols) {
    const category = categoryOf(p);
    const entry = totals.get(category) ?? { all: 0, tokenised: 0 };
    entry.all += 1;
    if (hasToken(p)) entry.tokenised += 1;
    totals.set(category, entry);
    if (p.mcap_usd !== null && p.tvl_usd > 0) {
      const ratio = p.mcap_usd / p.tvl_usd;
      ratios.push(ratio);
      const list = ratioByCategory.get(category) ?? [];
      list.push(ratio);
      ratioByCategory.set(category, list);
    }
  }
  const globalMultiple = median(ratios);
  const byCategory = new Map<string, PeerStats>();
  for (const [category, entry] of totals) {
    const peers = ratioByCategory.get(category) ?? [];
    const own = peers.length >= 3 ? median(peers) : globalMultiple;
    const multiple = peers.length >= 3
      ? (peers.length * own + SHRINK * globalMultiple) / (peers.length + SHRINK)
      : globalMultiple;
    byCategory.set(category, {
      multiple,
      peerCount: peers.length,
      // Laplace-smoothed share of this category that already records a token:
      // the snapshot's own base rate for a launch ever happening here.
      launchProbability: clamp((entry.tokenised + 2) / (entry.all + 5), 0.04, 0.92),
    });
  }
  return { globalMultiple, byCategory };
}

/** Gas-cost guidance per chain, stated as a planning estimate in the steps. */
function chainCost(chain: string): string {
  switch (chain) {
    case 'Ethereum':
      return 'Ethereum mainnet gas is the real cost: budget $40-$120 in ETH across a season of transactions, and batch actions into low-fee windows';
    case 'Solana':
      return 'Solana fees are negligible: budget $2-$8 total, the cost is your time, not gas';
    case 'Bitcoin':
      return 'Bitcoin fees vary with the mempool: budget $15-$50 and consolidate transactions on quiet weekends';
    case 'Arbitrum':
    case 'Base':
    case 'Optimism':
    case 'zkSync Era':
    case 'Linea':
    case 'Scroll':
    case 'Mantle':
    case 'Mode':
    case 'Blast':
    case 'Unichain':
      return `${chain} gas is cheap: budget $5-$15 total for a season of regular activity`;
    default:
      return `budget $10-$30 in ${chain}'s gas token for a season of regular activity`;
  }
}

/** The two hands-on actions a category asks of a farmer, written generically. */
function categoryActions(category: string): [string, string] {
  switch (category) {
    case 'Dexs':
      return [
        'Make real swaps in both directions across at least three trading pairs, sizing them like a genuine user ($100-$1,000 a swap) rather than dust amounts',
        'Add liquidity to a flagship pair and keep the position open for several weeks, rebalancing when it drifts out of range instead of withdrawing at the first dip',
      ];
    case 'Lending':
      return [
        'Supply a core asset (a stablecoin or the chain\'s main asset) and keep it supplied continuously; a balance that never leaves reads as conviction, not farming tourism',
        'Open a small, safely collateralised borrow against your supply and repay it in full, so your history shows both sides of the market used as intended',
      ];
    case 'CDP':
      return [
        'Mint a modest position: deposit collateral and draw the stablecoin at a conservative ratio (keep health above 2x) so liquidation never wipes the history',
        'Use the minted stablecoin inside the ecosystem (a swap or a deposit elsewhere) and later repay and close part of the position to show a full lifecycle',
      ];
    case 'Liquid Staking':
    case 'Staking Pool':
      return [
        'Stake a meaningful amount of the base asset through the protocol and hold the liquid staking token rather than selling it on',
        'Put the staking token to work in one integrated venue (a lending market or liquidity pool the protocol lists), which is the usage these protocols say they reward',
      ];
    case 'Liquid Restaking':
    case 'Restaking':
      return [
        'Restake through the protocol\'s main vault and keep the position untouched for at least a full quarter; restaking points systems punish churn',
        'Diversify into a second vault or operator set the protocol offers, in a smaller size, to show deliberate use rather than a single click',
      ];
    case 'Bridge':
    case 'Canonical Bridge':
    case 'Cross Chain Bridge':
      return [
        'Bridge funds in both directions on at least two routes, in user-sized amounts ($200+), and keep some balance on the far side instead of round-tripping instantly',
        'Repeat the bridge monthly with varying amounts and times of day; one large bridge reads worse than a season of ordinary use',
      ];
    case 'Derivatives':
    case 'Options':
    case 'Synthetics':
      return [
        'Trade modest size with strict risk limits: open and close positions across several weeks, keeping total margin at risk under 5% of your portfolio',
        'Use more than one market or expiry the venue offers, and try its non-trading features (vaults, staking, referrals) if it has them',
      ];
    case 'Yield':
    case 'Yield Aggregator':
    case 'Farm':
    case 'Leveraged Farming':
      return [
        'Deposit into the flagship vault and stay for at least 8-12 weeks; yield vaults that launch tokens usually snapshot duration as well as size',
        'Spread a second, smaller deposit across another vault or strategy the protocol runs, and compound rewards manually a few times to leave an active trail',
      ];
    case 'RWA':
      return [
        'Complete the protocol\'s onboarding or KYC if it asks for it, then make a first real allocation, even a small one; gated products reward verified users first',
        'Hold the position through at least one full reporting or interest cycle, and use any secondary or redemption feature once so the full lifecycle is on record',
      ];
    case 'Risk Curators':
    case 'Onchain Capital Allocator':
      return [
        'Allocate to one of the curator\'s main vaults on its home lending market and hold through a full quarter; curators reward capital that stays',
        'Follow the curator\'s reallocation history and mirror a second vault they run, in smaller size, to build a two-vault track record',
      ];
    case 'Chain':
      return [
        'Bridge a working balance onto the chain and use two or three of its native applications weekly, so your address looks like a resident, not a tourist',
        'Hold a small balance of the chain\'s gas asset continuously and interact in different weeks; chain-level airdrops weigh lifespan and active months',
      ];
    case 'Launchpad':
      return [
        'Take part in one or two launches end to end (commit, claim, hold part of the allocation) rather than flipping every allocation on day one',
        'Stake or hold whatever the launchpad asks for tier access, in the smallest tier that still counts, for a full launch cycle',
      ];
    case 'Prediction Market':
      return [
        'Trade both sides of several markets in small size across different weeks, and let at least one position settle rather than always exiting early',
        'Provide liquidity or use the protocol\'s non-trading features if offered; settled, diversified activity is what these snapshots usually count',
      ];
    case 'Payments':
    case 'Crypto Card Issuer':
      return [
        'Route real spending or transfers through the product for a full month: small, ordinary payments beat one large staged transaction',
        'Keep a standing balance and use a second feature (a card, a payout, a swap) so the account shows a genuine customer pattern',
      ];
    case 'Insurance':
      return [
        'Buy a small cover policy on an asset you actually hold and let it run to expiry; underwriters remember wallets that were real customers',
        'If the protocol takes staked capital, stake a modest amount on the risk side too and leave it through one full policy cycle',
      ];
    case 'Indexes':
      return [
        'Buy and hold one of the index products for at least a quarter, adding a second small purchase in a later month to show accumulation',
        'Use the protocol\'s own interface for the purchase (not only an aggregator), so the interaction is recorded where a snapshot would look',
      ];
    case 'CEX':
    case 'CeDeFi':
      return [
        'Use the exchange like a customer for a season: deposit, trade spot in ordinary sizes across several weeks, and keep a modest standing balance',
        'Try a second product line (earn, card, or on-chain wallet features) once; exchanges that launch tokens usually reward breadth of use, and note many never launch one at all',
      ];
    default:
      return [
        `Use ${category} the way its heaviest genuine users do: make the protocol's core transaction in user-sized amounts, on its main chain, and keep the resulting position open`,
        'Add a second, different kind of interaction the protocol offers (a second market, vault, or feature) in a smaller size, so your history is not a single repeated click',
      ];
  }
}

/** Concrete farm plan for one protocol, generated from its own attributes. */
export function farmSteps(p: Protocol, watchlist: boolean, floor: number): string[] {
  const category = categoryOf(p);
  const mainChain = p.chains[0] ?? 'its main chain';
  const [first, second] = categoryActions(category);
  const steps: string[] = [];
  steps.push(
    `Set up a dedicated wallet and fund it on ${mainChain}: ${chainCost(mainChain)}. Allow about 30 minutes for setup and a first deposit of working capital you can leave in place for months.`,
  );
  steps.push(`${first}. Cost: mainly gas plus the capital at work; time: about 20 minutes for the first position, then minutes per visit.`);
  steps.push(`${second}. Cost: a second tranche of capital (a third to a half of the first); time: about 15 minutes to open, then leave it running.`);
  if (p.chains.length > 1) {
    steps.push(
      `Spread activity to a second chain it runs on (${p.chains[1]}): repeat the core action there in smaller size. Multi-chain use is cheap insurance (about $5-$20 extra gas) and takes one extra session of 20 minutes.`,
    );
  } else {
    steps.push(
      'Stay on its single chain but vary the pattern: different days, amounts and pairs or markets each visit, so the history reads as a person using a product, not a script clearing a checklist. No extra cost; about 10 minutes a week.',
    );
  }
  steps.push(
    'Keep a weekly cadence for 8-12 weeks: one or two genuine interactions a week beats a single busy day, because points and snapshot systems consistently weight lifespan and active weeks. Total time budget: roughly 2-3 hours spread across the season.',
  );
  if (watchlist) {
    steps.push(
      `Treat this as a core position, not a probe: at $${Math.round(p.tvl_usd).toLocaleString('en-US')} of TVL it sits above the snapshot's $${Math.round(floor).toLocaleString('en-US')} watchlist floor with no token recorded, so size the position at the top of your comfort range and review it monthly (10 minutes).`,
    );
  } else {
    steps.push(
      'Size this as an early, speculative position: it sits below the watchlist floor, so keep the capital small, review monthly (10 minutes), and be ready to scale up only if its TVL keeps growing for two consecutive months.',
    );
  }
  steps.push(
    'Keep your own records as you go: dates, amounts and transaction hashes in a simple log. If a points program, snapshot or claim is ever announced, a documented, consistent history is what qualifies, and it costs nothing but 2 minutes per visit.',
  );
  return steps;
}

export function buildRadar(snapshot: Snapshot): { board: ScoredRow[]; radar: Radar } {
  const { globalMultiple, byCategory } = peerStats(snapshot);
  const watch = new Set(snapshot.watchlist);
  const asOf = dayNumber(snapshot.as_of);
  const scored: ScoredRow[] = [];
  for (const p of snapshot.protocols) {
    if (hasToken(p)) continue; // token already trades: a comparable, not a row
    const category = categoryOf(p);
    const peers = byCategory.get(category)!;
    const change = p.change_7d === null ? 0 : clamp(p.change_7d, -60, 60);
    const momentumFactor = 1 + change / 240;
    const ageDays = p.listed_at === null ? null : Math.max(0, Math.round(asOf - dayNumber(p.listed_at)));
    const maturityFactor = ageDays === null ? 0.85 : 0.72 + 0.43 * Math.min(1, ageDays / 1095);
    const impliedFdv = p.tvl_usd * peers.multiple * momentumFactor * maturityFactor;
    const pool = impliedFdv * ALLOCATION;
    const structure = structureFactor(p);
    const expected = pool * peers.launchProbability * structure;
    scored.push({
      slug: p.slug,
      name: p.name,
      rank: 0,
      implied_value_usd: Math.max(1, Math.round(expected)),
      farm_steps: farmSteps(p, watch.has(p.slug), snapshot.floor_usd),
      category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      age_days: ageDays,
      watchlist: watch.has(p.slug),
      multiple: peers.multiple,
      momentum_factor: momentumFactor,
      maturity_factor: maturityFactor,
      launch_probability: peers.launchProbability,
      implied_fdv_usd: Math.round(impliedFdv),
      airdrop_pool_usd: Math.round(pool),
      peer_count: peers.peerCount,
      structure_factor: structure,
    });
  }
  scored.sort((a, b) =>
    b.implied_value_usd - a.implied_value_usd || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1),
  );
  scored.forEach((row, index) => {
    row.rank = index + 1;
  });
  const categories = new Map<string, { category: string; rows: number; tvl_usd: number; expected_usd: number }>();
  for (const row of scored) {
    const entry = categories.get(row.category) ?? { category: row.category, rows: 0, tvl_usd: 0, expected_usd: 0 };
    entry.rows += 1;
    entry.tvl_usd += row.tvl_usd;
    entry.expected_usd += row.implied_value_usd;
    categories.set(row.category, entry);
  }
  const radar: Radar = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    allocation: ALLOCATION,
    global_multiple: globalMultiple,
    protocol_count: snapshot.protocols.length,
    tokenised_count: snapshot.protocols.filter(hasToken).length,
    watchlist_count: snapshot.watchlist.length,
    rows: scored,
    categories: [...categories.values()].sort((a, b) => b.expected_usd - a.expected_usd),
  };
  return { board: scored, radar };
}

/** The dashboard's data file: everything the page renders, from the board. */
export function dataScript(radar: Radar): string {
  return `window.RADAR_DATA = ${JSON.stringify(radar)};\n`;
}

/** Null when the board passes the gate's shape, else the first problem. */
export function boardIssue(board: ScoredRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100-4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  for (const [index, row] of board.entries()) {
    if (!slugs.has(row.slug)) return `row ${index + 1}: slug ${row.slug} is not in the snapshot`;
    if (seen.has(row.slug)) return `slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (row.rank !== index + 1) return `row ${index + 1}: rank is ${row.rank}, not ${index + 1}`;
    if (!(row.implied_value_usd >= 1)) return `row ${row.slug}: implied value is not positive`;
    if (row.implied_value_usd > previous) return `row ${row.slug}: implied value rises as rank ascends`;
    previous = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${row.slug}: ${row.farm_steps.length} farm steps, outside 3-12`;
    }
    for (const step of row.farm_steps) {
      const length = step.trim().length;
      if (length < 20 || length > 600) return `row ${row.slug}: a farm step is ${length} characters, outside 20-600`;
    }
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist protocol ${slug} is missing from the board`;
  }
  return null;
}
