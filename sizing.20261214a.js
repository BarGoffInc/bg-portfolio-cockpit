/* sizing.20261214a.js: Sizing page (sizing.html). Reads sizing.json (rebuilt every refresh by regen_plan_page.py / regen_sizing.py). Read-only. */
(function(){
'use strict';
if(document.body.dataset.page!=='sizing')return;
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function m(v){if(v==null||isNaN(v))return 'n/a';var a=Math.abs(v);return (v<0?'−':'')+'$'+Math.round(a).toLocaleString('en-US')}
function k(v){if(v==null||isNaN(v))return 'n/a';var a=Math.abs(v),s=a>=1e6?'$'+(a/1e6).toFixed(2)+'M':a>=1e4?'$'+Math.round(a/1e3)+'k':a>=1e3?'$'+(a/1e3).toFixed(1)+'k':'$'+Math.round(a);return (v<0?'−':'')+s}
function px(v){v=+v;return '$'+(v>=1000?Math.round(v).toLocaleString('en-US'):v>=10?v.toFixed(2):String(+v.toPrecision(3)))}
function pc(v,d){return v==null?'n/a':(+v).toFixed(d==null?1:d)+'%'}
var CALL={keep:'Keep',size_up:'Size up',merge:'Merge',cut:'Cut',dropped:'Dropped',cut_after_adriano:'Cut after Adriano’s OK',talk_adriano:'Pablo decides',kept:'Kept',exiting:'Already exiting',rule:'Rule check'};
function callTag(c){return '<span class="sz-call '+esc(c)+'">'+esc(CALL[c]||c)+'</span>'}
function flags(r){return (r.small_dollars?'<span class="sz-flag">good outcome under $2.5k</span>':'')+(r.small_pct?'<span class="sz-flag">under 1% of book</span>':'')}
function row(sum,body){return '<details class="pl-d"><summary>'+sum+'</summary><div class="pl-body">'+body+'</div></details>'}
function sum(l,sub,r,rsub){return '<div class="pl-l"><b>'+l+'</b>'+(sub?'<small>'+sub+'</small>':'')+'</div><div class="pl-r">'+(r?'<b>'+r+'</b>':'')+(rsub?'<small>'+rsub+'</small>':'')+'</div>'}
function sec(title,small,inner,open){return '<section class="sz-sec"><details'+(open?' open':'')+'><summary><span>'+title+(small?' <small>'+small+'</small>':'')+'</span></summary><div class="sz-body">'+inner+'</div></details></section>'}

function render(P){
  var main=document.querySelector('main');
  if(!P){main.innerHTML='<section class="card wide">Could not load the sizing audit. Tap Refresh.</section>';return}
  var C=P.count||{},S=P.small||{},F=P.freed||{},Dp=P.deploy||{},CC=P.cash_check||{};
  var h='<div class="pl-wrap">';
  h+='<section class="pl-head"><h1>Sizing</h1><p>Is every position big enough to matter? Proposals only. Nothing here places or changes an order.</p><p class="pl-stamp">Book '+k(P.book_usd)+' as of '+esc(P.book_as_of_et||'n/a')+' · built '+esc(P.generated_et)+' · calls as of '+esc(P.decisions_as_of)+'</p></section>';
  // summary
  h+='<section class="pl-card"><h2>The short version</h2><div class="sz-tiles">'+
   '<div class="sz-tile"><small>Names held today</small><b>'+C.held_total+'</b><span>Target '+P.rules.names_lo+'–'+P.rules.names_hi+'. Proposed end state: '+(P.end_state||[]).length+'.</span></div>'+
   '<div class="sz-tile"><small>Too small to matter</small><b>'+S.holdings+'</b><span>holdings, plus '+S.tickets+' planned tickets'+(S.orders?' and '+S.orders+' resting order':'')+'.</span></div>'+
   '<div class="sz-tile"><small>Dollars freed</small><b>'+k(F.now_total)+'</b><span>now, plus '+k(F.adriano_total)+' if Pablo decides to sell the names Adriano bought.</span></div>'+
   '<div class="sz-tile"><small>New money to deploy</small><b>'+k(CC.new_money)+'</b><span>plus '+k(CC.put_backing)+' of put backing. '+k(CC.bids_kept)+' of bids already resting.</span></div></div>'+
   '<p class="pl-sub">All held names are counted in the '+C.held_total+' ('+C.core+' core, '+C.board+' active picks or put, '+C.kept+' kept, '+C.adriano+' bought by Adriano, '+C.exit+' exiting). The '+C.lottery_tokens+' lottery and dust tokens are not.</p>'+
   '<h3>Top 5 actions</h3>'+(P.top_actions||[]).map(function(a){return '<div class="sz-act"><span class="sz-n">'+a.n+'</span><div><b>'+esc(a.title)+'</b><p>'+esc(a.text)+'</p></div></div>'}).join('')+
   '<div class="pl-btns" style="margin-top:8px"><a class="pl-btn" href="plan.html">Back to The plan</a><a class="pl-btn" href="sleeves.html">Sleeves</a></div></section>';

  // holdings
  var hold=(P.holdings||[]).map(function(r){
    var body='<dl class="sz-kv"><dt>Good outcome</dt><dd><b>'+(r.good_usd!=null?'+'+m(r.good_usd):'n/a')+'</b> on '+esc(r.good_basis||'')+'</dd>'+
      (r.target_usd?'<dt>Size-up target</dt><dd>'+esc(String(r.target_units||''))+' '+esc(r.unit||'')+' ≈ '+m(r.target_usd)+' ('+pc(r.target_pct)+' of book), '+m(r.add_usd)+' more'+(r.good_at_target?'. A good outcome would then be about +'+m(r.good_at_target):'')+(r.conditional?'. Only on a dip.':'')+'</dd>':'')+
      (r.score!=null?'<dt>House score</dt><dd>'+r.score+'</dd>':'')+(r.price?'<dt>Price</dt><dd>'+px(r.price)+'</dd>':'')+
      '<dt>Buyer tag</dt><dd>'+esc(r.buyer==='A'?'Adriano':r.buyer==='P'?'Pablo':r.buyer==='++'?'Both':'Not tagged')+'</dd>'+(r.upnl!=null?'<dt>Open gain or loss</dt><dd>'+m(r.upnl)+'</dd>':'')+'</dl>'+
      '<p>'+esc(r.why||'')+'</p>'+(r.merge_into?'<p><b>Merge into:</b> '+esc(r.merge_into)+'</p>':'')+
      '<p class="pl-sub" style="margin-top:6px">'+(r.parts||[]).slice(0,14).map(function(p){return esc(p.what||p.name)+(p.platform?' ('+esc(p.platform)+')':'')+': '+m(p.usd)}).join('<br>')+'</p>';
    return row(sum(esc(r.name)+' '+callTag(r.call),esc((r.platforms||[]).join(', '))+(r.score!=null?' · score '+r.score:'')+'<br>'+flags(r),k(r.value),pc(r.pct,2)+' of book'),body)}).join('');
  h+=sec('Every holding','('+(P.holdings||[]).length+' lines)',hold,false);

  // orders
  var ords=(P.orders||[]).map(function(r){
    var body='<p>'+(r.detail||[]).map(esc).join('<br>')+'</p>'+(r.good_usd!=null?'<p><b>Good outcome:</b> +'+m(r.good_usd)+' on '+esc(r.good_basis)+'.</p>':'')+(r.below_mark_pct!=null?'<p>Top bid is '+r.below_mark_pct+'% under the market ('+m(r.mark)+').</p>':'')+'<p>'+esc(r.why||'')+'</p>'+(r.merge_into?'<p><b>Merge into:</b> '+esc(r.merge_into)+'</p>':'');
    return row(sum(esc(r.name)+' '+callTag(r.call),'Hyperliquid<br>'+flags(r),r.notional!=null?k(r.notional):'',r.pct!=null?pc(r.pct,2)+' of book':''),body)}).join('');
  h+=sec('Resting orders on Hyperliquid','(read live, '+(P.orders||[]).length+')',(P.orders_error?'<p class="pl-sub">Live order read failed: '+esc(P.orders_error)+'</p>':'')+ords+'<p class="pl-sub" style="margin-top:8px">Total resting buys: '+k(Dp.resting_bids)+'. Without the TSM bid: '+k(Dp.bids_kept)+'.</p>',false);

  // planned
  var csp=P.csp||{};
  var cspBody='<p>'+csp.names+' puts back '+m(csp.coll)+' ('+pc(csp.pct)+' of the book) against a '+k(csp.lo)+'–'+k(csp.hi)+' goal. Most they can still make: '+m(csp.left_usd)+'.</p><p>'+(csp.over_cap&&csp.over_cap.length?esc(csp.over_cap.join(', '))+' is over the 5% per-name cap ('+m(csp.cap_each)+').':'')+' Adding the two CRDO puts takes backing to '+m(csp.with_crdo)+'; a third pair, '+m(csp.with_crdo3)+'.</p><p><b>Call:</b> three put names (AVGO, CBRS, CRDO) already fill the dollar goal. Chasing 6–10 names fights the 15–18 name target, so I would not add more. That is your decision.</p>';
  var plan=row(sum('Put sleeve '+callTag('keep'),'E*TRADE + Robinhood<br><span class="sz-flag">dollar goal already met with 3 names</span>',k(csp.coll),pc(csp.pct)+' of book'),cspBody)+
  (P.planned||[]).map(function(r){
    var body='<p>'+(r.detail||[]).map(esc).join('<br>')+'</p>'+(r.good_usd!=null?'<p><b>Good outcome:</b> +'+m(r.good_usd)+' '+esc(r.good_basis)+'. Risk to the cut: '+m(r.risk_usd)+'.</p>':'')+
      (r.size_to?'<p><b>If you want it, size to '+r.size_to+' shares</b> (about '+m(r.size_to_notional)+', '+pc(r.size_to_pct)+' of book): good outcome +'+m(r.size_to_good)+', risk to the cut '+m(r.size_to_risk)+' ('+(r.risk_ok?'inside':'over')+' the 1% risk guide).</p>':'')+
      '<p>'+esc(r.why||'')+'</p>'+(r.merge_into?'<p><b>Merge into:</b> '+esc(r.merge_into)+'</p>':'')+'<p><span class="pl-pill">PLANNED, NOT PLACED</span></p>';
    return row(sum(esc(r.name)+' '+callTag(r.call),esc(r.platform)+'<br>'+flags(r),r.notional!=null?k(r.notional):'',r.pct!=null?pc(r.pct,2)+' of book':''),body)}).join('');
  h+=sec('Planned tickets','('+((P.planned||[]).length+1)+')',plan,false);

  // end state
  var es='<table class="sz-t"><tr><th>#</th><th>Name</th><th>Where</th><th class="r">About</th></tr>'+(P.end_state||[]).map(function(e,i){return '<tr><td>'+(i+1)+'</td><td><b>'+esc(e.name)+'</b><br><small>'+esc(e.role)+'</small></td><td>'+esc(e.platform)+'</td><td class="r">'+(e.usd!=null?k(e.usd):'n/a')+'<br><small>'+(e.pct!=null?pc(e.pct)+' of book':'')+'</small></td></tr>'}).join('')+'</table>'+
    '<p class="pl-sub" style="margin-top:8px"><b>'+(P.end_state||[]).length+' names, about '+k(P.end_state_total)+'.</b> This is a proposal, not a decision. It leaves out the '+C.adriano+' Adriano names ('+(C.adriano_names||[]).map(esc).join(', ')+') (Pablo decides on them since Dec 18), and adds nothing for CLS, FIX, TSM, HOOD, VVV or the lottery tokens. '+esc(P.tail_note||'')+'</p>'+
    '<h3>Fewer platforms (proposal)</h3><ul style="margin:0;padding-left:18px;font-size:13.5px;line-height:1.45">'+(P.platform_proposal||[]).map(function(x){return '<li>'+esc(x)+'</li>'}).join('')+'</ul>';
  h+=sec('Proposed end state','('+(P.end_state||[]).length+' names)',es,false);

  // freed vs deploy
  var fd='<h3>Freed now (own holdings)</h3>'+Object.keys(F.now||{}).map(function(n){return '<div class="pl-row"><div class="pl-l"><b>'+esc(n==='LOTTERY'?'Lottery and dust tokens':n)+'</b>'+(n==='ETH'?'<small>already being sold down to about 2 ETH</small>':n==='HOOD'?'<small>loss sale: Adriano’s OK first</small>':'')+'</div><div class="pl-r"><b>'+k(F.now[n])+'</b></div></div>'}).join('')+
   '<h3>Could be freed from names Adriano bought (Pablo decides)</h3>'+Object.keys(F.adriano||{}).map(function(n){return '<div class="pl-row"><div class="pl-l"><b>'+esc(n)+'</b></div><div class="pl-r"><b>'+k(F.adriano[n])+'</b></div></div>'}).join('')+
   '<h3>To deploy</h3>'+[['NU to 700 shares',(Dp.items||{}).NU],['HYPE to 250',(Dp.items||{}).HYPE],['SPCX to about 170 (beyond the 40-share bid)',(Dp.items||{}).SPCX_beyond_bid],['CRDO put backing (tied up, not spent)',(Dp.items||{}).CRDO_put_collateral]].map(function(x){return '<div class="pl-row"><div class="pl-l"><b>'+esc(x[0])+'</b></div><div class="pl-r"><b>'+k(x[1])+'</b></div></div>'}).join('')+
   '<p class="pl-sub" style="margin-top:8px">Check: new money '+k(CC.new_money)+' + put backing '+k(CC.put_backing)+' + resting bids that stay '+k(CC.bids_kept)+' = '+k(CC.need)+'. Cash today is '+k(CC.cash)+' (net of margin debits) plus '+k(CC.freed)+' freed.</p>';
  h+=sec('Dollars freed vs deployed','',fd,false);

  // method
  var R=P.rules||{};
  h+=sec('How this was measured','',
   '<ul style="margin:0;padding-left:18px;font-size:13.5px;line-height:1.5"><li>Every number comes from the live book (all venues) and Hyperliquid, read-only. Nothing is placed or changed.</li><li><b>Good outcome:</b> a move to the house fair value when the house has one above the price (capped at +50%), otherwise a '+Math.round(R.default_move*100)+'% move. Short puts: the premium still left. CRDO calls: a model estimate, not a quote.</li><li><b>Flags:</b> good outcome under '+m(R.min_good_usd)+', or under '+R.min_pct_book+'% of the book.</li><li><b>Size-ups</b> stay inside the risk guides: about '+R.risk_pct_book+'% of the book at risk to the cut, a run cap of '+R.run_cap_pct_book+'% of the book, and a '+R.profit_lo/1000+'k–'+R.profit_hi/1000+'k profit target on active trades.</li><li>Core is never cut on a kill line. ALAB is never sold at a loss. PONS is kept. Since Dec 18 Pablo decides on Adriano-bought names too; PONS is kept.</li><li>Stops are mental levels only.</li></ul>',false);
  h+='<p class="pl-foot"><a href="plan.html">The plan</a><a href="sleeves.html">Sleeves</a><a href="pace.html">Goal pace</a><a href="charts.html">Charts</a></p></div>';
  main.innerHTML=h;
}
function load(){return fetch('sizing.json?b='+Date.now(),{cache:'no-store'}).then(function(r){return r.ok?r.json():null}).catch(function(){return null}).then(render)}
load();
document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-refresh]');if(b)setTimeout(load,1500)});
})();
