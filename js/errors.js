// On-screen error box (plain script, loads before the app). Shows JavaScript errors, files that
// did not load, and a lost 3D (WebGL) context, so a phone user can take a screenshot of it.
(function () {
  var box = null, list = null, seen = {};
  function ensure() {
    if (box) return;
    box = document.createElement('div');
    box.id = 'errbox';
    box.style.cssText = ('position:fixed;left:6px;right:6px;bottom:6px;z-index:99999;max-height:45vh;overflow:auto;' +
      'background:#3a0d0f;color:#ffd7d7;border:2px solid #ff5252;border-radius:6px;padding:8px 10px;' +
      'font:12px/1.4 monospace;white-space:pre-wrap;word-break:break-word');
    var head = document.createElement('div');
    head.style.cssText = ('display:flex;gap:8px;align-items:center;margin-bottom:6px;font:bold 13px sans-serif;color:#fff');
    head.textContent = 'Simulator error (take a screenshot and send it) ';
    var close = document.createElement('button');
    close.textContent = 'Close';
    close.style.cssText = ('margin-left:auto');
    close.onclick = function () { box.style.display = 'none'; };
    head.appendChild(close);
    list = document.createElement('div');
    box.appendChild(head); box.appendChild(list);
    var info = document.createElement('div');
    info.style.cssText = ('margin-top:6px;color:#ffb0b0');
    info.textContent = navigator.userAgent + ' | screen ' + screen.width + 'x' + screen.height + ' x' + (window.devicePixelRatio || 1) +
      (navigator.deviceMemory ? ' | memory ' + navigator.deviceMemory + ' GB' : '');
    box.appendChild(info);
    (document.body || document.documentElement).appendChild(box);
  }
  function show(msg) {
    msg = String(msg).slice(0, 600);
    if (seen[msg]) return; seen[msg] = 1;
    var add = function () { ensure(); box.style.display = ''; var d = document.createElement('div'); d.textContent = '• ' + msg; list.appendChild(d); };
    if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
  }
  window.__simError = show;
  window.addEventListener('error', function (e) {
    var t = e.target;
    if (t && t !== window && (t.src || t.href)) { show('File did not load: ' + (t.src || t.href)); return; }
    show((e.message || 'Error') + (e.filename ? '  [' + e.filename.split('/').slice(-2).join('/') + ':' + e.lineno + ']' : ''));
  }, true);
  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason;
    show('Promise error: ' + (r && (r.stack || r.message) || r));
  });
  window.addEventListener('webglcontextlost', function () {
    show('3D view lost its WebGL context (the phone GPU ran out of memory or reset). Reload the page.');
  }, true);
  // the app sets window.__simStarted when it is running
  setTimeout(function () {
    if (window.__simStarted) return;
    var bad = [];
    try {
      performance.getEntriesByType('resource').forEach(function (r) {
        if (r.responseStatus && r.responseStatus >= 400) bad.push(r.name + ' (' + r.responseStatus + ')');
      });
    } catch (e) { /* old browser */ }
    show('The simulator did not start after 20 s.' + (bad.length ? ' Failed files: ' + bad.join(', ') : '') +
      (typeof HTMLScriptElement.supports === 'function' && !HTMLScriptElement.supports('importmap') ? ' This browser has no import maps.' : ''));
  }, 20000);
}());
