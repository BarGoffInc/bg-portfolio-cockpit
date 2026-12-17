/* 2026-12-14e: one list. The per-row watchlist button is gone; every scored name is rescored every Sunday automatically. Excluded names show 'Not tracked'.
   BG Portfolio — ticker report + "Score any ticker" (2026-12-01a: overall rank is the
   ranking.json board order, same source as the Charts page. The Top 25 buy-now rank
   from buynow-rank.json is shown separately and labeled; it is not the overall rank.
   2026-11-22a: board names always lead with the
   Conviction score from ranking.json — never the in-browser chart check. The chart trend check is a
   small secondary line with no x/100 number. Off-board names keep a clearly labeled chart-only card.
   Live market data is fetched in the browser: stocks from TradingView's public screener (delayed ~15 min),
   crypto from Coinbase Exchange + CoinGecko. Rule: never invent a number. Anything we can't read shows "n/a". */
(function(){
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const NA='<span class="na">n/a</span>';
const px=v=>v==null||isNaN(v)?NA:v>=1000?'$'+Math.round(v).toLocaleString('en-US'):v>=100?'$'+(+v).toFixed(2):v>=1?'$'+(+v).toFixed(2):'$'+String(+(+v).toPrecision(3));
const k=(v,sign)=>{if(v==null||isNaN(v))return NA;const a=Math.abs(v);const s=a>=1e6?'$'+(a/1e6).toFixed(2)+'M':a>=1e3?'$'+(a/1e3).toFixed(a>=1e5?0:1)+'k':'$'+Math.round(a);return v<0?'−'+s:(sign&&v>0?'+'+s:s)};
const big=v=>{if(v==null||isNaN(v)||v<=0)return NA;return v>=1e12?'$'+(v/1e12).toFixed(2)+'T':v>=1e9?'$'+(v/1e9).toFixed(1)+'B':v>=1e6?'$'+(v/1e6).toFixed(0)+'M':'$'+Math.round(v).toLocaleString('en-US')};
const pc=(v,d)=>v==null||isNaN(v)?NA:(v<0?'−':v>0?'+':'')+Math.abs(+v).toFixed(d==null?1:d)+'%';
const pcc=v=>v==null||isNaN(v)?NA:`<span class="${v<0?'neg':v>0?'pos':''}">${pc(v)}</span>`;
const dist=(from,to)=>from&&to?(to/from-1)*100:null; // % move from `from` to `to`
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const md=d=>{const p=String(d).split('-');return MON[+p[1]-1]+' '+(+p[2])};
const etTime=d=>d.toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' ET';
const getJ=(u,o)=>fetch(u,o).then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.json();});
const getJT=(u,o,ms)=>{const ac=typeof AbortController!=='undefined'?new AbortController():null;const t=setTimeout(()=>ac&&ac.abort(),ms||8000);return getJ(u,Object.assign({},o||{},ac?{signal:ac.signal}:{})).finally(()=>clearTimeout(t));};
const retry=(f,n)=>f().catch(e=>n>0?new Promise(r=>setTimeout(r,600)).then(()=>retry(f,n-1)):Promise.reject(e));
const withTimeout=(p,ms)=>Promise.race([p,new Promise(r=>setTimeout(()=>r(null),ms))]);
const TV='https://scanner.tradingview.com/america/scan',CB='https://api.exchange.coinbase.com/products/',CG='https://api.coingecko.com/api/v3/';
const TIERS=[[75,'g','Full size (75+)'],[60,'a','Three-quarter size (60–74)'],[50,'n','Half-size starter (50–59)'],[0,'r','No new money (under 50)']];
const tierOf=v=>TIERS.find(t=>v>=t[0])||TIERS[3];
/* buckets: Pablo's target book (Nov 2026). Config only, never holdings. */
// Dec 14: roles come from the master plan (plan-config.json names, carried on v2data cards as role).
const ROLE_LABEL={core:'Core',board:'Active pick',kept:'Kept',waiting_on_adriano:'Waiting on Adriano',exiting:'Exiting',lottery:'Lottery',watch:'Watch',new:'New (planned)',short:'Short (planned)',pass:'Pass'};

/* ---------- indicators ---------- */
const sma=(c,n)=>{if(c.length<n)return null;let s=0;for(let i=c.length-n;i<c.length;i++)s+=c[i];return s/n;};
function rsiSeries(c,n){const out=[];if(c.length<=n)return out;let g=0,l=0;
  for(let i=1;i<=n;i++){const d=c[i]-c[i-1];if(d>0)g+=d;else l-=d;}g/=n;l/=n;out.push(l===0?100:100-100/(1+g/l));
  for(let i=n+1;i<c.length;i++){const d=c[i]-c[i-1];g=(g*(n-1)+Math.max(d,0))/n;l=(l*(n-1)+Math.max(-d,0))/n;out.push(l===0?100:100-100/(1+g/l));}return out;}
function fromSeries(cl,hi,lo){const rs=rsiSeries(cl,14),n=rs.length,H=(hi||cl).slice(-365),L=(lo||cl).slice(-365);
  return {sma50:sma(cl,50),sma200:sma(cl,200),rsi:n?rs[n-1]:null,rsiSig:n>=3?(rs[n-1]+rs[n-2]+rs[n-3])/3:null,hi52:Math.max(...H),lo52:Math.min(...L),days:cl.length,
    perfW:cl.length>7?dist(cl[cl.length-8],cl[cl.length-1]):null,perfM:cl.length>30?dist(cl[cl.length-31],cl[cl.length-1]):null};}

/* ---------- live data ---------- */
/* US stocks on any exchange (NASDAQ, NYSE, NYSE American/AMEX, NYSE Arca, Cboe, OTC) via TradingView's public screener.
   Returns {ok:true,data} | {ok:false,err:'notfound'|'network'}. Never throws. */
const SCOLS=['name','description','exchange','type','close','change','price_52_week_high','price_52_week_low','market_cap_basic','SMA50','SMA200','RSI','RSI[1]','RSI[2]','sector','earnings_release_next_date','Perf.W','Perf.1M','Perf.YTD','volume','average_volume_30d_calc','price_earnings_ttm',
  'industry','country','is_primary','total_revenue_ttm','total_revenue_yoy_growth_ttm','gross_margin_ttm','net_margin_ttm','free_cash_flow_ttm','cash_n_short_term_invest_fq','total_debt_fq','total_shares_outstanding_fundamental','float_shares_outstanding','price_sales_current','number_of_employees',
  'recommendation_mark','price_target_average','price_target_high','price_target_low','Recommend.All','beta_1_year','ATR','Perf.3M','Perf.6M','Perf.Y'];
const EXMAP={NYSEAMERICAN:'AMEX',NYSEMKT:'AMEX',NYSEARCA:'AMEX',ARCA:'AMEX',AMEX:'AMEX',NASDAQ:'NASDAQ',NYSE:'NYSE',OTC:'OTC',OTCMKTS:'OTC',OTCQX:'OTC',OTCQB:'OTC',PINK:'OTC',BATS:'CBOE',CBOE:'CBOE'};
function stockLive(q,ex){
  const variants=[q];if(/[-\/]/.test(q))variants.push(q.replace(/[-\/]/g,'.'));
  const body=JSON.stringify({filter:[{left:'name',operation:'in_range',right:variants}],columns:SCOLS,sort:{sortBy:'market_cap_basic',sortOrder:'desc'},range:[0,10]});
  return retry(()=>getJT(TV,{method:'POST',headers:{'Content-Type':'text/plain'},body},8000),1).then(j=>{
    const C={};SCOLS.forEach((c,i)=>C[c]=i);
    let rows=(j.data||[]).filter(x=>variants.includes(x.d[0])&&x.d[C.close]!=null);
    if(ex){const want=EXMAP[ex]||ex;const r2=rows.filter(x=>x.d[C.exchange]===want||x.s.split(':')[0]===want);if(r2.length)rows=r2;}
    // prefer the primary listing, then a non-OTC exchange, then the biggest market cap (rows are already cap-sorted)
    const rankRow=x=>(x.d[C.is_primary]?0:2)+(x.d[C.exchange]==='OTC'?1:0);
    rows.sort((a,b)=>rankRow(a)-rankRow(b));
    const row=rows[0];if(!row)return {ok:false,err:'notfound'};
    const d=row.d,g=c=>{const v=d[C[c]];return v==null||(typeof v==='number'&&isNaN(v))?null:v;};
    const R=[g('RSI'),g('RSI[1]'),g('RSI[2]')].filter(v=>v!=null),P=g('close');
    return {ok:true,data:{cls:'stock',name:g('description'),exch:row.s.split(':')[0],sym:row.s,px:P,chg:g('change'),hi52:g('price_52_week_high'),lo52:g('price_52_week_low'),mcap:g('market_cap_basic'),sma50:g('SMA50'),sma200:g('SMA200'),rsi:g('RSI'),rsiSig:R.length===3?(R[0]+R[1]+R[2])/3:null,
      sector:g('sector'),industry:g('industry'),country:g('country'),earn:g('earnings_release_next_date')?new Date(g('earnings_release_next_date')*1000):null,perfW:g('Perf.W'),perfM:g('Perf.1M'),perf3M:g('Perf.3M'),perf6M:g('Perf.6M'),perf1Y:g('Perf.Y'),perfY:g('Perf.YTD'),
      vol:g('volume')!=null&&P!=null?g('volume')*P:null,avgVol:g('average_volume_30d_calc')!=null&&P!=null?g('average_volume_30d_calc')*P:null,pe:g('price_earnings_ttm'),
      rev:g('total_revenue_ttm'),revG:g('total_revenue_yoy_growth_ttm'),gm:g('gross_margin_ttm'),nm:g('net_margin_ttm'),fcf:g('free_cash_flow_ttm'),cash:g('cash_n_short_term_invest_fq'),debt:g('total_debt_fq'),
      shares:g('total_shares_outstanding_fundamental'),float:g('float_shares_outstanding'),ps:g('price_sales_current'),emp:g('number_of_employees'),
      rec:g('recommendation_mark'),ptAvg:g('price_target_average'),ptHi:g('price_target_high'),ptLo:g('price_target_low'),tech:g('Recommend.All'),beta:g('beta_1_year'),atr:g('ATR'),
      src:'TradingView screener ('+row.s+', delayed ~15 min)',chgLabel:'Today'}};
  }).catch(()=>({ok:false,err:'network'}));}
function coinbaseLive(q){
  const now=Math.floor(Date.now()/1000),day=86400,iso=s=>new Date(s*1000).toISOString(),CBPROD={LIT:'LIGHTER',JUP:'JUPITER'} /* Dec 17: Coinbase LIT-USD / JUP-USD are old delisted tokens, not Lighter / Jupiter */,P=encodeURIComponent(CBPROD[q]||q)+'-USD';
  const u=(a,b)=>CB+P+'/candles?granularity=86400&start='+iso(a)+'&end='+iso(b);
  return Promise.all([retry(()=>getJT(u(now-299*day,now)),1),getJT(u(now-400*day,now-300*day)).catch(()=>[]),getJT(CB+P+'/stats').catch(()=>null)]).then(([a,b2,st])=>{
    const m={};a.concat(b2).forEach(c=>m[c[0]]=c);const rows=Object.values(m).sort((x,y)=>x[0]-y[0]);if(rows.length<20)return null;
    const cl=rows.map(c=>c[4]),f=fromSeries(cl,rows.map(c=>c[2]),rows.map(c=>c[1]));
    const last=st&&st.last?+st.last:cl[cl.length-1],open=st&&st.open?+st.open:null;
    return Object.assign(f,{cls:'crypto',px:last,chg:open?dist(open,last):null,chgLabel:'24h',vol:st&&st.volume?+st.volume*last:null,src:'Coinbase Exchange ('+(CBPROD[q]||q)+'-USD)'});
  }).catch(()=>null);}
const CGID={BTC:'bitcoin',ETH:'ethereum',SOL:'solana',XRP:'ripple',HYPE:'hyperliquid',UNI:'uniswap',DRIFT:'drift-protocol',LIT:'lighter',NEAR:'near',RENDER:'render-token',SUI:'sui',TAO:'bittensor',ZEC:'zcash',AKT:'akash-network',VVV:'venice-token',SPX:'spx6900',SPX6900:'spx6900',LINK:'chainlink',ENA:'ethena',ASTER:'aster-2',MORPHO:'morpho',PUMP:'pump-fun',JUP:'jupiter-exchange-solana',CAKE:'pancakeswap-token',DRV:'derive',FET:'fetch-ai',SEI:'sei-network',VIRTUAL:'virtual-protocol',BP:'backpack'}; // Dec 17: look coins up by CoinGecko id, so copycat tokens with the same symbol (e.g. based-spx6900) are never used
function geckoMarket(q){
  const id=CGID[String(q).toUpperCase()];
  if(id)return retry(()=>getJT(CG+'coins/markets?vs_currency=usd&ids='+encodeURIComponent(id)),1).then(L=>{const c=(L||[])[0];if(!c)return null;return {id:c.id,name:c.name,rank:c.market_cap_rank,mcap:c.market_cap,fdv:c.fully_diluted_valuation,px:c.current_price,chg:c.price_change_percentage_24h,vol:c.total_volume,ath:c.ath,athChg:c.ath_change_percentage};}).catch(()=>null);
  return retry(()=>getJT(CG+'coins/markets?vs_currency=usd&symbols='+encodeURIComponent(q.toLowerCase())+'&include_tokens=top'),1).then(L=>{
    const c=(L||[]).filter(x=>String(x.symbol).toUpperCase()===q).sort((a,b)=>(a.market_cap_rank||1e9)-(b.market_cap_rank||1e9))[0];if(!c)return null;
    return {id:c.id,name:c.name,rank:c.market_cap_rank,mcap:c.market_cap,fdv:c.fully_diluted_valuation,px:c.current_price,chg:c.price_change_percentage_24h,vol:c.total_volume,ath:c.ath,athChg:c.ath_change_percentage};
  }).catch(()=>null);}
function geckoChart(id){return retry(()=>getJT(CG+'coins/'+encodeURIComponent(id)+'/market_chart?vs_currency=usd&days=365&interval=daily'),1).then(m=>{const cl=(m.prices||[]).map(p=>p[1]);return cl.length<20?null:fromSeries(cl);}).catch(()=>null);}
function cryptoLive(q,strict){
  return Promise.all([coinbaseLive(q),geckoMarket(q)]).then(([cb,g])=>{
    if(g&&strict&&!(g.rank&&g.rank<=300))g=null; // avoid copycat tokens when a stock shares the ticker
    if(cb){if(g){cb.mcap=g.mcap;cb.fdv=g.fdv;cb.rank=g.rank;cb.ath=g.ath;cb.athChg=g.athChg;cb.name=g.name;cb.src+=' · market cap from CoinGecko ('+g.id+')';}return cb;}
    if(!g)return null;
    return geckoChart(g.id).then(f=>Object.assign(f||{},{cls:'crypto',name:g.name,px:g.px,chg:g.chg,chgLabel:'24h',mcap:g.mcap,fdv:g.fdv,rank:g.rank,vol:g.vol,ath:g.ath,athChg:g.athChg,src:'CoinGecko ('+g.id+(g.rank?', rank #'+g.rank:'')+')'}));
  });}
function liveFor(q,cls,ex){
  // returns live data, or {cls:'none',why:...} so the page can say exactly what failed (never invents numbers)
  if(/[^A-Z0-9.\-\/]/.test(q))return Promise.resolve({cls:'none',why:'not a valid ticker'});
  const st=()=>stockLive(q,ex);
  const fail=why=>({cls:'none',why});
  if(cls==='stock'||cls==='etf')return st().then(r=>r.ok?r.data:fail(r.err==='network'?'the TradingView screener did not answer':'TradingView has no US listing for '+q));
  if(cls==='crypto')return cryptoLive(q.replace(/-?(USD|USDT|USDC)$/,'')||q,false).then(c=>c||fail('neither Coinbase nor CoinGecko has '+q));
  // unknown: US stock first (any exchange incl. OTC), then crypto. If the stock feed is down, only accept a top-300 coin.
  return st().then(r=>{if(r.ok)return r.data;
    return cryptoLive(q.replace(/-(USD|USDT|USDC)$/,''),r.err==='network').then(c=>c||fail(r.err==='network'?'the TradingView screener did not answer and no major coin uses this symbol':'no US stock or coin found for '+q));});
}

/* ---------- live chart check (same 5 checks as the Ranking page quick score) ---------- */
function quick(m){
  const C=[],dd=m.hi52&&m.px?dist(m.hi52,m.px):null,add=(l,ok,p,mx,d)=>C.push({l,ok,pts:ok?p:0,max:ok==null?0:mx,d});
  add('Above its 200-day average',m.sma200==null?null:m.px>m.sma200,30,30,m.sma200==null?'not enough history':'200-day '+px(m.sma200)+' · price '+pc(dist(m.sma200,m.px))+' vs it');
  add('Above its 50-day average',m.sma50==null?null:m.px>m.sma50,20,20,m.sma50==null?'not enough history':'50-day '+px(m.sma50)+' · price '+pc(dist(m.sma50,m.px))+' vs it');
  add('50-day above 200-day (uptrend)',m.sma50==null||m.sma200==null?null:m.sma50>m.sma200,15,15,m.sma50==null||m.sma200==null?'not enough history':m.sma50>m.sma200?'yes':'no');
  add('Momentum turning up (RSI14 over its 3-day avg)',m.rsi==null||m.rsiSig==null?null:m.rsi>m.rsiSig,15,15,m.rsi==null?'n/a':m.rsi.toFixed(1)+' vs '+(m.rsiSig==null?'n/a':m.rsiSig.toFixed(1))+(m.rsi<30?' · washed out':m.rsi>70?' · overheated':''));
  const hp=dd==null?0:dd>=-10?20:dd>=-25?12:dd>=-50?5:0;
  C.push({l:'Near its 52-week high',ok:dd==null?null:hp>=12,pts:hp,max:dd==null?0:20,d:dd==null?'n/a':'high '+px(m.hi52)+' · '+pc(dd)+' from it'});
  let p=0,mx=0;C.forEach(c=>{p+=c.pts;mx+=c.max;});return {score:mx?Math.round(p/mx*100):null,checks:C,avail:C.filter(c=>c.max).length};}

/* ---------- score history ---------- */
function histChart(L){
  if(!L||!L.length)return '<p class="note">No score history yet. The weekly rescore adds a point every week.</p>';
  const W=600,H=150,l=30,r=12,t=10,b=24,n=L.length,X=i=>n===1?(l+W-r)/2:l+i*(W-l-r)/(n-1),Y=v=>t+(100-v)/100*(H-t-b);
  let g='';[[75,'g'],[60,'a'],[50,'n']].forEach(z=>{g+=`<line class="tier ${z[1]}" x1="${l}" x2="${W-r}" y1="${Y(z[0])}" y2="${Y(z[0])}"/><text class="ax" x="${l-5}" y="${Y(z[0])+4}" text-anchor="end">${z[0]}</text>`;});
  const P=L.map((x,i)=>[X(i),Y(x.score)]);if(n>1)g+=`<polyline class="ln" points="${P.map(q=>q[0].toFixed(1)+','+q[1].toFixed(1)).join(' ')}"/>`;
  L.forEach((x,i)=>{g+=`<circle class="pt ${tierOf(x.score)[1]}" cx="${P[i][0].toFixed(1)}" cy="${P[i][1].toFixed(1)}" r="4"><title>${esc(md(x.date)+': '+x.score+' · '+x.action)}</title></circle><text class="ax" x="${P[i][0].toFixed(1)}" y="${H-6}" text-anchor="middle">${md(x.date)}</text>`;});
  return `<svg class="hist" viewBox="0 0 ${W} ${H}" role="img" aria-label="Score over time">${g}</svg>`;}
function histTable(L){
  if(!L||!L.length)return '';const f=v=>v==null?'n/a':String(+(+v).toFixed(2));
  return `<table class="rk"><tr><th>Week of</th><th>Score</th><th>Business</th><th>Market</th><th>Crowd</th><th>Chart</th><th>Mood</th><th>Call</th><th>Price</th></tr>${L.slice().reverse().map(x=>`<tr><td>${md(x.date)}</td><td><b>${x.score}</b></td><td>${f(x.B)}</td><td>${f(x.T)}</td><td>${f(x.C)}</td><td>${f(x.X)}</td><td>${f(x.R)}</td><td>${esc(x.action||'')}</td><td>${px(x.px)}</td></tr>`).join('')}</table>`;}
function wkDelta(L){if(!L||!L.length)return null;const last=L[L.length-1];for(let i=L.length-2;i>=0;i--){if((Date.parse(last.date)-Date.parse(L[i].date))/864e5>=6)return {d:last.score-L[i].score,since:L[i].date};}
  return L.length>1?{d:last.score-L[0].score,since:L[0].date}:{d:null,since:last.date};}

/* ---------- pillars ---------- */
const PIL=[['business','Business strength','Revenue, growth, margins and how real the product is.'],['tam','Market size & runway','How big the market is and how far it can grow from here.'],
  ['crowd','Crowd cycle','Early beats crowded: 5 = few people own it yet, 1 = everyone already does.'],['tech','Chart','Money Line trend (daily and weekly), Gemini signals and momentum.'],
  ['regime','Fits today\'s market','Whether the current stock or crypto market mood supports buying it now.']];
const rate=v=>v>=4.5?'very strong':v>=3.5?'strong':v>=2.5?'average':v>=1.5?'weak':'very weak';

/* ---------- main ---------- */
window.BGReport=function(ctx){
  const {b,rk,v2,cards,board,grp,book,norm,venOf,main}=ctx;
  const raw=(new URLSearchParams(location.search).get('tk')||'').trim().toUpperCase().replace(/^\$/,'');
  const exm=raw.match(/^([A-Z]+):(.+)$/),exIn=exm?exm[1]:null,q=(exm?exm[2]:raw).replace(/^\$/,'');
  const forceCls=(new URLSearchParams(location.search).get('type')||'').toLowerCase();
  const ranked=(rk.board||[]).slice();
  const bnOf=t=>{const BN=window.__BN||{};return ((BN.top||[]).find(x=>x.t===t)||(BN.rest||[]).find(x=>x.t===t)||null);};
  const bnCell=t=>{const r=bnOf(t),n=(window.__BN||{}).top_n||25;if(r&&r.rank)return `<span title="Top 25 buy-now rank #${r.rank} of ${n} (should make us money if we buy now — not the overall board rank)">Buy-now #${r.rank}</span>`;
    if(r&&r.top_block)return `<span class="muted" title="${esc(r.top_block)}">not in Top 25</span>`;
    return `<span class="muted">—</span>`;};
  const scorer=(big)=>`<form class="tks tkbig${big?' xl':''}" role="search" autocomplete="off"><input name="q" placeholder="Type any stock or crypto ticker, e.g. TSLA, NVDA, ZEC" aria-label="Score a ticker" autocapitalize="characters" spellcheck="false" enterkeyhint="search" value="${esc(q)}"/><button type="submit">Score it</button><ul class="sug" hidden></ul></form>`;
  let NOTRK=new Set();
  const paintBoard=HIST=>{
    main.innerHTML=`<section class="card wide scorehero"><h1>Score any ticker</h1><p class="lead">Type a stock or crypto symbol. Names on our board get the full Conviction score and report; anything else gets a chart trend check, which is not a Conviction score.</p>${scorer(true)}</section>
<section class="card wide"><h2>The board · ${ranked.length} names scored</h2><p class="muted">Overall # is the house score order from ranking.json (same number as on Charts). The Top 25 “should make us money if we buy now” column is a separate buy-now rank — only scores of 60+, and house-rejected names are left out. Last full score ${esc(rk.as_of||'n/a')}. Tap a name for its Charts profile.</p>
<p class="note"><b>Every name here is rescored automatically every Sunday.</b></p>
<table class="rk lb"><tr><th>Overall #</th><th>Name</th><th>Score</th><th>Buy-now</th><th>Week</th><th>Call</th><th>Bucket</th><th>Owned</th></tr>${ranked.map((x,i)=>{const w=wkDelta(HIST[x.tk]);return `<tr><td>${i+1}</td><td><a href="charts.html?t=${encodeURIComponent(x.tk)}"><b>${esc(x.tk)}</b></a> ${x.name&&String(x.name).trim().toUpperCase()!==String(x.tk).trim().toUpperCase()?'<span class="muted">'+esc(x.name)+'</span>':''}${NOTRK.has(String(x.tk).toUpperCase())?' <span class="muted">Not tracked</span>':''}</td><td><i class="dot2 ${tierOf(x.score)[1]}"></i><b>${x.score}</b></td><td>${bnCell(x.tk)}</td><td>${w&&w.d!=null?pcN(w.d):'<span class="muted">new</span>'}</td><td>${esc(x.action)}</td><td>${esc(bucketOf(x.tk,cards[x.tk]||{},x))}</td><td>${esc(x.held)}</td></tr>`}).join('')}</table></section>`;
    ctx.bindSearch();};
  Promise.all([
    getJ('score-history.json?_='+Date.now()).catch(()=>({})),
    getJ('buynow-rank.json?_='+Date.now()).catch(()=>null),
    getJ('watchlist.json?_='+Date.now()).catch(()=>null)
  ]).then(([HIST,BN,WLJ])=>{HIST=HIST||{};NOTRK=new Set(((WLJ&&WLJ.excluded)||[]).map(l=>String(l).trim().split(/\s/)[0].toUpperCase()).filter(Boolean));window.__BN=BN||{};
  if(!q){paintBoard(HIST);return;}
  main.innerHTML=`<section class="card wide">${scorer(false)}<p class="muted" style="margin-top:12px">Building the ${esc(q)} report: reading the board and fetching live prices…</p></section>`;
  const t=Object.keys(cards).find(x=>x.toUpperCase()===q)||Object.keys(board).find(x=>x.toUpperCase()===q)||null;
  const c=t?cards[t]||{}:{},bd=t?board[t]||{}:{},key=t||q;
  const clsKnown=forceCls||bd.cls||(c.asset_type==='crypto_subnet'?'subnet':c.asset_type)||null;
  const p0=clsKnown==='subnet'?Promise.resolve(null):liveFor(key,clsKnown,exIn);
  withTimeout(p0,25000).then(x=>x||{cls:'none',why:'the live feeds timed out'}).then(L=>render(t,c,bd,key,L,HIST[key]||null)).catch(()=>render(t,c,bd,key,null,HIST[key]||null));
  });

  function pcN(d){return `<span class="${d>0?'pos':d<0?'neg':''}">${d>0?'+':d<0?'−':'±'}${Math.abs(d)}</span>`;}
  function bucketOf(T,c,bd){
    if(c&&c.role&&ROLE_LABEL[c.role])return ROLE_LABEL[c.role];
    if(c&&c.status==='retired')return 'Retired';
    if((c&&c.ticker)||bd.tk)return 'Watch';return 'Not on our board';}

  function render(t,c,bd,key,L,H){
    const LF=L&&L.cls==='none'?L.why:null;if(L&&L.cls==='none')L=null;
    const retryBar=`<p class="note">Wrong asset or feed hiccup? <a href="ticker.html?tk=${encodeURIComponent(key)}&type=stock">Score ${esc(key)} as a stock</a> · <a href="ticker.html?tk=${encodeURIComponent(key)}&type=crypto">as a crypto</a> · <a href="#" data-refresh>retry</a></p>`;
    const onBoard=!!(bd&&bd.tk), hasCard=!!(c&&c.ticker);
    // holdings: every position whose normalized symbol (or option underlying) matches
    const rows=[];Object.entries(b.positions||{}).forEach(([acc,lst])=>(lst||[]).forEach(x=>{const n=norm(x.symbol);if(n===key||n===key+' option')rows.push([acc,x]);}));
    const mvSum=rows.reduce((s,[,x])=>s+(x.mv||0),0),upKnown=rows.filter(([,x])=>x.uPnL!=null),upSum=upKnown.reduce((s,[,x])=>s+x.uPnL,0);
    const costSum=upKnown.reduce((s,[,x])=>s+(x.cost_total!=null?x.cost_total:(x.mv||0)-x.uPnL),0);
    const held=rows.length>0&&Math.abs(mvSum)>0.5;
    const price=L&&L.px!=null?L.px:(bd.px!=null?bd.px:(rows.find(([,x])=>x.kind!=='option'&&x.mark)||[])[1]?.mark??null);
    const priceSrc=L&&L.px!=null?'live':bd.px!=null?'board':'book';
    const name=(c.name||bd.name||(L&&L.name)||'');
    const cls=(L&&L.cls)||bd.cls||c.asset_type||'n/a';
    const bucket=bucketOf(key,c,bd);
    const te=bd.tech||{}, lad=c.ladder||[], so=(c.scale_out||[]).filter(s=>s.price), stop=c.disaster_stop||{}, bl=bd.ladder||{};
    const Q=L?quick(L):null;
    const regime=(rk.regime||{})[cls==='crypto'||cls==='subnet'?'crypto':'stock']||null;
    const wk=wkDelta(H), rank=onBoard?ranked.findIndex(x=>x.tk===key)+1:0;
    const flags=(rk.seat_flags||{})[key]||{};

    /* verdict */
    let V,vc='',why=[];
    const top=lad.length?lad[0].price:null,bot=lad.length?lad[lad.length-1].price:null;
    const ez=bl.entry||null;
    const inZone=price!=null&&((top&&price<=top*1.02)||(ez&&price<=ez[1]*1.02));
    const zoneTxt=top?px(bot)+'–'+px(top):ez?px(ez[0])+'–'+px(ez[1]):null, zoneTop=top||(ez&&ez[1]);
    if(!onBoard&&!hasCard){V='Not scored yet';vc='mut';why.push(Q&&Q.avail?`No Conviction score yet — this name is not on the board. The chart trend check below is a live price snapshot (${Q.avail} of 5 checks had data), not a Conviction score, and not a buy signal.`:'No live data: '+esc(LF||'the live feeds returned nothing')+'.');why.push('Ask Conviction for a full score. Once it is scored, it is rescored every Sunday automatically.');}
    else if(c.on_hold||flags.on_hold){V='Wait · on hold';vc='hold';why.push('On hold: '+(flags.note||'no buys for now')+'.');}
    else if(c.status==='retired'){V='Avoid';vc='neg';why.push('Retired from the plan: no new money.');}
    else if(/^Fail/.test(bd.legit||'')){V='Avoid';vc='neg';why.push('Fails our legitimacy gate: '+bd.legit.replace(/^Fail:\s*/,'')+'.');}
    else if(c.exit_band){V='Sell into strength';vc='neg';why.push(`Sell into ${px(c.exit_band[0])}–${px(c.exit_band[1])}${c.keep_qty?', keep '+esc(c.keep_qty):''}.`+(price?` Now ${px(price)} (${pc(dist(price,c.exit_band[0]))} to the band).`:''));}
    else if(bd.action==='Cut'){V='Sell';vc='neg';why.push('The board says cut it.');}
    else if(bd.action==='Trim'){V='Sell part';vc='neg';why.push('The board says trim into strength.');}
    else if(c.status==='lottery_hold'||(bucket==='Lottery'&&held&&!lad.length)){V='Hold · lottery ticket';vc='hold';why.push('No adds and no sell prompts. We only flag a big upside move.');}
    else if(c.status==='exit_only'){V='Hold · no adds';vc='';why.push('On the no-add list: ride what we own.'+(so[0]?' First trim near '+px(so[0].price)+'.':''));}
    else if(onBoard&&bd.score<50){V='Avoid for now';vc='neg';why.push(`Score ${bd.score} is under 50: no new money.`);}
    else if(zoneTxt&&inZone&&c.status&&c.status!=='active_ladder'){V='Watch · in its zone';vc='';why.push(`Price ${px(price)} is inside the ${zoneTxt} watch zone, but this is a watch name, not a buying seat: it needs a full score and its gate${bd.gate?' ('+esc(bd.gate)+')':' (a Gemini Buy)'} before any money goes in.`);}
    else if(zoneTxt&&inZone){V='Buy zone';vc='go';why.push(`Price ${px(price)} is in the ${zoneTxt} buy zone. Buy in steps only when the gate is met${bd.gate?': '+esc(bd.gate):' (a Gemini Buy)'}.`);}
    else if(zoneTxt){V='Wait for the dip';vc='';why.push(`Buy zone ${zoneTxt}; price ${px(price)} is ${pc(dist(zoneTop,price))} above the top of it.`+(bd.gate?' Gate: '+esc(bd.gate)+'.':''));}
    else {V='Wait · watching';vc='';why.push('On the watch list with no buy levels set yet.'+(bd.gate?' Gate: '+esc(bd.gate)+'.':''));}
    if(priceSrc!=='live'&&zoneTxt)why.push(`Live price n/a: the zone check uses the ${priceSrc==='board'?'board price from '+esc(rk.as_of||'the last rescore'):'book mark from '+esc(b.as_of_et||'the last refresh')}, so confirm the price before acting.`);
    if(onBoard)why.push(`Score ${bd.score}/100 → ${tierOf(bd.score)[2].toLowerCase()}.`);
    if(regime&&(onBoard||hasCard)&&!/^Avoid|^Sell/.test(V))why.push(`${cls==='crypto'||cls==='subnet'?'Crypto':'Stock'} market: ${esc(regime.state)}. ${esc(regime.size||'')}`);

    /* market data */
    const range=(L&&L.lo52!=null&&L.hi52!=null&&price!=null)?`<div class="rng"><span>${px(L.lo52)}</span><span class="bar"><i style="left:${Math.max(0,Math.min(100,(price-L.lo52)/((L.hi52-L.lo52)||1)*100)).toFixed(0)}%"></i></span><span>${px(L.hi52)}</span></div>`:NA;
    const mcap=L&&L.mcap?big(L.mcap):(bd.mcap?esc(bd.mcap)+' <small>(board, '+esc(rk.as_of||'')+')</small>':NA);
    const cell=(l,v,s)=>`<div><small>${l}</small><b>${v}</b>${s?`<small>${s}</small>`:''}</div>`;
    const mkt=`<div class="kv kv6">${cell('Price',px(price),priceSrc==='live'?'live':priceSrc==='board'?'board price, '+esc(rk.as_of||''):'book mark, '+esc(b.as_of_et||''))}${cell((L&&L.chgLabel)||'Change',L?pcc(L.chg):NA)}${cell('Market cap',mcap,L&&L.rank?'rank #'+L.rank:'')}
${cell('From 52-week high',L&&L.hi52&&price?pcc(dist(L.hi52,price)):NA)}${cell('1 week',L?pcc(L.perfW):NA)}${cell('1 month',L?pcc(L.perfM):NA)}</div>
<div class="mrow"><div><small>52-week range</small>${range}</div><div><small>Volume today</small><b>${L&&L.vol?big(L.vol):(bd.vol?esc(bd.vol)+' <small>(board)</small>':NA)}</b></div>
${L&&L.cls==='stock'?`<div><small>P/E (trailing)</small><b>${L.pe?(+L.pe).toFixed(0)+'×':NA}</b></div><div><small>Year to date</small><b>${pcc(L.perfY)}</b></div><div><small>Next earnings (TradingView)</small><b>${L.earn?L.earn.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):NA}</b></div><div><small>Sector</small><b>${L.sector?esc(L.sector):NA}</b></div>`:''}
${L&&L.cls==='crypto'?`<div><small>All-time high</small><b>${L.ath?px(L.ath):NA}</b>${L.athChg!=null?`<small>${pc(L.athChg)} from it</small>`:''}</div><div><small>Fully diluted value</small><b>${L&&L.fdv?big(L.fdv):NA}</b></div>`:''}</div>
<p class="note">Source: ${L?esc(L.src)+' · fetched '+etTime(new Date()):'live data n/a: '+esc(LF||'not available for this symbol')}.${L&&L.sym?` <a href="https://www.tradingview.com/symbols/${esc(L.sym.replace(':','-'))}/" target="_blank" rel="noopener">Open chart on TradingView ↗</a>`:''}</p>${L?'':retryBar}`;

    /* live business snapshot + Street view (stocks only, straight from the screener; blanks stay n/a) */
    const num=(v,d)=>v==null||isNaN(v)?NA:(+v).toLocaleString('en-US',{maximumFractionDigits:d==null?0:d});
    const recTxt=v=>v==null?NA:(v<=1.5?'Strong buy':v<=2.5?'Buy':v<=3.5?'Hold':v<=4.5?'Sell':'Strong sell')+` <small>(${(+v).toFixed(2)} on 1–5)</small>`;
    const techTxt=v=>v==null?NA:`<b class="${v<-0.1?'neg':v>0.1?'pos':''}">${v<=-0.5?'Strong sell':v<-0.1?'Sell':v<=0.1?'Neutral':v<0.5?'Buy':'Strong buy'}</b> <small>(${(+v).toFixed(2).replace('-','−')} on −1…+1)</small>`;
    const runway=L&&L.cls==='stock'&&L.fcf!=null&&L.fcf<0&&L.cash!=null?L.cash/-L.fcf:null;
    const fund=L&&L.cls==='stock'&&(L.rev!=null||L.rec!=null||L.fcf!=null||L.cash!=null)?`<div class="kv kv6">${cell('Revenue (12 mo)',big(L.rev),L.revG!=null?pc(L.revG)+' vs a year ago':'growth n/a')}${cell('Gross margin',L.gm!=null?pc(L.gm).replace(/^\+/,''):NA)}${cell('Net margin',L.nm!=null?pcc(L.nm):NA)}
${cell('Free cash flow (12 mo)',L.fcf!=null?`<span class="${L.fcf<0?'neg':'pos'}">${L.fcf<0?'−':''}${big(Math.abs(L.fcf))}</span>`:NA,runway!=null?'cash covers ~'+(runway>=10?'10+':runway.toFixed(1))+' yrs of burn':'')}${cell('Cash',big(L.cash))}${cell('Debt',L.debt===0?'$0':big(L.debt))}</div>
<div class="mrow"><div><small>Price / sales</small><b>${L.ps!=null?(+L.ps).toFixed(1)+'×':NA}</b></div><div><small>Shares out</small><b>${L.shares?num(L.shares/1e6,1)+'M':NA}</b></div><div><small>Float</small><b>${L.float?num(L.float/1e6,1)+'M':NA}</b></div><div><small>Employees</small><b>${num(L.emp)}</b></div><div><small>Industry</small><b>${L.industry?esc(L.industry):NA}</b></div><div><small>Country</small><b>${L.country?esc(L.country):NA}</b></div></div>
<h3>Street & technicals</h3><table class="kvt"><tr><td>Analyst consensus</td><td>${recTxt(L.rec)}</td></tr>
<tr><td>Average price target</td><td>${L.ptAvg!=null?px(L.ptAvg)+(price?` <small>(${pc(dist(price,L.ptAvg))} from here)</small>`:''):NA}${L.ptLo!=null&&L.ptHi!=null?` · range ${px(L.ptLo)}–${px(L.ptHi)}`:''}</td></tr>
<tr><td>TradingView technical rating</td><td>${techTxt(L.tech)}</td></tr>
<tr><td>3 / 6 / 12 months</td><td>${pcc(L.perf3M)} / ${pcc(L.perf6M)} / ${pcc(L.perf1Y)}</td></tr>
<tr><td>Beta (1 yr) · daily range (ATR14)</td><td>${L.beta!=null?(+L.beta).toFixed(2):NA} · ${L.atr!=null&&price?px(L.atr)+' <small>('+(L.atr/price*100).toFixed(1)+'% a day)</small>':NA}</td></tr>
<tr><td>Avg daily $ volume (30d)</td><td>${L.avgVol?big(L.avgVol):NA}</td></tr></table>
<p class="note">From the TradingView screener (company filings + analyst data, delayed). Blank fields show n/a; nothing is estimated. Analyst targets are the Street's, not ours.</p>`:'';

    /* trend & signals */
    const mlTxt=x=>{if(!x||x[0]==='n/a')return NA;const st=x[0]==='bull*'?'Up (at risk)':x[0]==='bull'?'Up':'Down';return `<b class="${x[0]==='bear'?'neg':'pos'}">${st}</b> · flips at ${px(x[1])}${price?` <small>(price ${pc(dist(x[1],price))} vs it)</small>`:''}`;};
    const gem=s=>!s?NA:s==='unreadable'?'<span class="na">n/a (label not readable)</span>':esc(s);
    const desk=!!(te.mlD||te.mlW||te.gD||te.gW||te.rsi!=null);
    const sig=`<table class="kvt">
${desk?`<tr><td>Money Line · daily</td><td>${mlTxt(te.mlD)}</td></tr><tr><td>Money Line · weekly</td><td>${mlTxt(te.mlW)}</td></tr>
<tr><td>Gemini · daily</td><td>${gem(te.gD)}</td></tr><tr><td>Gemini · weekly</td><td>${gem(te.gW)}</td></tr>${te.gWhist?`<tr><td>Last weekly Buy</td><td>${gem(te.gWhist)}</td></tr>`:''}
<tr><td>RSI18 vs signal (desk)</td><td>${te.rsi!=null?(+te.rsi).toFixed(1)+' vs '+(te.sig!=null?(+te.sig).toFixed(1):'n/a')+(te.sig!=null?(te.rsi>te.sig?' · momentum turning up':' · momentum still down'):''):NA}</td></tr>`:`<tr><td>Money Line / Gemini (desk read)</td><td>${NA} <small>not read for this symbol yet: ask Conviction to chart it</small></td></tr>`}
<tr><td>RSI14 (live)</td><td>${L&&L.rsi!=null?L.rsi.toFixed(1)+(L.rsi<30?' · oversold':L.rsi>70?' · overbought':''):NA}</td></tr>
<tr><td>50-day / 200-day avg (live)</td><td>${L&&(L.sma50||L.sma200)?(L.sma50?px(L.sma50):NA)+' / '+(L.sma200?px(L.sma200):NA):NA}</td></tr></table>
<p class="note">Money Line and Gemini come from the desk's TradingView read${te.src?' ('+esc(te.src)+')':''}${desk?'':' — none on file for this symbol'}. Live averages and RSI14 come from the price feed.</p>`;
    const qk=Q?`<ul class="checks">${Q.checks.map(x=>`<li class="${x.ok==null?'na':x.ok?'ok':'no'}"><span class="mk">${x.ok==null?'–':x.ok?'✓':'✗'}</span><span>${esc(x.l)}<small>${esc(x.d)}</small></span><span class="pts">${x.max?x.pts+'/'+x.max:'n/a'}</span></li>`).join('')}</ul>`:'<p class="note">No live price history, so no chart check.</p>';

    /* score breakdown */
    let scoreSec='';
    if(onBoard){const w=rk.weights||{},P=bd.pillars||{};
      const bn=bnOf(key), bnTxt=bn&&bn.rank?` · Buy-now #${bn.rank} of ${(window.__BN||{}).top_n||25} (should make us money if we buy now)`:(bn&&bn.top_block?` · not in the Top 25 buy-now list (${esc(bn.top_block)})`:'');
      scoreSec=`<section class="card wide"><h2>Why it scores ${bd.score}</h2><p class="lead">${bd.score}/100 · overall #${rank} of ${ranked.length} on the board, by house score${bnTxt} · ${tierOf(bd.score)[2]}${wk&&wk.d!=null?` · ${pcN(wk.d)} since ${md(wk.since)}`:''}.</p>
<table class="rk fac"><tr><th>Factor</th><th>Weight</th><th>Rating</th><th>Points</th><th>What it measures</th></tr>${PIL.map(([kk,l,d])=>{const v=P[kk];return `<tr><td><b>${l}</b></td><td>${w[kk]!=null?w[kk]+'%':'n/a'}</td><td>${v==null?NA:`<span class="bar sm"><i style="width:${v/5*100}%"></i></span> ${+(+v).toFixed(2)}/5 <small>${rate(v)}</small>`}</td><td>${v!=null&&w[kk]!=null?(v/5*w[kk]).toFixed(1):NA}</td><td class="muted">${d}</td></tr>`}).join('')}
<tr><td colspan="3"><b>Total</b></td><td><b>${bd.score}</b></td><td></td></tr></table>
${bd.vc?`<p><b>Investor lens: ${esc(bd.vc.verdict)}.</b> ${esc(bd.vc.line)}</p>`:''}
${bd.vc&&bd.vc.full?`<details><summary>Full investor-lens analysis</summary>${Array.isArray(bd.vc.full)?bd.vc.full.map(x=>`<p><b>${esc(x[0])}.</b> ${esc(x[1])}</p>`).join(''):`<p>${esc(String(bd.vc.full))}</p>`}</details>`:''}
<h3>Score over time</h3>${histChart(H)}<details><summary>Score history table (${H?H.length:0} week${H&&H.length===1?'':'s'})</summary>${histTable(H)||'<p class="note">No history yet.</p>'}</details>
<p class="note">Full score as of ${esc(rk.as_of||'n/a')}. Rescored weekly.</p></section>`;}
    else scoreSec=`<section class="card wide chart-only"><h2>Chart trend check — not a Conviction score</h2><p class="lead">This name is not on our board, so there is no Conviction score yet. What follows is a live chart snapshot only (${Q&&Q.avail!=null?Q.avail:'0'} of 5 checks had data). Business, market size, crowd and market fit are <b>not scored</b>, and Money Line / Gemini are not read. This is not a buy signal.</p>${qk}</section>`;

    /* thesis / catalysts / risks */
    const thesis=[c.thesis,bd.why&&bd.why!==c.thesis?bd.why:null].filter(Boolean);
    const cats=[];
    if(bd.gate)cats.push('<b>What turns it into a buy:</b> '+esc(bd.gate));
    if(L&&L.earn&&L.earn>new Date())cats.push('<b>Next earnings:</b> '+L.earn.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}));
    ((rk.hunt||{}).paths||[]).filter(p=>String(p[0]).split(/,\s*/).includes(key)).forEach(p=>cats.push(`<b>Path to a higher score:</b> ${esc(p[1])} (${esc(p[2])})`));
    (bd.themes||c.themes||[]).forEach(th=>cats.push('<b>Theme:</b> '+esc(th)));
    Object.entries(rk.themes||{}).forEach(([n,T])=>{if((T.members||[]).includes(key))cats.push(`<b>${esc(n)} theme:</b> ${esc(T.note||T.peers||'')}`);});
    const risks=[];
    if(bd.vc&&Array.isArray(bd.vc.full)){const r=bd.vc.full.find(x=>/risk|timing/i.test(x[0]+x[1]));if(r&&/risk/i.test(r[1]))risks.push(esc(r[1]));}
    if(bd.legit)risks.push('Legitimacy gate: '+esc(bd.legit));
    const P=bd.pillars||{};
    if(P.crowd!=null&&P.crowd<=2)risks.push(`Crowded trade: crowd cycle ${P.crowd}/5, so a lot of good news is already owned.`);
    if(P.business!=null&&P.business<=2)risks.push(`Weak business: ${P.business}/5 on revenue, growth and margins.`);
    if(P.regime!=null&&P.regime<=2&&regime)risks.push(`Market mood is against it (${P.regime}/5): ${esc(regime.detail||regime.state)}`);
    if(te.mlW&&te.mlW[0]==='bear')risks.push('Weekly Money Line is down: the bigger trend is still falling.');
    if(te.mlD&&te.mlD[0]==='bear')risks.push('Daily Money Line is down.');
    if(L&&L.hi52&&price&&dist(L.hi52,price)<=-50)risks.push(`${pc(dist(L.hi52,price))} from its 52-week high: deep drawdown.`);
    if(stop.price&&price)risks.push(`Safety exit ${px(stop.price)} is ${pc(dist(price,stop.price))} away${stop.note?': '+esc(stop.note.replace(/\.$/,'')):''}.`);
    if(L&&L.cls==='stock'){
      if(runway!=null&&runway<2)risks.push(`Cash burn: free cash flow ${'−'+big(-L.fcf).replace('$','$')} a year vs ${big(L.cash)} cash, about ${runway.toFixed(1)} years of runway, so dilution risk.`);
      else if(L.nm!=null&&L.nm<-20)risks.push(`Loss-making: net margin ${pc(L.nm)}.`);
      if(L.beta!=null&&L.beta>=2.5)risks.push(`Very volatile: beta ${(+L.beta).toFixed(1)} vs the market.`);
      if(L.ps!=null&&L.ps>=20)risks.push(`Priced for a lot of growth: about ${(+L.ps).toFixed(0)}× sales.`);
      if(L.exch==='OTC')risks.push('Trades over the counter: thinner liquidity and lighter disclosure.');
    }
    if(cls==='stock'&&L&&L.pe>100)risks.push(`Rich valuation: about ${(+L.pe).toFixed(0)}× trailing earnings.`);

    /* levels */
    const dd=v=>price&&v?` <small>(${pc(dist(price,v))})</small>`:'';
    const lv=[];
    if(lad.length)lad.forEach(l=>lv.push(['Buy '+l.weight_pct+'%',px(l.price)+dd(l.price),l.note||'']));
    else if(bl.entry)lv.push([bl.entryLabel||'Entry zone',px(bl.entry[0])+'–'+px(bl.entry[1])+dd(bl.entry[1]),(bl.why||{}).entry||'']);
    else if(bl.entryLabel)lv.push([bl.entryLabel,'—',(bl.why||{}).entry||'']);
    if(c.alt_entry)lv.push(['Alternate entry','',c.alt_entry.note||'']);
    if(c.exit_band)lv.push(['Sell band',px(c.exit_band[0])+'–'+px(c.exit_band[1])+dd(c.exit_band[0]),c.keep_qty?'Keep '+c.keep_qty:'']);
    if(so.length)so.forEach(s=>lv.push(['Take profit '+(s.fraction||''),px(s.price)+dd(s.price),s.note||'']));
    else{if(bl.t1!=null)lv.push(['Target 1',px(bl.t1)+dd(bl.t1),(bl.why||{}).t1||'']);if(bl.t2!=null)lv.push(['Target 2',px(bl.t2)+dd(bl.t2),(bl.why||{}).t2||'']);if(bl.stretch!=null)lv.push(['Stretch',px(bl.stretch)+dd(bl.stretch),(bl.why||{}).st||'']);}
    if(stop.price)lv.push(['Safety exit',px(stop.price)+dd(stop.price),(stop.type==='weekly_close_below'?'Weekly close below. ':stop.type==='daily_close_below'?'Daily close below. ':'')+(stop.note||'')]);
    else if(bl.stop!=null)lv.push(['Stop (on a close)',px(bl.stop)+dd(bl.stop),(bl.why||{}).stop||'']);
    const levels=lv.length?`<table class="rk lv"><tr><th>Level</th><th>Price <small>(from now)</small></th><th>Why</th></tr>${lv.map(r=>`<tr><td><b>${esc(r[0])}</b></td><td class="mono">${r[1]||NA}</td><td class="muted">${esc(r[2])}</td></tr>`).join('')}</table>${bd.rr&&bd.rr!=='—'?`<p class="note">Reward-to-risk ${esc(bd.rr)} from the entry zone to targets vs the stop.</p>`:''}`:'<p class="note">No levels on file (n/a).</p>';

    /* position */
    const pos=held?`<p class="lead">We own <b>${k(mvSum)}</b> (${pc(mvSum/book*100).replace(/^\+/,'')} of the book)${upKnown.length?`, <b class="${upSum<0?'neg':'pos'}">${k(upSum,true)}</b>${costSum>0?' ('+pc(upSum/costSum*100)+')':''}`:''}.</p>
<table class="rk"><tr><th>Account</th><th>Holding</th><th>Qty</th><th>Avg cost</th><th>Mark</th><th>Value</th><th>Gain/loss</th></tr>${rows.map(([a,x])=>`<tr><td>${esc(venOf(a))}</td><td>${esc(x.symbol)}${x.buyer==='A'?' <small>(Adriano)</small>':''}</td><td>${x.qty!=null?(+x.qty).toLocaleString('en-US',{maximumFractionDigits:4}):NA}</td><td>${x.cost_basis!=null?px(x.cost_basis):NA}</td><td>${px(x.mark)}</td><td>${k(x.mv)}</td><td>${x.uPnL!=null?`<span class="${x.uPnL<0?'neg':'pos'}">${k(x.uPnL,true)}</span>`:'<span class="na">cost unknown</span>'}</td></tr>`).join('')}</table>
<p class="note">From the account APIs, ${esc(b.as_of_et||'')}.</p>`:'<p class="lead">Not held.</p>';

    const notes=[bd.note,c.rnote&&c.rnote!==bd.note?c.rnote:null].concat(c.notes||[]).filter(Boolean);
    document.title=key+' report · BG Portfolio';
    main.innerHTML=`<section class="card wide">${scorer(false)}</section>
<section class="card wide tk"><div class="tkhead"><div><h1>${esc(key)}</h1><p class="muted">${esc(name)}${name?' · ':''}${esc(cls)} · <span class="bk">${esc(bucket)}</span>${c.plan_tag?' · '+esc(c.plan_tag):''}</p>${c.master_plain?'<p class="plainrole" style="margin:.3em 0 0"><b>'+esc(c.master_plain)+'</b> '+esc(c.master_status||'')+'</p>':''}</div><span class="call ${vc}">${esc(V)}</span></div>
<div class="verdict ${vc}"><b>Verdict: ${esc(V)}.</b><ul>${why.map(x=>`<li>${x}</li>`).join('')}</ul></div>
<div class="kv">${cell('Price',px(price),L?(L.chgLabel||'')+' '+(L.chg!=null?pc(L.chg):''):'live n/a')}${cell('Conviction score',onBoard?bd.score+'/100':NA,onBoard?esc(bd.action||'')+' · overall #'+rank+' of '+ranked.length+(bnOf(key)&&bnOf(key).rank?' · Buy-now #'+bnOf(key).rank:'')+(wk&&wk.d!=null?' · '+(wk.d>=0?'+':'−')+Math.abs(wk.d)+' this week':''):'Not on the board')}${cell('We own',held?k(mvSum):'None',held?pc(mvSum/book*100).replace(/^\+/,'')+' of book':'')}${cell('Gain/loss',held&&upKnown.length?`<span class="${upSum<0?'neg':'pos'}">${k(upSum,true)}</span>`:held?'<span class="na">cost unknown</span>':'—')}</div></section>
${scoreSec}
${onBoard&&Q?`<p class="note chart-trend">Chart trend check: ${Q.checks.filter(x=>x.ok===true).length} of ${Q.avail} live checks are passing. This is a chart snapshot, not the Conviction score. <a href="#chart-trend">See the checks</a></p>`:''}
<section class="card wide" data-fv3-tk="${esc(key)}" hidden></section>
<section class="card wide"><h2>Market data</h2>${mkt}</section>
${fund?`<section class="card wide"><h2>Business snapshot (live)</h2>${fund}</section>`:''}
${onBoard?`<div class="grid2"><section class="card"><h2>Trend & signals</h2>${sig}</section><section class="card" id="chart-trend"><h2>Chart trend check</h2><p class="note">A live snapshot of the price series, not a score and not the Conviction score.</p>${qk}</section></div>`:`<section class="card wide"><h2>Trend & signals</h2>${sig}</section>`}
<div class="grid2"><section class="card"><h2>Thesis & catalysts</h2>${thesis.length?thesis.map(x=>`<p class="lead">${esc(x)}</p>`).join(''):`<p>${NA}</p>`}${cats.length?`<ul class="plain">${cats.map(x=>`<li>${x}</li>`).join('')}</ul>`:'<p class="note">Catalysts: n/a</p>'}</section>
<section class="card"><h2>Key risks</h2>${risks.length?`<ul class="plain">${risks.map(x=>`<li>${x}</li>`).join('')}</ul>`:`<p>${NA}</p>`}</section></div>
<section class="card wide"><h2>Levels: entry, targets, exit</h2>${levels}</section>
<section class="card wide"><h2>Our position</h2>${pos}</section>
<section class="card wide"><details><summary>Desk notes and sources</summary>${notes.length?notes.map(x=>`<p>${esc(x)}</p>`).join(''):'<p class="note">No desk notes.</p>'}
<p class="note">Board score ${esc(rk.as_of||'n/a')} · rule cards ${esc(v2.generated_at||'n/a')} · holdings ${esc(b.as_of_et||'n/a')} · live: ${L?esc(L.src):'n/a'}. Nothing here places trades.</p></details></section>`;
    ctx.bindSearch();
  }
};
})();
