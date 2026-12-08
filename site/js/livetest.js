/* livetest.js - runs a full check of YOUR deployed backend with real requests. DOM-free so it can also be dry-run locally.
   It creates one clearly named test event and (unless keep=true) deletes it at the end. */
(function (g) {
  var LL = g.LL = g.LL || {};
  function b64(buf) { var u = new Uint8Array(buf), s = '', i; for (i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return g.btoa(s); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  LL.liveTest = async function (o) {
    var api = LL.api, R = o.report, tok = '', eid = '', gkey = '', N = o.photos.length;
    function row(n, ok, d) { R(n, ok === 'INFO' ? 'INFO' : (ok ? 'PASS' : 'FAIL'), d); }
    function code(r) { return r.kind === 'server_code' ? r.json.code : r.kind; }
    function adm(a, extra) { return api.post(Object.assign({ action: a, token: tok }, extra || {})); }
    var photoUp = function (uid, bytes, ex) { return api.post(Object.assign({ action: 'upload', eventId: eid, uid: uid, mime: 'image/jpeg', data: b64(bytes), session: api.session.token }, ex || {})); };
    try {
      api.setEndpoint(o.endpoint);
      var r = await api.ping(); row('1. Reach the server (ping)', r.kind === 'ok' && !!r.json.version, r.kind === 'ok' ? 'Version ' + r.json.version + ', ' + r.ms + ' ms' : 'Saw ' + r.kind + ' HTTP ' + r.status + '. Check the link and that access is "Anyone".');
      if (r.kind !== 'ok') return;
      r = await adm('stats'); row('2. Admin actions refuse you before login', code(r) === 'unauthorized', 'Saw ' + code(r));
      r = await api.post({ action: 'adminLogin', passphrase: 'definitely-wrong-passphrase' }); row('3. Wrong passphrase is refused', code(r) === 'unauthorized', 'Saw ' + code(r));
      r = await api.post({ action: 'adminLogin', passphrase: o.passphrase }); tok = r.json && r.json.token;
      row('4. Admin login with your passphrase', r.kind === 'ok' && !!tok, r.kind === 'ok' ? 'Signed in. Token kept in memory only.' : 'Saw ' + code(r) + '. Did you copy the passphrase from setupAll()? Run resetAdminPassphrase() if lost.'); if (!tok) return;
      r = await adm('stats'); if (r.kind === 'ok' && r.json.uploadsEnabled === false) { row('4b. Uploads are currently STOPPED on your server', 'INFO', 'This test switches the emergency stop on and off, so it will not run while you have uploads stopped on purpose. Press Resume on the admin page (or run resume() in Apps Script), then run this test again.'); return; }

      var email = o.coupleEmail || '';
      r = await adm('createEvent', { title: 'LL LIVE TEST ' + new Date().toISOString().slice(0, 16), coupleNames: 'Test & Test', eventDate: new Date().toISOString().slice(0, 10), uploadLimit: 30, coupleEmail: email || undefined, coupleEmailConfirmed: email ? true : undefined });
      eid = r.json && r.json.event && r.json.event.eventId; gkey = r.json && r.json.galleryKey;
      row('5. Create event (random id, 128-bit couple key, private folder)', r.kind === 'ok' && /^[a-f0-9]{20}$/.test(eid || '') && /^[a-f0-9]{32}$/.test(gkey || ''), r.kind === 'ok' ? 'Event id ' + eid + (email ? '. Shared with couple: ' + r.json.sharedWithCouple : '. (No couple email given, so no sharing was tested.)') : 'Saw ' + code(r) + ' ' + JSON.stringify(r.json)); if (!eid) return;
      if (email) row('5b. View-only share with couple', r.json.sharedWithCouple === true ? 'INFO' : false, 'Open that Google account, check Drive > Shared with me for the folder, and confirm it says Viewer (cannot edit).');

      r = await api.refreshSession(eid); row('6. Guests get safe event info and a session ticket', r.kind === 'ok' && r.json.event.accepting === true && !!r.json.session && !/folder|@|uploadLimit|Hash/i.test(JSON.stringify(r.json).replace(/"session":"[^"]*"/, '')), r.kind === 'ok' ? 'Guest sees: ' + Object.keys(r.json.event).join(', ') : 'Saw ' + code(r));
      r = await api.getEvent('f'.repeat(20)); row('7. Unknown event is refused', code(r) === 'event_not_found', 'Saw ' + code(r));

      var snaps = [], up = LL.createUploader({ eventId: eid, concurrency: 2, baseDelayMs: 1500, onChange: function (s) { snaps.push(s.done + '/' + s.total); } }), t0 = Date.now();
      await up.add(o.photos.map(function (p, i) { return { bytes: p.bytes, thumb: p.thumb, name: p.name || ('photo' + i + '.jpg'), fp: p.fp || ('f' + i) }; }), 'Live Tester');
      var s = await up.idle();
      row('8. Upload ' + N + ' photo(s) with per-photo progress', s.done === N && s.failed === 0, 'Saved ' + s.done + '/' + N + ' in ' + Math.round((Date.now() - t0) / 100) / 10 + ' s. Progress steps seen: ' + snaps.filter(function (x, i) { return snaps.indexOf(x) === i; }).join(' > ') + (s.failed ? '. Errors: ' + s.items.map(function (i) { return i.error; }).join(' | ') : ''));
      row('8b. Nothing left waiting on the phone', s.queued + s.sending + s.failed === 0, 'Queue is empty after the server confirmed everything.');

      var du = 'live-dup-' + Date.now().toString(36), a = await photoUp(du, o.photos[0].bytes), b = await photoUp(du, o.photos[0].bytes);
      row('9. Same upload id twice = one photo', a.kind === 'ok' && b.kind === 'ok' && b.json.duplicate === true, 'First: duplicate=' + (a.json && a.json.duplicate) + ', second: duplicate=' + (b.json && b.json.duplicate) + '. In Drive there must be exactly ONE file named ' + du + '.jpg.');
      r = await photoUp('live-bad-' + Date.now().toString(36), new TextEncoder().encode('this is plain text pretending to be a photo, long enough to pass the size check').buffer); row('10. Fake photo refused', code(r) === 'bad_type', 'Saw ' + code(r));
      var hdr = new Uint8Array(3000).fill(65); hdr[0] = 255; hdr[1] = 216; hdr[2] = 255; r = await photoUp('live-hdr-' + Date.now().toString(36), hdr.buffer); row('10b. Junk that only STARTS like a JPEG is refused', code(r) === 'bad_type', 'Saw ' + code(r));
      r = await photoUp('live-nosess-' + Date.now().toString(36), o.photos[0].bytes, { session: '' }); row('10c. Upload without a guest session ticket is refused', code(r) === 'session_invalid', 'Saw ' + code(r));
      r = await api.post({ action: 'upload', eventId: 'a'.repeat(20), uid: 'live-x-' + Date.now().toString(36), mime: 'image/jpeg', data: b64(o.photos[0].bytes) }); row('11. Upload to unknown event refused', code(r) === 'event_not_found', 'Saw ' + code(r));

      var w = 'live-wish-' + Date.now().toString(36); r = await api.post({ action: 'wish', eventId: eid, wishId: w, guestName: 'Live Tester', message: 'Congratulations!', session: api.session.token }); var r2 = await api.post({ action: 'wish', eventId: eid, wishId: w, guestName: 'Live Tester', message: 'Congratulations!', session: api.session.token });
      row('12. Wish saved once, repeat ignored', r.kind === 'ok' && r2.kind === 'ok' && r2.json.duplicate === true, 'duplicate flags: ' + (r.json && r.json.duplicate) + ' then ' + (r2.json && r2.json.duplicate));
      r = await api.post({ action: 'wish', eventId: eid, wishId: 'live-f-' + Date.now().toString(36), guestName: 'Formula Tester', message: '=1+1', session: api.session.token }); row('13. Formula-style wish accepted', r.kind === 'ok' ? 'INFO' : false, 'MANUAL CHECK: open the LOUD LEMONS Database sheet > Wishes. The cell must show text starting with an apostrophe (\'=1+1), NOT the number 2.');
      r = await adm('wishes', { eventId: eid }); row('14. Admin can read wishes', r.kind === 'ok' && r.json.wishes.length === 2, r.kind === 'ok' ? r.json.wishes.length + ' wishes' : 'Saw ' + code(r));

      r = await api.post({ action: 'gallery', eventId: eid, galleryKey: gkey }); row('15. Thumbnail gallery (page 1) with the gallery key', r.kind === 'ok' && r.json.total >= N && r.json.items.filter(function (i) { return i.thumb.length > 50; }).length >= N, r.kind === 'ok' ? r.json.items.filter(function (i) { return i.thumb.length > 50; }).length + ' thumbnails with pictures, ' + r.json.items.length + ' of ' + r.json.total + ' photos on this page, page size ' + r.json.pageSize + (r.json.hasMore ? ', more pages exist' : '') : 'Saw ' + code(r));
      r = await api.post({ action: 'gallery', eventId: eid, galleryKey: 'a'.repeat(32) }); row('16. Wrong gallery key refused', code(r) === 'unauthorized', 'Saw ' + code(r));
      var old = gkey; r = await adm('reissueGalleryKey', { eventId: eid }); gkey = r.json && r.json.galleryKey; var o1 = await api.post({ action: 'gallery', eventId: eid, galleryKey: old }), o2 = await api.post({ action: 'gallery', eventId: eid, galleryKey: gkey });
      row('16b. New couple key works, the old one stops working', r.kind === 'ok' && code(o1) === 'unauthorized' && o2.kind === 'ok', 'old: ' + code(o1) + ', new: ' + code(o2));
      r = await adm('reconcile', { eventId: eid }); row('16c. Check & repair finds nothing missing', r.kind === 'ok' && r.json.adopted === 0 && r.json.uploads >= N, r.kind === 'ok' ? r.json.uploads + ' photos counted, ' + r.json.adopted + ' recovered' : 'Saw ' + code(r));
      r = await adm('stats'); row('17. Stats show uploads and Drive storage', r.kind === 'ok' && r.json.totals.uploads >= N + 1 && typeof r.json.drive.usedBytes === 'number', r.kind === 'ok' ? 'Uploads ' + r.json.totals.uploads + ', Drive used ' + Math.round(r.json.drive.usedBytes / 1048576) + ' MB of ' + Math.round(r.json.drive.limitBytes / 1073741824) + ' GB' : 'Saw ' + code(r));

      await adm('setStatus', { eventId: eid, status: 'closed' }); await sleep(300); r = await photoUp('live-closed-' + Date.now().toString(36), o.photos[0].bytes); row('18. Closed event refuses uploads', code(r) === 'event_closed', 'Saw ' + code(r));
      await adm('setStatus', { eventId: eid, status: 'open' }); await api.refreshSession(eid); r = await photoUp('live-reopen-' + Date.now().toString(36), o.photos[0].bytes); row('19. Reopened event accepts uploads again', r.kind === 'ok', 'Saw ' + code(r));
      await adm('emergencyStop'); r = await photoUp('live-stop-' + Date.now().toString(36), o.photos[0].bytes); row('20. Emergency stop refuses uploads (and says "try later")', code(r) === 'disabled' && r.json.retryable === true, 'Saw ' + code(r));
      r = await api.refreshSession(eid); row('20b. No guest ticket is handed out while stopped', r.kind === 'ok' && !r.json.session && r.json.event.state === 'disabled', 'state: ' + (r.json && r.json.event && r.json.event.state));
      await adm('resume'); await api.refreshSession(eid); r = await photoUp('live-resume-' + Date.now().toString(36), o.photos[0].bytes); row('21. Resume works', r.kind === 'ok', 'Saw ' + code(r));

      if (!o.keep) {
        r = await adm('deleteEvent', { eventId: eid }); row('22. Delete needs confirmation', code(r) === 'confirm_required', 'Saw ' + code(r));
        r = await adm('deleteEvent', { eventId: eid, confirm: eid }); row('23. Delete test event (folders go to the Drive bin)', r.kind === 'ok', r.kind === 'ok' ? 'Done. Empty the Drive bin to free the space.' : 'Saw ' + code(r));
      } else row('22. Test event kept', 'INFO', 'Event ' + eid + ' left in place for you to inspect.');
      row('MANUAL. Check Drive and Sheets', 'INFO', 'Drive: LOUD LEMONS > "LL LIVE TEST ..." folder has your photos (and exactly one live-dup file). _thumbnails holds the small copies. Sheet "LOUD LEMONS Database" has Events, Uploads, Wishes, ActivityLog tabs filled in.');
    } catch (e) { row('Test run', false, 'Unexpected problem: ' + (e && e.message || e)); }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
