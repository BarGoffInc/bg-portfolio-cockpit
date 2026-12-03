/* The plan, in two parts: long-term core + value/oversold sleeve (2026-12-02a: live house scores on both tables from ranking.json; Wait vs Qualifies legend). Data: plan-sleeves.json write-up + ranking.json scores. Read-only. */
(function(){
  if(document.body.dataset.page!=='plan')return;
  var D=null,esc=function(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});};
  function ageDays(t){var m=String(t||'').match(/([A-Z][a-z]{2}) (\d{1,2}), (\d{4})/);if(!m)return null;var d=new Date(m[1]+' '+m[2]+', '+m[3]+' 12:00:00');if(isNaN(d))return null;return Math.max(0,Math.round((Date.now()-d.getTime())/864e5));}
  var LIVE={};
  function html(){
    var c=D.core,s=D.sleeve;
    var core='<section class="card wide ps-part" data-ps><h2>'+esc(c.title)+'</h2><p class="muted">'+esc(c.blurb)+'</p>'+
      '<table class="rk ps"><tr><th>Name</th><th>Score <small>(live house score)</small></th><th>Target <small>(Nov 23)</small></th><th>Plan</th><th>Exit if a week closes</th></tr>'+
      c.rows.map(function(r){return '<tr><td><a href="charts.html?t='+encodeURIComponent(r.t)+'"><b>'+esc(r.t)+'</b></a></td><td>'+(LIVE[r.t]!=null?LIVE[r.t]:(r.score==null?'—':r.score))+'</td><td>'+esc(r.target)+'</td><td>'+esc(r.plan)+'</td><td>'+esc(r.stop)+'</td></tr>';}).join('')+
      '</table><p class="muted">'+esc(c.foot)+'</p></section>';
    var tag=function(st){return st==='Qualifies'?'go':(st==='Wait'||st==='Waiting for price')?'hold':'';};
    var liveScore=function(r){return LIVE[r.t]!=null?LIVE[r.t]:(r.score==null?'not scored':r.score);};
    var sl='<section class="card wide ps-part" data-ps><h2>'+esc(s.title)+'</h2><p class="muted">'+esc(s.blurb)+'</p><p class="lead"><b>Budget:</b> '+esc(s.budget)+'</p>'+
      '<table class="rk ps"><tr><th>Name</th><th>Score <small>(live house score)</small></th><th>Status <small>(Nov 23)</small></th><th>Why <small>(Nov 23)</small></th></tr>'+
      s.rows.map(function(r){return '<tr><td><a href="charts.html?t='+encodeURIComponent(r.t)+'"><b>'+esc(r.t)+'</b></a></td><td>'+liveScore(r)+'</td><td><span class="tag '+tag(r.status)+'">'+esc(r.status)+'</span></td><td>'+esc(r.why)+'</td></tr>';}).join('')+
      '</table>'+
      '<div class="ps-legend">'+
      '<p><b>What the columns mean.</b> <b>Score</b> is today\'s house score from the same ranking board used on Charts, Score a ticker, and the ranking table lower on this page. 60 is the minimum for new money. <b>Status</b> and <b>Why</b> are from the Nov 23 plan reset. They are not recalculated daily, so a name can still show an old status after the price has moved.</p>'+
      '<p><b>Qualifies</b> means the name had passed the sleeve gate, and at least one buy rung was close enough to place, on that Nov 23 reset. A rung was “OK to set now” only if the name was a stock (crypto buys were paused), it looked oversold, and the buy price was within about one and a half weekly moves of the then-current price.</p>'+
      '<p><b>Wait</b> means the name had passed the sleeve gate, but no rung was ready to place yet. Usual reasons at the time: crypto was risk-off until Bitcoin’s weekly trend turned up; the name was not oversold yet; or the buy level was still too far below the price. CBRS is listed as Wait because the live short put is the entry, not a new stock ladder.</p>'+
      '<p><b>Needs house review</b> means the screen score was 60 or higher, but the name still needed a house review (or could not be traded in our accounts) before money. <b>Hold, no adds</b> means we already hold it, but it was below its gate — usually a score under 60 — so we only exit, we do not add.</p>'+
      '</div>'+
      '<details><summary>Sleeve rules</summary><ul class="plain">'+s.rules.map(function(x){return '<li>'+esc(x)+'</li>';}).join('')+'</ul></details></section>';
    var age=ageDays(D.as_of_et);
    var top='<section class="card wide market" data-ps><h2>Plan reset of '+esc(String(D.as_of_et).replace(/\s*\(reset\)/,'').replace(/,\s*2026.*$/,''))+(age!=null?' <span class="ps-age">'+age+' day'+(age===1?'':'s')+' old</span>':'')+'</h2>'+
      '<p class="ps-stale"><b>This is the Nov 23 reset write-up, not a daily update.</b> Percentages, status, and scores written into the sentences below were true on that date. The Score column in the tables is today\'s house score, from the same ranking board as Charts. Live prices, levels and calls are on <a href="charts.html">Charts</a>.</p>'+
      '<p class="lead">'+esc(D.cta)+'</p><p class="muted">'+esc(D.tsla_clash)+'</p><p class="muted">Written '+esc(D.as_of_et)+'</p></section>';
    return top+core+sl;
  }
  function inject(){
    var m=document.querySelector('main');if(!m||!D)return;
    if(m.querySelector('[data-ps]'))return;
    var head=m.querySelector('.pagehead');if(!head)return;
    var p=head.querySelector('p');if(p)p.textContent='Two parts: a long-term core we only add to at planned support, and a value + oversold sleeve open to anything on sale.';
    head.insertAdjacentHTML('afterend',html());
    m.querySelectorAll('section.card h2').forEach(function(h){if(/^The \d+ seats/.test(h.textContent))h.textContent=h.textContent.replace(/^The (\d+) seats/,'Core seat detail ($1 seats)');});
  }
  var st=document.createElement('style');st.textContent='.ps-age{font-size:12px;font-weight:700;background:#fdf3e1;color:#b7791f;border-radius:999px;padding:2px 10px;margin-left:8px;vertical-align:2px}.ps-stale{background:#fdf3e1;border-radius:10px;padding:8px 12px;font-size:13px;margin:6px 0 10px}table.ps th small{font-weight:400;text-transform:none;letter-spacing:0}table.ps td{vertical-align:top}table.ps td:nth-child(4){min-width:220px}.ps-legend{margin:12px 0 8px;padding:10px 12px;background:#f4f7f8;border-radius:10px;font-size:13.5px;line-height:1.45;color:#24353c}.ps-legend p{margin:0 0 8px}.ps-legend p:last-child{margin:0}.how-rules h3{font-size:14px;margin:14px 0 4px}.how-rules p,.how-rules ul{margin:0 0 8px}@media(max-width:640px){table.ps{font-size:12px}}';document.head.appendChild(st);
  Promise.all([fetch('plan-sleeves.json?b='+Date.now(),{cache:'no-store'}).then(function(r){return r.json();}),fetch('ranking.json?b='+Date.now(),{cache:'no-store'}).then(function(r){return r.json();}).catch(function(){return null;})]).then(function(a){var j=a[0];((a[1]&&a[1].board)||[]).forEach(function(x){if(x&&x.tk&&x.score!=null)LIVE[x.tk]=x.score;});D=j;inject();
    var m=document.querySelector('main');if(m)new MutationObserver(function(){inject();}).observe(m,{childList:true});}).catch(function(){});
})();
