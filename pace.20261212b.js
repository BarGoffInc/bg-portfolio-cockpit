/* pace.20261212b.js (Dec 12 b: per-sleeve projection filter + #projections&sleeve= deep links; was 20261212a. Dec 12: Monthly pace / Oct 2028 projections tabs, plain labels; was 20261210a): Goal pace tracker (pace.html). Dec 10, 2026.
   Reads the same files the homepage reads: book.json (3-hourly refresh; true_returns + the official 5x goal)
   and daily/nav-series.json (EOD book + external_flows). The daily series is built exactly like the homepage
   "What it's done" chart: from Sep 19, days before today from nav-series, today = live book.
   Three views (toggle):
   1. Flow-adjusted index (default): I = book / money put in since Aug 15 ($451k start + owner adds).
      Owner deposits are flows, not gains, so this is the pace measure. Paths are multiples of this index.
   2. Same index in dollars on today's money-in basis (index x money put in today).
   3. Raw book value in dollars (deposits show up as jumps).
   Paths (monthly compounding, V(t) = V0 x M^(elapsed/total), same formula as the official goal):
   - 2x and 5x by Dec 31, 2028: anchored on the flow-adjusted index on Dec 10, 2026 (the day the ambition was
     set). Targets are 2x / 5x TODAY'S book in raw dollars; in index terms M = target / (I_anchor x money in today),
     which equals 2 or 5 on the anchor day. The anchor index is saved in this browser (localStorage) the first
     time the page sees Dec 10 data; if missing, it is recomputed from the series.
   - Official goal: book.json true_returns.goal, unchanged (5x the Nov 1, 2026 book by Oct 1, 2028). */
(function(){
'use strict';
var ANCHOR_2X5X='2026-12-10', SERIES_FROM='2026-09-19', END_2X5X='2028-12-31';
var MONS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function $(s,r){return (r||document).querySelector(s)}
function get(u){return fetch(u+(u.indexOf('?')<0?'?':'&')+'_='+Date.now(),{cache:'no-store'}).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function m(v,sign){if(v==null||isNaN(v))return 'n/a';var s='$'+Math.abs(Math.round(v)).toLocaleString('en-US');return v<0?'−'+s:(sign?'+'+s:s)}
function k(v,sign){if(v==null||isNaN(v))return 'n/a';var a=Math.abs(v);var s=a>=1e6?'$'+(a/1e6).toFixed(2)+'M':a>=1e3?'$'+Math.round(a/1e3)+'k':'$'+Math.round(a);return v<0?'−'+s:(sign?'+'+s:s)}
function pc(v,sign){if(v==null||isNaN(v))return 'n/a';return (v<0?'−':(sign&&v>0?'+':''))+Math.abs(v).toFixed(1)+'%'}
function etDay(d){var p=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d||new Date());var g=function(t){return (p.find(function(x){return x.type===t})||{}).value};return g('year')+'-'+g('month')+'-'+g('day')}
function D(s){var p=String(s).split('-').map(Number);return Date.UTC(p[0],p[1]-1,p[2])}
function iso(ms){return new Date(ms).toISOString().slice(0,10)}
function days(a,b){return (D(b)-D(a))/864e5}
function md(s){var p=s.split('-');return MONS[+p[1]-1]+' '+(+p[2])+(p[0]!=='2026'?', '+p[0]:'')}
function mdy(s){var p=s.split('-');return MONS[+p[1]-1]+' '+(+p[2])+', '+p[0]}

var view='raw';
try{var sv=localStorage.getItem('bg-pace-view');if(sv&&['index','fadj','raw'].indexOf(sv)>=0)view=sv}catch(e){}
var MODEL=null;

function build(b,nav,ANCHOR){
  var tr=b.true_returns||{}, g=tr.goal||{};
  var startCap=+tr.starting_capital_usd||451000;
  var today=etDay();
  var ser=[];
  if(nav&&nav.points&&nav.points.length){
    var fl={};(nav.external_flows||[]).forEach(function(f){fl[f.day]=(fl[f.day]||0)+(+f.amount_usd||0)});
    var cum=startCap;
    nav.points.forEach(function(p){
      if(!p||!p.day||p.day<'2026-08-15')return;
      if(p.day>'2026-08-15')cum+=fl[p.day]||0;
      if(p.nav_usd!=null)ser.push({day:p.day,nav:p.nav_usd,in:cum,ok:p.day>=(nav.trusted_from||'2026-10-07')});
    });
    ser=ser.filter(function(s){return s.day>=SERIES_FROM&&s.day<today});
  }
  var book=+b.totals.book_usd;
  ser.push({day:today,nav:book,in:+tr.net_contributed_usd||startCap,ok:true,live:true});
  ser.forEach(function(s){s.I=s.in?s.nav/s.in:null});
  function at(day){var r=null;ser.forEach(function(s){if(s.day<=day)r=s});return r}
  var now=ser[ser.length-1], inNow=now.in;

  // anchor for 2x / 5x: pace-anchor.json (fixed Dec 10, 2026 book), else the series/live value on that day
  var a=at(ANCHOR_2X5X)||now, IA=a.I, anchorNav=a.nav;
  if(ANCHOR&&ANCHOR.index>0){IA=+ANCHOR.index;anchorNav=+ANCHOR.book_usd||a.nav}
  var paths=[];
  paths.push({id:'x2',label:'2× path',short:'2×',anchor:ANCHOR_2X5X,IA:IA,M:2*anchorNav/(IA*inNow),end:END_2X5X,color:'#1e8a4c'});
  paths.push({id:'x5',label:'5× path',short:'5×',anchor:ANCHOR_2X5X,IA:IA,M:5*anchorNav/(IA*inNow),end:END_2X5X,color:'#c2410c'});
  if(g.start_value_usd&&g.target_date){
    var gs=at(g.start_date);
    // Anchor on the goal's own start value, so the path equals the cockpit's official path in raw dollars.
    var Ig=(gs&&gs.in)?(+g.start_value_usd)/gs.in:1;
    paths.push({id:'goal',label:'Official 5× goal',short:'Goal',anchor:g.start_date,IA:Ig,M:(+g.target_value_usd)/(Ig*inNow),
      end:g.target_date,color:'#6d28d9',official:{start:+g.start_value_usd,target:+g.target_value_usd,onPath:+g.on_path_value_today_usd,vs:+g.vs_path_usd,req:+g.required_cagr_pct,flowsSince:+g.flows_since_start_usd||0}});
  }
  function flowsAfter(day){return (nav&&nav.external_flows||[]).filter(function(f){return f.day>day}).reduce(function(t,f){return t+(+f.amount_usd||0)},0)}
  paths.forEach(function(p){
    // Raw-dollar path: start dollars x multiple^(elapsed/total). Official uses its own start (Nov 1 book).
    p.startUsd=p.official?p.official.start:anchorNav;
    p.mult=p.official?p.official.target/p.official.start:(p.id==='x2'?2:5);
    p.targetUsd=p.startUsd*p.mult;
    p.usd=function(day){
      if(day<p.anchor)return null;
      var f=day>=p.end?1:days(p.anchor,day)/days(p.anchor,p.end);
      return p.startUsd*Math.pow(p.mult,f);
    };
    // Index path = raw-dollar path / money in (today's money in for future dates).
    p.idx=function(day){var u=p.usd(day);if(u==null)return null;var s=at(day);var inn=(day>today||!s)?inNow:s.in;return u/inn};
    var yrs=Math.max(days(today,p.end),1)/365.25;
    p.progress=p.official?(now.nav-p.official.flowsSince)/p.official.start:now.I/p.IA;           // flow-adjusted growth since the anchor
    p.reqAnnual=(Math.pow(p.M/p.progress,1/yrs)-1)*100;
    p.reqMonthly=(Math.pow(1+p.reqAnnual/100,1/12)-1)*100;
    p.yearsLeft=yrs;
    var pi=p.idx(today);
    p.shouldIdx=pi;
    p.gapIdx=now.I-pi;
  });
  return {ser:ser,now:now,inNow:inNow,startCap:startCap,today:today,paths:paths,goal:g,tr:tr,anchor:{day:ANCHOR_2X5X,I:IA,nav:anchorNav},flowsAfter:flowsAfter,asOf:b.as_of_et||tr.as_of_et||''};
}

// unit conversion for the three views
var M0in=1;
function val(kind,I,usd){ // chart units: index, flow-adjusted $ (index x today's money in), raw $ (path's own dollars)
  if(kind==='index')return I;
  if(kind==='raw'&&usd!=null)return usd;
  return I*M0in;
}
function fmt(kind,v){if(v==null)return 'n/a';return kind==='index'?v.toFixed(3)+'×':k(v)}
function fmtLong(kind,v){if(v==null)return 'n/a';return kind==='index'?v.toFixed(3)+'×':m(v)}

var TAB='pace';
try{if(/proj/i.test(location.hash))TAB='proj';else{var st=localStorage.getItem('bg-pace-tab');if(st==='proj')TAB='proj'}}catch(e){}
var PROJ=null, SCEN='Base';
try{var ss=localStorage.getItem('bg-proj-scen');if(ss)SCEN=ss}catch(e){}

function render(){
  var M=MODEL;if(!M)return;
  M0in=M.inNow;
  var now=M.now;
  var main=$('main');
  var tiles=[];
  var rows=M.paths.map(function(p){
    var should=p.usd(M.today);
    var flowsAfter=p.official?p.official.flowsSince:M.flowsAfter(p.anchor);
    var fa=now.nav-flowsAfter;
    var gap=fa-should, gapPc=(fa/should-1)*100;
    var yrs=p.yearsLeft;
    var reqFa=(Math.pow(p.targetUsd/fa,1/yrs)-1)*100;
    var reqRaw=(Math.pow(p.targetUsd/now.nav,1/yrs)-1)*100;
    tiles.push('<div class="pc-tile"><small><i class="sw" style="background:'+p.color+'"></i>'+esc(p.label)+'</small><b class="'+(Math.abs(gap)<1000?'':(gap<0?'neg':'pos'))+'">'+(Math.abs(gap)<1000?'On pace':k(Math.abs(gap))+(gap<0?' behind':' ahead'))+'</b><span>Needs '+pc(reqFa)+' a year to '+k(p.targetUsd)+' by '+mdy(p.end).replace(/^\w+ \d+, /,function(x){return x})+'</span></div>');
    var sub='';
    if(p.official){
      var rg=now.nav-p.official.onPath;
      sub='<div class="pc-sub">Same check on the raw book, as the Home page shows it: book '+m(now.nav)+' vs should be '+m(p.official.onPath)+', gap '+m(rg,true)+' ('+pc(rg/p.official.onPath*100,true)+'). Cockpit required '+pc(p.official.req)+' a year.</div>';
    } else if(flowsAfter>0.5){
      sub='<div class="pc-sub">Raw book '+m(now.nav)+' includes '+m(flowsAfter)+' of owner deposits since '+mdy(p.anchor)+'.</div>';
    }
    return '<tr><td><i class="sw" style="background:'+p.color+'"></i><b>'+esc(p.label)+'</b><small>from '+mdy(p.anchor)+' ('+k(p.startUsd)+') · target '+k(p.targetUsd)+' by '+mdy(p.end)+'</small></td>'+
      '<td data-l="Where we are">'+m(fa)+'<small>'+(flowsAfter>0.5?'book '+m(now.nav)+' − '+m(flowsAfter)+' deposits':'= book')+'</small></td>'+
      '<td data-l="Should be today">'+m(should)+'</td>'+
      '<td data-l="Gap" class="'+(gap<0?'neg':'pos')+'">'+m(gap,true)+'<small>'+pc(gapPc,true)+'</small></td>'+
      '<td data-l="Needed from here">'+pc(reqFa)+'<small>a year'+(Math.abs(reqRaw-reqFa)>0.05?' · '+pc(reqRaw)+' on raw book':'')+' · '+p.yearsLeft.toFixed(2)+' yrs left</small></td></tr>'+(sub?'<tr class="pc-note"><td colspan="5">'+sub+'</td></tr>':'');
  }).join('');

  var basis='<ul class="plain pc-basis">'+
    '<li><b>Money in since Aug 15, 2026:</b> '+m(M.startCap)+' start + '+m(M.inNow-M.startCap)+' later owner adds = <b>'+m(M.inNow)+'</b>. Deposits are flows, not gains.</li>'+
    '<li><b>Book today:</b> '+m(now.nav)+'. <b>Growth index:</b> book ÷ money in = <b>'+now.I.toFixed(3)+'×</b> ('+pc((now.I-1)*100,true)+' since Aug 15). In dollars on today\'s money-in basis that is '+m(now.I*M.inNow)+'.</li>'+
    '<li><b>2× and 5× paths:</b> targets are 2× and 5× the book on '+mdy(ANCHOR_2X5X)+' ('+m(M.anchor.nav)+'): <b>'+k(2*M.anchor.nav)+'</b> and <b>'+k(5*M.anchor.nav)+'</b> by Dec 31, 2028. The paths start at that book on that day and compound monthly. They are fixed in pace-anchor.json, so later deposits do not move the targets.</li>'+
    '<li><b>Official 5× goal (unchanged):</b> 5× the Nov 1, 2026 book ('+m(M.goal.start_value_usd)+') = <b>'+m(M.goal.target_value_usd)+'</b> by '+mdy(M.goal.target_date||'2028-10-01')+'. That is about '+(M.goal.target_value_usd/M.inNow).toFixed(1)+'× today\'s money in, so it sits above the 5×-today path.</li>'+
    '</ul>';

  var paceTab='<div class="pc-tiles">'+tiles.join('')+'</div>'+
  '<section class="card wide"><div class="pc-top"><h2>Book vs. the goal paths</h2><div class="seg pc-seg" role="group" aria-label="Chart view">'+
    '<button type="button" data-view="raw">Book $</button><button type="button" data-view="fadj">Deposits removed $</button><button type="button" data-view="index">Growth index</button></div></div>'+
    '<div id="pc-chart" class="pc-chart"></div><div class="pc-legend" id="pc-legend"></div>'+
    '<p class="note" id="pc-viewnote"></p></section>'+
  '<section class="card wide"><h2>Where we are today</h2><div class="pc-tablewrap"><table class="rk pc-table"><tr><th>Path</th><th>Where we are</th><th>Should be today</th><th>Gap</th><th>Needed from here</th></tr>'+rows+'</table></div>'+
    '<details class="calm-d"><summary>What these columns mean</summary><p class="note">"Should be today" is where that path sits today. "Where we are" removes owner deposits added after that path starts, so new money does not count as progress. "Needed from here" is the yearly return, after removing deposits, required to reach that path\'s target by its end date. The 2× and 5× paths start on Dec 10, 2026, so their gap was $0 that day.</p></details>'+
    '<details class="calm-d"><summary>Baselines, reconciled</summary>'+basis+'<p class="note">Each path compounds monthly at a steady rate: value = start × multiple^(days elapsed ÷ total days), the same formula the cockpit uses for the official goal. The daily history is the homepage "What it\'s done" series (daily/nav-series.json from Sep 19, today from book.json). Days before Oct 7 are estimates and are drawn lighter.</p></details>'+
    '<p class="muted" style="margin-top:12px"><a href="index.html">← Home</a> · <a href="returns.html">Returns</a></p></section>';

  main.innerHTML='<section class="pagehead"><h1>Goal pace</h1><p>Are we on track for 2× and 5×? '+esc(M.asOf?'Book as of '+M.asOf+'.':'')+'</p></section>'+
    '<div class="pc-tabs" role="tablist"><button type="button" role="tab" data-tab="pace">Monthly pace</button><button type="button" role="tab" data-tab="proj">Oct 2028 projections</button></div>'+
    '<div id="tab-pace" role="tabpanel"'+(TAB==='pace'?'':' hidden')+'>'+paceTab+'</div><div id="tab-proj" role="tabpanel"'+(TAB==='proj'?'':' hidden')+'></div>';
  main.querySelectorAll('.pc-tabs button').forEach(function(b){b.classList.toggle('on',b.dataset.tab===TAB);b.setAttribute('aria-selected',b.dataset.tab===TAB?'true':'false');
    b.addEventListener('click',function(){TAB=b.dataset.tab;try{localStorage.setItem('bg-pace-tab',TAB);history.replaceState(null,'',TAB==='proj'?projHash():location.pathname+location.search)}catch(e){};
      main.querySelectorAll('.pc-tabs button').forEach(function(x){x.classList.toggle('on',x.dataset.tab===TAB);x.setAttribute('aria-selected',x.dataset.tab===TAB?'true':'false')});
      $('#tab-pace').hidden=TAB!=='pace';$('#tab-proj').hidden=TAB!=='proj';if(TAB==='pace')drawChart();else renderProj();});});
  main.querySelectorAll('.pc-seg button').forEach(function(b){b.classList.toggle('on',b.dataset.view===view);b.addEventListener('click',function(){view=b.dataset.view;try{localStorage.setItem('bg-pace-view',view)}catch(e){};main.querySelectorAll('.pc-seg button').forEach(function(x){x.classList.toggle('on',x.dataset.view===view)});drawChart()})});
  if(TAB==='pace')drawChart();else renderProj();
}

/* ---------- Oct 2028 projections (projections-2028.json: the 5-sleeve model built Dec 11, 2026) ----------
   Dec 12 (20261212b): sleeve filter. Each scenario carries a quarterly path per sleeve (sleeves[K].path) that sums exactly
   to the portfolio total at every checkpoint. Deep link: pace.html#projections&sleeve=core|board|puts|perps|tail */
var SLEEVE={Core:['Core','TSLA, BTC, SOL, SPCX + compounders'],Board:['Active picks','Stock and crypto buy runs'],Puts:['Put Sleeve','Cash-secured puts: paid to wait for our prices'],Perp:['Active Perps & Shorts','Perp Desk longs and shorts'],Tail:['Tail-Risk','Gold, energy, crash hedges; funds family prep']};
var SLV_IDS=[['all','All 5 Sleeves',null],['core','Core','Core'],['board','Active picks','Active'],['puts','Put Sleeve','Puts'],['perps','Active Perps','Perp'],['tail','Tail-Risk','Tail']];
var SC_ORDER=['Crisis','Base','Bull','5x Stretch'], SC_COL={'Crisis':'#c62828','Base':'#0f6e6e','Bull':'#1e8a4c','5x Stretch':'#6d28d9'};
var SC_SAY={'Crisis':'A 2008-style break: stocks and crypto fall hard, the hedges pay.','Base':'Steady compounding near our 2× target.','Bull':'Risk-on: core and board names run.','5x Stretch':'What it takes to hit 5× by Oct 2028.'};
var SLV_SAY={Core:'The long-term holds. They carry most of the upside and most of the crisis risk.',Board:'Quarter-seat starters and buy runs on the best-scored names.',Puts:'Steady premium income. Small, steady gains in good years; small losses in a crash.',Perp:'Two-way trades with hard stops. Shorts on broken names help most in a crisis.',Tail:'Built to lose a little in good years and pay big in a crisis. Gains above the sweep go to family prep.'};
var SLV='all';
function slvFromHash(){var m=/sleeve=([a-z]+)/i.exec(location.hash||'');var id=m?m[1].toLowerCase():'all';return SLV_IDS.some(function(x){return x[0]===id})?id:'all'}
SLV=slvFromHash();
function slvKey(){var r=SLV_IDS.filter(function(x){return x[0]===SLV})[0];return r?r[2]:null}
function projHash(){return '#projections'+(SLV!=='all'?'&sleeve='+SLV:'')}
function series(P,s){var K=slvKey();var S=P.scen[s];if(!S)return null;if(!K)return S.total;var x=S.sleeves[K];return x&&x.path?x.path:null}
window.addEventListener('hashchange',function(){if(!/proj/i.test(location.hash))return;var n=slvFromHash();if(TAB!=='proj'){var bt=document.querySelector('.pc-tabs button[data-tab="proj"]');if(bt){SLV=n;bt.click();return}}if(n!==SLV){SLV=n;renderProj()}});
function renderProj(){
  var host=$('#tab-proj');if(!host)return;
  if(!PROJ){host.innerHTML='<section class="card wide"><p class="note">Projection model could not be loaded. Try Refresh.</p></section>';return}
  var P=PROJ;if(!P.scen[SCEN])SCEN='Base';var S=P.scen[SCEN];
  var K=slvKey(); if(K&&!(S.sleeves[K]&&S.sleeves[K].path)){K=null;SLV='all'}
  var L=K?SLEEVE[K]:null;
  var start=K?P.starts[K]:P.nav;
  var pills=SLV_IDS.map(function(x){return '<button type="button" data-slv="'+x[0]+'" class="'+(x[0]===SLV?'on':'')+'" aria-pressed="'+(x[0]===SLV)+'">'+esc(x[1])+'</button>'}).join('');
  var seg=SC_ORDER.filter(function(s){return P.scen[s]}).map(function(s){return '<button type="button" data-sc="'+esc(s)+'" class="'+(s===SCEN?'on':'')+'" style="--sc:'+SC_COL[s]+'">'+esc(s)+'</button>'}).join('');
  function endOf(s){var a=series(P,s);return a?a[a.length-1]:null}
  var tiles='<div class="pc-tile"><small>Starting value</small><b>'+k(start)+'</b><span>'+(K?Math.round(start/P.nav*100)+'% of the book':esc(P.asof))+'</span></div>'+
    ['Base','Bull','Crisis'].filter(function(s){return P.scen[s]}).map(function(s){var e=endOf(s),mu=e/start;
      return '<button type="button" class="pc-tile pj-kpi'+(s===SCEN?' on':'')+'" data-sc="'+s+'" style="--sc:'+SC_COL[s]+'"><small><i class="sw" style="background:'+SC_COL[s]+'"></i>'+s+' · Oct 2028</small><b class="'+(mu<1?'neg':'')+'">'+k(e)+'</b><span>'+mu.toFixed(2)+'× start</span></button>'}).join('');
  var sEnd=endOf(SCEN), yrs=P.months[P.months.length-1]/12, cg=(Math.pow(sEnd/start,1/yrs)-1)*100;
  var say='<b>'+esc(SCEN)+':</b> '+esc(SC_SAY[SCEN]||'')+' '+(K?esc(L[0])+' goes ':'The book goes ')+k(start)+' → <b>'+k(sEnd)+'</b> ('+(sEnd/start).toFixed(2)+'×, '+pc(cg,true)+' a year).';
  var swept=S.swept[S.swept.length-1]||0;
  var C=P.scen.Crisis, better=C?C.end-P.unhedged_crisis:0;
  var head='<section class="card wide pj-card"><div class="pj-top"><div><h2 style="margin:0">'+(K?esc(L[0])+(/sleeve/i.test(L[0])?'':' sleeve')+' by Oct 2028':'Where the book could be by Oct 2028')+'</h2><p class="note" style="margin:2px 0 0">'+(K?esc(L[1])+'. ':'Starts at '+k(P.nav)+' ('+esc(P.asof)+'). ')+'<b>Model assumptions, not guarantees.</b></p></div></div>'+
    '<div class="pj-slv" role="group" aria-label="Show sleeve">'+pills+'</div>'+
    '<div class="pc-tiles pj-tiles">'+tiles+'</div>'+
    '<div class="pj-scrow"><span class="pj-sclab">Scenario</span><div class="seg pj-seg" role="group" aria-label="Scenario">'+seg+'</div></div>'+
    '<p class="pj-say" style="--sc:'+SC_COL[SCEN]+'">'+say+'</p>'+
    '<div id="pj-chart" class="pc-chart"></div><div class="pc-legend" id="pj-legend"></div></section>';
  var body='';
  if(!K){
    var sl=Object.keys(P.starts).map(function(key){var x=S.sleeves[key]||{};var LL=SLEEVE[key]||[key,''];var id=(SLV_IDS.filter(function(r){return r[2]===key})[0]||[])[0];
      return '<tr><td><a href="#projections&sleeve='+id+'" data-goslv="'+id+'"><b>'+esc(LL[0])+'</b></a><small>'+esc(LL[1])+'</small></td><td data-l="Start">'+k(x.start)+'</td><td data-l="Modeled return" class="'+(x.ret<0?'neg':'pos')+'">'+pc(x.ret,true)+'</td><td data-l="Oct 2028">'+k(x.end)+'</td><td data-l="Family prep sweep">'+(x.swept?k(x.swept):'<span class="muted">—</span>')+'</td></tr>'}).join('');
    var tot={start:0,end:0,sw:0};Object.keys(S.sleeves).forEach(function(key){var x=S.sleeves[key];tot.start+=x.start||0;tot.end+=x.end||0;tot.sw+=x.swept||0});
    var cps=P.labels.map(function(lab,i){if(i===0)return '';var v=S.total[i],v2=P.pace['2'][i],v5=P.pace['5'][i];
      return '<tr><td><b>'+esc(lab)+'</b></td><td data-l="Projected book">'+k(v)+'</td><td data-l="vs 2× pace" class="'+(v<v2?'neg':'pos')+'">'+k(v-v2,true)+'</td><td data-l="vs 5× pace" class="'+(v<v5?'neg':'pos')+'">'+k(v-v5,true)+'</td><td data-l="Swept to prep">'+(S.swept[i]?k(S.swept[i]):'<span class="muted">—</span>')+'</td></tr>'}).join('');
    body=(C?'<div class="pj-callout"><b>Why the hedges matter:</b> in the Crisis case the 5-sleeve book ends near <b>'+k(C.end)+'</b> vs <b>'+k(P.unhedged_crisis)+'</b> unhedged: <b>'+k(better)+' better</b>, plus <b>'+k(C.swept[C.swept.length-1])+'</b> already moved into real-world family prep.</div>':'')+
      '<section class="card wide"><h2>Quarterly checkpoints</h2><p class="note" style="margin-top:0">Check these against the real book each quarter. Green = ahead of that pace. '+(swept?k(swept)+' swept to family prep by Oct 2028 in this case.':'')+'</p><div class="pc-tablewrap"><table class="rk pc-table pj-table"><tr><th>Checkpoint</th><th>Projected book</th><th>vs 2× pace</th><th>vs 5× pace</th><th>Swept to prep</th></tr>'+cps+'</table></div></section>'+
      '<section class="card wide"><h2>The five sleeves ('+esc(SCEN)+')</h2><p class="note" style="margin-top:0">Tap a sleeve to see its own chart.</p><div class="pc-tablewrap"><table class="rk pc-table pj-table"><tr><th>Sleeve</th><th>Start</th><th>Modeled return</th><th>Oct 2028</th><th>Family prep sweep</th></tr>'+sl+
        '<tr class="pj-tot"><td><b>Total</b></td><td data-l="Start">'+k(tot.start)+'</td><td data-l="Modeled return" class="'+(tot.end<tot.start?'neg':'pos')+'">'+pc((tot.end/tot.start-1)*100,true)+'</td><td data-l="Oct 2028">'+k(tot.end)+'</td><td data-l="Family prep sweep">'+(tot.sw?k(tot.sw):'—')+'</td></tr></table></div></section>';
  } else {
    var path=S.sleeves[K].path;
    var cps2=P.labels.map(function(lab,i){if(i===0)return '';var v=path[i],ch=v-start,sh=v/S.total[i]*100;
      return '<tr><td><b>'+esc(lab)+'</b></td><td data-l="'+esc(SCEN)+' value">'+k(v)+'</td><td data-l="Change from start" class="'+(ch<0?'neg':'pos')+'">'+k(ch,true)+'<small>'+pc(ch/start*100,true)+'</small></td><td data-l="Share of book">'+sh.toFixed(1)+'%</td>'+(K==='Tail'?'<td data-l="Swept to prep">'+(S.swept[i]?k(S.swept[i]):'<span class="muted">—</span>')+'</td>':'')+'</tr>'}).join('');
    body='<div class="pj-callout pj-slvnote"><b>'+esc(L[0])+':</b> '+esc(SLV_SAY[K]||'')+' <a href="sleeves.html#'+SLV+'">Manage this sleeve →</a></div>'+
      '<section class="card wide"><h2>Quarterly checkpoints · '+esc(L[0])+' ('+esc(SCEN)+')</h2><p class="note" style="margin-top:0">Check these against the sleeve\'s real value each quarter.</p><div class="pc-tablewrap"><table class="rk pc-table pj-table"><tr><th>Checkpoint</th><th>'+esc(SCEN)+' value</th><th>Change from start</th><th>Share of book</th>'+(K==='Tail'?'<th>Swept to prep</th>':'')+'</tr>'+cps2+'</table></div></section>';
  }
  var notes='<section class="card wide"><details class="calm-d" style="margin-top:0;border-top:0;padding-top:0"><summary>Model notes</summary><ul class="plain pc-basis"><li>Sleeve starts: '+Object.keys(P.starts).map(function(key){return esc((SLEEVE[key]||[key])[0])+' '+k(P.starts[key])}).join(' · ')+'.</li><li>2× and 5× pace lines compound from '+k(P.nav)+' to '+k(P.m2)+' and '+k(P.m5)+' by Oct 2028.</li><li>Hitting 5× needs about <b>'+pc(P.need5.cagr)+' a year</b> ('+pc(P.need5.monthly)+' a month, compounded).</li><li>Family prep sweep: '+Math.round(P.sweep*100)+'% of tail-sleeve gains leave the market for family resilience. Swept money is counted in total wealth, not in the book.</li><li>Each sleeve\'s quarterly path uses the same scenario assumptions. In the Crisis case, Core and the active picks follow the market\'s fall-and-recover shape and the hedges pay early. Every checkpoint adds up exactly to the book total.</li><li>Built Dec 11, 2026 from the book on that day. It is a planning model, not a forecast, and is not updated by the 3-hourly refresh.</li></ul></details></section>';
  host.innerHTML=head+body+notes;
  host.querySelectorAll('[data-sc]').forEach(function(b){b.addEventListener('click',function(){SCEN=b.dataset.sc;try{localStorage.setItem('bg-proj-scen',SCEN)}catch(e){};renderProj()})});
  host.querySelectorAll('[data-slv],[data-goslv]').forEach(function(b){b.addEventListener('click',function(e){e.preventDefault();SLV=b.dataset.slv||b.dataset.goslv;try{history.replaceState(null,'',projHash())}catch(_){};renderProj();if(b.dataset.goslv){var c=host.querySelector('.pj-card');if(c)c.scrollIntoView({behavior:'smooth',block:'start'})}})});
  drawProj();
}
function drawProj(){
  var host=$('#pj-chart');if(!host||!PROJ)return;var P=PROJ;var K=slvKey();
  var narrow=host.clientWidth<560;
  var w=narrow?420:960,h=narrow?300:380,L=narrow?50:64,R=narrow?14:130,T=14,B=30;
  var mx=P.months[P.months.length-1];
  var X=function(mo){return L+mo/mx*(w-L-R)};
  var all=[];SC_ORDER.forEach(function(s){var a=series(P,s);if(a)all=all.concat(a)});
  var hi=(K?Math.max.apply(null,all):Math.max(P.m5,Math.max.apply(null,all)))*1.06, lo=0;
  var Y=function(v){return T+(hi-v)/(hi-lo)*(h-T-B)};
  var svg=['<svg viewBox="0 0 '+w+' '+h+'" class="pc-svg" role="img" aria-label="'+(K?esc(SLEEVE[K][0])+' sleeve projected by scenario to Oct 2028':'Projected book by scenario to Oct 2028, with 2x and 5x reference lines')+'">'];
  for(var i=0;i<=5;i++){var v=hi*i/5,y=Y(v).toFixed(1);svg.push('<line class="pc-grid" x1="'+L+'" x2="'+(w-R)+'" y1="'+y+'" y2="'+y+'"/><text class="pc-ax" x="'+(L-6)+'" y="'+(+y+4)+'" text-anchor="end">'+(v>=1e6?'$'+(v/1e6).toFixed(1)+'M':'$'+Math.round(v/1e3)+'k')+'</text>')}
  P.labels.forEach(function(lab,i){var x=X(P.months[i]).toFixed(1);svg.push('<line class="pc-grid" x1="'+x+'" x2="'+x+'" y1="'+T+'" y2="'+(h-B)+'"/>');
    if(!narrow||i%2===0||i===P.labels.length-1)svg.push('<text class="pc-ax" x="'+x+'" y="'+(h-B+16)+'" text-anchor="middle">'+esc(narrow?lab.replace(/ 20(\d\d)/," '$1"):lab)+'</text>')});
  if(!K)[['2× ',P.m2,'#1e8a4c'],['5× ',P.m5,'#c2410c']].forEach(function(r){var y=Y(r[1]).toFixed(1);svg.push('<line x1="'+L+'" x2="'+(w-R)+'" y1="'+y+'" y2="'+y+'" style="stroke:'+r[2]+';stroke-width:1.4;stroke-dasharray:6 5;opacity:.75"/>');
    svg.push('<text class="pc-lab" style="fill:'+r[2]+'" x="'+(narrow?L+4:w-R+6)+'" y="'+(+y+(narrow?-4:4))+'">'+r[0]+(narrow?'':'goal ')+k(r[1])+'</text>')});
  function poly(arr,style){return '<polyline fill="none" style="'+style+'" points="'+arr.map(function(v,i){return X(P.months[i]).toFixed(1)+','+Y(v).toFixed(1)}).join(' ')+'"/>'}
  if(!K)svg.push(poly(P.unhedged_path,'stroke:#8a9aa3;stroke-width:1.6;stroke-dasharray:2 4'));
  else {var y0=Y(P.starts[K]).toFixed(1);svg.push('<line x1="'+L+'" x2="'+(w-R)+'" y1="'+y0+'" y2="'+y0+'" style="stroke:#8a9aa3;stroke-width:1.2;stroke-dasharray:3 4"/>')}
  SC_ORDER.forEach(function(s){var a=series(P,s);if(!a||s===SCEN)return;svg.push(poly(a,'stroke:'+SC_COL[s]+';stroke-width:1.8;opacity:.4'))});
  var A=series(P,SCEN);svg.push(poly(A,'stroke:'+SC_COL[SCEN]+';stroke-width:3.2'));
  A.forEach(function(v,i){svg.push('<circle cx="'+X(P.months[i]).toFixed(1)+'" cy="'+Y(v).toFixed(1)+'" r="3.4" fill="'+SC_COL[SCEN]+'" stroke="#fff" stroke-width="1.5"/>')});
  var e=A[A.length-1],ly=Y(e);
  if(!narrow){var near=!K&&(Math.abs(ly-Y(P.m5))<16||Math.abs(ly-Y(P.m2))<16);svg.push('<text class="pc-lab" style="fill:'+SC_COL[SCEN]+'" x="'+(w-R+6)+'" y="'+(near?(ly>=Math.min(Y(P.m2),Y(P.m5))?ly+20:ly-10):ly+4).toFixed(1)+'">'+esc(SCEN)+' '+k(e)+'</text>')}
  svg.push('<line class="pc-xh" x1="0" x2="0" y1="'+T+'" y2="'+(h-B)+'"/><rect class="pc-hit" x="0" y="0" width="'+w+'" height="'+h+'"/></svg><div class="pc-tip" hidden></div>');
  host.innerHTML=svg.join('');
  $('#pj-legend').innerHTML=SC_ORDER.filter(function(s){return series(P,s)}).map(function(s){var a=series(P,s);return '<span'+(s===SCEN?' style="font-weight:700"':'')+'><i class="ln" style="border-top:'+(s===SCEN?'3px':'2px')+' solid '+SC_COL[s]+'"></i>'+esc(s)+' '+k(a[a.length-1])+'</span>'}).join('')+
    (K?'<span><i class="ln" style="border-top:2px dotted #8a9aa3"></i>Starting value '+k(P.starts[K])+'</span>':'<span><i class="ln" style="border-top:2px dotted #8a9aa3"></i>Crisis, unhedged '+k(P.unhedged_crisis)+'</span><span><i class="ln" style="border-color:#1e8a4c"></i>2× goal</span><span><i class="ln" style="border-color:#c2410c"></i>5× goal</span>');
  var svgEl=host.querySelector('svg'),xh=svgEl.querySelector('.pc-xh'),tip=host.querySelector('.pc-tip');
  function idxAt(cx){var r=svgEl.getBoundingClientRect();var x=(cx-r.left)/Math.max(r.width,1)*w;var mo=(x-L)/(w-L-R)*mx;var bi=0,bd=1e9;P.months.forEach(function(m_,i){var d=Math.abs(m_-mo);if(d<bd){bd=d;bi=i}});return bi}
  function show(cx){var i=idxAt(cx),x=X(P.months[i]);xh.setAttribute('x1',x);xh.setAttribute('x2',x);svgEl.classList.add('scrub');
    var lines=['<b>'+esc(P.labels[i])+(K?' · '+esc(SLEEVE[K][0]):'')+'</b>'];SC_ORDER.forEach(function(s){var a=series(P,s);if(a)lines.push('<span'+(s===SCEN?' style="font-weight:700"':'')+'><i class="dot" style="background:'+SC_COL[s]+'"></i>'+esc(s)+' '+k(a[i])+'</span>')});
    if(!K)lines.push('<span class="mut">Crisis unhedged '+k(P.unhedged_path[i])+' · 2× pace '+k(P.pace['2'][i])+' · 5× pace '+k(P.pace['5'][i])+'</span>');
    tip.innerHTML=lines.join('');tip.hidden=false;var hr=host.getBoundingClientRect(),sr=svgEl.getBoundingClientRect();var px_=sr.left-hr.left+x/w*sr.width;var tw=tip.offsetWidth||180;tip.style.left=Math.max(0,Math.min(hr.width-tw,px_+12))+'px';tip.style.top='8px'}
  function hide(){svgEl.classList.remove('scrub');tip.hidden=true}
  svgEl.addEventListener('pointermove',function(e){if(e.pointerType==='mouse'||svgEl.classList.contains('scrub'))show(e.clientX)});
  svgEl.addEventListener('pointerdown',function(e){e.preventDefault();svgEl.classList.add('scrub');try{svgEl.setPointerCapture(e.pointerId)}catch(_){}show(e.clientX)});
  svgEl.addEventListener('pointerleave',function(e){if(e.pointerType==='mouse')hide()});
  svgEl.addEventListener('pointerup',function(e){if(e.pointerType!=='mouse')hide()});
  svgEl.addEventListener('pointercancel',hide);
}

function drawChart(){
  var M=MODEL, host=$('#pc-chart');if(!host)return;
  var narrow=host.clientWidth<560;
  var w=narrow?420:960,h=narrow?330:440;
  var L=narrow?46:64,R=narrow?14:70,T=16,B=34;
  var ser=M.ser;
  var t0=D(ser[0].day), tEnd=Math.max(D(END_2X5X),D(M.goal.target_date||END_2X5X));
  var X=function(day){return L+(D(day)-t0)/(tEnd-t0)*(w-L-R)};
  // y range
  var ys=[];
  ser.forEach(function(s){ys.push(view==='raw'?s.nav:(view==='index'?s.I:s.I*M.inNow))});
  M.paths.forEach(function(p){ys.push(val(view,p.targetUsd/M.inNow,p.targetUsd))});
  if(view==='raw')ys.push(M.inNow);
  var hi=Math.max.apply(null,ys)*1.06, lo=0;
  var Y=function(v){return T+(hi-v)/(hi-lo)*(h-T-B)};
  var svg=[];
  svg.push('<svg viewBox="0 0 '+w+' '+h+'" class="pc-svg" role="img" aria-label="Book versus goal paths. Hover or drag to read any date.">');
  // y grid
  var ticks=5;
  for(var i=0;i<=ticks;i++){var v=lo+(hi-lo)*i/ticks;var y=Y(v).toFixed(1);
    svg.push('<line class="pc-grid" x1="'+L+'" x2="'+(w-R)+'" y1="'+y+'" y2="'+y+'"/>');
    svg.push('<text class="pc-ax" x="'+(L-6)+'" y="'+(+y+4)+'" text-anchor="end">'+(view==='index'?v.toFixed(1)+'×':(v>=1e6?'$'+(v/1e6).toFixed(1)+'M':'$'+Math.round(v/1e3)+'k'))+'</text>');}
  // x ticks: quarter starts
  var d=new Date(t0);var yy=d.getUTCFullYear(), mm=d.getUTCMonth();
  mm=Math.ceil((mm+1)/3)*3; if(mm>=12){mm=0;yy++}
  while(true){var ds=iso(Date.UTC(yy,mm,1));if(D(ds)>tEnd)break;var x=X(ds).toFixed(1);
    svg.push('<line class="pc-grid" x1="'+x+'" x2="'+x+'" y1="'+T+'" y2="'+(h-B)+'"/>');
    svg.push('<text class="pc-ax" x="'+x+'" y="'+(h-B+16)+'" text-anchor="middle">'+(mm===0?String(yy):(narrow&&mm!==6?'':MONS[mm]+" '"+String(yy).slice(2)))+'</text>');
    mm+=3;if(mm>=12){mm=0;yy++}}
  // today marker
  var xt=X(M.today).toFixed(1);
  svg.push('<line class="pc-today" x1="'+xt+'" x2="'+xt+'" y1="'+T+'" y2="'+(h-B)+'"/><text class="pc-ax" x="'+(+xt+4)+'" y="'+(T+11)+'">today</text>');

  // paths
  var step=864e5*3;
  M.paths.forEach(function(p){
    var pts=[];
    for(var t=D(p.anchor);t<=D(p.end);t+=step){var ds=iso(t);pts.push(X(ds).toFixed(1)+','+Y(val(view,p.idx(ds),p.usd(ds))).toFixed(1))}
    pts.push(X(p.end).toFixed(1)+','+Y(val(view,p.targetUsd/M.inNow,p.targetUsd)).toFixed(1));
    svg.push('<polyline class="pc-path" style="stroke:'+p.color+'" points="'+pts.join(' ')+'"/>');
    var ey=Y(val(view,p.targetUsd/M.inNow,p.targetUsd));
    svg.push('<circle cx="'+X(p.end).toFixed(1)+'" cy="'+ey.toFixed(1)+'" r="3.5" style="fill:'+p.color+'"/>');
    if(!narrow)svg.push('<text class="pc-lab" style="fill:'+p.color+'" x="'+(w-R+5)+'" y="'+(ey+4).toFixed(1)+'">'+esc(p.short)+' '+fmt(view,val(view,p.targetUsd/M.inNow,p.targetUsd))+'</text>');
  });
  // raw money-in line
  if(view==='raw'){
    var ip=ser.map(function(s){return X(s.day).toFixed(1)+','+Y(s.in).toFixed(1)}).join(' ');
    svg.push('<polyline class="pc-in" points="'+ip+'"/>');
  }
  // actual
  var est=ser.filter(function(s){return !s.ok}), ver=ser.filter(function(s,i){return s.ok||(ser[i+1]&&ser[i+1].ok)});
  function line(arr,cls){if(arr.length<2)return;svg.push('<polyline class="'+cls+'" points="'+arr.map(function(s){return X(s.day).toFixed(1)+','+Y(view==='raw'?s.nav:(view==='index'?s.I:s.I*M.inNow)).toFixed(1)}).join(' ')+'"/>')}
  line(est.concat(ver.length?[ver[0]]:[]),'pc-act pc-est');
  line(ver,'pc-act');
  var nv=view==='raw'?now(M).nav:(view==='index'?now(M).I:now(M).I*M.inNow);
  svg.push('<circle class="pc-now" cx="'+X(M.today).toFixed(1)+'" cy="'+Y(nv).toFixed(1)+'" r="4.5"/>');
  // hover
  svg.push('<line class="pc-xh" x1="0" x2="0" y1="'+T+'" y2="'+(h-B)+'"/>');
  svg.push('<rect class="pc-hit" x="0" y="0" width="'+w+'" height="'+h+'"/>');
  svg.push('</svg><div class="pc-tip" hidden></div>');
  host.innerHTML=svg.join('');
  var legend='<span><i class="ln act"></i>Actual book'+(view==='raw'?'':' (deposits removed)')+'</span>'+
    (view==='raw'?'<span><i class="ln in"></i>Money put in</span>':'')+
    M.paths.map(function(p){return '<span><i class="ln" style="border-color:'+p.color+'"></i>'+esc(p.label)+' → '+fmt(view,val(view,p.targetUsd/M.inNow,p.targetUsd))+' by '+mdy(p.end)+'</span>'}).join('');
  $('#pc-legend').innerHTML=legend;
  $('#pc-viewnote').textContent=view==='index'?'Growth index = book ÷ money put in since Aug 15. 1.00× = break-even on all money put in. Owner deposits do not move this line.':
    view==='fadj'?'Deposits removed: growth index × money put in today ('+m(M.inNow)+'). Same shape as the index; owner deposits do not move this line.':
    'Raw book value in dollars. Owner deposits lift this line (for example the $80k on Oct 6), so it flatters pace. The paths here are raw-dollar targets that rise only if money in stays the same.';
  bindHover(host,w,h,X,Y,t0,tEnd);
}
function now(M){return M.now}

function bindHover(host,w,h,X,Y,t0,tEnd){
  var M=MODEL, svg=host.querySelector('svg'), xh=svg.querySelector('.pc-xh'), tip=host.querySelector('.pc-tip');
  function dayAt(clientX){
    var r=svg.getBoundingClientRect();var x=(clientX-r.left)/Math.max(r.width,1)*w;
    var t=t0+(x-X(iso(t0)))/(X(iso(tEnd))-X(iso(t0)))*(tEnd-t0);
    t=Math.max(t0,Math.min(tEnd,t));
    return iso(Math.round(t/864e5)*864e5);
  }
  function actualAt(day){var r=null;M.ser.forEach(function(s){if(s.day<=day)r=s});return (day<=M.today)?r:null}
  function showAt(clientX){
    var day=dayAt(clientX), x=X(day);
    xh.setAttribute('x1',x);xh.setAttribute('x2',x);svg.classList.add('scrub');
    var a=actualAt(day);
    var lines=['<b>'+mdy(day)+(day===M.today?' (today)':'')+'</b>'];
    if(a){
      if(view==='raw'){lines.push('<span><i class="dot act"></i>Book '+m(a.nav)+'</span><span class="mut">money in '+m(a.in)+'</span>')}
      else{lines.push('<span><i class="dot act"></i>Actual '+(view==='index'?a.I.toFixed(3)+'×':m(a.I*M.inNow))+'</span><span class="mut">book '+m(a.nav)+' · money in '+m(a.in)+(a.ok?'':' · estimate')+'</span>')}
    } else lines.push('<span class="mut">Actual: future</span>');
    M.paths.forEach(function(p){var v=p.idx(day);if(v!=null)lines.push('<span><i class="dot" style="background:'+p.color+'"></i>'+esc(p.label)+' '+fmtLong(view,val(view,v,p.usd(day)))+'</span>')});
    tip.innerHTML=lines.join('');tip.hidden=false;
    var hr=host.getBoundingClientRect(), sr=svg.getBoundingClientRect();
    var px=sr.left-hr.left+x/w*sr.width;
    var tw=tip.offsetWidth||160;
    tip.style.left=Math.max(0,Math.min(hr.width-tw,px+12))+'px';
    tip.style.top='8px';
  }
  function hide(){svg.classList.remove('scrub');tip.hidden=true}
  svg.addEventListener('pointermove',function(e){if(e.pointerType==='mouse'||svg.classList.contains('scrub'))showAt(e.clientX)});
  svg.addEventListener('pointerdown',function(e){e.preventDefault();svg.classList.add('scrub');try{svg.setPointerCapture(e.pointerId)}catch(_){}showAt(e.clientX)});
  svg.addEventListener('pointerleave',function(e){if(e.pointerType==='mouse')hide()});
  svg.addEventListener('pointerup',function(e){if(e.pointerType!=='mouse')hide()});
  svg.addEventListener('pointercancel',hide);
}

function load(){
  return Promise.all([get('book.json'),get('daily/nav-series.json'),get('pace-anchor.json'),get('projections-2028.json')]).then(function(a){
    PROJ=(a[3]&&a[3].scen)?a[3]:null;
    if(!a[0]){$('main').innerHTML='<section class="card wide">Could not load the book. Try Refresh.</section>';return}
    MODEL=build(a[0],a[1],a[2]);render();
  });
}
window.addEventListener('resize',function(){if(!MODEL)return;if(TAB==='proj')drawProj();else drawChart()});
document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-refresh]');if(!b)return;e.preventDefault();b.disabled=true;b.textContent='Refreshing…';load().then(function(){b.disabled=false;b.textContent='Refresh'})});
load();
})();
