/* The plan, in two parts: long-term core + value/oversold sleeve (2026-12-02b: Part 2 Status/Why refreshed from live board, prices, Charts FV; 2026-12-02a: live house scores). Data: plan-sleeves.json + ranking.json. Read-only. */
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
    var tag=function(st){return st==='Qualifies'?'go':(st==='Wait'||st==='Waiting for price'||st==='Hold, no adds'||st==='Below gate'||st==='No new money'||st==='Needs house review')?'hold':'';};
    var liveScore=function(r){return LIVE[r.t]!=null?LIVE[r.t]:(r.score==null?'not scored':r.score);};
    var sl='<section class="card wide ps-part" data-ps><h2>'+esc(s.title)+'</h2><p class="muted">'+esc(s.blurb)+'</p><p class="lead"><b>Budget:</b> '+esc(s.budget)+'</p>'+
      '<table class="rk ps"><tr><th>Name</th><th>Score <small>(live house score)</small></th><th>Status <small>(Dec 2)</small></th><th>Why <small>(Dec 2)</small></th></tr>'+
      s.rows.map(function(r){return '<tr><td><a href="charts.html?t='+encodeURIComponent(r.t)+'"><b>'+esc(r.t)+'</b></a></td><td>'+liveScore(r)+'</td><td><span class="tag '+tag(r.status)+'">'+esc(r.status)+'</span></td><td>'+esc(r.why)+'</td></tr>';}).join('')+
      '</table>'+
      '<div class="ps-legend">'+
      '<p><b>What the columns mean.</b> <b>Score</b> is today\'s house score from the same ranking board used on Charts, Score a ticker, and the ranking table lower on this page. 60 is the minimum for new money. <b>Status</b> and <b>Why</b> were refreshed '+(D.sleeve_as_of_et?esc(D.sleeve_as_of_et):'Dec 2, 2026')+' with the same Qualifies / Wait rules as the Nov 23 reset, run on current scores, prices, and rungs. Fair values in Why are the Charts values (values.json), with low-confidence ones labeled.</p>'+
      '<p><b>Qualifies</b> means the name currently passes the sleeve gate, and at least one buy rung is close enough to place. A rung is “OK to set now” only if it is a stock, it looks oversold (a selling-exhaustion tell), and the buy price is within about one and a half weekly moves of the current price.</p>'+
      '<p><b>Wait</b> means the name passes the sleeve gate, but no rung is ready to place yet. Usual reasons: all crypto waits for a closed-week weekly Max Buy; the name is not oversold yet; the buy level is still too far below the price; or a live short put is the entry (CBRS).</p>'+
      '<p><b>Below gate</b> means the live score is under 60, so there is no new money. <b>No new money</b> means the house dropped the name, it cannot be traded in our accounts, or a house pass still blocks a new seat (for example, we already own the related name). <b>Hold, no adds</b> means we already hold it — including orderly exits — so we only exit, we do not add. <b>Needs house review</b> is used only when a 60+ name still has not had a house review.</p>'+
      '</div>'+
      '<details><summary>Sleeve rules</summary><ul class="plain">'+s.rules.map(function(x){return '<li>'+esc(x)+'</li>';}).join('')+'</ul></details></section>';
    var age=ageDays(D.as_of_et);
    var top='<section class="card wide market" data-ps><h2>Plan reset of '+esc(String(D.as_of_et).replace(/\s*\(reset\)/,'').replace(/,\s*2026.*$/,''))+(age!=null?' <span class="ps-age">'+age+' day'+(age===1?'':'s')+' old</span>':'')+'</h2>'+
      '<p class="ps-stale"><b>The core plan text is the Nov 23 reset write-up.</b> Part 2 Status and Why were refreshed '+(D.sleeve_as_of_et?esc(D.sleeve_as_of_et):'Dec 2, 2026')+' from the live house board, current prices, and the same Charts fair values. The Score column is today\'s house score from ranking.json, the same board as Charts and Score a ticker. Live prices, levels and calls are on <a href="charts.html">Charts</a>.</p>'+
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
