/* plan.20261214a.js: The plan page (plan.html). Dec 14, 2026.
   Reads plan-now.json (rebuilt by regen_plan_page.py on every refresh; decisions in plan-config.json). Read-only. */
(function(){
'use strict';
if(document.body.dataset.page!=='plan')return;
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function m(v){if(v==null||isNaN(v))return 'n/a';var a=Math.abs(v);return (v<0?'−':'')+'$'+Math.round(a).toLocaleString('en-US')}
function k(v){if(v==null||isNaN(v))return 'n/a';var a=Math.abs(v),s=a>=1e6?'$'+(a/1e6).toFixed(2)+'M':a>=1e4?'$'+Math.round(a/1e3)+'k':a>=1e3?'$'+(a/1e3).toFixed(1)+'k':'$'+Math.round(a);return (v<0?'−':'')+s}
function px(v){if(v==null||isNaN(v))return 'n/a';v=+v;return '$'+(v>=1000?Math.round(v).toLocaleString('en-US'):v>=10?v.toFixed(2):String(+v.toPrecision(4)))}
function num(v){return (+v).toLocaleString('en-US',{maximumFractionDigits:4})}
function mdy(iso){var d=new Date(iso+'T12:00:00');return d.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}
var PLANNED='<span class="pl-pill">PLANNED, NOT PLACED</span>';
var MODEL='<span class="pl-model">Model, not a promise</span>';
function row(l,sub,r,rsub){return '<div class="pl-row"><div class="pl-l"><b>'+l+'</b>'+(sub?'<small>'+sub+'</small>':'')+'</div><div class="pl-r">'+(r?'<b>'+r+'</b>':'')+(rsub?'<small>'+rsub+'</small>':'')+'</div></div>'}
function drow(l,sub,r,rsub,body){return '<details class="pl-d"><summary><div class="pl-l"><b>'+l+'</b>'+(sub?'<small>'+sub+'</small>':'')+'</div><div class="pl-r">'+(r?'<b>'+r+'</b>':'')+(rsub?'<small>'+rsub+'</small>':'')+'</div></summary><div class="pl-body">'+body+'</div></details>'}
function ordTxt(o){return o.side+' '+num(o.sz)+' @ '+px(o.px)+(o.reduce?' (sell-only)':'')}

function render(P){
  var main=document.querySelector('main');
  if(!P){main.innerHTML='<section class="card wide">Could not load the plan. Tap Refresh.</section>';return}
  var gen=P.generated_iso?new Date(P.generated_iso):null, ageH=gen?(Date.now()-gen.getTime())/36e5:null;
  var stale=[];
  if(P.decisions_age_days>7)stale.push('Decisions last updated '+P.decisions_as_of_et+' ('+P.decisions_age_days+' days ago). They may be out of date.');
  if(ageH!=null&&ageH>8)stale.push('Live numbers are '+Math.round(ageH)+' hours old. The next refresh will update them.');
  var h='<div class="pl-wrap">';
  h+='<section class="pl-head"><h1>The plan</h1><p>How we get to the goal, in two speeds, with five sleeves.</p><p class="pl-stamp">Book as of '+esc(P.book_as_of_et||'n/a')+' · plan built '+esc(P.generated_et)+' · decisions as of '+esc(P.decisions_as_of_et)+(stale.length?'<span class="pl-stale">Check freshness</span>':'')+'</p>'+(stale.length?'<div class="pl-note">'+stale.map(esc).join('<br>')+'</div>':'')+'</section>';

  // 1. CTA
  h+='<section class="pl-card pl-cta"><span class="pl-k">Do this next</span><ol>'+(P.cta||[]).map(function(c){return '<li>'+esc(c.text)+'</li>'}).join('')+'</ol><div class="pl-btns"><a class="pl-btn" href="sleeves.html">Open Sleeves</a><a class="pl-btn" href="sizing.html">Sizing</a><a class="pl-btn" href="pace.html">Goal pace</a></div></section>';

  // 2. Goal
  var g=P.goal||{};
  h+='<section class="pl-card"><h2>The goal</h2><p class="pl-sub"><b>'+esc(g.headline)+'</b> '+esc(g.sub)+'</p><div class="pl-goal"><div><small>Book today</small><b>'+k(P.book_usd)+'</b></div><div><small>2× by end of '+esc(String(g.end||'').slice(0,4))+'</small><b>'+k(g.x2_usd)+'</b></div><div><small>5× by end of '+esc(String(g.end||'').slice(0,4))+'</small><b>'+k(g.x5_usd)+'</b></div></div><p class="pl-sub">Cash is '+k(P.cash_usd)+(P.cash_pct!=null?' ('+Math.round(P.cash_pct)+'% of the book)':'')+'. The 2× and 5× marks count from the Dec 10 starting point on the Pace page.</p><a class="pl-btn" href="pace.html">See month-by-month pace</a></section>';

  // 3. Slow speed: core
  var C=P.core||{};
  h+='<section class="pl-card"><h2>Slow speed: the core</h2><p class="pl-sub">'+esc(C.rule)+' Core today: '+k(C.mv)+' ('+(C.pct!=null?C.pct.toFixed(0):'?')+'% of the book).</p>';
  h+=(C.rows||[]).map(function(r){
    var held=r.held?k(r.mv):(r.perps&&r.perps.length?'via perp':(r.puts&&r.puts.length?'via put':'none yet'));
    var sub='Score '+(r.score!=null?r.score:'n/a')+' · '+px(r.price)+(r.held?' · '+r.pct.toFixed(1)+'% of book':'');
    var b='';
    if(r.note)b+='<p>'+esc(r.note)+'</p>';
    (r.perps||[]).forEach(function(x){b+='<p>Hyperliquid perp: '+x.side+' '+num(x.qty)+' from '+px(x.entry)+' ('+(x.upnl>=0?'+':'−')+m(Math.abs(x.upnl))+' so far).</p>'});
    (r.puts||[]).forEach(function(x){b+='<p>Short put at '+px(x.strike)+' ('+mdy(x.exp)+') is the entry.</p>'});
    if((r.orders||[]).length)b+='<p>Resting on Hyperliquid now: '+r.orders.map(function(o){return o.trigger?'stop-market order (trigger '+px(o.trigger_px)+')':ordTxt(o)}).join('; ')+'.</p>';
    return drow(esc(r.t),sub,held,'',b||'<p>No extra notes.</p>');
  }).join('');
  h+='</section>';

  // 4. Fast speed: active
  var A=P.active||{};
  h+='<section class="pl-card"><h2>Fast speed: active trades</h2><p class="pl-sub">'+esc(A.intro)+'</p><div class="pl-note">'+esc(A.stops_note)+'</div>';
  h+='<h3>Open now on Hyperliquid</h3>';
  h+=(A.perps||[]).length?A.perps.map(function(x){return row(esc(x.t)+' '+esc(x.side),num(x.qty)+' from '+px(x.entry)+' · '+(x.lev||'?')+'× · now '+px(x.mark),(x.upnl>=0?'+':'−')+m(Math.abs(x.upnl)),'so far')}).join(''):'<p class="pl-sub">No open perps.</p>';
  if(A.orders){
    var trig=A.orders.filter(function(o){return o.trigger}), lim=A.orders.filter(function(o){return !o.trigger});
    var by={};lim.forEach(function(o){(by[o.t]=by[o.t]||[]).push(o)});
    h+='<details class="pl-more"><summary>Resting orders ('+A.orders.length+') as of '+esc(A.orders_as_of)+'</summary><ul>'+Object.keys(by).map(function(t){return '<li><b>'+esc(t)+'</b>: '+by[t].map(ordTxt).map(esc).join(', ')+'</li>'}).join('')+trig.map(function(o){return '<li><b>'+esc(o.t)+'</b>: a stop-market order (trigger '+px(o.trigger_px)+') is still resting. Your rule is mental stops only, so cancel it by hand if you want it gone.</li>'}).join('')+'</ul><p class="pl-sub">Read straight from Hyperliquid. Nothing here places or changes an order.</p></details>';
  } else h+='<p class="pl-sub">Resting orders could not be read this refresh.</p>';
  h+='<h3>Shorts on broken names</h3><p class="pl-sub">'+esc(A.shorts_rule)+'</p>';
  h+=(A.shorts||[]).map(function(s){
    var body=s.levels?s.levels.map(function(x){return '<p>'+esc(x)+'</p>'}).join('')+(s.notes?'<p>'+esc(s.notes)+'</p>':'')+'<p>'+PLANNED+'</p>':'<p>'+esc(s.note||'')+'</p>';
    return drow(esc(s.t),(s.score!=null?'Score '+s.score+' · ':'')+(s.price!=null?px(s.price)+(s.price_src==='rescore'?' at Friday\u2019s close':''):''),s.levels?'Idea ready':(s.sketch?'Sketch only':(/dropped|invalidated/i.test(s.note||'')?'Dropped':'Needs levels')),'',body)}).join('');
  h+='</section>';

  // 5. Put sleeve
  var U=P.puts||{};
  h+='<section class="pl-card"><h2>Put sleeve: get paid to wait</h2><p class="pl-sub">'+esc(U.intro)+'</p>';
  h+='<div class="pl-note">'+U.n+' of '+U.n_min+'–'+U.n_max+' names · '+k(U.coll)+' backing ('+(U.coll_pct!=null?U.coll_pct.toFixed(1):'?')+'% of the book) vs a '+k(U.coll_lo)+'–'+k(U.coll_hi)+' goal.</div>';
  h+=(U.rows||[]).map(function(p){
    var zone=p.captured_pct!=null&&p.captured_pct>=50;
    var sub=mdy(p.exp)+' · '+p.dte+' days left · backs '+k(p.coll)+(p.vs_strike_pct!=null?' · stock '+(p.vs_strike_pct>=0?p.vs_strike_pct.toFixed(0)+'% above':Math.abs(p.vs_strike_pct).toFixed(0)+'% below')+' the strike':'');
    var body='<p>Sold for '+px(p.credit)+', now '+px(p.mark)+'. '+(zone?'It is in the 50–80% buy-back zone.':'Buy back at 50–80% of max profit.')+'</p>'+(p.note?'<p>'+esc(p.note)+'</p>':'');
    return drow(esc(p.u)+' '+px(p.strike)+' put',sub,(p.captured_pct!=null?p.captured_pct+'%':'n/a'),'of max profit',body)}).join('');
  h+='<details class="pl-more"><summary>Sleeve rules</summary><ul>'+(U.rules||[]).map(function(x){return '<li>'+esc(x)+'</li>'}).join('')+'</ul></details></section>';

  // 6. Five sleeves
  var S=P.sleeves||{};
  h+='<section class="pl-card"><h2>Five sleeves '+MODEL+'</h2><p class="pl-sub">'+esc(S.note)+'</p><div>'+(S.rows||[]).map(function(r){
    var today=r.key==='Tail'&&!r.today?'Not funded yet':k(r.today)+' · '+(r.today_pct!=null?r.today_pct.toFixed(0):'?')+'% of book';
    return row(esc(r.name),esc(r.what)+'<br>Proposed '+esc(r.target)+' of the book · Oct 2028 base model '+k(r.model_base_end),today,'today')}).join('')+'</div>';
  var sc=S.scen||{};
  h+='<p class="pl-sub" style="margin-top:8px">Whole book by Oct 2028 in the model: crisis '+k((sc.Crisis||{}).end)+' · base '+k((sc.Base||{}).end)+' · bull '+k((sc.Bull||{}).end)+' · the 5× stretch needs '+k((sc['5x Stretch']||{}).end)+'. Model run '+esc(S.model_asof||'n/a')+'. The perp sleeve “today” counts the whole Hyperliquid pool, including idle USDC.</p><a class="pl-btn" href="pace.html#projections">Full projections</a></section>';

  // 7. New and planned names
  h+='<section class="pl-card"><h2>New and planned names</h2><p class="pl-sub">All '+PLANNED+' unless the account shows a fill. '+esc(P.new_names_source||'')+' '+esc(P.price_note||'')+'</p>';
  h+=(P.new_names||[]).map(function(n){
    var tag=n.in_book?'<span class="pl-tag go">In the book</span>':(n.kind==='pass'?'<span class="pl-tag mute">Pass</span>':n.kind==='watch'?'<span class="pl-tag warn">Watch</span>':'<span class="pl-tag plan">Planned</span>');
    var body=(n.lines||[]).map(function(x){return '<p>'+esc(x)+'</p>'}).join('')+(n.orders_note?'<p>'+esc(n.orders_note)+'</p>':'')+(n.double_bottom?'<p>'+esc(n.double_bottom)+'</p>':'')+(n.fv3?'<p>Fair value today '+esc(n.fv3)+'.</p>':(n.fv?'<p>Fair value '+esc(n.fv)+'.</p>':''))+(n.house_fv&&n.fv3?'<p class="pl-sub">The Dec 13 house review said '+esc(n.house_fv)+'. The one formula above is the number used on every page.</p>':'');
    return drow(esc(n.t)+' '+tag,'<b>'+esc(n.headline)+'</b><br>'+(n.score!=null?'Score '+n.score+' · ':'')+(n.price!=null?px(n.price)+(n.price_src==='rescore'?' at Friday’s close':''):''),'','',body)}).join('');
  h+='</section>';

  // 8. Book size
  var N=P.names||{}, Z=P.sizing||{};
  h+='<section class="pl-card"><h2>Is every position big enough?</h2><p class="pl-sub">A sizing check of every holding, resting order and planned ticket against the book.</p><div class="pl-goal"><div><small>Too small</small><b>'+(Z.too_small_holdings||0)+'</b></div><div><small>Freed now</small><b>'+k(Z.freed_now)+'</b></div><div><small>To deploy</small><b>'+k(Z.new_money)+'</b></div></div>'+(Z.top&&Z.top[0]?'<p class="pl-sub"><b>First:</b> '+esc(Z.top[0].title)+'. '+esc(Z.top[0].text)+'</p>':'')+'<div class="pl-btns"><a class="pl-btn" href="sizing.html">Open Sizing</a></div></section>';
  h+='<section class="pl-card"><h2>A tighter book</h2><p class="pl-sub">'+esc(N.note)+'</p><div class="pl-goal"><div><small>Target</small><b>'+N.target_lo+'–'+N.target_hi+'</b></div><div><small>Held today</small><b>'+N.held_total+'</b></div><div><small>Proposed end</small><b>'+(N.end_state||'n/a')+'</b></div></div><p class="pl-sub">Held: '+N.core+' core, '+N.board+' active picks or put, '+(N.kept||0)+' kept, '+N.exiting+' on the exit list. '+esc(N.counted||'')+' '+(N.adriano||0)+' of the held names are Adriano’s (Pablo decides on them since Dec 18). Also being considered: '+(N.considering||[]).map(esc).join(', ')+'.</p></section>';

  // 9. Off limits
  var O=P.off_limits||{};
  h+='<section class="pl-card"><h2>Holdings Adriano bought</h2><p class="pl-sub">'+esc(O.note)+'</p><details class="pl-more"><summary>Adriano-bought positions ('+(O.rows||[]).length+')</summary><ul>'+(O.rows||[]).map(function(o){return '<li><b>'+esc(o.t)+'</b> '+k(o.mv)+(o.keep?' · '+esc(o.keep):'')+'</li>'}).join('')+'</ul></details></section>';

  // 10. Rules
  h+='<section class="pl-card"><h2>House rules</h2><details class="pl-more" style="margin-top:0;border-top:0;padding-top:0"><summary>Show the rules</summary><ul>'+(P.rules||[]).map(function(x){return '<li>'+esc(x)+'</li>'}).join('')+'</ul></details></section>';

  h+='<p class="pl-foot"><a href="sizing.html">Sizing</a><a href="pace.html">Goal pace</a><a href="sleeves.html">Sleeves</a><a href="charts.html">Charts</a><a href="ranking.html">Ranking</a><a href="scorecard.html">Scorecard</a></p></div>';
  main.innerHTML=h;
}
function load(){return fetch('plan-now.json?b='+Date.now(),{cache:'no-store'}).then(function(r){return r.ok?r.json():null}).catch(function(){return null}).then(render)}
load();
document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-refresh]');if(b)setTimeout(load,1500)});
})();
