/* report-focus.20261210a.js (Charts page only). Dec 10, 2026.
   Problem: clicking a ticker (Top 10 strip, Top 25 buy-now list, ticker picker, search) drew that name's
   profile about 2,800px (desktop) / 4,600px (phone) down the page, under the Top 25 list and the picker.
   Fix: a dedicated report view. When a ticker is opened, the lists and the shell strips are hidden and the
   name's profile sits right under the header, with a "Back to lists" bar. Esc also returns to the lists. Opening charts.html with no ?t= still shows the lists first, as before.
   charts.*.js is not changed: this listens to the same clicks (after it) and reads ?t= from the URL. */
(function(){
  if((document.body.getAttribute('data-page')||'')!=='charts')return;
  var savedY=0;
  var bar=null;
  function qs(){return new URLSearchParams(location.search)}
  function wanted(){return (qs().get('t')||qs().get('tk')||'').toUpperCase()}
  function makeBar(){
    if(bar)return bar;
    bar=document.createElement('div');bar.id='report-back';bar.className='report-back';
    bar.innerHTML='<button type="button" class="rb-back">&#8592; Back to lists</button><span class="rb-name"></span><span class="rb-hint">Esc also goes back</span>';
    var prof=document.getElementById('profile');
    if(prof&&prof.parentNode)prof.parentNode.insertBefore(bar,prof);
    bar.querySelector('.rb-back').addEventListener('click',function(){back()});
    return bar;
  }
  function setName(t){var b=makeBar();var n=b.querySelector('.rb-name');if(n)n.innerHTML=t?'Showing <b>'+t.replace(/[<>&"]/g,'')+'</b>':'';}
  function headerH(){var h=document.querySelector('header.top');return h?h.getBoundingClientRect().height:0}
  function toTop(){
    var b=makeBar();
    var y=b.getBoundingClientRect().top+window.scrollY-headerH()-8;
    window.scrollTo({top:Math.max(0,y),behavior:'auto'});
  }
  function enter(t,fromClick){
    makeBar();
    if(!document.body.classList.contains('report-focus')){
      savedY=window.scrollY;
    }
    document.body.classList.add('report-focus');
    setName(t||wanted());
    // wait for the profile to repaint for the new ticker, then put the bar at the top
    requestAnimationFrame(function(){requestAnimationFrame(toTop)});
    setTimeout(toTop,350);
  }
  function leave(){
    document.body.classList.remove('report-focus');
    window.scrollTo({top:savedY||0,behavior:'auto'});
  }
  function back(){leave();}
  document.addEventListener('keydown',function(e){if(e.key==='Escape'&&document.body.classList.contains('report-focus'))back();});

  // Ticker buttons in the Top 25 buy-now list and the ticker picker (charts.js handles the click first).
  // Capture phase: charts.js redraws the lists inside its own click handler, which detaches the
  // clicked button before a bubbling listener on document would see it.
  document.addEventListener('click',function(e){
    var t=e.target; if(!t||!t.closest)return;
    var b=t.closest('#top25 button[data-tk], #tkpick button[data-tk]');
    if(!b||e.metaKey||e.ctrlKey||e.shiftKey)return;
    enter(b.dataset.tk,true);
  },true);
  // Search box on the Charts page: charts.js opens the name in place when it knows it.
  document.addEventListener('submit',function(e){
    var f=e.target.closest&&e.target.closest('form.tks');if(!f)return;
    setTimeout(function(){var t=wanted();if(t&&/charts\.html/.test(location.pathname))enter(t,true)},0);
  });
  // Arrived from the Top 10 strip, a link or a bookmark with ?t=NAME: open straight in the report view.
  if(wanted()){
    var go=function(){enter(wanted(),false)};
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',go);else go();
    window.addEventListener('load',function(){setTimeout(toTop,300)});
  }
})();
