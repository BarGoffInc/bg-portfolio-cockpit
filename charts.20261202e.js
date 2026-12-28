function plainSet(x){return String(x||'').replace('PAUSED · INFORMATION ONLY (waiting on Adriano)','PAUSED · INFORMATION ONLY (bought by Adriano; Pablo decides since Dec 18)');}
/* 2026-12-01b: Charts and Score a ticker share one overall rank — the ranking.json
   board order (house score, latest snapshot). Every name, including Gunning-for,
   shows that overall rank and score. The Top 25 'should make us money if we buy
   now' list stays a separate buy-now rank (buynow-rank.json) and is labeled as
   such; it only includes scores of 60+ and leaves house-rejected names out.
   Scores themselves are unchanged. (Pablo t1914u). */
/* 2026-12-01a: Dec 1 start rule (Pablo approved 11:56 AM ET, t1875u): crypto still
   waits for a closed-week weekly Max Buy; Core stocks TSLA, SPCX and AVGO can start
   and add on a closed-week weekly Buy or Max Buy; other established stocks: a weekly
   Buy is a discretionary candidate only (flagged, never automatic). Blank Core rungs
   read “Waiting for weekly Buy or Max Buy”. Confirmed TradingView weekly Buy / MAX BUY
   labels are drawn on those Core stock charts. Every level is a guidepost: confirm
   with Opulence RSI, volume, the Money Line and the market backdrop before placing it.
   2026-11-30c: Live API open orders drawn on every chart and labeled Open order
   (vs Planned, not placed). Candles are rebaked by the 3-hour refresh (Pablo t1858u). */
/* 2026-11-30b: Low-confidence fair value badge + no undervalued highlight on proxy FVs (Pablo t1843u). */
/* Charts page. 2026-11-30a: plan marks re-project on every chart repaint (series primitive updateAllViews) so they stay pinned to price x time on zoom, pan, price-axis rescale, resize and pinch; marks off the visible pane are hidden. (Pablo t1833u)
   2026-11-29e: Top 25 'should make us money if we buy now' rank badge next to every name + list at the top, from buynow-rank.json (buynow_rank.py; Pablo t1791u).
   2026-11-29d: Holding tier + fair value on every profile (values.json);
   strategy options roll out from strategies.json to Buy now, Holding, Gunning for, and Core.
   2026-11-29h: 1% book risk + 3:1 guideposts (Pablo t1806u/t1807u): pass/near/miss checks and a weighed house call per name.
  2026-11-29g: Owner holds (plans.json defer on a buy rung, e.g. MRVL until Dec 1 earnings) override 'Buy now' in the CTA, list tier and Top 25.
  2026-11-29f: Leveled comparison table (strategy-compare.json): every strategy sized to the same $ at risk, P&L at the same scenarios.
  2026-11-29c: Strategy options panel — CSP, long call, perp, hybrid — from strategies.json.
   2026-11-29b: Core group + Memes & other; armed levels labeled Resting;
   unpriced scale-outs show "Set after the API fill".
   2026-11-29a: blank Max Buy-gated buy rungs show "Waiting for weekly Max Buy";
   a cut on an unheld name is labeled a guardrail for after entry, not an exit;
   each name has a "Levels last reviewed" stamp from plans.json reviews.
   2026-11-25c: focus highlight in the picker + profile badge, driven by engine.json names[].focus (Pablo t1708u, grouping t1781u).
   2026-11-25b: plans.json hidden_tickers are left out of the picker (SUPER).
   2026-11-25a: Max Buy house recipe rows — rung 1 is drawn at the confirmed Max Buy close when there is one; the weekly-close adds have no price, so they are list rows only (no mark on the chart).
   Was 2026-11-24a: rung 1 of the Nov 24 Max-Buy lines has no price — it buys at the next open — so it sorts first and is left out of the average).
   Was 2026-11-23b. Per-name profile: score, CTA, blurb, chart,
   planned levels, position and P&L. Chart marks are the 2026-11-23a design
   (points on the price × time grid, no text over candles). plans.json is
   not written here. */
(function(){
const $=s=>document.querySelector(s);
const bust=u=>u+(u.includes('?')?'&':'?')+'_='+Date.now();
const get=u=>fetch(bust(u),{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null);
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const px=v=>v==null?'—':v>=1000?'$'+Math.round(v).toLocaleString('en-US'):v>=100?'$'+(+v).toFixed(v%1?2:0):v>=1?'$'+(+v).toFixed(2):'$'+String(+(+v).toPrecision(3));
const axisNum=v=>v==null?'':v>=1000?Math.round(v).toLocaleString('en-US'):v>=100?(+v).toFixed(v%1?2:0):v>=1?(+v).toFixed(2):String(+(+v).toPrecision(3));
const usd=v=>v==null?'':v>=1000?'$'+(v/1000).toFixed(v%1000?1:0).replace(/\.0$/,'')+'k':'$'+Math.round(v);
const ACTIVE=new Set(['planned','armed','partially filled']);
const CORE_STOCKS=new Set(['TSLA','SPCX','AVGO']);
function isCoreStock(t){return CORE_STOCKS.has(t);}
function isCryptoName(t){const x=(typeof tickers==='function'?tickers():[]).find(z=>z.t===t);if(x&&x.at)return x.at==='crypto';const b=typeof boardOf==='function'?boardOf(t):null;return !!(b&&(b.asset_type==='crypto'||b.cls==='crypto'));}
const C={buy:'#1e8a4c',rebuy:'#2f9e5b',add:'#0f6e6e',sell:'#e07b24',runner:'#b7791f',kill:'#c0392b',opt:'#2b6cb0',old:'#7c8b92'};
const GREENS=['#9edcb5','#3aa86a','#1e8a4c','#0b4f2c'];
const ORANGES=['#f3c89a','#e8a04a','#e07b24','#8f4a10'];
const REDS=['#f0a8a2','#e06a62','#c0392b','#7a1814'];
const bp=e=>e.price==null?Infinity:+e.price;
const KW={buy_rung:'Buy',rebuy_rung:'Re-buy',strength_add:'Add',sell_target:'Sell',runner:'Rest',kill_line:'Exit',option:'Option'};
const colorOf=e=>({buy_rung:C.buy,rebuy_rung:C.rebuy,strength_add:C.add,sell_target:C.sell,runner:C.runner,kill_line:C.kill,option:C.opt})[e.kind]||C.old;
const etDay=iso=>new Date(iso).toLocaleDateString('en-CA',{timeZone:'America/New_York'});
const utcDay=iso=>{const d=new Date(iso);return isNaN(d)?'':d.toISOString().slice(0,10);};
const short=iso=>new Date(iso).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric'});
const shortT=iso=>new Date(iso).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' ET';
function underlying(sym){const s=String(sym||'').trim().toUpperCase();const m=s.match(/^([A-Z.]+)\s+\d{6}[CP]\d{8}$/);
  if(m)return [m[1],'option'];if(s.endsWith('-PERP'))return [s.slice(0,-5),'perp'];return [s,''];}
function fid(f){return f.id||[f.ts,f.account,f.symbol,f.side,f.qty,f.price].join('|');}
function isPerp(e){const s=(e.set_label||'')+' '+(e.set||'')+' '+(e.unit_label||'');
  return /perp desk|hl isolated/i.test(s)||e.unit_label==='perp'||e.asset_type==='perp';}
function isHouse(e){return !isPerp(e);}
function showPerp(){return !!( $('#showperp') && $('#showperp').checked );}
function showOld(){return !!( $('#showold') && $('#showold').checked );}
function weeklyKill(e){return /weekly close/i.test((e.trigger||'')+' '+(e.notes||''));}
function needsBounce(e){return /rsi|divergence|wash|exhaust/i.test((e.trigger||'')+' '+(e.notes||''));}
function rung1Close(e){return e&&e.mb_close!=null&&e.recipe&&e.recipe.role==='rung1'?e.mb_close:null;}
function waitingMaxBuy(e){
  if(!e||(e.price!=null&&e.price!=='')||rung1Close(e)!=null)return false;
  if(!/buy_rung|rebuy_rung|option/.test(e.kind||''))return false;
  return !!(e.recipe||/max buy/i.test((e.trigger||'')+' '+(e.notes||'')+' '+(e.set_label||'')+' '+(e.cond_short||'')));}
function waitStartText(e){
  const t=(e&&e.ticker)||TK;
  if(isCoreStock(t)&&!(e&&e.recipe&&e.recipe.cls==='crypto'))return 'Waiting for weekly Buy or Max Buy';
  return 'Waiting for weekly Max Buy';}
function shopTitle(t){
  if(isCoreStock(t))return 'Closed-week Gemini weekly Buy in the last 4 weeks. Core stocks TSLA, SPCX and AVGO can start and add on a weekly Buy or Max Buy. Guidepost: still confirm with Opulence RSI, volume, the Money Line and the market backdrop.';
  if(isCryptoName(t))return 'Closed-week Gemini weekly Buy in the last 4 weeks. Crypto still waits for a weekly Max Buy to start a position.';
  return 'Closed-week Gemini weekly Buy in the last 4 weeks. Discretionary candidate only — flagged, never an automatic start.';}
function shopSuffix(t){
  if(isCoreStock(t))return ' (Core stock: weekly Buy or Max Buy can start)';
  if(isCryptoName(t))return ' (Max Buy still required to start)';
  return ' (discretionary candidate only, not automatic)';}
function isHeld(t){
  return positionsFor(t).some(p=>{
    const qty=Math.abs(+p.qty||0), mv=Math.abs(+p.mv||0);
    if(!qty)return false;
    if(/option/i.test(String(p.kind||p._kind||'')))return true;
    return mv>=50;
  });}
function reviewOf(t){return (P&&P.reviews&&P.reviews[t])||null;}
function reviewLabel(t){const r=reviewOf(t);return r&&(r.date_et||(r.at_et?r.at_et.replace(/\s+\d{1,2}:\d{2}\s+(AM|PM)\s+/,' '):''))||'';}
function setAfterFill(e){
  if(!e||(e.price!=null&&e.price!==''))return false;
  if(!/sell_target|runner/.test(e.kind||''))return false;
  return /set after the API fill/i.test((e.trigger||'')+' '+(e.notes||'')+' '+(e.size_note||'')+' '+(e.cond_short||''));}
function priceCell(e){
  if(e.price!=null&&e.price!==''){
    const extra=(e.price_hi!=null&&Math.abs(e.price_hi-e.price)>Math.max(0.005,Math.abs(e.price)*0.001))?'–'+px(e.price_hi):'';
    return {html:esc(px(e.price)+extra),wait:false};
  }
  const mb=rung1Close(e);
  if(mb!=null)return {html:esc(px(mb)),wait:false};
  if(waitingMaxBuy(e))return {html:waitStartText(e),wait:true};
  if(setAfterFill(e))return {html:'Set after the API fill',wait:true};
  if(e.cond_short)return {html:esc(e.cond_short),wait:false};
  return {html:'—',wait:false};}
function kindTitle(e,t,nm){
  if(e.kind==='kill_line'&&!isHeld(t))return 'Guardrail';
  return (nm&&nm[e.id])||KW[e.kind]||e.kind;}
function unitsOf(e){if(e.size_units!=null&&e.size_units!=='')return +e.size_units;
  if(e.size_usd&&e.price)return e.size_usd/e.price;return null;}
function sizeShort(e){
  const u=unitsOf(e);
  if(e.unit_label==='perp'||isPerp(e)){if(u)return (u>=10?Math.round(u):+u.toFixed(1))+' perp';if(e.size_usd)return usd(e.size_usd);}
  if((e.asset_type||'stock')==='stock'){if(u)return Math.round(u)+' sh';if(e.size_usd)return usd(e.size_usd);}
  if(u&&u>=0.05)return (u>=10?Math.round(u):+u.toFixed(u>=1?1:2))+' '+(e.unit_label||e.ticker||'');
  if(e.size_usd)return usd(e.size_usd);
  if(e.size_note)return e.size_note;return '';}
function sizeLong(e,t){
  const u=unitsOf(e);
  if(e.unit_label==='perp'||isPerp(e)){if(u){const n=u>=10?Math.round(u):+u.toFixed(1);return n+' '+t+' perp'+(n===1?'':'s');}if(e.size_usd)return usd(e.size_usd)+' of '+t+' perps';}
  if((e.asset_type||'stock')==='stock'){if(u){const n=Math.round(u);return n+' share'+(n===1?'':'s');}if(e.size_usd)return usd(e.size_usd)+' of '+t;}
  if(u&&u>=0.05){const n=u>=10?Math.round(u):+u.toFixed(u>=1?1:2);return n+' '+(e.unit_label||t);}
  if(e.size_usd)return usd(e.size_usd)+' of '+t;
  return '';}
function placedLabel(e){
  if(e._open_order||e._matched_oo)return 'Open order';
  if(e.status==='partially filled')return 'Partly filled';
  if(e.status==='filled')return 'Filled';
  if(e.status==='armed')return 'Resting';
  if(e.status==='superseded'||e.status==='cancelled'||e.status==='missed')return e.status[0].toUpperCase()+e.status.slice(1);
  return 'PLANNED, NOT PLACED';}
function placedClass(e){
  if(e._open_order||e._matched_oo)return 'armed open';
  const s=e.status||'';if(s==='partially filled')return 'partially';return s.split(' ')[0];}
function scaleColor(palette,i,n){
  if(n<=1)return palette[palette.length-1];
  const t=i/Math.max(1,n-1);
  const x=t*(palette.length-1);
  return palette[Math.round(x)];}

function names(list){
  const m={};const by=k=>list.filter(e=>k.includes(e.kind)&&!e.recipe&&!e.display_name);
  list.forEach(e=>{if(e.display_name)m[e.id]=e.display_name;});
  list.forEach(e=>{if(!m[e.id]&&e.recipe)m[e.id]=e.recipe.role==='add_repeat'?'Add 10% (repeats)':'Buy '+(e.recipe.step||1);});
  by(['buy_rung']).sort((a,b)=>bp(b)-bp(a)).forEach((e,i)=>m[e.id]='Buy '+(i+1));
  by(['rebuy_rung']).sort((a,b)=>b.price-a.price).forEach((e,i)=>m[e.id]='Re-buy '+(i+1));
  by(['sell_target']).sort((a,b)=>a.price-b.price).forEach((e,i)=>m[e.id]=by(['sell_target']).length>1?'Sell '+(i+1):'Sell');
  by(['runner']).sort((a,b)=>a.price-b.price).forEach((e,i)=>m[e.id]=by(['runner']).length>1?'Rest '+(i+1):'Rest');
  list.forEach(e=>{if(!m[e.id])m[e.id]=KW[e.kind]||e.kind;});return m;}

function extraBit(e){
  const n=e.notes||'';
  if(/Open clash/i.test(n))return 'This buy sits on an exit line — do not set it until that exit is cleared.';
  if(/Over seat weight|capitulation flush only/i.test(n))return 'Only buy this on a deep drop.';
  if(/set only after BTC weekly trend/i.test(n))return "Don't place this until Bitcoin's weekly trend turns up.";
  if(/Above the \$[\d,.]+ cost basis only|no loss close/i.test(n))return "Only sell above cost — don't close at a loss.";
  if(/Covered calls only with strikes above cost/i.test(n))return 'Covered calls only with strikes above cost.';
  return '';}
function rangePx(e){
  const a=px(e.price);
  if(e.price_hi!=null&&Math.abs(e.price_hi-e.price)>Math.max(0.005,Math.abs(e.price)*0.001))return a+' to '+px(e.price_hi);
  return a;}
function plainCta(e,t){
  const oo=e._open_order?e._oo:e._matched_oo;
  if(oo){
    const side=(oo.side||'buy').toLowerCase()==='sell'?'Sell':'Buy';
    const qty=oo.qty!=null?String(oo.qty)+' ':'';
    const mkt=oo.market||oo.t||t;
    const typ=oo.type||'Limit';
    const tif=oo.tif?String(oo.tif).toUpperCase():'GTC';
    return `${side} ${qty}${mkt} at ${px(+oo.price)}, ${typ} ${tif}, already resting on ${orderVenue(oo)}.`;
  }
  if(e.recipe&&e.trigger)return e.trigger;
  if(/^lines 2026-11-24/.test(e.source||'')&&e.trigger)return e.trigger;
  const sz=sizeLong(e,t);
  const p=rangePx(e);
  const n=e.notes||'';
  let s='';
  if(e.kind==='buy_rung'||e.kind==='rebuy_rung'){
    const verb=e.kind==='rebuy_rung'?'Buy back':'Buy';
    if(/pullback after a close above/i.test(n)||/close above \d/i.test((e.trigger||'')+' '+n))
      s=`${verb}${sz?' '+sz:''} if ${t} pulls back to ${p} after it first closes at the breakout.`;
    else
      s=`${verb}${sz?' '+sz:''} if ${t} drops to ${p}.`;
    if(needsBounce(e)) s+=' Wait for the bounce signal.';
  }else if(e.kind==='strength_add'){
    s=`Add${sz?' '+sz:''} if ${t} holds above ${p}.`;
  }else if(e.kind==='sell_target'){
    if(/tax-loss/i.test(n)) s=`Sell if ${t} reaches ${p}. Use this for the tax-loss sale, or sell by Dec 14.`;
    else if(/T1 if assigned|T2 if assigned/i.test(n)) s=`If the put is assigned, sell shares if ${t} reaches ${p}.`;
    else if(/Exit 1 \(gain on/i.test(n)) s=`Sell if ${t} reaches ${p}. That would be a gain on the roughly $1,300 cost.`;
    else s=`Sell${sz?' '+sz:''} if ${t} reaches ${p}.`;
  }else if(e.kind==='runner'){
    s=`Sell the rest if ${t} reaches ${p}.`;
  }else if(e.kind==='kill_line'){
    const coreNow=['TSLA','BTC','SOL','SPCX','AVGO','TAO','HYPE'].includes(t);
    const trig=String(e.trigger||'')+' '+String(e.set_label||'')+' '+n;
    if(coreNow && /last-resort|never sold on a kill line/i.test(trig))
      s='Last resort only, not a kill-line sale. Only if a week closes below '+p+', more than 80% under what we paid.';
    else if(coreNow && /buy-side|add gate|not a stop|not a sell/i.test(trig))
      s=p+' is a buy-side level, not a sell. Core is not sold on a kill line.';
    else if(coreNow && /perp/i.test(trig))
      s='Watch line for the Hyperliquid perp only, at '+p+'. Mental level, acted on by hand. Not a sale of the core hold.';
    else if(coreNow && /watch on the core/i.test(trig))
      s='If a week closes below '+p+', that is a watch on the core hold, not a sale.';
    else if(coreNow)
      s='Core hold. '+p+' is not a kill-line sale.';
    else if(!isHeld(t))
      s=`Guardrail for after entry — not an exit on something you hold. If ${t} is bought and a week then closes below ${p}, the plan is void and the seat is sold.`;
    else if(/cuts half|E\*TRADE 200/i.test(n)) s=`If the week closes under ${p}, sell half of the E*TRADE shares.`;
    else if(/Robinhood/i.test(n)) s=`If ${t} falls under ${p}, sell the Robinhood shares.`;
    else if(/buy the put back/i.test(n)) s=`If the week closes under ${p}, buy the put back to close it.`;
    else if(/sell all/i.test(n)) s=`If the week closes under ${p}, sell the whole position.`;
    else if(weeklyKill(e)) s=`Exit if the week closes below ${p}.`;
    else s=`Exit if the price falls to ${p}.`;
  }else if(e.kind==='option'){
    if(/Buy to close the short Dec 18 \$360 call/i.test(n))
      s='Buy back the December 18 $360 call if you can get it at $0.30 or less.';
    else if(/Short .*put/i.test(n))
      s=`This is the short put at ${p}. If it is assigned, that is how we enter.`;
    else s=`Option at ${p}.`;
  }else s='';
  const x=extraBit(e);
  if(x && (s.match(/\./g)||[]).length<2) s=(s?s+' ':'')+x;
  return s.trim();}
function endOf(e){const h=e.status_history||[];const last=h[h.length-1];return last&&!ACTIVE.has(last.status)&&last.status!=='filled'?last.at:null;}

function collapse(list){
  const byKey={};
  list.forEach(e=>{
    if(e.price==null)return;
    const key=e.kind+'@'+Number(e.price).toPrecision(8);
    if(!byKey[key]) byKey[key]=e;
    else{
      const cur=byKey[key];
      const prefer=/HOLDING STOP|existing position|cuts half|Robinhood/i.test(e.notes||'');
      const pick=prefer?e:cur;
      const ids=(cur._ids||[cur.id]).concat(e.id);
      byKey[key]=Object.assign({},pick,{_ids:ids,_group:(cur._group||[cur]).concat(e)});
    }
  });
  return Object.values(byKey).concat(list.filter(e=>e.price==null));}

function liveEntries(ents,last,includePerp){
  const lc=last?last.close:null;
  return ents.filter(e=>{
    if(!ACTIVE.has(e.status))return false;
    if(e.chart===false)return false;
    if(isPerp(e)&&!includePerp&&!e._open_order&&!e._always_show)return false;
    if(e.kind==='option'&&lc&&e.price!=null&&Math.abs(e.price/lc-1)>0.6)return false;
    return true;
  });}

function delayedStart(e){
  const n=(e.notes||'')+' '+(e.trigger||'');
  if(/Relevel on Jan 15|Re-entry R\d|Re-entry ladder kill/i.test(n))return '2027-01-15';
  return null;}

function groupPlans(ents,last,assetType,opts){
  const includePerp=opts&&opts.perp;
  const live=collapse(liveEntries(ents,last,includePerp));
  const buckets={};
  live.forEach(e=>{
    const delay=delayedStart(e);
    const key=(e.set||e.set_label||'plan')+'|'+(delay||'now');
    (buckets[key]=buckets[key]||{key,set:e.set,set_label:e.set_label,perp:isPerp(e),startHint:delay,items:[]}).items.push(e);
  });
  return Object.values(buckets).map(b=>{
    const items=b.items;
    const start=b.startHint||minDay(items,assetType);
    const buys=items.filter(e=>e.kind==='buy_rung'||e.kind==='rebuy_rung').sort((a,c)=>bp(c)-bp(a));
    const sells=items.filter(e=>e.kind==='sell_target'||e.kind==='runner').sort((a,c)=>a.price-c.price);
    const stops=items.filter(e=>e.kind==='kill_line').sort((a,c)=>c.price-a.price);
    const other=items.filter(e=>!['buy_rung','rebuy_rung','sell_target','runner','kill_line'].includes(e.kind));
    // weighted average buy for R:R
    let tw=0,tp=0;
    buys.forEach(e=>{if(e.price==null)return;const w=e.size_usd||(unitsOf(e)&&e.price?Math.abs(unitsOf(e)*e.price):1);tw+=w;tp+=e.price*w;});
    const avg=tw?tp/tw:null;
    const firstT=sells[0];
    const hard=stops[stops.length-1]||stops[0];
    let rr=null;
    if(avg&&firstT&&hard&&avg>hard.price){const risk=avg-hard.price;if(risk>0)rr=(firstT.price-avg)/risk;}
    return {id:b.key,set_label:b.set_label,perp:b.perp,old:false,start,buys,sells,stops,other,items,avg,firstT,hard,rr};
  });}

function minDay(items,at){
  const ds=items.map(e=>dayFor(e.created_at,at)).filter(Boolean).sort();
  return ds[0]||null;}

function addDays(ymd,n){
  const d=new Date(ymd+'T00:00:00Z');
  d.setUTCDate(d.getUTCDate()+n);
  return d.toISOString().slice(0,10);}

function colorFor(e,g){
  if(e.kind==='buy_rung'||e.kind==='rebuy_rung'){
    const arr=g.buys;return scaleColor(GREENS,arr.indexOf(e),arr.length);}
  if(e.kind==='sell_target'||e.kind==='runner'){
    const arr=g.sells;const i=arr.indexOf(e);
    return scaleColor(ORANGES,i<0?0:i,arr.length);}
  if(e.kind==='kill_line'){
    const arr=g.stops;
    if(arr.length<=1)return REDS[REDS.length-1];
    return scaleColor(REDS,arr.indexOf(e),arr.length);}
  if(e.kind==='option')return C.opt;
  if(e.kind==='strength_add')return C.add;
  return colorOf(e);}

function placeGroup(g,assetType){
  /* Fork on the price × time grid: down-path (buys then harder stops)
     goes later as it gets deeper; up-path (first target then runner)
     goes later as targets get further away. Explicit dates win.
     Live marks start just after the last candle so they don't sit on the price action. */
  const span=TF==='W'?4:16;
  const tick=TF==='W'?1:5;
  const lastI=Math.max(0,bars.length-1);
  let startL=logicalOf(g.start,assetType);
  if(!g.old && startL<=lastI) startL=lastI+1;
  const spaced=(n,from,to)=>{
    if(n<=0)return [];
    if(n===1)return [from];
    return Array.from({length:n},(_,i)=>from+(to-from)*i/(n-1));
  };
  const marks=[];
  const buyOff=spaced(g.buys.length,0,span*0.7);
  g.buys.forEach((e,i)=>{const L=startL+buyOff[i];marks.push(markOf(e,g,L,L+tick));});
  const stopFrom=g.buys.length?span*0.7:0;
  const stopOff=spaced(g.stops.length,stopFrom,span);
  g.stops.forEach((e,i)=>{const L=startL+stopOff[i];marks.push(markOf(e,g,L,L+tick));});
  const sellOff=spaced(g.sells.length,0,span);
  g.sells.forEach((e,i)=>{const L=startL+sellOff[i];marks.push(markOf(e,g,L,L+tick));});
  g.other.forEach((e,i)=>{const L=startL+i;marks.push(markOf(e,g,L,L+tick));});
  return marks;}

function markOf(e,g,L0,L1){
  return {id:e.id,ids:e._ids||[e.id],e,g,price:e.price!=null?e.price:(e.mb_close!=null&&e.recipe&&e.recipe.role==='rung1'?e.mb_close:null),L0,L1,color:colorFor(e,g),faint:g.perp,old:g.old};}

function oldGroups(ents,assetType){
  const old=ents.filter(e=>!ACTIVE.has(e.status)&&e.status!=='filled'&&e.price!=null&&e.chart!==false);
  const buckets={};
  old.forEach(e=>{
    const key=e.set||e.set_label||e.id;
    (buckets[key]=buckets[key]||[]).push(e);
  });
  return Object.values(buckets).map((items,i)=>{
    const collapsed=collapse(items);
    const buys=collapsed.filter(e=>e.kind==='buy_rung'||e.kind==='rebuy_rung').sort((a,c)=>c.price-a.price);
    const sells=collapsed.filter(e=>e.kind==='sell_target'||e.kind==='runner').sort((a,c)=>a.price-c.price);
    const stops=collapsed.filter(e=>e.kind==='kill_line').sort((a,c)=>c.price-a.price);
    const other=collapsed.filter(e=>!['buy_rung','rebuy_rung','sell_target','runner','kill_line'].includes(e.kind));
    const start=minDay(items,assetType);
    return {id:'old-'+i,set_label:items[0].set_label,perp:isPerp(items[0]),old:true,start,buys,sells,stops,other,items:collapsed,avg:null,firstT:null,hard:null,rr:null};
  });}

let BN=null,P=null,B=null,R=null,HIST=null,ENG=null,PN=null,ST=null,SC=null,VAL=null,GEM=null,chart=null,series=null,TK=null,TF='D',bars=[],AT='stock';
let marks=[],rangeFn=null,ro=null,hoverId=null;
const qs=new URLSearchParams(location.search);

function tickers(){const m={};const HID=new Set((P&&P.hidden_tickers)||[]);
  ((P&&P.entries)||[]).forEach(e=>{const t=e.ticker;if(HID.has(t))return;m[t]=m[t]||{t,last:'',house:0,perp:0,at:e.asset_type};
    if(e.created_at>m[t].last)m[t].last=e.created_at;
    if(ACTIVE.has(e.status)){if(isPerp(e))m[t].perp++;else m[t].house++;}});
  ((P&&P.events)||[]).forEach(v=>{if(m[v.ticker]&&v.at>m[v.ticker].last)m[v.ticker].last=v.at;});
  return Object.values(m).sort((a,b)=>b.last.localeCompare(a.last)||a.t.localeCompare(b.t));}

const TIER_RANK={core:0,held:1,buy:2,gun:3,plain:4,exit:5,muted:6};
const TIER_HEAD={buy:'Buy now',held:'Holding',gun:'Waiting for a buy signal',core:'Core',plain:'Memes & other',exit:'Exiting',muted:'Dropped'};
function deferOf(t){const e=((P&&P.entries)||[]).find(e=>e.ticker===t&&ACTIVE.has(e.status)&&e.defer&&e.defer.state==='on_hold');return e?Object.assign({id:e.id,price:e.price},e.defer):null;}
function focusOf(t){const f=focusOf0(t);const d=deferOf(t);
  if(d&&f&&f.tier==='buy')return Object.assign({},f,{tier:'gun',label:'On hold',why:d.short||d.reason||''});
  return f;}
function focusOf0(t){
  const idx=(ENG&&ENG.focus)||{};
  if(idx[t])return idx[t];
  if(t==='SPX'&&idx.SPX6900)return idx.SPX6900;
  const n=engineOf(t)||(t==='SPX'?engineOf('SPX6900'):null);
  return (n&&n.focus)||{tier:'plain',label:''};}
function focusBadge(f){
  if(!f)return '';
  const bits=[];
  if(f.label&&f.tier!=='plain'&&f.tier!=='muted')
    bits.push(`<span class="fbadge f-${f.tier}" title="${esc(f.why||'')}">${esc(f.label)}</span>`);
  if(f.tier==='buy'&&(f.verdict==='core'||f.verdict==='hold'))
    bits.push(`<span class="fbadge f-core" title="Core name">Core</span>`);
  return bits.join('');}
function bnOf(t){if(!BN)return null;return (BN.top||[]).find(x=>x.t===t)||(BN.rest||[]).find(x=>x.t===t)||null;}
function overallBadge(t){const k=rankOf(t);if(!k)return '';
  const sc=k.row.score;
  const tip=`Score ${sc}/100 · overall rank #${k.rank} of ${k.n} on the board, by house score (ranking.json). This is not the Top 25 buy-now rank.`;
  return `<span class="bnr bnr-none bnr-all" title="${esc(tip)}">#${k.rank}/${k.n} · ${sc}</span>`;}
function bnBadge(t,big){const r=bnOf(t);
  if(!BN)return overallBadge(t);
  const k=rankOf(t), all=overallBadge(t);
  if(!r||!r.rank){if(!k)return big?`<span class="bnr bnr-none" title="Not in the Top 25 buy-now ranking">—</span>`:'';
    const sc=k.row.score, low=sc<60, why=(r&&r.top_block)?r.top_block:(low?'below the 60 gate':'not in the Top 25');
    const tip=`Score ${sc}/100 · overall rank #${k.rank} of ${k.n} (board, by score) · not in the Top 25 buy-now list${r&&r.top_block?': '+r.top_block:''}.`;
    return all+(low?`<span class="bnr-gate" title="${esc(tip)}">below 60 gate, not in Top 25</span>`:(big?`<span class="bnr-gate" title="${esc(tip)}">not in Top 25: ${esc(why)}</span>`:''));}
  const wait=isCoreStock(t)?'waiting for weekly Buy or Max Buy':'waiting for weekly Max Buy';
  const tip=`Top 25 buy-now rank #${r.rank} of ${BN.top_n} (should make us money if we buy now; not the overall board rank): ${r.status==='buy'?(isCoreStock(t)?'confirmed weekly Buy or Max Buy (buy now)':'confirmed weekly Max Buy (buy now)'):r.status==='hold'?(r.status_label||'Max Buy valid, on hold'):wait}. ${r.reason||''}`;
  return `<span class="bnr bnr-${r.status}" title="${esc(tip)}">Buy-now #${r.rank}</span>`+all;}
function paintTop25(){const el=$('#top25');if(!el)return;
  if(!BN||!(BN.top||[]).length){el.hidden=true;return;}
  el.hidden=false;
  const rows=BN.top.map(r=>{
    const info=fvConfOf(fairOf(r.t));
    const reason=r.reason||'';
    const fvRe=/(\d+%\s+(?:under|over)\s+fair value(?:\s+\(low conf\.\))?)/ig;
    let shown='', last=0, m;
    while((m=fvRe.exec(reason))){
      shown+=esc(reason.slice(last,m.index));
      const low=info.low, under=/under/i.test(m[1]);
      const cls=low?'t25-fvphrase t25-fvphrase-low':(under?'t25-fvphrase t25-fvphrase-under':'t25-fvphrase');
      shown+=`<span class="${cls}">${esc(m[1])}</span>`;
      last=m.index+m[1].length;
    }
    shown+=esc(reason.slice(last));
    const badge=info.low&&/fair value/i.test(reason)?`<span class="fv-conf-badge t25-fvbadge" title="${esc(info.why)}">Low-confidence fair value</span>`:'';
    const k=rankOf(r.t), ov=k?`overall #${k.rank}/${k.n} · ${k.row.score}`:'';
    return `<li class="t25-${r.status}${r.t===TK?' on':''}${info.low?' t25-fvlow':''}"><button type="button" data-tk="${esc(r.t)}"><span class="t25r"><small>Buy-now</small>#${r.rank}</span><b class="t25t">${esc(r.t)}</b><span class="t25s ${r.status}">${r.status==='buy'?(isCoreStock(r.t)?'Buy now · Buy or Max Buy':'Buy now · Max Buy'):r.status==='hold'?'On hold · Max Buy valid':(isCoreStock(r.t)?'Waiting for weekly Buy or Max Buy':'Waiting for weekly Max Buy')}</span><span class="t25y">${ov?`<span class="t25o">${esc(ov)}</span> `:''}${shown}${badge}${(window.FV3&&r.fair_value!=null)?`<br><span class="t25fv3" style="font-size:12px;color:#33464f">${esc(FV3.short(r.fair_value,r.fv2028,r.fv2029,r.t==='SKHY'?'KRW':'USD'))}</span>`:''}</span></button></li>`;
  }).join('');
  const f=(BN.formula||[]).map(x=>`<li>${esc(x)}</li>`).join('');
  el.innerHTML=`<details class="t25" ${(el.dataset.open||(window.innerWidth<760?'0':'1'))==='0'?'':'open'}><summary><h2>Top ${BN.top.length<BN.top_n?BN.top.length+' (of 25 slots)':'25'}: should make us money if we buy now</h2><span class="muted">Built ${esc(BN.as_of_et||'')} · ${BN.top.filter(r=>r.status==='buy').length} buy now, the rest waiting</span></summary>
   <p class="t25warn">This is the buy-now ranking, not the overall board rank by house score (that number is on every row as “overall #x/y · score”). A green “Buy now” row has a confirmed closed-week weekly Max Buy (or, for Core stocks TSLA, SPCX and AVGO, a confirmed weekly Buy). Crypto still needs a weekly Max Buy to start. Other stocks: a weekly Buy is a discretionary candidate only, never automatic. Only names scoring 60+ appear here; house-rejected names are left out entirely. A rank is not a buy signal. Every level is a guidepost: confirm with Opulence RSI, volume, the Money Line and the market backdrop. Nothing here places trades.</p>
   <ol class="t25l">${rows}</ol>
   <p class="t25acct"><a href="scorecard.html">Scorecard — did these ranks actually make money?</a> We save each week’s list, scores and fair values, then measure the results later. Windows that have not matured yet say so; numbers are never invented.</p>
   <details class="t25how"><summary>How this is ranked</summary><ul>${f}</ul><p class="muted">Exiting and Dropped names are left out. House-rejected names and scores under 60 are not in this Top 25. Overall rank comes from ranking.json (house score). Buy-now points and flags are in buynow-rank.json.</p></details></details>`;}
function paintPicker(){const list=tickers().map(x=>Object.assign(x,{f:focusOf(x.t)}));
  list.sort((a,b)=>(TIER_RANK[a.f.tier]??4)-(TIER_RANK[b.f.tier]??4));
  let prev=null;
  const present=new Set(list.map(x=>x.f.tier||'plain'));
  const emptyHead=['core','held','buy','gun'].filter(k=>!present.has(k)).map(k=>`<span class="tkgrp empty g-${k}" data-empty="${k}">${TIER_HEAD[k]}<small>none right now</small></span>`);
  const placeEmpty=tier=>emptyHead.filter(h=>TIER_RANK[h.match(/data-empty="(\w+)"/)[1]]<TIER_RANK[tier]&&!placeEmpty.done.has(h));
  placeEmpty.done=new Set();
  $('#tkpick').innerHTML=list.map(x=>{
    const tier=x.f.tier||'plain';let head='';if(tier!==prev){const pre=placeEmpty(tier);pre.forEach(h=>placeEmpty.done.add(h));head=pre.join('')+`<span class="tkgrp g-${tier}">${TIER_HEAD[tier]||''}</span>`;}prev=tier;
    const n=showPerp()?(x.house+x.perp):x.house;
    const sm=n?`<small>${n}</small>`:(x.perp?`<small class="perp">perp</small>`:'');
    const _ws=((boardOf(x.t)||{}).weekly_signals)||{};
    const tag=(tier==='buy'?'<em class="ftag">Buy now</em>':tier==='exit'?'<em class="ftag">Exit</em>':'')+(_ws.start_shopping?`<em class="ftag ftag-shop" title="${esc(shopTitle(x.t))}">Start shopping - weekly Buy</em>`:'');
    return head+`<button data-tk="${esc(x.t)}" class="tk-${tier}${x.t===TK?' on':''}" title="${esc(x.f.why||x.f.label||'')}">${bnBadge(x.t)}${esc(x.t)}${tag}${sm}</button>`;
  }).join('');
  paintTop25();}

function toWeekly(d){const out=[];let cur=null;
  d.forEach(b=>{const dt=new Date(b.time+'T00:00:00Z');const wd=(dt.getUTCDay()+6)%7;dt.setUTCDate(dt.getUTCDate()-wd);const wk=dt.toISOString().slice(0,10);
    if(!cur||cur.time!==wk){cur={time:wk,open:b.open,high:b.high,low:b.low,close:b.close};out.push(cur);}
    else{cur.high=Math.max(cur.high,b.high);cur.low=Math.min(cur.low,b.low);cur.close=b.close;}});return out;}
function snap(day){if(!bars.length)return null;let lo=0,hi=bars.length-1;if(day<=bars[0].time)return bars[0].time;if(day>=bars[hi].time)return bars[hi].time;
  while(lo<hi){const mid=(lo+hi+1)>>1;if(bars[mid].time<=day)lo=mid;else hi=mid-1;}return bars[lo].time;}
function dayFor(iso,at){return at==='crypto'?utcDay(iso):etDay(iso);}

function logicalOf(dateStr,at){
  if(!bars.length)return 0;
  const last=bars[bars.length-1].time;
  if(dateStr<=last){
    const s=snap(dateStr);
    const i=bars.findIndex(b=>b.time===s);
    return i<0?0:i;
  }
  const days=(Date.parse(dateStr+'T00:00:00Z')-Date.parse(last+'T00:00:00Z'))/86400000;
  const future=TF==='W'?days/7:(at==='crypto'?days:days*5/7);
  return (bars.length-1)+Math.max(0,future);}

async function loadCandles(t,at){
  const baked=await get('candles/'+encodeURIComponent(t)+'.json');let rows={};let src=baked?baked.source:'';
  (baked&&baked.bars||[]).forEach(r=>rows[r[0]]={time:r[0],open:r[1],high:r[2],low:r[3],close:r[4]});
  if(at==='crypto'){try{const r=await fetch('https://api.exchange.coinbase.com/products/'+(({LIT:'LIGHTER',JUP:'JUPITER'})[t]||t)+'-USD/candles?granularity=86400') /* Dec 17: LIT/JUP Coinbase tickers are old delisted tokens */;
      if(r.ok){const j=await r.json();j.forEach(c=>{const d=new Date(c[0]*1000).toISOString().slice(0,10);rows[d]={time:d,open:c[3],high:c[2],low:c[1],close:c[4]};});src='Coinbase '+t+'-USD daily (live)';}}catch(e){}}
  return {bars:Object.values(rows).sort((a,b)=>a.time.localeCompare(b.time)),src,baked:baked&&baked.baked_at};}

function clearChart(){
  stopLayoutLoop();lastSig="";
  if(rangeFn&&chart){try{chart.timeScale().unsubscribeVisibleLogicalRangeChange(rangeFn);}catch(err){}}
  rangeFn=null;
  if(ro){try{ro.disconnect();}catch(err){}} ro=null;
  ['chplot','chaxis'].forEach(id=>{const n=document.getElementById(id);if(n)n.remove();});
  if(chart){chart.remove();chart=null;}series=null;marks=[];
}

function paneBox(){
  const el=$('#chart');
  const w=el.clientWidth,h=el.clientHeight;
  let psW=56,tsH=26;
  try{const pw=chart.priceScale('right').width();if(pw&&pw>12)psW=pw;}catch(err){}
  try{
    const root=chart.chartElement();
    const table=root&&root.querySelector('table');
    if(table&&table.rows&&table.rows.length>=2){
      const rh=table.rows[1].getBoundingClientRect().height;
      if(rh>8&&rh<80)tsH=rh;
      if(table.rows[0].cells.length>=2){
        const cw=table.rows[0].cells[1].getBoundingClientRect().width;
        if(cw>20&&cw<160)psW=cw;
      }
    }
  }catch(err){}
  return {w,h,psW,tsH,pw:w-psW,ph:h-tsH};}

function ensureLayers(){
  const el=$('#chart');
  let plot=$('#chplot'),axis=$('#chaxis');
  if(!plot){plot=document.createElement('div');plot.id='chplot';plot.innerHTML='<svg xmlns="http://www.w3.org/2000/svg"></svg>';el.appendChild(plot);}
  if(!axis){axis=document.createElement('div');axis.id='chaxis';el.appendChild(axis);}
  const p=paneBox();
  plot.style.cssText=`position:absolute;top:0;left:0;width:${p.pw}px;height:${p.ph}px;overflow:hidden;pointer-events:none;z-index:2;`;
  axis.style.cssText=`position:absolute;top:0;left:${p.pw}px;width:${p.psW}px;height:${p.ph}px;overflow:hidden;pointer-events:none;z-index:3;`;
  const svg=plot.querySelector('svg');
  svg.setAttribute('width',p.pw);svg.setAttribute('height',p.ph);
  svg.setAttribute('viewBox',`0 0 ${p.pw} ${p.ph}`);
  return {plot,axis,svg,p};}

let lastSig='',rafId=0,loopOn=false,layoutTicks=0;
function xOfLogical(L){
  const lastI=Math.max(0,bars.length-1);
  const ts=chart.timeScale();
  const x=ts.logicalToCoordinate(L);
  if(x!=null && !(x<=0 && L>lastI)) return x;
  const xa=ts.logicalToCoordinate(lastI), xb=ts.logicalToCoordinate(Math.max(0,lastI-10));
  if(xa==null||xb==null||lastI===0) return (x!=null&&x>0)?x:null;
  return xa+(L-lastI)*((xa-xb)/Math.max(1,lastI-Math.max(0,lastI-10)));
}
function kickLayout(){lastSig='';}
function startLayoutLoop(){
  if(loopOn)return;
  loopOn=true;
  const tick=()=>{
    if(!loopOn||!chart||!series){loopOn=false;rafId=0;return;}
    try{layoutMarks();}catch(err){}
    layoutTicks++;
    rafId=requestAnimationFrame(tick);
  };
  rafId=requestAnimationFrame(tick);
}
function stopLayoutLoop(){
  loopOn=false;
  if(rafId){cancelAnimationFrame(rafId);rafId=0;}
}
function layoutMarks(){
  if(!chart||!series)return;
  const p0=paneBox();
  const sig=[p0.pw,p0.ph,hoverId].concat(marks.map(m=>{const y=m.price==null?null:series.priceToCoordinate(m.price);const x=xOfLogical(m.L0);return (y==null?'n':(+y).toFixed(1))+','+(x==null?'n':(+x).toFixed(1));})).join('|');
  if(sig===lastSig&&document.getElementById('chplot')&&document.getElementById('chaxis'))return;
  lastSig=sig;
  const {axis,svg,p}=ensureLayers();
  const xOf=xOfLogical;
  const yOf=pr=>series.priceToCoordinate(pr);
  const parts=[];
  marks.forEach(m=>{
    const y=yOf(m.price);const x0=xOf(m.L0);const x1=xOf(m.L1);
    // Dec 26, 2026: a level with no price yet (Max Buy recipe rungs stay blank until the weekly Max Buy prints) has nothing to draw.
    // priceToCoordinate(null) lands on $0, so on the weekly view those blank buy rungs showed as green dots at $0 (MU).
    if(m.price==null||!isFinite(+m.price)||y==null||y<-8||y>p.ph+8){m._x=null;m._y=null;return;}
    if((x0==null||x0<-8)&&(x1==null||x1<-8)){m._x=null;m._y=null;return;}
    if((x0==null||x0>p.pw+8)&&(x1==null||x1>p.pw+8)){m._x=null;m._y=null;return;}
    const xa=(x0==null||x0<-8)?x1:x0, xb=(x1==null||x1>p.pw+8||x1==null)?x0:x1;
    if(xa==null||xa<-8||xa>p.pw+8){m._x=null;m._y=null;return;}
    m._x=xa;m._y=y;
    const cls=['mark',m.faint?'faint':'',m.old?'old':'',hoverId===m.id?'on':''].filter(Boolean).join(' ');
    const xEnd=Math.max(xa+10,xb);
    parts.push(`<g class="${cls}" data-id="${esc(m.id)}">
      <line class="tick" x1="${xa.toFixed(1)}" y1="${y.toFixed(1)}" x2="${xEnd.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${esc(m.color)}" stroke-width="${m.old?1:2}" stroke-linecap="round" ${m.old?'stroke-dasharray="3 3"':m.faint?'stroke-dasharray="5 3"':''}/>
      <circle class="pt" cx="${xa.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="${esc(m.color)}" stroke="#fff" stroke-width="1.4"/>
      <circle class="hit" cx="${xa.toFixed(1)}" cy="${y.toFixed(1)}" r="10"/>
    </g>`);
  });
  svg.innerHTML=parts.join('');
  svg.querySelectorAll('.mark').forEach(g=>{
    const id=g.getAttribute('data-id');
    g.addEventListener('pointerenter',()=>setHover(id));
    g.addEventListener('pointerleave',()=>setHover(null));
  });
  // bare price tags on the right axis only — never over the candles
  const tags=marks.filter(m=>!m.old&&m._y!=null).map(m=>({m,y:m._y})).sort((a,b)=>a.y-b.y);
  const gap=13;
  for(let i=1;i<tags.length;i++){if(tags[i].y<tags[i-1].y+gap)tags[i].y=tags[i-1].y+gap;}
  if(tags.length&&tags[tags.length-1].y>p.ph-8){
    const over=tags[tags.length-1].y-(p.ph-8);
    tags.forEach(t=>t.y-=over);
  }
  if(tags.length&&tags[0].y<8){
    const need=8-tags[0].y;tags.forEach(t=>t.y+=need);
    if(tags[tags.length-1].y>p.ph-8){
      const span=(p.ph-16)/Math.max(1,tags.length-1);
      tags.forEach((t,i)=>t.y=8+i*span);
    }
  }
  axis.innerHTML=tags.map(t=>`<span data-id="${esc(t.m.id)}" class="${hoverId===t.m.id?'on':''}" style="top:${t.y.toFixed(1)}px;border-left-color:${esc(t.m.color)}">${esc(axisNum(t.m.price))}</span>`).join('');
}

function hoverText(id){
  const m=marks.find(x=>x.id===id||(x.ids||[]).includes(id));
  if(!m)return '';
  const e=m.e,t=TK;
  const nm=names(m.g.items);
  const label=kindTitle(e,t,nm);
  const sz=sizeShort(e);
  const delayed=delayedStart(e)||(m.g.start&&m.g.start>'2026-11-23'?m.g.start:null);
  const when=delayed?`Expected from ${short(delayed+'T12:00:00-05:00')}.`:'';
  const shown=e.price!=null?px(e.price):(rung1Close(e)!=null?px(rung1Close(e)):(waitingMaxBuy(e)?waitStartText(e):(setAfterFill(e)?'Set after the API fill':px(e.mb_close))));
  return `<b>${esc(label)}</b> · ${esc(shown)}${sz?' · '+esc(sz):''}${m.g.perp?' · Perp Desk':''} <span class="pill ${placedClass(e)}">${esc(placedLabel(e))}</span><div>${esc(plainCta(e,t))}${when?' '+esc(when):''}</div>`;}

function setHover(id){
  hoverId=id;
  const box=$('#chhover');
  if(box) box.innerHTML=id?hoverText(id):'<span class="muted">Hover a mark or a row in the list to see what that level is for.</span>';
  document.querySelectorAll('#chplot .mark').forEach(g=>g.classList.toggle('on',g.getAttribute('data-id')===id));
  document.querySelectorAll('#chaxis span').forEach(s=>s.classList.toggle('on',s.getAttribute('data-id')===id));
  document.querySelectorAll('#levels tr[data-id]').forEach(r=>{
    const ids=(r.getAttribute('data-id')||'').split(',');
    r.classList.toggle('on',!!id&&ids.includes(id));
  });
}

function drawChart(t,ents,at,last){
  clearChart();
  const el=$('#chart');
  chart=LightweightCharts.createChart(el,{autoSize:true,layout:{background:{color:'#fff'},textColor:'#33464f',fontFamily:'-apple-system,Segoe UI,Inter,sans-serif'},
    grid:{vertLines:{color:'#f0f3f4'},horzLines:{color:'#f0f3f4'}},rightPriceScale:{borderColor:'#e3e8eb'},timeScale:{borderColor:'#e3e8eb',rightOffset:8},crosshair:{mode:0}});
  const groups=groupPlans(ents,last,at,{perp:showPerp()});
  const faded=showOld()?oldGroups(ents,at):[];
  const all=groups.concat(faded);
  marks=all.flatMap(g=>placeGroup(g,at));
  const lc=last?last.close:null;
  const inRange=marks.filter(m=>!m.old&&m.price!=null&&(!lc||(m.price>lc*0.45&&m.price<lc*1.8))).map(m=>m.price);
  series=chart.addCandlestickSeries({upColor:'#1e8a4c',downColor:'#c0392b',borderVisible:false,wickUpColor:'#1e8a4c',wickDownColor:'#c0392b',
    lastValueVisible:false,priceLineVisible:false,
    autoscaleInfoProvider:orig=>{const r=orig();if(!r||!inRange.length)return r;return {priceRange:{minValue:Math.min(r.priceRange.minValue,...inRange),maxValue:Math.max(r.priceRange.maxValue,...inRange)}};}});
  series.setData(bars);
  // actual fills have arrows and no wording; Core stock charts also show confirmed weekly Buy / MAX BUY labels
  const mk=[];
  const used={};
  grouped(t,at).forEach(f=>{if(f._kind==='option')return;const p=+f.price;if(lc&&(p<lc*0.2||p>lc*5))return;const d=snap(dayFor(f.ts,at));if(!d||!bars.length||d<bars[0].time)return;
    const buy=String(f.side).toUpperCase()==='BUY';mk.push({time:d,position:buy?'belowBar':'aboveBar',color:buy?'#1e8a4c':'#c0392b',shape:buy?'arrowUp':'arrowDown',text:''});used[d]=mk[mk.length-1];});
  geminiMarkers(t,at).forEach(g=>{
    const existing=used[g.time];
    if(existing){if(!existing.text)existing.text=g.text;existing.color=existing.color||g.color;return;}
    mk.push(g);used[g.time]=g;
  });
  mk.sort((a,b)=>a.time.localeCompare(b.time));series.setMarkers(mk);
  const lastI=Math.max(0,bars.length-1);
  const maxL=marks.reduce((m,x)=>Math.max(m,x.L1||0),lastI);
  const extra=Math.max(8,Math.ceil(maxL-lastI+3));
  const from=Math.max(0,lastI-(TF==='W'?80:130));
  const to=lastI+extra;
  chart.timeScale().applyOptions({rightOffset:extra,fixRightEdge:false});
  chart.timeScale().setVisibleLogicalRange({from,to});
  lastSig='';
  rangeFn=()=>kickLayout();
  chart.timeScale().subscribeVisibleLogicalRangeChange(rangeFn);
  try{chart.timeScale().subscribeSizeChange(()=>kickLayout());}catch(err){}
  try{series.attachPrimitive({updateAllViews(){kickLayout();},paneViews(){return [];},priceAxisViews(){return [];},timeAxisViews(){return [];}});}catch(err){}
  if(typeof ResizeObserver!=='undefined'){ro=new ResizeObserver(()=>kickLayout());ro.observe(el);}
  startLayoutLoop();
}

function geminiMarkers(t,at){
  if(!isCoreStock(t)||!GEM)return [];
  const prints=(GEM.prints||[]).filter(p=>p.t===t&&p.confirmed!==false&&/^(Buy|MAX BUY)$/i.test(p.kind||''));
  const out=[];
  prints.forEach(p=>{
    const iso=(TF==='W'?p.week_start:(p.week_end||p.week_start))+'T12:00:00-05:00';
    const d=snap(dayFor(iso,at));
    if(!d||!bars.length||d<bars[0].time)return;
    const mb=/MAX BUY/i.test(p.kind);
    out.push({time:d,position:'belowBar',color:mb?'#0b4f2c':'#1e8a4c',shape:'arrowUp',text:mb?'MAX BUY':'Buy'});
  });
  return out;}
function fillsFor(t){return (B&&B.fills||[]).map(f=>{const [u,k]=underlying(f.symbol);return Object.assign({},f,{_u:u,_kind:k});}).filter(f=>f._u===t&&f.price);}
function grouped(t,at){const g={};fillsFor(t).forEach(f=>{const key=dayFor(f.ts,at)+'|'+String(f.side).toUpperCase()+'|'+f._kind+'|'+f.account+'|'+(f._kind==='option'?f.symbol:'');
  const q=Math.abs(+f.qty||0),n=Math.abs(+f.notional||q*f.price);const x=g[key]=g[key]||{ts:f.ts,side:String(f.side).toUpperCase(),_kind:f._kind,account:f.account,symbol:f.symbol,qty:0,notional:0,ids:[],n:0};
  x.qty+=q;x.notional+=n;x.ids.push(fid(f));x.n++;if(f.ts>x.ts)x.ts=f.ts;});
  return Object.values(g).map(x=>Object.assign(x,{price:x._kind==='option'?(x.notional/x.qty/100):x.notional/x.qty}));}

function detailsBox(e){
  const bits=[];
  if(e.set_label)bits.push('<div><b>Set.</b> '+esc(plainSet(e.set_label))+'</div>');
  if(e.trigger)bits.push('<div><b>Trigger.</b> '+esc(e.trigger)+'</div>');
  if(e.notes)bits.push('<div><b>Notes.</b> '+esc(e.notes)+'</div>');
  if(e.id)bits.push('<div><b>Id.</b> '+esc(e.id)+((e._ids&&e._ids.length>1)?' · also '+esc(e._ids.filter(x=>x!==e.id).join(', ')): '')+'</div>');
  if(!bits.length)return '';
  return `<details class="det"><summary></summary><div class="box">${bits.join('')}</div></details>`;}

function recipeSum(g){
  const r=g.buys.find(e=>e.recipe);if(!r)return null;const R=r.recipe,b=R.budget||0;
  const t=(r.ticker||TK);
  const core=isCoreStock(t)&&R.cls!=='crypto';
  const sig=core?'Buy or Max Buy':'Max Buy';
  const mb=R.mb_close!=null?`confirmed ${sig}: week ending ${short(R.mb_week_end+'T12:00:00-05:00')} at ${px(R.mb_close)}`:`no confirmed weekly ${sig} yet`;
  const guide=' Guidepost only: confirm with Opulence RSI, volume, the Money Line and the market backdrop before placing it.';
  if(R.cls==='crypto')
    return `Max Buy recipe (${mb}) · 40% (${usd(b*0.4)}) at the Max Buy close, then 10% (${usd(b*0.1)}) on every Sunday close below the Max Buy close and the lowest paid, up to 2× = ${usd(2*b)} (keep that cash set aside).`+guide;
  if(core)
    return `Buy or Max Buy recipe (${mb}) · 40% (${usd(b*0.4)}) at the closed-week weekly Buy or Max Buy close, then unused 20% (${usd(b*0.2)}) rungs can fill on a later weekly Buy or Max Buy or on each Friday close below both the signal close and the lowest paid · 4 buys max · budget ${usd(b)}.`+guide;
  return `Max Buy recipe (${mb}) · 40% (${usd(b*0.4)}) at the Max Buy close, then 20% (${usd(b*0.2)}) on each Friday close below the Max Buy close and the lowest paid · 4 buys max · budget ${usd(b)}.`+guide;}
function summarize(g,t){
  const bits=[];
  const rs=recipeSum(g);
  if(rs) bits.push(rs);
  else if(g.buys.length){
    const pb=g.buys.filter(e=>e.price!=null);const nxt=pb.length<g.buys.length?'Next open on a Max Buy, then ':'';
    const lo=pb[pb.length-1]||g.buys[g.buys.length-1],hi=pb[0]||g.buys[0];
    const sh=g.buys.reduce((s,e)=>s+(sizeShort(e)?unitsOf(e)||0:0),0);
    const stock=g.buys.every(e=>(e.asset_type||'stock')==='stock'&&!isPerp(e));
    const usdSum=g.buys.reduce((s,e)=>s+(e.size_usd||0),0);
    const sz=stock&&sh?Math.round(sh)+' sh':(usdSum?usd(usdSum):'');
    bits.push(nxt+(hi.price!==lo.price?`Buy ${px(hi.price)}–${px(lo.price)}${sz?' · '+sz:''}`:`Buy ${px(hi.price)}${sz?' · '+sz:''}`));
  }
  if(g.hard) bits.push((isHeld(t)?'Exit ':'Guardrail ')+px(g.hard.price)+(isHeld(t)?'': ' (after entry, not an exit)')+(g.stops.length>1?` (${g.stops.length} lines)`:''));
  if(g.sells.length){
    const priced=g.sells.filter(e=>e.price!=null);
    if(!priced.length) bits.push('Scale-outs and trailing runner set after the API fill');
    else{
      const a=priced[0],b=priced[priced.length-1];
      bits.push(priced.length===1||a.price===b.price?'First sell '+px(a.price):`Sells ${px(a.price)}–${px(b.price)}`);
    }
  }
  const rr=g.rr!=null&&isFinite(g.rr)&&g.rr>0?`<span class="rr">${g.rr>=10?g.rr.toFixed(0):g.rr.toFixed(1)} to 1</span> reward to risk, from the average buy to the first sell versus the exit.`:'';
  const title=g.perp?'Perp Desk proposal':rs?'House plan — Max Buy recipe':(delayedStart(g.buys[0]||g.stops[0]||{})?'Re-entry from '+short(g.start+'T12:00:00-05:00'):'House plan');
  return `<div class="boxsum"><b>${esc(title)}</b>${esc(bits.join(' · '))}${rr?'<div>'+rr+'</div>':''}</div>`;}

function paintSide(t,ents,at,last){
  const houseLive=ents.filter(e=>ACTIVE.has(e.status)&&isHouse(e));
  const perpLive=ents.filter(e=>ACTIVE.has(e.status)&&isPerp(e));
  const groups=groupPlans(ents,last,at,{perp:showPerp()});
  const order={sell_target:0,runner:0,strength_add:1,option:2,buy_rung:3,rebuy_rung:3,kill_line:4};
  const list=groups.flatMap(g=>g.items.slice().sort((a,b)=>(order[a.kind]-order[b.kind])||(bp(b)-bp(a))));
  const nm=names(list);
  const old=ents.filter(e=>!ACTIVE.has(e.status)&&e.status!=='filled');
  const row=(e,o)=>{
    const st=placedClass(e);
    const end=endOf(e);
    const label=o?(e.kind==='kill_line'&&!isHeld(t)?'Guardrail':(KW[e.kind]||e.kind)):kindTitle(e,t,nm);
    const cta=o?`${short(e.created_at)} → ${end?short(end):''}`:plainCta(e,t);
    const ids=(e._ids||[e.id]).join(',');
    const col=o?C.old:(()=>{const m=marks.find(x=>x.id===e.id||(x.ids||[]).includes(e.id));return m?m.color:colorOf(e);})();
    const cell=priceCell(e);
    return `<tr class="${o?'old':''}" data-id="${esc(ids)}"><td class="p${cell.wait?' wait':''}"><span class="k" style="background:${col}"></span>${cell.html}</td>
    <td><b>${esc(label)}</b> <span class="pill ${st}">${esc(placedLabel(e))}</span>
    <div class="cta">${esc(cta)}</div>${o?'':detailsBox(e)}</td></tr>`;};
  const stamp=reviewLabel(t);
  const ooLive=openOrdersFor(t).filter(o=>o&&o.price!=null);
  let lead=stamp?`<p class="reviewed">Levels last reviewed: ${esc(stamp)}</p>`:'';
  if(ooLive.length){
    const bits=ooLive.slice().sort((a,b)=>b.price-a.price).map(o=>{
      const side=(o.side||'buy').toLowerCase()==='sell'?'Sell':'Buy';
      const qty=o.qty!=null?qtyTxt(o.qty)+' ':'';
      return `${side} ${qty}@ ${px(+o.price)}`;
    });
    lead+=`<div class="boxsum"><b>Open orders (API)</b>${esc(bits.join(' · '))} <span class="pill armed open">Open order</span><div class="muted">${esc(orderVenue(ooLive[0]))}. These are resting at the venue, not planned levels.</div></div>`;
  }
  if(!houseLive.length&&perpLive.length&&!showPerp()){
    lead+=`<div class="callout">No house plan for ${esc(t)}. There ${perpLive.length===1?'is':'are'} ${perpLive.length} Perp Desk proposal${perpLive.length===1?'':'s'} — turn on “Show Perp Desk levels” to see them. None are placed.</div>`;
  }else if(!groups.length){
    lead+=`<div class="callout">No live levels for ${esc(t)}.</div>`;
  }else{
    lead+=groups.map(g=>summarize(g,t)).join('');
    if(houseLive.length&&perpLive.length&&!showPerp())
      lead+=`<div class="callout" style="margin-top:8px">${perpLive.length} Perp Desk level${perpLive.length===1?' is':'s are'} hidden.</div>`;
  }
  $('#lvlead').innerHTML=lead;
  $('#levels').innerHTML=(list.length?list.map(e=>row(e,false)).join(''):'<tr><td class="muted">No live levels in this view.</td></tr>')+
    (old.length?`<tr><td colspan="2"><details style="margin:4px 0 0" ${showOld()?'open':''}><summary>${old.length} old plan${old.length===1?'':'s'}</summary><table class="lv">${old.map(e=>row(e,true)).join('')}</table></details></td></tr>`:'');
  const lv=$('#levels');
  lv.querySelectorAll('tr[data-id]').forEach(r=>{
    r.addEventListener('pointerenter',()=>setHover((r.getAttribute('data-id')||'').split(',')[0]));
    r.addEventListener('pointerleave',()=>setHover(null));
  });
  const items=(P.events||[]).filter(v=>v.ticker===t).map(v=>({at:v.at,kind:v.kind,text:v.text}));
  ents.forEach(e=>(e.status_history||[]).forEach(h=>{if(['created','superseded'].includes(h.status)||h.note==='created'||h.by==='match')return;
    if(h.status==='superseded')return;items.push({at:h.at,kind:h.status==='filled'?'fill':'note',text:`${KW[e.kind]||e.kind} ${px(e.price)} → ${h.status}${h.note?': '+h.note:''}`});}));
  items.sort((a,b)=>b.at.localeCompare(a.at));
  $('#timeline').innerHTML=items.map(i=>`<li class="${esc(i.kind)}"><time>${esc(shortT(i.at))}</time>${esc(i.text)}</li>`).join('')||'<li>No plan changes yet.</li>';
  const matched={};((P&&P.entries)||[]).forEach(e=>(e.fills||[]).forEach(id=>matched[id]=e));
  const fl=grouped(t,at).sort((a,b)=>b.ts.localeCompare(a.ts)).slice(0,10);
  $('#fills').innerHTML=fl.map(f=>{const m=f.ids.map(i=>matched[i]).find(Boolean);return `<li>${esc(short(f.ts))}: <b>${esc(f.side)}</b> ${f.qty.toLocaleString('en-US',{maximumFractionDigits:4})} ${esc(f._kind==='perp'?'perp':f._kind==='option'?f.symbol:'')} @ ${f.n>1?'avg ':''}${px(f.price)} <span class="muted">${esc(f.account)}${f.n>1?' · '+f.n+' fills':''}</span>${m?` <span class="pill filled">${esc((KW[m.kind]||m.kind)+' '+px(m.price))}</span>`:' <span class="muted">· not tied to a plan</span>'}</li>`;}).join('')||'<li class="muted">No fills in the latest API window.</li>';
}

function hintFor(t,ents,last){
  const house=ents.filter(e=>ACTIVE.has(e.status)&&isHouse(e));
  const perp=ents.filter(e=>ACTIVE.has(e.status)&&isPerp(e));
  const groups=groupPlans(ents,last,AT,{perp:showPerp()});
  const n=groups.reduce((s,g)=>s+g.items.length,0);
  if(!house.length&&perp.length&&!showPerp())
    return `No house plan on the chart. ${perp.length} Perp Desk proposal${perp.length===1?' is':'s are'} hidden.`;
  if(!n) return 'No live levels on this chart.';
  const bits=[`${n} level${n===1?'':'s'} marked`];
  const ooN=openOrdersFor(t).filter(o=>o&&o.price!=null).length;
  if(ooN) bits.push(`${ooN} open order${ooN===1?'':'s'} from the API`);
  if(perp.length&&!showPerp()) bits.push(`${perp.length} Perp Desk hidden`);
  if(!showOld()){
    const old=ents.filter(e=>!ACTIVE.has(e.status)&&e.status!=='filled');
    if(old.length) bits.push(`${old.length} old plan${old.length===1?'':'s'} hidden`);
  }
  if(isCoreStock(t)) bits.push('Buy / MAX BUY words on the candles are confirmed TradingView weekly labels');
  return bits.join(' · ')+'.';
}


function nfmt(v){if(v==null||v==='')return '—';const n=+v;if(!isFinite(n))return '—';return String(+n.toFixed(1)).replace(/\.0$/,'');}
function md(s){return esc(s).replace(/`([^`]+)`/g,'<code>$1</code>');}
function money(v,d){if(v==null||v==='')return '—';const n=+v;if(!isFinite(n))return '—';const sign=n<0?'−':'';const a=Math.abs(n);
  if(a>=1000)return sign+'$'+a.toLocaleString('en-US',{maximumFractionDigits:d==null?0:d});
  return sign+'$'+a.toLocaleString('en-US',{maximumFractionDigits:d==null?2:d});}
function signed(v){if(v==null||v==='')return '—';const n=+v;if(!isFinite(n))return '—';const cls=n>0?'posi':n<0?'neg':'';return `<span class="${cls}">${money(n)}</span>`;}
function qtyTxt(v){if(v==null||v==='')return '—';const n=+v;if(!isFinite(n))return '—';
  const a=Math.abs(n);if(a>=100)return (n<0?'−':'')+a.toLocaleString('en-US',{maximumFractionDigits:2});
  return (n<0?'−':'')+a.toLocaleString('en-US',{maximumFractionDigits:a>=1?4:6});}
function boardOf(t){return ((R&&R.board)||[]).find(x=>x.tk===t)||null;}
function engineOf(t){return ((ENG&&ENG.names)||[]).find(x=>x.t===t)||null;}
function pnlOf(t){return ((PN&&PN.names)||[]).find(x=>x.t===t)||null;}
function rankOf(t){const L=(R&&R.board)||[];
  const i=L.findIndex(x=>x.tk===t);return i<0?null:{rank:i+1,n:L.length,row:L[i]};}
function scoreParts(t){
  const en=engineOf(t), bd=boardOf(t);
  if(en&&en.score)return {score:en.score.score,fund:en.score.fund,chart:en.score.chart,mood:en.score.mood,action:en.score.action,seat:en.score.seat,pillars:en.score.pillars,as_of:en.score.as_of};
  if(!bd)return null;
  const p=bd.pillars||{};
  const fund=((p.business||0)/5)*20+((p.tam||0)/5)*25+((p.crowd||0)/5)*15;
  const chart=((p.tech||0)/5)*30, mood=((p.regime||0)/5)*10;
  return {score:bd.score,fund:Math.round(fund*10)/10,chart:Math.round(chart*10)/10,mood:Math.round(mood*10)/10,action:bd.action,seat:bd.seat,pillars:p,as_of:(bd.as_of)||(R&&R.as_of)||''};}
function acctName(id){
  const a=((B&&B.accounts)||[]).find(x=>x.id===id);
  if(a&&a.name)return a.name;
  return {etrade:'E*TRADE',robinhood:'Robinhood',coinbase:'Coinbase',hyperliquid:'Hyperliquid',solana1:'Solana wallet 1',solana2:'Solana wallet 2',hl_conviction:'Hyperliquid Conviction'}[id]||id;}
function positionsFor(t){
  const out=[];
  Object.entries((B&&B.positions)||{}).forEach(([acct,rows])=>{
    (rows||[]).forEach(p=>{
      const raw=String(p.symbol||'');
      const [u,k]=underlying(raw);
      const base=(u||raw).replace(/\s*\(.*\)$/,'').trim().toUpperCase();
      if(base===t||u===t)out.push(Object.assign({},p,{account:acct,acctName:acctName(acct),_u:base,_kind:k||p.kind||''}));
    });
  });
  return out;}
function nextLevelPrice(t,last){
  const ents=((P&&P.entries)||[]).filter(e=>e.ticker===t&&ACTIVE.has(e.status)&&!isPerp(e)&&e.price!=null);
  if(!ents.length)return null;
  const px0=last&&last.close!=null?last.close:((boardOf(t)||{}).px);
  if(px0==null)return ents.slice().sort((a,b)=>a.price-b.price)[0].price;
  const above=ents.filter(e=>e.price>px0).sort((a,b)=>a.price-b.price);
  const below=ents.filter(e=>e.price<=px0).sort((a,b)=>b.price-a.price);
  // prefer the nearest level we would actually meet next (buy below or sell/exit above, else nearest)
  const buys=below.filter(e=>/buy|rebuy/.test(e.kind));
  const sells=above.filter(e=>/sell|runner|option/.test(e.kind));
  if(sells[0]&&buys[0])return (Math.abs(sells[0].price-px0)<=Math.abs(px0-buys[0].price))?sells[0].price:buys[0].price;
  if(sells[0])return sells[0].price;
  if(buys[0])return buys[0].price;
  const all=ents.slice().sort((a,b)=>Math.abs(a.price-px0)-Math.abs(b.price-px0));
  return all[0]&&all[0].price;}
function openOrdersFor(t){
  const n=engineOf(t);
  const oo=(n&&n.oo)||[];
  return Array.isArray(oo)?oo:[];}
function hasOpenOrder(t){return openOrdersFor(t).length>0;}
function placedNow(t){return openOrdersFor(t).length?'An order is already open at the venue.':'PLANNED, NOT PLACED';}
function orderVenue(o){
  const bits=[];
  if(o.venue)bits.push(o.venue);
  if(o.market&&!String(o.venue||'').toLowerCase().includes(String(o.market).toLowerCase()))bits.push(o.market);
  else if(o.dex)bits.push('dex '+o.dex);
  return bits.join(' · ')||'API';}
function orderMatchesPlan(e,o){
  if(e.price==null||o.price==null)return false;
  const side=(o.side||'buy').toLowerCase();
  const sell=/sell|runner|kill/.test(e.kind||'');
  if(sell!==(side==='sell'))return false;
  const px0=+e.price, px1=+o.price;
  const tol=Math.max(0.01, Math.abs(px0)*0.002);
  return Math.abs(px0-px1)<=tol;}
function openOrderEntry(t,o,i){
  const side=(o.side||'buy').toLowerCase();
  const qty=o.qty!=null?+o.qty:null;
  const typ=o.type||'Limit';
  const tif=o.tif?String(o.tif).toUpperCase():'';
  const mkt=o.market||o.t||t;
  const qtyTxt0=qty!=null?String(qty):'';
  const note=`Live ${typ} confirmed by the API on ${orderVenue(o)}: ${qtyTxt0?qtyTxt0+' ':''}${mkt} @ ${px(+o.price)}${tif?' '+tif:''}.`;
  return {id:'oo-'+(o.id||i),ticker:t,kind:side==='sell'?'sell_target':'buy_rung',price:+o.price,
    size_note:qtyTxt0?`${qtyTxt0} ${mkt}`:'',
    status:'armed',_open_order:true,_always_show:true,_oo:o,display_name:(side==='sell'?'Sell':'Buy')+' (open)',
    set:'open-orders',set_label:'Open orders (API)',asset_type:'open_order',
    notes:note,trigger:typ+(tif?' '+tif:''),chart:true,created_at:orderPlacedIso(o)};}
function orderPlacedIso(o){
  const p=o&&o.placed;
  if(p==null||p==='')return null;
  const n=Number(p);
  const d=Number.isFinite(n)?new Date(n<1e12?n*1000:n):new Date(p);
  return isNaN(d.getTime())?null:d.toISOString();}
function withOpenOrders(t,ents){
  const oo=openOrdersFor(t).filter(o=>o&&o.price!=null&&+o.price>0);
  const used=new Set();
  const out=ents.map(e=>{
    const copy=Object.assign({},e);
    const idx=oo.findIndex((o,i)=>!used.has(i)&&orderMatchesPlan(e,o));
    if(idx>=0){used.add(idx);copy._matched_oo=oo[idx];}
    return copy;
  });
  oo.forEach((o,i)=>{if(!used.has(i))out.push(openOrderEntry(t,o,i));});
  return out;}

function buildCta(t,last){
  const n=engineOf(t), bd=boardOf(t), px0=last&&last.close!=null?last.close:(bd&&bd.px);
  const official=n&&n.steps&&n.steps.length&&!/not an approved plan|unless Pablo approves/i.test(n.why||'');
  const oo=openOrdersFor(t);
  const pill=`<span class="pill ${oo.length?'armed':'planned'}">${esc(placedNow(t))}</span>`;
  const dfr=deferOf(t);
  if(dfr){
    const mb=dfr.max_buy||{};
    return {kind:'do',head:(dfr.short||'On hold')+'.',why:(dfr.reason||'')+(dfr.max_buy_valid?` The weekly Max Buy${mb.week_end?' (week ending '+mb.week_end+', close '+px(mb.close)+')':''} is still valid.`:''),
      steps:['Do nothing today. Leave the open order exactly as it is; do not cancel it.',
             `After the report (${dfr.until_event||'the event'}), Conviction re-checks the price, the Max Buy and the cut and tells you whether to place buy 1 at ${px(dfr.price)} or wait.`,
             'If the open order fills first, Conviction confirms the fill from the API and sets the exits.'],pill};
  }
  if(official){
    const head=n.act==='mbbuy'?'Buy now — weekly Max Buy confirmed (buy 1 of the recipe).':n.act==='fill'?'Buy now — the first level has been touched.':n.act==='setbuy'?'Set the buy limits if you want them.':'What to do now.';
    return {kind:'do',head,why:'',steps:n.steps,pill};
  }
  // Logged-plan specials
  const ents=((P&&P.entries)||[]).filter(e=>e.ticker===t&&ACTIVE.has(e.status)&&!isPerp(e));
  if(t==='TSLA'&&px0!=null){
    const tax=ents.find(e=>e.kind==='sell_target'&&/tax-loss/i.test(e.notes||''));
    if(tax&&px0>=tax.price*0.98){
      return {kind:'do',head:'Sell the Robinhood lot for the tax-loss harvest (or sell it by Dec 14).',
        why:'Price is at or above the $366 tax-loss sale. Only the Robinhood lot is a loss. The E*TRADE 200 shares cost about $202, so a sale there would be a gain.',
        steps:[
          'On Robinhood: Sell 110 shares of TSLA, limit price $366.00, good-til-cancelled. This is the tax-loss lot (average cost about $478).',
          'Leave the E*TRADE 200 shares alone for this sale. Those cost about $202.',
          'If you have not sold by Dec 14, sell the Robinhood lot then, per the plan.'
        ],pill};
    }
  }
  const nxt=nextLevelPrice(t,last);
  if(n&&n.recipe&&n.why) return {kind:'idle',head:'Nothing to do now. '+n.why+(nxt!=null?` Next price level ${px(nxt)}.`:''),why:'',steps:[],pill};
  const head=nxt!=null?`Nothing to do now — next level ${px(nxt)}.`:'Nothing to do now.';
  return {kind:'idle',head,why:'',steps:[],pill};}


function moneySigned(v){
  if(v==null||v==='')return '—';
  const n=Math.round(Number(v));
  const body='$'+Math.abs(n).toLocaleString('en-US');
  if(n>0)return '+'+body;
  if(n<0)return '−'+body;
  return body;}

function fairOf(t){return VAL&&VAL.names&&(VAL.names[t]||(t==='SPX'?VAL.names.SPX6900:null));}
function fvMoney(v){
  if(v==null||v==='')return '—';
  const n=+v;
  if(!isFinite(n))return '—';
  if(Math.abs(n)>=1000)return '$'+Math.round(n).toLocaleString('en-US');
  if(Math.abs(n)>=100)return '$'+(n).toFixed(2).replace(/\.00$/,'');
  if(Math.abs(n)>=1||n===0)return '$'+(n).toFixed(2);
  return '$'+(+n.toPrecision(3)).toString().replace(/e-(\d+)$/,(m,d)=>'e-'+d);
}
function fvConfOf(v){
  if(!v) return {low:true, why:'Low-confidence fair value: no estimate on file.'};
  const c=String(v.fv_confidence||'').toLowerCase();
  const low=c?c!=='high':(v.confidence==='low'||v.fair_value==null);
  const why=v.fv_confidence_why||(low?'Low-confidence fair value: the source is a proxy or is missing financials, not an earnings value.':'');
  return {low, why};
}
function fvBadge(info){
  if(!info||!info.low) return '';
  return `<span class="fv-conf-badge" title="${esc(info.why)}">Low-confidence fair value</span>`;
}
function priceAsOfText(v){
  // Dec 17, 2026: plain-English price date on every name profile
  const a=String((v&&v.as_of)||'');
  if(!a) return 'Price date not recorded';
  if(/close$/i.test(a)) return 'Price as of the '+a.replace(/,?\s*close$/i,'')+' close';
  return 'Price as of '+a;
}
function paintFairValue(t){
  const v=fairOf(t);
  // Dec 17, 2026: stocks show the three values from one formula (fv3view.js); crypto keeps the box below
  if(window.FV3&&v&&v.fv3) return FV3.card(v,{priceLine:priceAsOfText(v)});
  const info=fvConfOf(v);
  const inputs=(v&&v.inputs||[]).map(i=>`<li><b>${esc(i.label)}</b> ${esc(i.value)}</li>`).join('');
  const conf=fvBadge(info);
  const whyLine=info.low&&info.why?`<p class="fv-conf-why">${esc(info.why)}</p>`:'';
  if(!v||v.fair_value==null){
    const why=(v&&(v.reason||v.method))?'<p>'+esc(v.reason||v.method)+'</p>':'<p>No conservative public estimate is on file for this name.</p>';
    const range='';
    return `<div class="fvbox fv-unset fv-lowconf">
      <div class="fvline">Fair value not set — not enough data ${conf}</div>
      ${whyLine}
      <details class="fvdetails"><summary>Why and inputs</summary>
        ${why}
        ${inputs?`<ul class="fv-inputs">${inputs}</ul>`:''}
        ${v&&v.source?`<p class="fv-src">${esc(v.source)}</p>`:''}
      </details>
    </div>`;
  }
  const pct=v.pct_vs_value!=null?+v.pct_vs_value:null;
  const above=pct!=null&&pct>0;
  // Low-confidence discounts must not use the green "undervalued" highlight.
  let cls='fv-unset';
  if(info.low) cls='fv-lowconf';
  else if(pct==null) cls='fv-unset';
  else if(pct<=0) cls='fv-below';
  else if(pct<=20) cls='fv-above';
  else cls='fv-well-above';
  const pctAbs=pct==null?'':(Math.abs(pct)>=10?Math.abs(pct).toFixed(0):Math.abs(pct).toFixed(1));
  const side=pct==null?'':(pct===0?'in line with value':(above?'trading '+pctAbs+'% above':'trading '+pctAbs+'% below'));
  const range=(v.low!=null||v.base!=null)?`<p><b>Range.</b> Low ${fvMoney(v.low)} · base ${fvMoney(v.base)} (the headline is the base).</p>`:'';
  const opt=v.optionality?`<div class="fvopt" style="margin-top:6px;font-size:12.5px;line-height:1.4;color:#33464f"><b>${esc(v.optionality.label||'Optionality')} (not in fair value):</b> ${fvMoney(v.optionality.low)}–${fvMoney(v.optionality.high)} per share</div>`:'';
  const note=v.note?`<div class="fvnote" style="margin-top:4px;font-size:12px;color:#5b6e76">${esc(v.note)}</div>`:'';
  const stale=v.stale?`<div class="fvnote" style="margin-top:4px;font-size:12px;color:#8a4b00">${esc(v.stale)}</div>`:'';
  return `<div class="fvbox ${cls}">
    <div class="fvline">Fair value ${fvMoney(v.fair_value)} · ${esc(side)} ${conf}</div>
    <div class="fvprice" style="font-size:12.5px;color:#33464f;margin-top:2px">${v.price!=null?'Price used '+fvMoney(v.price)+' · ':''}${esc(priceAsOfText(v))}</div>
    ${whyLine}${opt}${note}${stale}
    <details class="fvdetails"><summary>Method and inputs</summary>
      ${range}
      ${v.optionality&&v.optionality.text?`<p><b>Optionality.</b> ${esc(v.optionality.text)}</p>`:''}
      ${v.method?`<p><b>Method.</b> ${esc(v.method)}</p>`:''}
      ${inputs?`<ul class="fv-inputs">${inputs}</ul>`:''}
      ${v.source?`<p class="fv-src">${esc(v.source)}</p>`:''}
    </details>
  </div>`;
}

function cmpMoney(v){if(v==null)return '—';const a=Math.abs(v);if(a<1e-9)return '$0';const d=a>=1000?0:a>=1?2:4;const t='$'+a.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});return v<0?'−'+t:t;}
function cmpSigned(v){if(v==null)return '—';return (v>0?'+':'')+cmpMoney(v);}
function cmpR(v,risk){if(v==null||!risk)return '';const r=v/risk;return `<small>${r>0?'+':''}${r.toFixed(2)}R</small>`;}
function gradeTag(g){return `<span class="gp gp-${esc(g)}">${g==='pass'?'Pass':g==='near'?'Near':'Miss'}</span>`;}
function guideBox(c){
  const ch=(c.checks||[]).map(x=>`<li>${gradeTag(x.grade)}<b>${esc(x.check)}</b> ${esc(x.text)}</li>`).join('');
  const st=c.setup;const best=c.best;
  const head=st?`<p class="gp-line"><b>Setup:</b> entry ${px(c.entry)} → 1st target ${px(c.first_target)} (${esc(c.first_target_src||'')}), cut ${px(c.cut)}: <b>${st.rr.toFixed(1)}:1</b> ${st.passes?gradeTag('pass'):`${gradeTag(st.rr>=2?'near':'miss')} <b>misses 3:1</b>. Qualifying entry for 3:1 with the same cut and target: <b>${px(st.qualifying_entry)}</b> (${st.qualifying_pct_below_entry}% under the entry, ${st.qualifying_above_cut?'above':'not above'} the cut).`}</p>`:'';
  const b=best?`<p class="gp-line"><b>Best fit at 1R:</b> ${esc(best.title)} — ${esc(best.size)}, ${cmpMoney(best.deployed)} in play, ${cmpMoney(best.at_risk)} at risk, ${best.rr.toFixed(1)}:1.</p>`:'';
  const core=c.core?'<p class="gp-line muted">Core name: adds follow the core plan to Nov 2028. The 3:1 check is a flag here, not a block.</p>':'';
  return `<div class="gp-box"><p class="gp-call v-${esc(c.verdict_kind||'')}"><b>House call:</b> ${esc(c.house_call||'')}</p>${head}${b}${core}<ul class="gp-list">${ch}</ul><p class="gp-note">1% risk and 3:1 are guideposts, not hard blocks (Pablo, Nov 29). Cut lines are never moved to make 3:1.</p></div>`;}
function paintCompare(t){
  const c=SC&&SC.names&&(SC.names[t]||(t==='SPX'?SC.names.SPX6900:null));
  if(!c)return '';
  if(!c.show)return `<div class="cmp-wrap"><h3 class="cmp-h">Apples-to-apples comparison</h3><p class="strat-note">${esc(c.note||'')}</p></div>`;
  const sc=c.scenarios||[];
  const head=`<tr><th class="sticky">Strategy</th><th>$ in play</th><th>$ at risk</th>${sc.map(x=>`<th class="sc sc-${esc(x.key)}">${esc(x.label)}</th>`).join('')}<th>Reward : risk<small>to the 1st target · 3:1 guide</small></th></tr>`;
  const rows=(c.strategies||[]).map(s=>{
    const letter=s.id==='S'?'':`<span class="letter">${esc(s.id)}</span>`;
    const pick=c.pick&&c.pick===s.id?'<span class="pick-badge">Pick</span>':'';
    if(s.unavailable)return `<tr class="off"><th class="sticky">${letter}${esc(s.title)}</th><td colspan="${sc.length+3}" class="muted">${esc(s.why||'Not available')}</td></tr>`;
    const dep=s.kind==='perp'?`${cmpMoney(s.deployed)}<small>margin · ${cmpMoney(s.notional)} exposure at ${s.leverage}x</small>`
      :s.kind==='csp'?`${cmpMoney(s.deployed)}<small>cash held · ${cmpMoney(s.premium)} premium in</small>`
      :s.kind==='call'?`${cmpMoney(s.deployed)}<small>premium</small>`:cmpMoney(s.deployed);
    let risk=`<b>${cmpMoney(s.at_risk)}</b><small>${s.risk_ratio!=null?s.risk_ratio.toFixed(2)+'R · ':''}${esc(s.at_risk_how||'')}</small>`;
    if(s.kind==='perp')risk+=`<small>Liquidation ≈ ${px(s.liq)}, ${s.liq_vs_cut}% under the cut</small><small>+ funding ≈ ${cmpMoney(s.funding)} over ${c.horizon_days} days (${s.funding_apr}%/yr)</small>`;
    if(s.level_note)risk+=`<small class="warn">${esc(s.level_note)}</small>`;
    const cells=sc.map((x,i)=>{const v=s.pnl[i];const t2=s.pnl_today?s.pnl_today[i]:null;
      return `<td class="${v<0?'neg':v>0?'pos':''}">${cmpSigned(v)}${cmpR(v,s.at_risk)}${t2!=null?`<span class="today ${t2<0?'neg':t2>0?'pos':''}">today ${cmpSigned(t2)}</span>`:''}</td>`;}).join('');
    const rr=s.rr==null?'—':`<span class="gp gp-${s.rr_grade||'miss'}">${s.rr.toFixed(2)} : 1</span>${s.rr_today!=null?`<span class="today">today ${s.rr_today.toFixed(2)} : 1</span>`:''}${s.pct_book!=null?`<small>${s.pct_book}% of book</small>`:''}`;
    return `<tr><th class="sticky">${letter}${esc(s.title)} ${pick}<small>${esc(s.size||'')}</small><small class="hz">${esc(s.horizon||'')}</small><span class="pill planned">${esc(s.status||'PLANNED, NOT PLACED')}</span></th><td>${dep}</td><td>${risk}</td>${cells}<td class="rr">${rr}</td></tr>`;
  }).join('');
  const oo=(c.open_orders||[]).map(o=>`<p class="cmp-open">${esc(o.text)}</p>`).join('');
  const notes=(c.notes||[]).map(n=>`<li>${esc(n)}</li>`).join('');
  const q=c.quotes||{};
  const src=[q.price,q.options,q.hyperliquid].filter(Boolean).map(esc).join(' · ');
  return `<div class="cmp-wrap">
    <h3 class="cmp-h">Apples-to-apples comparison <span class="pill planned">Planned, not placed</span></h3>
    <p class="cmp-rule"><b>Same risk for every row.</b> ${esc(c.rule)}</p>
    ${guideBox(c)}
    ${oo}
    <div class="cmp-scroll"><table class="cmp"><thead>${head}</thead><tbody>${rows}</tbody></table></div>
    <ul class="cmp-notes"><li>Each cell is the profit or loss if the price is at that level, with the same move measured in R (P&amp;L ÷ that row's $ at risk) underneath. Shares any date; perp after ${c.horizon_days} days of funding (estimated from Hyperliquid's 14-day average rate, already in each perp cell; a positive rate costs longs, a negative one pays them); put at its expiry; call at expiry, and "today" if the move happened now at the same implied vol.</li>${notes}</ul>
    <p class="strat-note">Sources: ${src}. Rebuilt on every 3-hour book refresh and the Sunday rescore (${esc(SC.updated_et||'')}). Nothing is sent to a broker or Hyperliquid from this page.</p>
  </div>`;
}
function paintStrategies(t){
  const box=$('#strategies');
  if(!box)return;
  const pack=ST&&ST.names&&(ST.names[t]||(t==='SPX'?ST.names.SPX6900:null));
  const cmp=paintCompare(t);
  if((!pack||!pack.cards||!pack.cards.length)&&!cmp){box.hidden=true;box.innerHTML='';return;}
  const pick=pack&&pack.pick;
  const cards=((pack&&pack.cards)||[]).map(c=>{
    if(c.available===false){
      return `<section class="card strat-card off" data-id="${esc(c.id||'')}">
        <header><span class="letter">${esc(c.id||'')}</span><h3>${esc(c.title||c.kind||'')}</h3></header>
        <p>${esc(c.unavailable_reason||('Unavailable — '+(c.kind==='perp'?'no Hyperliquid perp on file for this name.':'no option chain on file for this name.')))}</p>
      </section>`;
    }
    const specs=(c.specs||[]).map(s=>`<li><b>${esc(s.label)}</b> ${esc(s.value)}</li>`).join('');
    const metric=m=>{
      if(!m)return '';
      const raw=m.display||(m.value!=null?moneySigned(m.value):'—');
      const cls2=/worst|−20|-\$|max loss/i.test((m.label||'')+' '+(m.display||''))&&(m.value==null||m.value<=0)?'neg':((m.value||0)>0?'pos':'');
      return `<div><dt>${esc(m.label||'')}</dt><dd class="${cls2}">${esc(raw)}${m.note?`<span class="how">${esc(m.note)}</span>`:''}</dd></div>`;
    };
    const rows=[c.capital,c.worst,...(c.payoffs||[])].map(metric).join('');
    const pickBit=c.is_pick||c.id===pick?'<span class="pick-badge">Conviction\'s pick</span>':'';
    return `<section class="card strat-card${(c.is_pick||c.id===pick)?' pick':''}" data-id="${esc(c.id||'')}">
      <header><span class="letter">${esc(c.id||'')}</span><h3>${esc(c.title||'')}</h3>
        <span class="pill planned">Planned, not placed</span>${pickBit}</header>
      ${c.summary?`<p class="summary">${esc(c.summary)}</p>`:''}
      ${specs?`<ul class="specs">${specs}</ul>`:''}
      <dl class="metrics">${rows}</dl>
      ${c.best?`<p class="best">${esc(c.best)}</p>`:''}
      ${c.also?`<p class="also">${esc(c.also)}</p>`:''}
    </section>`;
  }).join('');
  const frame=pack&&pack.frame?`<p class="strat-note">${esc(pack.frame)}</p>`:'';
  const why=pack&&pack.pick_why?`<p class="strat-lead">${pack.pick?`<b>Conviction's pick is ${esc(pack.pick)}.</b> `:''}${esc(pack.pick_why)}</p>`:'';
  const iv=pack&&pack.iv_note?`<p class="strat-note">${esc(pack.iv_note)}</p>`:'';
  const disc=pack?(pack.disclaimer?`<p class="strat-note">${esc(pack.disclaimer)} Quotes as of the ${esc(pack.as_of||'prior close')}. ${esc(pack.as_of_note||'')}</p>`:`<p class="strat-note">All ideas are planned, not placed. Quotes as of the ${esc(pack.as_of||'prior close')}.</p>`):'';
  const detail=cards?`<details class="strat-detail"><summary>Contract details and older one-size cards (not leveled; use the table above for sizes)</summary>${frame}${why}${iv}<div class="strat-grid">${cards}</div>${disc}</details>`:'';
  box.hidden=false;
  box.innerHTML=`<div class="strat-head"><h2>Strategy options</h2><span class="pill planned">Planned, not placed</span></div>
    ${cmp}${detail}`;
}

function wkSigLine(t){const ws=((boardOf(t)||{}).weekly_signals);if(!ws)return '';
  const f=(p,k)=>p?`${k} week of ${esc(p.week_start)}${p.close!=null?' (close $'+nfmt(p.close)+')':''} <span class="muted">[${/REPLICA/.test(p.src||'')?'replica, not read on TradingView':'TradingView label'}]</span>`:`${k}: none on file`;
  return `<p class="bnline wksig"><b>Gemini weekly (closed weeks):</b> ${f(ws.latest_maxbuy,'Max Buy')} · ${f(ws.latest_buy,'Buy')}${ws.start_shopping?' · <b class="shop">Start shopping - weekly Buy</b>'+shopSuffix(t):''}</p>`;}
function bnLine(t){return bnLine0(t)+wkSigLine(t);}
function bnLine0(t){const r=bnOf(t);if(!BN)return '';const hc=r&&r.house_call?`<p class="bnline hc v-${esc(r.verdict_kind||'')}"><b>House call:</b> ${esc(r.house_call)}</p>`:'';
  const k=rankOf(t), ov=k?` Overall #${k.rank} of ${k.n} on the board, by house score ${k.row.score}/100.`:'';
  if(!r)return `<p class="bnline muted">Not in the buy-now ranking (Exiting, Dropped or not on the board).${ov}</p>`;
  if(!r.rank&&r.top_block)return `<p class="bnline muted"><b>Not ranked in the Top 25 buy-now list: ${esc(r.top_block)}.</b> House "no" names, scores under 60, and non-core names that fail the gate without a Max Buy are kept out.${ov}</p>`+hc;
  if(!r.rank)return `<p class="bnline muted">Buy-now rank: outside the Top 25 (#${r.pos} of ${BN.universe}).${ov}</p>`+hc;
  return `<p class="bnline ${r.status}"><b>Buy-now rank #${r.rank} of ${BN.top_n}</b> (should make us money if we buy now — not the overall board rank). ${r.status==='buy'?(isCoreStock(t)?'Confirmed weekly Buy or Max Buy: an actual buy now.':'Confirmed weekly Max Buy: an actual buy now.'):r.status==='hold'?esc(r.status_label||'Max Buy valid, buy on hold')+'. Not a buy today.':(isCoreStock(t)?'Waiting for weekly Buy or Max Buy: not a buy yet.':'Waiting for weekly Max Buy: not a buy yet.')}${ov}</p>`+hc;}
function paintProfile(t,last){
  const bd=boardOf(t), sc=scoreParts(t), rk=rankOf(t), cta=buildCta(t,last);
  const name=(bd&&bd.name)||t;
  const vc=bd&&bd.vc;
  document.title=t+' · '+name+' · BG Portfolio';
  const pass=bd?!!bd.gate_pass:null;
  const gateTxt=bd&&(bd.gate||((bd.gate_notes||[])[0]))||'';
  const gateHtml=bd?`<div class="gate-row"><span class="gate ${pass?'pass':'fail'}">${pass?'Passes the gate':'Fails the gate'}</span>${gateTxt?`<span class="muted">${esc(gateTxt)}</span>`:''}</div>`:'';
  const bits=sc?`<div class="scorebits">
    <div><small>Company · 60</small><b>${nfmt(sc.fund)}/60</b></div>
    <div><small>Chart · 30</small><b>${nfmt(sc.chart)}/30</b></div>
    <div><small>Mood · 10</small><b>${nfmt(sc.mood)}/10</b></div>
  </div>`:'';
  const left=`<section class="card scorehero">
    <h1>${bnBadge(t,true)}${esc(t)}${focusBadge(focusOf(t))}</h1><div class="co">${(String(name).toUpperCase()!==String(t).toUpperCase()?esc(name):'')+(bd&&bd.seat?((String(name).toUpperCase()!==String(t).toUpperCase()?' · ':'')+esc(bd.seat)):'')}</div>
    ${paintFairValue(t)}
    ${bnLine(t)}
    ${sc?`<div class="scoreline"><span class="scorebig">${nfmt(sc.score)}<small>/100</small></span>${rk?`<span class="rank">Overall #${rk.rank} of ${rk.n} <small>(board, by house score)</small></span>`:''}</div>${bits}`:`<p class="muted">No Conviction score on file for ${esc(t)} yet.</p>`}
    <div>${gateHtml}</div>
    ${vc?`<p class="vc-line"><b>${esc(vc.verdict)}.</b> ${esc(vc.line||'')}</p>`:`<p class="vc-line muted">No elite-VC write-up yet.</p>`}
  </section>`;
  const steps=cta.steps&&cta.steps.length?`<ol>${cta.steps.map(x=>`<li>${md(x)}</li>`).join('')}</ol>`:'';
  const right=`<section class="card cta-card">
    <h2>What to do now</h2>
    ${cta.kind==='idle'?`<p class="idle">${esc(cta.head)}</p>`:`<p class="lead">${esc(cta.head)} ${cta.pill}</p>${cta.why?`<p>${esc(cta.why)}</p>`:''}${steps}`}
  </section>`;
  $('#profile').innerHTML=left+right;
  paintBlurb(t,bd,sc);
  paintStrategies(t);}

function paintBlurb(t,bd,sc){
  const box=$('#blurbwrap');
  if(!bd&&!sc){box.hidden=true;box.innerHTML='';return;}
  const blurb=(bd&&(bd.why||bd.note))||(sc&&sc.action)||'';
  const hist=(HIST&&HIST[t])||[];
  const tech=bd&&bd.tech;
  const parts=[];
  if(bd&&bd.note&&bd.note!==blurb)parts.push(`<p>${esc(bd.note)}</p>`);
  if(bd&&bd.why&&bd.why!==blurb)parts.push(`<p>${esc(bd.why)}</p>`);
  if(bd&&bd.gate)parts.push(`<p><b>Buy gate.</b> ${esc(bd.gate)}</p>`);
  if(bd&&bd.gate_notes&&bd.gate_notes.length)parts.push(`<p><b>Gate notes.</b> ${esc(bd.gate_notes.join('; '))}.</p>`);
  if(sc&&sc.pillars){
    const p=sc.pillars;
    parts.push(`<h3>Score pillars (1–5)</h3><p>Business ${p.business} · Market size ${p.tam} · Crowd ${p.crowd} · Chart ${p.tech} · Mood/regime ${p.regime}. Company is Business + Market + Crowd (60). Chart is the technical pillar (30). Mood is the regime pillar (10).</p>`);
  }
  if(tech){
    const src=tech.src?` <span class="chart-only">${esc(tech.src)}</span>`:'';
    const row=(l,v)=>v==null||v===''?'':`<div><b>${esc(l)}.</b> ${esc(Array.isArray(v)?v.join(' · '):v)}</div>`;
    parts.push(`<h3>Chart checks <span class="chart-only">(chart only — not the company score)</span></h3>${src}
      ${row('Daily Money Line', tech.mlD&&(tech.mlD[0]+(tech.mlD[1]!=null?' at '+px(tech.mlD[1]):'')))}
      ${row('Weekly Money Line', tech.mlW&&(tech.mlW[0]+(tech.mlW[1]!=null?' at '+px(tech.mlW[1]):'')))}
      ${row('Daily Gemini', tech.gD)}
      ${row('Weekly Gemini', tech.gW)}
      ${row('RSI18 vs signal', tech.rsi!=null?(Number(tech.rsi).toFixed(1)+(tech.sig!=null?' vs '+Number(tech.sig).toFixed(1):'')):'')}`);
  }
  if(bd&&bd.vc&&bd.vc.full){
    const f=bd.vc.full;
    const html=typeof f==='string'?`<p>${esc(f)}</p>`:(Array.isArray(f)?f.map(x=>Array.isArray(x)&&x.length>=2?`<p><b>${esc(x[0])}.</b> ${esc(x[1])}</p>`:`<p>${esc(String(x))}</p>`).join(''):'');
    if(html)parts.push('<h3>Elite-VC analysis</h3>'+html);
  }
  if(hist.length){
    const rows=hist.slice().reverse().slice(0,8).map(h=>`<tr><td>${esc(h.date)}</td><td><b>${esc(h.score)}</b></td><td>${esc(h.action||'')}</td><td>${h.px!=null?px(h.px):''}</td></tr>`).join('');
    parts.push(`<h3>Score history</h3><table class="pos"><tr><th>Date</th><th>Score</th><th>Call</th><th>Price</th></tr>${rows}</table>`);
  }
  if(bd&&bd.mcap)parts.push(`<p><b>Market cap.</b> ${esc(bd.mcap)}</p>`);
  if(sc&&sc.as_of)parts.push(`<p class="note">Score as of ${esc(sc.as_of)}.</p>`);
  box.hidden=false;
  box.innerHTML=`<p>${esc(blurb||'No summary on file.')}</p>
    <details><summary>Full analysis and report</summary><div class="full">${parts.join('')||'<p class="muted">No deeper write-up on file.</p>'}</div></details>`;}

function paintPosition(t,ents,at,last){
  const holds=positionsFor(t);
  let html='';
  if(!holds.length) html='<p class="muted-block">Not held.</p>';
  else{
    const rows=holds.map(p=>{
      const kind=p.kind&&p.kind!=='stock'?` <span class="muted">${esc(p.kind)}${p.position_type?' · '+esc(p.position_type):''}</span>`:'';
      const cost=p.cost_basis==null?'<span class="muted">cost not on file</span>':money(p.cost_basis, Math.abs(p.cost_basis)>=10?2:4);
      const gap=p.basis_status==='incomplete_no_fills'?' <span class="muted">· fills incomplete</span>':'';
      return `<tr><td>${esc(p.acctName)}</td><td>${esc(p.symbol)}${kind}</td><td>${qtyTxt(p.qty)}</td><td>${cost}${gap}</td><td>${money(p.mv)}</td><td>${signed(p.uPnL)}${p.uPnL_pct!=null?` <span class="muted">(${p.uPnL_pct>0?'+':p.uPnL_pct<0?'−':''}${Math.abs(p.uPnL_pct).toFixed(1)}%)</span>`:''}</td></tr>`;
    }).join('');
    const totMv=holds.reduce((s,p)=>s+(+p.mv||0),0);
    const totP=holds.every(p=>p.uPnL==null)?null:holds.reduce((s,p)=>s+(+p.uPnL||0),0);
    html=`<div class="pos"><table><tr><th>Account</th><th>Symbol</th><th>Qty</th><th>Avg cost</th><th>Value</th><th>Unrealized P&amp;L</th></tr>${rows}
      <tr class="tot"><td colspan="4">Total</td><td>${money(totMv)}</td><td>${totP==null?'—':signed(totP)}</td></tr></table></div>`;
  }
  $('#position').innerHTML=html;
  // fills — reuse grouped()
  const matched={};((P&&P.entries)||[]).forEach(e=>(e.fills||[]).forEach(id=>matched[id]=e));
  const fl=grouped(t,at).sort((a,b)=>b.ts.localeCompare(a.ts)).slice(0,12);
  $('#fills').innerHTML=fl.map(f=>{const m=f.ids.map(i=>matched[i]).find(Boolean);return `<li>${esc(short(f.ts))}: <b>${esc(f.side)}</b> ${f.qty.toLocaleString('en-US',{maximumFractionDigits:4})} ${esc(f._kind==='perp'?'perp':f._kind==='option'?f.symbol:'')} @ ${f.n>1?'avg ':''}${px(f.price)} <span class="muted">${esc(f.account)}${f.n>1?' · '+f.n+' fills':''}</span>${m?` <span class="pill filled">${esc((KW[m.kind]||m.kind)+' '+px(m.price))}</span>`:' <span class="muted">· not tied to a plan</span>'}</li>`;}).join('')||'<li class="muted">No fills in the latest API window.</li>';
  const pn=pnlOf(t);
  const box=$('#namepnl');
  if(!pn){box.innerHTML='<p class="muted-block">No Levels P&amp;L numbers for this name yet.</p>';return;}
  const lv=pn.live_version||{};
  box.innerHTML=`<div class="pnlbits">
    <div><small>Projected (expected)</small><b>${signed(pn.projected_ev)}</b></div>
    <div><small>Best / worst</small><b>${signed(pn.projected_best)} / ${signed(pn.projected_worst)}</b></div>
    <div><small>Actual (API fills)</small><b>${signed(pn.actual_api)}</b></div>
    <div><small>Missed hypothetical</small><b>${signed(pn.missed_hypothetical)}</b></div>
    <div><small>Cost of plan changes</small><b>${signed(pn.cost_of_changes)}</b></div>
    <div><small>Levels</small><b>${esc(String(pn.planned||0))} planned · ${esc(String(pn.placed||0))} placed · ${esc(String(pn.filled||0))} filled</b></div>
  </div>
  <p class="note">${esc(pn.sleeve||'')} · ${esc((plainSet(lv.label)||'')+(lv.created?' · '+lv.created:''))} · ${esc(String(pn.versions||1))} plan version${pn.versions===1?'':'s'}.</p>
  <p><a href="pnl-plans.html">Open the Levels P&amp;L page</a></p>`;}

async function show(t){TK=t;hoverId=null;paintPicker();history.replaceState(null,'','?t='+encodeURIComponent(t));
  const raw=((P&&P.entries)||[]).filter(e=>e.ticker===t);
  const ents=withOpenOrders(t,raw);
  const bd=boardOf(t);
  const at=(raw[0]||{}).asset_type||(bd&&bd.cls==='crypto'?'crypto':'stock');AT=at;
  const lastHint={close:(bd&&bd.px),time:''};
  paintProfile(t,lastHint);
  const cd=await loadCandles(t,at);if(TK!==t)return;
  const daily=cd.bars;bars=TF==='W'?toWeekly(daily):daily;
  $('#src').textContent=(cd.src||'No candles')+(cd.baked?' · baked '+shortT(cd.baked):'')+'. Crypto days are UTC; stock days are ET sessions.';
  const last=daily[daily.length-1];
  $('#pxnow').innerHTML=last?`${esc(t)} <b>${px(last.close)}</b> <span class="muted">${esc(last.time)}</span>`:`${esc(t)} <span class="muted">No price history on file yet</span>`;
  $('#chhint').textContent=hintFor(t,ents,last);
  const ho=$('#chhover');if(ho)ho.innerHTML='<span class="muted">Hover a mark or a row in the list to see what that level is for.</span>';
  paintProfile(t,last||lastHint);
  if(!bars.length){
    clearChart();
    const el=$('#chart');
    if(el) el.innerHTML='<p class="muted" style="padding:28px 8px">No candles for this name yet. The plan and the rest of the profile are below.</p>';
    paintSide(t,ents,at,last);paintPosition(t,ents,at,last);
    return;
  }
  drawChart(t,ents,at,last);paintSide(t,ents,at,last);paintPosition(t,ents,at,last);}

function bind(){
  $('#tkpick').addEventListener('click',e=>{const b=e.target.closest('button[data-tk]');if(b)show(b.dataset.tk);});
  $('#top25').addEventListener('click',e=>{const b=e.target.closest('button[data-tk]');if(b){show(b.dataset.tk);const c=$('#profile');if(c&&window.innerWidth<760)c.scrollIntoView({behavior:'smooth'});}});
  $('#top25').addEventListener('toggle',e=>{const d=e.target;if(d.classList&&d.classList.contains('t25'))$('#top25').dataset.open=d.open?'1':'0';},true);
  $('#tf').addEventListener('click',e=>{const b=e.target.closest('button[data-tf]');if(!b)return;TF=b.dataset.tf;document.querySelectorAll('#tf button').forEach(x=>x.classList.toggle('on',x===b));show(TK);});
  $('#showold').addEventListener('change',()=>show(TK));
  $('#showperp').addEventListener('change',()=>show(TK));
  document.addEventListener('click',async e=>{const b=e.target.closest('[data-refresh]');if(!b)return;e.preventDefault();if(b.disabled)return;b.disabled=true;b.textContent='Refreshing…';try{await init();const t=new Date().toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});b.textContent='Reloaded '+t;}catch(err){b.textContent='Reload failed';}setTimeout(()=>{b.disabled=false;b.textContent='Refresh';},4000);});
  document.addEventListener('submit',e=>{const f=e.target.closest('form.tks');if(!f)return;e.preventDefault();const v=(f.q.value||'').trim().split(/\s/)[0].toUpperCase();
    if(!v)return;if((P&&P.entries.some(x=>x.ticker===v))||boardOf(v)||engineOf(v)||positionsFor(v).length)show(v);else location.href='ticker.html?tk='+encodeURIComponent(v);});}

async function init(){
  [P,B,R,HIST,ENG,PN,ST,VAL,BN,SC,GEM]=await Promise.all([get('plans.json'),get('book.json'),get('ranking.json'),get('score-history.json'),get('engine.json'),get('plan-pnl.json'),get('strategies.json'),get('values.json'),get('buynow-rank.json'),get('strategy-compare.json'),get('gemini-weekly-labels.json')]);
  const a=document.querySelector('[data-pagestamp]');if(a)a.textContent=B&&B.as_of_et?'Holdings as of '+B.as_of_et:(ENG&&ENG.as_of_et?'Engine as of '+ENG.as_of_et:'');
  if(typeof LightweightCharts==='undefined'){const c=$('#chart');if(c)c.innerHTML='<p class="muted">Chart library did not load. Try Refresh.</p>';}
  const list=tickers();const want=(qs.get('t')||qs.get('tk')||'').toUpperCase();
  const fl=list.slice().sort((a,b)=>(TIER_RANK[focusOf(a.t).tier]??4)-(TIER_RANK[focusOf(b.t).tier]??4));
  const start=want||TK||(fl[0]&&fl[0].t);
  if(!start){$('#profile').innerHTML='<section class="card">No names on file yet.</section>';return;}
  await show(start);}
bind();init();

window.__chartsDebug={
  ready(){return !!(chart&&series&&marks);}, loop(){return {loopOn,layoutTicks,lastSig:lastSig.slice(0,80)};},
  pane(){return paneBox();},
  marks(){return marks.filter(m=>m.price!=null).map(m=>{
    const lastI=Math.max(0,bars.length-1);
    const ts=chart.timeScale();
    let x=ts.logicalToCoordinate(m.L0);
    if(!(x!=null && !(x<=0 && m.L0>lastI))){
      const xa=ts.logicalToCoordinate(lastI), xb=ts.logicalToCoordinate(Math.max(0,lastI-10));
      if(xa!=null&&xb!=null&&lastI!==0){const pxPer=(xa-xb)/Math.max(1,lastI-Math.max(0,lastI-10));x=xa+(m.L0-lastI)*pxPer;}
    }
    const y=series.priceToCoordinate(m.price);
    return {id:m.id,price:m.price,L0:m.L0,old:!!m.old,_x:m._x,_y:m._y,xLib:x,yLib:y};
  });},
  layout(){lastSig='';layoutMarks();return this.marks();},
  getTimeRange(){return chart.timeScale().getVisibleLogicalRange();},
  setTimeRange(from,to){chart.timeScale().setVisibleLogicalRange({from,to});},
  setPriceMargins(top,bottom){chart.priceScale('right').applyOptions({autoScale:false,scaleMargins:{top,bottom}});}
};

})();
