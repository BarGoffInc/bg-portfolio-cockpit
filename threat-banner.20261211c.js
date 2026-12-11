/* threat-banner.20261211a.js: Market Threat Level bar at the top of Home. Reads threat.json (built by threat.py on every refresh). */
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
function draw(t){
  if(!t||!t.tier){host.setAttribute('data-tier','');host.innerHTML='<div class="tb-main"><span class="tb-lab">Market Threat Level</span><span class="tb-sub">Gauge data not available right now.</span></div><a class="tb-go" href="threat.html">Threat Chart &amp; History →</a>';return}
  host.setAttribute('data-tier',t.tier);
  var drv=(t.drivers||[]).filter(function(d){return d.rating!=='GREEN'});
  var top=drv.slice(0,4), more=drv.length-top.length;
  var chips=top.map(function(d){return '<span class="tchip"><i class="'+d.rating+'"></i>'+esc(d.short)+' <b>'+d.rating+'</b></span>'}).join('')+(more>0?'<span class="tchip">+'+more+' more</span>':'');
  var conf=t.confirmed?'<span class="tb-conf">Confirmed</span>':'<span class="tb-conf no">Unconfirmed</span>';
  var streak=t.streak_days!=null?(t.confirmed?' · held '+t.streak_days+' day'+(t.streak_days===1?'':'s'):' · day '+t.streak_days+' of 2 needed'):'';
  var stale=(Date.now()-Date.parse(t.updated_et))>4*36e5;
  var oo=t.orange_or_worse||{};
  var hot=(oo.last_ts&&(t.tier==='GREEN'||t.tier==='YELLOW'))?' · touched ORANGE '+oo.episodes+'× since Dec 9 (last '+esc(etStamp(oo.last_ts))+')':'';
  var why=t.why?'<div class="tb-sub">'+esc(t.why)+'</div>':'';
  host.innerHTML='<div><div class="tb-lab">Market Threat Level</div><span class="tbadge">'+esc(t.tier)+'</span></div>'+
    '<div class="tb-main"><div class="tb-tier">'+conf+'<span class="tb-sub">'+esc(streak.replace(/^ · /,''))+'</span></div>'+
    '<div class="tb-drv">'+(chips||'<span class="tb-sub">All '+(t.indicators||[]).length+' gauges are GREEN.</span>')+'</div>'+why+
    '<div class="tb-sub">Updated '+esc(etStamp(t.updated_et))+(stale?' — <b style="color:#9b2c2c">gauge is '+esc(ago(t.updated_et))+', may be stale</b>':'')+esc(hot)+'</div></div>'+
    '<div class="tb-act">'+taPill(t.turnaround)+'<a class="tb-go" href="threat.html">Threat Chart &amp; History →</a></div>';
}
function taPill(ta){if(!ta||ta.firing==null)return '';var nm=String(ta.stage).toLowerCase().replace(/(^|[ /])([a-z])/g,function(m,p,c){return p+c.toUpperCase()});return '<a class="tb-ta" data-s="'+esc(ta.stage)+'" href="threat.html#turnaround" title="'+esc(ta.verdict||'')+'"><i></i>Turnaround: '+ta.firing+'/'+ta.total+' ('+esc(nm)+')</a>'}
getJ('threat.json').then(draw);
setInterval(function(){getJ('threat.json').then(function(t){if(t)draw(t)})},300000);
})();
