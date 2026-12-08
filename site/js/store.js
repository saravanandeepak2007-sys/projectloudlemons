/* store.js - IndexedDB queue. Photos are kept as ArrayBuffers (safer than Blobs on iPhone Safari).
   A record is removed ONLY by uploader.js after the server confirms it saved the photo.
   Lists never load photo bytes (forEvent returns small "meta" records), so 100 queued photos do not fill the phone's memory. */
(function (g) {
  var LL = g.LL = g.LL || {};
  var DB = 'loudlemons', STORE = 'queue', mem = new Map(), dbp = null;
  var store = LL.store = { persistent: true };

  function meta(r) { var o = {}; for (var k in r) if (k !== 'bytes' && k !== 'thumb') o[k] = r[k]; o.size = r.bytes ? r.bytes.byteLength : (r.size || 0); return o; }

  function open() {
    if (dbp) return dbp;
    dbp = new Promise(function (res) {
      var idb = g.indexedDB; if (!idb) { store.persistent = false; return res(null); }
      var r; try { r = idb.open(DB, 1); } catch (e) { store.persistent = false; return res(null); }
      r.onupgradeneeded = function () { var s = r.result.createObjectStore(STORE, { keyPath: 'uid' }); s.createIndex('eventId', 'eventId'); };
      r.onsuccess = function () { res(r.result); }; r.onerror = r.onblocked = function () { store.persistent = false; res(null); };
    });
    return dbp;
  }
  function tx(mode, fn) {
    return open().then(function (db) {
      if (!db) { var o = fn(null); return o && o.result !== undefined ? o.result : undefined; }
      return new Promise(function (res, rej) { var t = db.transaction(STORE, mode), out; try { out = fn(t.objectStore(STORE)); } catch (e) { return rej(e); } t.oncomplete = function () { res(out && out.result !== undefined ? out.result : undefined); }; t.onerror = t.onabort = function () { rej(t.error); }; });
    });
  }
  store.put = function (rec) { return tx('readwrite', function (s) { if (!s) { mem.set(rec.uid, rec); return; } return s.put(rec); }); };
  store.get = function (uid) { return tx('readonly', function (s) { if (!s) return { result: mem.get(uid) || null }; return s.get(uid); }).then(function (v) { return v || null; }); };
  /* change small fields of a saved record without touching its photo bytes */
  store.patch = function (uid, fields) {
    return tx('readwrite', function (s) {
      if (!s) { var m = mem.get(uid); if (m) Object.assign(m, fields); return; }
      var rq = s.get(uid); rq.onsuccess = function () { if (rq.result) s.put(Object.assign(rq.result, fields)); };
    });
  };
  store.delete = function (uid) { return tx('readwrite', function (s) { if (!s) { mem.delete(uid); return; } return s.delete(uid); }); };
  /* meta records (no photo bytes) for one event */
  store.forEvent = function (eventId) {
    return open().then(function (db) {
      if (!db) return Array.from(mem.values()).filter(function (r) { return r.eventId === eventId; }).map(meta);
      return new Promise(function (res, rej) {
        var out = [], t = db.transaction(STORE, 'readonly'), rq = t.objectStore(STORE).index('eventId').openCursor(g.IDBKeyRange.only(eventId));
        rq.onsuccess = function () { var c = rq.result; if (c) { out.push(meta(c.value)); c.continue(); } };
        t.oncomplete = function () { res(out); }; t.onerror = t.onabort = function () { rej(t.error); };
      });
    });
  };
  store.clearMemory = function () { mem.clear(); };
})(typeof globalThis !== 'undefined' ? globalThis : window);
