/* threat.20261212a.js (Dec 12 streamline: defense/offense tiles, short playbook with full detail one click away; was 20261211c): Market Threat Level chart + summary (threat.html). Reads threat.json (built by threat.py on every refresh).
   Lines are % change from the first recorded threat reading (Dec 9, 2026 3:21 PM ET). Nothing is invented: every point is a recorded
   gauge reading, a book refresh, or a Yahoo price bar. */
(function(){
'use strict';

function $(s,r){return (r||document).querySelector(s)}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function getJ(u){return fetch(u+(u.indexOf('?')<0?'?':'&')+'_='+Date.now(),{cache:'no-store'}).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}
var MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function etp(ms){var p=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit',hour12:true}).formatToParts(new Date(ms));var o={};p.forEach(function(x){o[x.type]=x.value});return o}
function etStamp(ts){var ms=Date.parse(ts);if(isNaN(ms))return '';var o=etp(ms);return MON[+o.month-1]+' '+o.day+', '+o.hour+':'+o.minute+' '+o.dayPeriod+' ET'}
function ago(ts){var m=(Date.now()-Date.parse(ts))/6e4;if(isNaN(m))return '';if(m<60)return Math.max(1,Math.round(m))+' min ago';if(m<2880)return Math.round(m/60)+' h ago';return Math.round(m/1440)+' days ago'}

var TC={GREEN:'#1e8a4c',YELLOW:'#d9a406',ORANGE:'#e8710a',RED:'#c62828'}, TR=['GREEN','YELLOW','ORANGE','RED'];
var SER=[{k:'nav',label:'Our portfolio',color:'#14232b',w:3},{k:'spx',label:'S&P 500',color:'#2563eb'},{k:'qqq',label:'QQQ (Nasdaq 100)',color:'#7c3aed'},{k:'btc',label:'BTC',color:'#e8a30c'}];
var on={nav:true,spx:true,qqq:true,btc:true,bands:true};
try{var sv=JSON.parse(localStorage.getItem('bg-threat-on')||'null');if(sv)Object.keys(on).forEach(function(k){if(typeof sv[k]==='boolean')on[k]=sv[k]})}catch(e){}
var T=null, M=null;

function pct(v,sign){if(v==null||isNaN(v))return 'n/a';return (v<0?'−':(sign&&v>0?'+':''))+Math.abs(v).toFixed(2)+'%'}
function usd(v){return '$'+Math.round(v).toLocaleString('en-US')}
function px(k,v){return k==='nav'?usd(v):(v>=1000?v.toLocaleString('en-US',{maximumFractionDigits:0}):v.toFixed(2))}

function model(t){
  var S=t.series||{};
  var tier=(S.tier||[]).map(function(p){return {t:Date.parse(p.ts),tier:p.tier}}).filter(function(p){return !isNaN(p.t)}).sort(function(a,b){return a.t-b.t});
  if(!tier.length)return null;
  var t0=tier[0].t, tEnd=Math.max(Date.parse(t.generated_et)||0,tier[tier.length-1].t);
  var ser=SER.map(function(d){
    var raw=(S[d.k]||[]).map(function(p){return Array.isArray(p)?{t:Date.parse(p[0]),v:p[1]}:{t:Date.parse(p.ts),v:p.usd_adj!=null?p.usd_adj:p.usd}}).filter(function(p){return !isNaN(p.t)&&p.v!=null}).sort(function(a,b){return a.t-b.t});
    var base=null;raw.forEach(function(p){if(p.t<=t0)base=p.v});if(base==null&&raw.length)base=raw[0].v;
    var pts=[];if(base!=null)pts.push({t:t0,v:base,p:0});
    raw.forEach(function(p){if(p.t>t0)pts.push({t:p.t,v:p.v,p:(p.v/base-1)*100})});
    return {k:d.k,label:d.label,color:d.color,w:d.w||2.2,pts:pts,base:base};
  });
  return {tier:tier,t0:t0,tEnd:tEnd,ser:ser};
}
function tierAt(ms){var r=M.tier[0];M.tier.forEach(function(p){if(p.t<=ms)r=p});return r.tier}
function asOf(s,ms){var r=null;s.pts.forEach(function(p){if(p.t<=ms)r=p});return r}


var PLAIN={GREEN:['All clear','Run the normal plan. No de-risking.'],YELLOW:['Caution','Seatbelt on: finish approved exits, no new lottery bets, keep core and the resting BTC/TAO ladders.'],ORANGE:['Shields up','Cut risk now: sell lottery names, cancel non-core bids, halve mid alts and non-core stocks.'],RED:['Storm','Protect the book: sell remaining alts, close short puts, hedge TSLA, raise cash.']};
function taCard(){
  var ta=T.turnaround;
  if(!ta||!ta.signals)return '<section class="card wide" id="turnaround"><h2 style="margin:0">Turnaround signals (offense)</h2><p class="note">Turnaround data is not available right now. Try Refresh.</p></section>';
  var rows=ta.signals.map(function(s){
    return '<div class="ta-row"><div class="ta-name"><b>'+esc(s.name)+'</b><small>'+esc(s.question||'')+'</small></div>'+
      '<div class="ta-val"><b>'+esc(s.reading)+'</b><small>'+esc(s.trend||'')+(s.stale?' <span class="ta-stale">(last good reading)</span>':'')+(s.as_of?' · as of '+esc(s.as_of):'')+'</small></div>'+
      '<span class="ta-pill" data-s="'+esc(s.status)+'">'+esc(s.status)+'</span></div>'}).join('');
  var warm=ta.signals.filter(function(s){return s.status==='FIRING'||s.status==='WARMING'});
  return '<section class="card wide" id="turnaround"><h2 style="margin:0">Turnaround signals (offense)</h2><p class="note">Seven early signs that a bottom is forming. Defense says when to protect; this says when to deploy cash.</p>'+
    '<div class="ta-head"><span class="ta-badge" data-s="'+esc(ta.stage)+'">'+esc(ta.stage)+'</span><div class="ta-score">'+ta.firing+' of '+ta.total+' firing <span>· '+ta.warming+' warming · '+ta.waiting+' waiting'+(ta.no_data?' · '+ta.no_data+' no data':'')+'</span></div>'+
    '<p class="ta-take"><b>'+esc(ta.verdict)+'.</b> '+esc(ta.summary||'')+'</p></div>'+
    (warm.length?'<div class="ta-quick">'+warm.map(function(s){return '<span class="ta-pill" data-s="'+esc(s.status)+'">'+esc(s.status)+'</span> '+esc(s.name)}).join('<span class="sep"></span>')+'</div>':'')+
    '<details class="calm-d"><summary>See all '+ta.signals.length+' signals and readings</summary><div class="ta-list">'+rows+'</div><p class="note">'+esc(ta.rules||'')+' Updated '+esc(etStamp(ta.generated_et))+'.</p></details></section>';
}

function render(){
  var m=$('main');var tr=T.tier;var pb=(T.playbook&&T.playbook.tiers)||{};var cur=pb[tr]||{};
  var oo=T.orange_or_worse||{};var P=PLAIN[tr]||['',''];var ta=T.turnaround||{};
  var conf=T.confirmed?'Confirmed'+(T.streak_days!=null?', held '+T.streak_days+' day'+(T.streak_days===1?'':'s'):''):'Not confirmed yet (day '+(T.streak_days||1)+' of 2)';
  var nextTier=TR[Math.min(3,TR.indexOf(tr)+1)], nx=pb[nextTier]||{};
  var short=(cur.actions||[]).map(function(a){return '<li>'+esc(a.title.replace(/\.$/,''))+'</li>'}).join('');
  var full=(cur.actions||[]).map(function(a){return '<li><b>'+esc(a.title)+'</b>'+(a.detail?' <span class="muted">'+esc(a.detail)+'</span>':'')+'</li>'}).join('');
  var stats=M.ser.map(function(s){var l=s.pts[s.pts.length-1];var p=l?l.p:null;return '<div class="th-stat" style="--c:'+s.color+'"><small><i></i>'+esc(s.label)+'</small><b class="'+(p>0?'pos':(p<0?'neg':''))+'">'+pct(p,true)+'</b><small>'+(l?px(s.k,l.v):'n/a')+'</small></div>'}).join('');
  var ctl=SER.map(function(d){return '<label style="--c:'+d.color+'"><input type="checkbox" data-s="'+d.k+'"'+(on[d.k]?' checked':'')+'/><i></i>'+esc(d.label)+'</label>'}).join('')+'<label><input type="checkbox" data-s="bands"'+(on.bands?' checked':'')+'/>Threat colors</label>';
  var gcount=T.counts||{};
  var byKey={};(T.indicators||[]).forEach(function(i){byKey[i.key]=i});
  var groups=['RED','ORANGE','YELLOW','GREEN'].map(function(g){
    var ks=(T.groups&&T.groups[g])||[];
    var rows=ks.map(function(k){var i=byKey[k];if(!i)return '';return '<tr><td>'+esc(i.short||i.name)+'<small>'+esc(i.name)+(i.note?' · '+esc(i.note):'')+(i.as_of?' · as of '+esc(i.as_of):'')+'</small></td><td>'+esc(i.value)+esc(i.unit||'')+'</td></tr>'}).join('');
    return '<details class="th-grp" data-g="'+g+'"'+(((g==='RED'||g==='ORANGE')&&ks.length)?' open':'')+'><summary>'+g+' <span class="th-n">'+ks.length+' of '+((T.indicators||[]).length)+' gauges</span></summary>'+(ks.length?'<table>'+rows+'</table>':'<p class="note" style="padding:0 12px 10px">None right now.</p>')+'</details>';
  }).join('');
  var hot=oo.last_ts?'It has touched ORANGE or worse '+oo.episodes+' time'+(oo.episodes===1?'':'s')+' since the record began; the last time was '+etStamp(oo.last_ts)+'.':'It has not touched ORANGE since the record began.';
  var nGauges=(T.indicators||[]).length;
  m.innerHTML='<section class="pagehead"><h1>Market threat</h1><p>'+nGauges+' gauges watch for a market breakdown (defense). Seven signals watch for a bottom (offense).</p></section>'+
  '<div class="th-duo"><a class="th-tile" href="#th-play" data-t="'+esc(tr)+'"><small>Defense</small><span class="tbadge'+(tr==='YELLOW'?' y':'')+'" style="background:'+TC[tr]+'">'+esc(tr)+'</span><b>'+esc(P[0])+'</b><span class="muted">'+esc(conf)+'</span></a>'+
    '<a class="th-tile" href="#turnaround"><small>Offense</small><span class="ta-badge" data-s="'+esc(ta.stage||'')+'">'+(ta.firing!=null?ta.firing+' / '+ta.total:'n/a')+'</span><b>'+esc(ta.stage?String(ta.stage).toLowerCase().replace(/(^|[ /])([a-z])/g,function(x,p,c){return p+c.toUpperCase()}):'No data')+'</b><span class="muted">'+esc(ta.verdict||'')+'</span></a></div>'+
  '<section class="card wide" id="th-play"><h2 style="margin:0 0 4px">What to do at '+esc(tr)+(cur.name?' ("'+esc(cur.name)+'")':'')+'</h2><p class="th-say">'+esc(P[1])+'</p>'+
    (short?'<ol class="th-steps">'+short+'</ol>':'')+
    '<p class="th-core">Core (TSLA, SPCX, BTC, SOL) is never sold on this gauge below RED. TAO is held at ORANGE.</p>'+
    '<details class="calm-d"><summary>Full playbook, gauge counts and rules</summary>'+
      (full?'<ol class="th-full">'+full+'</ol>':'')+
      '<div class="th-kv"><span><small>Gauges</small>'+['RED','ORANGE','YELLOW','GREEN'].map(function(g){return (gcount[g]||0)+' '+g.toLowerCase()}).join(' · ')+'</span><span><small>Updated</small>'+esc(etStamp(T.updated_et))+'</span><span><small>Chart refreshed</small>'+esc(etStamp(T.generated_et))+'</span></div>'+
      '<p class="note">'+(T.why?esc(T.why)+'. ':'')+esc(hot)+'</p>'+
      '<p class="note">TAO is a conviction seat: cut only on a thesis break, its own exit label, or at RED.</p>'+
      (tr!=='RED'&&nx.trigger?'<p class="note">Next step up, '+esc(nextTier)+': '+esc(nx.trigger)+'</p>':'')+
      '<p class="note">'+esc(T.confirm_rule||'')+' Steps are planned, not placed.</p></details></section>'+
  '<section class="card wide"><h2 style="margin:0">Threat level vs. the market and our book</h2><p class="note">% change since '+esc(etStamp(T.record_started_et))+'. Hover or drag to read any moment.</p>'+
    '<div class="th-stats">'+stats+'</div><div class="th-ctl" id="th-ctl">'+ctl+'</div><div id="th-chart" class="th-chart"></div>'+
    '<details class="calm-d"><summary>How to read this chart</summary><div class="th-leg"><span><i style="background:'+TC.GREEN+'"></i>GREEN</span><span><i style="background:'+TC.YELLOW+'"></i>YELLOW</span><span><i style="background:'+TC.ORANGE+'"></i>ORANGE</span><span><i style="background:'+TC.RED+'"></i>RED</span><span>Background colour = the threat tier at that time. Stock lines are flat when markets are closed (nights, weekends); BTC trades around the clock.</span></div>'+
    '<p class="note">Every line is the % change since the first recorded reading, so they share one axis. '+esc((T.series_meta&&T.series_meta.portfolio_note)||'')+(T.series_meta&&T.series_meta.portfolio_deposits_removed&&T.series_meta.portfolio_deposits_removed.length?'':' No owner deposits since the record began.')+' Prices from Yahoo ('+esc((T.series_meta&&T.series_meta.interval)||'30m')+' bars). History starts Dec 9, 2026 and grows automatically: '+(T.points_recorded||0)+' gauge readings so far.</p></details></section>'+
  taCard()+
  '<section class="card wide"><h2>Defense: all '+nGauges+' gauges</h2><p class="note">Red and orange gauges are open; tap a colour to see the rest.</p>'+groups+'<p class="muted"><a href="index.html">← Home</a> · <a href="pace.html">Goal pace</a></p></section>';
  m.querySelectorAll('#th-ctl input').forEach(function(c){c.addEventListener('change',function(){on[c.dataset.s]=c.checked;try{localStorage.setItem('bg-threat-on',JSON.stringify(on))}catch(e){};draw()})});
  draw();
}

function draw(){
  var host=$('#th-chart');if(!host||!M)return;
  var narrow=host.clientWidth<560;
  var w=narrow?420:960, hTop=narrow?250:340, hGap=22, hTier=narrow?84:96, L=narrow?44:60, R=narrow?10:16, TP=10, B=28;
  var h=TP+hTop+hGap+hTier+B;
  var t0=M.t0,tEnd=M.tEnd;
  var X=function(ms){return L+(ms-t0)/(tEnd-t0)*(w-L-R)};
  var vis=M.ser.filter(function(s){return on[s.k]&&s.pts.length});
  var lo=0,hi=0;vis.forEach(function(s){s.pts.forEach(function(p){if(p.p<lo)lo=p.p;if(p.p>hi)hi=p.p})});
  var pad=Math.max((hi-lo)*0.08,0.3);lo-=pad;hi+=pad;
  var Y=function(v){return TP+(hi-v)/(hi-lo)*hTop};
  var yT=function(tier){var i=TR.indexOf(tier);return TP+hTop+hGap+hTier-8-i*(hTier-16)/3};
  var svg=['<svg viewBox="0 0 '+w+' '+h+'" class="th-svg" role="img" aria-label="Threat tier over time against portfolio, S&P 500, QQQ and BTC, percent change since Dec 9. Hover or drag to read any moment.">'];
  // tier bands
  var bandsTop=TP, bandsBot=TP+hTop+hGap+hTier;
  M.tier.forEach(function(p,i){var xa=X(p.t),xb=X(i+1<M.tier.length?M.tier[i+1].t:tEnd);if(xb-xa<0.5)xb=xa+0.5;
    if(on.bands)svg.push('<rect x="'+xa.toFixed(1)+'" y="'+TP+'" width="'+(xb-xa).toFixed(1)+'" height="'+hTop+'" fill="'+TC[p.tier]+'" opacity=".16"/>');
    svg.push('<rect x="'+xa.toFixed(1)+'" y="'+(TP+hTop+hGap)+'" width="'+(xb-xa).toFixed(1)+'" height="'+hTier+'" fill="'+TC[p.tier]+'" opacity=".12"/>');});
  // y grid
  var step=niceStep((hi-lo)/5);
  for(var v=Math.ceil(lo/step)*step;v<=hi;v+=step){var y=Y(v).toFixed(1);
    svg.push('<line class="'+(Math.abs(v)<1e-9?'zero':'grid')+'" x1="'+L+'" x2="'+(w-R)+'" y1="'+y+'" y2="'+y+'"/><text class="ax" x="'+(L-6)+'" y="'+(+y+4)+'" text-anchor="end">'+(v>0?'+':'')+(Math.abs(v)<1e-9?'0':v.toFixed(step<1?1:0))+'%</text>');}
  // x ticks at ET midnights
  var span=(tEnd-t0)/864e5, every=Math.max(1,Math.ceil(span/7)), n=0;
  for(var ms=Math.ceil(t0/36e5)*36e5;ms<=tEnd;ms+=36e5){var o=etp(ms);if(o.hour==='12'&&o.minute==='00'&&o.dayPeriod==='AM'){n++;if((n-1)%every)continue;var x=X(ms).toFixed(1);
    svg.push('<line class="grid" x1="'+x+'" x2="'+x+'" y1="'+TP+'" y2="'+(TP+hTop)+'"/><line class="grid" x1="'+x+'" x2="'+x+'" y1="'+(TP+hTop+hGap)+'" y2="'+bandsBot+'"/><text class="ax" x="'+x+'" y="'+(h-8)+'" text-anchor="middle">'+MON[+o.month-1]+' '+o.day+'</text>');}}
  // lines
  vis.forEach(function(s){
    var arr=[];s.pts.forEach(function(p,i){var prev=s.pts[i-1];if(prev&&s.k!=='nav'&&s.k!=='btc'&&(p.t-prev.t)>2*36e5)arr.push(X(p.t).toFixed(1)+','+Y(prev.p).toFixed(1));arr.push(X(p.t).toFixed(1)+','+Y(p.p).toFixed(1))});
    var pts=arr.join(' ');
    svg.push('<polyline class="ln" style="stroke:'+s.color+';stroke-width:'+s.w+'" points="'+pts+'"/>');
    var l=s.pts[s.pts.length-1];svg.push('<circle cx="'+X(l.t).toFixed(1)+'" cy="'+Y(l.p).toFixed(1)+'" r="3.8" fill="'+s.color+'" stroke="#fff" stroke-width="1.5"/>');
  });
  // tier panel: labels + step line
  TR.forEach(function(t){var y=yT(t).toFixed(1);svg.push('<line class="grid" x1="'+L+'" x2="'+(w-R)+'" y1="'+y+'" y2="'+y+'"/><text class="plab" style="fill:'+TC[t]+'" x="'+(L-6)+'" y="'+(+y+4)+'" text-anchor="end">'+(narrow?t.slice(0,3):t)+'</text>')});
  var sp='',prevY=null;M.tier.forEach(function(p,i){var xa=X(p.t).toFixed(1),y=yT(p.tier).toFixed(1);if(i===0)sp+='M'+xa+','+y;else sp+=' L'+xa+','+prevY+' L'+xa+','+y;prevY=y});
  sp+=' L'+X(tEnd).toFixed(1)+','+prevY;
  svg.push('<path class="tstep" d="'+sp+'"/>');
  M.tier.forEach(function(p){svg.push('<circle cx="'+X(p.t).toFixed(1)+'" cy="'+yT(p.tier).toFixed(1)+'" r="3" fill="'+TC[p.tier]+'" stroke="#14232b" stroke-width="1"/>')});
  if(!narrow)svg.push('<text class="ax" x="'+L+'" y="'+(h-8)+'">'+esc(etStamp(new Date(t0).toISOString()).replace(/, .*$/,''))+' (start)</text>');
  svg.push('<text class="ax" x="'+(w-R)+'" y="'+(TP+hTop+hGap-6)+'" text-anchor="end">Threat tier (each dot = one gauge reading)</text>');
  svg.push('<line class="xh" x1="0" x2="0" y1="'+TP+'" y2="'+bandsBot+'"/><rect class="hit" x="0" y="0" width="'+w+'" height="'+h+'"/></svg><div class="th-tip" hidden></div>');
  host.innerHTML=svg.join('');
  bind(host,w,X,t0,tEnd,L,R);
}
function niceStep(r){var p=Math.pow(10,Math.floor(Math.log10(Math.max(r,1e-6)))),f=r/p;return (f<1.5?1:f<3.5?2:f<7.5?5:10)*p}

function bind(host,w,X,t0,tEnd,L,R){
  var svg=host.querySelector('svg'),xh=svg.querySelector('.xh'),tip=host.querySelector('.th-tip');
  function msAt(cx){var r=svg.getBoundingClientRect();var x=(cx-r.left)/Math.max(r.width,1)*w;var f=(x-L)/(w-L-R);return t0+Math.max(0,Math.min(1,f))*(tEnd-t0)}
  function show(cx){
    var ms=msAt(cx), x=X(ms);xh.setAttribute('x1',x);xh.setAttribute('x2',x);svg.classList.add('scrub');
    var tier=tierAt(ms);
    var lines=['<b>'+esc(etStamp(new Date(ms).toISOString()))+'</b> <span class="tt" style="display:inline-block;background:'+TC[tier]+(tier==='YELLOW'?';color:#2b2100':'')+'">'+tier+'</span>'];
    M.ser.forEach(function(s){if(!on[s.k])return;var p=asOf(s,ms);if(!p)return;lines.push('<span><i class="dot" style="background:'+s.color+'"></i>'+esc(s.label)+' <b>'+pct(p.p,true)+'</b> <span class="mut" style="display:inline">'+px(s.k,p.v)+'</span></span>')});
    lines.push('<span class="mut">% change since '+esc(etStamp(T.record_started_et))+'</span>');
    tip.innerHTML=lines.join('');tip.hidden=false;
    var hr=host.getBoundingClientRect(),sr=svg.getBoundingClientRect();var px_=sr.left-hr.left+x/w*sr.width;var tw=tip.offsetWidth||190;
    tip.style.left=Math.max(0,Math.min(hr.width-tw,px_+12))+'px';
  }
  function hide(){svg.classList.remove('scrub');tip.hidden=true}
  svg.addEventListener('pointermove',function(e){if(e.pointerType==='mouse'||svg.classList.contains('scrub'))show(e.clientX)});
  svg.addEventListener('pointerdown',function(e){e.preventDefault();svg.classList.add('scrub');try{svg.setPointerCapture(e.pointerId)}catch(_){}show(e.clientX)});
  svg.addEventListener('pointerleave',function(e){if(e.pointerType==='mouse')hide()});
  svg.addEventListener('pointerup',function(e){if(e.pointerType!=='mouse')hide()});
  svg.addEventListener('pointercancel',hide);
}

function load(){
  return getJ('threat.json').then(function(t){
    if(!t||!t.tier){$('main').innerHTML='<section class="card wide">Could not load the threat data. Try Refresh.</section>';return}
    T=t;M=model(t);if(!M){$('main').innerHTML='<section class="card wide">No threat readings recorded yet.</section>';return}render();
  });
}
window.addEventListener('resize',function(){if(M)draw()});
document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-refresh]');if(!b)return;e.preventDefault();b.disabled=true;b.textContent='Refreshing…';load().then(function(){b.disabled=false;b.textContent='Refresh'})});
load();
})();
