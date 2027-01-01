/* Accountability Scorecard renderer — reads scorecard.json */
(function(){
  'use strict';
  const $ = (s, el=document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = (v, signed=false) => {
    if (v === null || v === undefined || Number.isNaN(+v)) return '—';
    const n = +v;
    const abs = Math.abs(n).toLocaleString('en-US', {maximumFractionDigits: Math.abs(n) >= 100 ? 0 : 2, minimumFractionDigits: Math.abs(n) >= 100 ? 0 : 2});
    if (n < 0) return '-$' + abs;
    return (signed && n > 0 ? '+$' : '$') + abs;
  };
  const money2 = (v, signed=false) => {
    if (v === null || v === undefined || Number.isNaN(+v)) return '—';
    const n = +v;
    const abs = Math.abs(n).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
    if (n < 0) return '-$' + abs;
    return (signed && n > 0 ? '+$' : '$') + abs;
  };
  const pxFmt = v => {
    if (v === null || v === undefined || Number.isNaN(+v)) return '—';
    const n = +v;
    if (n >= 1000) return '$' + n.toLocaleString('en-US', {maximumFractionDigits: 0});
    if (n >= 1) return '$' + n.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
    return '$' + n.toFixed(4);
  };
  const pctFmt = (v, signed=false) => {
    if (v === null || v === undefined || Number.isNaN(+v)) return '—';
    const n = +v;
    return (signed && n > 0 ? '+' : '') + n.toFixed(1) + '%';
  };
  const rFmt = v => {
    if (v === null || v === undefined || Number.isNaN(+v)) return '—';
    const n = +v;
    return (n > 0 ? '+' : '') + n.toFixed(2) + 'R';
  };

  let DATA = null;
  let curRollupTab = 'd30';
  let curTradeFilter = 'perf';
  let curSourceFilter = 'ALL';
  let curVenueFilter = 'ALL';

  function renderAdriano(ad, data) {
    $('#sc-asof-line').textContent = 'Updated ' + (data.generated_at_et || '—') + ' · Book marks as of ' + (data.book_as_of_et || '—');
    const tiles = [
      { q: '1. On pace?', obj: ad.on_pace },
      { q: '2. Following the plan?', obj: ad.following_plan },
      { q: '3. Trades paying?', obj: ad.trades_paying }
    ];
    $('#sc-tiles').innerHTML = tiles.map(t => {
      const st = t.obj.status || 'yellow';
      return `<div class="sc-tile ${esc(st)}">
        <div class="sc-tile-top">
          <span class="sc-tile-q">${esc(t.q)}</span>
          <span class="sc-pill ${esc(st)}">${esc(t.obj.label)}</span>
        </div>
        <div class="sc-tile-big">${esc(t.obj.headline)}</div>
        <p class="sc-tile-verdict">${esc(t.obj.verdict)}</p>
      </div>`;
    }).join('');

    if (ad.month_one_line) {
      $('#sc-oneline').hidden = false;
      $('#sc-oneline-text').textContent = ad.month_one_line;
    }
  }

  function renderPace(pace) {
    const lat = pace.latest;
    $('#pace-kpis').innerHTML = `
      <div class="sc-kpi"><small>Flow-adjusted book</small><b>${money(lat.flow_adj_usd)}</b><div class="note">${pctFmt(pace.flow_adj_return_since_anchor_pct, true)} since ${esc(pace.anchor_date)}</div></div>
      <div class="sc-kpi"><small>New deposits excluded</small><b>${money(pace.deposits_since_anchor)}</b><div class="note">Raw book: ${money(lat.raw_nav_usd)}</div></div>
      <div class="sc-kpi"><small>2× / 5× checkpoints today</small><b>${money(lat.path_2x_usd)} / ${money(lat.path_5x_usd)}</b><div class="note">End-2028: $969k / $2.42M</div></div>
      <div class="sc-kpi"><small>Aug 2027 $750k checkpoint</small><b>+${pace.needed_for_750k_pct.toFixed(1)}%</b><div class="note">~${pace.needed_monthly_for_750k_pct.toFixed(1)}%/mo needed</div></div>
    `;

    const pts = pace.weekly_series && pace.weekly_series.length >= 2 ? pace.weekly_series : pace.daily_series;
    if (!pts || pts.length < 2) {
      $('#pace-chart').innerHTML = '<p class="muted">Not enough data points yet.</p>';
      return;
    }

    const W = 760, H = 260, padL = 70, padR = 24, padT = 20, padB = 38;
    const vals = [];
    pts.forEach(p => vals.push(p.flow_adj_usd, p.path_2x_usd, p.path_5x_usd, p.path_aug750_usd));
    const minV = Math.floor((Math.min(...vals) - 4000) / 5000) * 5000;
    const maxV = Math.ceil((Math.max(...vals) + 4000) / 5000) * 5000;
    const xAt = i => padL + (i / (pts.length - 1)) * (W - padL - padR);
    const yAt = v => padT + (1 - (v - minV) / (maxV - minV || 1)) * (H - padT - padB);
    const linePath = key => pts.map((p, i) => (i === 0 ? 'M' : 'L') + xAt(i).toFixed(1) + ',' + yAt(p[key]).toFixed(1)).join(' ');

    // Y gridlines (4 steps)
    let grid = '';
    for (let i = 0; i <= 4; i++) {
      const v = minV + (i / 4) * (maxV - minV);
      const y = yAt(v);
      grid += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#e3e8eb" stroke-width="1"/>`;
      grid += `<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#6b7c85">$${Math.round(v/1000)}k</text>`;
    }

    // X labels
    let xLabels = '';
    pts.forEach((p, i) => {
      const x = xAt(i);
      const d = new Date(p.day + 'T12:00:00');
      const lbl = d.toLocaleDateString('en-US', {month:'short', day:'numeric'});
      xLabels += `<text x="${x.toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="11" fill="#6b7c85">${lbl}</text>`;
    });

    // Dots on actual flow-adjusted series
    const dots = pts.map((p, i) => {
      const x = xAt(i).toFixed(1), y = yAt(p.flow_adj_usd).toFixed(1);
      return `<circle cx="${x}" cy="${y}" r="4.5" fill="#0f6e6e" stroke="#fff" stroke-width="1.5"><title>${p.day}: Flow-adj ${money(p.flow_adj_usd)} (Raw ${money(p.raw_nav_usd)})</title></circle>`;
    }).join('');

    $('#pace-chart').innerHTML = `<svg class="sc-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weekly Pace Line Chart">
      ${grid}
      <path d="${linePath('path_2x_usd')}" fill="none" stroke="#1e8a4c" stroke-width="2" stroke-dasharray="6 4"/>
      <path d="${linePath('path_5x_usd')}" fill="none" stroke="#c2410c" stroke-width="2" stroke-dasharray="6 4"/>
      <path d="${linePath('path_aug750_usd')}" fill="none" stroke="#6d28d9" stroke-width="2" stroke-dasharray="2 4"/>
      <path d="${linePath('flow_adj_usd')}" fill="none" stroke="#0f6e6e" stroke-width="3.2"/>
      ${dots}
      ${xLabels}
    </svg>`;

    $('#pace-table').innerHTML = `<table class="sc-tbl">
      <thead><tr><th>Date</th><th class="num">Raw Book</th><th class="num">New Deposits</th><th class="num">Flow-Adj Book</th><th class="num">2× Path</th><th class="num">5× Path</th><th class="num">Aug '27 $750k Pace</th></tr></thead>
      <tbody>${pts.map(p => `<tr>
        <td>${esc(p.day)}</td>
        <td class="num">${money(p.raw_nav_usd)}</td>
        <td class="num">${money(p.cum_flows_since_anchor)}</td>
        <td class="num"><b>${money(p.flow_adj_usd)}</b></td>
        <td class="num">${money(p.path_2x_usd)}</td>
        <td class="num">${money(p.path_5x_usd)}</td>
        <td class="num">${money(p.path_aug750_usd)}</td>
      </tr>`).join('')}</tbody>
    </table>`;
  }

  function rollupTableHtml(rows, labelCol) {
    if (!rows || !rows.length) return '<p class="muted">No closed trades in this window.</p>';
    return `<table class="sc-tbl">
      <thead><tr><th>${esc(labelCol)}</th><th class="num">Trades</th><th class="num">W-L</th><th class="num">Win Rate</th><th class="num">Avg R</th><th class="num">Net $</th></tr></thead>
      <tbody>${rows.map(r => `<tr>
        <td><b>${esc(r.key || r.period)}</b></td>
        <td class="num">${r.count}</td>
        <td class="num">${r.wins}-${r.losses}</td>
        <td class="num">${r.win_rate_pct != null ? r.win_rate_pct.toFixed(1) + '%' : '—'}</td>
        <td class="num">${rFmt(r.avg_r)}</td>
        <td class="num ${r.net_usd > 0 ? 'pos' : (r.net_usd < 0 ? 'neg' : '')}"><b>${money2(r.net_usd, true)}</b></td>
      </tr>`).join('')}</tbody>
    </table>`;
  }

  function renderRollups() {
    const r = DATA.rollups;
    const el = $('#rollup-view');
    if (curRollupTab === 'd30' || curRollupTab === 'ytd') {
      const bySrc = curRollupTab === 'd30' ? r.d30_by_source : r.ytd_by_source;
      const byVen = curRollupTab === 'd30' ? r.d30_by_venue : r.ytd_by_venue;
      const tot = curRollupTab === 'd30' ? r.d30_total : r.ytd_total;
      const lbl = curRollupTab === 'd30' ? 'Last 30 Days' : 'Year to Date (2026)';
      el.innerHTML = `
        <div class="sc-rollup-grid">
          <div class="sc-subcard">
            <h3>${lbl} · By Source</h3>
            ${rollupTableHtml(bySrc, 'Proposed By')}
          </div>
          <div class="sc-subcard">
            <h3>${lbl} · By Venue</h3>
            ${rollupTableHtml(byVen, 'Venue')}
          </div>
        </div>
        <p class="note">Total (${lbl}, excluding tax resets &amp; legacy cleanups): <b>${tot.count}</b> closed trades · <b>${tot.wins}W-${tot.losses}L</b> (${tot.win_rate_pct != null ? tot.win_rate_pct.toFixed(1)+'%' : '—'}) · Net <b class="${tot.net_usd >= 0 ? 'pos' : 'neg'}">${money2(tot.net_usd, true)}</b></p>
      `;
    } else if (curRollupTab === 'weekly') {
      el.innerHTML = `<div class="sc-subcard"><h3>Weekly Closed-Trade Roll-up</h3>${rollupTableHtml(r.weekly, 'Week')}</div>`;
    } else {
      el.innerHTML = `<div class="sc-subcard"><h3>Monthly Closed-Trade Roll-up</h3>${rollupTableHtml(r.monthly, 'Month')}</div>`;
    }
  }

  function renderTrades() {
    let rows = DATA.trades || [];
    if (curTradeFilter === 'perf') rows = rows.filter(t => !t.exclude_from_perf);
    else if (curTradeFilter === 'closed') rows = rows.filter(t => t.status === 'closed' && !t.exclude_from_perf);
    else if (curTradeFilter === 'open') rows = rows.filter(t => t.status === 'open');
    else if (curTradeFilter === 'tax') rows = rows.filter(t => t.tag === 'tax reset');

    if (curSourceFilter !== 'ALL') rows = rows.filter(t => (t.proposer || 'unknown') === curSourceFilter);
    if (curVenueFilter !== 'ALL') rows = rows.filter(t => t.venue === curVenueFilter);

    if (!rows.length) {
      $('#trade-log').innerHTML = '<p class="muted">No trades match these filters.</p>';
      return;
    }

    $('#trade-log').innerHTML = `<table class="sc-tbl">
      <thead><tr>
        <th>Date In / Out</th><th>Venue</th><th>Name</th><th>Structure</th><th>Proposed By</th>
        <th class="num">Entry</th><th class="num">Stop</th><th class="num">Target</th><th class="num">Plan R:R</th>
        <th class="num">Exit</th><th class="num">Realized $</th><th class="num">Realized R</th><th>Plan?</th><th>Note</th>
      </tr></thead>
      <tbody>${rows.map(t => {
        const dt = (t.date_in || '—') + (t.date_out ? ' → ' + t.date_out : ' → Open');
        const fp = t.followed_plan || 'unknown';
        const fpCls = fp === 'Y' ? 'y' : (fp === 'N' ? 'n' : 'u');
        const tagHtml = t.tag === 'tax reset'
          ? ' <span class="sc-badge tax">tax reset</span>'
          : (t.tag === 'legacy cleanup' ? ' <span class="sc-badge cleanup">cleanup</span>' : (t.status === 'open' ? ' <span class="sc-badge open">open</span>' : ''));
        const pnlCls = t.realized_usd > 0 ? 'pos' : (t.realized_usd < 0 ? 'neg' : '');
        const realCell = t.status === 'open'
          ? (t.unrealized_usd != null ? '<span class="muted">uPnL ' + money2(t.unrealized_usd, true) + '</span>' : '<span class="muted">open</span>')
          : money2(t.realized_usd, true);
        return `<tr class="${t.exclude_from_perf ? 'tax-row' : ''}">
          <td style="white-space:nowrap">${esc(dt)}</td>
          <td>${esc(t.venue)}</td>
          <td><b>${esc(t.name)}</b>${tagHtml}</td>
          <td>${esc(t.structure)}</td>
          <td>${esc(t.proposer || 'unknown')}</td>
          <td class="num">${pxFmt(t.entry)}</td>
          <td class="num">${pxFmt(t.planned_stop)}</td>
          <td class="num">${pxFmt(t.planned_target)}</td>
          <td class="num">${t.planned_rr != null ? t.planned_rr.toFixed(1) + ':1' : '—'}</td>
          <td class="num">${pxFmt(t.exit)}</td>
          <td class="num ${pnlCls}"><b>${realCell}</b></td>
          <td class="num">${rFmt(t.realized_r)}</td>
          <td><span class="sc-badge ${fpCls}">${esc(fp)}</span></td>
          <td class="sc-note-cell">${esc(t.note || '')}</td>
        </tr>`;
      }).join('')}</tbody>
    </table>`;
  }

  function renderPlanVsDone(pvd, missed) {
    $('#pvd-table').innerHTML = `<table class="sc-tbl">
      <thead><tr>
        <th>Date</th><th>Plan</th><th class="num">Planned</th><th class="num">OKed</th><th class="num">Placed</th><th class="num">Filled</th><th class="num">Skipped</th><th>Skipped Afterward</th><th>Note</th>
      </tr></thead>
      <tbody>${(pvd || []).map(r => `<tr>
        <td style="white-space:nowrap"><b>${esc(r.date)}</b></td>
        <td>${r.plan_url ? `<a href="${esc(r.plan_url)}" target="_blank" rel="noopener">${esc(r.plan_title)}</a>` : esc(r.plan_title)}</td>
        <td class="num">${r.planned_tickets}</td>
        <td class="num">${r.oked_by_pablo}</td>
        <td class="num">${r.placed}</td>
        <td class="num">${r.filled}</td>
        <td class="num">${r.skipped}</td>
        <td class="sc-note-cell">${esc(r.skipped_afterward || '—')}</td>
        <td class="sc-note-cell">${esc(r.note || '') + (r.resting_orders_summary ? ' Resting orders: ' + esc(r.resting_orders_summary) : '')}</td>
      </tr>`).join('')}</tbody>
    </table>`;

    const entries = (missed && missed.entries) || [];
    $('#missed-table').innerHTML = `<table class="sc-tbl">
      <thead><tr>
        <th>Passed Date</th><th>Ticker</th><th>Blocking Rule</th><th class="num">Price at Pass</th><th class="num">Live Price</th><th class="num">Move Since</th><th>Verdict</th><th>Reason</th>
      </tr></thead>
      <tbody>${entries.slice().reverse().map(e => {
        const ret = e.live && e.live.return_pct != null ? e.live.return_pct : null;
        const verd = (e.live && e.live.verdict) || '—';
        const vCls = /Miss/i.test(verd) ? 'miss' : (/Good/i.test(verd) ? 'good' : 'flat');
        return `<tr>
          <td style="white-space:nowrap">${esc(e.date_passed)}</td>
          <td><b>${esc(e.ticker)}</b></td>
          <td><code>${esc(e.rule_tag)}</code></td>
          <td class="num">${pxFmt(e.price_at_pass)}</td>
          <td class="num">${pxFmt(e.live && e.live.price)}</td>
          <td class="num ${ret > 0 ? 'pos' : (ret < 0 ? 'neg' : '')}"><b>${pctFmt(ret, true)}</b></td>
          <td><span class="sc-badge ${vCls}">${esc(verd)}</span></td>
          <td class="sc-note-cell">${esc(e.reason || '')}</td>
        </tr>`;
      }).join('')}</tbody>
    </table>`;
  }

  function bindEvents() {
    $('#rollup-tabs').addEventListener('click', e => {
      const btn = e.target.closest('button[data-rtab]');
      if (!btn) return;
      curRollupTab = btn.dataset.rtab;
      document.querySelectorAll('#rollup-tabs button').forEach(b => b.classList.toggle('on', b === btn));
      renderRollups();
    });
    $('#trade-filters').addEventListener('click', e => {
      const btn = e.target.closest('button[data-tfilter]');
      if (!btn) return;
      curTradeFilter = btn.dataset.tfilter;
      document.querySelectorAll('#trade-filters button').forEach(b => b.classList.toggle('on', b === btn));
      renderTrades();
    });
    $('#src-filter').addEventListener('change', e => { curSourceFilter = e.target.value; renderTrades(); });
    $('#venue-filter').addEventListener('change', e => { curVenueFilter = e.target.value; renderTrades(); });
  }

  fetch('scorecard.json?v=' + Date.now())
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(d => {
      DATA = d;
      const asofEl = document.querySelector('[data-asof]');
      if (asofEl) asofEl.textContent = d.generated_at_et || '';
      const venues = [...new Set((d.trades || []).map(t => t.venue).filter(Boolean))].sort();
      const vf = $('#venue-filter');
      venues.forEach(v => { const o = document.createElement('option'); o.value = v; o.textContent = v; vf.appendChild(o); });
      renderAdriano(d.adriano, d);
      renderPace(d.pace);
      renderRollups();
      renderTrades();
      renderPlanVsDone(d.plan_vs_done, d.missed_and_passed);
      bindEvents();
    })
    .catch(err => {
      $('#sc-asof-line').textContent = 'Could not load scorecard.json: ' + err.message;
    });
})();
