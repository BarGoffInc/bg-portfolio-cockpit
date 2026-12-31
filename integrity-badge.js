(function () {
  function mount() {
    var host = document.getElementById("integrity-badge");
    if (!host) {
      host = document.createElement("div");
      host.id = "integrity-badge";
      host.style.cssText = "max-width:1180px;margin:8px auto 0;padding:0 16px;display:flex;align-items:center;justify-content:flex-end;gap:10px;font-size:12px;";
      var tb = document.getElementById("threat-banner");
      if (tb && tb.parentNode) tb.parentNode.insertBefore(host, tb.nextSibling);
      else document.body.insertBefore(host, document.body.firstChild);
    }
    fetch("integrity-report.json?t=" + Date.now())
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d) return;
        var ok = !!d.passed;
        var bg = ok ? "#e7f6ec" : "#fdecea";
        var fg = ok ? "#146c2e" : "#b3261e";
        var bd = ok ? "#b7e1c4" : "#f5c2c0";
        var dot = ok ? "#1e8e3e" : "#d93025";
        var lastPass = d.last_pass_et || d.checked_at_et || "unknown";
        var sum = d.summary || {};
        var txt = ok
          ? ("Integrity PASS (" + (sum.passed_checks || 0) + "/" + (sum.total_checks || 0) + ") · Last pass: " + lastPass)
          : ("Integrity FAIL (" + (sum.failed_checks || 0) + " failed) · Last pass: " + lastPass);
        host.innerHTML =
          '<a href="strategy.html#integrity" style="display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:' + bg + ';color:' + fg + ';border:1px solid ' + bd + ';text-decoration:none;font-weight:600">' +
          '<span style="width:8px;height:8px;border-radius:50%;background:' + dot + ';display:inline-block"></span>' +
          '<span>' + txt + '</span></a>' +
          '<a href="strategy.html" style="color:#456;text-decoration:none;font-weight:500">Strategy log →</a>';
      })
      .catch(function () {});
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
