// Launch Radar dashboard: renders the board from ../data.js (written by
// main.ts from the sealed snapshot). No network, no framework: filtering,
// sorting, charts and the per-protocol detail view all run from that one
// data object, so what the page shows is exactly what the model computed.

const DATA = window.RADAR_DATA;
const rows = DATA.rows;
const bySlug = new Map(rows.map((r) => [r.slug, r]));

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (n) => '$' + Math.round(n).toLocaleString('en-US');
function compact(n) {
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + Math.round(n);
}
const pct = (x) => (x * 100).toFixed(1) + '%';
const factor = (x) => '× ' + x.toFixed(x >= 10 ? 2 : 3);

// ---------- header, summary stats, charts ----------

$('snapshotMeta').innerHTML =
  `snapshot as of <b>${esc(DATA.as_of)}</b><br>${esc(DATA.source)}<br>watchlist floor <b>${money(DATA.floor_usd)}</b>`;

const totalExpected = rows.reduce((sum, r) => sum + r.implied_value_usd, 0);
const watchRows = rows.filter((r) => r.watchlist);
const statCells = [
  [String(DATA.protocol_count), 'protocols in snapshot'],
  [String(DATA.tokenised_count), 'already tokenised · comparables'],
  [String(rows.length), 'pre-token protocols ranked'],
  [`${watchRows.length} / ${DATA.watchlist_count}`, 'watchlist covered'],
  [compact(totalExpected), 'total expected airdrop pool · est.'],
];
$('stats').innerHTML = statCells.map(([v, k]) => `<div class="stat"><div class="v">${v}</div><div class="k">${k}</div></div>`).join('');

function barChart(el, items, cls) {
  const max = Math.max(...items.map((i) => i.value));
  el.innerHTML = items.map((i) => `
    <div class="bar-row"><span class="nm">${esc(i.label)}</span>
      <span class="bar-track"><span class="bar-fill ${cls}" style="display:block;width:${Math.max(1.5, (i.value / max) * 100)}%"></span></span>
      <span class="vl">${compact(i.value)}</span></div>`).join('');
}
barChart($('chartTop'), rows.slice(0, 10).map((r) => ({ label: `#${r.rank} ${r.name}`, value: r.implied_value_usd })), '');
barChart($('chartCats'), DATA.categories.slice(0, 8).map((c) => ({ label: c.category, value: c.expected_usd })), 'amber');

// ---------- filters and table ----------

const state = { q: '', chain: '', cat: '', minTvl: 0, watchOnly: false, sort: 'rank', selected: null };

const chainSel = $('chainSel');
[...new Set(rows.flatMap((r) => r.chains))].sort().forEach((c) => {
  const o = document.createElement('option'); o.value = c; o.textContent = c; chainSel.appendChild(o);
});
const catSel = $('catSel');
[...new Set(rows.map((r) => r.category))].sort().forEach((c) => {
  const o = document.createElement('option'); o.value = c; o.textContent = c; catSel.appendChild(o);
});

function visibleRows() {
  let out = rows.filter((r) =>
    (!state.watchOnly || r.watchlist) &&
    r.tvl_usd >= state.minTvl &&
    (state.chain === '' || r.chains.includes(state.chain)) &&
    (state.cat === '' || r.category === state.cat) &&
    (state.q === '' || r.name.toLowerCase().includes(state.q) || r.slug.includes(state.q)));
  const key = {
    rank: (a, b) => a.rank - b.rank,
    tvl: (a, b) => b.tvl_usd - a.tvl_usd,
    change: (a, b) => (b.change_7d ?? -Infinity) - (a.change_7d ?? -Infinity),
    prob: (a, b) => b.launch_probability - a.launch_probability,
    fdv: (a, b) => b.implied_fdv_usd - a.implied_fdv_usd,
  }[state.sort];
  return out.sort(key);
}

function renderTable() {
  const out = visibleRows();
  $('rowCount').textContent = `${out.length} of ${rows.length} protocols`;
  $('tbody').innerHTML = out.map((r) => `
    <tr data-slug="${esc(r.slug)}"${state.selected === r.slug ? ' class="selected"' : ''}>
      <td class="num rank">${r.rank}</td>
      <td><span class="pname">${esc(r.name)}</span><span class="pslug">${esc(r.slug)}</span>${r.watchlist ? '<span class="wl">WATCHLIST</span>' : ''}</td>
      <td>${esc(r.category)}</td>
      <td class="chains">${esc(r.chains.slice(0, 3).join(', '))}${r.chains.length > 3 ? ` +${r.chains.length - 3}` : ''}</td>
      <td class="num">${money(r.tvl_usd)}</td>
      <td class="num ${r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'}">${r.change_7d === null ? '—' : (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%'}</td>
      <td class="num">${compact(r.implied_fdv_usd)}</td>
      <td class="num">${pct(r.launch_probability)}</td>
      <td class="num val">${money(r.implied_value_usd)}</td>
    </tr>`).join('');
  for (const tr of $('tbody').querySelectorAll('tr')) {
    tr.addEventListener('click', () => { location.hash = `#/p/${tr.dataset.slug}`; });
  }
}

// ---------- detail view ----------

function breakdownLine(op, label, note, amount) {
  return `<tr><td class="op">${op}</td><td>${label}<div class="sub">${note}</div></td><td class="amt">${amount}</td></tr>`;
}

function showDetail(slug) {
  const r = bySlug.get(slug);
  const box = $('detail');
  if (!r) { box.hidden = true; state.selected = null; renderTable(); return; }
  state.selected = slug;
  const age = r.age_days === null ? 'listing date not reported' : `${r.age_days.toLocaleString('en-US')} days tracked, still no token recorded`;
  const lines = [
    breakdownLine('', 'TVL', 'from the snapshot, a fact', money(r.tvl_usd)),
    breakdownLine('×', `Peer multiple ${factor(r.multiple)}`, `median market-cap/TVL of ${r.peer_count} tokenised ${esc(r.category)} peers, smoothed toward the all-category median ${factor(DATA.global_multiple)}`, compact(r.tvl_usd * r.multiple)),
    breakdownLine('×', `Momentum ${factor(r.momentum_factor)}`, r.change_7d === null ? '7-day TVL change not reported: neutral' : `7-day TVL change ${r.change_7d >= 0 ? '+' : ''}${r.change_7d.toFixed(1)}%, clamped so one week moves value at most ±25%`, ''),
    breakdownLine('×', `Track record ${factor(r.maturity_factor)}`, age, ''),
    breakdownLine('=', 'Implied FDV', 'what a token issued today would be worth if peers price it the same way — an estimate', money(r.implied_fdv_usd)),
    breakdownLine('×', `Community allocation ${pct(DATA.allocation)}`, 'a stated assumption, the same for every protocol', money(r.airdrop_pool_usd)),
    breakdownLine('×', `Launch probability ${pct(r.launch_probability)}`, `the share of ${esc(r.category)} protocols in the snapshot that already record a token, smoothed`, ''),
  ];
  if (r.structure_factor < 1) {
    lines.push(breakdownLine('×', `Structural factor ${factor(r.structure_factor)}`,
      'shaped like a wrapped, staked, bridged or exchange product of a token that already trades (the watchlist tests, board-wide): its TVL mostly belongs to that token', ''));
  }
  lines.push(`<tr class="total"><td class="op">=</td><td>Expected airdrop value — the board's ranking figure</td><td class="amt">${money(r.implied_value_usd)}</td></tr>`);
  box.innerHTML = `
    <div class="detail-head">
      <div><h2>#${r.rank} · ${esc(r.name)}${r.watchlist ? '<span class="wl">WATCHLIST</span>' : ''}</h2>
      <div class="sub">${esc(r.slug)} · ${esc(r.category)} · ${esc(r.chains.join(', '))}</div></div>
      <button class="close-btn" id="closeDetail" type="button">Close ✕</button>
    </div>
    <div class="metric-grid">
      <div class="metric"><div class="v">${money(r.tvl_usd)}</div><div class="k">TVL (snapshot)</div></div>
      <div class="metric"><div class="v">${r.change_7d === null ? '—' : (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%'}</div><div class="k">TVL change, 7d</div></div>
      <div class="metric"><div class="v">${money(r.implied_fdv_usd)}</div><div class="k">Implied FDV · est.</div></div>
      <div class="metric"><div class="v">${money(r.implied_value_usd)}</div><div class="k">Expected value · est.</div></div>
    </div>
    <h3>How this value is computed</h3>
    <table class="breakdown">${lines.join('')}</table>
    <h3>Farm plan</h3>
    <ol class="steps">${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`;
  box.hidden = false;
  $('closeDetail').addEventListener('click', () => { location.hash = ''; });
  renderTable();
  box.scrollIntoView({ block: 'start' });
}

// ---------- wiring and hash routes ----------

$('q').addEventListener('input', (e) => { state.q = e.target.value.trim().toLowerCase(); renderTable(); });
chainSel.addEventListener('change', (e) => { state.chain = e.target.value; renderTable(); });
catSel.addEventListener('change', (e) => { state.cat = e.target.value; renderTable(); });
$('tvlSel').addEventListener('change', (e) => { state.minTvl = Number(e.target.value); renderTable(); });
$('watchOnly').addEventListener('change', (e) => { state.watchOnly = e.target.checked; renderTable(); });
$('sortSel').addEventListener('change', (e) => { state.sort = e.target.value; renderTable(); });

function route() {
  const hash = location.hash;
  if (hash.startsWith('#/p/')) { showDetail(hash.slice(4)); return; }
  if (hash === '#/watchlist') {
    state.watchOnly = true; $('watchOnly').checked = true;
    $('detail').hidden = true; state.selected = null; renderTable(); return;
  }
  if (hash === '#/method') { $('detail').hidden = true; $('method').scrollIntoView(); return; }
  $('detail').hidden = true; state.selected = null; renderTable();
}
window.addEventListener('hashchange', route);
renderTable();
route();
