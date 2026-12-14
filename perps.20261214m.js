/* 2026-12-01: show raw ISO / 24h feed stamps as "Dec 1, 7:02 PM ET" (times are already ET). */
function prettyET(s){s=String(s==null?'':s);const m=s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);if(!m)return s;
  const mo=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+m[2]-1];let h=+m[4];const ap=h>=12?'PM':'AM';h=h%12||12;
  return `${mo} ${+m[3]}, ${h}:${m[5]} ${ap} ET`;}
(() => {
  const $ = (s, r=document) => r.querySelector(s);
  const esc = s => String(s??'').replace(/[&<>"']/g,c=>({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  const clsMoney = d => {
    const t = String(d||'');
    if (t.startsWith('+') && t !== '+$0.00') return 'pos';
    if (t.startsWith('-') && t !== '-$0.00' && t !== '$0.00') return 'neg';
    return '';
  };
  const tagClass = t => t==='CONFLICT'?'conflict':t==='STACKED'?'stacked':t==='ALIGNED'?'aligned':'';


  // Dec 14, 2026 (Pablo): a Place-now ticket whose as-of date (updated_et) or trigger date is more than 7 days old
  // is not shown as Place now. It is listed collapsed as Stale - waiting on Perp Desk refresh. Automatic on every load.
  const STALE_DAYS = 7;
  const MON = {jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,oct:9,nov:10,dec:11};
  function ticketDates(it){
    const out=[];
    const u=String(it.updated_et||''); let m=u.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if(m) out.push({d:new Date(+m[1],+m[2]-1,+m[3]), what:'as of'});
    const trig=String(it.trigger||'');
    const re=/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})\b/gi; let x;
    const yr=m?+m[1]:new Date().getFullYear();
    while((x=re.exec(trig))){ out.push({d:new Date(yr,MON[x[1].toLowerCase()],+x[2]), what:'trigger date'}); }
    return out;
  }
  function staleInfo(it, now){
    const today=new Date(now.getFullYear(),now.getMonth(),now.getDate());
    for(const t of ticketDates(it)){ const age=Math.round((today-t.d)/864e5); if(age>STALE_DAYS) return t.what+' '+t.d.toLocaleDateString('en-US',{month:'short',day:'numeric'})+' is '+age+' days old'; }
    return null;
  }
  function ideaItem(it){
    const tag = it.book && it.book.tag;
    const tagHtml = tag ? `<span class="pxtag ${tagClass(tag)}">${esc(tag)}</span>` : '';
    const combined = it.book && it.book.combined_note && tag==='STACKED'
      ? ` ${esc(it.book.combined_note)}.` : '';
    const plan = it.book && it.book.plan_line ? esc(it.book.plan_line) : '';
    const reason = it.book && it.book.tag_reason && tag==='CONFLICT'
      ? ` ${esc(it.book.tag_reason)}` : '';
    const trigger = it.waiting_label && it.trigger
      ? `<div class="pxtrig">${esc(it.waiting_label)}: ${esc(it.trigger)}</div>`
      : (it.trigger && it.bucket==='waiting' ? `<div class="pxtrig">Not placeable until trigger: ${esc(it.trigger)}</div>` : '');
    return `<li>
      <p class="pxline">${esc(it.line)}</p>
      <p class="pxmeta">${tagHtml}${plan}${reason}${combined}</p>
      ${trigger}
    </li>`;
  }

  function ctaBlock(title, items, empty){
    const body = (items&&items.length)
      ? `<ul class="pxlist">${items.map(ideaItem).join('')}</ul>`
      : `<p class="pxempty">${esc(empty)}</p>`;
    return `<section class="pxcta"><h2>${esc(title)}</h2>${body}</section>`;
  }

  function kv(label, value, kind){
    const k = kind || clsMoney(value);
    return `<div><small>${esc(label)}</small><b class="${k}">${esc(value??'—')}</b></div>`;
  }

  function tradeRows(trades, paper){
    if (!trades || !trades.length) return '<p class="pxnote">No closed trades in this log.</p>';
    const head = paper
      ? `<tr><th>Sent</th><th>Name</th><th>Side</th><th class="r">Entry</th><th class="r">P&amp;L</th><th class="r">R</th><th>Status</th></tr>`
      : `<tr><th>Closed</th><th>Name</th><th>Side</th><th class="r">Size</th><th class="r">Entry</th><th class="r">Exit</th><th class="r">Net P&amp;L</th><th class="r">Fees</th><th class="r">Funding</th><th>Result</th></tr>`;
    const rows = trades.map(t => {
      if (paper){
        const pnl = t.total_usd==null?'—':(t.total_usd>=0?`+$${Number(t.total_usd).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}`:`-$${Math.abs(t.total_usd).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}`);
        const R = t.total_R==null?'—':Number(t.total_R).toFixed(2);
        return `<tr><td>${esc(prettyET(t.sent_at_et||''))}</td><td>${esc(t.asset||'')}</td><td>${esc(t.direction||'')}</td><td class="r">${t.avg_entry==null?'—':esc(String(t.avg_entry))}</td><td class="r ${clsMoney(pnl)}">${pnl}</td><td class="r">${R}</td><td>${esc(t.status||'')}</td></tr>`;
      }
      const net = t.net_pnl_usd==null?'—':(t.net_pnl_usd>=0?`+$${Number(t.net_pnl_usd).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}`:`-$${Math.abs(t.net_pnl_usd).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}`);
      const fees = t.fees_usd==null?'—':`$${Number(t.fees_usd).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}`;
      const fund = t.funding_usd==null?'—':(t.funding_usd>=0?`+$${Number(t.funding_usd).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}`:`-$${Math.abs(t.funding_usd).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}`);
      const entry = t.entry==null?'—':Number(t.entry).toLocaleString(undefined,{maximumFractionDigits:6});
      const exit = t.exit==null?'—':Number(t.exit).toLocaleString(undefined,{maximumFractionDigits:6});
      const size = t.size==null?'—':Number(t.size).toLocaleString(undefined,{maximumFractionDigits:6});
      return `<tr><td>${esc(t.closed_at_et?prettyET(t.closed_at_et):(t.date||''))}</td><td>${esc(t.asset||'')}</td><td>${esc(t.side||'')}</td><td class="r">${size}</td><td class="r">${entry}</td><td class="r">${exit}</td><td class="r ${clsMoney(net)}">${net}</td><td class="r">${fees}</td><td class="r ${clsMoney(fund)}">${fund}</td><td>${esc(t.result||t.status||'')}</td></tr>`;
    }).join('');
    return `<div style="overflow-x:auto"><table><thead>${head}</thead><tbody>${rows}</tbody></table></div>`;
  }

  function paint(d){
    const asof = $('[data-pagestamp]');
    if (asof) asof.textContent = d.generated_at_et ? ('Feed as of ' + prettyET(d.generated_at_et)) : (d.exported_at_et || '');
    if (d.error){
      $('#root').innerHTML = `<p>Could not load the Perp Desk feed. ${esc(d.error)}</p>`;
      return;
    }
    const acct = {}; // the Perp Desk account snapshot is stale by design; the live account comes from book.json (public HL info API)
    const BK = d._book||{}, HL = BK.hl_live, HLP = ((BK.positions||{}).hyperliquid||[]).filter(p=>p.kind==='perp');
    const usd = v => v==null?'—':'$'+Number(v).toLocaleString(undefined,{maximumFractionDigits:0});
    const num = (v,n) => v==null?'—':Number(v).toLocaleString(undefined,{maximumFractionDigits:n==null?4:n});
    const liveBlock = HL ? `<section class="pxbook"><div class="kicker">Live Hyperliquid account · ${esc(BK.as_of_et||'')}</div>
      <p><b>${usd(HL.pool_usd)}</b> in one USDC pool: <b>${usd(HL.free_usd)}</b> free, <b>${usd(HL.held_margin_usd)}</b> held as margin for open perps and orders. ${HLP.length} open perp position${HLP.length===1?'':'s'}. Counted once in the book total.</p>
      ${HLP.length?`<div style="overflow-x:auto"><table><thead><tr><th>Position</th><th>Side</th><th class="r">Qty</th><th class="r">Entry</th><th class="r">Mark</th><th class="r">P&amp;L</th><th class="r">Liq.</th><th class="r">Lev.</th></tr></thead><tbody>${HLP.map(p=>`<tr><td>${esc(p.symbol)}</td><td>${esc(p.side||'')}</td><td class="r">${num(p.qty)}</td><td class="r">${num(p.entry)}</td><td class="r">${num(p.mark)}</td><td class="r ${clsMoney(p.uPnL)}">${usd(p.uPnL)}</td><td class="r">${num(p.liq)}</td><td class="r">${p.leverage?p.leverage+'x':'—'}</td></tr>`).join('')}</tbody></table></div>`:'<p>No open perp positions.</p>'}
      <p class="muted">Source: api.hyperliquid.xyz public info API via the 3-hour book refresh.</p></section>` : '';
    const week = d.week||{};
    const paper = d.paper||{};
    const actual = d.actual||{};
    const cmp = d.comparison||{};
    const cta = d.cta||{};
    const prereqBits = [];
    if (acct.flat) prereqBits.push('The perps account is flat.');
    if (acct.place_now) prereqBits.push(esc(acct.place_now) + (acct.place_now.endsWith('.')?'':'.'));
    else if (acct.note) prereqBits.push(esc(acct.note));
    if (actual.week_pnl_display) prereqBits.push('Actual week P&amp;L: ' + esc(actual.week_pnl_display) + '.');
    const lede = `Perp Desk feed built ${esc(d.generated_at_et?prettyET(d.generated_at_et):'—')}. Paper updated ${esc(paper.updated_at_et_pretty||prettyET(paper.updated_at_et)||'—')}. Actual updated ${esc(actual.updated_at_et_pretty||prettyET(actual.updated_at_et)||'—')}. Perp Desk rebuilds hourly (6:50 AM–10:50 PM ET); this page is a snapshot taken at each 3-hour book refresh, so it can be up to 3 hours behind the feed. Stops on these tickets are mental levels to watch and act on by hand, never resting stop orders. Pablo places every order himself.`;

    const paperClosed = (paper.closed_trades||[]);
    const actualTrades = (actual.trades||[]);

    const html = `<div class="pxpage">
      <p class="lede">${lede}</p>
      ${liveBlock}
      ${prereqBits.length?`<p class="prereq">${prereqBits.join(' ')}</p>`:''}
      ${(()=>{const now=new Date();const pn=cta.place_now||[];const fresh=[],stale=[];
        pn.forEach(it=>{const why=staleInfo(it,now);(why?stale:fresh).push([it,why]);});
        let h=ctaBlock('Ready to place (Pablo places every order)', fresh.map(x=>x[0]), stale.length?'Nothing current to place right now.':'Nothing to place right now.');
        if(stale.length){h+=`<details class="pxcta pxstale"><summary><b>Old ideas, waiting for a fresh update from the trading desk</b> (${stale.length} ticket${stale.length===1?'':'s'})</summary><p class="pxempty">These were listed as Place now, but their trigger or as-of date is more than ${STALE_DAYS} days old. Do not place them until Perp Desk refreshes the feed.</p><ul class="pxlist">${stale.map(([it,why])=>ideaItem(it).replace('</li>',`<div class="pxtrig">Stale: ${esc(why)}.</div></li>`)).join('')}</ul></details>`;}
        return h;})()}
      ${ctaBlock('Waiting for the price to get there', cta.waiting, 'No ideas waiting on a trigger.')}
      ${ctaBlock('Do not place', cta.stand_down, 'Nothing to stand down from.')}

      <div class="pxbooks">
        <section class="pxbook actual">
          <div class="kicker">Actual · Hyperliquid fills</div>
          <h2>Trades open now</h2>
          <p class="when">${esc(actual.updated_at_et_pretty||prettyET(actual.updated_at_et)||'')} · ${esc(actual.history_span_note||'From real fills, never typed in.')}</p>
          <div class="pxkv">
            ${kv('Week P&L', actual.week_pnl_display)}
            ${kv('All-time P&L', actual.total_display)}
            ${kv('Realized P&L', actual.realized_display)}
            ${kv('Win rate', actual.hit_rate_display)}
            ${kv('Funding (net)', actual.funding_display)}
            ${kv('Fees', actual.fees_display)}
          </div>
          <p class="pxnote">${esc(actual.honest_note||'')}</p>
          <h3 style="margin:12px 0 0;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--mut)">Closed trades</h3>
          ${tradeRows(actualTrades, false)}
        </section>
        <section class="pxbook paper">
          <div class="kicker">Paper · provisional</div>
          <h2>Practice trades (not real money)</h2>
          <p class="when">${esc(paper.updated_at_et_pretty||prettyET(paper.updated_at_et)||'')} · Not real P&amp;L. Replay can flip fills.</p>
          <div class="pxkv">
            ${kv('Week P&L (provisional)', paper.week_pnl_display)}
            ${kv('Week P&L (paper)', paper.week_pnl_display)}
            ${kv('All-time P&L', paper.total_display)}
            ${kv('Win rate', paper.hit_rate_display)}
            ${kv('Avg R (closed)', paper.avg_R_closed==null?'—':Number(paper.avg_R_closed).toFixed(2))}
            ${kv('Biggest drop', paper.max_drawdown_display)}
          </div>
          <p class="pxnote">${esc(paper.honest_note||paper.week_pnl_note||'')}</p>
          <h3 style="margin:12px 0 0;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--mut)">Closed paper trades</h3>
          ${tradeRows(paperClosed, true)}
        </section>
      </div>

      <section class="pxcmp">
        <h2>What was suggested vs what happened</h2>
        <p style="margin:0">${esc(cmp.note||'Paper and actual are different books; the gap is not a score.')}
          Recommendations sent ${esc(cmp.recommendations_sent??'—')}, taken ${esc(cmp.recommendations_taken??'—')}, not taken ${esc(cmp.recommendations_not_taken??'—')}.
          Actual trades ${esc(cmp.actual_trades??'—')}, matched ${esc(cmp.actual_matched??'—')}, unmatched ${esc(cmp.actual_unmatched??'—')}.
          Updated ${esc(cmp.updated_at_et_pretty||prettyET(cmp.updated_at_et)||'—')}.</p>
      </section>
      ${(d.gaps&&d.gaps.length)?`<ul class="pxgaps">${d.gaps.map(g=>`<li>${esc(g)}</li>`).join('')}</ul>`:''}
    </div>`;
    $('#root').className = 'card wide';
    $('#root').innerHTML = html;
  }

  function load(){
    const url = 'perps.json?t=' + Date.now();
    return fetch(url, {cache:'no-store'}).then(r=>{
      if(!r.ok) throw new Error('HTTP '+r.status);
      return r.json();
    }).then(d=>fetch('book.json?t='+Date.now(),{cache:'no-store'}).then(r=>r.json()).catch(()=>null).then(b=>{d._book=b;return d;})).then(paint).catch(e=>{
      const asof=$('[data-pagestamp]'); if(asof) asof.textContent='Could not load';
      $('#root').innerHTML = `<p>Could not load perps.json. ${esc(e.message||e)}</p>`;
    });
  }

  document.addEventListener('click', e=>{
    const btn=e.target.closest('[data-refresh]'); if(!btn) return;
    e.preventDefault(); load();
  });
  document.addEventListener('submit', e=>{
    const f=e.target.closest('form.tks'); if(!f) return;
    e.preventDefault();
    const v=(f.q.value||'').trim().split(/\s/)[0];
    if(v) location.href='ticker.html?tk='+encodeURIComponent(v.toUpperCase());
  });
  load();
})();
