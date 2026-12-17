/* refresh-all.20261217a.js (Dec 17, 2026, 5 PM): one Refresh behaviour on every page.
   Before this, the Refresh button on Conviction's book, Engine and Levels P&L did nothing at all, and on most other
   pages it reloaded the saved numbers with no visible sign, so it looked dead when the numbers had not changed.
   Now the header Refresh button on every page:
     1. says "Refreshing...",
     2. reloads the whole page from a fresh address (?r=<time>), so the browser cannot show an old cached copy,
     3. after the reload, shows "Reloaded <time>. Showing the saved numbers: <as of>." under the header for a few seconds.
   It only shows the latest saved snapshot; live account pulls happen on the regular refresh (about every 3 hours).
   Only the header button (button[data-refresh]) is handled; the "retry" link on the ticker report is left alone. */
(function(){
  'use strict';
  var KEY='bgRefreshClicked';
  function etTime(ms){return new Date(ms).toLocaleTimeString('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit'})+' ET'}
  function headerBtn(t){return t&&t.closest?t.closest('button[data-refresh]'):null}
  document.addEventListener('click',function(e){
    var b=headerBtn(e.target); if(!b)return;
    e.preventDefault(); e.stopImmediatePropagation();
    if(b.disabled)return;
    b.disabled=true; b.textContent='Refreshing\u2026';
    try{sessionStorage.setItem(KEY,String(Date.now()))}catch(x){}
    var u; try{u=new URL(location.href)}catch(x){u=null}
    setTimeout(function(){
      if(u){u.searchParams.set('r',String(Date.now())); location.replace(u.pathname+u.search+u.hash)}
      else location.reload();
    },150);
  },true);
  function showNote(){
    var at=null; try{at=sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY)}catch(x){}
    if(!at)return;
    var tries=0;
    (function draw(){
      var a=document.querySelector('[data-asof]'), ps=document.querySelector('[data-pagestamp]'), pa0=document.getElementById('prices-asof');
      var asof=a?(a.textContent||'').trim():'';
      if(!asof||asof==='\u2026'||asof==='\u2014'||asof==='-'){var alt=ps?(ps.textContent||'').trim():''; if(alt&&alt!=='\u2026')asof=alt; else if(pa0)asof=(pa0.textContent||'').trim(); else asof=''}
      if(asof==='\u2014'||asof==='-')asof='';
      if((!asof||asof==='\u2026'||/loading/i.test(asof))&&tries++<12){setTimeout(draw,250);return}
      if(document.getElementById('refresh-note'))return;
      var d=document.createElement('div'); d.id='refresh-note'; d.setAttribute('role','status');
      d.style.cssText='text-align:center;font-size:13px;padding:6px 12px;background:#e6f4ea;color:#1d4d2b;border-bottom:1px solid #b7dfc3;font-weight:600';
      var txt='Reloaded '+etTime(+at||Date.now())+'.';
      if(asof&&asof!=='\u2026')txt+=' Showing the saved numbers: '+asof+'.';
      txt+=' New numbers from the accounts arrive with the regular update, about every 3 hours.';
      d.textContent=txt;
      var pa=document.getElementById('prices-asof');
      var hd=pa||document.getElementById('rankings-recheck')||document.querySelector('header.top')||document.querySelector('header');
      if(hd&&hd.parentNode)hd.parentNode.insertBefore(d,hd.nextSibling); else document.body.insertBefore(d,document.body.firstChild);
      setTimeout(function(){if(d.parentNode)d.parentNode.removeChild(d)},12000);
    })();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',showNote); else showNote();
})();
