/* BG Portfolio v2 (2026-12-03a: hover/touch on the What it's done spark updates that day's book, money in, result and date; crosshair + dot; mouse leave / touch end restores today. No owner/manager split is shown. 2026-12-02c: Plan “Market right now” matches the house rule — all crypto waits for a closed-week weekly Max Buy. 2026-12-02b: Plan “How we decide” house rules expanded in plain English. 2026-12-02a: 5× goal date comes from book.true_returns.goal.target_date (Oct 2028).
   2026-11-30a: home/holdings use Charts Core/Holding/Exiting/Other/Cash
   groups from v2data.focus (copied from engine.json on each refresh). Prime 8 retired.
   Chart day stamp uses ET parts, not en-CA (iPhone could drop the spark to 1 point).
   2026-11-22b: parse ranking.json even if a rescore wrote NaN;
   2026-11-22a: clearer Refresh stamp + book-age warning.
   Refresh re-fetches book.json and reprices holdings live in the browser — no full reload.
   It updates prices only; holdings/trades still come from the last 3-hourly API rebuild.
   Crypto: Coinbase public exchange-rates, CoinGecko fallback. Stocks: TradingView public screener (CORS, delayed ~15 min).
   Data: book.json (3-hourly refresh), daily/nav-series.json (EOD), ranking.json, v2data.json (rule cards, bottom watch, focus). */
(function(){
const PAGE=document.body.dataset.page, $=s=>document.querySelector(s);
const bust=u=>u+(u.includes('?')?'&':'?')+'_='+Date.now();
const get=u=>fetch(bust(u),{cache:'no-store'}).then(r=>r.ok?r.text():Promise.reject()).then(t=>JSON.parse(t.replace(/\b-?Infinity\b/g,'null').replace(/\bNaN\b/g,'null'))).catch(()=>null);
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const m=(v,sign)=>{const s='$'+Math.abs(Math.round(v)).toLocaleString('en-US');return v<0?'−'+s:(sign?'+'+s:s)};
const k=(v,sign)=>{const a=Math.abs(v);const s=a>=1e6?'$'+(a/1e6).toFixed(2)+'M':a>=1e3?'$'+Math.round(a/1e3)+'k':'$'+Math.round(a);return v<0?'−'+s:(sign?'+'+s:s)};
const MONS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const goalBy=g=>{const p=String((g&&g.target_date)||'').split('-').map(Number);return (p[0]&&p[1]&&MONS[p[1]-1])?(MONS[p[1]-1]+' '+p[0]):'Oct 2028'};
const pc=v=>(v<0?'−':v>0?'+':'')+Math.abs(+v).toFixed(1)+'%';
const px=v=>v==null?'—':v>=100?'$'+Math.round(v).toLocaleString('en-US'):v>=1?'$'+v.toFixed(2):'$'+String(+v.toPrecision(3));
const VEN={coinbase:'Coinbase',etrade:'E*TRADE',robinhood:'Robinhood',hyperliquid:'Hyperliquid',hl_conviction:'Hyperliquid'};
const venOf=id=>VEN[id]||'Crypto wallets';
function norm(s){const u=s.toUpperCase();
  if(['USDC','USD','USDT','USDG','PYUSD','DAI'].includes(u))return 'Cash';
  if(u.includes('SOL')&&(u.includes('JUP')||u.startsWith('SOL')))return 'SOL';
  if(u==='WETH'||u.startsWith('ETH'))return 'ETH';
  if(u.startsWith('SUI'))return 'SUI';
  if(/^[A-Z]+ \d{6}[CP]\d+/.test(u))return u.split(' ')[0]+' option';
  if(u.startsWith('U.S OIL'))return 'US Oil Reserve';
  return s;}
const STATUS={active_ladder:'Core · buying dips',exit_only:'Hold, no adds',watch:'Watching',retired:'Selling out',lottery_hold:'Lottery ticket'};

function etDay(d){
  const p=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d||new Date());
  const g=t=>(p.find(x=>x.type===t)||{}).value;
  return g('year')+'-'+g('month')+'-'+g('day');
}
/* Fallback if v2data.focus is missing — same Charts groups as of Nov 30. Live focus overrides this. */
const FOCUS_FALLBACK={TSLA:{tier:'core'},BTC:{tier:'core'},SOL:{tier:'core'},SPCX:{tier:'core'},AVGO:{tier:'core'},TAO:{tier:'core'},ALAB:{tier:'held'},POWL:{tier:'held'},VVV:{tier:'held'},CBRS:{tier:'held'},ETH:{tier:'exit'},SUI:{tier:'exit'},HYPE:{tier:'core'},UNI:{tier:'exit'},HOOD:{tier:'exit'},DRIFT:{tier:'exit'},NEAR:{tier:'exit'},XRP:{tier:'exit'}};
const FOCUS_ALIAS={RNDR:'RENDER',FARTCOIN:'FARTCOIN',SPX:'SPX6900',DFDVX:'DFDVX','US OIL RESERVE':'US OIL RESERVE'};
const TIER_BUCKET={core:'Core',held:'Holding',exit:'Exiting'};
const BUCKET_NOTE={Core:'Held to Nov 2028 (TSLA, BTC, SOL, SPCX, AVGO, TAO, HYPE). Never sold on a kill line. jupSOL counts as SOL; options sit with the underlying.',Holding:'Owned and still adding, when a weekly Max Buy prints.',Exiting:'Held names on the exit path. Since Dec 18 Pablo also decides on holdings Adriano bought; PONS is kept.',Other:'Dropped names, memes, dust and leftovers.',Cash:'Fiat and stablecoins, net of broker margin.'};
// Dec 14 (Pablo): one role label per owned row, from plan-config.json (core_names + roles). Replaces the old seat_weights 'seat' tag.
const ROLE_DEFAULT={board:['ALAB','CRDO','MRVL','MU','NU','POWL','CBRS','VVV'],kept:['PONS'],exit:['ETH','HOOD'],waiting_on_adriano:['UNI','SUI','DRIFT','SUPER','NEAR','XRP','US OIL RESERVE']};
function roleKey(n){let t=tickerOf(String(n)).toUpperCase().replace(/-PERP/,'').replace(/ OPTION/,'').trim();
  const A={'SPX':'SPX6900','JUPSOL':'SOL','SOL (STAKED)':'SOL','U.S OIL RESERVE OF VENEZUELA':'US OIL RESERVE','RNDR':'RENDER'};
  return A[t]||t;}
function roleFor(n){const t=roleKey(n);const R=ROLES||ROLE_DEFAULT;const core=new Set(ROLE_CORE||CORE_LIST);
  const has=(k)=>(R[k]||ROLE_DEFAULT[k]||[]).map(x=>String(x).toUpperCase()).includes(t);
  if(core.has(t))return 'Core';
  if(has('kept'))return 'Kept';
  if(has('board'))return 'Active pick';
  if(has('waiting_on_adriano'))return 'Bought by Adriano';
  if(has('exit'))return 'Exiting';
  if(has('lottery'))return 'Lottery';
  return 'Other';}
let PLAIN={};
function plainOf(n){const t=roleKey(n);const x=PLAIN[t]||{};return x.plain||'';}
function roleTag(n){const r=roleFor(n);const p=plainOf(n);return ' <em class="seat role role-'+r.toLowerCase().replace(/ /g,'-')+'"'+(p?' title="'+esc(p)+'"':'')+'>'+esc(r)+'</em>'+(p?'<br><small class="muted rolewhy">'+esc(p)+'</small>':'');}
function tickerOf(n){return n.endsWith(' option')?n.slice(0,-7):n;}
let ROLES=null; // Dec 14: role labels from plan-config.json roles
let ROLE_CORE=null;
let CORE_LIST=['TSLA','BTC','SOL','SPCX','AVGO','TAO','HYPE']; // Dec 14: the only core names (plan-config.json core_names overrides when it loads)
function focusMap(v2){const m=Object.assign({},FOCUS_FALLBACK,(v2&&v2.focus)||{});
  // Dec 14 (Pablo): core is exactly the 7 names. A core name stays Core even on a Buy-now day; no other name is ever Core.
  const core=new Set(CORE_LIST);
  Object.keys(m).forEach(k=>{const t=String(k).toUpperCase();const f=m[k]||{};
    if(core.has(t)){if(f.tier!=='core')m[k]=Object.assign({},f,{tier:'core',label:'Core'});}
    else if(f.tier==='core'){m[k]=Object.assign({},f,{tier:'plain',label:''});}});
  core.forEach(t=>{if(!m[t])m[t]={tier:'core',label:'Core'};});
  return m;}
function focusKey(t,fmap){
  if(!t)return '';
  const U=String(t).toUpperCase(), alias=FOCUS_ALIAS[U]||U;
  if(fmap[t])return t; if(fmap[U])return U; if(fmap[alias])return alias;
  const hit=Object.keys(fmap).find(k=>k.toUpperCase()===U||k.toUpperCase()===alias);
  return hit||alias;
}
function bucketOf(t,fmap){const tier=((fmap[focusKey(t,fmap)]||{}).tier)||'plain';return TIER_BUCKET[tier]||'Other';}
function sleeveGroups(grp,fmap,b){
  const sleeves={Core:{},Holding:{},Exiting:{},Other:{}};
  Object.entries(grp).forEach(([n,G])=>{
    if(n==='Cash')return;
    const t=tickerOf(n), k=focusKey(t,fmap)||t.toUpperCase();
    const dest=sleeves[bucketOf(t,fmap)];
    const cur=dest[k]=dest[k]||{mv:0,up:0,known:0,ven:new Set(),disp:k};
    cur.mv+=G.mv; cur.up+=G.up||0; cur.known+=G.known||0;
    (G.ven||[]).forEach(v=>cur.ven.add(v));
  });
  const hlMargin=(((b.totals||{}).cash_breakdown)||{}).hyperliquid_perps_margin||0;
  const hlExtra=b.hl_live?0:(+b.hl_perps_account_value||0)-hlMargin; // unified HL account: perps equity is inside the USDC pool, never added again
  if(Math.abs(hlExtra)>0.5){
    const cur=sleeves.Other['HL perps equity']=sleeves.Other['HL perps equity']||{mv:0,up:0,known:0,ven:new Set(),disp:'HL perps equity'};
    cur.mv+=hlExtra;
  }
  const rows={};
  Object.entries(sleeves).forEach(([bkt,map])=>{
    const list=Object.entries(map).map(([n,G])=>[n,G]).filter(([,G])=>Math.abs(G.mv)>=0.005).sort((a,c)=>Math.abs(c[1].mv)-Math.abs(a[1].mv));
    rows[bkt]={list,mv:list.reduce((s,[,G])=>s+G.mv,0)};
  });
  return rows;
}



/* ---------- live reprice on Refresh ---------- */
const STABLE=new Set(['USDC','USD','USDT','USDG','PYUSD','DAI','USDE','USDC.E']);
const GECKO_IDS={JupSOL:'jupiter-staked-sol',NOS:'nosana',STONK:'stonk-3',arc:'ai-rig-complex',ZCAT:'anonymous-cat',OTK:'octo-gaming',CLOUD:'sanctum-2',DJI6930:'dowge'};
const SYM_ALIAS={WETH:'ETH',RNDR:'RENDER',FARTCOIN:'FARTCOIN','JupSOL · LST':'JupSOL'};
const TV='https://scanner.tradingview.com/america/scan';
const CB_RATES='https://api.coinbase.com/v2/exchange-rates?currency=USD';
const CG='https://api.coingecko.com/api/v3/';
const r2=v=>Math.round((+v)*100)/100;
const etNow=()=>new Date().toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' ET';
function bookAgeHours(b){
  if(!b||!b.as_of)return null;
  const t=Date.parse(b.as_of);
  return isFinite(t)?(Date.now()-t)/3600000:null;
}
function ageLabel(h){
  if(h==null||h<0)return '';
  if(h<1)return Math.max(1,Math.round(h*60))+' min old';
  if(h<24)return (h<10?h.toFixed(1):String(Math.round(h)))+'h old';
  const d=h/24;return (d<10?d.toFixed(1):String(Math.round(d)))+'d old';
}
function headerStamp(b,live){
  const held=(b&&b.as_of_et)||'';
  if(live&&(live.crypto||live.stocks)){
    let s='Live prices '+live.at+' · holdings as of '+held;
    if(live.crypto&&!live.stocks)s+=' (stock prices from book)';
    if(live.stocks&&!live.crypto)s+=' (crypto prices from book)';
    return s;
  }
  if(live)return 'Holdings as of '+held+' · live prices unavailable';
  return 'Holdings as of '+held;
}
function paintAge(b){
  const hours=bookAgeHours(b), stale=hours!=null&&hours>3;
  document.querySelectorAll('header .dot').forEach(d=>{
    d.style.background=stale?'#e6b84d':'#2ecc71';
    d.title=stale?'Book is older than 3 hours':'Book is fresh';
  });
  let el=document.getElementById('book-age');
  if(!stale){if(el)el.remove();return;}
  if(!el){
    el=document.createElement('div');el.id='book-age';el.className='book-age';
    const host=document.querySelector('header.top');
    if(host&&host.parentNode)host.parentNode.insertBefore(el,host.nextSibling);
    else document.body.insertBefore(el,document.body.firstChild);
  }
  el.textContent='Book is '+ageLabel(hours)+'. Refresh updates prices on the last holdings snapshot — it does not pull new trades or balances. The full book rebuilds every 3 hours.';
}
function underline(x){
  if(!x||x.kind==='option'||x.kind==='fiat')return null;
  const raw=String(x.symbol||'');
  if(/^Other \(dust\)/i.test(raw)||!raw)return null;
  if(SYM_ALIAS[raw])return SYM_ALIAS[raw];
  const s=raw.replace(/\s*\((staked)\)\s*$/i,'').replace(/\s*·\s*LST$/i,'').trim();
  if(s==='WETH')return 'ETH';
  if(s.toUpperCase()==='FARTCOIN'||s==='Fartcoin')return 'FARTCOIN';
  if(s==='RNDR')return 'RENDER';
  if(s==='JupSOL')return 'JupSOL';
  return s;
}
function plausible(bookMark,px){
  if(!(px>0)||!isFinite(px))return false;
  if(bookMark==null||!(+bookMark>0))return true;
  const ratio=px/+bookMark;return ratio>=0.2&&ratio<=5;
}
function getJT(u,o,ms){
  const ac=typeof AbortController!=='undefined'?new AbortController():null,t=setTimeout(()=>ac&&ac.abort(),ms||8000);
  return fetch(u,Object.assign({cache:'no-store'},o||{},ac?{signal:ac.signal}:{})).then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.json();}).finally(()=>clearTimeout(t));
}
function fetchCrypto(want){
  const allow=new Set((want||[]).concat(Object.keys(GECKO_IDS)));
  const ids=Object.values(GECKO_IDS).join(',');
  return Promise.all([
    getJT(CB_RATES,{},8000).catch(()=>null),
    getJT(CG+'simple/price?ids='+encodeURIComponent(ids)+'&vs_currencies=usd',{},8000).catch(()=>null)
  ]).then(([cb,cg])=>{
    const px={};
    const rates=cb&&cb.data&&cb.data.rates||{};
    Object.keys(rates).forEach(k=>{if(!allow.size||allow.has(k)){const inv=+rates[k];if(inv>0)px[k]=1/inv;}});
    const idToSym={};Object.entries(GECKO_IDS).forEach(([s,id])=>idToSym[id]=s);
    Object.entries(cg||{}).forEach(([id,v])=>{const p=v&&+v.usd;if(p>0){const s=idToSym[id];if(s)px[s]=p;}});
    return px;
  });
}
function fetchStocks(syms){
  if(!syms.length)return Promise.resolve({});
  const body=JSON.stringify({filter:[{left:'name',operation:'in_range',right:syms}],columns:['name','close','is_primary','exchange','market_cap_basic'],sort:{sortBy:'market_cap_basic',sortOrder:'desc'},range:[0,20]});
  return getJT(TV,{method:'POST',headers:{'Content-Type':'text/plain'},body},8000).then(j=>{
    const rows=j.data||[], best={};
    rows.forEach(x=>{
      const name=x.d&&x.d[0], close=x.d&&x.d[1], prim=x.d&&x.d[2], exch=x.d&&x.d[3];
      if(!syms.includes(name)||close==null)return;
      const rank=(prim?0:2)+(exch==='OTC'?1:0);
      if(!best[name]||rank<best[name].rank)best[name]={px:+close,rank};
    });
    const px={};Object.entries(best).forEach(([s,v])=>{if(v.px>0)px[s]=v.px;});
    return px;
  }).catch(()=>({}));
}
function needed(b){
  const crypto=new Set(), stocks=new Set();
  Object.values(b.positions||{}).forEach(lst=>(lst||[]).forEach(x=>{
    if(x.kind==='stock'&&x.symbol)stocks.add(x.symbol);
    const s=underline(x);if(!s)return;
    if(STABLE.has(s.toUpperCase()))return;
    if(x.kind==='crypto'||x.kind==='defi')crypto.add(s);
  }));
  return {crypto:[...crypto],stocks:[...stocks]};
}
function applyLive(b,pxMap,board){
  let dBook=0,dUp=0,priced=0;
  const accDelta={};
  Object.entries(b.positions||{}).forEach(([acc,lst])=>(lst||[]).forEach(x=>{
    const s=underline(x);if(!s)return;
    if(STABLE.has(s.toUpperCase()))return;
    const px=x.kind==='stock'?(pxMap.stocks||pxMap)[s]:(pxMap.crypto||pxMap)[s];
    if(!plausible(x.mark,px))return;
    const qty=+x.qty||0, oldMv=+(x.mv||0), newMv=r2(qty*px), d=newMv-oldMv;
    x.mark=px;x.mv=newMv;
    if(x.cost_total!=null){
      const sgn=qty<0?-1:1;
      const up=r2(newMv-x.cost_total*sgn);
      if(x.uPnL!=null)dUp+=up-x.uPnL;
      x.uPnL=up;
      const den=Math.abs(x.cost_total);
      if(den)x.uPnL_pct=r2(up/den*100);
    }
    accDelta[acc]=(accDelta[acc]||0)+d;dBook+=d;priced++;
  }));
  (b.accounts||[]).forEach(a=>{if(accDelta[a.id])a.value=r2((+a.value||0)+accDelta[a.id]);});
  if(b.totals){
    b.totals.book_usd=r2((+b.totals.book_usd||0)+dBook);
    if(b.totals.uPnL_usd!=null)b.totals.uPnL_usd=r2(+b.totals.uPnL_usd+dUp);
    const bk=b.totals.book_usd;
    if(bk){if(b.totals.cash_net!=null)b.totals.cash_pct=r2(b.totals.cash_net/bk*100);if(b.totals.cash_gross!=null)b.totals.cash_gross_pct=r2(b.totals.cash_gross/bk*100);}
  }
  const tr=b.true_returns||{}, g=tr.goal||{};
  if(tr){
    if(tr.value_usd!=null)tr.value_usd=r2(+tr.value_usd+dBook);
    if(tr.true_pnl_usd!=null)tr.true_pnl_usd=r2(+tr.true_pnl_usd+dBook);
    const contrib=tr.net_contributed_usd;
    if(contrib)tr.simple_return_pct=+(((tr.true_pnl_usd||0)/contrib)*100).toFixed(2);
    (tr.venues||[]).forEach(v=>{
      const a=(b.accounts||[]).find(x=>(x.name||'')===v.name||(x.id||'')===v.id);
      if(a&&a.value!=null)v.value_usd=a.value;
    });
  }
  if(g&&g.start_value_usd){
    g.value_now_usd=b.totals.book_usd;
    g.multiple_now=+(g.value_now_usd/g.start_value_usd).toFixed(4);
    const flows=+g.flows_since_start_usd||0;
    g.multiple_ex_deposits=+((g.value_now_usd-flows)/g.start_value_usd).toFixed(4);
    if(g.on_path_value_today_usd!=null)g.vs_path_usd=r2(g.value_now_usd-g.on_path_value_today_usd);
  }
  if(board){const all=Object.assign({},pxMap.crypto||{},pxMap.stocks||((pxMap.crypto||pxMap.stocks)?{}:pxMap));Object.entries(all).forEach(([s,px])=>{if(board[s]&&px>0)board[s].px=px;});}
  return {dBook,priced};
}
function ensureRfStyle(){
  if(document.getElementById('rf-style'))return;
  const s=document.createElement('style');s.id='rf-style';
  s.textContent='.rf[disabled]{opacity:.75;cursor:progress}.rf.busy{position:relative;padding-left:24px}.rf.busy::before{content:"";position:absolute;left:8px;top:50%;width:10px;height:10px;margin-top:-5px;border:2px solid #cfe0e4;border-top-color:#fff;border-radius:50%;animation:rfspin .7s linear infinite}@keyframes rfspin{to{transform:rotate(360deg)}}.book-age{background:#fff6d8;color:#5a4a12;font-size:13px;line-height:1.4;padding:8px 28px;border-bottom:1px solid #ead89a}@media(max-width:800px){.book-age{padding:8px 14px;font-size:12px}}';
  document.head.appendChild(s);
}

let cache=null,busy=false;
/* Units shown on What I own come directly from book.json positions[].qty. */
function holdingUnitTools(b){
 const accountName=id=>{const a=(b.accounts||[]).find(a=>a.id===id);return a&&a.name?a.name:id;};
 const qty=x=>{if(x.qty==null||x.qty==='')return null;const q=Number(x.qty);return Number.isFinite(q)?q:null;};
 const num=(q,min=0,max=min)=>Number(q).toLocaleString('en-US',{minimumFractionDigits:min,maximumFractionDigits:max}).replace(/^-/,'−');
 const fractional=(q,decimals=2)=>{const a=Math.abs(q);if(a===0)return '0';if(a>=1)return num(q,decimals,decimals);
   if(a>=0.1)return num(q,2,4);
   if(a>=0.01)return num(q,4,4);
   const digits=Math.min(12,Math.max(6,Math.ceil(-Math.log10(a))+2));
   return num(q,0,digits);};
 const info=x=>{
   const symbol=String(x.symbol||''),kind=String(x.kind||x.instrument||'').toLowerCase();
   const op=symbol.trim().match(/^([A-Z0-9.]+)\s*(\d{2})(\d{2})(\d{2})([CP])(\d+)$/i);
   const staked=String(x.position_type||'').toLowerCase()==='staked'||/\(staked\)/i.test(symbol);
   let type=kind==='cash'?'crypto':kind;
   if(kind==='option'||op)type='option';
   else if(kind==='perp'||x.instrument==='perp'||/-PERP$/i.test(symbol))type='perp';
   else if(['stock','stocks','equity','etf'].includes(kind))type='stock';
   let base=symbol.replace(/\s*\(staked\)/ig,'').trim();
   if(type==='perp')base=String(x.ticker||symbol.replace(/-PERP$/i,''));
   if(/^JupSOL\s*·\s*LST$/i.test(symbol))base='JupSOL';
   let contract='',optionType='';
   if(type==='option'){
     if(op){optionType=op[5].toUpperCase();const mi=+op[3]-1;contract=op[1].toUpperCase()+' '+(MONS[mi]||op[3])+' 20'+op[2]+' $'+num(+op[6]/1000,0,3)+' '+optionType;}
     else contract=String(x.name||symbol);
     base=symbol;
   }
   const state=staked?(x.unstaking_pending?'staked · unstaking':'staked'):x.position_type==='reward'?'reward':x.position_type==='escrow'?String(x.protocol||'order vault'):'';
   const side=type==='perp'?String(x.side||((qty(x)||0)<0?'short':'long')).toLowerCase():'';
   const lev=type==='perp'&&x.leverage!=null&&x.leverage!==''?num(Number(x.leverage),0,2)+'×':'';
   const key=JSON.stringify(type==='perp'?[type,base,side,lev]:[type,base]);
   return {type,base,contract,optionType,state,side,lev,key};
 };
 const text=(q,I,state)=>{
   if(q==null)return I.base==='Other (dust)'?'Mixed tokens · units unavailable':'Units unavailable';
   let s='';
   if(I.type==='stock'){
     const a=Math.abs(q);
     s=num(q,0,a>0&&a<1?6:2)+' sh';
     if(q<0)s+=' (short)';
   }else if(I.type==='option'){
     const a=Math.abs(q),count=num(q,0,4);
     s=count+' '+(a===1?'contract':'contracts');
     if(q<0)s+=' (short'+(I.optionType==='P'?' put':I.optionType==='C'?' call':'')+')';
   }else if(I.type==='perp'){
     const a=Math.abs(q);
     s=(Number.isInteger(a)?num(a,0):fractional(a))+' '+I.base+' '+I.side+(I.lev?' '+I.lev:'');
   }else if(I.type==='fiat'){
     s=(Math.abs(q)>0&&Math.abs(q)<0.01?fractional(q):num(q,2,2))+' '+I.base;
   }else{
     const a=Math.abs(q);
     s=(I.base.toUpperCase()==='BTC'&&a>=0.0001?num(q,4,4):fractional(q))+' '+I.base;
   }
   return s+(state?' · '+state:'');
 };
 const sum=items=>{let total=0,known=0;items.forEach(p=>{const q=qty(p.x);if(q!=null){total+=q;known++;}});return known?total:null;};
 const render=(items,{single=false}={})=>{
   if(!items||!items.length)return '<span class="muted">—</span>';
   const groups=new Map();
   items.forEach(p=>{const I=info(p.x);if(!groups.has(I.key))groups.set(I.key,{I,items:[]});groups.get(I.key).items.push(p);});
   return [...groups.values()].map(({I,items})=>{
     const total=sum(items);
     const states=[...new Set(items.map(p=>info(p.x).state))];
     const common=states.length===1?states[0]:'';
     const title=items.map(p=>accountName(p.acc)+': '+(qty(p.x)==null?'qty unavailable':String(p.x.qty)+' '+p.x.symbol)).join('\n');
     let html='<span class="hu-item"><b class="hu-total" title="'+esc(title)+'">'+esc(text(total,I,common))+'</b>';
     if(I.type==='option')html+='<span class="hu-contract">'+esc(I.contract)+'</span>';
     if(items.some(p=>qty(p.x)==null)&&total!=null)html+='<span class="hu-split">Some units unavailable</span>';
     if(!single){
       const splits=new Map();
       items.forEach(p=>{const state=info(p.x).state,key=JSON.stringify([p.acc,state]);if(!splits.has(key))splits.set(key,{acc:p.acc,state,items:[]});splits.get(key).items.push(p);});
       if(splits.size===1){
         html+='<span class="hu-split">'+esc(accountName(items[0].acc))+'</span>';
       }else{
         splits.forEach(sp=>{html+='<span class="hu-split">'+esc(accountName(sp.acc))+': '+esc(text(sum(sp.items),I,common?'':sp.state))+'</span>';});
       }
     }
     return html+'</span>';
   }).join('');
 };
 return {render,info,accountName};
}

function paint(b,rk,v2,nav,live){

  if(!b){$('main').innerHTML='<section class="card wide">Could not load the book. Try Refresh.</section>';return;}
  rk=rk||{board:[],seat_weights:{}};v2=v2||{cards:{},progress:[]};
  const cards=v2.cards||{}, board={}; (rk.board||[]).forEach(x=>board[x.tk]=x);
  const tr=b.true_returns||{}, g=tr.goal||{}, book=b.totals.book_usd, cashNet=b.totals.cash_net;
  document.querySelectorAll('[data-asof]').forEach(e=>e.textContent=headerStamp(b,live));
  paintAge(b);
  // group holdings
  const grp={};
  Object.entries(b.positions||{}).forEach(([acc,lst])=>(lst||[]).forEach(x=>{
    const n=norm(x.symbol), mv=x.mv||0, G=grp[n]=grp[n]||{mv:0,up:0,known:0,ven:new Set()};
    G.mv+=mv; G.ven.add(venOf(acc)); if(x.uPnL!=null){G.up+=x.uPnL;G.known+=1;}}));
  const names=Object.entries(grp).filter(([n])=>n!=='Cash').sort((a,c)=>c[1].mv-a[1].mv);
  const real=names.filter(([,G])=>G.mv>=0.01*book), small=names.filter(([,G])=>G.mv<0.01*book);
  const smallVal=small.reduce((s,[,G])=>s+G.mv,0);
  const fmap=focusMap(v2);
  const sleeves=sleeveGroups(grp,fmap,b);
  const coreVal=sleeves.Core.mv, holdVal=sleeves.Holding.mv, exitVal=sleeves.Exiting.mv, otherVal=sleeves.Other.mv;
  const tlink=t=>'charts.html?t='+encodeURIComponent(t);
  const ven={}; (b.accounts||[]).forEach(a=>{const v=venOf(a.id);ven[v]=(ven[v]||0)+(a.value||0)});
  const venues=Object.entries(ven).filter(([,v])=>v>1).sort((a,c)=>c[1]-a[1]);
  const cardFor=n=>cards[n]||cards[n.split(' ')[0]]||{};
  const tagFor=n=>{const c=cardFor(n);if(c.plan_tag)return c.plan_tag;if(/no new money/i.test(c.master_status||''))return 'Holding, no new money yet';if(c.status==='active_ladder'&&roleFor(n)!=='Core')return 'Buying dips';return STATUS[c.status]||'No plan yet'};
  // true P&L series = value − money in. etDay() so iPhone doesn't break the last-day filter.
  let ser=[];
  const lastDay=etDay();
  const startCap=tr.starting_capital_usd||451000;
  if(nav&&nav.points&&nav.points.length){
    const fl={};(nav.external_flows||[]).forEach(f=>fl[f.day]=(fl[f.day]||0)+(+f.amount_usd||0));
    let cum=startCap;
    nav.points.forEach(p=>{
      if(!p||!p.day||p.day<'2026-08-15')return;
      if(p.day>'2026-08-15')cum+=fl[p.day]||0;
      if(p.nav_usd!=null)ser.push([p.day,p.nav_usd-cum,p.day>=(nav.trusted_from||'2026-10-07'),p.nav_usd,cum]);
    });
    ser=ser.filter(s=>s[0]>='2026-09-19'&&s[0]<lastDay);
  }
  if(tr.true_pnl_usd!=null)ser.push([lastDay,tr.true_pnl_usd,true,book,tr.net_contributed_usd]);
  if(ser.length<2&&tr.true_pnl_usd!=null)ser=[['2026-08-15',0,false,startCap,startCap],[lastDay,tr.true_pnl_usd,true,book,tr.net_contributed_usd]];
  const ver=ser.filter(s=>s[2]); const peak=ver.length?ver.reduce((a,c)=>c[1]>a[1]?c:a):null;
  const wkAgo=ser.length>7?ser[ser.length-8][1]:null, last7=wkAgo==null?null:ser[ser.length-1][1]-wkAgo;
  const md=d=>{const [y,mo,da]=d.split('-');return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+mo-1]+' '+(+da)};
  function spark(w,h){if(ser.length<2)return '<p class="note">Chart data not available.</p>';
    const ys=ser.map(s=>s[1]),lo=Math.min(0,...ys),hi=Math.max(0,...ys),rg=(hi-lo)||1;
    const X=i=>10+i*(w-20)/(ser.length-1),Y=v=>12+(hi-v)*(h-34)/rg;
    const pts=ser.map((s,i)=>X(i).toFixed(1)+','+Y(s[1]).toFixed(1)).join(' ');
    const pi=peak?ser.indexOf(peak):0,li=ser.length-1;
    return `<svg viewBox="0 0 ${w} ${h}" class="spark" role="img" aria-label="Profit since start. Hover or drag to see each day." data-w="${w}" data-h="${h}"><line x1="10" x2="${w-10}" y1="${Y(0)}" y2="${Y(0)}" class="zero"/><text x="${w-12}" y="${Y(0)-5}" class="ax" text-anchor="end">break-even</text><polyline points="${pts}" class="ln"/>${peak?`<circle cx="${X(pi)}" cy="${Y(peak[1])}" r="4" class="pk"/><text x="${X(pi)+7}" y="${Y(peak[1])+4}" class="ax">best ${k(peak[1],true)}</text>`:''}<circle cx="${X(li)}" cy="${Y(ser[li][1])}" r="4" class="nw"/><text class="ax nowl" x="${X(li)-6}" y="${Y(ser[li][1])-8}" text-anchor="end">now ${k(ser[li][1],true)}</text><text x="10" y="${h-3}" class="ax">${md(ser[0][0])}</text><text class="endd ax" x="${w-10}" y="${h-3}" text-anchor="end">today</text><line class="xh" x1="${X(li)}" x2="${X(li)}" y1="8" y2="${h-16}"/><circle class="hd" cx="${X(li)}" cy="${Y(ser[li][1])}" r="5"/><rect class="hit" x="0" y="0" width="${w}" height="${h}"/></svg>`;}
  function ensureSparkStyle(){
    if(document.getElementById('spark-style'))return;
    const s=document.createElement('style');s.id='spark-style';
    s.textContent='.spark{touch-action:none;cursor:crosshair;-webkit-user-select:none;user-select:none}'
      +'.spark .hit{fill:transparent;pointer-events:all;cursor:crosshair}'
      +'.spark .xh{stroke:var(--ink);stroke-width:1;stroke-dasharray:3 3;opacity:.4;display:none}'
      +'.spark .hd{display:none;stroke:#fff;stroke-width:2}'
      +'.spark .hd.pos{fill:var(--pos)}.spark .hd.neg{fill:var(--neg)}'
      +'.spark.scrub .xh,.spark.scrub .hd{display:block}'
      +'.spark.scrub .nw,.spark.scrub .nowl{display:none}';
    document.head.appendChild(s);
  }
  function fillDone(i,scrub){
    const s=ser[i], last=i===ser.length-1&&!scrub, pnl=s[1], nav=s[3], inn=s[4];
    document.querySelectorAll('[data-done]').forEach(root=>{
      const el=root.querySelector('[data-done-pnl]');
      if(el){
        el.textContent=m(pnl,true);
        const wrap=el.closest('b')||el;
        wrap.classList.toggle('neg',pnl<0);wrap.classList.toggle('pos',pnl>=0);
      }
      const when=root.querySelector('[data-done-when]');
      if(when) when.textContent=last?('since you handed it over, '+tr.days+' days ago'):('as of '+md(s[0])+(s[2]?'':' (estimate)'));
      const navEl=root.querySelector('[data-done-nav]');
      if(navEl&&nav!=null)navEl.textContent=m(nav);
      const inEl=root.querySelector('[data-done-in]');
      if(inEl&&inn!=null)inEl.textContent=m(inn);
      const worthL=root.querySelector('[data-done-worth-label]');
      if(worthL)worthL.textContent=last?'Worth now':'Worth then';
      const pctEl=root.querySelector('[data-done-pct]');
      if(pctEl){
        if(last){pctEl.textContent=' ('+pc(pct)+')';}
        else if(inn){pctEl.textContent=' ('+pc(pnl/inn*100)+')';}
      }
    });
  }
  function bindSparks(){
    ensureSparkStyle();
    document.querySelectorAll('svg.spark').forEach(svg=>{
      const w=+svg.dataset.w,h=+svg.dataset.h,n=ser.length;
      if(!(w&&h)||n<2)return;
      const ys=ser.map(s=>s[1]),lo=Math.min(0,...ys),hi=Math.max(0,...ys),rg=(hi-lo)||1;
      const X=i=>10+i*(w-20)/(n-1),Y=v=>12+(hi-v)*(h-34)/rg;
      const xh=svg.querySelector('.xh'),hd=svg.querySelector('.hd'),endd=svg.querySelector('.endd');
      const idxOf=clientX=>{
        const r=svg.getBoundingClientRect();
        const x=(clientX-r.left)/Math.max(r.width,1)*w;
        return Math.max(0,Math.min(n-1,Math.round((x-10)*(n-1)/(w-20))));
      };
      const apply=i=>{
        const s=ser[i],x=X(i).toFixed(1),y=Y(s[1]).toFixed(1);
        if(xh){xh.setAttribute('x1',x);xh.setAttribute('x2',x);}
        if(hd){hd.setAttribute('cx',x);hd.setAttribute('cy',y);hd.classList.toggle('pos',s[1]>=0);hd.classList.toggle('neg',s[1]<0);}
        if(endd)endd.textContent=i===n-1?'today':md(s[0]);
        fillDone(i,true);
      };
      const start=ev=>{
        ev.preventDefault();
        svg.classList.add('scrub');
        if(ev.pointerId!=null&&svg.setPointerCapture)try{svg.setPointerCapture(ev.pointerId);}catch(e){}
        apply(idxOf(ev.clientX));
      };
      const move=ev=>{
        if(ev.pointerType==='mouse'||svg.classList.contains('scrub')){
          if(ev.pointerType!=='mouse')ev.preventDefault();
          svg.classList.add('scrub');
          apply(idxOf(ev.clientX));
        }
      };
      const end=()=>{
        svg.classList.remove('scrub');
        if(endd)endd.textContent='today';
        fillDone(n-1,false);
      };
      svg.addEventListener('pointerdown',start);
      svg.addEventListener('pointermove',move);
      svg.addEventListener('pointerup',e=>{if(e.pointerType!=='mouse')end();});
      svg.addEventListener('pointercancel',end);
      svg.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')end();});
    });
  }
  // seats
  const flags=rk.seat_flags||{};
  const seats=Object.entries(rk.seat_weights||{}).filter(([t])=>((cards[t]||{}).status)!=='retired').sort((a,c)=>c[1]-a[1]).map(([t,wt])=>{
    const c=cards[t]||{},bd=board[t]||{},G=grp[t];
    return {t,wt,name:c.name||bd.name||t,tgt:book*wt/100,held:G?G.mv:0,px:bd.px,lad:c.ladder||[],so:(c.scale_out||[]).filter(s=>s.price),stop:(c.disaster_stop||{}).price,status:c.status,hold:!!((flags[t]||{}).on_hold||c.on_hold),holdNote:(flags[t]||{}).note,thesis:c.thesis||'',alt:c.alt_entry,tag:c.plan_tag};});
  function act(r){
    if(r.hold)return ['On hold','Not buying: '+(r.holdNote||'on hold')];
    if(r.status==='exit_only')return ['Hold, no adds',r.so[0]?'Take profit near '+px(r.so[0].price):''];
    if(!r.lad.length)return ['Waiting',''];
    const top=r.lad[0].price,bot=r.lad[r.lad.length-1].price;
    if(r.px&&r.px<=top*1.02)return ['In buy zone',`Buy ${px(bot)}–${px(top)} when the buy signal prints`];
    return ['Waiting for a dip',`Buy zone ${px(bot)}–${px(top)} (${r.px?Math.round((r.px/top-1)*100)+'% above':'above'} it now)`];}
  const seatFilled=seats.reduce((s,r)=>s+Math.min(r.held,r.tgt),0), seatTotal=seats.reduce((s,r)=>s+r.tgt,0);
  const seated=seats.filter(r=>r.held>=0.25*r.tgt).length;
  // sells: held names whose card is selling
  const sells=[];
  Object.entries(board).forEach(([t,x])=>{if(x.held!=='Held')return;const c=cards[t]||{};
    if(c.exit_band){sells.push(`<b>${t}</b>: sell into ${px(c.exit_band[0])}–${px(c.exit_band[1])}${c.keep_qty?`, keep ${c.keep_qty}`:''} (${k(grp[t]?grp[t].mv:0)} held)`);}
    else if(x.action==='Cut')sells.push(`<b>${t}</b>: sell all (${k(grp[t]?grp[t].mv:0)} held)`);
    else if(x.action==='Trim')sells.push(`<b>${t}</b>: sell part into strength (${k(grp[t]?grp[t].mv:0)} held)`);});
  const buys=seats.filter(r=>act(r)[0]==='In buy zone');
  const bw=v2.bottom_watch, bwe=(bw&&bw.evidence)||{}, wc=bwe.weekly_closes||{};
  const bwState={still_falling:'still falling',basing:'trying to bottom',early_bottoming:'early bottoming',turning:'turning up'}[bw&&bw.state]||(bw&&bw.state?String(bw.state).replace(/_/g,' '):'unknown');
  const share=v=>book?(Math.abs(v)/book*100).toFixed(1)+'%':'';
  const bar=(label,val,cls)=>`<div class="vrow"><span>${esc(label)}</span><span class="bar ${cls||''}"><i style="width:${Math.max(0,val/book*100).toFixed(1)}%"></i></span><b>${k(val)} <small class="muted">${share(val)}</small></b></div>`;
  const sleeveBlock=(title,key,cls)=>{const {list,mv}=sleeves[key]||{list:[],mv:0};const rows=list.map(([n,G])=>bar(n,G.mv,cls)).join('');
    return `<h3>${esc(title)} · ${k(mv)} (${share(mv)})</h3>${rows||'<p class="note">None held.</p>'}`;};
  const prog=v2.progress||[], done=prog.filter(p=>p[1]).length;
  const since=tr.true_pnl_usd, pct=tr.simple_return_pct;
  let H='';
  if(PAGE==='home'){
    H=`<section class="hero"><div class="hl">Your money today</div><div class="big">${m(book)}</div>
<div class="sub">You've put in ${m(tr.net_contributed_usd)}. That's <b class="${since<0?'neg':'pos'}">${m(since,true)} (${pc(pct)})</b> since Aug 15.${peak&&peak[1]>0&&since<peak[1]?` We were up ${k(peak[1],true)} on ${md(peak[0])}; the crypto sell-off since then wiped that out.`:''}</div>
<div class="chips">${last7!=null?`<span class="chip ${last7<0?'neg':'pos'}">Last 7 days ${k(last7,true)}</span>`:''}<span class="chip">Goal ${k(g.target_value_usd)} by ${goalBy(g)}</span><span class="chip warn">Crypto ${bwState} · ${bw&&bw.state==='still_falling'?'waiting to buy':'watching'}</span></div></section>
<section class="card wide scorebox"><div class="sbx"><div><h2>Score any ticker</h2><p class="muted">Stock or crypto. Get the score, verdict, levels and full report.</p></div>
<form class="tks tkbig" role="search" autocomplete="off"><input name="q" placeholder="Type a ticker, e.g. TSLA or ZEC" aria-label="Score a ticker" autocapitalize="characters" spellcheck="false" enterkeyhint="search"/><button type="submit">Score it</button><ul class="sug" hidden></ul></form></div>
<p class="topsc"><span class="muted">Top scores:</span> ${Object.values(board).sort((a,c)=>c.score-a.score).slice(0,6).map(x=>`<a class="chip" href="${tlink(x.tk)}"><b>${esc(x.tk)}</b> ${x.score}</a>`).join('')}<a class="go" href="ticker.html">All ${Object.keys(board).length} scores →</a></p></section>
<div class="grid3">
<section class="card"><h2><span class="n">1</span>Where your money is</h2>
<p class="lead">${k(coreVal)} sits in Core (${share(coreVal)}), ${k(holdVal)} in Holding (${share(holdVal)}), ${k(exitVal)} in Exiting (${share(exitVal)}), ${k(otherVal)} in Other (${share(otherVal)}), ${k(cashNet)} in cash (${share(cashNet)}).</p>
${sleeveBlock('Core','Core')}${sleeveBlock('Holding','Holding')}${sleeveBlock('Exiting','Exiting')}${sleeveBlock('Other','Other','c')}
${bar('Cash (ready to buy dips)',cashNet,'c')}
<details><summary>By account</summary>${venues.map(([v,val])=>bar(v,val)).join('')}</details>
<a class="go" href="holdings.html">See everything you own →</a></section>
<section class="card" data-done><h2><span class="n">2</span>What it's done</h2>
<p class="lead"><b class="${since<0?'neg':'pos'}"><span data-done-pnl>${m(since,true)}</span></b> <span data-done-when>since you handed it over, ${tr.days} days ago</span>.</p>${spark(420,220)}
<p class="note">That's the book (<span data-done-nav>${m(book)}</span>) minus the <span data-done-in>${m(tr.net_contributed_usd)}</span> put in since Aug 15 ($451k start + later adds). Line = that running result. Above break-even = profit. Hover or drag the line to see any day.</p>
<details><summary>How we count it</summary><p>Value now ${m(book)} minus starting money ${m(tr.starting_capital_usd)} and ${m(tr.deposits_usd)} added since. Deposits never count as gains. The starting figure is our rebuild (±$10k) until the Aug 14–15 statements arrive. Daily values before Oct 7 are estimates.</p></details>
<a class="go" href="returns.html">Full returns →</a></section>
<section class="card"><h2><span class="n">3</span>Where it's going</h2>
<p class="lead">Goal: 5× to ${k(g.target_value_usd)} by ${goalBy(g)}. We are <b class="${g.vs_path_usd<0?'neg':'pos'}">${k(Math.abs(g.vs_path_usd))} ${g.vs_path_usd<0?'behind':'ahead of'} pace</b>.</p>
<div class="pace"><div><small>Should be today</small><b>${k(g.on_path_value_today_usd)}</b></div><div><small>Are</small><b>${k(book)}</b></div><div><small>Needed per month</small><b>${Math.round(g.required_monthly_pct)}%</b></div></div>
<h3>The turnaround plan</h3><ol class="plain"><li>Cut from ${names.length} names to about ${v2.target_positions||'15–18'} strong ones.</li><li>Buy those in steps as prices fall, bigger lower down.</li><li>Sell in steps into strength.</li></ol>
<h3>Next moves</h3><ul class="plain">${buys.slice(0,3).map(r=>`<li><b>Buy ${r.t}</b>: ${esc(act(r)[1])}. Target ${k(r.tgt)}, own ${k(r.held)}.</li>`).join('')}${sells.slice(0,2).map(s=>`<li>${s}</li>`).join('')||''}${!buys.length&&!sells.length?'<li>Nothing to do today. Waiting for buy signals.</li>':''}</ul>
<details><summary>Progress on the plan (${done} of ${prog.length} done)</summary><ul class="steps">${prog.map(p=>`<li class="${p[1]?'ok':'todo'}">${esc(p[0])}</li>`).join('')}</ul><p>Positions: ${names.length} now → target ${v2.target_positions||'15–18'}.</p></details>
<a class="go" href="plan.html">See the plan →</a></section></div>`;}
  if(PAGE==='holdings'){
    const U=holdingUnitTools(b),unitRows={};
    const allUnitPositions=[];
    Object.entries(b.positions||{}).forEach(([acc,lst])=>(lst||[]).forEach(x=>{
      const p={acc,x};allUnitPositions.push(p);
      const n=norm(x.symbol);if(n==='Cash')return;
      const t=tickerOf(n),key=focusKey(t,fmap)||t.toUpperCase(),bucket=bucketOf(t,fmap);
      (unitRows[bucket+'|'+key]=unitRows[bucket+'|'+key]||[]).push(p);
    }));
    let unitBucket='';
    const row=([n,G])=>{const c=cardFor(n),up=G.known?G.up:null,cls=up>0?'pos':up<0?'neg':'',stop=(c.disaster_stop||{}).price;
      return `<details class="hrow"><summary><span class="sym"><a href="${tlink(n.split(' ')[0])}">${esc(n)}</a>${roleTag(n)}</span><span class="hu-units"><span class="hu-label">Units</span>${U.render(unitRows[unitBucket+'|'+n]||[])}</span><span class="hu-value">${G.mv?k(G.mv):'<span class="muted">not owned</span>'}</span><span class="hu-share">${(G.mv/book*100).toFixed(1)}%</span><span class="hu-gain">${!G.mv?'<span class="muted">—</span>':up!=null?`<span class="${cls}">${k(up,true)}</span>`:'<span class="muted">cost unknown</span>'}</span><span class="st">${esc(tagFor(n))}</span></summary><div class="det"><p>${esc(c.thesis||'No rule card yet.')}</p><p>Held at: ${esc([...G.ven].sort().join(', '))}${stop?' · Exit if a week closes under '+px(stop):''}</p>${(c.master_status?[c.master_status]:(c.notes||[]).slice(-1)).map(x=>`<p class="muted">${esc(x)}</p>`).join('')}<p><a class="go" href="${tlink(n.split(' ')[0])}">Full report →</a></p></div></details>`;};
    const hsec=(title,key,note)=>{const {list,mv}=sleeves[key]||{list:[],mv:0};unitBucket=key;
      return `<section class="card wide"><h2>${esc(title)} · ${k(mv)} (${share(mv)})</h2><p class="muted">${esc(note)}</p><div class="hhead"><span>Name</span><span>Units</span><span>Value</span><span>Share</span><span>Gain/loss</span><span>Plan</span></div>${list.length?list.map(([n,G])=>row([n,G])).join(''):'<p class="note">None held.</p>'}</section>`;};
    const unitTable=items=>{
      let h='<div class="hu-table"><div class="hu-tr hu-th"><span>Name</span><span>Units</span><span>Value</span></div>';
      items.forEach(({acc,x})=>{
        const I=U.info(x);
        const label=I.type==='option'?I.contract.split(' ')[0]+' option':I.type==='perp'?I.base+' perp':String(x.symbol||'').replace(/\s*\(staked\)/ig,'');
        h+='<div class="hu-tr"><span class="sym">'+esc(label)+'</span><span class="hu-units">'+U.render([{acc:acc,x:x}],{single:true})+'</span><span class="hu-value">'+(x.mv==null?'—':m(x.mv))+'</span></div>';
      });
      return h+'</div>';
    };
    const cashPositions=allUnitPositions.filter(p=>norm(p.x.symbol)==='Cash');
    const cashUnits=cashPositions.length?'<details class="hu-account"><summary>Cash units by account</summary><div class="hu-cash">'+U.render(cashPositions)+'</div></details>':'';
    const accountIds=[...new Set([...(b.accounts||[]).map(a=>a.id),...Object.keys(b.positions||{})])];
    const accountUnits=accountIds.map(id=>{
      const items=allUnitPositions.filter(p=>p.acc===id);
      if(!items.length)return '';
      return '<details class="hu-account"><summary>'+esc(U.accountName(id))+' · '+items.length+' '+(items.length===1?'holding':'holdings')+'</summary>'+unitTable(items)+'</details>';
    }).join('');
    H=`<section class="pagehead"><h1>What you own</h1><p>${names.length} names worth ${m(book-cashNet)} plus ${k(cashNet)} cash. Groups match the Charts page: Core, Holding, Exiting, Other, and cash.</p></section>
${hsec('Core','Core',BUCKET_NOTE.Core)}
${hsec('Holding','Holding',BUCKET_NOTE.Holding)}
${hsec('Exiting','Exiting',BUCKET_NOTE.Exiting)}
${hsec('Other','Other',BUCKET_NOTE.Other)}
<section class="card wide"><h2>Cash · ${k(cashNet)} (${share(cashNet)})</h2><p class="muted">${esc(BUCKET_NOTE.Cash)}</p>${bar('Cash (net)',cashNet,'c')}${(b.totals.cash_held_margin>0.5)?bar('of which free',cashNet-b.totals.cash_held_margin,'c')+bar('of which held as Hyperliquid margin',b.totals.cash_held_margin,'c')+'<p class="muted">Free cash is what you can deploy. The held part sits on Hyperliquid backing open perps and orders. Total cash is the same either way.</p>':''}${cashUnits}</section>
<section class="card wide"><h2>By account</h2>${venues.map(([v,val])=>bar(v,val)).join('')}<h3>Units held in each account</h3>${accountUnits}<details><summary>Account details</summary><p>Margin owed: E*TRADE ${m(b.totals.cash_breakdown.etrade)}, Robinhood ${m(b.totals.cash_breakdown.robinhood)}. ${b.hl_live?`Hyperliquid is one USDC pool of ${k(b.hl_live.pool_usd)} (${k(b.hl_live.free_usd)} free, ${k(b.hl_live.held_margin_usd)} held as margin). Perp positions are shown at their equity and are inside that pool, not added on top.`:`Hyperliquid perps equity ${k(b.hl_perps_account_value||0)} is the residual after spot USDC.`}</p></details></section>`;}
  if(PAGE==='plan'){
    const sc=r=>{const [a,det]=act(r),fill=r.tgt?Math.min(r.held/r.tgt,1)*100:0;
      return `<details class="seatc"><summary><span class="sym">${esc(r.t)}</span><span class="muted">${esc(r.name)}</span><span class="fill"><i style="width:${fill.toFixed(0)}%"></i></span><span>${k(r.held)} of ${k(r.tgt)}</span><span class="tag ${a==='In buy zone'?'go':a==='On hold'?'hold':''}">${a}</span></summary>
<div class="det"><p>${esc(r.thesis)}</p><p><b>Now ${px(r.px)}.</b> ${esc(det)}</p><div class="cols"><div><h4>Buy plan</h4><ul>${r.hold?'<li>On hold</li>':r.lad.map(l=>`<li>Buy ${l.weight_pct}% at ${px(l.price)}</li>`).join('')||'<li>No adds</li>'}${r.alt?`<li>${esc(r.alt.note)}</li>`:''}</ul></div><div><h4>Sell plan</h4><ul>${r.so.map(s=>`<li>Sell ${esc(s.fraction||'part')} at ${px(s.price)}</li>`).join('')||'<li>—</li>'}</ul></div><div><h4>Safety exit</h4><p>${r.stop?'Weekly close under '+px(r.stop):'—'}</p></div></div></div></details>`;};
    H=`<section class="pagehead"><h1>The plan</h1><p>Own about 8 great names. Buy them in steps when the market panics, sell in steps when it gets greedy.</p></section>
<section class="card wide market"><h2>Market right now</h2><p class="lead"><b class="warn">Crypto: ${bwState}.</b> ${bw&&bw.state==='still_falling'?'No buy signals yet.':''} ${(rk.regime&&rk.regime.stock)?'Stocks: '+esc(rk.regime.stock.state.toLowerCase())+'.':''}</p>
<p>All crypto, including BTC and SOL, waits for a Gemini weekly Max Buy on a closed week. A daily Max Buy never starts a position.</p>
<details><summary>Why (the details)</summary><p>${esc(bwe.note||'')}</p><p class="muted">Checked ${esc(bw?bw.as_of:'')}</p></details></section>
<section class="card wide"><h2>Core and active-pick targets</h2><p class="muted">Targets for each Core and active-pick name are on the Sizing page.</p><a class="go" href="sizing.html">Open Sizing →</a></section>
<section class="card wide"><h2>Selling / trimming</h2><ul class="plain">${sells.map(s=>`<li>${s}</li>`).join('')}<li><b>${small.length} small positions</b>: clean up (${k(smallVal)})</li></ul></section>
<section class="card wide how"><h2>How we decide</h2><p class="lead">Only good long-term names, and only when they are on sale. When they sell off hard, a closed-week buy signal tells us to start buying. The further price falls below support, the bigger each buy. When they run up and the trim signal prints, we sell in steps. Every level is a guidepost until the exchange shows the order.</p>
<details open><summary>The house rules in plain English</summary>
<div class="how-rules">
<h3>What the book is</h3>
<p>The broker and exchange records define the book. We only log a fill when the API shows it. Something said in chat or shown in a screenshot is labeled “owner-stated,” not treated as a fill.</p>
<h3>What we buy</h3>
<p>Every holding should be undervalued, oversold, and underappreciated. A house score of 60 is the minimum for new money and for the Top 25. Names the house has rejected stay out of the Top 25. Names that no longer fit are exited in an orderly way, not dumped in a panic.</p>
<h3>When we start a buy</h3>
<p>All signals are guideposts, not automatic orders. Each entry call states which supporting signals line up (Opulence RSI, volume, the market backdrop) and which do not. A daily Max Buy never starts a position.</p>
<ul class="plain">
<li><b>Crypto, including BTC and SOL:</b> wait for a Gemini weekly Max Buy on a closed week.</li>
<li><b>Core stocks TSLA, SPCX, and AVGO:</b> may start or add on a closed-week weekly Buy.</li>
<li><b>Other established stocks:</b> a weekly Buy can be used only as a flagged discretionary call, with the reason stated.</li>
<li><b>Asymmetric / lottery sleeve:</b> once a name passes house review and holds its level, take a starter of about a quarter of the seat, then add the rest on the closed-week weekly signal. Every starter is still a discretionary call.</li>
</ul>
<h3>How big</h3>
<p>About 1% of the book at risk on a trade, and about 3-to-1 reward-to-risk to the first target — guideposts, weighed together, not hard caps. Roles (from the master plan): the core is ${CORE_LIST.join(', ')}, held through November 2028. Active picks (${((ROLES&&ROLES.board)||ROLE_DEFAULT.board).join(', ')}) are the active buys. Kept on purpose: ${((ROLES&&ROLES.kept)||ROLE_DEFAULT.kept).join(', ')}. Exiting: ${((ROLES&&ROLES.exit)||ROLE_DEFAULT.exit).join(', ')}, sold down by hand. Anything Adriano bought (${((ROLES&&ROLES.waiting_on_adriano)||ROLE_DEFAULT.waiting_on_adriano).join(', ')}) is decided by Pablo since Dec 18 (Adriano told him to do what he thinks is best); PONS is kept.</p>
<h3>How we sell and cut</h3>
<ul class="plain">
<li>Cut lines are judged on a weekly close, by hand. We do not leave resting stops for market makers to hunt.</li>
<li>Four hours is the lowest timeframe we use.</li>
<li>Trim lottery seats on the first big pop.</li>
<li>If the thesis breaks — the team leaves, a hack, a wind-down, a delisting, an insider dump — we exit immediately.</li>
<li>If a Max Buy add would sit below the cut line, we keep the cut and place the adds between the current price and the cut.</li>
</ul>
<h3>Options</h3>
<p>ALAB is never closed at a loss. Covered calls go only above basis. Cash-secured puts only on names we want to own.</p>
<h3>The Hyperliquid swing sleeve</h3>
<p>A $50k–$75k sleeve for swing trades: 0.5–1% of the book at risk per trade, 2–5× isolated leverage, hard cut lines, a −$5k daily and a −$12k weekly loss stop, and long-biased names.</p>
<h3>What is not a buy signal by itself</h3>
<p>A low-confidence fair value — a crypto proxy, a pre-profit name, or a value that is only an analyst target — is not a reason to buy on its own.</p>
<h3>Outside advisors</h3>
<p>James (InvestAnswers) first, then Tickersymbol You. Their calls still have to pass the house gates above.</p>
<h3>Orders</h3>
<p>Every level is <b>PLANNED, NOT PLACED</b> until the exchange shows the order.</p>
</div></details>
<details><summary>Ranking board (all ${Object.keys(board).length} names scored)</summary><p class="muted">House scores from the same ranking board used on Charts and Score a ticker. This is the overall score, not the separate Top 25 buy-now list.</p><table class="rk"><tr><th>Name</th><th>Score</th><th>Status</th><th>Owned</th></tr>${Object.values(board).sort((a,c)=>c.score-a.score).map(x=>`<tr><td>${esc(x.tk)}</td><td>${x.score}</td><td>${esc(x.action)}</td><td>${esc(x.held)}</td></tr>`).join('')}</table><p><a href="ranking.html">Full ranking page (archive)</a></p></details>
<details><summary>Glossary</summary><p><b>Role</b>: what a holding is in the plan: Core, Active pick, Kept, Exiting, Bought by Adriano, or Other. <b>House score</b>: the 0–100 Conviction score; 60 is the minimum for new money and the Top 25. <b>Buy signal / weekly Buy / weekly Max Buy</b>: a TradingView Gemini label on a closed candle; crypto starts need a weekly Max Buy. <b>Money Line</b>: the trend line; above it means up-trend. <b>RSI</b>: how stretched price is; low means oversold. <b>Safety exit / cut</b>: if a week closes below this, we sell, by hand. <b>PLANNED, NOT PLACED</b>: a level we intend, not a live order, until the broker or exchange shows it.</p></details></section>`;}
  if(PAGE==='returns'){
    const wk=ser.filter((s,i)=>i===ser.length-1||(new Date(s[0]+'T12:00').getDay()===0)).slice(-6);
    H=`<section class="pagehead"><h1>Returns</h1><p>Honest count since you handed it over on Aug 15, 2026.</p></section>
<section class="card wide" data-done><div class="three"><div><small>You put in</small><b data-done-in>${m(tr.net_contributed_usd)}</b></div><div><small data-done-worth-label>Worth now</small><b data-done-nav>${m(book)}</b></div><div><small>Result</small><b class="${since<0?'neg':'pos'}"><span data-done-pnl>${m(since,true)}</span><span data-done-pct> (${pc(pct)})</span></b></div></div>${spark(900,220)}
<p class="note">${peak?`Best point ${k(peak[1],true)} on ${md(peak[0])}. `:''}Week by week: ${wk.map(s=>md(s[0])+' '+k(s[1],true)).join(' → ')}.</p></section>
<section class="card wide"><h2>The 5× goal</h2><p class="lead">From ${m(g.start_value_usd)} (Nov 1) to ${k(g.target_value_usd)} by ${goalBy(g)}. Now ${(+g.multiple_now).toFixed(2)}×, ${k(Math.abs(g.vs_path_usd))} ${g.vs_path_usd<0?'behind':'ahead of'} pace. Needs about ${Math.round(g.required_monthly_pct)}% a month from here.</p></section>
<section class="card wide"><details><summary>Manager vs owner, and investment-only returns</summary><p>Time-weighted (manager skill, ignores when money came in): ${pc(tr.twr_pct)}. Money-weighted (what your dollars actually earned): ${pc(tr.mwr_period_pct)}.</p><ul>${(tr.twr_legs||[]).map(l=>`<li>${l.from} → ${l.to}: ${pc(l.return_pct)}</li>`).join('')}</ul></details>
<details><summary>By account</summary><table class="rk"><tr><th>Account</th><th>Worth</th><th>Money in</th></tr>${(tr.venues||[]).map(v=>`<tr><td>${esc(v.name)}</td><td>${k(v.value_usd)}</td><td>${k(v.net_usd)}</td></tr>`).join('')}</table></details>
<details><summary>What we still need (${(tr.data_needed||[]).length})</summary><ul>${(tr.data_needed||[]).map(x=>`<li>${esc(typeof x==='string'?x:(x.what||x.item||JSON.stringify(x)))}</li>`).join('')}</ul></details>
<p class="muted"><a href="returns-classic.html">Detailed returns (archive)</a></p></section>`;}
  if(PAGE==='ticker'){H=null;}
  const all={};Object.entries(cards).forEach(([t,c])=>all[t]=c.name||'');Object.values(board).forEach(x=>{if(!(x.tk in all))all[x.tk]=x.name||'';});
  const TK=Object.keys(all).sort();
  const go=t=>{const u=String(t||'').toUpperCase();if(all[u]||all[t]||board[u]||(typeof board==='object'&&board[t]))location.href='charts.html?t='+encodeURIComponent(u);else location.href='ticker.html?tk='+encodeURIComponent(u);};
  function bindSearch(){document.querySelectorAll('form.tks').forEach(f=>{
    const inp=f.querySelector('input'),sug=f.querySelector('ul.sug');if(!inp||!sug||f.dataset.bound)return;f.dataset.bound='1';
    const show=()=>{const q=inp.value.trim().toUpperCase();if(!q){sug.hidden=true;return;}
      const pre=TK.filter(t=>t.toUpperCase().startsWith(q)), inName=TK.filter(t=>!t.toUpperCase().startsWith(q)&&(all[t]||'').toUpperCase().includes(q));
      const hits=pre.concat(inName).slice(0,8);
      sug.innerHTML=(hits.length?hits.map(t=>`<li data-tk="${esc(t)}"><b>${esc(t)}</b><span>${esc(all[t])}${board[t]?' · score '+board[t].score:''}</span></li>`).join(''):'')+(pre[0]&&pre[0].toUpperCase()===q?'':`<li data-tk="${esc(q)}" class="any"><b>${esc(q)}</b><span>Score it live (any stock or crypto)</span></li>`);
      sug.hidden=false;};
    inp.addEventListener('input',show);inp.addEventListener('focus',()=>{if(inp.value)show();});
    sug.addEventListener('mousedown',e=>{const li=e.target.closest('li[data-tk]');if(li){e.preventDefault();go(li.dataset.tk);}});});}
  if(H!=null){$('main').innerHTML=H;bindSearch();bindSparks();}
  else if(window.BGReport)window.BGReport({b,rk,v2,cards,board,grp,book,norm,venOf,main:$('main'),bindSearch});
  else $('main').innerHTML='<section class="card wide">Report module did not load. Try Refresh.</section>';

}
function loadAll(){
  return Promise.all([get('book.json'),get('ranking.json'),get('v2data.json'),get('daily/nav-series.json'),get('plan-config.json')]).then(([b,rk,v2,nav,pcfg])=>{if(pcfg&&Array.isArray(pcfg.core_names)&&pcfg.core_names.length)ROLE_CORE=pcfg.core_names.map(x=>String(x).toUpperCase());
    if(pcfg&&Array.isArray(pcfg.core_names)&&pcfg.core_names.length)CORE_LIST=pcfg.core_names.map(x=>String(x).toUpperCase());ROLES=(pcfg&&pcfg.roles)||null;PLAIN=(pcfg&&pcfg.names)||{};
    cache={b,rk:rk||{board:[],seat_weights:{}},v2:v2||{cards:{},progress:[]},nav};
    paint(b,cache.rk,cache.v2,nav,null);
    return cache;
  });
}
function fetchLivePrices(b){
  const need=needed(b);
  return Promise.all([fetchCrypto(need.crypto).catch(()=>({})),fetchStocks(need.stocks).catch(()=>({}))]).then(([cryptoPx,stockPx])=>{
    // Keep maps separate so a Coinbase meme ticker cannot overwrite TSLA/ALAB/HOOD.
    return {px:{crypto:cryptoPx,stocks:stockPx},crypto:Object.keys(cryptoPx).length>0,stocks:Object.keys(stockPx).length>0,at:etNow()};
  }).catch(()=>({px:{crypto:{},stocks:{}},crypto:false,stocks:false,at:etNow()}));
}
function setBusy(on){
  ensureRfStyle();
  document.querySelectorAll('[data-refresh]').forEach(btn=>{
    btn.disabled=!!on;btn.classList.toggle('busy',!!on);
    if(on){if(!btn.dataset.label)btn.dataset.label=btn.textContent;btn.textContent='Refreshing…';}
    else{btn.textContent=btn.dataset.label||'Refresh';}
  });
}
function onRefresh(){
  /* Dec 15, 2026 (Pablo: every page must show the same numbers after a refresh): Refresh now reloads book.json, ranking, v2data, the plan
     and the NAV series, exactly like opening the page, and shows the book as published. It no longer reprices holdings from browser-side
     live quotes, which made Home / What I own / Returns show a different total than every other page. */
  if(busy)return;busy=true;setBusy(true);
  loadAll()
    .catch(()=>{
      if(cache&&cache.b)paint(cache.b,cache.rk,cache.v2,cache.nav,null);
      else if($('main'))$('main').innerHTML='<section class="card wide">Could not load the book. Try Refresh.</section>';
    })
    .finally(()=>{busy=false;setBusy(false);});
}
ensureRfStyle();
loadAll();
document.addEventListener('click',e=>{if(!e.target.closest('form.tks'))document.querySelectorAll('form.tks ul.sug').forEach(u=>u.hidden=true);});
document.addEventListener('click',e=>{const btn=e.target.closest('[data-refresh]');if(!btn)return;e.preventDefault();onRefresh();});
document.addEventListener('submit',e=>{const f=e.target.closest('form.tks');if(!f)return;e.preventDefault();const v=(f.q.value||'').trim().split(/\s/)[0];if(v){const u=v.toUpperCase();const board=((cache&&cache.rk)||{}).board||[];const cards=((cache&&cache.v2)||{}).cards||{};const known=(Array.isArray(board)?board.some(x=>x.tk===u):!!(board&&board[u]))||!!cards[u];location.href=(known?'charts.html?t=':'ticker.html?tk=')+encodeURIComponent(u);} });
})();
