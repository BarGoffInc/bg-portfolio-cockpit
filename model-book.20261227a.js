/* model-book.20261227a.js (was 20261224a; Dec 27: % P/L column on the holdings table) (was 20261214b; Dec 24 fix: real-book box shows live book value): Conviction's book page (model-book.html). Dec 14, 2026.
   Reads model-book-data.json, written by /workspace/conviction/model-book/model_book.py (mark / rebalance),
   which runs on every 3-hourly book refresh. A paper portfolio: nothing here places trades. */
(function(){
'use strict';
function get(u){return fetch(u+'?_='+Date.now(),{cache:'no-store'}).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function m(v,sign){if(v==null||isNaN(v))return 'n/a';var a=Math.abs(v);var s='$'+Math.round(a).toLocaleString('en-US');return v<0?'−'+s:(sign&&v>0?'+'+s:s)}
function k(v){if(v==null||isNaN(v))return 'n/a';var a=Math.abs(v);var s=a>=1e3?'$'+(a>=1e4?Math.round(a/1e3):(a/1e3).toFixed(1))+'k':'$'+Math.round(a);return v<0?'−'+s:s}
function pc(v,sign){if(v==null||isNaN(v))return 'n/a';var s=Math.abs(v).toFixed(Math.abs(v)<1?2:1)+'%';return v<0?'−'+s:(sign&&v>0?'+'+s:s)}
function cls(v){return v>0.0001?'pos':v<-0.0001?'neg':''}
function dshort(s){var d=new Date(s+'T12:00:00');return d.toLocaleDateString('en-US',{month:'short',day:'numeric'})}
var MAIN=document.getElementById('mb');

function hero(d){
  var n=d.now,st=d.start,mU=n.model_usd-st.model_usd,lU=n.live_adj_usd-st.live_usd,diff=n.model_usd-n.live_adj_usd;
  // Dec 24, 2026: show the live book value (matches book.json / home page); the deposit-adjusted value is only for the comparison.
  var liveNow=(n.live_usd!=null)?n.live_usd:n.live_adj_usd, adj=(n.live_adj_usd!=null)?n.live_adj_usd:liveNow;
  var flows=(d.live_flows_usd!=null)?d.live_flows_usd:((liveNow!=null&&adj!=null)?liveNow-adj:0);
  var head,hc='';
  if(Math.abs(diff)<500){head='Neck and neck so far: the two books are within '+m(Math.max(Math.abs(diff),1))+' of each other.'}
  else if(diff>0){head="Conviction's picks are ahead by "+m(diff)+' ('+pc(n.model_pct-n.live_pct)+' points).';hc='up'}
  else{head='Our real book is ahead by '+m(-diff)+' ('+pc(n.live_pct-n.model_pct)+' points).';hc='down'}
  var day1=!(d.points&&d.points.length);
  return '<section class="card wide"><p class="mb-about">'+esc(d.about)+'</p>'+
    '<div class="mb-head '+hc+'">'+head+'</div>'+
    '<div class="mb-duo">'+
      '<div class="mb-box"><div class="k"><span class="sw m"></span>Conviction\'s picks</div><div class="v">'+m(n.model_usd)+'</div><div class="s '+cls(mU)+'">'+m(mU,1)+' ('+pc(n.model_pct,1)+') since Dec 14</div></div>'+
      '<div class="mb-box"><div class="k"><span class="sw l"></span>Our real book (live value)</div><div class="v">'+m(liveNow)+'</div><div class="s">'+
        (flows>0.5?'Includes '+m(flows)+' of new money put in since Dec 14. ':'')+
        'For the comparison: <b>'+m(adj)+'</b> <span class="'+cls(lU)+'">'+m(lU,1)+' ('+pc(n.live_pct,1)+')</span> since Dec 14'+(flows>0.5?', not counting that new money':'')+'.</div></div>'+
    '</div>'+
    '<p class="mb-small">Both started at '+m(st.model_usd)+' on Dec 14 at night. The headline compares Conviction\'s picks with our real book after removing new money put in since Dec 14, so deposits never count as gains. Updated '+esc(d.as_of_et)+' (real book as of '+esc(n.live_as_of_et||'n/a')+').'+(day1?' This is day one: the first daily comparison shows after tomorrow\'s update.':'')+'</p>'+
    ((d.stale&&d.stale.length)?'<div class="mb-warn">Some prices could not be refreshed this time, so the last known price is used for: '+esc(d.stale.join(', '))+'.</div>':'')+
  '</section>';
}

function chart(d){
  var pts=[{day:d.start.day,mi:100,li:100}].concat((d.points||[]).map(function(p){return{day:p.day,mi:p.model_idx,li:p.live_idx}}));
  var body;
  if(pts.length<2){body='<div class="empty">The chart starts drawing after the first daily update (Dec 15). Both lines begin at the same spot.</div>'}
  else{
    var W=640,H=260,L=46,R=12,T=12,B=28,vals=[];
    pts.forEach(function(p){vals.push(p.mi-100);if(p.li!=null)vals.push(p.li-100)});
    var lo=Math.min.apply(null,vals.concat([0])),hi=Math.max.apply(null,vals.concat([0]));var pad=Math.max((hi-lo)*0.12,0.5);lo-=pad;hi+=pad;
    var X=function(i){return L+(W-L-R)*(pts.length===1?0:i/(pts.length-1))},Y=function(v){return T+(H-T-B)*(1-(v-lo)/(hi-lo))};
    var step=(hi-lo)/4,g='';
    for(var j=0;j<=4;j++){var v=lo+step*j;g+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+Y(v).toFixed(1)+'" y2="'+Y(v).toFixed(1)+'" stroke="#e3e8eb"/><text x="'+(L-6)+'" y="'+(Y(v)+4).toFixed(1)+'" text-anchor="end" font-size="11" fill="#6b7c85">'+(v>0?'+':'')+v.toFixed(1)+'%</text>'}
    g+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+Y(0).toFixed(1)+'" y2="'+Y(0).toFixed(1)+'" stroke="#9aa9b1" stroke-dasharray="3 3"/>';
    var every=Math.max(1,Math.ceil(pts.length/6));
    pts.forEach(function(p,i){if(i%every===0||i===pts.length-1)g+='<text x="'+X(i).toFixed(1)+'" y="'+(H-8)+'" text-anchor="middle" font-size="11" fill="#6b7c85">'+dshort(p.day)+'</text>'});
    function line(key,col){var s='',dots='';pts.forEach(function(p,i){if(p[key]==null)return;s+=(s?'L':'M')+X(i).toFixed(1)+' '+Y(p[key]-100).toFixed(1);});var lp=pts[pts.length-1];
      if(lp[key]!=null)dots='<circle cx="'+X(pts.length-1).toFixed(1)+'" cy="'+Y(lp[key]-100).toFixed(1)+'" r="3.5" fill="'+col+'"/>';
      return '<path d="'+s+'" fill="none" stroke="'+col+'" stroke-width="2.5" stroke-linejoin="round"/>'+dots}
    body='<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Change since Dec 14: Conviction\'s picks versus our real book">'+g+line('li','#d08a1e')+line('mi','#0f6e6e')+'</svg>';
  }
  return '<section class="card wide mb-chart"><h2 class="mb-h2">Change since Dec 14</h2><p class="mb-sub">One point a day. Above the dashed line means up since the start.</p>'+body+
    '<div class="mb-legend"><span><span class="sw m"></span> Conviction\'s picks</span><span><span class="sw l"></span> Our real book</span></div></section>';
}

// Dec 27, 2026: % P/L column. Uses the generator's gain_pct (gain / cost; for "paid to wait" puts the cost is the cash set aside).
// Treasury bills carry interest as the gain but no gain_pct, so the % is interest / (value - interest). Cash with no gain shows an em dash.
function plPct(r){
  if(r.gain_pct!=null&&!isNaN(r.gain_pct))return r.gain_pct;
  if(r.gain_usd!=null&&r.value!=null&&(r.value-r.gain_usd)>0)return r.gain_usd/(r.value-r.gain_usd)*100;
  return null;
}
function plTxt(v){if(v==null||isNaN(v))return '—';return (v>0?'+':'')+pc(v)}
function holdings(d){
  var rows=d.holdings||[],h='<div class="mb-rows"><details class="mb-row hd" open><summary><span>Name / how it\'s held</span><span class="num">Share</span><span class="num">Value</span><span class="num">Gain</span><span class="num">% P/L</span></summary></details>';
  rows.forEach(function(r){
    var more=(r.detail||[]).filter(Boolean).map(function(x){return '<p>'+esc(x)+'</p>'}).join('');
    h+='<details class="mb-row'+(r.cash?' cash':'')+'"><summary><span><span class="nm">'+esc(r.name)+'</span><span class="hw">'+esc(r.how)+'</span></span>'+
      '<span class="num">'+pc(r.weight)+'</span><span class="num">'+k(r.value)+'</span><span class="num '+cls(r.gain_usd)+'">'+(r.gain_usd==null?'—':(r.gain_usd>0?'+':'')+k(r.gain_usd))+'</span>'+
      '<span class="num '+cls(plPct(r))+'">'+plTxt(plPct(r))+'</span></summary>'+
      (more?'<div class="more">'+more+'</div>':'')+'</details>';
  });
  h+='</div>';
  return '<section class="card wide"><h2 class="mb-h2">What Conviction holds</h2><p class="mb-sub">Tap a row for the details. "Paid to wait" means we were paid to agree to buy at a lower price, with the cash set aside.</p>'+h+'</section>';
}

function gaps(d){
  var g=(d.gaps||[]),top=g.slice(0,8),rest=g.slice(8);
  var mx=Math.max.apply(null,g.map(function(x){return Math.max(x.model_w,x.live_w)}).concat([1]));
  function row(x){
    var big=Math.abs(x.gap);var t;
    if(big<0.5)t='About the same in both.';
    else if(x.gap>0)t=(x.live_w<0.1?'Not in our real book. ':'')+'Conviction has '+pc(big)+' more of the book here.';
    else t=(x.model_w<0.1?'Conviction owns none. ':'')+'Our real book has '+pc(big)+' more here.';
    var notes=[];if(x.model_puts&&x.model_puts.length)notes.push('Conviction is also paid to wait to buy at $'+x.model_puts.join(', $'));
    if(x.live_puts&&x.live_puts.length)notes.push('our real book is paid to wait to buy at $'+x.live_puts.join(', $'));
    if(notes.length)t+=' '+notes.join('; ').replace(/^./,function(c){return c.toUpperCase()})+'.';
    return '<div class="mb-gap"><span class="nm">'+esc(x.name)+'</span><div><div class="txt">'+esc(t)+'</div><div class="mb-bars">'+
      '<span>Conviction</span><span class="mb-bar m"><i style="width:'+(Math.max(0,x.model_w)/mx*100).toFixed(1)+'%"></i></span><span>'+pc(x.model_w)+'</span>'+
      '<span>Real book</span><span class="mb-bar l"><i style="width:'+(Math.max(0,x.live_w)/mx*100).toFixed(1)+'%"></i></span><span>'+pc(x.live_w)+'</span></div></div></div>';
  }
  var c=d.cash_compare||{};
  return '<section class="card wide"><h2 class="mb-h2">Biggest differences from our real book</h2><p class="mb-sub">Share of each book in each name: shares, coins and calls (Hyperliquid trades count at full size). Cash: Conviction '+pc(c.model_w)+' (including cash set aside for "paid to wait" deals), real book '+pc(c.live_w)+'.</p>'+
    top.map(row).join('')+(rest.length?'<details class="mb-more"><summary>Show '+rest.length+' smaller differences</summary>'+rest.map(row).join('')+'</details>':'')+'</section>';
}

function changes(d){
  var c=d.changes||[];
  var li=c.map(function(x){var long=x.what&&x.what.length>140;
    return '<li><div class="d">'+esc(dshort(x.date))+'</div><div class="w">'+esc(x.why)+'</div>'+(long?'<details><summary>What changed</summary><p>'+esc(x.what).replace(/; /g,'<br>')+'</p></details>':'<div class="mb-small" style="margin:0">'+esc(x.what)+'</div>')+'</li>'}).join('');
  return '<section class="card wide"><h2 class="mb-h2">Changes and why</h2><p class="mb-sub">Every change Conviction makes to its book, newest first, at the price that day.</p><ul class="mb-log">'+li+'</ul>'+
    '<details class="mb-more"><summary>How this is measured</summary><ul class="mb-notes">'+(d.notes||[]).map(function(n){return '<li>'+esc(n)+'</li>'}).join('')+'</ul></details></section>';
}


function plan(d){
  var p=d.plan;if(!p)return '';var f=p.fully_invested||{},x=p.exits||{},h='';
  if(f.rows){
    h+='<details class="mb-more" open><summary>'+esc(f.title)+'</summary><p class="mb-sub">'+esc(f.intro)+'</p><div class="mb-rows">'+
      f.rows.map(function(r){return '<div class="mb-gap"><span class="nm">'+esc(r.name)+'</span><div class="txt"><b>'+r.now+'% → '+r.target+'%</b> '+esc(r.when)+'</div></div>'}).join('')+
      '</div><p class="mb-small">'+esc(f.same)+'</p><p class="mb-small">'+esc(f.mix)+'</p></details>';
  }
  if(x.rules){
    h+='<details class="mb-more"><summary>'+esc(x.title)+'</summary><p class="mb-sub">'+esc(x.intro)+'</p><ol class="mb-notes">'+x.rules.map(function(r){return '<li>'+esc(r)+'</li>'}).join('')+'</ol></details>';
  }
  return '<section class="card wide"><h2 class="mb-h2">The plan from here</h2><p class="mb-sub">Nothing below is bought yet. The book starts with the cash on the side.</p>'+h+'</section>';
}

get('model-book-data.json').then(function(d){
  if(!d||!d.now){MAIN.innerHTML='<section class="card wide">Conviction\'s book data could not be loaded. Try Refresh.</section>';return}
  MAIN.innerHTML=hero(d)+chart(d)+holdings(d)+plan(d)+gaps(d)+changes(d);
});
})();
