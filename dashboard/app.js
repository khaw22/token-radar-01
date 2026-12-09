// Token Launch Radar — the page. Renders window.RADAR (written by main.ts beside this folder) with
// no network, no framework and no fetch: a board, a detail view per protocol, and the model view
// that shows the comparables the values were fitted from and the fit's own diagnostics.

(function () {
  'use strict';
  var R = window.RADAR;
  var app = document.getElementById('app');
  if (!R || !app) return;

  var state = { tab: 'board', query: '', cat: '', chain: '', sort: 'value', wl: false, min: 0 };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(v) {
    if (v == null) return '—';
    var a = Math.abs(v);
    if (a >= 1e9) return '$' + trim(v / 1e9) + 'B';
    if (a >= 1e6) return '$' + trim(v / 1e6) + 'M';
    if (a >= 1e3) return '$' + trim(v / 1e3) + 'K';
    return '$' + Math.round(v);
  }
  function trim(n) {
    var s = n >= 100 ? String(Math.round(n)) : n.toFixed(2).replace(/0$/, '').replace(/\.$/, '');
    return s;
  }
  function pct(v) {
    if (v == null) return '<span class="chains">n/a</span>';
    var cls = v >= 0 ? 'pos' : 'neg';
    return '<span class="' + cls + '">' + (v >= 0 ? '+' : '') + (Math.round(v * 10) / 10) + '%</span>';
  }
  function pp(v) {
    if (v == null) return 'n/a';
    return (v >= 0 ? '+' : '') + (Math.round(v * 10) / 10) + ' pp';
  }
  function ageFmt(days) {
    if (days == null) return 'unknown';
    if (days >= 730) return (Math.round(days / 36.5) / 10) + ' yrs';
    if (days >= 60) return Math.round(days / 30.4) + ' mo';
    return days + ' d';
  }
  function chainsFmt(chains) {
    if (!chains || chains.length === 0) return '—';
    if (chains.length <= 2) return esc(chains.join(', '));
    return esc(chains.slice(0, 2).join(', ')) + ' +' + (chains.length - 2);
  }
  function catStat(cat) {
    var key = cat || 'Uncategorised';
    for (var i = 0; i < R.categories.length; i++) if (R.categories[i].category === key) return R.categories[i];
    return null;
  }

  function header() {
    return (
      '<div class="masthead"><div class="brand"><div class="radar-mark" aria-hidden="true"></div><div>' +
      '<h1>TOKEN LAUNCH <span class="thin">RADAR</span></h1>' +
      '<p class="tagline">Protocols whose token does not exist yet, ranked by what that token would be worth if it launched on today\'s record — and how to farm each one before it does.</p>' +
      '</div></div>' +
      '<div class="meta">snapshot <b>' + esc(R.as_of) + '</b><br>source <b>DefiLlama protocols, sealed</b><br>model <b>' + esc(R.model_version) + '</b></div></div>' +
      '<div class="stats">' +
      stat(String(R.scanned), 'protocols scanned') +
      stat(R.watchlist_size + '<em>/' + R.watchlist_size + '</em>', 'watchlist covered') +
      stat(String(R.board_size), 'pre-token ranked') +
      stat(String(R.comparables), 'live comparables fitted') +
      stat(String(R.screened_out), 'derivative products set aside') +
      '</div>' +
      '<div class="method"><b>How a value is made.</b> The ' + R.comparables + ' protocols whose token already trades are the comparables: in log space their market caps track TVL along one fitted line ' +
      '(<span class="formula">ln mcap = ' + R.fit.intercept.toFixed(2) + ' + ' + R.fit.slope.toFixed(2) + ' · ln TVL</span>), fitted robustly, so the few protocols the market prices on other grounds cannot drag it, ' +
      'then shifted per category by its own median residual. A pre-token protocol is read off that line at its own TVL, then adjusted for its 7-day growth measured against its own category\'s median week, ' +
      'and for how long it has run with no token. The fit\'s typical miss is a factor of ' + Math.exp(R.fit.median_abs_resid).toFixed(1) + ', and ' + Math.round(R.fit.within_band_share * 100) + '% of comparables price inside the band beside each value — ' +
      'the range is that spread, stated, not hidden. Values say what a launch would be worth on this record; they never claim a launch is coming.</div>'
    );
  }
  function stat(n, l) {
    return '<div class="stat"><div class="n">' + n + '</div><div class="l">' + l + '</div></div>';
  }

  function topbar(active) {
    return (
      '<div class="topbar"><div class="brand"><div class="radar-mark" aria-hidden="true"></div>' +
      '<span class="t">TOKEN LAUNCH <span class="thin">RADAR</span></span></div>' +
      tabs(active) +
      '<div class="meta">snapshot <b>' + esc(R.as_of) + '</b> · model <b>' + esc(R.model_version) + '</b></div></div>'
    );
  }

  function tabs(active) {
    return (
      '<nav class="tabs" role="tablist">' +
      '<button role="tab" data-tab="board" aria-selected="' + (active === 'board') + '">The board</button>' +
      '<button role="tab" data-tab="model" aria-selected="' + (active === 'model') + '">Model &amp; comparables</button>' +
      '</nav>'
    );
  }

  function categories() {
    var seen = {};
    R.rows.forEach(function (r) { if (r.category) seen[r.category] = 1; });
    return Object.keys(seen).sort();
  }
  function chains() {
    var seen = {};
    R.rows.forEach(function (r) { r.chains.forEach(function (c) { seen[c] = 1; }); });
    return Object.keys(seen).sort();
  }

  function filtered() {
    var q = state.query.trim().toLowerCase();
    var out = R.rows.filter(function (r) {
      if (state.wl && !r.watchlist) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (state.min && r.implied_value_usd < state.min) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var by = {
      value: function (a, b) { return a.rank - b.rank; },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      growth: function (a, b) { return (b.change_7d || 0) - (a.change_7d || 0); },
      relgrowth: function (a, b) { return (b.growth_vs_category_pp == null ? -1e9 : b.growth_vs_category_pp) - (a.growth_vs_category_pp == null ? -1e9 : a.growth_vs_category_pp); },
      age: function (a, b) { return (b.age_days || 0) - (a.age_days || 0); },
      multiple: function (a, b) { return b.fitted_multiple - a.fitted_multiple; },
    };
    return out.sort(by[state.sort] || by.value);
  }

  function boardView() {
    var rows = filtered();
    var html = header() + tabs('board');
    html += '<div class="controls">' +
      '<input type="search" id="q" placeholder="Search name or slug" value="' + esc(state.query) + '" aria-label="Search">' +
      '<select id="cat" aria-label="Category"><option value="">All categories</option>' +
      categories().map(function (c) { return '<option' + (state.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
      '<select id="chain" aria-label="Chain"><option value="">All chains</option>' +
      chains().map(function (c) { return '<option' + (state.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
      '<select id="min" aria-label="Minimum implied value">' +
      [['0', 'Any value'], ['10000000', 'Implied ≥ $10M'], ['50000000', 'Implied ≥ $50M'], ['100000000', 'Implied ≥ $100M'], ['500000000', 'Implied ≥ $500M'], ['1000000000', 'Implied ≥ $1B']]
        .map(function (o) { return '<option value="' + o[0] + '"' + (String(state.min) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
      '<select id="sort" aria-label="Sort">' +
      [['value', 'Sort: implied value'], ['tvl', 'Sort: TVL'], ['growth', 'Sort: 7d growth'], ['relgrowth', 'Sort: growth vs category'], ['age', 'Sort: age'], ['multiple', 'Sort: fitted multiple']]
        .map(function (o) { return '<option value="' + o[0] + '"' + (state.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
      '<label class="check"><input type="checkbox" id="wl"' + (state.wl ? ' checked' : '') + '> Watchlist only</label>' +
      '<span class="count">' + rows.length + ' of ' + R.board_size + ' ranked</span></div>';
    html += '<table class="board"><thead><tr>' +
      '<th class="l">#</th><th class="l">Protocol</th><th class="l">Chains</th><th>TVL</th><th>7d</th><th>Age</th>' +
      '<th>Implied value</th><th>Multiple</th><th>Conf.</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr data-slug="' + esc(r.slug) + '"' + (r.rank <= 3 ? ' class="top"' : '') + '>' +
        '<td class="l rank">' + r.rank + '</td>' +
        '<td class="l"><span class="pname">' + esc(r.name) + '</span>' + (r.watchlist ? '<span class="chip wl">Watchlist</span>' : '') +
        '<span class="pcat">' + esc(r.category || 'Uncategorised') + '</span></td>' +
        '<td class="l chains">' + chainsFmt(r.chains) + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + ageFmt(r.age_days) + '</td>' +
        '<td><span class="implied">' + money(r.implied_value_usd) + '</span><span class="range">' + money(r.implied_low_usd) + ' – ' + money(r.implied_high_usd) + '</span></td>' +
        '<td class="num">' + r.fitted_multiple.toFixed(2) + '×</td>' +
        '<td><span class="conf ' + r.confidence + '">' + r.confidence + '</span></td></tr>';
    });
    html += '</tbody></table>';
    html += '<p class="note">Every row records no token in the sealed snapshot and is no wrapped, staked or bridged product of one that trades. Click a row for its valuation breakdown and farm plan. Confidence: A = many comparables, tight pricing; B = a fair set; C = thin evidence, wide range.</p>';
    html += footer();
    return html;
  }

  function detailView(r) {
    var fitted = Math.round(r.fitted_multiple * r.tvl_usd);
    var cs = catStat(r.category);
    var comps = cs ? cs.comparables : 0;
    var catMedian = cs ? cs.median_change_7d : null;
    var lo = Math.min(r.implied_low_usd, r.tvl_usd);
    var hi = Math.max(r.implied_high_usd, r.tvl_usd);
    var span = Math.log(hi * 1.15) - Math.log(lo * 0.87);
    function pos(v) { return ((Math.log(v) - Math.log(lo * 0.87)) / span) * 100; }
    var html = topbar('board');
    html += '<div class="detail-head"><button class="back" id="back">← The board</button><h2>' + esc(r.name) + '</h2>' +
      (r.watchlist ? '<span class="chip wl">Watchlist</span>' : '<span class="chip early">Early — below the floor</span>') +
      '<span class="big">' + money(r.implied_value_usd) + '</span><span class="range" style="display:inline">implied launch value, rank #' + r.rank + ' of ' + R.board_size + '</span></div>';
    var changeTxt = r.change_7d == null ? 'n/a' : (r.change_7d >= 0 ? '+' : '') + (Math.round(r.change_7d * 10) / 10) + '%';
    var relTxt = r.growth_vs_category_pp == null ? 'n/a' : pp(r.growth_vs_category_pp) + ' vs category';
    var chainsTxt = r.chains.length === 0 ? '—' : r.chains.length <= 3 ? r.chains.join(', ') : r.chains.slice(0, 3).join(', ') + ' +' + (r.chains.length - 3) + ' more';
    html += '<div class="facts">' +
      fact('TVL', money(r.tvl_usd)) + fact('7d change', changeTxt) +
      fact('Growth vs category', relTxt) +
      fact('Age with no token', ageFmt(r.age_days)) +
      fact('Category', r.category || 'Uncategorised') + fact('Chains', chainsTxt) +
      fact('Fitted multiple', r.fitted_multiple.toFixed(3) + '× TVL') + fact('Confidence', r.confidence) +
      '</div>';
    var growthRow;
    if (r.change_7d == null) {
      growthRow = '<tr><td>Growth adjustment — no 7-day change on its record, counted as its category\'s typical week (neutral)</td><td class="v">× ' + r.growth_multiplier.toFixed(3) + '</td></tr>';
    } else {
      growthRow = '<tr><td>Growth adjustment — its week of ' + (Math.round(r.change_7d * 10) / 10) + '% against its category\'s median week of ' +
        (catMedian == null ? 'n/a' : (Math.round(catMedian * 10) / 10) + '%') + ' (' + pp(r.growth_vs_category_pp) + '), weighted and clamped</td><td class="v">× ' + r.growth_multiplier.toFixed(3) + '</td></tr>';
    }
    html += '<section class="panel"><h3>How this value is made</h3>' +
      '<table class="breakdown">' +
      '<tr><td>Peer fit at its TVL (' + r.fitted_multiple.toFixed(3) + '× the TVL of ' + money(r.tvl_usd) + ', its category shifted by the median residual of ' + comps + ' traded ' + esc(r.category || '') + ' comparable' + (comps === 1 ? '' : 's') + ')</td><td class="v">' + money(fitted) + '</td></tr>' +
      growthRow +
      '<tr><td>Maturity adjustment — ' + ageFmt(r.age_days) + ' running with no token recorded</td><td class="v">× ' + r.maturity_multiplier.toFixed(3) + '</td></tr>' +
      '<tr class="total"><td>Implied launch value</td><td class="v">' + money(r.implied_value_usd) + '</td></tr></table>' +
      '<div class="bar-wrap"><div class="bar"><div class="span" style="left:' + pos(r.implied_low_usd) + '%;width:' + Math.max(1.5, pos(r.implied_high_usd) - pos(r.implied_low_usd)) + '%"></div>' +
      '<div class="mark tvl" style="left:' + pos(r.tvl_usd) + '%"></div><div class="mark" style="left:' + pos(r.implied_value_usd) + '%"></div></div>' +
      '<div class="bar-labels"><span>low ' + money(r.implied_low_usd) + '</span><span>amber tick: its TVL · green tick: the implied value</span><span>high ' + money(r.implied_high_usd) + '</span></div></div>' +
      '<p>The band is the interquartile spread of the comparables\' own pricing residuals: half of traded peers like it sit inside a band this wide around the line. It is a measure of how much the market disagrees about protocols like this one, stated instead of hidden.</p></section>';
    html += '<section class="panel"><h3>Farm plan — what to do before any launch</h3><ol class="plan">';
    r.farm_plan.forEach(function (s) {
      html += '<li>' + esc(s.text) + '<span class="ct"><b>Cost:</b> ' + esc(s.cost) + ' &nbsp;·&nbsp; <b>Time:</b> ' + esc(s.time) + '</span></li>';
    });
    html += '</ol><p class="note">A plan is a record of real use, sized so a small wallet can run several at once. It never asks for a payment to claim anything: a launch that charges a claim fee is not this protocol.</p></section>';
    html += footer();
    return html;
  }
  function fact(l, v) { return '<div class="fact"><div class="l">' + esc(l) + '</div><div class="v">' + esc(v) + '</div></div>'; }

  function modelView() {
    var html = topbar('model');
    html += '<section class="panel"><h3>The model, stated whole</h3>' +
      '<p><b>Subjects.</b> A protocol is ranked when its record carries no token (no CoinGecko id, no symbol) and it is not a wrapped, staked or bridged product of a token that trades — the watchlist\'s own screen, applied to all ' + R.scanned + ' protocols in the snapshot, above and below the $' + (R.floor_usd / 1e6) + 'M floor. ' + R.screened_out + ' pre-token records were set aside as derivative products. Of the protocols that do carry a token, ' + R.comparables + ' also carry a recorded market capitalisation; those are the comparables the line is fitted on, and the largest ' + R.comps.length + ' anchor the table below.</p>' +
      '<p><b>Fit.</b> Over the comparables, ln(market cap) against ln(TVL) fits a line of slope <b>' + R.fit.slope.toFixed(2) + '</b>: a protocol with ten times a peer\'s TVL carries about <b>' + Math.pow(10, R.fit.slope).toFixed(1) + '×</b> its market value, not ten times — size is discounted, as the market discounts it. The line is fitted robustly (Huber reweighting): a comparable priced far from the line — a bridge or an exchange token the market values on other grounds — pulls it less the further out it sits, where a plain least-squares fit lets a handful of outliers drag it. Each category then shifts the line by its median residual, shrunk toward zero for thin categories.</p>' +
      '<p><b>Fit quality, on the record.</b> The residual spread is <b>' + R.fit.sigma.toFixed(2) + '</b> in log space and the typical comparable is priced a factor of <b>' + Math.exp(R.fit.median_abs_resid).toFixed(1) + '</b> from the line; <b>' + Math.round(R.fit.within_band_share * 100) + '%</b> of comparables land inside the band drawn beside each value. The market prices like-for-like protocols far apart, so honest ranges here are wide — the band says how wide, per category, instead of hiding it.</p>' +
      '<p><b>Adjustments.</b> Growth: the 7-day TVL change measured against the subject\'s own category median week — outgrowing your peers is the signal, merely growing is not — weighted so a strong relative week moves the fitted value by at most +35% and a weak one by at most −35%; a protocol with no reported change counts as its category\'s typical week. Maturity: a protocol that has run longer with no token earns up to +20% over a new one, because a launch after years of record is a different event from a launch after a month. Nothing else enters: no names, no narratives, no hand-set scores.</p>' +
      '<p><b>Limits, said plainly.</b> The snapshot is one day\'s record (' + esc(R.as_of) + '). A protocol may hold a token its record does not carry, and a value here is what a token would be worth if it launched on this record — never a forecast that one will, or when.</p></section>';
    html += '<div class="two-col"><section><h3 style="margin:4px 0 9px">Categories: comparables against subjects</h3><table class="plain"><thead><tr><th class="l">Category</th><th>Comps</th><th>Median mcap/TVL</th><th>Median 7d</th><th>Shift</th><th>Subjects</th></tr></thead><tbody>';
    R.categories.forEach(function (c) {
      html += '<tr><td class="l">' + esc(c.category) + '</td><td class="num">' + c.comparables + '</td><td class="num">' + (c.comparables ? c.median_multiple.toFixed(2) + '×' : '—') + '</td><td class="num">' + (c.median_change_7d == null ? '—' : (Math.round(c.median_change_7d * 10) / 10) + '%') + '</td><td class="num">' + (c.offset >= 0 ? '+' : '') + c.offset.toFixed(2) + '</td><td class="num">' + c.subjects + '</td></tr>';
    });
    html += '</tbody></table></section>';
    html += '<section><h3 style="margin:4px 0 9px">The largest comparables — the market\'s own figures</h3><table class="plain"><thead><tr><th class="l">Protocol</th><th>TVL</th><th>Market cap</th><th>mcap/TVL</th></tr></thead><tbody>';
    R.comps.forEach(function (c) {
      html += '<tr><td class="l">' + esc(c.name) + ' <span class="pcat">' + esc(c.category || '') + '</span></td><td class="num">' + money(c.tvl_usd) + '</td><td class="num">' + money(c.mcap_usd) + '</td><td class="num">' + c.multiple.toFixed(2) + '×</td></tr>';
    });
    html += '</tbody></table></section></div>';
    html += footer();
    return html;
  }

  function footer() {
    return '<footer>Token Launch Radar · model ' + esc(R.model_version) + ' · data: ' + esc(R.source) + ' · Every figure on this page is computed from that sealed snapshot by the entry\'s own program; the page runs with no network.</footer>';
  }

  function render() {
    var hash = location.hash || '';
    var html;
    if (hash.indexOf('#p/') === 0) {
      var slug = decodeURIComponent(hash.slice(3));
      var row = null;
      R.rows.forEach(function (r) { if (r.slug === slug) row = r; });
      html = row ? detailView(row) : boardView();
    } else if (hash === '#model') {
      html = modelView();
    } else {
      if (hash.indexOf('#board?') === 0) {
        var params = new URLSearchParams(hash.slice(7));
        if (params.get('cat')) state.cat = params.get('cat');
        if (params.get('chain')) state.chain = params.get('chain');
        if (params.get('q')) state.query = params.get('q');
        if (params.get('min')) state.min = Number(params.get('min'));
        if (params.get('sort')) state.sort = params.get('sort');
        if (params.get('wl') === '1') state.wl = true;
      }
      html = boardView();
    }
    app.innerHTML = html;
    app.setAttribute('aria-busy', 'false');
    wire();
    window.scrollTo(0, 0);
  }

  function wire() {
    var tabs = app.querySelectorAll('.tabs button');
    tabs.forEach(function (b) {
      b.addEventListener('click', function () {
        location.hash = b.getAttribute('data-tab') === 'model' ? '#model' : '#board';
      });
    });
    var back = document.getElementById('back');
    if (back) back.addEventListener('click', function () { location.hash = '#board'; });
    app.querySelectorAll('tr[data-slug]').forEach(function (tr) {
      tr.addEventListener('click', function () { location.hash = '#p/' + encodeURIComponent(tr.getAttribute('data-slug')); });
    });
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.query = q.value; refreshTable(); });
    [['cat', 'cat'], ['chain', 'chain'], ['sort', 'sort']].forEach(function (pair) {
      var el = document.getElementById(pair[0]);
      if (el) el.addEventListener('change', function () { state[pair[1]] = el.value; refreshTable(); });
    });
    var min = document.getElementById('min');
    if (min) min.addEventListener('change', function () { state.min = Number(min.value); refreshTable(); });
    var wl = document.getElementById('wl');
    if (wl) wl.addEventListener('change', function () { state.wl = wl.checked; refreshTable(); });
  }

  // Re-render only the board table and count, so typing in the search box keeps its focus.
  function refreshTable() {
    var fresh = document.createElement('div');
    fresh.innerHTML = boardView();
    var oldTable = app.querySelector('table.board');
    var newTable = fresh.querySelector('table.board');
    if (oldTable && newTable) oldTable.replaceWith(newTable);
    var oldCount = app.querySelector('.count');
    var newCount = fresh.querySelector('.count');
    if (oldCount && newCount) oldCount.textContent = newCount.textContent;
    app.querySelectorAll('tr[data-slug]').forEach(function (tr) {
      tr.addEventListener('click', function () { location.hash = '#p/' + encodeURIComponent(tr.getAttribute('data-slug')); });
    });
  }

  window.addEventListener('hashchange', render);
  render();
})();
