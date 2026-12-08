/* uploader.js - the upload queue. One photo per request, per-photo progress, retry with backoff + jitter.
   Rules: a photo leaves IndexedDB ONLY after the server says ok. Failures are kept and shown, never silently dropped.
   Photo bytes live in IndexedDB; the in-memory queue holds only small "meta" records (name, status, tries). */
(function (g) {
  var LL = g.LL = g.LL || {};

  function toB64(buf) { var u = new Uint8Array(buf), s = '', i, CH = 0x8000; for (i = 0; i < u.length; i += CH) s += String.fromCharCode.apply(null, u.subarray(i, i + CH)); return g.btoa(s); }
  function noop() {}

  LL.createUploader = function (cfg) {
    var c = Object.assign({ concurrency: 2, maxTries: 8, baseDelayMs: 1500, maxDelayMs: 60000, rand: Math.random, now: Date.now, api: LL.api, store: LL.store,
      isOnline: function () { return typeof navigator === 'undefined' || navigator.onLine !== false; }, onChange: noop,
      isKnownFp: function () { return false; }, markFp: noop }, cfg);
    var items = new Map(), doneItems = [], fpDone = {}, running = 0, timer = null, waiters = [], stopped = false;

    function snapshot() {
      var list = Array.from(items.values()).sort(function (a, b) { return a.createdAt - b.createdAt; });
      var n = function (s) { return list.filter(function (r) { return r.status === s; }).length; };
      var total = doneItems.length + list.length;
      return { items: list.map(function (r) { return { uid: r.uid, kind: r.kind || 'photo', name: r.name, status: r.status, tries: r.tries, error: r.lastError || '', size: r.size || 0, code: r.code || '' }; }),
        doneItems: doneItems.slice(), total: total, done: doneItems.length, queued: n('queued'), sending: n('sending'), failed: n('failed'),
        percent: total ? Math.round(doneItems.length / total * 100) : 0, offline: !c.isOnline(), persistent: c.store.persistent !== false };
    }
    function emit() { var s = snapshot(); try { c.onChange(s); } catch (e) {} if (!s.queued && !s.sending) { var w = waiters; waiters = []; w.forEach(function (f) { f(s); }); } }
    function saveMeta(r) { return c.store.patch(r.uid, { status: r.status === 'sending' ? 'queued' : r.status, tries: r.tries, nextAt: r.nextAt || 0, lastError: r.lastError || '', code: r.code || '' }).catch(noop); }

    function delayFor(tries) { var d = Math.min(c.maxDelayMs, c.baseDelayMs * Math.pow(2, tries - 1)); return d / 2 + c.rand() * d / 2; }   // equal jitter

    function payload(r) {
      var s = c.api.session.eventId === c.eventId ? c.api.session.token : '';
      if (r.kind === 'wish') return { action: 'wish', eventId: r.eventId, wishId: r.uid, guestName: r.guestName, message: r.message, website: r.website || '', session: s };
      return { action: 'upload', eventId: r.eventId, uid: r.uid, mime: 'image/jpeg', data: toB64(r.bytes), thumb: r.thumb || undefined, name: r.name, guestName: r.guestName, session: s };
    }
    function needSession() { return !(c.api.session.token && c.api.session.eventId === c.eventId); }

    function settle(r, res) {
      var verdict = c.api.classify(res), code = res.json && res.json.code;
      if (verdict === 'ok') {
        items.delete(r.uid); doneItems.push({ uid: r.uid, kind: r.kind || 'photo', name: r.name });
        if (r.fp) { fpDone[r.fp] = 1; try { c.markFp(r.fp); } catch (e) {} }
        return c.store.delete(r.uid).catch(noop);                       // only now is it safe to forget it
      }
      if (/^session_(invalid|expired)$/.test(code || "") && (r.sessionTries = (r.sessionTries || 0) + 1) <= 3) {   // ticket expired: get a new one and resend, without counting a failure
        c.api.session.token = ''; r.status = 'queued'; r.nextAt = 0; return;
      }
      r.code = code || '';
      if (verdict === 'fatal') { r.tries++; r.status = 'failed'; r.lastError = c.api.message(res); return saveMeta(r); }
      return giveUpOrWait(r, c.api.message(res));
    }
    /* a temporary problem: wait and retry, or after maxTries stop and show "Tap Retry" (the photo stays saved on the phone) */
    function giveUpOrWait(r, msg) {
      r.tries++; r.lastError = msg;
      if (r.tries >= c.maxTries) { r.status = 'failed'; r.code = 'gave_up'; r.lastError = 'Could not upload after several tries. Tap Retry.'; }
      else { r.status = 'queued'; r.nextAt = c.now() + delayFor(r.tries); }
      return saveMeta(r);
    }
    function send(r) {
      running++; r.status = 'sending'; r.lastError = ''; emit();
      var ready = needSession() ? c.api.refreshSession(c.eventId).then(function (ev) { if (ev.kind !== 'ok' && ev.kind !== 'server_code') throw new Error('offline'); }) : Promise.resolve();
      return ready.then(function () { return c.store.get(r.uid); }).then(function (rec) {
        if (!rec) { items.delete(r.uid); return; }                       // removed meanwhile
        return c.api.post(payload(rec)).then(function (res) { return settle(r, res); });
      }).catch(function () { return giveUpOrWait(r, 'No connection. We will keep trying.'); })
        .then(function () { running--; emit(); pump(); });
    }
    function pump() {
      clearTimeout(timer); timer = null;
      if (stopped) return;
      if (!c.isOnline()) { emit(); return; }
      var now = c.now(), ready = [], next = Infinity;
      items.forEach(function (r) { if (r.status === 'queued') { if ((r.nextAt || 0) <= now) ready.push(r); else next = Math.min(next, r.nextAt); } });
      ready.sort(function (a, b) { return a.createdAt - b.createdAt; });
      while (running < c.concurrency && ready.length) send(ready.shift());
      if (next < Infinity && running < c.concurrency) timer = setTimeout(pump, Math.max(10, next - now));
    }
    if (typeof g.addEventListener === 'function') g.addEventListener('online', function () { pump(); });

    function metaOf(full) { var m = {}; for (var k in full) if (k !== 'bytes' && k !== 'thumb') m[k] = full[k]; m.size = full.bytes ? full.bytes.byteLength : 0; return m; }

    var up = {
      snapshot: snapshot,
      /* Stops this uploader (no more sends or timers). Photos stay safe in IndexedDB; a new uploader's resume() picks them up. */
      stop: function () { stopped = true; clearTimeout(timer); timer = null; },
      /* files: [{ bytes: ArrayBuffer (already a JPEG), thumb: base64 JPEG, name, fp: fingerprint so the same file is not queued twice }]
         Resolves with the ids of the photos that were queued (a file seen before is skipped). */
      add: function (files, guestName) {
        var fps = {}; items.forEach(function (r) { if (r.fp) fps[r.fp] = 1; });
        var made = [], t0 = c.now();
        files.forEach(function (f, i) {
          if (f.fp) { if (fps[f.fp] || fpDone[f.fp] || c.isKnownFp(f.fp)) return; fps[f.fp] = 1; }
          made.push({ uid: LL.newId(), kind: 'photo', eventId: c.eventId, bytes: f.bytes, thumb: f.thumb || '', name: String(f.name || 'photo.jpg'), fp: f.fp || '', guestName: guestName || '', status: 'queued', tries: 0, nextAt: 0, lastError: '', createdAt: t0 + i });
        });
        return Promise.all(made.map(function (r) { return c.store.put(r).then(function () { items.set(r.uid, metaOf(r)); }); })).then(function () { emit(); pump(); return made.map(function (r) { return r.uid; }); });
      },
      addWish: function (guestName, message, extra) {
        var r = { uid: LL.newId(), kind: 'wish', eventId: c.eventId, guestName: guestName, message: message || '', website: (extra && extra.website) || '', name: 'Your wish', status: 'queued', tries: 0, nextAt: 0, lastError: '', createdAt: c.now() };
        return c.store.put(r).then(function () { items.set(r.uid, metaOf(r)); emit(); pump(); return r.uid; });
      },
      /* After a page refresh: reload what was waiting. A photo that was mid-send is simply sent again; the server ignores the repeat. */
      resume: function () { return c.store.forEvent(c.eventId).then(function (list) { list.forEach(function (r) { if (r.status === 'sending') r.status = 'queued'; if (r.status === 'queued') r.nextAt = 0; items.set(r.uid, r); }); emit(); pump(); return list.length; }); },
      remove: function (uid) { var r = items.get(uid); if (!r || r.status === 'sending') return Promise.resolve(false); items.delete(uid); return c.store.delete(uid).then(function () { emit(); return true; }); },
      retryFailed: function () { items.forEach(function (r) { if (r.status === 'failed') { r.status = 'queued'; r.tries = 0; r.sessionTries = 0; r.nextAt = 0; r.lastError = ''; r.code = ''; saveMeta(r); } }); emit(); pump(); },
      idle: function () { var s = snapshot(); return (!s.queued && !s.sending) ? Promise.resolve(s) : new Promise(function (res) { waiters.push(res); }); }
    };
    return up;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
