/* shell.js: shared header stamp + the "Decision now" strip on every main page.
   Everything is read from existing data (buynow-rank.json statuses, ranking.json regime, engine.json orders,
   consistency-report.json). It states what the data already says; it does not invent calls. */
(function(){
  var own=['home','holdings','plan','returns','ticker']; // v2.js fills the header stamp on these (adds live prices)
  var pg=document.body.getAttribute('data-page')||'';
  function g(u){return fetch(u+'?'+Date.now(),{cache:'no-store'}).then(function(r){return r.json()}).catch(function(){return null})}
  function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
  function money(v){if(v==null)return '';var a=Math.abs(v);return '$'+(a>=1000?Math.round(v).toLocaleString():a>=1?v.toFixed(2):String(+v.toPrecision(4)))}
  var el=document.querySelector('[data-asof]');
  Promise.all([g('book.json'),g('buynow-rank.json'),g('ranking.json'),g('engine.json'),g('consistency-report.json')]).then(function(a){
    var b=a[0],bn=a[1],rk=a[2],en=a[3],cr=a[4];
    if(el&&own.indexOf(pg)<0){
      el.textContent=b&&b.as_of_et?'Holdings as of '+b.as_of_et:'Holdings: could not load';
      var dot=document.querySelector('header .dot');
      if(dot&&b&&b.as_of){var h=(Date.now()-new Date(b.as_of).getTime())/36e5;dot.style.background=h>3?'#e6b84d':'#2ecc71';dot.title=h>3?'Book is older than 3 hours':'Book is fresh';}
    }

    /* Top 10 right now: pinned strip, straight from buynow-rank.json top[0..9] (same order, scores and statuses as the Top 25) */
    if(bn&&bn.top&&bn.top.length&&!document.getElementById('top10-strip')){
      var held={};
      if(b&&b.positions){Object.keys(b.positions).forEach(function(ac){(b.positions[ac]||[]).forEach(function(p){
        if(p.kind==='option'||!(p.qty>0))return;
        var s=String(p.symbol||'').split(' ')[0].replace(/-PERP$/,'').toUpperCase();if(s&&s!=='USDC'&&s!=='USD')held[s]=1;});});}
      if(!document.getElementById('top10-css')){var lk=document.createElement('link');lk.id='top10-css';lk.rel='stylesheet';lk.href='top10.20261209a.css';document.head.appendChild(lk);}
      var t10=bn.top.slice(0,10);
      var chips=t10.map(function(x){
        var st=x.status==='buy'?'buy':(x.status==='hold'?'hold':'wait');
        var rel='';
        if(x.buy1&&x.px)rel='buy 1 '+money(x.buy1);
        else if(x.fair_value&&x.px&&x.fv_conf!=='low')rel=(x.px>=x.fair_value?'+':'')+((x.px/x.fair_value-1)*100).toFixed(0)+'% vs fair value';
        else if(x.px)rel=money(x.px);
        var lbl=st==='buy'?'Buy now':(st==='hold'?'On hold':'Wait');
        var notes=[];if(x.gate_pass===false)notes.push('fails the 60 gate (core name)');if(held[x.t])notes.push('we hold it');
        var tip='#'+x.rank+' '+x.t+' · score '+x.score+' · '+(x.status_label||lbl)+(x.px?' · '+money(x.px):'')+(x.buy1?' · buy 1 '+money(x.buy1):'')+(x.fair_value?' · fair value '+money(x.fair_value)+(x.fv_conf==='low'?' (low conf.)':''):'')+(notes.length?' · '+notes.join(', '):'');
        var href=(x.in_charts===false?'ticker.html?tk=':'charts.html?t=')+encodeURIComponent(x.t);
        return '<a class="t10-chip t10-'+st+'" href="'+href+'" title="'+esc(tip)+'"><span class="t10-r">'+(x.points!=null?'#':'#')+x.rank+'</span><span class="t10-main"><b>'+esc(x.t)+'</b> <span class="t10-s">'+esc(x.score)+'</span><i class="t10-dot" aria-hidden="true"></i>'+(held[x.t]?'<em class="t10-held">held</em>':'')+'</span><span class="t10-sub">'+esc(lbl)+(rel?' · '+esc(rel):'')+'</span></a>';
      }).join('');
      var nb=t10.filter(function(x){return x.status==='buy'}).length;
      var s10=document.createElement('section');s10.id='top10-strip';s10.className='top10-strip';s10.setAttribute('aria-label','Top 10 right now');
      s10.innerHTML='<div class="t10-h"><b>Top 10 right now</b><span class="t10-meta">'+nb+' buyable now · '+(10-nb)+' waiting for a weekly Max Buy · as of '+esc(bn.as_of_et||'unknown')+'</span><a class="t10-more" href="charts.html">Top 25 &rsaquo;</a></div><div class="t10-row">'+chips+'</div><div class="t10-key"><i class="t10-dot t10-d-buy"></i>buyable now (confirmed weekly Max Buy) <i class="t10-dot t10-d-wait"></i>wait for Max Buy <i class="t10-dot t10-d-hold"></i>on hold &middot; ranking order, not a promise; levels are PLANNED, NOT PLACED</div>';
      var hd=document.querySelector('header.top');
      var tb=document.getElementById('threat-banner'),an=tb||hd;if(an&&an.parentNode)an.parentNode.insertBefore(s10,an.nextSibling); /* threat bar stays on top */
    }
    if(!bn||!bn.top||document.getElementById('decision-strip'))return;
    var buy=bn.top.filter(function(x){return x.status==='buy'});
    var hold=bn.top.filter(function(x){return x.status==='hold'});
    var wait=bn.top.filter(function(x){return x.status==='wait'});
    var parts=[];
    parts.push(buy.length?'<b>Buy now (confirmed weekly Max Buy, still a flagged guidepost):</b> '+buy.map(function(x){return '<a href="charts.html?t='+encodeURIComponent(x.t)+'">'+esc(x.t)+'</a> (score '+x.score+(x.cut?', cut '+money(x.cut):'')+')'}).join(', '):'<b>Nothing to buy now.</b> No name has a confirmed weekly Max Buy.');
    if(hold.length)parts.push('<b>On hold:</b> '+hold.map(function(x){return esc(x.t)}).join(', ')+' (Max Buy valid, buy held).');
    parts.push(wait.length+' ranked name'+(wait.length===1?'':'s')+' wait for their weekly Max Buy.');
    var rg=rk&&rk.regime;
    if(rg)parts.push('Crypto '+esc(rg.crypto.state)+': '+esc(rg.crypto.size)+' Stocks '+esc(rg.stock.state)+': '+esc(rg.stock.size));
    if(en&&en.orders&&en.orders.count!=null)parts.push(en.orders.count+' open order'+(en.orders.count===1?'':'s')+' on the account APIs (levels elsewhere are PLANNED, NOT PLACED).');
    var ok=cr?cr.ok:null;
    var chk=ok==null?'':(ok?'<span class="ds-ok">Data check passed</span>':'<span class="ds-bad">Data check found drift: numbers may disagree</span>');
    var d=document.createElement('section');d.id='decision-strip';d.className='decision-strip';
    d.innerHTML='<div class="ds-h">Decision now <small>'+esc((bn.as_of_et||''))+'</small> '+chk+'</div><p>'+parts.join(' ')+'</p><p class="ds-l"><a href="charts.html">Top 25 on Charts</a> · <a href="plan.html">The plan</a></p>';
    var m=document.querySelector('main');if(m&&m.parentNode)m.parentNode.insertBefore(d,m);
  });
})();
