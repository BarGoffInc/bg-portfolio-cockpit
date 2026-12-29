/* fv3view.20261217a.js — the three stock values (Fair value today, Jan 2028 estimate, Jan 2029 estimate) from values.json.
   One renderer for the Charts profile, the ticker page and the plan page, so pages cannot disagree. Plain English for a non-trader. */
(function(){
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function money(v,cur){
    if(v==null||v===''||!isFinite(+v))return '—';var n=+v;
    if(cur==='KRW')return '₩'+Math.round(n).toLocaleString('en-US');
    if(Math.abs(n)>=1000)return '$'+Math.round(n).toLocaleString('en-US');
    if(Math.abs(n)>=1||n===0)return '$'+n.toFixed(2);
    return '$'+(+n.toPrecision(3));
  }
  function curOf(v){return v&&v.ticker==='SKHY'?'KRW':'USD'}
  function confWord(c){return c==='high'?'high confidence':c==='medium'?'medium confidence':'low confidence'}
  function gapText(price,fv){
    if(!price||!fv)return '';var p=(price/fv-1)*100;
    if(Math.abs(p)<1)return 'about at fair value';
    return 'today’s price is '+Math.abs(p).toFixed(0)+'% '+(p<0?'below':'above')+' it';
  }
  function yr(r){if(r==null)return '';return (r>=0?'about +':'about ')+r.toFixed(0)+'% a year from today’s price'}
  function row(label,val,cases,sub,cur,conf){
    return '<div class="fv3-row"><div class="fv3-l">'+esc(label)+'</div><div class="fv3-v">'+money(val,cur)+'</div>'+
      '<div class="fv3-s">'+(cases?'Range '+money(cases.bear,cur)+' to '+money(cases.bull,cur)+' · ':'')+esc(sub||'')+(conf?' · '+esc(confWord(conf)):'')+'</div></div>';
  }
  function nedRow(label){return '<div class="fv3-row fv3-ned"><div class="fv3-l">'+esc(label)+'</div><div class="fv3-v">—</div><div class="fv3-s">Not enough data</div></div>'}
  function has(v){return v&&v.fv3&&v.fv3.status==='ok'&&v.fair_value!=null}
  function card(v,opt){
    opt=opt||{};var cur=curOf(v);
    if(!v)return '';
    if(v.fv3&&v.fv3.status!=='ok'){
      return '<div class="fv3 fv3-nd"><h3 class="fv3-h">What it’s worth</h3>'+
        (v.fair_value!=null?row('Fair value today',v.fair_value,null,'earlier method kept'+(v.price?'; '+gapText(v.price,v.fair_value):''),cur,'low'):nedRow('Fair value today'))+
        nedRow('Jan 2028 estimate')+nedRow('Jan 2029 estimate')+
        '<details class="fv3-d"><summary>How we got this</summary><p>'+esc(v.fv3.plain||v.fv3.why||'')+'</p></details></div>';
    }
    if(!has(v))return '';
    var f=v.fv3,t=v.targets||{},a=t.jan2028||{},b=t.jan2029||{};
    var h='<div class="fv3"><h3 class="fv3-h">What it’s worth</h3>';
    h+=row('Fair value today',v.fair_value,v.cases,gapText(v.price,v.fair_value),cur,f.confidence_today);
    h+=a.value!=null?row('Jan 2028 estimate',a.value,a.cases,yr(a.yearly_return_pct),cur,a.confidence):nedRow('Jan 2028 estimate');
    h+=b.value!=null?row('Jan 2029 estimate',b.value,b.cases,yr(b.yearly_return_pct),cur,b.confidence):nedRow('Jan 2029 estimate');
    if(opt.priceLine)h+='<p class="fv3-p">'+(v.price!=null?'Price used '+money(v.price,cur)+' · ':'')+esc(opt.priceLine)+'</p>';
    var ins=(v.inputs||[]).map(function(i){return '<li><b>'+esc(i.label)+':</b> '+esc(i.value)+(i.as_of?' <span class="fv3-asof">(as of '+esc(i.as_of)+')</span>':'')+'</li>'}).join('');
    var hr=f.house_review?'<p><b>'+(f.house_review.governs==='house'?'House review.':'Earlier house review.')+'</b> '+esc(f.house_review.note)+'</p>':'';
    var notes=(f.notes||[]).map(function(n){return '<li>'+esc(n)+'</li>'}).join('');
    var opt2=v.optionality&&v.optionality.label?'<p><b>Not in the number:</b> '+esc(v.optionality.label.replace('Optionality: ',''))+'.</p>':'';
    h+='<details class="fv3-d"><summary>How we got this</summary>'+
      '<p>'+esc(f.plain)+'</p>'+
      '<p>'+(f.house_review&&f.house_review.weighted?'Worth Today is the house review’s probability-weighted fair value. Future formula estimates use their middle case.':'Each number is the middle case.')+' The range shows the bad and good cases. '+((f.house_review&&f.house_review.governs==='house')?(f.house_review.formula_horizons?'The '+esc(f.house_review.formula_horizons.join(' and '))+' estimates stay on the standard formula because this house review did not give them.</p>':'The 2028 and 2029 estimates are from the same house review.</p>'):'The 2028 and 2029 estimates carry the same steps forward using analysts’ later-year forecasts, then growth that slows each year.</p>')+
      opt2+hr+(notes?'<ul>'+notes+'</ul>':'')+(ins?'<ul class="fv3-ins">'+ins+'</ul>':'')+
      '<p class="fv3-asof">Today’s price is checked on every refresh. '+(f.house_review&&f.house_review.governs==='house'?'House review dated '+esc(f.house_review.date)+'; it stays in use until a new house review replaces it. ':'Analyst forecasts were last pulled '+esc(f.inputs_as_of||'n/a')+' and are refreshed every week before Sunday scoring. ')+'Computed '+esc(f.computed_et||'')+'.</p>'+
      '</details></div>';
    return h;
  }
  function short(fv,f28,f29,cur){
    if(fv==null)return '';
    var s='Worth '+money(fv,cur)+' today';
    if(f28!=null)s+=' · '+money(f28,cur)+' by Jan 2028';
    if(f29!=null)s+=' · '+money(f29,cur)+' by Jan 2029';
    return s;
  }
  var VAL=null;
  function load(){if(VAL)return Promise.resolve(VAL);return fetch('values.json?b='+Date.now(),{cache:'no-store'}).then(function(r){return r.ok?r.json():null}).catch(function(){return null}).then(function(j){VAL=j;return j})}
  function fill(){
    var els=document.querySelectorAll('[data-fv3-tk]:not([data-fv3-done])');if(!els.length)return;
    load().then(function(V){if(!V)return;els.forEach(function(el){var t=el.getAttribute('data-fv3-tk');var v=V.names&&(V.names[t]||(t==='SPX6900'?V.names.SPX:null));el.setAttribute('data-fv3-done','1');var html=v?card(v,{priceLine:v.as_of?('Price as of '+v.as_of):''}):'';if(html){el.innerHTML=html;el.hidden=false}else el.hidden=true;})});
  }
  if(!document.getElementById('fv3-css')){var st=document.createElement('style');st.id='fv3-css';st.textContent=
    '.fv3{border:1px solid #d6e1e5;border-radius:10px;padding:10px 12px;background:#fbfdfd;margin:6px 0}'+
    '.fv3-h{margin:0 0 6px;font-size:15px}'+
    '.fv3-row{display:grid;grid-template-columns:150px 110px 1fr;gap:6px;align-items:baseline;padding:4px 0;border-top:1px solid #eef3f5}'+
    '.fv3-row:first-of-type{border-top:0}.fv3-l{font-weight:600;color:#102832}.fv3-v{font-weight:700;font-size:16px}.fv3-s{font-size:12.5px;color:#4a5d65}'+
    '.fv3-ned .fv3-v{color:#8a9aa1}.fv3-p{font-size:12.5px;color:#33464f;margin:6px 0 0}.fv3-d{margin-top:6px;font-size:13px}.fv3-d summary{cursor:pointer;color:#1b5e7a}'+
    '.fv3-ins{font-size:12.5px;padding-left:18px}.fv3-asof{color:#6b7c85;font-size:12px}'+
    '@media(max-width:640px){.fv3-row{grid-template-columns:1fr 1fr}.fv3-s{grid-column:1/-1}}';
    document.head.appendChild(st);}
  new MutationObserver(fill).observe(document.documentElement,{childList:true,subtree:true});
  document.addEventListener('DOMContentLoaded',fill);
  window.FV3={card:card,short:short,money:money,has:has,fill:fill};
})();
