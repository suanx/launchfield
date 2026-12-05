'use strict';
/* Launchfield board logic. Rows arrive as compact tuples from data.js,
   written by main.ts from the sealed snapshot; everything below is
   presentation: filtering, sorting, the detail view and the farm plan
   rendered from the same category playbook the board was priced with. */
const M = window.RADAR_META;
const R = window.RADAR_ROWS.map((t) => ({
  rank: t[0], slug: t[1], name: t[2], category: t[3],
  chains: t[4] ? t[4].split('|') : [], tvl: t[5], change: t[6],
  ageDays: t[7], implied: t[8], multiple: t[9], momentum: t[10],
  seasoning: t[11], breadth: t[12], signal: t[13], tier: t[14],
  watch: t[15] === 1, samples: t[16],
}));
const $ = (id) => document.getElementById(id);
const money = (v) => v >= 1e9 ? '$' + (v / 1e9).toFixed(2) + 'B'
  : v >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'M'
  : v >= 1e3 ? '$' + Math.round(v / 1e3) + 'K' : '$' + v;
const esc = (s) => String(s).replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ageText = (d) => d === null ? 'unreported'
  : d < 45 ? d + (d === 1 ? ' day' : ' days')
  : d < 700 ? Math.round(d / 30.4) + (Math.round(d / 30.4) === 1 ? ' month' : ' months')
  : (d / 365).toFixed(1) + ' years';
const maxImplied = Math.max(...R.map((r) => r.implied));

/* ---- header, stats, model note ------------------------------------------ */
$('asof').innerHTML = 'snapshot <b>' + esc(M.asOf) + '</b><br>' +
  M.universe + ' protocols scanned &middot; ' + M.tokened + ' already record a token';
const prime = R.filter((r) => r.tier === 'Prime').length;
$('stats').innerHTML = [
  ['On the board', R.length, 'record no token, not a wrapper', 'hot'],
  ['Watchlist covered', M.watchlist + ' / ' + M.watchlist, 'every house pick, amber dot', ''],
  ['Combined implied value', money(M.totalImplied), 'if every launch priced today', 'hot'],
  ['TVL behind the board', money(M.totalTvl), 'capital already committed', ''],
  ['Prime signal', prime, 'signal score 72 and above', ''],
].map((s) => '<div class="stat ' + s[3] + '"><div class="k">' + s[0] +
  '</div><div class="v">' + s[1] + '</div><div class="s">' + s[2] + '</div></div>').join('');
$('model-note').textContent =
  'The category multiple is calibrated, not guessed: for each category it is the median ' +
  'market-cap/TVL of protocols in this snapshot whose token already trades, shrunk toward ' +
  'the global median (' + M.globalMultiple.toFixed(2) + 'x across ' + M.tokened +
  ' tokened protocols) so thin categories cannot dominate. Momentum reads the 7-day TVL ' +
  'change, seasoning rewards time running with no token recorded, and breadth counts chains. ' +
  'Protocols that already record a token never enter the board — they are the yardstick, ' +
  'not the race. Signal (0-100) is a separate confidence read: size, seasoning, momentum, breadth.';

/* ---- farm playbook (mirrors main.ts) ------------------------------------- */
const CHEAP = ['Base', 'Arbitrum', 'Optimism', 'Polygon', 'Solana', 'Avalanche',
  'Mantle', 'Linea', 'Sonic', 'Berachain', 'Monad', 'Ethereum'];
const homeChain = (r) => CHEAP.find((c) => r.chains.includes(c)) || r.chains[0] || 'its home chain';
const ACTIONS = {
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
function farmPlan(r) {
  const chain = homeChain(r);
  const capital = r.rank <= 15 ? 2500 : r.rank <= 50 ? 1000 : r.rank <= 120 ? 500 : 250;
  const weeks = r.tier === 'Prime' ? 12 : r.tier === 'Strong' ? 10 : 8;
  const gas = chain === 'Ethereum' ? 60 : chain === 'Bitcoin' ? 25 : 8;
  const action = ACTIONS[r.category] ||
    'use the core product with real size — deposit, trade or stake — and keep the position open';
  const second = r.chains.find((c) => c !== chain);
  const steps = [
    'Verify ' + r.name + ' from its official site and docs before connecting a wallet — ' +
      '20 minutes, $0; bookmark the real app domain and never follow airdrop links from social posts.',
    'Set up a fresh wallet for farming and fund it with about $' + capital.toLocaleString('en-US') +
      ' plus a $' + gas + ' gas buffer on ' + chain + ' — 30 minutes; keep this wallet separate from long-term holdings.',
    'On ' + chain + ', ' + action + '. Start near $' + capital.toLocaleString('en-US') +
      ': at ' + money(r.tvl) + ' TVL that is a real position, not dust. Allow 1 hour for the first deposit and approvals.',
    'Stay active for at least ' + weeks + ' weeks: one genuine interaction every 7–10 days ' +
      '(top up, rebalance, or a second feature), about 10 minutes and under $' +
      Math.max(1, Math.round(gas / 6)) + ' gas each time. Snapshots reward duration, not one big day.',
  ];
  if (second) steps.push('Repeat a smaller position (about $' +
    Math.round(capital / 4).toLocaleString('en-US') + ') on ' + second +
    ' if the product exists there — 45 minutes plus bridge fees of roughly $2–$15; ' +
    'multi-chain users are usually counted separately.');
  steps.push(
    'Track the position weekly in a spreadsheet (date, amount, fees paid) — 5 minutes a week; ' +
    'if TVL falls more than 40% from ' + money(r.tvl) +
    ' or the team goes silent for a month, exit and redeploy the capital.',
    'If a token is announced, claim only through the official site, check the contract address ' +
    'twice, and budget 1 hour plus $' + Math.max(2, Math.round(gas / 3)) +
    ' gas for the claim window; never pay a "claim fee" to a third party.');
  return { steps, capital, weeks, gas, chain };
}

/* ---- detail view ---------------------------------------------------------- */
let selected = R[0].slug;
function renderDetail(r) {
  const plan = farmPlan(r);
  const chg = r.change === null ? 'unreported'
    : (r.change >= 0 ? '+' : '') + r.change.toFixed(1) + '% in 7 days';
  const factor = (k, v) => '<div class="factor"><span class="fk">' + k +
    '</span><span class="fv">' + v + '</span></div>';
  $('detail').innerHTML =
    '<button type="button" class="focus-btn" id="focus-btn">' +
    (document.body.classList.contains('focus') ? 'Back to board' : 'Focus view') + '</button>' +
    '<div class="kicker">Rank #' + r.rank + ' &middot; ' + esc(r.category) +
    (r.watch ? ' &middot; <span style="color:var(--amber)">watchlist</span>' : ' &middot; below the floor, found early') +
    '</div><h2>' + esc(r.name) + '</h2>' +
    '<div class="sub">Records no token in the snapshot &middot; running ' + ageText(r.ageDays) +
    ' &middot; signal ' + r.signal + '/100 (' + r.tier + ')</div>' +
    '<div class="big-value">' + money(r.implied) + '</div>' +
    '<div class="big-label">implied launch value</div>' +
    '<div class="factors">' +
    factor('TVL', money(r.tvl)) +
    factor('Category multiple', r.multiple.toFixed(3) + 'x' +
      (r.samples ? ' (' + r.samples + ' tokened peer' + (r.samples === 1 ? '' : 's') + ')'
        : ' (global median)')) +
    factor('Momentum factor', r.momentum.toFixed(2) + 'x · ' + chg) +
    factor('Seasoning factor', r.seasoning.toFixed(2) + 'x · ' + ageText(r.ageDays)) +
    factor('Breadth factor', r.breadth.toFixed(2) + 'x · ' + r.chains.length +
      (r.chains.length === 1 ? ' chain' : ' chains')) +
    factor('Implied / TVL', (r.implied / r.tvl).toFixed(3) + 'x') +
    '</div>' +
    '<div class="chips">' + r.chains.slice(0, 14).map((c) =>
      '<span class="chip">' + esc(c) + '</span>').join('') +
      (r.chains.length > 14 ? '<span class="chip">+' + (r.chains.length - 14) + ' more</span>' : '') +
    '</div>' +
    '<h3>How to farm it</h3><ol class="plan">' +
    plan.steps.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ol>' +
    '<div class="plan-total">' +
    '<div><div class="k">Capital</div><div class="v">$' + plan.capital.toLocaleString('en-US') + '</div></div>' +
    '<div><div class="k">Horizon</div><div class="v">' + plan.weeks + ' weeks</div></div>' +
    '<div><div class="k">Gas budget</div><div class="v">~$' + plan.gas + '</div></div>' +
    '</div>' +
    '<div class="risk">No token is promised. This protocol records no token in the snapshot; ' +
    'it may never issue one, and farmed capital can be lost to exploits or depegs. ' +
    'Treat the plan as buying an option, not collecting a wage.</div>';
  $('focus-btn').addEventListener('click', () => {
    document.body.classList.toggle('focus');
    renderDetail(r);
  });
}

/* ---- board ---------------------------------------------------------------- */
const state = { q: '', cat: '', tier: '', chain: '', sort: 'rank', watchOnly: false };
function visibleRows() {
  const q = state.q.trim().toLowerCase();
  let rows = R.filter((r) =>
    (!state.cat || r.category === state.cat) &&
    (!state.tier || r.tier === state.tier) &&
    (!state.chain || r.chains.includes(state.chain)) &&
    (!state.watchOnly || r.watch) &&
    (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q) ||
      r.chains.some((c) => c.toLowerCase().includes(q))));
  const by = {
    rank: (a, b) => a.rank - b.rank,
    signal: (a, b) => b.signal - a.signal || a.rank - b.rank,
    tvl: (a, b) => b.tvl - a.tvl,
    change: (a, b) => (b.change ?? -999) - (a.change ?? -999),
    age: (a, b) => (b.ageDays ?? -1) - (a.ageDays ?? -1),
    name: (a, b) => a.name.localeCompare(b.name),
  };
  return rows.sort(by[state.sort]);
}
function renderBoard() {
  const rows = visibleRows();
  // Keep the detail view honest: if filtering hid the selected protocol,
  // the panel follows the board to its first visible row.
  if (rows.length && !rows.some((r) => r.slug === selected)) {
    selected = rows[0].slug;
    renderDetail(rows[0]);
  }
  $('count').textContent = rows.length + ' of ' + R.length + ' protocols';
  $('empty').hidden = rows.length > 0;
  $('rows').innerHTML = rows.map((r) => {
    const chg = r.change === null ? '<span class="flat">—</span>'
      : '<span class="' + (r.change >= 0 ? 'up' : 'down') + '">' +
        (r.change >= 0 ? '+' : '') + r.change.toFixed(1) + '%</span>';
    const barW = Math.max(2, Math.round(100 * Math.sqrt(r.implied / maxImplied)));
    return '<button type="button" class="row' + (r.rank <= 3 ? ' top3' : '') +
      (r.slug === selected ? ' selected' : '') + '" data-slug="' + esc(r.slug) + '">' +
      '<span class="c-rank">' + r.rank + '</span>' +
      '<span class="c-name"><span class="pname">' + (r.watch ? '<span class="dot"></span>' : '') +
      esc(r.name) + '</span><span class="psub" style="display:block">' + esc(r.category) +
      ' &middot; ' + r.chains.slice(0, 3).map(esc).join(', ') +
      (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</span></span>' +
      '<span class="c-value"><span class="value-num">' + money(r.implied) +
      '</span><span class="bar" style="display:block"><i style="width:' + barW + '%"></i></span></span>' +
      '<span class="c-tvl">' + money(r.tvl) + '</span>' +
      '<span class="c-chg">' + chg + '</span>' +
      '<span class="c-age">' + ageText(r.ageDays) + '</span>' +
      '<span class="c-sig"><span class="sig-num">' + r.signal + '</span>' +
      '<span class="tier tier-' + r.tier + '">' + r.tier + '</span></span>' +
      '</button>';
  }).join('');
  for (const el of document.querySelectorAll('.row')) {
    el.addEventListener('click', () => {
      selected = el.dataset.slug;
      renderBoard();
      renderDetail(R.find((r) => r.slug === selected));
    });
  }
}

/* ---- controls + deep-link state (?cat=RWA&detail=slug&watch=1) ----------- */
function fillSelect(id, values, allLabel) {
  $(id).innerHTML = '<option value="">' + allLabel + '</option>' +
    values.map((v) => '<option>' + esc(v) + '</option>').join('');
}
fillSelect('cat', [...new Set(R.map((r) => r.category))].sort(), 'All categories');
const chainCounts = {};
for (const r of R) for (const c of r.chains) chainCounts[c] = (chainCounts[c] || 0) + 1;
fillSelect('chain', Object.keys(chainCounts).filter((c) => chainCounts[c] >= 4)
  .sort((a, b) => chainCounts[b] - chainCounts[a]), 'All chains');

const params = new URLSearchParams(location.search);
if (params.get('cat')) { state.cat = params.get('cat'); $('cat').value = state.cat; }
if (params.get('tier')) { state.tier = params.get('tier'); $('tier').value = state.tier; }
if (params.get('chain')) { state.chain = params.get('chain'); $('chain').value = state.chain; }
if (params.get('sort')) { state.sort = params.get('sort'); $('sort').value = state.sort; }
if (params.get('q')) { state.q = params.get('q'); $('q').value = state.q; }
if (params.get('watch') === '1') {
  state.watchOnly = true;
  $('watch-toggle').setAttribute('aria-pressed', 'true');
}
if (params.get('detail') && R.some((r) => r.slug === params.get('detail'))) {
  selected = params.get('detail');
  document.body.classList.add('focus');
}

$('q').addEventListener('input', (e) => { state.q = e.target.value; renderBoard(); });
$('cat').addEventListener('change', (e) => { state.cat = e.target.value; renderBoard(); });
$('tier').addEventListener('change', (e) => { state.tier = e.target.value; renderBoard(); });
$('chain').addEventListener('change', (e) => { state.chain = e.target.value; renderBoard(); });
$('sort').addEventListener('change', (e) => { state.sort = e.target.value; renderBoard(); });
$('watch-toggle').addEventListener('click', (e) => {
  state.watchOnly = !state.watchOnly;
  e.currentTarget.setAttribute('aria-pressed', String(state.watchOnly));
  renderBoard();
});

renderBoard();
renderDetail(R.find((r) => r.slug === selected));
