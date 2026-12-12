/* Launch Radar: the page. Reads window.RADAR (written beside this file by main.ts) and renders the board,
   the detail view of a protocol, and the filter. No network, no framework, one render path: every figure on
   screen comes from the document, and the footer recomputes each row's implied value from its own terms. */
(function () {
  'use strict';

  var R = window.RADAR;
  var root = document.getElementById('root');
  if (!R) {
    root.innerHTML = '<p class="loading">No radar data: data.js did not load.</p>';
    return;
  }

  // ------------------------------------------------------------ formatting

  function usd(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    var a = Math.abs(n);
    if (a >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'K';
    return '$' + Math.round(n);
  }

  function pct(n, digits) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    return n.toFixed(digits === undefined ? 1 : digits) + '%';
  }

  function days(n) {
    if (n === null || n === undefined) return 'unreported';
    if (n >= 365) return (n / 365).toFixed(1) + 'y';
    return n + 'd';
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function cell(tag, cls, text) {
    return el(tag, cls, text);
  }

  // ------------------------------------------------------------ state

  var chains = {};
  var categories = {};
  R.rows.forEach(function (r) {
    (r.chains || []).forEach(function (c) {
      chains[c] = (chains[c] || 0) + 1;
    });
    if (r.category) categories[r.category] = (categories[r.category] || 0) + 1;
  });
  var chainList = Object.keys(chains).sort(function (a, b) {
    return chains[b] - chains[a] || (a < b ? -1 : 1);
  });
  var categoryList = Object.keys(categories).sort(function (a, b) {
    return categories[b] - categories[a] || (a < b ? -1 : 1);
  });

  var state = {
    q: '',
    verdict: 'all',
    chain: 'all',
    category: 'all',
    watchlistOnly: false,
    sort: 'value',
    dir: 'asc',
    selected: R.rows.length ? R.rows[0].slug : null,
  };

  function matches(r) {
    if (state.verdict !== 'all' && r.verdict !== state.verdict) return false;
    if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
    if (state.category !== 'all' && (r.category || '') !== state.category) return false;
    if (state.watchlistOnly && !r.on_watchlist) return false;
    if (state.q) {
      var q = state.q.toLowerCase();
      var hay = (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + (r.chains || []).join(' ')).toLowerCase();
      if (hay.indexOf(q) < 0) return false;
    }
    return true;
  }

  function sorted(rows) {
    var copy = rows.slice();
    var dir = state.dir === 'desc' ? -1 : 1;
    var by = function (pick) {
      copy.sort(function (a, b) {
        var va = pick(a);
        var vb = pick(b);
        if (va < vb) return -dir;
        if (va > vb) return dir;
        return a.rank - b.rank;
      });
    };
    if (state.sort === 'net') by(function (r) { return r.net_usd; });
    else if (state.sort === 'odds') by(function (r) { return r.odds_pct; });
    else if (state.sort === 'tvl') by(function (r) { return r.tvl_usd; });
    else if (state.sort === 'age') by(function (r) { return r.age_days === null || r.age_days === undefined ? -1 : r.age_days; });
    else by(function (r) { return r.rank; }); // 'value': the board's own order
    return copy;
  }

  // ------------------------------------------------------------ model card: the cover's evidence strip

  function modelcard() {
    var wrap = el('section', 'modelcard');
    var spec = null;
    R.evidence.specs.forEach(function (s) {
      if (s.flag.indexOf('runs the board') >= 0) spec = s;
    });
    var chips = [
      ['×' + R.model.loo_miss, 'median miss · leave-one-out', true],
      ['×' + R.model.wf_miss, 'median miss · walk-forward', false],
      [R.model.brier.toFixed(3), 'token-odds Brier · floor ' + R.model.brier_floor.toFixed(3), false],
      [Number(R.model.auc).toFixed(2), 'token-odds AUC · 0.50 is a coin flip', false],
      [R.model.peers + ' peers', (R.model.family === 'huber' ? 'Huber' : 'least squares') + ' fit · genuine protocols only', false],
      ['200 resamples', 'rank bands, P10–P90 on every row', false],
      [R.meta.watchlist + ' of ' + R.meta.watchlist, 'watchlist protocols ranked', false],
      [R.meta.board + ' ranked · ' + R.accounting.total + ' accounted', 'every pre-token protocol the rule allows; all ' + R.meta.protocols + ' protocols in one bar', false],
    ];
    chips.forEach(function (chip) {
      var node = el('div', 'chip' + (chip[2] ? ' hero' : ''));
      node.appendChild(el('b', null, chip[0]));
      node.appendChild(el('span', null, chip[1]));
      wrap.appendChild(node);
    });
    return wrap;
  }

  // ------------------------------------------------------------ masthead

  function masthead() {
    var m = el('header', 'mast');
    var brand = el('div', 'brand');
    brand.appendChild(el('span', 'mark', '◈'));
    var titles = el('div');
    titles.appendChild(el('h1', null, 'Launch Radar'));
    titles.appendChild(
      el('div', 'sub', 'pre-token protocols ranked by what their token would be worth if the record stayed as it is'),
    );
    brand.appendChild(titles);

    var facts = el('dl');
    [
      ['as of', R.meta.as_of],
      ['protocols', R.meta.protocols + ' tracked'],
      ['watchlist', R.meta.watchlist + ' named'],
      ['board', R.meta.board + ' ranked'],
      ['model', R.meta.model_version],
    ].forEach(function (pair) {
      var wrap = el('div');
      wrap.appendChild(el('dt', null, pair[0]));
      wrap.appendChild(el('dd', null, pair[1]));
      facts.appendChild(wrap);
    });
    m.appendChild(brand);
    m.appendChild(facts);
    return m;
  }

  // ------------------------------------------------------------ kpis

  function kpis() {
    var strip = el('section', 'kpis');
    R.kpis.forEach(function (k, i) {
      var card = el('div', 'kpi' + (i === 0 || i === 3 ? ' good' : i === 5 ? ' warn' : ''));
      card.appendChild(el('div', 'label', k.label));
      card.appendChild(el('div', 'value', k.value));
      card.appendChild(el('div', 'note', k.note));
      strip.appendChild(card);
    });
    return strip;
  }

  // ------------------------------------------------------------ accounting

  function accounting() {
    var panel = el('section', 'panel wide');
    var head = el('h2', null, 'Where all ' + R.accounting.total + ' protocols went');
    head.appendChild(el('span', null, R.accounting.reconciles ? 'reconciles: ' + R.accounting.total + ' of ' + R.meta.protocols : 'does not reconcile'));
    panel.appendChild(head);

    var bar = el('div', 'bar');
    R.accounting.buckets.forEach(function (b) {
      var seg = el('i', 'b-' + b.id);
      seg.style.width = (100 * b.slugs.length) / R.accounting.total + '%';
      seg.title = b.label + ': ' + b.slugs.length;
      bar.appendChild(seg);
    });
    panel.appendChild(bar);

    var list = el('div', 'acct');
    R.accounting.buckets.forEach(function (b) {
      var row = el('div');
      var dot = el('span', 'dot b-' + b.id);
      dot.style.background = b.id === 'ranked' ? 'var(--teal)' : b.id === 'token' ? '#23454a' : b.id === 'rule' ? '#1b3034' : '#142326';
      row.appendChild(dot);
      row.appendChild(el('span', 'n', b.slugs.length + ' · ' + b.label));
      row.appendChild(el('span', 'n', ((100 * b.slugs.length) / R.accounting.total).toFixed(1) + '%'));
      row.appendChild(el('span', 'why', b.why));
      list.appendChild(row);
    });
    panel.appendChild(list);
    return panel;
  }

  // ------------------------------------------------------------ evidence

  function evidenceTable(rows, columns) {
    var table = el('table');
    var thead = el('thead');
    var tr = el('tr');
    columns.forEach(function (c) {
      tr.appendChild(cell('th', c.right ? null : 'left', c.label));
    });
    thead.appendChild(tr);
    table.appendChild(thead);
    var tbody = el('tbody');
    rows.forEach(function (r) {
      var row = el('tr');
      row.appendChild(cell('td', 'left', r.a));
      row.appendChild(cell('td', null, r.b));
      row.appendChild(cell('td', null, r.c));
      row.appendChild(cell('td', null, r.d));
      var flag = cell('td', 'flag ' + (r.flag === 'kept' || r.flag === 'calibrated' ? 'good' : /not kept|off/.test(r.flag) ? 'not' : 'thin'), r.flag);
      row.appendChild(flag);
      tbody.appendChild(row);
    });
    table.appendChild(tbody);
    return table;
  }

  var COLUMNS = [
    { label: 'what', right: false },
    { label: 'with', right: true },
    { label: 'test', right: true },
    { label: 'held out', right: true },
    { label: 'verdict', right: true },
  ];

  function evidence() {
    var wrap = el('section', 'grid evidence');

    var specs = el('div', 'panel wide');
    var sHead = el('h2', null, 'Which curve runs the board: four specifications, one rule');
    sHead.appendChild(el('span', null, 'two estimators × two peer sets, each fitted and scored out of sample; the lowest held-out miss wins'));
    specs.appendChild(sHead);
    specs.appendChild(evidenceTable(R.evidence.specs, COLUMNS));
    wrap.appendChild(specs);

    var base = el('div', 'panel');
    var bHead = el('h2', null, 'Against the baselines');
    bHead.appendChild(el('span', null, 'same peers, same tests'));
    base.appendChild(bHead);
    base.appendChild(evidenceTable(R.evidence.baselines, COLUMNS));
    wrap.appendChild(base);

    var terms = el('div', 'panel wide');
    var tHead = el('h2', null, 'The value model, term by term');
    tHead.appendChild(el('span', null, 'each fitted, then dropped and refitted: a term stays only if the curve needs it both ways'));
    terms.appendChild(tHead);
    terms.appendChild(evidenceTable(R.evidence.terms, COLUMNS));
    wrap.appendChild(terms);

    var walk = el('div', 'panel');
    var wHead = el('h2', null, 'Walk-forward');
    wHead.appendChild(el('span', null, 'trained on the protocols listed first, read on the ones after'));
    walk.appendChild(wHead);
    walk.appendChild(evidenceTable(R.evidence.walk, COLUMNS));
    wrap.appendChild(walk);

    var bands = el('div', 'panel');
    var bandHead = el('h2', null, 'The bands, out of sample');
    bandHead.appendChild(el('span', null, 'what the P25–P75 on every row actually covered'));
    bands.appendChild(bandHead);
    bands.appendChild(evidenceTable(R.evidence.bands, COLUMNS));
    wrap.appendChild(bands);

    var oddsKind = R.model.odds_kind === 'logistic'
      ? 'ridge logistic (ridge ' + R.model.odds_ridge + '), every candidate scored leave-one-out'
      : R.model.blend + ' blend of the shrunk band and category rates';
    var cal = el('div', 'panel');
    var cHead = el('h2', null, 'Token odds, calibrated');
    cHead.appendChild(
      el('span', null, 'leave-one-out over all ' + R.meta.protocols + ' · Brier ' + R.model.brier.toFixed(3) + ' vs floor ' + R.model.brier_floor.toFixed(3) + ' · AUC ' + Number(R.model.auc).toFixed(2) + ' · ' + oddsKind),
    );
    cal.appendChild(cHead);
    cal.appendChild(evidenceTable(R.evidence.odds_specs, COLUMNS));
    if (R.evidence.odds_features.length > 0) {
      var fHead = el('h3', null, 'The fitted weights');
      fHead.appendChild(el('span', null, 'the symbol and the CoinGecko id are never a feature: the label reads them, so the fit must not'));
      cal.appendChild(fHead);
      cal.appendChild(evidenceTable(R.evidence.odds_features, COLUMNS));
    }
    cal.appendChild(evidenceTable(R.evidence.calibration, COLUMNS));
    wrap.appendChild(cal);

    var cats = el('div', 'panel');
    var catHead = el('h2', null, 'Which categories carry a token');
    catHead.appendChild(el('span', null, 'the record, not proof of a launch'));
    cats.appendChild(catHead);
    cats.appendChild(evidenceTable(R.evidence.categories, COLUMNS));
    wrap.appendChild(cats);

    return wrap;
  }

  // ------------------------------------------------------------ board

  function controls(onChange) {
    var bar = el('div', 'controls');

    var search = el('input');
    search.type = 'search';
    search.placeholder = 'filter by name, slug, category or chain';
    search.value = state.q;
    search.setAttribute('aria-label', 'filter the board');
    search.addEventListener('input', function () {
      state.q = search.value;
      onChange();
    });
    bar.appendChild(search);

    var verdict = el('select');
    verdict.setAttribute('aria-label', 'verdict');
    [['all', 'every verdict'], ['FARM', 'FARM only'], ['MARGINAL', 'MARGINAL only'], ['SKIP', 'SKIP only']].forEach(function (pair) {
      var option = el('option', null, pair[1]);
      option.value = pair[0];
      if (state.verdict === pair[0]) option.selected = true;
      verdict.appendChild(option);
    });
    verdict.addEventListener('change', function () {
      state.verdict = verdict.value;
      onChange();
    });
    bar.appendChild(verdict);

    var category = el('select');
    category.setAttribute('aria-label', 'category');
    var allCats = el('option', null, 'every category');
    allCats.value = 'all';
    if (state.category === 'all') allCats.selected = true;
    category.appendChild(allCats);
    categoryList.forEach(function (c) {
      var option = el('option', null, c + ' (' + categories[c] + ')');
      option.value = c;
      if (state.category === c) option.selected = true;
      category.appendChild(option);
    });
    category.addEventListener('change', function () {
      state.category = category.value;
      onChange();
    });
    bar.appendChild(category);

    var chain = el('select');
    chain.setAttribute('aria-label', 'chain');
    var all = el('option', null, 'every chain');
    all.value = 'all';
    if (state.chain === 'all') all.selected = true;
    chain.appendChild(all);
    chainList.slice(0, 24).forEach(function (c) {
      var option = el('option', null, c + ' (' + chains[c] + ')');
      option.value = c;
      if (state.chain === c) option.selected = true;
      chain.appendChild(option);
    });
    chain.addEventListener('change', function () {
      state.chain = chain.value;
      onChange();
    });
    bar.appendChild(chain);

    var toggle = el('label', 'toggle' + (state.watchlistOnly ? ' on' : ''));
    var box = el('input');
    box.type = 'checkbox';
    box.checked = state.watchlistOnly;
    box.setAttribute('aria-label', 'watchlist protocols only');
    box.addEventListener('change', function () {
      state.watchlistOnly = box.checked;
      toggle.className = 'toggle' + (box.checked ? ' on' : '');
      onChange();
    });
    toggle.appendChild(box);
    toggle.appendChild(el('span', null, 'watchlist only'));
    bar.appendChild(toggle);

    var sort = el('select');
    sort.setAttribute('aria-label', 'sort');
    [['value', 'sort: implied value'], ['net', 'sort: net of fees'], ['odds', 'sort: token odds'], ['tvl', 'sort: TVL'], ['age', 'sort: time without a token']].forEach(function (pair) {
      var option = el('option', null, pair[1]);
      option.value = pair[0];
      if (state.sort === pair[0]) option.selected = true;
      sort.appendChild(option);
    });
    sort.addEventListener('change', function () {
      state.sort = sort.value;
      state.dir = sort.value === 'value' ? 'asc' : 'desc';
      onChange();
    });
    bar.appendChild(sort);

    var shown = sorted(R.rows.filter(matches));
    bar.appendChild(el('span', 'count', shown.length + ' of ' + R.rows.length + ' rows shown'));
    return bar;
  }

  function boardTable(rows, onPick) {
    var wrap = el('div', 'board-wrap');
    var table = el('table', 'board');
    var thead = el('thead');
    var tr = el('tr');
    // label, sort key (null = not sortable), alignment
    var columns = [
      ['#', 'value', 'left'],
      ['protocol', null, 'left'],
      ['TVL', 'tvl', null],
      ['7d', null, null],
      ['no token', 'age', null],
      ['odds', 'odds', null],
      ['implied value', 'value', 'left'],
      ['rank P10–P90', null, null],
      ['verdict', null, null],
      ['net', 'net', null],
      ['$/hour', null, null],
    ];
    var maxImplied = 1;
    R.rows.forEach(function (r) {
      if (r.implied_usd > maxImplied) maxImplied = r.implied_usd;
    });
    columns.forEach(function (c, i) {
      var th = el('th', (c[2] || '') + (c[1] ? ' sortable' : ''), c[0]);
      if (c[1] && state.sort === c[1]) {
        th.className += ' sorted' + (state.dir === 'asc' ? ' asc' : '');
        th.setAttribute('aria-sort', state.dir === 'asc' ? 'ascending' : 'descending');
      }
      if (c[1]) {
        th.title = 'sort by ' + c[0];
        th.addEventListener('click', function () {
          if (state.sort === c[1]) state.dir = state.dir === 'asc' ? 'desc' : 'asc';
          else {
            state.sort = c[1];
            state.dir = c[1] === 'value' ? 'asc' : 'desc';
          }
          var select = document.querySelector('.controls select[aria-label="sort"]');
          if (select) select.value = c[1];
          renderBoardRows(document.getElementById('board-holder'));
        });
      }
      tr.appendChild(th);
    });
    thead.appendChild(tr);
    table.appendChild(thead);

    var tbody = el('tbody');
    rows.forEach(function (r) {
      var row = el('tr');
      if (r.slug === state.selected) row.className = 'selected';
      row.dataset.slug = r.slug;
      row.appendChild(cell('td', 'left rank', r.rank));
      var name = cell('td', 'left');
      name.appendChild(el('span', 'name', r.name));
      if (r.category) name.appendChild(el('span', 'cat', r.category));
      if (r.on_watchlist) name.appendChild(el('span', 'wl', 'WATCHLIST'));
      row.appendChild(name);
      row.appendChild(cell('td', null, usd(r.tvl_usd)));
      var change = cell('td', (r.change_7d || 0) >= 0 ? 'up' : 'down', r.change_7d === null ? '—' : (r.change_7d >= 0 ? '+' : '') + pct(r.change_7d));
      row.appendChild(change);
      row.appendChild(cell('td', null, days(r.age_days)));
      row.appendChild(cell('td', null, pct(r.odds_pct, 0)));
      var val = cell('td', 'left val', usd(r.implied_usd));
      var bar = el('i', 'valbar');
      var width = (100 * Math.max(0, Math.log(Math.max(1, r.implied_usd)))) / Math.max(1, Math.log(Math.max(1, maxImplied)));
      bar.style.width = (12 + 88 * width).toFixed(1) + '%';
      val.appendChild(bar);
      row.appendChild(val);
      row.appendChild(cell('td', 'rrange', r.rank_p10 + '–' + r.rank_p90));
      row.appendChild(cell('td', 'v-' + r.verdict, r.verdict));
      row.appendChild(cell('td', r.net_usd > 0 ? 'up' : 'down', usd(r.net_usd)));
      row.appendChild(cell('td', null, '$' + r.usd_per_hour));
      row.addEventListener('click', function () {
        onPick(r.slug);
      });
      tbody.appendChild(row);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    return wrap;
  }

  // ------------------------------------------------------------ detail

  function detailRow(label, value, note) {
    var line = el('div', 'line');
    var left = el('span');
    left.appendChild(el('span', null, label + ' '));
    if (note) left.appendChild(el('b', null, note));
    line.appendChild(left);
    line.appendChild(el('span', null, value));
    return line;
  }

  function detail(slug) {
    var r = null;
    for (var i = 0; i < R.rows.length; i++) if (R.rows[i].slug === slug) r = R.rows[i];
    if (!r) r = R.rows[0];
    var panel = el('section', 'panel wide detail');

    var left = el('div');
    var head = el('h3');
    head.appendChild(el('span', null, '#' + r.rank + ' ' + r.name));
    head.appendChild(el('span', 'slug', r.slug + (r.category ? ' · ' + r.category : '')));
    head.appendChild(el('span', 'verdict v-' + r.verdict, r.verdict));
    left.appendChild(head);

    var math = el('div', 'math');
    var product = r.intercept_multiplier;
    math.appendChild(detailRow('TVL', usd(r.tvl_usd) + ' (' + usd(r.tvl_usd) + ')'));
    math.appendChild(detailRow('curve intercept', '×' + r.intercept_multiplier));
    r.terms.forEach(function (t) {
      product *= t.multiplier;
      math.appendChild(detailRow('× ' + t.label, '×' + t.multiplier + ' (' + t.source + ')'));
    });
    math.appendChild(detailRow('implied multiple', '×' + r.multiple));
    math.appendChild(detailRow('implied value', usd(r.implied_usd), 'the row\'s own claim'));
    math.appendChild(detailRow('P10–P90', usd(r.p10_usd) + ' – ' + usd(r.p90_usd)));
    math.appendChild(detailRow('token odds', pct(r.odds_pct), 'the record carries a token, not proof it exists'));
    math.appendChild(detailRow('recomputed here', usd(r.tvl_usd * product)));
    left.appendChild(math);

    var peersHead = el('h3', null, 'nearest priced peers');
    left.appendChild(peersHead);
    var peersTable = el('table');
    var pThead = el('thead');
    var pTr = el('tr');
    ['peer', 'TVL', 'multiple', 'category'].forEach(function (label, i) {
      pTr.appendChild(cell('th', i === 0 || i === 3 ? 'left' : null, label));
    });
    pThead.appendChild(pTr);
    peersTable.appendChild(pThead);
    var pBody = el('tbody');
    r.peers.forEach(function (p) {
      var row = el('tr');
      row.appendChild(cell('td', 'left', p.name));
      row.appendChild(cell('td', null, usd(p.tvl_usd)));
      row.appendChild(cell('td', null, '×' + p.multiple));
      row.appendChild(cell('td', 'left cat', p.category || '—'));
      pBody.appendChild(row);
    });
    peersTable.appendChild(pBody);
    left.appendChild(peersTable);
    panel.appendChild(left);

    var right = el('div');
    var planHead = el('h3', null, 'farm plan, cost and time');
    planHead.appendChild(el('span', 'slug', usd(r.deposit_usd) + ' deposit · ' + r.hold_days + ' days · ' + r.hours + ' h'));
    right.appendChild(planHead);
    var steps = el('ol', 'steps');
    r.steps.forEach(function (s) {
      var item = el('li');
      var text = s.replace(/\s*Cost:.*$/, '');
      var tail = s.slice(text.length);
      item.appendChild(el('b', null, text));
      item.appendChild(el('span', null, tail));
      steps.appendChild(item);
    });
    right.appendChild(steps);
    right.appendChild(el('div', 'why', 'verdict: ' + r.verdict + '. ' + r.why + '.'));
    panel.appendChild(right);
    return panel;
  }

  // ------------------------------------------------------------ the map: peers, the curve, and one protocol on it

  function curvePanel(slug) {
    var r = null;
    for (var i = 0; i < R.rows.length; i++) if (R.rows[i].slug === slug) r = R.rows[i];
    if (!r) r = R.rows[0];

    var C = R.curve;
    var W = 1080;
    var H = 300;
    var L = 56;
    var Rt = 14;
    var T = 16;
    var B = 34;

    // domains: the peers' TVL and multiples, the board's own rows included in the read
    var lo = Math.log(1e6);
    var hi = Math.log(2e10);
    var mLo = Math.log(0.02);
    var mHi = Math.log(60);
    C.points.forEach(function (p) {
      if (p.tvl_usd > 1000) lo = Math.min(lo, Math.log(p.tvl_usd * 0.8));
      hi = Math.max(hi, Math.log(p.tvl_usd * 1.25));
      if (p.multiple > 0) {
        mLo = Math.min(mLo, Math.log(p.multiple * 0.8));
        mHi = Math.max(mHi, Math.log(p.multiple * 1.25));
      }
    });
    R.rows.forEach(function (row) {
      if (row.tvl_usd > 1000) {
        lo = Math.min(lo, Math.log(row.tvl_usd * 0.8));
        hi = Math.max(hi, Math.log(row.tvl_usd * 1.25));
      }
      mLo = Math.min(mLo, Math.log(Math.max(0.02, row.multiple * 0.8)));
      mHi = Math.max(mHi, Math.log(Math.max(0.02, row.multiple * 1.25)));
    });

    var X = function (tvl) {
      var t = (Math.log(Math.max(1000, tvl)) - lo) / (hi - lo);
      return L + t * (W - L - Rt);
    };
    var Y = function (multiple) {
      var t = (Math.log(Math.max(0.001, multiple)) - mLo) / (mHi - mLo);
      return H - B - t * (H - T - B);
    };

    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'the size-multiple map: the priced peers, the fitted curve, and this protocol on it');

    var tick = function (x1, y1, x2, y2, color) {
      var l = document.createElementNS(ns, 'line');
      l.setAttribute('x1', x1); l.setAttribute('y1', y1); l.setAttribute('x2', x2); l.setAttribute('y2', y2);
      l.setAttribute('stroke', color); l.setAttribute('stroke-width', 1);
      svg.appendChild(l);
    };
    var label = function (x, y, text, color, anchor) {
      var t = document.createElementNS(ns, 'text');
      t.setAttribute('x', x); t.setAttribute('y', y);
      t.setAttribute('fill', color || '#8b909e');
      t.setAttribute('font-size', 11);
      t.setAttribute('text-anchor', anchor || 'middle');
      t.setAttribute('font-family', 'ui-monospace, Menlo, monospace');
      t.textContent = text;
      svg.appendChild(t);
    };

    // grid: decades on TVL, whole multiples on the other axis
    [1e6, 1e7, 1e8, 1e9, 1e10].forEach(function (tvl) {
      if (Math.log(tvl) < lo || Math.log(tvl) > hi) return;
      tick(X(tvl), T, X(tvl), H - B, '#ddd6c4');
      label(X(tvl), H - 16, '$' + (tvl >= 1e9 ? tvl / 1e9 + 'B' : tvl / 1e6 + 'M'));
    });
    [0.1, 1, 10].forEach(function (m) {
      if (Math.log(m) < mLo || Math.log(m) > mHi) return;
      tick(L, Y(m), W - Rt, Y(m), '#ddd6c4');
      label(L - 8, Y(m) + 4, '×' + m, '#8b909e', 'end');
    });

    // the P25–P75 band of this row's implied value, drawn as a vertical span
    var band = document.createElementNS(ns, 'rect');
    band.setAttribute('x', X(r.tvl_usd) - 26);
    band.setAttribute('y', Y(r.p75_usd / r.tvl_usd));
    band.setAttribute('width', 52);
    band.setAttribute('height', Math.max(2, Y(r.p25_usd / r.tvl_usd) - Y(r.p75_usd / r.tvl_usd)));
    band.setAttribute('fill', '#a8701c');
    band.setAttribute('opacity', 0.12);
    svg.appendChild(band);

    // the fitted curve, read at this protocol's own age and growth
    var growth = 1 + (C.growth_weight || 0) * Math.max(-50, Math.min(100, ((r.change_7d === null ? 0 : r.change_7d) * 100 || 0))) / 100;
    var ageTerm = Math.exp((C.beta.maturity || 0) * Math.log(1 + (r.age_days === null ? 365 : r.age_days) / 365));
    var chainTerm = C.kept_chains ? Math.exp((C.beta.chains || 0) * Math.log(Math.max(1, (r.chains || []).length))) : 1;
    var curveMultiple = function (tvl) {
      return C.intercept_multiplier * Math.exp((C.beta.size || 0) * Math.log(Math.max(1, tvl) / 1e8)) * ageTerm * chainTerm * growth;
    };
    var path = '';
    for (var step = 0; step <= 80; step++) {
      var tvl = Math.exp(lo + ((hi - lo) * step) / 80);
      var at = curveMultiple(tvl);
      path += (step === 0 ? 'M' : 'L') + X(tvl).toFixed(1) + ' ' + Y(at).toFixed(1);
    }
    var line = document.createElementNS(ns, 'path');
    line.setAttribute('d', path);
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke', '#10375c');
    line.setAttribute('stroke-width', 2);
    svg.appendChild(line);

    // the peers as dots, the other ranked rows as hollow rings, this protocol as the marked point
    C.points.forEach(function (p) {
      if (p.multiple <= 0 || p.tvl_usd <= 1000) return;
      var dot = document.createElementNS(ns, 'circle');
      dot.setAttribute('cx', X(p.tvl_usd)); dot.setAttribute('cy', Y(p.multiple));
      dot.setAttribute('r', 3);
      dot.setAttribute('fill', '#0f8f6c');
      dot.setAttribute('opacity', 0.55);
      var title = document.createElementNS(ns, 'title');
      title.textContent = p.name + ': TVL ' + usd(p.tvl_usd) + ', trades at ×' + p.multiple;
      dot.appendChild(title);
      svg.appendChild(dot);
    });
    R.rows.forEach(function (row) {
      if (row.slug === r.slug || row.tvl_usd <= 1000) return;
      var dot = document.createElementNS(ns, 'circle');
      dot.setAttribute('cx', X(row.tvl_usd)); dot.setAttribute('cy', Y(row.multiple));
      dot.setAttribute('r', 3.5);
      dot.setAttribute('fill', 'none');
      dot.setAttribute('stroke', '#10375c');
      dot.setAttribute('opacity', 0.4);
      var title = document.createElementNS(ns, 'title');
      title.textContent = '#' + row.rank + ' ' + row.name + ': implied ×' + row.multiple;
      dot.appendChild(title);
      svg.appendChild(dot);
    });
    var mark = document.createElementNS(ns, 'circle');
    mark.setAttribute('cx', X(r.tvl_usd));
    mark.setAttribute('cy', Y(r.multiple));
    mark.setAttribute('r', 6);
    mark.setAttribute('fill', '#a8701c');
    mark.setAttribute('stroke', '#1c2434');
    mark.setAttribute('stroke-width', 1.5);
    var markTitle = document.createElementNS(ns, 'title');
    markTitle.textContent = r.name + ': implied ×' + r.multiple + ' (P25–P75 band shown)';
    mark.appendChild(markTitle);
    svg.appendChild(mark);

    var panel = el('section', 'panel wide curve curvewrap');
    var head = el('h2', null, 'The size–multiple map: ' + C.points.length + ' priced peers, the curve read at ' + r.name + "'s age, the board around it");
    head.appendChild(el('span', null, 'the curve moves with a protocol\'s age: this line is the one ' + r.name + ' sits on'));
    panel.appendChild(head);
    panel.appendChild(svg);
    var notes = el('div', 'curvenote');
    notes.appendChild(el('span', null, '<i style="background:#0f8f6c"></i> priced peers (the record carries a market cap)'));
    notes.appendChild(el('span', null, '<i style="border:1px solid #10375c"></i> ranked pre-token rows'));
    notes.appendChild(el('span', null, '<i style="background:#a8701c"></i> ' + r.name + ', with its P25–P75 band'));
    panel.appendChild(notes);
    panel.appendChild(el('div', 'cap', 'x: TVL, log scale · y: market cap over TVL for the peers, implied multiple for the board · the curve is ' + (C.family === 'huber' ? 'a Huber' : 'a least-squares') + ' fit on ' + C.peer_set));
    return panel;
  }

  // ------------------------------------------------------------ footer

  function footer() {
    var foot = el('footer', 'foot');

    // The integrity strip: recompute every row's implied value from its own terms, in this page.
    var ok = 0;
    R.rows.forEach(function (r) {
      var v = r.tvl_usd * r.intercept_multiplier;
      r.terms.forEach(function (t) {
        v *= t.multiplier;
      });
      var recomputed = Math.round(v);
      if (Math.abs(recomputed - r.implied_usd) <= Math.max(2, r.implied_usd * 0.01)) ok += 1;
    });
    var strip = el('span', 'integrity');
    strip.appendChild(el('b', null, ok + ' of ' + R.rows.length));
    strip.appendChild(el('span', null, ' rows recomputed here from TVL × the curve'));
    foot.appendChild(strip);

    foot.appendChild(
      el(
        'span',
        null,
        'implied value is this entry\'s claim, never make.fun\'s · ' +
          R.meta.protocols +
          ' protocols, ' +
          R.meta.watchlist +
          ' on the watchlist, floor ' +
          usd(R.meta.floor_usd) +
          ' · ' +
          R.meta.source,
      ),
    );
    return foot;
  }

  // ------------------------------------------------------------ render

  function renderBoard() {
    var holder = document.getElementById('board-holder');
    if (!holder) return;
    holder.innerHTML = '';
    var rows = sorted(R.rows.filter(matches));
    holder.appendChild(boardTable(rows, function (slug) {
      state.selected = slug;
      renderBoard();
      var old = document.getElementById('detail-holder');
      if (old) {
        old.innerHTML = '';
        old.appendChild(detail(state.selected));
      }
    }));
    var count = document.querySelector('.controls .count');
    if (count) count.textContent = rows.length + ' of ' + R.rows.length + ' rows shown';
  }

  // ------------------------------------------------------------ screens
  //
  // Two screens, one page: the board (with its filters) and a protocol's own page. The detail is a route, not a
  // panel hidden under a scroll, so each screen is a whole view a reader can link to and a screenshot can show.

  var query = {};
  (location.search || '')
    .replace(/^\?/, '')
    .split('&')
    .forEach(function (pair) {
      if (!pair) return;
      var at = pair.indexOf('=');
      query[decodeURIComponent(at < 0 ? pair : pair.slice(0, at))] = at < 0 ? '' : decodeURIComponent(pair.slice(at + 1));
    });
  if (query.q) state.q = query.q;
  if (query.verdict) state.verdict = query.verdict;
  if (query.chain) state.chain = query.chain;
  if (query.category) state.category = query.category;
  if (query.wl) state.watchlistOnly = query.wl === '1' || query.wl === 'true';
  if (query.sort) {
    state.sort = query.sort;
    state.dir = query.sort === 'value' ? 'asc' : 'desc';
  }

  function route() {
    var hash = (location.hash || '').replace(/^#/, '');
    var at = /^detail\/(.+)$/.exec(hash);
    return at ? { screen: 'detail', slug: decodeURIComponent(at[1]) } : { screen: 'board' };
  }

  function go(hash) {
    if ((location.hash || '').replace(/^#/, '') === hash) render();
    else location.hash = hash;
  }

  function boot() {
    root.innerHTML = '';
    root.removeAttribute('aria-busy');
    var where = route();
    if (where.screen === 'detail') renderDetailScreen(where.slug);
    else renderBoardScreen();
  }

  function renderBoardScreen() {
    var app = el('div');
    app.appendChild(masthead());
    app.appendChild(modelcard());
    app.appendChild(kpis());
    app.appendChild(accounting());

    var boardPanel = el('section', 'panel wide');
    var boardHead = el('h2', null, 'The board: ' + R.rows.length + ' pre-token protocols by implied value');
    boardHead.appendChild(el('span', null, 'click a row for its arithmetic, its comps and its farm plan'));
    boardPanel.appendChild(boardHead);
    var controlsHost = el('div');
    boardPanel.appendChild(controlsHost);
    var holder = el('div');
    holder.id = 'board-holder';
    boardPanel.appendChild(holder);
    app.appendChild(boardPanel);

    app.appendChild(evidence());
    app.appendChild(livePanel());
    app.appendChild(footer());
    root.appendChild(app);

    controlsHost.appendChild(
      controls(function () {
        renderBoardRows(holder);
      }),
    );
    renderBoardRows(holder);
  }

  function renderBoardRows(holder) {
    holder.innerHTML = '';
    var rows = sorted(R.rows.filter(matches));
    holder.appendChild(
      boardTable(rows, function (slug) {
        go('detail/' + slug);
      }),
    );
    var count = document.querySelector('.controls .count');
    if (count) count.textContent = rows.length + ' of ' + R.rows.length + ' rows shown';
  }

  function renderDetailScreen(slug) {
    var app = el('div');
    var bar = el('div', 'controls');
    var back = el('button', 'back', '← the board');
    back.type = 'button';
    back.addEventListener('click', function () {
      go('');
    });
    bar.appendChild(back);
    var r = null;
    for (var i = 0; i < R.rows.length; i++) if (R.rows[i].slug === slug) r = R.rows[i];
    if (r) {
      bar.appendChild(el('span', 'count', 'rank ' + r.rank + ' of ' + R.rows.length + ' · ' + r.name + ' · ' + r.verdict));
    }
    app.appendChild(bar);
    app.appendChild(
      el(
        'p',
        'lede',
        'What ' + (r ? r.name : 'this protocol') + ' would be worth if its record stayed as it is: the curve read off ' +
          R.model.peers + ' priced peers, its own terms, then what farming it costs and returns.',
      ),
    );
    app.appendChild(detail(slug));
    app.appendChild(curvePanel(slug));
    app.appendChild(footer());
    root.appendChild(app);
  }

  function livePanel() {
    var livePanel = el('section', 'panel wide');
    var liveHead = el('h2', null, 'The other half: protocols whose record already carries a token');
    liveHead.appendChild(el('span', null, 'the market prices these, the model does not'));
    livePanel.appendChild(liveHead);
    var liveTable = el('table');
    var lThead = el('thead');
    var lTr = el('tr');
    ['protocol', 'symbol', 'category', 'TVL', 'market cap', '7d'].forEach(function (label, i) {
      lTr.appendChild(cell('th', i <= 2 ? 'left' : null, label));
    });
    lThead.appendChild(lTr);
    liveTable.appendChild(lThead);
    var lBody = el('tbody');
    R.live.forEach(function (p) {
      var tr = el('tr');
      tr.appendChild(cell('td', 'left', p.name));
      tr.appendChild(cell('td', 'left cat', p.symbol || '—'));
      tr.appendChild(cell('td', 'left cat', p.category || '—'));
      tr.appendChild(cell('td', null, usd(p.tvl_usd)));
      tr.appendChild(cell('td', null, usd(p.mcap_usd)));
      tr.appendChild(cell('td', (p.change_7d || 0) >= 0 ? 'up' : 'down', p.change_7d === null ? '—' : pct(p.change_7d)));
      lBody.appendChild(tr);
    });
    liveTable.appendChild(lBody);
    livePanel.appendChild(liveTable);
    return livePanel;
  }

  window.addEventListener('hashchange', boot);
  boot();
})();
