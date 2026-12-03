/* 2026-12-01: drop the repeated 'Not enough time has elapsed yet.' lead-in from messages (the bold label already says it). */
function dedupe(m){return String(m||'').replace(/^\s*Not enough time has elapsed yet\.\s*/i,'');}
/* Scorecard page. Reads accountability/scorecard.json only. Never invents a number. */
const $ = (s, el=document) => el.querySelector(s);
const $$ = (s, el=document) => [...el.querySelectorAll(s)];

function esc(s){
  return String(s??'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function fmtDay(iso){
  if(!iso) return '—';
  const d = new Date(iso+'T12:00:00');
  return d.toLocaleDateString('en-US', {month:'short', day:'numeric', year:'numeric'});
}
function pct(x){
  if(x===null || x===undefined || Number.isNaN(x)) return null;
  const v = x*100;
  const abs = Math.abs(v);
  const n = abs >= 10 ? v.toFixed(1) : v.toFixed(2);
  return (v>0?'+':'') + n + '%';
}
function cell(x){
  const t = pct(x);
  if(t===null) return `<td class="num na">—</td>`;
  const cls = x>0?'pos':(x<0?'neg':'num');
  return `<td class="num ${cls}">${t}</td>`;
}
function hit(x){
  if(x===null || x===undefined) return `<td class="num na">—</td>`;
  return `<td class="num">${Math.round(x*100)}%</td>`;
}
function missNote(row){
  if(!row || !row.missing) return '';
  return `<div class="sc-cov">${row.missing} of ${row.n} name${row.n===1?'':'s'} had no end price and ${row.missing===1?'was':'were'} left out. Nothing was filled in.</div>`;
}

function table(title, rows){
  if(!rows || !rows.length) return '';
  const body = rows.map(r => {
    const n = r.n_measured==null ? '—' : `${r.n_measured}${r.n && r.n!==r.n_measured ? ' / '+r.n : ''}`;
    return `<tr>
      <td>${esc(r.label||r.bucket)}</td>
      <td class="num">${n}</td>
      ${hit(r.hit_rate)}
      ${cell(r.avg_return)}
      ${cell(r.vs_spy)}
      ${cell(r.vs_btc)}
    </tr>`;
  }).join('');
  const anyMiss = rows.some(r => r.missing);
  return `<table class="sc">
    <caption>${esc(title)}</caption>
    <thead><tr>
      <th>Group</th><th class="num">Names measured</th><th class="num">Hit rate</th>
      <th class="num">Average return</th><th class="num">Vs SPY</th><th class="num">Vs BTC</th>
    </tr></thead>
    <tbody>${body}</tbody>
  </table>${anyMiss ? `<p class="sc-cov">A dash means there is no number yet, not a zero. Names without an end-of-window price are left out of that group’s average.</p>` : ''}`;
}

function paintHero(S){
  const el = $('#hero');
  const base = S.baseline_date;
  const nW = S.n_weekly_snapshots || 0;
  const waiting = Object.values(S.windows||{}).filter(w => w.status==='not_enough_time');
  const ready = Object.values(S.windows||{}).filter(w => w.status==='ready');
  const next = waiting[0];
  let banner = '';
  if(!ready.length){
    banner = `<div class="sc-wait"><p><b>Not enough time has elapsed yet.</b> ${esc(dedupe(next && next.message ? next.message : 'The first window has not matured.'))} We will never invent a result to fill this space.</p></div>`;
  } else {
    banner = `<div class="sc-ready"><p><b>${ready.length} window${ready.length===1?' has':'s have'} results.</b> Windows that are still running stay blank until they mature.</p></div>`;
  }
  el.innerHTML = `
    <h2>How we will keep score</h2>
    <p>Baseline snapshot: <b>${esc(fmtDay(base))}</b>. That is the first week we saved the live ranking, scores, and fair values so we can grade them later.</p>
    <ul class="sc-meta">
      <li>Weekly snapshots saved: <b>${nW}</b></li>
      <li>Last updated: <b>${esc(S.updated_et||'—')}</b></li>
      <li>Next check: <b>${esc(next ? (next.label||'') + (next.matures_on ? ' on '+fmtDay(next.matures_on) : '') : 'all windows open')}</b></li>
    </ul>
    ${banner}`;
}

function paintWindows(S){
  const el = $('#windows');
  const rows = Object.entries(S.windows||{}).map(([k,w]) => {
    const st = w.status==='ready' ? 'Has results' : (w.status==='no_prices' ? 'Window elapsed, waiting on prices' : 'Not enough time yet');
    return `<tr>
      <td>${esc(w.label||k)}</td>
      <td>${esc(fmtDay(w.matures_on))}</td>
      <td>${esc(st)}</td>
    </tr>`;
  }).join('');
  el.innerHTML = `<h2>The five checks</h2>
    <p class="sc-msg">Each weekly snapshot is graded after 1 week, 4 weeks, 13 weeks, 26 weeks, and 52 weeks. A hit means the price was higher at the end of the window than it was on snapshot day. Returns are equal-weighted, so a $2 name and a $400 name count the same. This is not the book’s profit and loss.</p>
    <table class="sc"><thead><tr><th>Window</th><th>First result date</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>`;
}

let CURRENT = null, TAB = null;

function paintResults(S, key){
  const el = $('#results');
  const windows = S.windows||{};
  const keys = Object.keys(windows);
  if(!keys.length){ el.hidden = true; return; }
  el.hidden = false;
  if(!key || !windows[key]) key = keys.find(k => windows[k].status==='ready') || keys[0];
  TAB = key;
  const tabs = keys.map(k => {
    const w = windows[k];
    const on = k===key ? ' on' : '';
    return `<button type="button" data-k="${esc(k)}" class="${on.trim()}" ${w.status==='ready'||w.status==='no_prices'||w.status==='not_enough_time'?'':''}>${esc(w.label||k)}</button>`;
  }).join('');
  const R = (S.results||{})[key] || {};
  let body = '';
  if(R.status==='not_enough_time'){
    body = `<div class="sc-wait"><p><b>Not enough time has elapsed yet.</b> ${esc(dedupe(R.message||''))}</p></div>`;
  } else if(R.status==='no_prices' || !R.groups){
    body = `<div class="sc-wait"><p>${esc(R.message||'The window has elapsed, but end prices were not available. Nothing was invented.')}</p></div>`;
  } else {
    const b = R.benchmarks||{};
    const spy = pct(b.SPY && b.SPY.avg_return);
    const btc = pct(b.BTC && b.BTC.avg_return);
    const cov = R.coverage||{};
    body = `<p class="sc-msg">Measured from <b>${R.n_snapshots_measured}</b> weekly snapshot${R.n_snapshots_measured===1?'':'s'}${R.n_snapshots_pending?` (${R.n_snapshots_pending} still running)`:''}.
      Over the same window, SPY ${spy?`returned <b>${spy}</b>`:'has no number yet'} and BTC ${btc?`returned <b>${btc}</b>`:'has no number yet'}.
      ${cov.measured!=null?` ${cov.measured} of ${cov.names} name-windows had both a start and an end price.`:''}</p>
      ${table('Did higher ranks make more money?', R.groups.rank)}
      ${table('Buy now vs waiting for a weekly Max Buy', R.groups.status)}
      ${table('Did higher quality scores make more money?', R.groups.score)}
      ${table('Did cheaper fair-value calls make more money?', R.groups.fair_value)}`;
  }
  el.innerHTML = `<h2>Results as they mature</h2>
    <div class="sc-tabs">${tabs}</div>
    ${body}`;
  el.querySelectorAll('.sc-tabs button').forEach(b => b.addEventListener('click', () => paintResults(CURRENT, b.dataset.k)));
}

function paintNotes(S){
  const el = $('#notes');
  const notes = S.notes || [];
  el.innerHTML = `<h2>How to read this</h2>
    <div class="sc-notes"><ul>${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
    <p class="muted" style="margin:10px 0 0">The live ranking is on the <a href="charts.html">Charts</a> page. Snapshot files live in <span class="mono">accountability/snapshots/</span>.</p></div>`;
}

async function load(){
  const r = await fetch('accountability/scorecard.json?ts='+Date.now(), {cache:'no-store'});
  if(!r.ok) throw new Error('Could not load the scorecard file');
  return r.json();
}

async function boot(){
  try{
    const S = await load();
    CURRENT = S;
    const asof = $('[data-pagestamp]');
    if(asof) asof.textContent = S.updated_et || S.as_of_et || 'Scorecard';
    paintHero(S);
    paintWindows(S);
    paintResults(S, TAB);
    paintNotes(S);
  } catch(e){
    $('#hero').innerHTML = `<h2>Scorecard</h2><p>The scorecard file is not available yet. Nothing was invented to fill this page.</p><p class="muted">${esc(e.message||e)}</p>`;
  }
}
document.addEventListener('DOMContentLoaded', boot);
document.addEventListener('click', e => {
  if(e.target.closest('[data-refresh]')){ e.preventDefault(); boot(); }
});
