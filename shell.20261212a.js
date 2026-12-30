/* shell.20261212a.js: shared header stamp + "What to do right now" action card + pinned Top 10 on every main page.
   Dec 12, 2026 streamline pass: the old wall-of-text "Decision now" strip became a short action card
   (posture, one plain-English next step, buttons; the rest one click away). Everything is read from existing data
   (buynow-rank.json statuses, ranking.json regime, threat.json tier, engine.json orders, consistency-report.json).
   It states what the data already says; it does not invent calls. */
(function(){
  var own=['home','holdings','plan','returns','ticker']; // v2.js fills the header stamp on these (adds live prices)
  var pg=document.body.getAttribute('data-page')||'';
  function g(u){return fetch(u+'?'+Date.now(),{cache:'no-store'}).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}
  function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
  function money(v){if(v==null)return '';var a=Math.abs(v);return '$'+(a>=1000?Math.round(v).toLocaleString():a>=1?v.toFixed(2):String(+v.toPrecision(4)))}
  function css(id,href){if(document.getElementById(id)||document.querySelector('link[href="'+href+'"]'))return;var lk=document.createElement('link');lk.id=id;lk.rel='stylesheet';lk.href=href;document.head.appendChild(lk);}
  css('shell-css','shell.20261212a.css');
  /* Dec 17, 2026: "Prices as of ..." line + plain-English badge when the price audit failed (price_audit.json). */
  g('price_audit.json').then(function(pa){
    if(!pa||document.getElementById('prices-asof'))return;
    var d=document.createElement('div');d.id='prices-asof';
    d.style.cssText='text-align:center;font-size:13px;padding:5px 12px;background:#eef3f5;color:#243b44;border-bottom:1px solid #d5e0e4';
    var txt=esc(pa.prices_as_of_label||('Prices checked '+esc(pa.checked_et||'')));
    if(pa.status!=='pass'){var names=(pa.bad_names||[]).map(function(b){return b.ticker}).join(', ');
      txt+=' &nbsp;<span style="background:#b3261e;color:#fff;font-weight:700;padding:2px 8px;border-radius:10px">Price check failed'+(names?': '+esc(names)+' may be out of date or wrong':'')+'. Do not act on those prices yet.</span>';}
    var cb=(pa.coinbase_stale_quotes||[]);
    if(cb.length){
      var seen={};
      var bits=[];
      cb.forEach(function(c){if(seen[c.ticker])return;seen[c.ticker]=1;
        bits.push(esc(c.ticker)+(c.fallback_used&&!(c.problems||[]).length?' using '+esc(c.book_source||'alternative price'):' — book price needs checking'));});
      txt+=' &nbsp;<span style="background:#fff0c2;color:#6b4b00;font-weight:600;padding:2px 8px;border-radius:10px" title="'+esc(cb.map(function(c){return c.warning}).join('\n'))+'">Coinbase price stale or suspended: '+bits.join(', ')+'</span>';
    }
    d.innerHTML=txt;
    var rc=document.getElementById('rankings-recheck');
    var hd=rc||document.querySelector('header.top')||document.querySelector('header');
    if(hd&&hd.parentNode)hd.parentNode.insertBefore(d,hd.nextSibling);else document.body.insertBefore(d,document.body.firstChild);
  });
  /* Dec 17, 2026: re-check banner. Shown on every main page while rankings-status.json says recheck = true. */
  g('rankings-status.json').then(function(st){
    if(!st||!st.recheck||document.getElementById('rankings-recheck'))return;
    var d=document.createElement('div');d.id='rankings-recheck';d.setAttribute('role','alert');
    d.style.cssText='background:#b3261e;color:#fff;font-weight:700;text-align:center;padding:10px 14px;font-size:16px;line-height:1.35';
    d.innerHTML=esc(st.message||"Rankings being re-checked, don't act on these yet")+(st.detail?'<div style="font-weight:400;font-size:13px;margin-top:3px">'+esc(st.detail)+'</div>':'');
    var hd=document.querySelector('header.top')||document.querySelector('header');
    if(hd&&hd.parentNode)hd.parentNode.insertBefore(d,hd.nextSibling);else document.body.insertBefore(d,document.body.firstChild);
  });
  var el=document.querySelector('[data-asof]');
  var TIER={GREEN:{name:'All clear',say:'Run the normal plan.'},
            YELLOW:{name:'Caution',say:'Seatbelt on: no new lottery bets, keep core, finish approved exits.'},
            ORANGE:{name:'Shields up',say:'Cut risk: sell lottery names, cancel non-core bids, halve mid alts.'},
            RED:{name:'Storm',say:'Protect the book: raise cash, hedge TSLA, close short puts.'}};
  Promise.all([g('book.json'),g('buynow-rank.json'),g('ranking.json'),g('engine.json'),g('consistency-report.json'),g('threat.json')]).then(function(a){
    var b=a[0],bn=a[1],rk=a[2],en=a[3],cr=a[4],th=a[5];
    if(el&&own.indexOf(pg)<0){
      el.textContent=b&&b.as_of_et?'Holdings as of '+b.as_of_et:'Holdings: could not load';
      var dot=document.querySelector('header .dot');
      if(dot&&b&&b.as_of){var h=(Date.now()-new Date(b.as_of).getTime())/36e5;dot.style.background=h>3?'#e6b84d':'#2ecc71';dot.title=h>3?'Book is older than 3 hours':'Book is fresh';}
    }
    var hd=document.querySelector('header.top'), tb=document.getElementById('threat-banner');
    var anchor=tb||hd;
    function after(node,ref){if(ref&&ref.parentNode)ref.parentNode.insertBefore(node,ref.nextSibling);}

    /* 1. What to do right now */
    if(bn&&bn.top&&!document.getElementById('action-card')){
      var buy=bn.top.filter(function(x){return x.status==='buy'});
      var hold=bn.top.filter(function(x){return x.status==='hold'});
      var wait=bn.top.filter(function(x){return x.status==='wait'});
      var tier=th&&th.tier, T=TIER[tier]||null, rg=rk&&rk.regime;
      var defend=tier==='ORANGE'||tier==='RED';
      var posture=defend?'Defend':(buy.length?'Buy selectively':'Hold & wait');
      var pk=defend?'defend':(buy.length?'buy':'wait');
      var line1;
      if(defend)line1='<b>Market threat is '+esc(tier)+'.</b> '+esc(T.say)+' Follow the playbook before any new buys.';
      else if(buy.length)line1='<b>Ready to buy: '+buy.map(function(x){return '<a href="charts.html?t='+encodeURIComponent(x.t)+'">'+esc(x.t)+'</a>'}).join(', ')+'.</b> Confirmed weekly buy signal'+(buy.length>1?'s':'')+'. Everything else waits'+(rg&&rg.stock&&/off/i.test(rg.stock.state)?'; stock buys at half size while markets are risk-off':'')+'.';
      else line1='<b>Nothing to buy today.</b> No name has a confirmed weekly buy signal yet. The two-wave plan to 90–95% invested is on <a href="plan.html">The plan</a>.';
      var bits=[];
      if(T&&!defend)bits.push('Market threat <b>'+esc(tier)+'</b> ('+esc(T.name.toLowerCase())+'): '+esc(T.say.replace(/\.$/,''))+'.');
      if(rg&&rg.crypto&&/off/i.test(rg.crypto.state))bits.push('Crypto: the HYPE core build is in the two-wave deployment plan; other crypto adds wait for BTC\u2019s weekly trend to turn up.');
      var line2=bits.join(' ');
      var btns=[];
      if(defend)btns.push('<a class="ac-btn pri" href="threat.html">Open the playbook</a>');
      else if(buy.length)btns.push('<a class="ac-btn pri" href="charts.html?t='+encodeURIComponent(buy[0].t)+'">Open '+esc(buy[0].t)+' plan</a>');
      else btns.push('<a class="ac-btn pri" href="charts.html">See who is closest</a>');
      if(pg!=='plan')btns.push('<a class="ac-btn" href="plan.html">The plan</a>');
      if(pg!=='threat'&&pg!=='home'&&!defend)btns.push('<a class="ac-btn" href="threat.html">Market threat</a>');
      var issues=cr&&cr.ok===false?(cr.errors||[]):[];
      var flag=cr?(cr.ok?'<span class="ac-ok" title="All cockpit data files agree">Data checked</span>':'<span class="ac-warn" title="'+esc(issues.join(' · ')||'Data check found drift')+'">Data check: '+(issues.length||1)+' issue'+(issues.length===1?'':'s')+'</span>'):'';
      var more=[];
      if(buy.length)more.push('<li><b>Buy now</b> (still a guidepost, size by the plan): '+buy.map(function(x){return esc(x.t)+' \u2014 score '+x.score+(x.cut?', cut line '+money(x.cut):'')}).join('; ')+'.</li>');
      if(hold.length)more.push('<li><b>On hold</b> (buy signal valid, purchase paused): '+hold.map(function(x){return esc(x.t)}).join(', ')+'.</li>');
      more.push('<li><b>Waiting</b> for a weekly buy signal: '+wait.length+' ranked name'+(wait.length===1?'':'s')+'.</li>');
      if(rg){if(rg.stock)more.push('<li><b>Stocks</b> ('+esc(rg.stock.state)+'): '+esc(rg.stock.size)+'</li>');if(rg.crypto)more.push('<li><b>Crypto</b> ('+esc(rg.crypto.state)+'): '+esc(rg.crypto.size)+'</li>');}
      if(en&&en.orders&&en.orders.count!=null)more.push('<li><b>'+en.orders.count+' open order'+(en.orders.count===1?'':'s')+'</b> on the accounts. Levels shown elsewhere are planned, not placed.</li>');
      if(issues.length)more.push('<li class="ac-li-warn"><b>Data check:</b> '+esc(issues.join(' · '))+'</li>');
      var d=document.createElement('section');d.id='action-card';d.className='ac';d.setAttribute('data-p',pk);d.setAttribute('aria-label','What to do right now');
      d.innerHTML='<div class="ac-head"><span class="ac-k">What to do right now</span><span class="ac-p">'+esc(posture)+'</span>'+flag+'</div>'+
        '<div class="ac-body"><p class="ac-1">'+line1+'</p>'+(line2?'<p class="ac-2">'+line2+'</p>':'')+'</div>'+
        '<div class="ac-btns">'+btns.join('')+'</div>'+
        '<details class="ac-more"><summary>Details</summary><ul>'+more.join('')+'</ul><p class="ac-asof">Ranking as of '+esc(bn.as_of_et||'unknown')+'. Nothing on this site places trades.</p></details>';
      after(d,anchor);anchor=d;
    }

    /* 2. Top 10 right now: pinned strip, straight from buynow-rank.json top[0..9] (same order, scores and statuses as the Top 25) */
    if(bn&&bn.top&&bn.top.length&&!document.getElementById('top10-strip')){
      var held={};
      if(b&&b.positions){Object.keys(b.positions).forEach(function(ac){(b.positions[ac]||[]).forEach(function(p){
        if(p.kind==='option'||!(p.qty>0))return;
        var s=String(p.symbol||'').split(' ')[0].replace(/-PERP$/,'').toUpperCase();if(s&&s!=='USDC'&&s!=='USD')held[s]=1;});});}
      css('top10-css','top10.20261209a.css');
      var t10=bn.top.slice(0,10);
      var chips=t10.map(function(x){
        var st=x.status==='buy'?'buy':(x.status==='hold'?'hold':'wait');
        var rel='';
        if(st==='buy'&&x.buy1)rel='at '+money(x.buy1);
        else if(x.fair_value&&x.px&&x.fv_conf!=='low'){var dv=(x.px/x.fair_value-1)*100;rel=Math.abs(dv).toFixed(0)+'% '+(dv>=0?'over':'under')+' fair value';}
        else if(x.buy1)rel='buy at '+money(x.buy1);
        var lbl=st==='buy'?'Buy now':(st==='hold'?'On hold':'Wait');
        var notes=[];if(x.gate_pass===false)notes.push('below the 60-score bar (core name)');if(held[x.t])notes.push('we hold it');
        var tip='#'+x.rank+' '+x.t+' \u00b7 score '+x.score+' \u00b7 '+(x.status_label||lbl)+(x.px?' \u00b7 price '+money(x.px):'')+(x.buy1?' \u00b7 first buy '+money(x.buy1):'')+(x.fair_value?' \u00b7 fair value today '+money(x.fair_value)+(x.fv_conf==='low'?' (low confidence)':''):'')+(x.fv2028!=null?' \u00b7 Jan 2028 estimate '+money(x.fv2028):'')+(x.fv2029!=null?' \u00b7 Jan 2029 estimate '+money(x.fv2029):'')+(notes.length?' \u00b7 '+notes.join(', '):'');
        var href=(x.in_charts===false?'ticker.html?tk=':'charts.html?t=')+encodeURIComponent(x.t);
        return '<a class="t10-chip t10-'+st+'" href="'+href+'" title="'+esc(tip)+'"><span class="t10-r">#'+x.rank+'</span><span class="t10-main"><b>'+esc(x.t)+'</b> <span class="t10-s">'+esc(x.score)+'</span><i class="t10-dot" aria-hidden="true"></i>'+(held[x.t]?'<em class="t10-held">held</em>':'')+'</span><span class="t10-sub">'+esc(lbl)+(rel?' \u00b7 '+esc(rel):'')+'</span>'+(x.fair_value!=null&&x.fv_conf!=='low'?'<span class="t10-sub t10-fv3" style="font-size:11px;opacity:.85">Worth '+money(x.fair_value)+(x.fv2028!=null?' \u00b7 \u201928 '+money(x.fv2028):'')+(x.fv2029!=null?' \u00b7 \u201929 '+money(x.fv2029):'')+'</span>':'')+'</a>';
      }).join('');
      var nb=t10.filter(function(x){return x.status==='buy'}).length;
      var s10=document.createElement('section');s10.id='top10-strip';s10.className='top10-strip';s10.setAttribute('aria-label','Top 10 right now');
      s10.innerHTML='<div class="t10-h"><b>Top 10 right now</b><span class="t10-meta">'+nb+' ready to buy \u00b7 '+(10-nb)+' waiting</span><span class="t10-leg" title="Ranking order, not a promise. Levels are planned, not placed."><i class="t10-dot t10-d-buy"></i>buy <i class="t10-dot t10-d-wait"></i>wait <i class="t10-dot t10-d-hold"></i>hold</span><a class="t10-more" href="charts.html">All 25 &rsaquo;</a></div><div class="t10-row">'+chips+'</div>';
      after(s10,anchor);
    }
  });
})();
