/* threat-banner.20261212a.js (Dec 12 plain-English pass; was 20261211c): Market Threat Level bar at the top of Home. Reads threat.json (built by threat.py on every refresh). */
(function(){
'use strict';

function $(s,r){return (r||document).querySelector(s)}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function getJ(u){return fetch(u+(u.indexOf('?')<0?'?':'&')+'_='+Date.now(),{cache:'no-store'}).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}
var MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function etp(ms){var p=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit',hour12:true}).formatToParts(new Date(ms));var o={};p.forEach(function(x){o[x.type]=x.value});return o}
function etStamp(ts){var ms=Date.parse(ts);if(isNaN(ms))return '';var o=etp(ms);return MON[+o.month-1]+' '+o.day+', '+o.hour+':'+o.minute+' '+o.dayPeriod+' ET'}
function ago(ts){var m=(Date.now()-Date.parse(ts))/6e4;if(isNaN(m))return '';if(m<60)return Math.max(1,Math.round(m))+' min ago';if(m<2880)return Math.round(m/60)+' h ago';return Math.round(m/1440)+' days ago'}

var host=document.getElementById('threat-banner');if(!host)return;
var PLAIN={GREEN:'All clear: run the normal plan.',YELLOW:'Caution: seatbelt on. No new lottery bets; core stays.',ORANGE:'Shields up: cut risk per the playbook.',RED:'Storm: protect the book, raise cash.'};
function draw(t){
  if(!t||!t.tier){host.setAttribute('data-tier','');host.innerHTML='<div class="tb-main"><span class="tb-lab">Market Threat Level</span><span class="tb-sub">Gauge data not available right now.</span></div><a class="tb-go" href="threat.html">Details &rarr;</a>';return}
  host.setAttribute('data-tier',t.tier);
  var drv=(t.drivers||[]).filter(function(d){return d.rating!=='GREEN'});
  var top=drv.slice(0,3), more=drv.length-top.length;
  var chips=top.map(function(d){return '<span class="tchip" title="'+esc(d.rating)+'"><i class="'+d.rating+'"></i>'+esc(d.short)+'</span>'}).join('')+(more>0?'<a class="tchip tmore" href="threat.html">+'+more+' more</a>':'');
  var state=t.confirmed?('Confirmed'+(t.streak_days!=null?', held '+t.streak_days+' day'+(t.streak_days===1?'':'s'):'')):('Not confirmed yet'+(t.streak_days!=null?' (day '+t.streak_days+' of 2)':''));
  var stale=(Date.now()-Date.parse(t.updated_et))>4*36e5;
  var oo=t.orange_or_worse||{};
  var tip=(t.why?t.why+'. ':'')+((oo.last_ts&&(t.tier==='GREEN'||t.tier==='YELLOW'))?'Touched ORANGE '+oo.episodes+'x since Dec 9 (last '+etStamp(oo.last_ts)+').':'');
  host.innerHTML='<div class="tb-l"><div class="tb-lab">Market Threat Level</div><span class="tbadge">'+esc(t.tier)+'</span></div>'+
    '<div class="tb-main"><div class="tb-say">'+esc(PLAIN[t.tier]||'')+'</div>'+
    '<div class="tb-drv"><span class="tb-sub tb-why" title="'+esc(tip)+'">'+esc(state)+' \u00b7 driven by</span>'+(chips||'<span class="tb-sub">all '+(t.indicators||[]).length+' gauges calm</span>')+'</div>'+
    '<div class="tb-sub">Updated '+esc(etStamp(t.updated_et))+(stale?' \u2014 <b style="color:#9b2c2c">'+esc(ago(t.updated_et))+', may be stale</b>':'')+'</div></div>'+
    '<div class="tb-act">'+taPill(t.turnaround)+'<a class="tb-go" href="threat.html">Details &amp; history &rarr;</a></div>';
}
function taPill(ta){if(!ta||ta.firing==null)return '';var nm=String(ta.stage).toLowerCase().replace(/(^|[ /])([a-z])/g,function(m,p,c){return p+c.toUpperCase()});return '<a class="tb-ta" data-s="'+esc(ta.stage)+'" href="threat.html#turnaround" title="Turnaround (offense): early signs a bottom is forming. '+esc(ta.verdict||'')+'"><i></i>Turnaround '+ta.firing+'/'+ta.total+' \u00b7 '+esc(nm)+'</a>'}
getJ('threat.json').then(draw);
setInterval(function(){getJ('threat.json').then(function(t){if(t)draw(t)})},300000);
})();
