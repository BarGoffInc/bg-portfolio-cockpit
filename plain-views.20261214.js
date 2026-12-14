/* plain-views.20261214.js — Dec 14, 2026 (Pablo: plain English for Adriano).
   Ranking and Charts pages: rewrites visible MAIN-VIEW text into plain English.
   Text inside an opened row or a detail section (details[open]) is left as written, so the
   technical terms stay available behind a tap. Nothing here changes data, levels, roles or targets.
   Loaded after the page scripts; re-applies whenever the page redraws. */
(function () {
  if (window.__plainViews) return; window.__plainViews = true;
  var RULES = [
    [/Max Buy recipe/gi, 'buying plan for big dips'],
    [/MAX BUY RECIPE/g, 'buying plan for big dips'],
    [/Market mood \(the overall market mood that sets/g, 'Market mood (the overall market direction that sets'],
    [/scale in on the recipe/g, 'buy in gradually'],
    [/house-recipe seat/g, 'planned buy-in-steps position'],
    [/\brecipe\b/g, 'buying plan'],
    [/No elite-VC write-up yet/g, 'No outside expert write-up yet'],
    [/survival-style compounder/g, 'steady long-term grower'],
    [/a survival name, not a torque planned spot/g, 'a steady grower, not a fast mover'],
    [/ballast, not torque/g, 'a steady anchor, not a fast mover'],
    [/\btorque\b/gi, 'fast mover'],
    [/\bsurvival\b/gi, 'steady'],
    [/aggregator\/perps venue/g, 'trading venue'],
    [/BUY NOW · MAX BUY/gi, 'BUY NOW'],
    [/WAITING FOR WEEKLY BUY OR MAX BUY/gi, 'WAITING FOR A WEEKLY BUY SIGNAL'],
    [/WAITING FOR WEEKLY MAX BUY/gi, 'WAITING FOR A STRONG WEEKLY BUY SIGNAL'],
    [/Buy \/ MAX BUY/gi, 'Buy'],
    [/\blive \(/g, 'still on ('],
    [/still live,/g, 'still on,'],
    [/Gemini exit label/g, 'sell signal'],
    [/\bcut \$/g, 'sell-if-below $'],
    [/closed-week/g, 'finished-week'],
    [/Closed-week/g, 'Finished-week'],
    [/Ranking & allocation/g, 'Ranking and where the money is'],
    [/RANKING ENGINE · V3/g, 'LOOK UP A NAME'],
    [/house score/g, 'our score'],
    [/House plan/g, 'Our plan'],
    [/exit ladder/g, 'sell-in-steps plan'],
    [/orderly-exit ladder/g, 'sell-in-steps plan'],
    [/\bladder\b/g, 'buy-in-steps plan'],
    [/\bLadder\b/g, 'Buy-in-steps plan'],
    [/Dec 14 site audit: /g, 'Dec 14 review: '],
    [/ \(plan-config\.json, core_names\)/g, ''],
    [/Perp Desk/g, 'trading desk'],
    [/\bATR\b/g, 'price swings'],
    [/\bTPs\b/g, 'profit targets'],
    [/wk close/g, 'weekly close'],
    [/ \(API fills\)/g, ''],
    [/buying plan for big dips/g, 'buying plan for big dips'],
    [/strong weekly buy signal buying plan/g, 'buying plan for big dips'],
    [/Max Buy recipe/gi, 'buying plan for big dips'],
    [/Sunday 7 PM ET end of the week/g, 'Sunday 7 PM ET weekly close'],
    [/House call:/g, 'Our call:'],
    [/\bhouse score\b/g, 'our score'],
    [/Pass \(house\)/g, 'Pass (our call)'],
    [/\(house: wait for level\)/g, '(our call: wait for a lower price)'],
    [/\(house pass\)/g, '(our call: pass)'],
    [/house pass/g, 'our call: pass'],
    [/House review/g, 'Our review'],
    [/\bhouse\b/g, 'our'],
    [/misses 3:1 \(([\d.\-]+):1\)/g, 'the possible gain is only $1× the possible loss (we like 3×)'],
    [/\b3:1\b/g, '3× gain vs loss'],
    [/([\d.\-]+):1 to/g, 'gain $1× the loss, to'],
    [/\bR:R\b/g, 'gain vs loss'],
    [/1R = /g, 'One unit of risk = '],
    [/at 1R/g, 'at one unit of risk'],
    [/1R buys/g, 'one unit of risk buys'],
    [/1R \$/g, 'one unit of risk $'],
    [/The stop is/g, 'The sell-if-below level is'],
    [/\bstop when\b/g, 'stop adding when'],
    [/synthetic long/gi, 'options pair that acts like owning the shares'],
    [/\bsynthetic\b/gi, 'options pair'],
    [/Scale-out (\d)/g, 'Sell step $1'],
    [/TAO-PERP/g, 'TAO leveraged position'],
    [/overall board rank/g, 'overall rank'],
    [/on the board/g, 'on the list'],
    [/\(board, by our score\)/g, '(by our score)'],
    [/Ranked board/gi, 'Ranked list'],
    [/Names on the board/g, 'Names on our list'],
    [/Ranking engine · v3/gi, 'Look up a name'],
    [/Regime read/g, 'Market mood read'],
    [/Engine spec \(for go-live\)/g, 'How the scoring works (technical)'],
    [/weekly rescore/g, 'weekly re-score'],
    [/\+([\d.]+) pts ·/g, '+$1 points ·'],
    [/−([\d.]+) pts ·/g, '−$1 points ·'],
    [/\(low conf\.\)/g, '(rough estimate)'],
    [/LOW-CONFIDENCE FAIR VALUE/g, 'ROUGH FAIR-VALUE ESTIMATE'],
    [/Low-confidence fair value/g, 'Rough fair-value estimate'],
    [/double-bottom area/g, 'area where it bounced twice'],
    [/Fails legitimacy/g, "Doesn't pass our basic checks"],
    [/forward EBITDA/g, 'expected yearly profit'],
    [/F80 kill/g, 'last-resort sell level'],
    [/first planned scale-out/g, 'first planned partial sale'],
    [/scale-out/gi, 'partial sale'],
    [/ \(plans\.json\)/g, ''],
    [/weekly re-score/g, 'weekly update'],
    [/\brescore\b/g, 'weekly update'],
    [/Supertrend 14,2 \+ RSI18/g, 'trend and momentum readings'],
    [/tech\.py/g, 'chart tool'],
    [/closed daily bar/g, 'last daily close'],
    [/House "no" names/g, 'Names we said no to'],
    [/Guidepost only/g, 'A guide only'],
    // level lines
    [/Rungs \(engine v1\)/g, 'Buy range'],
    [/Watch rungs \(no plan: below gate\)/g, 'Watch range (score too low to buy yet)'],
    [/Watch rungs/g, 'Watch range'],
    [/· Stop \$/g, '· Sell if below $'],
    [/\bStop \$/g, 'Sell if below $'],
    [/· T1 \$/g, '· First profit target $'],
    [/· T2 \$/g, '· Second profit target $'],
    [/\bT1 \$/g, 'First profit target $'],
    [/\bT2 \$/g, 'Second profit target $'],
    [/ · R\/R [\d.]+/g, ''],
    [/\bR\/R\b/g, 'reward vs risk'],
    [/PLANNED, NOT PLACED: Max Buy rung-1 reference only \(no budget, below gate\)/g, 'Buy range (not a buy yet: score too low, only on a strong weekly buy signal)'],
    [/Set rungs/g, 'Buy levels set'],
    [/\brung-1\b/g, 'first buy step'],
    [/\brungs\b/g, 'buy steps'],
    [/\brung\b/g, 'buy step'],
    // actions and signals
    [/^VC: /g, 'Our view: '],
    [/\blive Max Buy\b/gi, 'strong weekly buy signal that just appeared'],
    [/\bweekly Max Buy\b/gi, 'strong weekly buy signal'],
    [/\bMax Buy\b/gi, 'strong weekly buy signal'],
    [/quarter seat/g, 'small starter position'],
    [/\bGemini weekly \(closed weeks\):/g, 'Weekly chart signals:'],
    [/\bGemini\b/g, 'chart signal'],
    [/Passes the gate/g, 'Meets the buy rules'],
    [/below 60 gate, not in Top 25/g, 'score under 60, not in the Top 25'],
    [/Below gate/g, 'Score too low to buy'],
    [/below gate/g, 'score too low to buy'],
    [/every gate is open/g, 'every buy condition is met'],
    [/all gates open/g, 'all buy conditions met'],
    [/waiting for its gate/g, 'waiting for its buy signal'],
    [/add gate/g, 'level needed before buying more'],
    [/\bgates\b/g, 'buy conditions'],
    [/\bgate\b/g, 'buy condition'],
    // market words
    [/Market regime \(/g, 'Market mood ('],
    [/crypto regime/g, 'crypto market mood'],
    [/market regime/g, 'market mood'],
    [/\bregime\b/g, 'market mood'],
    [/\bRisk-off\b/g, 'Weak (falling market)'],
    [/\brisk-off\b/g, 'weak (falling market)'],
    [/\bRisk-on\b/g, 'Strong (rising market)'],
    // seats, sleeves, allocation
    [/Barbell: current vs target/g, 'What we own now vs the plan'],
    [/Allocation · live book\.json/g, 'Where the money is'],
    [/barbell bars/g, 'comparison bars'],
    [/seat percentages/g, 'target percentages'],
    [/its ([\d.]+)% seat/g, 'its $1% planned share'],
    [/use seat money/g, 'use the plan money'],
    [/\bseats\b/g, 'planned spots'],
    [/\bseat\b/g, 'planned spot'],
    [/Sleeve detail/g, 'Detail by group'],
    [/that sleeve/g, 'that group'],
    [/\bsleeves\b/g, 'groups'],
    [/\bsleeve\b/g, 'group'],
    [/pillars/g, 'score parts'],
    [/\bFV\b/g, 'fair value'],
    [/\bGTC\b/g, 'good until cancelled'],
    [/managed book/g, 'book we manage'],
    [/owner block/g, 'names waiting on Adriano'],
    [/where we're wrong \(stop\)/g, "where we'd sell if it falls"],
    [/where we take profit \(T1, T2\)/g, 'where we take profit'],
    [/Stops act on/g, 'Sell levels are judged on'],
    // leveraged trades
    [/(\d[\d.,]*) perp @/g, '$1 leveraged units @'],
    [/\bperp\b/g, 'leveraged trade'],
    [/Show Perp Desk levels/g, 'Show trading-desk levels'],
    [/F80 last-resort line/g, 'last-resort sell level'],
    // fair value wording on charts
    [/(\d+)% under fair value/g, '$1% cheaper than our estimate of its worth'],
    [/(\d+)% over fair value/g, '$1% more expensive than our estimate of its worth']
  ];
  var JARGON = /\b(Rungs?|rungs?|Stop|T1|T2|R\/R|Max Buy|gate|gates|regime|Risk-off|risk-off|seat|seats|sleeve|sleeves|Barbell|pillars|Gemini|VC|FV|perp|GTC|ATR|Money Line|RSI)\b/;
  function inDetailView(el) {
    // inside an opened details, but not in its summary => detail view, leave as written
    var p = el;
    while (p && p !== document.body) {
      if (p.tagName === 'DETAILS' && p.open && !p.classList.contains('t25')) {
        var s = p.querySelector(':scope > summary');
        if (!(s && s.contains(el))) return true;
      }
      p = p.parentElement;
    }
    return false;
  }
  function plain(t) { var o = t; for (var i = 0; i < RULES.length; i++) o = o.replace(RULES[i][0], RULES[i][1]); return o; }
  function collapseHistory() {
    var h = Array.prototype.find.call(document.querySelectorAll('h2'), function (x) { return /How the plan changed/.test(x.textContent); });
    if (!h) return; var sec = h.closest('section'); if (!sec || sec.closest('details.plain-hist')) return;
    var d = document.createElement('details'); d.className = 'plain-hist'; d.setAttribute('data-plain-skip', '1');
    var sm = document.createElement('summary'); sm.textContent = 'How the plan changed (history, trader notes)'; sm.style.cssText = 'cursor:pointer;font-weight:600;padding:6px 0';
    sec.parentNode.insertBefore(d, sec); d.appendChild(sm); d.appendChild(sec); h.style.display = 'none';
  }
  var busy = false;
  function run() {
    if (busy) return; busy = true;
    try {
      collapseHistory();
      var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), n, list = [];
      while ((n = w.nextNode())) list.push(n);
      list.forEach(function (node) {
        var el = node.parentElement; if (!el || /^(SCRIPT|STYLE|TEXTAREA)$/.test(el.tagName)) return;
        var t = node.nodeValue; if (!t || !t.trim()) return;
        if (el.closest('[data-plain-skip]')) return;
        if (inDetailView(el)) { if (node.__orig != null && node.nodeValue !== node.__orig) node.nodeValue = node.__orig; return; }
        var src = (node.__orig != null && node.nodeValue === node.__plain) ? node.__orig : t;
        var p = plain(src);
        if (p !== src) {
          node.__orig = src; node.__plain = p; node.nodeValue = p;
          if (JARGON.test(src) && !el.title) el.title = src.trim();
        }
      });
    } finally { busy = false; }
  }
  var timer = null;
  function later() { clearTimeout(timer); timer = setTimeout(run, 120); }
  function start() {
    var ab = document.querySelector('.archive-banner'); if (ab && /Archive page/.test(ab.textContent)) ab.style.display = 'none';
    run();
    new MutationObserver(later).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['open'] });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.addEventListener('load', function () { setTimeout(run, 800); setTimeout(run, 2500); });
})();
