/* sleeves.20261212b.js: Sleeves page (sleeves.html). Dec 12, 2026.
   One page, five tabs: Core, Active picks, Put Sleeve, Active Perps & Shorts, Tail-Risk.
   Live: book.json (positions, cash), buynow-rank.json (board scores and lines), watchlist.json (fresh names),
   engine.json (order count fallback), projections-2028.json (Oct 2028 model per sleeve), and the public
   Hyperliquid info API (resting orders on main + xyz, xyz marks and funding). Read-only: nothing here places trades. */
(function(){
'use strict';
function $(s,r){return (r||document).querySelector(s)}
function get(u){return fetch(u+(u.indexOf('?')<0?'?':'&')+'_='+Date.now(),{cache:'no-store'}).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}
function hl(body){return fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function m(v,sign){if(v==null||isNaN(v))return 'n/a';var a=Math.abs(v);var s='$'+(a>=100?Math.round(a).toLocaleString('en-US'):a.toFixed(2));return v<0?'−'+s:(sign&&v>0?'+'+s:s)}
function k(v,sign){if(v==null||isNaN(v))return 'n/a';var a=Math.abs(v);var s=a>=1e6?'$'+(a/1e6).toFixed(2)+'M':a>=1e3?'$'+(a>=1e4?Math.round(a/1e3):(a/1e3).toFixed(1))+'k':'$'+Math.round(a);return v<0?'−'+s:(sign&&v>0?'+'+s:s)}
function px(v){if(v==null||isNaN(v))return 'n/a';return '$'+(v>=1000?Math.round(v).toLocaleString('en-US'):v>=10?(+v).toFixed(2):String(+(+v).toPrecision(4)))}
function pc(v,d){if(v==null||isNaN(v))return 'n/a';return (+v).toFixed(d==null?1:d)+'%'}
var PLANNED='<span class="sv-planned">Planned — not placed</span>';
var MODEL='<span class="sv-model">Model assumptions, not guarantees</span>';

var SLEEVES=[
  {id:'core',key:'Core',name:'Core',tlo:52,thi:58,tlabel:'~55%',blurb:'The long-term holds. Held through noise.'},
  {id:'board',key:'Board',name:'Active picks',tlo:17,thi:20,tlabel:'17–20%',blurb:'Active picks: smaller positions we add to over time on the best-scored names.'},
  {id:'puts',key:'Puts',name:'Put Sleeve',tlo:10,thi:12,tlabel:'~11%',blurb:'Get paid to wait for our prices.'},
  {id:'perps',key:'Perp',name:'Active Perps & Shorts',tlo:8,thi:9,tlabel:'8–9%',blurb:'Two-way trades on Hyperliquid with hard stops.'},
  {id:'tail',key:'Tail',name:'Tail-Risk & Family Prep',tlo:5,thi:7,tlabel:'5–7%',blurb:'Pays in a crisis; gains fund real-world family prep.'}
];
var CORE={TSLA:1,BTC:1,SOL:1,TAO:1,HYPE:1,SPCX:1,AVGO:1};
var TAILSYM={PHYS:1,GLD:1,IAU:1,SLV:1,PSLV:1,XLE:1,USO:1,DBA:1,HYG:1,QQQ:1,SPY:1,TLT:1};
var CASHSYM={USDC:1,USD:1,USDT:1,USDG:1,PYUSD:1,DAI:1};
// Dec 14: every name's role and status come from the master plan (plan-config.json names). No hardcoded exit lists.
var CHALLENGED={};
var MROLE={},MSTAT={},MALIAS={};
function loadMaster(pc){var N=(pc&&pc.names)||{};Object.keys(N).forEach(function(t){if(t.charAt(0)==='_')return;MROLE[t]=N[t].role;MSTAT[t]=N[t].status;(N[t].aliases||[]).forEach(function(a){MALIAS[String(a).toUpperCase()]=t})});
  var c=Object.keys(MROLE).filter(function(t){return MROLE[t]==='core'});if(c.length){for(var k0 in CORE)delete CORE[k0];c.forEach(function(t){CORE[t]=1})}}
function roleOf(t){return MROLE[MALIAS[t]||t]}
var TAB='core';
var ACCT={etrade:'E*TRADE',robinhood:'Robinhood',coinbase:'Coinbase',hyperliquid:'Hyperliquid',evm_hl_spot:'Hyperliquid',solana1:'Solana wallet',solana2:'Solana wallet'};
function acctName(a){return ACCT[a]||(/^evm/.test(a)?'Wallet':a)}

function base(sym){return String(sym||'').replace(/\s*\((staked)\)/i,'').replace(/-PERP$/,'').replace(/^W(ETH)$/,'$1').split(' ')[0].toUpperCase()}
function opt(sym){var r=/^([A-Z.]+)\s+(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/.exec(String(sym||''));if(!r)return null;return {u:r[1],exp:'20'+r[2]+'-'+r[3]+'-'+r[4],cp:r[5],strike:+r[6]/1000}}
function dte(iso){var t=Date.UTC(+iso.slice(0,4),+iso.slice(5,7)-1,+iso.slice(8,10));return Math.round((t-Date.now())/864e5)}
var MONS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function mdy(iso){return MONS[+iso.slice(5,7)-1]+' '+(+iso.slice(8,10))+', '+iso.slice(0,4)}

function classify(b){
  var S={core:{rows:{},mv:0},board:{rows:{},mv:0},puts:{rows:[],mv:0,coll:0},perps:{rows:[],mv:0},tail:{rows:{},mv:0},dead:{rows:{},mv:0},chal:{rows:{},mv:0},cash:0};
  function add(bucket,key,p,acct){var r=bucket.rows[key]||(bucket.rows[key]={t:key,mv:0,qty:0,parts:[]});r.mv+=+p.mv||0;r.qty+=+p.qty||0;r.parts.push(acct);bucket.mv+=+p.mv||0}
  Object.keys(b.positions||{}).forEach(function(ac){(b.positions[ac]||[]).forEach(function(p){
    var sym=String(p.symbol||''), mv=+p.mv||0;
    if(p.kind==='cash'||p.kind==='fiat'||CASHSYM[base(sym)]){S.cash+=mv;return}
    if(p.kind==='perp'){S.perps.rows.push({t:base(sym),side:p.side,qty:+p.qty,entry:+p.entry,mark:+p.mark,upl:+p.uPnL,liq:+p.liq,lev:p.leverage,margin:+p.margin,notional:+p.notional||Math.abs(p.qty*p.mark),acct:ac});return}
    if(p.kind==='option'){var o=opt(sym);
      if(o&&o.cp==='P'&&p.qty<0){S.puts.rows.push({u:o.u,exp:o.exp,strike:o.strike,qty:p.qty,mark:+p.mark,mv:mv,cost:+p.cost_basis,upl:+p.uPnL,acct:ac,coll:o.strike*100*Math.abs(p.qty)});S.puts.mv+=mv;S.puts.coll+=o.strike*100*Math.abs(p.qty);return}
      if(o&&(roleOf(o.u)==='exiting'||roleOf(o.u)==='waiting_on_adriano')){add(S.dead,o.u,p,ac);return}
      if(o&&CORE[o.u]){add(S.core,o.u,p,ac);return}
      add(S.board,o?o.u:sym,p,ac);return}
    var t=base(sym);
    if(/^JUPSOL/.test(t))t='SOL';
    if(CORE[t]){add(S.core,t,p,ac);return}
    if(TAILSYM[t]){add(S.tail,t,p,ac);return}
    var full=String(sym).toUpperCase(); if(MALIAS[full])t=MALIAS[full];
    var rl=roleOf(t);
    if(rl==='board'||rl==='kept'||rl==='new'){add(S.board,t,p,ac);return}
    if(rl==='exiting'||rl==='waiting_on_adriano'){add(S.dead,t,p,ac);return}
    if(p.kind==='stock'){add(S.board,t,p,ac);return}
    if(mv>0.5)add(S.dead,'Lottery & dust',p,ac);
  })});
  return S;
}

function strip(P,key,id,today){
  if(!P||!P.scen)return '';
  function end(s){var x=P.scen[s]&&P.scen[s].sleeves[key];return x&&x.path?x.path[x.path.length-1]:(x?x.end:null)}
  var st=P.starts[key];
  var cells=[['Base','#0f6e6e'],['Bull','#1e8a4c'],['Crisis','#c62828']].map(function(r){var e=end(r[0]);return '<div class="ts-c"><small><i style="background:'+r[1]+'"></i>'+r[0]+'</small><b>'+k(e)+'</b><span>'+(e/st).toFixed(2)+'× model start</span></div>'}).join('');
  return '<div class="sv-strip"><div class="ts-h"><b>Oct 2028 target</b>'+MODEL+'</div><div class="ts-row"><div class="ts-c ts-now"><small>Today</small><b>'+k(today)+'</b><span>model start '+k(st)+'</span></div><span class="ts-arrow" aria-hidden="true">→</span>'+cells+'</div><a class="sv-link" href="pace.html#projections&sleeve='+id+'">See the full '+esc(SLEEVES.filter(function(s){return s.id===id})[0].name)+' projection →</a></div>';
}
function row(main,sub,right,rsub,cls){return '<div class="sv-r'+(cls?' '+cls:'')+'"><div class="sv-rl"><b>'+main+'</b>'+(sub?'<small>'+sub+'</small>':'')+'</div><div class="sv-rr"><b>'+right+'</b>'+(rsub?'<small>'+rsub+'</small>':'')+'</div></div>'}

function render(D){
  var b=D.book, bn=D.rank, wl=D.watch, P=D.proj, en=D.engine;
  var main=$('main');
  if(!b||!b.totals){main.innerHTML='<section class="card wide">Could not load the book. Try Refresh.</section>';return}
  var book=+b.totals.book_usd, S=classify(b);
  var etCash=(b.totals.cash_breakdown||{}).etrade;
  var hlPool=(b.hl_live&&b.hl_live.pool_usd)||b.hl_account_value||0;
  var act={core:S.core.mv,board:S.board.mv,puts:S.puts.coll,perps:hlPool,tail:S.tail.mv};
  var rank={};((bn&&bn.top)||[]).concat((bn&&bn.rest)||[]).forEach(function(x){rank[x.t]=x});
  var buyNow=((bn&&bn.top)||[]).filter(function(x){return x.status==='buy'});
  var orders=D.orders; // null = live fetch failed
  var nOrders=orders?orders.length:(en&&en.orders?en.orders.count:null);
  var putCashShort=S.puts.coll-Math.max(0,etCash||0);
  var PL=D.plan||null,NM=(PL&&PL.names)||null;
  function status(s){var p=act[s.id]/book*100;
    if(s.id==='tail')return act.tail>1?(p<s.tlo?['Needs cash','warn']:['On target','ok']):['Not funded yet','mute'];
    if(s.id==='puts')return ['On target','ok'];
    if(s.id==='perps')return ['Action ready','act'];
    if(s.id==='board')return buyNow.some(function(x){return !CORE[x.t]})?['Action ready','act']:(p<s.tlo?['Needs cash','warn']:['On target','ok']);
    return (p>=s.tlo-3&&p<=s.thi+5)?['On target','ok']:(p<s.tlo?['Needs cash','warn']:['Over target','warn']);}
  var cards=SLEEVES.map(function(s){var st=status(s),p=act[s.id]/book*100;
    return '<button type="button" class="sv-card'+(s.id===TAB?' on':'')+'" data-tab="'+s.id+'"><span class="sv-cn">'+esc(s.name)+'</span><b>'+k(act[s.id])+'</b><span class="sv-cp">'+pc(p,0)+' of book · target '+esc(s.tlabel)+'</span><span class="sv-pill sv-'+st[1]+'">'+esc(st[0])+'</span></button>'}).join('');

  // ---------- CTA ----------
  var cta, ctaBtn;
  var cta0=PL&&PL.cta&&PL.cta[0]&&PL.cta[0].text;
  var cta='<b>No cash move is needed.</b> Small margin debits on the puts are fine (Dec 13); cash moves only if a put nears its strike and assignment looks likely.'+(cta0?' Next: '+esc(cta0):' Next: the planned shorts and board starters, each one approved by you first.');
  var ctaBtn='<a class="ac-btn pri" href="sizing.html">Open Sizing</a>';
  var head='<section class="pagehead"><h1>Sleeves</h1><p>Five sleeves, one book of '+k(book)+'. Tap a sleeve to manage it. '+esc(b.as_of_et?'Book as of '+b.as_of_et+'.':'')+'</p>'+(NM?'<p class="note">Held today: <b>'+NM.held_total+' names</b> ('+NM.core+' core, '+NM.board+' board or put, '+NM.kept+' kept, '+NM.exiting+' on the exit list). Exit-list names ARE counted; the '+NM.lottery_tokens+' lottery and dust tokens are not. Target '+NM.target_lo+'–'+NM.target_hi+'. <a href="sizing.html">See Sizing</a>.</p>':'')+'</section>'+
    '<section class="sv-cta"><span class="sv-k">Next step</span><p>'+cta+'</p><div class="sv-btns">'+ctaBtn+'<a class="ac-btn" href="pace.html#projections">Oct 2028 projections</a></div></section>'+
    '<div class="sv-cards" role="tablist" aria-label="Sleeves">'+cards+'</div>';

  // ---------- Tab 1: Core ----------
  var coreOrder=['TSLA','BTC','SOL','AVGO','TAO','HYPE','SPCX'];
  var coreRows=coreOrder.map(function(t){var r=S.core.rows[t];
    if(t==='SPCX'){var spx=(S.perps&&S.perps.rows||[]).filter(function(x){return x.t==='SPCX'})[0];return row('SPCX',spx?('Priority build · '+spx.qty+' on the Hyperliquid perp'):'Priority build','Build','on dips or a weekly buy signal; new money only','sv-prio');}
    if(t==='AVGO'&&!r){var pr=S.puts.rows.filter(function(x){return x.u==='AVGO'})[0],pp=S.perps.rows.filter(function(x){return x.t==='AVGO'})[0];
      return row('AVGO','No shares. The Jan 15, 2027 $340 put was closed on Dec 24'+(pp?' · '+pp.qty+' on the Hyperliquid long':''),'Core','held through the perp')}
    if(!r)return '';
    var rk=rank[t];return row(esc(t),(rk?'Score '+rk.score+' · ':'')+r.parts.map(acctName).filter(function(v,i,a){return a.indexOf(v)===i}).join(', '),k(r.mv),pc(r.mv/book*100)+' of book')}).join('');
  var tabCore='<div class="sv-intro"><p>'+esc(SLEEVES[0].blurb)+' Target '+SLEEVES[0].tlabel+' of the book; today '+pc(S.core.mv/book*100)+' ('+k(S.core.mv)+').</p></div>'+
    '<section class="card wide"><h2>What we hold</h2><div class="sv-list">'+coreRows+'</div>'+
    '<details class="calm-d"><summary>Core rules</summary><ul class="plain"><li>Never sold on kill lines. The only exit is a weekly close down 80%.</li><li>New money only: core is never sold just to meet the 55% cap. Any single name tops out near 25%.</li><li>Adds come on deep value or a major buy signal. TSLA gets no new money at today\'s price.</li></ul></details></section>'+
    strip(P,'Core','core',S.core.mv);

  // ---------- Tab 2: Board ----------
  var held=Object.keys(S.board.rows).map(function(t){var r=S.board.rows[t];var rk=rank[t];
    return row(esc(t),(rk?'Score '+rk.score+(rk.cut?' · cut line '+px(rk.cut):''):'Held')+(t==='ALAB'?' · never closed at a loss':''),k(r.mv),pc(r.mv/book*100)+' of book')}).join('')||'<p class="note">No board stocks held.</p>';
  var theme={NVDA:'AI chips',TSM:'AI chips',MU:'Memory'};
  var top=['NVDA','TSM','MU'].map(function(t){var x=rank[t];if(!x)return '';
    var lvl=x.status==='buy'?'Buy signal now'+(x.buy1?' at '+px(x.buy1):''):(x.buy1?'First buy '+px(x.buy1):'Waiting for a weekly buy signal');
    return row(esc(t)+' <em class="sv-th">'+theme[t]+'</em>','Score '+x.score+' · price '+px(x.px)+(x.cut?' · cut line '+px(x.cut):''),lvl,x.status==='buy'?'':'wait')}).join('');
  var fresh=['CRDO','CLS','FIX','CEG','NU','KTOS'].map(function(t){var w=((wl&&wl.names)||[]).filter(function(n){return n.ticker===t})[0];if(!w)return '';
    var th=((/Theme:\s*([^.]+)\./.exec(w.notes||'')||[])[1]||'').replace(/\s*\(.*$/,'');var lv=String(w.levels||'').replace(/\s*-\s*PLANNED, NOT PLACED/i,'');
    var zone=(/in \$([\d,.\-–]+) zone/.exec(lv)||[])[1];var sh=(/Starter (\d+) sh \(~?(\$[\d.]+k)/.exec(lv)||[]);
    return row(esc(t)+(th?' <em class="sv-th">'+esc(th)+'</em>':''),(sh[1]?'Starter '+sh[1]+' shares (~'+sh[2]+')':'Starter')+(zone?' in the $'+esc(zone)+' zone':'')+' · cut: '+esc(String(w.stop||'').replace(/^Weekly close\s*/i,'weekly close ')),'New · Sunday score','needs 60+ to buy')}).join('');
  var tabBoard='<div class="sv-intro"><p>'+esc(SLEEVES[1].blurb)+' Target '+SLEEVES[1].tlabel+'; today '+pc(S.board.mv/book*100)+' ('+k(S.board.mv)+').</p></div>'+
    '<section class="card wide"><h2>What we hold</h2><div class="sv-list">'+held+'</div></section>'+
    '<section class="card wide"><h2>Next up on the board '+PLANNED+'</h2><p class="note" style="margin-top:0"><b>One rule:</b> at most 1–2 names per theme. Starters are quarter seats while the market threat is Caution.</p>'+
    '<h3 class="sv-h3">Top-scored names</h3><div class="sv-list">'+top+'</div>'+
    '<h3 class="sv-h3">Six fresh names (scored Sunday)</h3><div class="sv-list">'+fresh+'</div>'+
    '<details class="calm-d"><summary>How a name earns a seat</summary><ul class="plain"><li>Score 60+ and a house review first.</li><li>A name 25%+ under fair value with a sector catalyst gets a quarter-seat starter right away; the rest waits for a weekly buy signal or a dip.</li><li>A weekly close under the cut line ends the trade. All levels here are planned, not placed.</li></ul></details></section>'+
    strip(P,'Active picks','board',S.board.mv);

  // ---------- Tab 3: Puts ----------
  var putRows=S.puts.rows.map(function(r){var d=dte(r.exp),prem=Math.abs(r.cost)*100*Math.abs(r.qty),now=Math.abs(r.mark)*100*Math.abs(r.qty),got=prem?(1-now/prem)*100:null;
    return row(esc(r.u)+' '+px(r.strike)+' put',mdy(r.exp)+' · '+d+' days left · backs '+k(r.coll),got!=null?pc(got,0)+' of max profit':m(r.mv),(got!=null&&got>=50?'<span class="sv-go">In the 50–80% buy-back zone</span>':'buy back at 50–80%'))}).join('')||'<p class="note">No short puts open.</p>';
  var cap=book*0.05;
  var cands=[['NVDA',rank.NVDA&&rank.NVDA.cut],['MU',rank.MU&&rank.MU.cut],['TSM',rank.TSM&&rank.TSM.cut],['CEG',190],['NU',10],['CRDO',70]].map(function(c){if(!c[1])return '';var coll=c[1]*100,ok=coll<=cap;
    return row(esc(c[0])+' put at or under '+px(c[1]),'30–100 days out · 1 contract backs '+k(coll),ok?'Fits':'Too big',ok?'under the 5% cap':'1 contract is over the 5% cap ('+k(cap)+')')}).join('');
  var tabPuts='<div class="sv-intro"><p>'+esc(SLEEVES[2].blurb)+' Target about $50–60k of put backing ('+SLEEVES[2].tlabel+'). Today the open puts could buy '+k(S.puts.coll)+' of stock.</p></div>'+
    (etCash!=null&&etCash<S.puts.coll?'<div class="sv-alert"><b>Cash check:</b> E*TRADE cash is '+m(etCash)+' against '+k(S.puts.coll)+' of put backing, so the puts partly use margin. That is fine for now (your Dec 13 call). Move USDC over only if a put nears its strike and assignment looks likely.</div>':'')+
    '<section class="card wide"><h2>Open puts</h2><div class="sv-list">'+putRows+'</div></section>'+
    '<section class="card wide"><h2>Put candidates '+PLANNED+'</h2><div class="sv-list">'+cands+'</div>'+
    '<details class="calm-d"><summary>Put rules</summary><ul class="plain"><li>About 5% of the book or less backing each name (~'+k(cap)+').</li><li>30–100 days out; strike at or below the name\'s buy or cut line.</li><li>Small margin debits are fine (Dec 13); move cash only if a put nears its strike. Assignment must be a price we are happy to own.</li><li>Buy back at 50–80% of max profit, then sell again.</li></ul></details></section>'+
    strip(P,'Puts','puts',S.puts.coll);

  // ---------- Tab 4: Perps ----------
  var posRows=S.perps.rows.map(function(r){return row(esc(r.t)+' '+esc(r.side||''),r.qty+' at '+px(r.entry)+' · mark '+px(r.mark)+' · '+(r.lev?r.lev+'× · ':'')+'liquidation '+px(r.liq),m(r.upl,true),'open gain/loss')}).join('')||'<p class="note">No open perps.</p>';
  var ordRows;
  if(orders){ordRows=orders.length?orders.map(function(o){var side=o.side==='B'?'Buy':'Sell';var trig=o.isTrigger||/stop|take/i.test(o.orderType||'');
      return row(esc(String(o.coin).replace(/^xyz:/,''))+(String(o.coin).indexOf('xyz:')===0?' <em class="sv-th">stock perp</em>':''),side+' '+o.sz+(o.reduceOnly?' · closes position':'')+(trig?' · '+esc(o.orderType):''),trig?'trigger '+px(+o.triggerPx):px(+o.limitPx),side==='Buy'?'bid':'offer')}).join(''):'<p class="note">No resting orders.</p>'}
  else ordRows='<p class="note">Live order check did not load'+(nOrders!=null?'; last engine count: '+nOrders+' orders':'')+'. Try Refresh.</p>';
  var SH=[{t:'ORCL',e:101.5,z:'$100.50–$103.80',s:104.8,u:300,n:30.5,r:990,t1:92.3,t2:86},{t:'NBIS',e:94.5,z:'$92.80–$96.50',s:100.6,u:160,n:15.1,r:976,t1:75.6,t2:66},{t:'CRWV',e:46.5,z:'$45.50–$47.90',s:49.5,u:330,n:15.3,r:990,t1:37.4,t2:32.2}];
  var ctx=D.ctx||{};
  var shortRows=SH.map(function(x){var c=ctx['xyz:'+x.t],mk=c?+c.markPx:null,fd=c?(+c.funding)*24*365*100:null;var away=mk?(x.e/mk-1)*100:null;
    return row(esc(x.t)+' short','Sell '+x.u+' at '+px(x.e)+' (zone '+x.z+') · stop '+px(x.s)+' · targets '+px(x.t1)+' / '+px(x.t2)+' · ~'+m(x.r)+' risk',mk?px(mk):'—',mk?(away>0?'needs a '+pc(away)+' pop to the entry':'in or above the entry zone')+(fd!=null?' · funding '+(fd>=0?'pays shorts ':'costs shorts ')+pc(Math.abs(fd))+'/yr':''):'live mark unavailable')}).join('');
  var tabPerps='<div class="sv-intro"><p>'+esc(SLEEVES[3].blurb)+' Target ~$40k ('+SLEEVES[3].tlabel+'). The Hyperliquid pool holds '+k(hlPool)+' today. No move to E*TRADE is planned.</p></div>'+
    '<section class="card wide"><h2>Open positions</h2><div class="sv-list">'+posRows+'</div></section>'+
    '<section class="card wide"><h2>AI-losers short triggers '+PLANNED+'</h2><p class="note" style="margin-top:0">Debt-heavy AI infrastructure names. About $1k risk each with a hard stop; Perp Desk sets final leverage. These levels are a Dec 12 sketch with no source file and were not re-checked, so confirm them against the live price before any ticket. If all three fill, total risk is about $3k.</p><div class="sv-list">'+shortRows+'</div>'+
    '<details class="calm-d"><summary>Why these three</summary><ul class="plain"><li>ORCL: huge debt load and heavy OpenAI exposure. Wait for a pop into the zone.</li><li>NBIS and CRWV: levered GPU renters already down hard. Short only on a bounce, never into a flush.</li><li>IREN is watch-only (reward too small for the risk). Skip WULF and NCLD: shorts pay heavy funding there.</li></ul></details></section>'+
    '<section class="card wide"><details class="calm-d" style="margin-top:0;border-top:0;padding-top:0"><summary>Resting orders on Hyperliquid ('+(orders?orders.length+' live, main + stock perps':'check pending')+')</summary><div class="sv-list" style="margin-top:8px">'+ordRows+'</div><p class="note">Read live from Hyperliquid across both markets (crypto and stock perps).</p></details></section>'+
    strip(P,'Perp','perps',hlPool);

  // ---------- Tab 5: Tail ----------
  var tailHeld=Object.keys(S.tail.rows).map(function(t){var r=S.tail.rows[t];return row(esc(t),'Held',k(r.mv),pc(r.mv/book*100)+' of book')}).join('');
  var C=P&&P.scen&&P.scen.Crisis;
  var tabTail='<div class="sv-intro"><p>'+esc(SLEEVES[4].blurb)+' Target ~$25k–$35k ('+SLEEVES[4].tlabel+'). '+(S.tail.mv>1?'Today '+k(S.tail.mv)+'.':'<b>Not funded yet.</b>')+'</p></div>'+
    (tailHeld?'<section class="card wide"><h2>What we hold</h2><div class="sv-list">'+tailHeld+'</div></section>':'')+
    '<section class="card wide"><h2>The blueprint '+PLANNED+'</h2><div class="sv-two"><div class="sv-box"><b>Hard assets · ~65%</b><span>~$18k–$22k · never expires worthless</span><ul class="plain"><li>Gold (PHYS or GLD) plus coins in hand</li><li>Silver (SLV)</li><li>Energy (XLE) for war, supply shocks and inflation</li></ul></div>'+
      '<div class="sv-box"><b>Crisis rockets · ~35%</b><span>~$8k–$12k · 5×–15× if a crisis hits</span><ul class="plain"><li>6–12 month crash puts on junk bonds (HYG) and the Nasdaq (QQQ)</li><li>Long-dated TLT puts if long-term rates spike</li><li>Small covered calls on the metals help pay for the puts</li></ul></div></div></section>'+
    '<section class="card wide"><h2>Family-prep harvest sweep</h2><p class="note" style="margin-top:0">When this sleeve books a big win (+50% on metals or energy, or 3× on a crisis put), 30%–50% of the profit leaves the market for real-world family resilience. Ark scopes and prices the shopping list.</p>'+
      '<div class="sv-list">'+row('Realized gains so far','Sleeve not funded yet','$0','')+row('Swept to family prep','30%–50% of each big win','$0','')+'</div></section>'+
    (C?'<div class="sv-callout"><b>Why it is worth it:</b> in the Crisis model the hedged book ends near <b>'+k(C.end)+'</b> vs <b>'+k(P.unhedged_crisis)+'</b> unhedged, a <b>'+k(C.end-P.unhedged_crisis)+'</b> cushion, plus <b>'+k(C.swept[C.swept.length-1])+'</b> already swept to family prep. '+MODEL+'</div>':'')+
    strip(P,'Tail','tail',S.tail.mv);

  // ---------- Cleanup ----------
  var deadKeys=Object.keys(S.dead.rows).sort(function(a,b2){return S.dead.rows[b2].mv-S.dead.rows[a].mv});
  var deadRows=deadKeys.map(function(t){var r=S.dead.rows[t];return row(esc(t)+(roleOf(t)==='waiting_on_adriano'?' <em class="sv-th">bought by Adriano</em>':''),esc(MSTAT[t]||'No role in the plan. Clear on strength; any loss sale waits for Adriano.'),k(r.mv),'')}).join('')+
    Object.keys(S.chal.rows).map(function(t){var r=S.chal.rows[t];return row(esc(t)+' <em class="sv-th">challenged</em>',esc(CHALLENGED[t]),k(r.mv),'')}).join('');
  var cleanup='<section class="card wide sv-dead"><details><summary><b>Exiting, and bought by Adriano</b> <span>'+k(S.dead.mv)+''+(S.chal.mv>1?' + '+k(S.chal.mv)+' challenged':'')+'</span></summary>'+
    '<p class="note">Names outside the five sleeves. Exiting names are sold down by hand. '+PLANNED+'. Since Dec 18 Pablo decides on holdings Adriano bought too; PONS is kept.</p><div class="sv-list">'+deadRows+'</div></details></section>';

  var tabs={core:tabCore,board:tabBoard,puts:tabPuts,perps:tabPerps,tail:tabTail};
  main.innerHTML=head+SLEEVES.map(function(s){return '<div class="sv-tab" id="tab-'+s.id+'" role="tabpanel" data-panel="'+s.id+'"'+(s.id===TAB?'':' hidden')+'><h2 class="sv-tabh">'+esc(s.name)+'</h2>'+tabs[s.id]+'</div>'}).join('')+cleanup;
}
function setTab(id,scroll){if(!SLEEVES.some(function(s){return s.id===id}))return;TAB=id;
  document.querySelectorAll('.sv-card').forEach(function(c){c.classList.toggle('on',c.dataset.tab===id);c.setAttribute('aria-selected',c.dataset.tab===id?'true':'false')});
  document.querySelectorAll('.sv-tab').forEach(function(p){p.hidden=p.dataset.panel!==id});
  try{history.replaceState(null,'','#'+id)}catch(e){}
  if(scroll){var t=$('#tab-'+id);if(t)t.scrollIntoView({behavior:'smooth',block:'start'})}}
var h=(location.hash||'').replace('#','');if(SLEEVES.some(function(s){return s.id===h}))TAB=h;
document.addEventListener('click',function(e){var t=e.target.closest&&e.target.closest('[data-tab]');if(t&&t.closest('main')){e.preventDefault();setTab(t.dataset.tab,!t.classList.contains('sv-card'))}});
window.addEventListener('hashchange',function(){var x=(location.hash||'').replace('#','');if(x&&x!==TAB)setTab(x)});
function addr(b){var v=(b.venue_pnl&&b.venue_pnl.venues||[]).filter(function(x){return x.id==='hyperliquid'})[0];return v&&/^0x[0-9a-fA-F]{40}$/.test(v.account||'')?v.account:null}
function load(){
  return Promise.all([get('book.json'),get('buynow-rank.json'),get('watchlist.json'),get('projections-2028.json'),get('engine.json'),get('plan-now.json'),get('plan-config.json')]).then(function(a){
    loadMaster(a[6]);
    var D={book:a[0],rank:a[1],watch:a[2],proj:a[3],engine:a[4],plan:a[5],orders:null,ctx:null};
    render(D);
    var u=D.book&&addr(D.book);
    return Promise.all([u?hl({type:'frontendOpenOrders',user:u}):null,u?hl({type:'frontendOpenOrders',user:u,dex:'xyz'}):null,hl({type:'metaAndAssetCtxs',dex:'xyz'})]).then(function(r){
      if(Array.isArray(r[0])&&Array.isArray(r[1]))D.orders=r[0].concat(r[1]);
      if(Array.isArray(r[2])&&r[2][0]&&r[2][0].universe){D.ctx={};r[2][0].universe.forEach(function(x,i){D.ctx[x.name]=r[2][1][i]})}
      var y=window.scrollY;render(D);window.scrollTo(0,y);
    });
  });
}
document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-refresh]');if(!b)return;e.preventDefault();b.disabled=true;b.textContent='Refreshing…';load().then(function(){b.disabled=false;b.textContent='Refresh'})});
load();
})();
