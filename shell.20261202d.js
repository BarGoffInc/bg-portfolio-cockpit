/* shell.js: shared header stamp. Reads book.json + engine.json so every page shows the same "as of". */
(function(){
  var own=['home','holdings','plan','returns','ticker']; // v2.js fills these (adds live prices)
  var pg=document.body.getAttribute('data-page')||'';
  var el=document.querySelector('[data-asof]'); if(!el||own.indexOf(pg)>=0)return;
  function g(u){return fetch(u+'?'+Date.now()).then(function(r){return r.json()}).catch(function(){return null})}
  Promise.all([g('book.json'),g('engine.json')]).then(function(a){
    var b=a[0],e=a[1];
    el.textContent=b&&b.as_of_et?'Holdings as of '+b.as_of_et:'Holdings: could not load';
    var dot=document.querySelector('header .dot');
    if(dot&&b&&b.as_of){var h=(Date.now()-new Date(b.as_of).getTime())/36e5;
      dot.style.background=h>3?'#e6b84d':'#2ecc71';dot.title=h>3?'Book is older than 3 hours':'Book is fresh';}
  });
})();
