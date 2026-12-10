/* pace.20261210a.js: Goal pace tracker (pace.html). Dec 10, 2026.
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

function render(){
  var M=MODEL;if(!M)return;
  M0in=M.inNow;
  var now=M.now;
  var main=$('main');
  var rows=M.paths.map(function(p){
    var should=p.usd(M.today);

    // flow-adjusted now, on this path's anchor basis: book minus owner deposits after the anchor
    var flowsAfter=p.official?p.official.flowsSince:M.flowsAfter(p.anchor);
    var fa=now.nav-flowsAfter;
    var gap=fa-should, gapPc=(fa/should-1)*100;
    var yrs=p.yearsLeft;
    var reqFa=(Math.pow(p.targetUsd/fa,1/yrs)-1)*100;
    var reqRaw=(Math.pow(p.targetUsd/now.nav,1/yrs)-1)*100;
    var sub='';
    if(p.official){
      var rg=now.nav-p.official.onPath;
      sub='<div class="pc-sub">Same check on the raw book, as the Home page shows it: book '+m(now.nav)+' vs should be '+m(p.official.onPath)+', gap '+m(rg,true)+' ('+pc(rg/p.official.onPath*100,true)+'). Cockpit required '+pc(p.official.req)+' a year.</div>';
    } else if(flowsAfter>0.5){
      sub='<div class="pc-sub">Raw book '+m(now.nav)+' includes '+m(flowsAfter)+' of owner deposits since '+mdy(p.anchor)+'.</div>';
    }
    return '<tr><td><i class="sw" style="background:'+p.color+'"></i><b>'+esc(p.label)+'</b><small>from '+mdy(p.anchor)+' ('+k(p.startUsd)+') · target '+k(p.targetUsd)+' by '+mdy(p.end)+'</small></td>'+
      '<td data-l="We are (flow-adjusted)">'+m(fa)+'<small>'+(flowsAfter>0.5?'book '+m(now.nav)+' − '+m(flowsAfter)+' deposits since anchor':'= book '+m(now.nav))+'</small></td>'+
      '<td data-l="Should be today">'+m(should)+'</td>'+
      '<td data-l="Gap" class="'+(gap<0?'neg':'pos')+'">'+m(gap,true)+'<small>'+pc(gapPc,true)+'</small></td>'+
      '<td data-l="Needed from here">'+pc(reqFa)+'<small>a year'+(Math.abs(reqRaw-reqFa)>0.05?' · '+pc(reqRaw)+' on raw book':'')+' · '+p.yearsLeft.toFixed(2)+' yrs left</small></td></tr>'+(sub?'<tr class="pc-note"><td colspan="5">'+sub+'</td></tr>':'');
  }).join('');

  var basis='<ul class="plain pc-basis">'+
    '<li><b>Money in since Aug 15, 2026:</b> '+m(M.startCap)+' start + '+m(M.inNow-M.startCap)+' later owner adds = <b>'+m(M.inNow)+'</b>. Deposits are flows, not gains.</li>'+
    '<li><b>Book today:</b> '+m(now.nav)+'. <b>Flow-adjusted index:</b> book ÷ money in = <b>'+now.I.toFixed(3)+'×</b> ('+pc((now.I-1)*100,true)+' since Aug 15). In dollars on today\'s money-in basis that is '+m(now.I*M.inNow)+'.</li>'+
    '<li><b>2× and 5× paths:</b> targets are 2× and 5× the book on '+mdy(ANCHOR_2X5X)+' ('+m(M.anchor.nav)+'): <b>'+k(2*M.anchor.nav)+'</b> and <b>'+k(5*M.anchor.nav)+'</b> by Dec 31, 2028. The paths start at that book on that day and compound monthly. They are fixed in pace-anchor.json, so later deposits do not move the targets.</li>'+
    '<li><b>Official 5× goal (unchanged):</b> 5× the Nov 1, 2026 book ('+m(M.goal.start_value_usd)+') = <b>'+m(M.goal.target_value_usd)+'</b> by '+mdy(M.goal.target_date||'2028-10-01')+'. That is about '+(M.goal.target_value_usd/M.inNow).toFixed(1)+'× today\'s money in, so it sits above the 5×-today path.</li>'+
    '</ul>';

  main.innerHTML='<section class="pagehead"><h1>Goal pace</h1><p>Where the book is against the 2× and 5× paths to end of 2028, and the official 5× goal. '+esc(M.asOf?'Book as of '+M.asOf:'')+'</p></section>'+
  '<section class="card wide"><div class="pc-top"><h2>Pace chart</h2><div class="seg pc-seg" role="group" aria-label="Chart view">'+
    '<button type="button" data-view="index">Flow-adjusted index</button><button type="button" data-view="fadj">Flow-adjusted $</button><button type="button" data-view="raw">Raw book $</button></div></div>'+
    '<div id="pc-chart" class="pc-chart"></div><div class="pc-legend" id="pc-legend"></div>'+
    '<p class="note" id="pc-viewnote"></p></section>'+
  '<section class="card wide"><h2>Where we are today</h2><div class="pc-tablewrap"><table class="rk pc-table"><tr><th>Path</th><th>We are (flow-adjusted)</th><th>Should be today</th><th>Gap</th><th>Needed from here</th></tr>'+rows+'</table></div>'+
    '<p class="note">"Should be today" is where that path sits today. "We are" is flow-adjusted: the book minus owner deposits added after that path starts, so new money does not count as progress. "Needed from here" is the annual return, after removing deposits, required to reach that path target by its end date. The 2× and 5× paths start on Dec 10, 2026, so their gap is $0 today; it will show from later readings.</p>'+
  '<section class="card wide"><h2>Baselines, reconciled</h2>'+basis+
    '<details><summary>How the paths are drawn</summary><p>Each path compounds monthly at a steady rate: value = start × multiple^(days elapsed ÷ total days), the same formula the cockpit uses for the official goal. The 2× and 5× multiple is set so the path ends at 2× or 5× the book on '+mdy(ANCHOR_2X5X)+'. The daily history is the homepage "What it\'s done" series (daily/nav-series.json from Sep 19, today from book.json). Days before Oct 7 are estimates and are drawn lighter. Hover or drag the chart to read any date.</p></details>'+
    '<p class="muted"><a href="index.html">← Home</a> · <a href="returns.html">Returns</a></p></section>';
  main.querySelectorAll('.pc-seg button').forEach(function(b){b.classList.toggle('on',b.dataset.view===view);b.addEventListener('click',function(){view=b.dataset.view;try{localStorage.setItem('bg-pace-view',view)}catch(e){};render()})});
  drawChart();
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
  var legend='<span><i class="ln act"></i>Actual book'+(view==='raw'?' value':' (flow-adjusted)')+'</span>'+
    (view==='raw'?'<span><i class="ln in"></i>Money put in</span>':'')+
    M.paths.map(function(p){return '<span><i class="ln" style="border-color:'+p.color+'"></i>'+esc(p.label)+' → '+fmt(view,val(view,p.targetUsd/M.inNow,p.targetUsd))+' by '+mdy(p.end)+'</span>'}).join('');
  $('#pc-legend').innerHTML=legend;
  $('#pc-viewnote').textContent=view==='index'?'Index = book ÷ money put in since Aug 15. 1.00× = break-even on all money put in. Owner deposits do not move this line.':
    view==='fadj'?'Flow-adjusted dollars = index × money put in today ('+m(M.inNow)+'). Same shape as the index; owner deposits do not move this line.':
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
  return Promise.all([get('book.json'),get('daily/nav-series.json'),get('pace-anchor.json')]).then(function(a){
    if(!a[0]){$('main').innerHTML='<section class="card wide">Could not load the book. Try Refresh.</section>';return}
    MODEL=build(a[0],a[1],a[2]);render();
  });
}
window.addEventListener('resize',function(){if(MODEL)drawChart()});
document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-refresh]');if(!b)return;e.preventDefault();b.disabled=true;b.textContent='Refreshing…';load().then(function(){b.disabled=false;b.textContent='Refresh'})});
load();
})();
