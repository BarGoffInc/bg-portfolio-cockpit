/* home-order.20261214.js (Dec 14, Pablo): Home order, top to bottom:
   1. "Your money today"  2. Market Threat Level  3. Top 10 right now  4. the 1-2-3 boxes
   (Where your money is / What it's done / Where it's going). "What to do right now" comes after the 1-2-3 boxes.
   The threat bar, action card and Top 10 are inserted by other scripts at load time, so this re-applies
   the order whenever the page changes. Home only. */
(function(){
  if((document.body.getAttribute('data-page')||'')!=='home')return;
  var busy=false;
  function order(){
    if(busy)return;
    var main=document.querySelector('main'); if(!main)return;
    var hero=main.querySelector('section.hero'); if(!hero)return;
    var tb=document.getElementById('threat-banner');
    var t10=document.getElementById('top10-strip');
    var ac=document.getElementById('action-card');
    var grid=main.querySelector('.grid3');
    var want=[]; if(tb)want.push(tb); if(t10)want.push(t10);
    // already in place?
    var cur=hero, ok=true;
    for(var i=0;i<want.length;i++){ if(cur.nextElementSibling!==want[i]){ok=false;break;} cur=want[i]; }
    if(ac&&grid&&grid.nextElementSibling!==ac)ok=false;
    if(ok)return;
    busy=true;
    var ref=hero;
    want.forEach(function(n){ ref.parentNode.insertBefore(n, ref.nextSibling); ref=n; });
    if(ac&&grid)grid.parentNode.insertBefore(ac, grid.nextSibling);
    busy=false;
  }
  function start(){
    order();
    new MutationObserver(order).observe(document.body,{childList:true,subtree:true});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start); else start();
})();
