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
