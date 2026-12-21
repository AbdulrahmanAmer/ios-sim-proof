(function () {
  if (window.__suiteLogs) return;
  var L = window.__suiteLogs = { console: [], exceptions: [], requests: [], early: true };
  var str = function (a) { try { return typeof a === 'string' ? a : (a && a.stack) || JSON.stringify(a); } catch (e) { return String(a); } };
  var ce = console.error; console.error = function () { L.console.push(Array.prototype.map.call(arguments, str).join(' ').slice(0, 300)); return ce.apply(console, arguments); };
  window.addEventListener('error', function (e) { L.exceptions.push(String(e.message || (e.error && e.error.stack) || 'error').slice(0, 300)); }, true);
  window.addEventListener('unhandledrejection', function (e) { L.exceptions.push(('unhandled rejection: ' + str(e.reason)).slice(0, 300)); });
  var f = window.fetch;
  if (f) window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || String(input), method = (init && init.method) || (input && input.method) || 'GET';
    return f.apply(this, arguments).then(function (r) { L.requests.push({ url: new URL(url, location.href).href, method: method, status: r.status, failed: null }); return r; },
      function (err) { L.requests.push({ url: new URL(url, location.href).href, method: method, status: null, failed: String(err && err.message || err) }); throw err; });
  };
  var open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, u) { var self = this; this.addEventListener('loadend', function () { L.requests.push({ url: new URL(u, location.href).href, method: m, status: self.status || null, failed: self.status ? null : 'xhr failed' }); }); return open.apply(this, arguments); };
})();
