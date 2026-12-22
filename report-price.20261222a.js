/* report-price.20261222a.js — Dec 22, 2026 (Pablo: individual report pages need the current price next to the projected value and future prices).
   Adds one "Price now vs what it's worth" block at the top of every individual report:
     - Charts report view: charts.html?t=TICKER  (inserted at the top of #profile, above the score card)
     - Score-a-ticker report: ticker.html?tk=TICKER (inserted right under the ticker header card)
   Columns use Pablo's labels: Price Now, Worth Today, Upside Today, Est. Jan 2028, Est. Jan 2029.
   Numbers come from values.json (re-marked on every cockpit refresh), fetched fresh with a relative path, so every
   3-hour refresh updates the price and the percentages without regenerating any HTML.
   Fallbacks when values.json has no price: v2data.json cards, ranking.json board price, then the book.json holding mark.
   Anything missing shows "—" with a short reason. Nothing here places trades. */
(function(){
  var PAGE=(document.body&&document.body.getAttribute('data-page'))||'';
  if(PAGE!=='charts'&&PAGE!=='ticker')return;
  var cache={};
  function getJ(u){if(cache[u])return cache[u];cache[u]=fetch(u+(u.indexOf('?')<0?'?':'&')+'rp='+Date.now(),{cache:'no-store'}).then(function(r){return r.ok?r.json():null}).catch(function(){return null});return cache[u]}
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function num(v){if(v==null||v===''||typeof v==='boolean')return null;var n=+v;return isFinite(n)?n:null}
  function curOf(t){return t==='SKHY'?'KRW':''}
  function money(v,t){var n=num(v);if(n==null)return '—';var s=curOf(t)?'₩':'$',a=Math.abs(n);
    if(curOf(t)||a>=1000)return s+Math.round(n).toLocaleString('en-US');
    if(a>=1||n===0)return s+n.toFixed(2);
    return s+(+n.toPrecision(3))}
  function pct(v){if(v==null||!isFinite(v))return '—';var a=Math.abs(v);return (v>0?'+':v<0?'−':'')+(a>=10?a.toFixed(0):a.toFixed(1))+'%'}
  function cls(v){return v==null?'':v>0?'pos':v<0?'neg':''}
  function aliases(t){var a=[t];if(t==='SPX'||t==='SPX6900')a=['SPX','SPX6900'];return a}
  function pick(map,t,keyFn){if(!map)return null;var al=aliases(t);for(var i=0;i<al.length;i++){var v=keyFn?keyFn(map,al[i]):map[al[i]];if(v)return v}return null}
  function ticker(){var q=new URLSearchParams(location.search);var t=(PAGE==='charts'?(q.get('t')||q.get('tk')):q.get('tk'))||'';return t.trim().toUpperCase().replace(/^\$/,'')}

  function bookMark(B,t){
    if(!B||!B.positions)return null;var al=aliases(t),best=null;
    Object.keys(B.positions).forEach(function(acc){(B.positions[acc]||[]).forEach(function(x){
      var s=String(x.symbol||'').toUpperCase().replace(/-PERP$/,'').replace(/ \(STAKED\)$/,'').replace(/^JUPSOL.*$/,'SOL').replace(/^SVVV$/,'VVV');
      if(al.indexOf(s)>=0&&x.kind!=='option'&&num(x.mark)!=null&&num(x.mark)>0&&best==null)best=num(x.mark);})});
    return best;
  }

  function build(t,V,v2,R,B){
    var v=pick(V&&V.names,t)||null;
    var price=v?num(v.price):null,src='',asof='';
    if(price!=null){src='values.json';asof=v.price_time_et||v.as_of||(V&&V.prices_marked_et)||''}
    if(price==null&&v2&&v2.cards){var cards=Array.isArray(v2.cards)?v2.cards:Object.keys(v2.cards).map(function(k){return v2.cards[k]});
      var c=cards.filter(function(x){return x&&aliases(t).indexOf(String(x.ticker||'').toUpperCase())>=0&&num(x.price)!=null})[0];
      if(c){price=num(c.price);src='v2data.json';asof=v2.generated_at||''}}
    if(price==null&&R&&R.board){var b=R.board.filter(function(x){return aliases(t).indexOf(String(x.tk||'').toUpperCase())>=0&&num(x.px)!=null})[0];
      if(b){price=num(b.px);src='ranking.json';asof=R.as_of||''}}
    if(price==null){var m=bookMark(B,t);if(m!=null){price=m;src='book.json';asof=(B&&B.as_of_et)||''}}
    var fvOk=v&&v.fair_value!=null&&!(v.fv3&&v.fv3.status!=='ok'&&v.fair_value==null);
    var worth=fvOk?num(v.fair_value):null;
    var tg=(v&&v.targets)||{},e28=tg.jan2028?num(tg.jan2028.value):null,e29=tg.jan2029?num(tg.jan2029.value):null;
    var up=function(x){return (price!=null&&price>0&&x!=null)?(x/price-1)*100:null};
    return {t:t,price:price,src:src,asof:asof,worth:worth,up:up(worth),e28:e28,up28:up(e28),e29:e29,up29:up(e29),known:!!v,
      proj:(v&&v.projections)||null,lowconf:!!(v&&(v.fv_confidence==='low'||v.confidence==='low'))};
  }

  function cell(label,value,sub,subCls,extra){
    return '<div class="rp-c'+(extra||'')+'"><small>'+esc(label)+'</small><b>'+value+'</b>'+(sub?'<span class="rp-s '+(subCls||'')+'">'+sub+'</span>':'')+'</div>';
  }
  function html(d){
    var t=d.t, D='<span class="rp-na">—</span>';
    var priceCell=cell('Price Now',d.price!=null?money(d.price,t):D,
      d.price!=null?esc(d.asof?'as of '+d.asof:'time not recorded')+(d.src&&d.src!=='values.json'?' · from '+esc(d.src.replace('.json','')):'')
        :'no live price on file','', ' rp-now');
    var worthCell=cell('Worth Today',d.worth!=null?money(d.worth,t):D,d.worth!=null?(d.lowconf?'fair value · rough estimate':'fair value today'):(d.known?'not enough data':'no valuation on file'));
    var upCell=cell('Upside Today',d.up!=null?'<span class="'+cls(d.up)+'">'+pct(d.up)+'</span>':D,
      d.up!=null?(d.up>=0?'gain if it reaches Worth Today':'Price Now is above Worth Today'):'');
    function est(label,val,up,when){
      var sub='';
      if(val==null)sub='no estimate on file';
      else if(up!=null)sub='<span class="'+cls(up)+'">'+pct(up)+'</span> from Price Now';
      return cell(label,val!=null?money(val,t):D,sub);
    }
    var note='How to read: <b>Price Now</b> is the latest price saved by the cockpit refresh. <b>Worth Today</b> is our fair value. <b>Upside Today</b> is the move from Price Now to Worth Today. <b>Est. Jan 2028</b> and <b>Est. Jan 2029</b> are the projected values, with the move from Price Now under each. Prices update on every refresh.';
    if(d.proj){
      var p=function(k){var x=d.proj[k];return x&&x.base?num(x.base.value):null};
      var a=p('end_2027'),b=p('end_2028');
      if(a!=null||b!=null)note+=' Crypto outlook on file (base case)'+(a!=null?': about '+money(a,t)+' by end of 2027':'')+(b!=null?(a!=null?' and ':' : ')+'about '+money(b,t)+' by end of 2028':'')+'.';
    }
    return '<div class="rp-h"><b>'+esc(t)+'</b> · Price now vs what it’s worth</div>'+
      '<div class="rp-grid">'+priceCell+worthCell+upCell+est('Est. Jan 2028',d.e28,d.up28)+est('Est. Jan 2029',d.e29,d.up29)+'</div>'+
      '<p class="rp-note">'+note+'</p>';
  }

  function target(){
    if(PAGE==='charts'){var pr=document.getElementById('profile');return pr&&pr.children.length?{host:pr,before:pr.firstChild,mode:'before'}:null}
    var main=document.querySelector('main');if(!main)return null;
    var tk=main.querySelector('section.card.tk');
    if(tk)return {host:main,before:tk.nextSibling,mode:'after-tk'};
    return null;
  }
  var busy=false,lastKey='';
  function place(){
    if(busy)return;
    var t=ticker();
    if(PAGE==='charts'&&!t){var old0=document.getElementById('rp-price');if(old0)old0.remove();return}
    if(!t)return;
    var tg=target();if(!tg)return;
    var old=document.getElementById('rp-price');
    var placed=old&&old.getAttribute('data-rp-tk')===t&&old.parentNode===tg.host&&(tg.mode==='before'?old.nextSibling===tg.before||old===tg.before:true);
    if(placed)return;
    busy=true;
    Promise.all([getJ('values.json'),getJ('v2data.json'),getJ('ranking.json'),getJ('book.json')]).then(function(a){
      var t2=ticker();var tg2=target();if(!t2||!tg2){busy=false;return}
      var d=build(t2,a[0],a[1],a[2],a[3]);
      var el=document.getElementById('rp-price');
      if(!el){el=document.createElement('section');el.id='rp-price';el.className='rp-price card wide';el.setAttribute('aria-label','Price now versus projected value')}
      el.setAttribute('data-rp-tk',t2);
      el.innerHTML=html(d);
      if(tg2.mode==='before')tg2.host.insertBefore(el,tg2.host.firstChild===el?el.nextSibling:tg2.host.firstChild);
      else tg2.host.insertBefore(el,tg2.before===el?el.nextSibling:tg2.before);
      busy=false;
    }).catch(function(){busy=false});
  }
  if(!document.getElementById('rp-css')){var st=document.createElement('style');st.id='rp-css';st.textContent=
    '#rp-price{background:#fff;border:1px solid #cfdde2;border-left:4px solid #1b5e7a;border-radius:10px;padding:10px 14px;margin:0 0 12px;grid-column:1/-1}'+
    '#rp-price .rp-h{font-size:13px;color:#4a5d65;margin:0 0 6px}#rp-price .rp-h b{color:#102832;font-size:14px}'+
    '#rp-price .rp-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}'+
    '#rp-price .rp-c{background:#f5f9fa;border-radius:8px;padding:7px 10px;min-width:0}'+
    '#rp-price .rp-c small{display:block;font-size:11.5px;font-weight:600;letter-spacing:.02em;text-transform:uppercase;color:#4a5d65}'+
    '#rp-price .rp-c b{display:block;font-size:20px;line-height:1.25;color:#102832;font-variant-numeric:tabular-nums}'+
    '#rp-price .rp-now{background:#e8f1f5}#rp-price .rp-now b{font-size:24px}'+
    '#rp-price .rp-s{display:block;font-size:12px;color:#4a5d65;margin-top:2px;line-height:1.3}'+
    '#rp-price .rp-s .pos,#rp-price b .pos{color:#1b7a3e}#rp-price .rp-s .neg,#rp-price b .neg{color:#b23a2f}'+
    '#rp-price .rp-na{color:#8a9aa1}'+
    '#rp-price .rp-note{font-size:12px;color:#5b6e76;margin:7px 0 0;line-height:1.4}'+
    '@media(max-width:760px){#rp-price .rp-grid{grid-template-columns:repeat(2,minmax(0,1fr))}#rp-price .rp-now{grid-column:1/-1}}';
    document.head.appendChild(st);}
  var pend=null;
  function schedule(){if(pend)return;pend=setTimeout(function(){pend=null;place()},30)}
  new MutationObserver(schedule).observe(document.documentElement,{childList:true,subtree:true});
  window.addEventListener('popstate',schedule);
  document.addEventListener('DOMContentLoaded',schedule);
  schedule();
})();
