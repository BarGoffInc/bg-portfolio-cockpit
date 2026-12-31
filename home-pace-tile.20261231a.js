/* home-pace-tile.20261231a.js — Compact Pace & Accountability tile on Home linking to scorecard.html */
(function(){
  if ((document.body.getAttribute('data-page') || '') !== 'home') return;
  function dotColor(st) { return st === 'green' ? '#1e8a4c' : (st === 'red' ? '#c0392b' : '#d9822b'); }
  function money(v) { return '$' + Math.round(+v).toLocaleString('en-US'); }
  function mount(d) {
    if (document.getElementById('home-pace-tile')) return;
    var main = document.querySelector('main');
    var grid = main && main.querySelector('.grid3');
    if (!main || !grid) return;
    var ad = d.adriano || {}, p = d.pace || {}, lat = p.latest || {};
    var tile = document.createElement('section');
    tile.id = 'home-pace-tile';
    tile.className = 'card wide';
    tile.style.cssText = 'padding:14px 20px;margin-bottom:18px;border-left:5px solid ' + dotColor(ad.on_pace && ad.on_pace.status) + ';display:flex;flex-direction:row;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;';
    tile.innerHTML =
      '<div style="display:flex;flex-direction:column;gap:4px;min-width:240px;flex:1">' +
        '<div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#0f6e6e">Accountability &amp; Goal Pace (Ex-Deposits)</div>' +
        '<div style="font-size:16px;font-weight:700;color:#14232b">Flow-adjusted ' + money(lat.flow_adj_usd || 0) + ' (' + ((p.flow_adj_return_since_anchor_pct || 0) >= 0 ? '+' : '') + (p.flow_adj_return_since_anchor_pct || 0).toFixed(1) + '% since Dec 10) · Aug \'27 $750k needs +' + (p.needed_for_750k_pct || 0).toFixed(0) + '% (~' + (p.needed_monthly_for_750k_pct || 0).toFixed(0) + '%/mo)</div>' +
        '<div style="display:flex;gap:12px;flex-wrap:wrap;font-size:13px;color:#415660">' +
          '<span><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:' + dotColor(ad.on_pace && ad.on_pace.status) + ';margin-right:5px"></i>Pace: ' + (ad.on_pace && ad.on_pace.label || '') + '</span>' +
          '<span><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:' + dotColor(ad.following_plan && ad.following_plan.status) + ';margin-right:5px"></i>Plan: ' + (ad.following_plan && ad.following_plan.headline || '') + '</span>' +
          '<span><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:' + dotColor(ad.trades_paying && ad.trades_paying.status) + ';margin-right:5px"></i>Trades: ' + (ad.trades_paying && ad.trades_paying.headline || '') + '</span>' +
        '</div>' +
      '</div>' +
      '<a href="scorecard.html" style="background:#102832;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:9px 16px;border-radius:10px;white-space:nowrap">Open Scorecard →</a>';
    main.insertBefore(tile, grid);
  }
  fetch('scorecard.json?v=' + Date.now()).then(function(r){ return r.ok ? r.json() : null; }).then(function(d){
    if (!d) return;
    if (document.querySelector('main .grid3')) { mount(d); return; }
    var obs = new MutationObserver(function(){
      if (document.querySelector('main .grid3')) { mount(d); obs.disconnect(); }
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }).catch(function(){});
})();
