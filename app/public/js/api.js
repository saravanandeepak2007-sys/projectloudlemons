/* api.js - talks to the Apps Script web app.
   IMPORTANT: no xhr.upload listeners anywhere. They force a CORS "preflight" that Apps Script cannot answer.
   A string body is sent as text/plain, which browsers treat as a simple request (no preflight). */
(function (g) {
  var LL = g.LL = g.LL || {};
  var api = LL.api = { endpoint: '', timeoutMs: 90000, session: { token: '', eventId: '' } };

  api.setEndpoint = function (u) {
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(u) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(u)) throw new Error('Not an Apps Script /exec link');
    api.endpoint = u;
  };

  /* Resolves (never rejects) with { kind, status, json, ms }.
     kind: ok | server_code | network | timeout | non_json */
  function request(method, url, body) {
    return new Promise(function (done) {
      var XHR = g.XMLHttpRequest, x = new XHR(), t0 = Date.now();
      x.open(method, url); x.timeout = api.timeoutMs;
      function fin(kind) {
        var raw = x.responseText || '', j = null; try { j = JSON.parse(raw); } catch (e) {}
        if (kind === 'loaded') kind = j ? (j.ok ? 'ok' : 'server_code') : 'non_json';
        done({ kind: kind, status: x.status, json: j, ms: Date.now() - t0 });
      }
      x.onload = function () { fin('loaded'); }; x.onerror = function () { fin('network'); }; x.ontimeout = function () { fin('timeout'); };
      x.send(method === 'GET' ? null : JSON.stringify(body));
    });
  }
  api.ping = function () { return request('GET', api.endpoint, null); };
  api.post = function (payload) { return request('POST', api.endpoint, payload); };
  api.getEvent = function (eventId) { return request('GET', api.endpoint + '?action=event&id=' + encodeURIComponent(eventId), null); };

  /* Guest "session ticket": fetched together with the event info, needed for every upload and wish.
     Resolves with the event reply. The ticket is kept only in memory (a reload fetches a new one). */
  api.refreshSession = function (eventId) {
    api.session.token = ''; api.session.eventId = eventId;
    return api.getEvent(eventId).then(function (r) { if (r.kind === 'ok' && r.json && r.json.session) api.session.token = r.json.session; return r; });
  };

  /* ok | retry (try again later, keep the photo) | fatal (the server said no; keep it visible, do not loop) */
  api.classify = function (r) {
    if (r.kind === 'ok') return 'ok';
    if (r.kind === 'server_code') return (r.json && r.json.retryable) ? 'retry' : 'fatal';
    return 'retry';
  };
  api.message = function (r) {
    if (r.kind === 'server_code' && r.json && r.json.error) return r.json.error;
    if (r.kind === 'network') return 'No connection. We will keep trying.';
    if (r.kind === 'timeout') return 'The connection is slow. We will keep trying.';
    if (r.kind === 'non_json') return 'The server had a problem. We will keep trying.';
    return '';
  };
  LL.newId = function () { var a = new Uint8Array(10), s = ''; g.crypto.getRandomValues(a); for (var i = 0; i < a.length; i++) s += (a[i] % 36).toString(36); return 't' + Date.now().toString(36) + '-' + s; };
})(typeof globalThis !== 'undefined' ? globalThis : window);
