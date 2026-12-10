const fs = require('fs'), path = require('path');
const { createEnv, jpeg } = require('./gas-mock'); const { test, assert, run } = require('./harness'); const { build, target } = require('../tools/build-allinone');
const b64 = b => b.toString('base64'); const J = b64(jpeg(800)); let n = 0; const uid = () => 'up' + (++n) + '-' + Math.random().toString(36).slice(2, 10);
const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
function boot(opts) { const e = createEnv(opts); e.pass = e.setup(); e.token = e.post({ action: 'adminLogin', passphrase: e.pass }).token; e._s = {}; return e; }
function mkEvent(e, extra = {}) { const r = e.post(Object.assign({ action: 'createEvent', token: e.token, title: 'Wedding', coupleNames: 'Asha & Ravi', eventDate: '2026-12-20' }, extra)); if (!r.ok) throw new Error(JSON.stringify(r)); return r; }
/* one guest "session ticket" per event per test environment, like one phone would hold */
const sess = (e, id, fresh) => (!fresh && e._s[id]) || (e._s[id] = e.sessionFor(id));
const up = (e, ev, o = {}) => e.post(Object.assign({ action: 'upload', eventId: ev.event.eventId, uid: uid(), mime: 'image/jpeg', data: J, session: sess(e, ev.event.eventId) }, o));
const wish = (e, ev, o = {}) => e.post(Object.assign({ action: 'wish', eventId: ev.event.eventId, wishId: uid(), guestName: 'Meena', message: 'Congratulations!', session: sess(e, ev.event.eventId) }, o));
const rows = (e, t) => e.sheetRows(t).length - 1;
const folderFiles = (e, ev) => e.folders[ev.event.folderId]._files;
const adm = (e, action, o = {}) => e.post(Object.assign({ action, token: e.token }, o));

/* ===================== original behaviour, still true ===================== */
test('ping answers and leaks nothing', () => { const e = createEnv(); const r = e.get(); assert.ok(r.ok && r.version); assert.eq(Object.keys(r).sort(), ['ok', 'serverTime', 'version']); });
test('ALL_IN_ONE.gs (the file you paste into Google) is exactly the modules joined together', () => { assert.ok(fs.readFileSync(target, 'utf8') === build(), 'run: node tools/build-allinone.js'); });
test('setupAll makes database tabs, master + thumbs folders, shows passphrase once', () => {
  const e = createEnv(); const p = e.setup(); assert.ok(p && p.length > 20, 'passphrase shown');
  ['Events', 'Accounts', 'StorageReservations', 'Uploads', 'Wishes', 'ActivityLog'].forEach(t => assert.ok(e.sheetRows(t).length >= 1, t));
  assert.eq(e.sheetRows('Uploads')[0][0], 'uploadId'); assert.ok(e.props.MASTER_ID && e.props.THUMBS_ROOT_ID && e.props.SERVER_SECRET);
  e.logs.length = 0; e.ctx.setupAll(); assert.ok(!e.logs.join('').match(/[a-f0-9]{6}-[a-f0-9]{6}-/), 'second run must not reveal a passphrase'); });
test('passphrase, tokens and the guest-ticket secret are never in readable form where they should not be', () => { const e = boot(); assert.ok(!JSON.stringify(e.props).includes(e.pass)); assert.ok(!JSON.stringify(e.cacheStore).includes(e.token)); assert.ok(!JSON.stringify(e.cacheStore).includes(e.props.SERVER_SECRET)); });
test('every admin action refuses without a valid token', () => { const e = boot(); const ev = mkEvent(e);
  ['stats', 'listEvents', 'createEvent', 'updateEvent', 'setStatus', 'deleteEvent', 'reissueGalleryKey', 'reconcile', 'wishes', 'exportWishes', 'emergencyStop', 'resume', 'adminLogout', 'beginDriveConnect', 'connectDrive', 'disconnectDrive'].forEach(a => {
    ['', 'nope', 'a'.repeat(48), e.token.toUpperCase()].forEach(t => assert.eq(e.post({ action: a, token: t, eventId: ev.event.eventId }).code, 'unauthorized', a + ' with token "' + t.slice(0, 6) + '"')); });
  assert.ok(e.get().ok && e.props.EMERGENCY_STOP === 'false', 'emergencyStop must not have worked'); });
test('logout kills the token', () => { const e = boot(); assert.ok(e.post({ action: 'adminLogout', token: e.token }).ok); assert.eq(e.post({ action: 'stats', token: e.token }).code, 'unauthorized'); });
test('createEvent validates input', () => { const e = boot(); const bad = o => e.post(Object.assign({ action: 'createEvent', token: e.token, title: 'T', coupleNames: 'A & B', eventDate: '2026-12-20' }, o));
  assert.eq(bad({ title: '' }).code, 'bad_request'); assert.eq(bad({ eventDate: '20-12-2026' }).code, 'bad_request'); assert.eq(bad({ eventDate: '2026-13-45' }).code, 'bad_request');
  assert.eq(bad({ uploadLimit: 0 }).code, 'bad_request'); assert.eq(bad({ uploadLimit: 5001 }).code, 'bad_request'); assert.eq(bad({ uploadLimit: 99999 }).code, 'bad_request');
  const maxLimit = bad({ uploadLimit: 5000 }); assert.ok(maxLimit.ok && maxLimit.event.uploadLimit === 5000, '5000 photos is the maximum accepted limit');
  assert.eq(bad({ expiresAt: '2026-01-01' }).code, 'bad_request');
  assert.eq(bad({ coupleEmail: 'not-an-email', coupleEmailConfirmed: true }).code, 'bad_request'); assert.eq(bad({ coupleEmail: 'a@gmail.com' }).code, 'bad_request', 'must confirm'); });
test('event ids are 20 random hex chars and unique', () => { const e = boot(); const ids = new Set(); for (let i = 0; i < 40; i++) { const id = mkEvent(e).event.eventId; assert.ok(/^[a-f0-9]{20}$/.test(id)); ids.add(id); } assert.eq(ids.size, 40); });
test('event folder is private, inside LOUD LEMONS, shared VIEW-ONLY with the couple, key stored hashed', () => {
  const e = boot(); const r = mkEvent(e, { coupleEmail: 'asha@gmail.com', coupleEmailConfirmed: true }); const f = e.folders[r.event.folderId];
  assert.eq(f._sharing, 'PRIVATE/NONE'); assert.eq(f._viewers, ['asha@gmail.com']); assert.eq(f._editors, []); assert.ok(r.sharedWithCouple);
  assert.ok(e.folders[e.props.MASTER_ID]._children.includes(f), 'in master'); assert.ok(!e.folders[e.props.MASTER_ID]._children.includes(e.folders[r.event.thumbsFolderId]), 'thumbs kept out of the couple folder');
  assert.ok(!JSON.stringify(e.sheetRows('Events')).includes(r.galleryKey)); assert.ok(!('galleryKeyHash' in r.event)); });
test('guests see only safe event fields', () => { const e = boot(); const r = mkEvent(e, { coupleEmail: 'asha@gmail.com', coupleEmailConfirmed: true });
  const g = e.get({ action: 'event', id: r.event.eventId }); const s = JSON.stringify(g); assert.ok(g.ok && g.event.accepting && g.session);
  ['folderId', 'thumbsFolderId', 'asha@gmail', 'uploadLimit', 'galleryKeyHash', r.event.folderId].forEach(x => assert.ok(!s.includes(x), 'leaked ' + x));
  assert.eq(e.get({ action: 'event', id: 'f'.repeat(20) }).code, 'event_not_found'); assert.eq(e.get({ action: 'event', id: '../../x' }).code, 'event_not_found'); });
test('valid JPEG saves into the right folder, row written, no Drive id leaked to guest', () => { const e = boot(); const ev = mkEvent(e); const u = uid();
  const r = up(e, ev, { uid: u, guestName: 'Meena', name: 'IMG_1.jpg', thumb: b64(jpeg(300)) }); assert.ok(r.ok && !r.duplicate); assert.ok(!('fileId' in r));
  const f = e.folders[ev.event.folderId]; assert.eq(f._files.map(x => x._name), [u + '.jpg']); assert.eq(f._files[0].getSize(), 800);
  assert.eq(e.folders[ev.event.thumbsFolderId]._files.length, 1); const row = e.sheetRows('Uploads')[1]; assert.eq([row[0], row[1], row[5], row[8]], [u, ev.event.eventId, 'Meena', 'saved']); });
test('duplicate upload id never creates a second file or row (also after cache expiry)', () => { const e = boot(); const ev = mkEvent(e); const u = uid();
  assert.ok(!up(e, ev, { uid: u }).duplicate); assert.ok(up(e, ev, { uid: u }).duplicate); e.advance(7 * HOUR); const again = up(e, ev, { uid: u }); assert.ok(again.duplicate && !again.repaired);
  assert.eq(e.folders[ev.event.folderId]._files.length, 1); assert.eq(rows(e, 'Uploads'), 1); assert.eq(e.props['cnt:' + ev.event.eventId], '1'); });
test('bad uploads are refused with the right code', () => { const e = boot(); const ev = mkEvent(e);
  const c = (o, code) => assert.eq(up(e, ev, o).code, code, JSON.stringify(Object.keys(o)));
  c({ data: b64(Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n'), Buffer.alloc(200)])) }, 'bad_type'); c({ mime: 'image/png' }, 'bad_type'); c({ data: b64(Buffer.from('hello world not a photo '.repeat(8))) }, 'bad_type');
  c({ data: b64(jpeg(4 * 1024 * 1024 + 10)) }, 'too_large'); c({ data: 'A'.repeat(6000000) }, 'too_large'); c({ data: '!!!notbase64!!!'.repeat(10) }, 'bad_type'); c({ data: 'QUJD' }, 'bad_request');
  c({ uid: undefined }, 'bad_request'); c({ uid: '../../etc/x y' }, 'bad_request'); c({ thumb: b64(Buffer.from('not jpeg '.repeat(20))) }, 'bad_type'); c({ thumb: b64(jpeg(200 * 1024)) }, 'bad_type');
  assert.eq(e.folders[ev.event.folderId]._files.length, 0, 'nothing saved'); });
test('closed / archived / expired / unknown / deleted events all refuse uploads and wishes', () => { const e = boot(); const ev = mkEvent(e); const id = ev.event.eventId;
  const both = code => { assert.eq(up(e, ev).code, code); assert.eq(wish(e, ev).code, code); };
  e.post({ action: 'setStatus', token: e.token, eventId: id, status: 'closed' }); both('event_closed'); assert.ok(!e.get({ action: 'event', id }).event.accepting);
  e.post({ action: 'setStatus', token: e.token, eventId: id, status: 'open' }); assert.ok(up(e, ev).ok, 'reopen works');
  e.post({ action: 'setStatus', token: e.token, eventId: id, status: 'archived' }); both('event_closed'); e.post({ action: 'setStatus', token: e.token, eventId: id, status: 'open' });
  e.advance(120 * DAY); both('event_expired');
  assert.eq(up(e, { event: { eventId: 'a'.repeat(20) } }).code, 'event_not_found'); assert.eq(up(e, { event: { eventId: 'x' } }).code, 'event_not_found'); });
test('closing takes effect immediately even though events are cached', () => { const e = boot(); const ev = mkEvent(e); assert.ok(up(e, ev).ok); e.post({ action: 'setStatus', token: e.token, eventId: ev.event.eventId, status: 'closed' }); assert.eq(up(e, ev).code, 'event_closed'); });
test('delete needs the exact event id, then trashes folders and stops the event', () => { const e = boot(); const ev = mkEvent(e); const id = ev.event.eventId;
  assert.eq(e.post({ action: 'deleteEvent', token: e.token, eventId: id }).code, 'confirm_required'); assert.eq(e.post({ action: 'deleteEvent', token: e.token, eventId: id, confirm: 'yes' }).code, 'confirm_required');
  assert.ok(e.post({ action: 'deleteEvent', token: e.token, eventId: id, confirm: id }).ok); assert.ok(e.folders[ev.event.folderId]._trashed && e.folders[ev.event.thumbsFolderId]._trashed);
  assert.eq(up(e, ev).code, 'event_not_found'); assert.eq(e.post({ action: 'listEvents', token: e.token }).events.length, 0); });
test('upload limit is enforced; a failed Drive write releases its slot', () => { let fail = false; const e = boot({ failCreateFile: () => fail }); const ev = mkEvent(e, { uploadLimit: 2 });
  fail = true; assert.eq(up(e, ev).code, 'server_error'); assert.eq(e.props['cnt:' + ev.event.eventId], '0'); fail = false;
  assert.ok(up(e, ev).ok && up(e, ev).ok); assert.eq(up(e, ev).code, 'event_full'); assert.eq(e.folders[ev.event.folderId]._files.length, 2); });
test('server errors give guests a safe message (no stack or internals)', () => { const e = boot({ failCreateFile: () => true }); const ev = mkEvent(e); const r = up(e, ev); assert.ok(r.retryable && r.code === 'server_error' && !/hiccup|stack|at /i.test(r.error)); assert.ok(e.logs.join('').includes('Drive hiccup'), 'real reason is logged for the owner'); });
test('busy lock gives a retryable answer, not a crash', () => { let busy = false; const e = boot({ lockBusy: () => busy }); const ev = mkEvent(e); sess(e, ev.event.eventId); busy = true; const r = up(e, ev); assert.ok(r.code === 'busy' && r.retryable); });
test('events are isolated: a guest cannot steer a photo into another event folder', () => { const e = boot(); const A = mkEvent(e), B = mkEvent(e);
  const r = up(e, A, { folderId: B.event.folderId, thumbsFolderId: B.event.thumbsFolderId, eventFolder: B.event.folderId }); assert.ok(r.ok);
  assert.eq(e.folders[A.event.folderId]._files.length, 1); assert.eq(e.folders[B.event.folderId]._files.length, 0);
  up(e, B); up(e, B); const ga = adm(e, 'gallery', { eventId: A.event.eventId }), gb = adm(e, 'gallery', { eventId: B.event.eventId }); assert.eq([ga.total, gb.total], [1, 2]);
  assert.eq(up(e, B, { session: sess(e, A.event.eventId) }).code, 'session_invalid', 'a ticket for event A is useless for event B'); });
test('wishes: saved, cleaned, limited, deduplicated, name and message required', () => { const e = boot(); const ev = mkEvent(e); const id = ev.event.eventId, w = uid();
  const r = wish(e, ev, { wishId: w, guestName: '  <b>Meena</b>\u0000 ', message: 'Be happy​!\r\n' + 'x'.repeat(600) }); assert.ok(r.ok && !r.duplicate);
  assert.ok(wish(e, ev, { wishId: w, message: 'again' }).duplicate); e.advance(7 * HOUR); assert.ok(wish(e, ev, { wishId: w, guestName: 'M' }).duplicate);
  const rs = e.sheetRows('Wishes'); assert.eq(rs.length, 2); assert.eq(rs[1][2], 'Meena'); assert.ok(rs[1][3].length === 500 && !rs[1][3].includes('​') && !rs[1][3].includes('\r'));
  assert.eq(wish(e, ev, { guestName: '   ' }).code, 'bad_request'); assert.eq(wish(e, ev, { message: '   ' }).code, 'bad_request'); assert.eq(wish(e, ev, { wishId: undefined }).code, 'bad_request'); });
test('formula injection is neutralised in Sheets and in the CSV export', () => { const e = boot(); const ev = mkEvent(e); const id = ev.event.eventId;
  ['=HYPERLINK("http://evil","x")', '+1+1', '-2+3', '@SUM(A1)'].forEach(f => wish(e, ev, { guestName: f, message: f }));
  up(e, ev, { name: '=cmd|calc', guestName: '=evil' });
  e.sheetRows('Wishes').slice(1).forEach(r => { assert.ok(r[2].startsWith("'") && r[3].startsWith("'")); }); const u = e.sheetRows('Uploads')[1]; assert.ok(u[4].startsWith("'") && u[5].startsWith("'"));
  const csv = adm(e, 'exportWishes', { eventId: id }).csv; csv.split('\r\n').slice(1).forEach(l => assert.ok(/^"'/.test(l), l));
  adm(e, 'wishes', { eventId: id }).wishes.forEach(w => assert.ok(!w.message.startsWith("'") && /^[=+\-@]/.test(w.message), 'admin view shows the clean text, not the apostrophe')); });
test('gallery: 12 thumbnails per page, pagination, key and token auth, wrong key refused', () => { const e = boot(); const ev = mkEvent(e); const id = ev.event.eventId;
  for (let i = 0; i < 15; i++) assert.ok(up(e, ev, { thumb: b64(jpeg(300, i + 1)), guestName: 'G' + i }).ok);
  const p1 = e.post({ action: 'gallery', eventId: id, galleryKey: ev.galleryKey }), p2 = e.post({ action: 'gallery', eventId: id, galleryKey: ev.galleryKey, page: 2 });
  assert.ok(p1.ok && p1.items.length === 12 && p1.hasMore && p1.total === 15); assert.ok(p2.items.length === 3 && !p2.hasMore); assert.ok(p1.items[0].thumb.length > 10 && p1.items[0].driveUrl.startsWith('https://drive.google.com/file/d/')); assert.eq(p1.event.coupleNames, 'Asha & Ravi');
  assert.eq(e.post({ action: 'gallery', eventId: id }).code, 'unauthorized'); assert.eq(e.post({ action: 'gallery', eventId: id, token: 'x' }).code, 'unauthorized');
  assert.ok(e.post({ action: 'gallery', eventId: id, token: e.token }).ok);
  const other = mkEvent(e); assert.eq(e.post({ action: 'gallery', eventId: other.event.eventId, galleryKey: ev.galleryKey }).code, 'unauthorized', 'key from event A must not open event B'); });
test('stats show uploads, storage and wishes', () => { const e = boot(); const ev = mkEvent(e); up(e, ev); up(e, ev); wish(e, ev);
  const s = adm(e, 'stats'); assert.eq([s.totals.uploads, s.totals.wishes, s.totals.events], [2, 1, 1]); assert.ok(s.totals.bytes >= 1600 && s.drive.usedBytes >= 1600 && s.drive.limitBytes > 0 && s.uploadsEnabled === true); assert.ok(!JSON.stringify(s).includes('galleryKeyHash')); });
test('update event edits fields and validates', () => { const e = boot(); const ev = mkEvent(e); const id = ev.event.eventId;
  const r = adm(e, 'updateEvent', { eventId: id, title: 'New <i>title</i>', uploadLimit: 40, theme: { accent: '#ffcc00', preset: 'sage', evil: 'x' } }); assert.ok(r.ok && r.event.title === 'New title' && r.event.uploadLimit === 40 && !('evil' in r.event.theme));
  assert.eq(adm(e, 'updateEvent', { eventId: id, theme: { accent: 'red;}</style>' } }).event.theme.accent, undefined);
  assert.eq(adm(e, 'updateEvent', { eventId: id, uploadLimit: 5000 }).event.uploadLimit, 5000);
  assert.eq(adm(e, 'updateEvent', { eventId: id, uploadLimit: 5001 }).code, 'bad_request');
  assert.eq(adm(e, 'updateEvent', { eventId: id, uploadLimit: -3 }).code, 'bad_request'); });
test('malformed requests are refused safely', () => { const e = boot();
  ['', '{', 'null', '[]', '"hi"', '{"action":5}', '{"action":"nope"}', '{"action":"stats"}'].forEach(b => { const r = e.post(b); assert.ok(r.ok === false && r.code, b); });
  assert.eq(e.post('x'.repeat(8 * 1024 * 1024)).code, 'too_large'); });
test('activity log records admin actions without secrets', () => { const e = boot(); mkEvent(e); const log = JSON.stringify(e.sheetRows('ActivityLog')); assert.ok(log.includes('create_event') && log.includes('login_ok')); assert.ok(!log.includes(e.token) && !log.includes(e.pass)); });
test('text like "I <3 you" keeps its characters, real HTML tags are removed', () => { const e = boot(); const ev = mkEvent(e);
  wish(e, ev, { message: 'We love you <3 so much <script>x</script>' }); assert.eq(e.sheetRows('Wishes')[1][3], 'We love you <3 so much x'); });

/* ===================== FIX 1: Drive saved, Sheets failed -> retry repairs the record ===================== */
test('FIX1 Sheets fails after Drive saved: guest is told to retry, file kept, no row yet, slot given back', () => { const e = boot(); const ev = mkEvent(e), id = ev.event.eventId; const fix = e.breakSheet('Uploads');
  const r = up(e, ev, { uid: 'photo-aaaa1111', thumb: b64(jpeg(300)) }); assert.ok(r.code === 'server_error' && r.retryable);
  assert.eq(folderFiles(e, ev).length, 1, 'photo is safe in Drive'); assert.eq(rows(e, 'Uploads'), 0); assert.eq(e.props['cnt:' + id], '0'); fix(); });
test('FIX1 the retry REPAIRS the missing row (not "duplicate"), counts it once, and the photo shows in the gallery', () => { const e = boot(); const ev = mkEvent(e), id = ev.event.eventId; const fix = e.breakSheet('Uploads');
  up(e, ev, { uid: 'photo-bbbb2222', thumb: b64(jpeg(300)), guestName: 'Meena', name: 'a.jpg' }); fix();
  const r = up(e, ev, { uid: 'photo-bbbb2222', thumb: b64(jpeg(300)), guestName: 'Meena', name: 'a.jpg' }); assert.ok(r.ok && r.repaired === true && r.duplicate === false, JSON.stringify(r));
  assert.eq(folderFiles(e, ev).length, 1, 'still exactly one file'); assert.eq(rows(e, 'Uploads'), 1); assert.eq(e.props['cnt:' + id], '1'); assert.eq(e.sheetRows('Uploads')[1][5], 'Meena');
  const g = adm(e, 'gallery', { eventId: id }); assert.eq(g.total, 1); assert.ok(g.items[0].thumb.length > 10, 'thumbnail created during repair');
  const third = up(e, ev, { uid: 'photo-bbbb2222' }); assert.ok(third.duplicate && !third.repaired); assert.eq(rows(e, 'Uploads'), 1, 'no second row'); assert.eq(adm(e, 'stats').totals.uploads, 1); });
test('FIX1 repair also works when the guest comes back hours later (cache expired) and when Sheets is still down on the first retry', () => { const e = boot(); const ev = mkEvent(e); const fix = e.breakSheet('Uploads');
  assert.eq(up(e, ev, { uid: 'photo-cccc3333' }).code, 'server_error'); assert.eq(up(e, ev, { uid: 'photo-cccc3333' }).code, 'server_error', 'still down: still retryable, nothing lost'); assert.eq(folderFiles(e, ev).length, 1);
  fix(); e.advance(8 * HOUR); const r = up(e, ev, { uid: 'photo-cccc3333', session: sess(e, ev.event.eventId, true) }); assert.ok(r.repaired); assert.eq(rows(e, 'Uploads'), 1); assert.eq(folderFiles(e, ev).length, 1); });
test('FIX1 a repair is allowed even when the event is exactly full (the photo is already stored)', () => { const e = boot(); const ev = mkEvent(e, { uploadLimit: 1 }); const fix = e.breakSheet('Uploads');
  up(e, ev, { uid: 'photo-dddd4444' }); fix(); assert.ok(up(e, ev, { uid: 'photo-dddd4444' }).repaired); assert.eq(up(e, ev).code, 'event_full'); });
test('FIX1 reconcile adopts photos that are in Drive but never got a row (guest never came back) and fixes counters', () => { const e = boot(); const ev = mkEvent(e), id = ev.event.eventId; const fix = e.breakSheet('Uploads');
  up(e, ev, { uid: 'orphan-aaaa1111' }); up(e, ev, { uid: 'orphan-bbbb2222' }); fix(); up(e, ev, { uid: 'normal-cccc3333' }); e.props['cnt:' + id] = '99';
  const r = adm(e, 'reconcile', { eventId: id }); assert.ok(r.ok && r.adopted === 2 && r.uploads === 3, JSON.stringify(r)); assert.eq(e.props['cnt:' + id], '3'); assert.eq(rows(e, 'Uploads'), 3); assert.eq(adm(e, 'gallery', { eventId: id }).total, 3);
  assert.eq(adm(e, 'reconcile', { eventId: id }).adopted, 0, 'second run changes nothing'); assert.eq(e.post({ action: 'reconcile', eventId: id }).code, 'unauthorized'); });

/* ===================== FIX 2: strangers cannot lock the admin out ===================== */
test('FIX2 any number of wrong passphrases never blocks the real admin', () => { const e = boot();
  for (let i = 0; i < 60; i++) assert.eq(e.post({ action: 'adminLogin', passphrase: 'wrong-wrong-wrong' }).code, 'unauthorized');
  for (let i = 0; i < 10; i++) assert.eq(e.post({ action: 'adminLogin', passphrase: 'abcdef-abcdef-abcdef-abcdef' }).code, 'unauthorized', 'right shape, wrong value');
  const r = e.post({ action: 'adminLogin', passphrase: e.pass }); assert.ok(r.ok && r.token, 'real admin signs in right after 70 wrong tries'); assert.ok(adm(Object.assign(e, { token: r.token }), 'stats').ok); });
test('FIX2 wrong guesses are slowed down (growing, capped), correct ones are not, and the log cannot be flooded', () => { const e = boot(); e.sleeps.length = 0;
  for (let i = 0; i < 30; i++) e.post({ action: 'adminLogin', passphrase: 'x' }); assert.ok(e.sleeps[0] === 100 && e.sleeps[3] > e.sleeps[0] && Math.max(...e.sleeps) === 1000, 'delays grow to the cap: ' + e.sleeps.slice(0, 14));
  const before = e.sleeps.length; assert.ok(e.post({ action: 'adminLogin', passphrase: e.pass }).ok); assert.eq(e.sleeps.length, before, 'correct passphrase waits for nothing');
  assert.ok(e.sheetRows('ActivityLog').filter(r => r[2] === 'login_failed').length <= 20, 'log capped at 20 failures per window');
  e.advance(11 * MIN); e.sleeps.length = 0; e.post({ action: 'adminLogin', passphrase: 'x' }); assert.eq(e.sleeps[0], 100, 'the slowdown resets after 10 quiet minutes'); });
test('FIX2 passphrase is accepted with stray spaces / capitals, rejected for other lengths; not_setup is reported', () => { const e = boot();
  assert.ok(e.post({ action: 'adminLogin', passphrase: '  ' + e.pass.toUpperCase() + ' ' }).ok); assert.eq(e.post({ action: 'adminLogin', passphrase: e.pass + 'a' }).code, 'unauthorized'); assert.eq(e.post({ action: 'adminLogin', passphrase: 12345 }).code, 'unauthorized');
  assert.eq(createEnv().post({ action: 'adminLogin', passphrase: 'a'.repeat(6) + '-' + 'a'.repeat(6) + '-' + 'a'.repeat(6) + '-' + 'a'.repeat(6) }).code, 'not_setup'); });
test('FIX2 resetAdminPassphrase gives a new passphrase and the old one stops working', () => { const e = boot(); e.logs.length = 0; e.ctx.resetAdminPassphrase(); const np = e.logs.join('\n').match(/copy now\):\n([a-f0-9-]+)/)[1];
  assert.eq(e.post({ action: 'adminLogin', passphrase: e.pass }).code, 'unauthorized'); assert.ok(e.post({ action: 'adminLogin', passphrase: np }).ok); });

/* ===================== FIX 3: 128-bit gallery key + guess protection ===================== */
test('FIX3 gallery keys are 32 hex characters (128 bits), random, shown once, stored only as a hash', () => { const e = boot(); const keys = new Set();
  for (let i = 0; i < 25; i++) { const r = mkEvent(e); assert.ok(/^[a-f0-9]{32}$/.test(r.galleryKey)); keys.add(r.galleryKey); assert.ok(!JSON.stringify(e.sheetRows('Events')).includes(r.galleryKey)); } assert.eq(keys.size, 25); });
test('FIX3 old-style short keys, wrong keys, non-hex keys and non-strings are all refused', () => { const e = boot(); const ev = mkEvent(e), id = ev.event.eventId;
  [ev.galleryKey.slice(0, 16), ev.galleryKey + '0', 'a'.repeat(32), ev.galleryKey.toUpperCase(), '../'.repeat(11), 12345678, null, { a: 1 }, [ev.galleryKey]].forEach(k => assert.eq(e.post({ action: 'gallery', eventId: id, galleryKey: k }).code, 'unauthorized', String(k).slice(0, 12)));
  assert.ok(e.post({ action: 'gallery', eventId: id, galleryKey: ev.galleryKey }).ok); });
test('FIX3 repeated wrong guesses get slower for that event only, and the couple\'s right key keeps working instantly', () => { const e = boot(); const A = mkEvent(e), B = mkEvent(e); e.sleeps.length = 0;
  for (let i = 0; i < 200; i++) e.post({ action: 'gallery', eventId: A.event.eventId, galleryKey: i.toString(16).padStart(32, '0') });
  assert.ok(e.sleeps.length === 30 && e.sleeps[0] === 100 && e.sleeps[1] === 200 && Math.max(...e.sleeps) === 1000, 'slowdown applied then stops sleeping: ' + e.sleeps.slice(0, 5) + ' n=' + e.sleeps.length);
  const before = e.sleeps.length; assert.ok(e.post({ action: 'gallery', eventId: A.event.eventId, galleryKey: A.galleryKey }).ok, 'right key still works after 200 wrong guesses'); assert.eq(e.sleeps.length, before, 'and is not slowed');
  e.sleeps.length = 0; e.post({ action: 'gallery', eventId: B.event.eventId, galleryKey: 'f'.repeat(32) }); assert.eq(e.sleeps, [100], 'event B has its own counter'); });
test('FIX3 reissuing the key kills the old one at once; admin-only; the new key works', () => { const e = boot(); const ev = mkEvent(e), id = ev.event.eventId;
  const r = adm(e, 'reissueGalleryKey', { eventId: id }); assert.ok(r.ok && /^[a-f0-9]{32}$/.test(r.galleryKey) && r.galleryKey !== ev.galleryKey);
  assert.eq(e.post({ action: 'gallery', eventId: id, galleryKey: ev.galleryKey }).code, 'unauthorized', 'old key dead'); assert.ok(e.post({ action: 'gallery', eventId: id, galleryKey: r.galleryKey }).ok);
  assert.eq(e.post({ action: 'reissueGalleryKey', eventId: id }).code, 'unauthorized'); assert.eq(adm(e, 'reissueGalleryKey', { eventId: 'b'.repeat(20) }).code, 'event_not_found'); });

/* ===================== FIX 4: real calendar dates ===================== */
test('FIX4 impossible dates are refused (30 Feb, 31 Apr/Jun/Sep/Nov, non-leap 29 Feb, 2100 is not a leap year, month 0/13, day 0)', () => { const e = boot();
  ['2026-02-30', '2026-02-31', '2026-04-31', '2026-06-31', '2026-09-31', '2026-11-31', '2025-02-29', '2023-02-29', '2100-02-29', '2026-00-10', '2026-13-01', '2026-12-00', '2026-12-32', '1999-12-31', '2101-01-01', '2026-1-5', 'abc', '', null, 20261220, '2026-12-20T00:00', ' 2026-12-20'].forEach(d =>
    assert.eq(e.post({ action: 'createEvent', token: e.token, title: 'T', coupleNames: 'A', eventDate: d }).code, 'bad_request', String(d))); assert.eq(rows(e, 'Events'), 0, 'no event, no folders created'); assert.eq(e.folders[e.props.MASTER_ID]._children.length, 1, 'only the _thumbnails root exists: no event folders were made'); });
test('FIX4 real leap days are accepted (2024, 2028, 2000) and expiry arithmetic crosses them correctly', () => { const e = boot();
  ['2024-02-29', '2028-02-29', '2000-02-29', '2026-02-28', '2026-12-31', '2026-04-30'].forEach(d => assert.ok(e.post({ action: 'createEvent', token: e.token, title: 'T', coupleNames: 'A', eventDate: d }).ok, d));
  assert.eq(mkEvent(e, { eventDate: '2024-02-15' }).event.expiresAt, '2024-03-16'); assert.eq(mkEvent(e, { eventDate: '2026-12-20' }).event.expiresAt, '2027-01-19'); });
test('FIX4 expiry date and updateEvent get the same strict checks', () => { const e = boot(); const ev = mkEvent(e), id = ev.event.eventId;
  assert.eq(e.post({ action: 'createEvent', token: e.token, title: 'T', coupleNames: 'A', eventDate: '2026-12-20', expiresAt: '2027-02-30' }).code, 'bad_request');
  assert.eq(adm(e, 'updateEvent', { eventId: id, eventDate: '2026-02-30' }).code, 'bad_request'); assert.eq(adm(e, 'updateEvent', { eventId: id, expiresAt: '2025-02-29' }).code, 'bad_request');
  assert.eq(adm(e, 'updateEvent', { eventId: id, expiresAt: '2026-12-19' }).code, 'bad_request', 'expiry before the event'); assert.eq(adm(e, 'updateEvent', { eventId: id, eventDate: '2027-06-01' }).code, 'bad_request', 'moving the date past the old expiry needs a new expiry');
  assert.ok(adm(e, 'updateEvent', { eventId: id, eventDate: '2028-02-29', expiresAt: '2028-03-30' }).ok); });

/* ===================== FIX 5: wish counters ===================== */
test('FIX5 a failed wish save rolls the counter back; the retry saves it once and counts once', () => { const e = boot(); const ev = mkEvent(e), id = ev.event.eventId; const fix = e.breakSheet('Wishes');
  const r = wish(e, ev, { wishId: 'wish-aaaa1111' }); assert.ok(r.code === 'server_error' && r.retryable); assert.eq(e.props['wcnt:' + id], '0', 'counter rolled back'); assert.eq(rows(e, 'Wishes'), 0); assert.eq(adm(e, 'stats').totals.wishes, 0);
  assert.eq(wish(e, ev, { wishId: 'wish-aaaa1111' }).code, 'server_error', 'Sheets still down: still safe to retry'); assert.eq(e.props['wcnt:' + id], '0');
  fix(); const ok = wish(e, ev, { wishId: 'wish-aaaa1111' }); assert.ok(ok.ok && !ok.duplicate); assert.eq(e.props['wcnt:' + id], '1'); assert.eq(rows(e, 'Wishes'), 1);
  assert.ok(wish(e, ev, { wishId: 'wish-aaaa1111' }).duplicate); assert.eq(e.props['wcnt:' + id], '1'); assert.eq(rows(e, 'Wishes'), 1); });
test('FIX5 failed saves cannot use up the wish limit', () => { const e = boot(); const ev = mkEvent(e), id = ev.event.eventId; const fix = e.breakSheet('Wishes');
  for (let i = 0; i < 30; i++) wish(e, ev, { session: sess(e, id, true) }); assert.eq(e.props['wcnt:' + id], '0'); fix(); assert.ok(wish(e, ev, { session: sess(e, id, true) }).ok); });
test('FIX5 reconcile repairs counters that drifted (photos, wishes, bytes)', () => { const e = boot(); const ev = mkEvent(e), id = ev.event.eventId; up(e, ev); up(e, ev); wish(e, ev);
  e.props['cnt:' + id] = '57'; e.props['wcnt:' + id] = '12'; e.props['bytes:' + id] = '1'; const r = adm(e, 'reconcile', { eventId: id });
  assert.eq([r.uploads, r.wishes, r.bytes], [2, 1, 1600]); const s = adm(e, 'stats'); assert.eq([s.totals.uploads, s.totals.wishes, s.totals.bytes], [2, 1, 1600]); });

/* ===================== FIX 6: abuse protection ===================== */
test('FIX6 a file that only STARTS like a JPEG is refused (needs a real frame header, scan and end marker)', () => { const e = boot(); const ev = mkEvent(e);
  const junk = Buffer.alloc(3000, 0x41); junk[0] = 0xff; junk[1] = 0xd8; junk[2] = 0xff; const good = jpeg(3000);
  const noEnd = Buffer.from(good); noEnd[noEnd.length - 1] = 0; const noSof = Buffer.from(good); noSof[20] = 0xff; noSof[21] = 0xe1;   // frame header turned into an APP1 marker
  const huge = jpeg(3000, 1, 20000, 20000), zero = jpeg(3000, 1, 0, 10), exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(2998)]);
  [junk, noEnd, noSof, huge, zero, exe, Buffer.concat([good, Buffer.from('<?php evil ?>')])].forEach((b, i) => assert.eq(up(e, ev, { data: b64(b) }).code, 'bad_type', 'case ' + i));
  assert.eq(rows(e, 'Uploads'), 0); assert.eq(folderFiles(e, ev).length, 0); assert.ok(up(e, ev, { data: b64(good) }).ok, 'a structurally valid JPEG passes'); assert.eq(up(e, ev, { data: b64(jpeg(3000, 2, 4000, 3000)) }).ok, true, 'a 12-megapixel header is fine'); });
test('FIX6 uploads and wishes need a valid, current guest ticket for THAT event', () => { const e = boot(); const A = mkEvent(e), B = mkEvent(e); const t = e.sessionFor(A.event.eventId);
  ['', undefined, null, 'x', t.slice(0, -1), t + 'a', t.replace(/.$/, c => c === '0' ? '1' : '0'), 12345].forEach(s => { assert.eq(up(e, A, { session: s }).code, 'session_invalid', String(s)); assert.eq(wish(e, A, { session: s }).code, 'session_invalid'); });
  assert.eq(up(e, B, { session: t }).code, 'session_invalid'); assert.ok(up(e, A, { session: t }).ok);
  const r = up(e, A, { session: t }); e.advance(25 * HOUR); assert.eq(up(e, A, { session: t }).code, 'session_expired'); assert.ok(up(e, A, { session: e.sessionFor(A.event.eventId) }).ok, 'a fresh ticket works'); assert.ok(up(e, A, { session: t }).retryable, 'client can refresh and retry'); });
test('FIX6 tickets are not handed out for closed events or while uploads are stopped', () => { const e = boot(); const ev = mkEvent(e), id = ev.event.eventId; adm(e, 'setStatus', { eventId: id, status: 'closed' });
  let g = e.get({ action: 'event', id }); assert.ok(!g.session && g.event.state === 'event_closed'); adm(e, 'setStatus', { eventId: id, status: 'open' }); adm(e, 'emergencyStop'); g = e.get({ action: 'event', id }); assert.ok(!g.session && g.event.state === 'disabled'); });
test('FIX6 per-event flood limit: too many photos in one minute -> retryable "rate_limited"; fine again next minute; failed attempts and repeats do not use the budget', () => { const e = boot(); const ev = mkEvent(e, { uploadLimit: 500 }); const t = sess(e, ev.event.eventId);
  const bigSession = () => e.sessionFor(ev.event.eventId); let ok = 0, limited = null;
  for (let i = 0; i < 125; i++) { const r = up(e, ev, { session: i % 100 === 0 ? bigSession() : t }); if (r.ok) ok++; else limited = r; }
  assert.eq(ok, 120); assert.ok(limited.code === 'rate_limited' && limited.retryable === true); assert.eq(folderFiles(e, ev).length, 120);
  e.advance(61 * 1000); assert.ok(up(e, ev, { session: bigSession() }).ok, 'next minute works'); });
test('FIX6 a retry of an already-saved photo does not eat the rate or session budget', () => { const e = boot(); const ev = mkEvent(e); const u = uid(); assert.ok(up(e, ev, { uid: u }).ok); for (let i = 0; i < 300; i++) assert.ok(up(e, ev, { uid: u }).duplicate);
  assert.ok(up(e, ev).ok); assert.eq(folderFiles(e, ev).length, 2); });
test('FIX6 one device ticket is capped at 200 photos and 5 wishes (then a clear, non-retryable answer)', () => { const e = boot(); const ev = mkEvent(e, { uploadLimit: 500 }), id = ev.event.eventId; const t = sess(e, id);
  for (let i = 0; i < 200; i++) { if (i && i % 100 === 0) e.advance(61 * 1000); assert.ok(up(e, ev, { session: t }).ok, 'photo ' + i); }
  e.advance(61 * 1000); const r = up(e, ev, { session: t }); assert.ok(r.code === 'session_limit' && !r.retryable); assert.ok(up(e, ev, { session: e.sessionFor(id) }).ok, 'another phone is unaffected');
  for (let i = 0; i < 5; i++) assert.ok(wish(e, ev, { session: t, message: 'wish ' + i }).ok); assert.eq(wish(e, ev, { session: t, message: 'one too many' }).code, 'session_limit'); assert.eq(rows(e, 'Wishes'), 5); });
test('FIX6 wish flood: 30 per event per minute, then rate_limited; bot honeypot field is silently dropped; same words twice = one wish', () => { const e = boot(); const ev = mkEvent(e), id = ev.event.eventId; let ok = 0, lim = 0;
  for (let i = 0; i < 40; i++) { const r = wish(e, ev, { session: e.sessionFor(id), message: 'message ' + i }); if (r.ok) ok++; else if (r.code === 'rate_limited') lim++; } assert.eq([ok, lim], [30, 10]); assert.eq(rows(e, 'Wishes'), 30);
  e.advance(61 * 1000); const bot = wish(e, ev, { website: 'http://spam.example', message: 'buy now' }); assert.ok(bot.ok); assert.eq(rows(e, 'Wishes'), 30, 'honeypot wish not stored');
  assert.ok(wish(e, ev, { message: 'Same words', guestName: 'Sam' }).ok); const dup = wish(e, ev, { message: 'Same words', guestName: 'Sam' }); assert.ok(dup.duplicate); assert.eq(rows(e, 'Wishes'), 31); });
test('FIX6 the real couple limit still protects their quota: junk can not exceed the per-event photo limit', () => { const e = boot(); const ev = mkEvent(e, { uploadLimit: 5 }); for (let i = 0; i < 8; i++) up(e, ev); assert.eq(folderFiles(e, ev).length, 5); assert.eq(up(e, ev).code, 'event_full'); });

/* ===================== FIX 7: setup and emergency stop ===================== */
test('FIX7 emergency stop survives re-running setupAll (the bug: it used to switch uploads back ON)', () => { const e = boot(); const ev = mkEvent(e);
  e.ctx.emergencyStop(); assert.eq(up(e, ev).code, 'disabled'); e.logs.length = 0; e.ctx.setupAll(); e.ctx.setupAll(); assert.eq(e.props.EMERGENCY_STOP, 'true'); assert.eq(up(e, ev).code, 'disabled'); assert.eq(wish(e, ev).code, 'disabled');
  assert.ok(/STOPPED/.test(e.logs.join('')), 'setup tells the owner uploads are still stopped'); e.ctx.resume(); assert.ok(up(e, ev).ok); });
test('FIX7 nothing but resume can lift it: resetAdminPassphrase, admin login/logout, reopening an event, stats do not', () => { const e = boot(); const ev = mkEvent(e), id = ev.event.eventId; adm(e, 'emergencyStop');
  e.ctx.resetAdminPassphrase(); e.logs.length = 0; adm(e, 'setStatus', { eventId: id, status: 'closed' }); adm(e, 'setStatus', { eventId: id, status: 'open' }); adm(e, 'updateEvent', { eventId: id, title: 'x' }); adm(e, 'stats'); adm(e, 'reconcile', { eventId: id });
  assert.eq(e.props.EMERGENCY_STOP, 'true'); assert.eq(up(e, ev).code, 'disabled'); assert.eq(adm(e, 'stats').uploadsEnabled, false); assert.ok(!e.get({ action: 'event', id }).event.accepting);
  assert.ok(adm(e, 'resume').ok); assert.ok(up(e, ev).ok); });
test('FIX7 fails closed: if the stop flag is missing or corrupted, uploads are refused until resume() is run', () => { const e = boot(); const ev = mkEvent(e); sess(e, ev.event.eventId);
  delete e.props.EMERGENCY_STOP; assert.eq(up(e, ev).code, 'disabled'); e.props.EMERGENCY_STOP = 'TRUE '; assert.eq(up(e, ev).code, 'disabled'); e.props.EMERGENCY_STOP = 'false'; assert.ok(up(e, ev).ok);
  const fresh = createEnv(); assert.eq(fresh.props.EMERGENCY_STOP, undefined); fresh.setup(); assert.eq(fresh.props.EMERGENCY_STOP, 'false', 'the very first setup starts with uploads ON'); });
test('FIX7 a stop followed by an event-delete/create does not reopen the gates, and wishes obey the same stop', () => { const e = boot(); adm(e, 'emergencyStop'); const ev = mkEvent(e); assert.eq(wish(e, ev, { session: 'x' }).code, 'disabled'); assert.eq(e.get({ action: 'event', id: ev.event.eventId }).event.state, 'disabled'); });
test('FIX7 the stop is logged, admin-only, and guests see "retryable" so queued photos wait instead of failing', () => { const e = boot(); const ev = mkEvent(e); assert.eq(e.post({ action: 'emergencyStop' }).code, 'unauthorized'); assert.eq(e.props.EMERGENCY_STOP, 'false');
  adm(e, 'emergencyStop'); const r = up(e, ev); assert.ok(r.code === 'disabled' && r.retryable); assert.ok(JSON.stringify(e.sheetRows('ActivityLog')).includes('emergency_stop')); });

/* ===================== other admin features ===================== */
test('updateEvent can share with a new couple email only after confirmation (view-only)', () => { const e = boot(); const ev = mkEvent(e), id = ev.event.eventId;
  assert.eq(adm(e, 'updateEvent', { eventId: id, coupleEmail: 'new@gmail.com' }).code, 'bad_request'); assert.eq(adm(e, 'updateEvent', { eventId: id, coupleEmail: 'nope', coupleEmailConfirmed: true }).code, 'bad_request');
  const r = adm(e, 'updateEvent', { eventId: id, coupleEmail: 'new@gmail.com', coupleEmailConfirmed: true }); assert.ok(r.ok && r.sharedWithCouple); assert.eq(e.folders[ev.event.folderId]._viewers, ['new@gmail.com']); assert.eq(e.folders[ev.event.folderId]._editors, []); });

/* ===================== v3: the six defects found in the phase2-2 audit (each test failed on phase2-2) ===================== */
test('V3-1 anyone flooding the PUBLIC event link cannot stop new guests from getting in', () => { const e = boot(); const ev = mkEvent(e), id = ev.event.eventId;
  for (let i = 0; i < 400; i++) assert.ok(e.get({ action: 'event', id }).ok, 'request ' + i); const g = e.get({ action: 'event', id }); assert.ok(g.ok && g.session && g.event.accepting); assert.ok(up(e, ev, { session: g.session }).ok, 'a new guest can still upload'); });
test('V3-2 failed uploads do not use up the rate-limit or per-device budgets', () => { const e = boot(); const ev = mkEvent(e, { uploadLimit: 500 }); const s = sess(e, ev.event.eventId); const fix = e.breakSheet('Uploads');
  for (let i = 0; i < 230; i++) assert.eq(up(e, ev).code, 'server_error'); fix();
  for (let i = 0; i < 5; i++) assert.ok(up(e, ev).ok, 'healthy upload ' + i + ' after 230 failed attempts'); assert.eq(e.props['cnt:' + ev.event.eventId], '5'); });
test('V3-3 two different guests with the same name and wish both get saved; the same phone repeating itself is still ignored', () => { const e = boot(); const ev = mkEvent(e);
  const a = e.sessionFor(ev.event.eventId), b = e.sessionFor(ev.event.eventId); assert.ok(a !== b);
  assert.ok(!wish(e, ev, { session: a, guestName: 'Priya', message: 'Congratulations!' }).duplicate); assert.ok(!wish(e, ev, { session: b, guestName: 'Priya', message: 'Congratulations!' }).duplicate, 'second guest is NOT dropped');
  assert.eq(rows(e, 'Wishes'), 2); assert.ok(wish(e, ev, { session: a, guestName: 'Priya', message: 'Congratulations!' }).duplicate, 'same phone, same words = repeat'); assert.eq(rows(e, 'Wishes'), 2); });
test('V3-4 secrets use every random bit: no fixed digits (gallery key = 128 real bits, passphrase = 96)', () => { const e = boot(); const keys = []; for (let i = 0; i < 500; i++) keys.push(e.ctx.randomHex_(32));
  for (let pos = 0; pos < 32; pos++) { const seen = new Set(keys.map(k => k[pos])); assert.eq(seen.size, 16, 'hex position ' + pos + ' only ever shows ' + [...seen].join('')); }
  const pass = e.ctx.makeAdminPassphrase_(); assert.ok(/^[a-f0-9]{6}(-[a-f0-9]{6}){3}$/.test(pass)); assert.eq(e.ctx.randomHex_(100).length, 100); });
test('V3-5 wrong-guess slowdown is bounded: at most 1 s per request and no sleeping at all once 30 recent guesses failed (cannot tie up Apps Script)', () => { const e = boot(); e.sleeps.length = 0;
  for (let i = 0; i < 120; i++) e.post({ action: 'adminLogin', passphrase: 'x' }); assert.ok(Math.max(...e.sleeps) <= 1000 && e.sleeps.length === 30, 'sleeps: ' + e.sleeps.length);
  assert.ok(e.post({ action: 'adminLogin', passphrase: e.pass }).ok, 'real admin still signs in after 120 wrong guesses'); });
test('V3-6 backend source contains only plain ASCII (no invisible characters that copy/paste can drop)', () => { ['Config', 'Security', 'Auth', 'Abuse', 'SheetService', 'DriveService', 'DriveOAuth', 'Events', 'Uploads', 'Wishes', 'Admin', 'Code'].forEach(n => { const t = fs.readFileSync(path.join(__dirname, '../backend', n + '.gs'), 'utf8'); const m = /[^\x00-\x7F]/.exec(t); assert.ok(!m, n + '.gs has non-ASCII char U+' + (m && m[0].charCodeAt(0).toString(16))); }); });
test('V3-6b sanitizer still removes zero-width and bidi characters', () => { const e = boot(); assert.eq(e.ctx.sanitizeText_('a​b‮c﻿d⁦e', 50), 'abcde'); });
/* ===================== v3: Google sign-in, couple access, photo fetch, delete ===================== */
const CID = '123456789-testclient.apps.googleusercontent.com';
const OAUTH_ORIGIN = 'https://saravanandeepak2007-sys.github.io';
function bootG(extra) { const e = boot(extra); e.ctx.setGoogleClientId(CID); e.ctx.setGoogleOAuthRedirectUri(OAUTH_ORIGIN); e.ctx.setAdminEmails('Owner@Gmail.com'); return e; }
const glogin = (e, email, over) => e.post({ action: 'googleLogin', idToken: e.mkIdToken(email, over) });
function beginDrive(e, login) { return e.post({ action: 'beginDriveConnect', token: login.token }); }
function connectDrive(e, email, login) {
  e.props.GOOGLE_CLIENT_SECRET = 'test-client-secret-that-is-long-enough';
  login = login || glogin(e, email);
  const started = beginDrive(e, login);
  return e.post({ action: 'connectDrive', token: login.token, state: started.state, code: e.driveCodeFor(email) });
}
test('G1 config tells the page the client id (public, not secret) and nothing else', () => { const e = bootG(); const c = e.get({ action: 'config' }); assert.eq(Object.keys(c).sort(), ['googleClientId', 'ok', 'version']); assert.eq(c.googleClientId, CID); });
test('G1b Drive OAuth state is bound to the admin session, expires, and can be consumed only once', () => {
  const e = bootG(), a = glogin(e, 'state-a@gmail.com'), b = glogin(e, 'state-b@gmail.com');
  e.props.GOOGLE_CLIENT_SECRET = 'test-client-secret-that-is-long-enough';
  assert.eq(beginDrive(e, { token: e.token }).code, 'forbidden', 'passphrase/global identity cannot be linked as a photographer');
  const state = beginDrive(e, a).state, code = e.driveCodeFor('state-a@gmail.com');
  assert.ok(/^[a-f0-9]{64}$/.test(state));
  assert.eq(e.post({ action: 'connectDrive', token: b.token, state, code }).code, 'oauth_state_invalid', 'a different admin session cannot consume state');
  assert.eq(e.post({ action: 'connectDrive', token: a.token, state: 'f'.repeat(64), code }).code, 'oauth_state_invalid', 'unknown state refused');
  const connected = e.post({ action: 'connectDrive', token: a.token, state, code });
  assert.ok(connected.ok);
  assert.eq(e.post({ action: 'connectDrive', token: a.token, state, code: e.driveCodeFor('state-a@gmail.com') }).code, 'oauth_state_invalid', 'state replay refused');
  assert.eq(e.oauthRequests.find(x => x.payload.grant_type === 'authorization_code').payload.redirect_uri, OAUTH_ORIGIN);
  const expired = beginDrive(e, a).state;
  e.advance(601000);
  assert.eq(e.post({ action: 'connectDrive', token: a.token, state: expired, code: e.driveCodeFor('state-a@gmail.com') }).code, 'oauth_state_invalid');
});
test('G1c Drive permission is verified before a refresh token is stored', () => {
  const e = bootG({ driveScope: 'openid email' }), login = glogin(e, 'scope-owner@gmail.com');
  e.props.GOOGLE_CLIENT_SECRET = 'test-client-secret-that-is-long-enough';
  const state = beginDrive(e, login).state;
  const denied = e.post({ action: 'connectDrive', token: login.token, state, code: e.driveCodeFor('scope-owner@gmail.com') });
  assert.eq(denied.code, 'drive_scope_missing');
  assert.ok(!e.props[e.ctx.driveRefreshKey_('scope-owner@gmail.com')], 'insufficient authorization is not stored');
});
test('G2 owner e-mail signs in with Google -> admin token that really works; no passphrase involved', () => { const e = bootG(); const r = glogin(e, 'owner@gmail.com'); assert.ok(r.ok && r.role === 'admin' && /^[a-f0-9]{48}$/.test(r.token));
  assert.ok(e.post({ action: 'stats', token: r.token }).ok); assert.ok(!JSON.stringify(e.cacheStore).includes(r.token), 'only a hash of the token is stored'); });
test('G3 couple e-mail (the one on a wedding) gets a couple token: can open its own gallery but not admin actions', () => { const e = bootG(); const A = mkEvent(e, { coupleEmail: 'Asha@Gmail.com', coupleEmailConfirmed: true }), B = mkEvent(e);
  const r = glogin(e, 'asha@gmail.com'); assert.ok(r.ok && r.role === 'couple'); assert.eq(e.post({ action: 'stats', token: r.token }).code, 'unauthorized'); assert.eq(e.post({ action: 'listEvents', token: r.token }).code, 'unauthorized');
  assert.ok(e.post({ action: 'gallery', eventId: A.event.eventId, token: r.token }).ok, 'own event'); assert.eq(e.post({ action: 'gallery', eventId: B.event.eventId, token: r.token }).code, 'unauthorized', 'someone else\'s event');
  const ce = e.post({ action: 'coupleEvents', token: r.token }); assert.ok(ce.ok && ce.events.length === 1 && ce.events[0].eventId === A.event.eventId); const s = JSON.stringify(ce); assert.ok(!s.includes('folderId') && !s.includes('galleryKey') && !s.includes(A.event.folderId)); });
test('G4 new Google accounts are provisioned; unverified, wrong-client, expired, forged and garbage tokens are refused', () => { const e = bootG(); mkEvent(e, { coupleEmail: 'asha@gmail.com', coupleEmailConfirmed: true });
  const stranger = glogin(e, 'stranger@gmail.com'); assert.ok(stranger.ok && stranger.role === 'admin');
  assert.eq(e.sheetRows('Accounts').filter(r => r[0] === 'stranger@gmail.com').length, 1, 'workspace account created once');
  assert.eq(glogin(e, 'asha@gmail.com', { email_verified: 'false' }).code, 'unauthorized'); assert.eq(glogin(e, 'asha@gmail.com', { aud: 'other.apps.googleusercontent.com' }).code, 'unauthorized');
  assert.eq(glogin(e, 'asha@gmail.com', { exp: 100 }).code, 'unauthorized'); assert.eq(glogin(e, 'asha@gmail.com', { iss: 'https://evil.example' }).code, 'unauthorized');
  const forged = e.mkIdToken('owner@gmail.com'); delete e.tokenInfo[forged]; assert.eq(e.post({ action: 'googleLogin', idToken: forged }).code, 'unauthorized', 'Google says it is not valid');
  ['', 'abc', 'a.b.c', 123, null, 'x'.repeat(5000)].forEach(t => assert.eq(e.post({ action: 'googleLogin', idToken: t }).code, 'unauthorized')); });
test('G13 Google accounts connect isolated personal Drives and cannot access another account wedding', () => {
  const e = bootG(), a = glogin(e, 'photo-a@gmail.com'), b = glogin(e, 'photo-b@gmail.com');
  const legacy = mkEvent(e);
  assert.eq(legacy.event.storageMode || '', '', 'existing/passphrase wedding remains on legacy service Drive');
  const legacyFolderId = legacy.event.folderId;
  assert.ok(a.ok && a.role === 'admin' && b.ok && b.role === 'admin');
  assert.ok(!a.driveConnected && !b.driveConnected);
  assert.ok(connectDrive(e, 'photo-a@gmail.com', a).ok && connectDrive(e, 'photo-b@gmail.com', b).ok);
  const aWorkspace = e.sheetRows('Accounts').find(r => r[0] === 'photo-a@gmail.com'), bWorkspace = e.sheetRows('Accounts').find(r => r[0] === 'photo-b@gmail.com');
  assert.ok(aWorkspace && bWorkspace && aWorkspace[1] !== bWorkspace[1] && aWorkspace[2] !== bWorkspace[2]);
  assert.eq(e.driveFiles[aWorkspace[1]].owner, 'photo-a@gmail.com'); assert.eq(e.driveFiles[bWorkspace[1]].owner, 'photo-b@gmail.com');
  const create = (token, names) => e.post({ action: 'createEvent', token, title: 'Wedding', coupleNames: names, eventDate: '2026-12-20' });
  const weddingA = create(a.token, 'A'), weddingB = create(b.token, 'B');
  assert.ok(weddingA.ok && weddingB.ok);
  const firstGuestUpload = up(e, { event: weddingA.event }, { uid: 'offline-guest-aaaa1111' });
  assert.ok(firstGuestUpload.ok, 'guest upload succeeds without a photographer token/session');
  assert.eq(e.driveFiles[e.sheetRows('Uploads').find(r => r[0] === 'offline-guest-aaaa1111')[2]].owner, 'photo-a@gmail.com');
  e.advance(55 * MIN);
  assert.ok(up(e, { event: weddingA.event }, { uid: 'offline-guest-bbbb2222' }).ok, 'guest upload refreshes the photographer token while the photographer is offline');
  assert.ok(e.oauthRequests.some(x => x.payload.grant_type === 'refresh_token'));
  assert.eq(e.driveFiles[weddingA.event.folderId].owner, 'photo-a@gmail.com'); assert.eq(e.driveFiles[weddingA.event.folderId].parentId, aWorkspace[1]);
  assert.eq(e.driveFiles[weddingB.event.folderId].owner, 'photo-b@gmail.com'); assert.eq(e.driveFiles[weddingB.event.folderId].parentId, bWorkspace[1]);
  assert.eq(e.post({ action: 'listEvents', token: a.token }).events.map(x => x.eventId), [weddingA.event.eventId]);
  assert.eq(e.post({ action: 'stats', token: b.token }).totals.events, 1);
  assert.eq(e.post({ action: 'updateEvent', token: a.token, eventId: weddingB.event.eventId, title: 'Stolen' }).code, 'event_not_found');
  assert.eq(e.post({ action: 'gallery', token: b.token, eventId: weddingA.event.eventId }).code, 'unauthorized');
  assert.eq(e.post({ action: 'emergencyStop', token: a.token }).code, 'forbidden');
  assert.eq(e.props.EMERGENCY_STOP, 'false', 'tenant cannot change the global upload stop');
  assert.eq(e.folders[legacyFolderId].getId(), legacyFolderId, 'legacy wedding storage is unchanged');
  const again = glogin(e, 'photo-a@gmail.com');
  assert.ok(again.ok && again.driveConnected && e.sheetRows('Accounts').filter(r => r[0] === 'photo-a@gmail.com').length === 1);
  assert.eq(e.post({ action: 'listEvents', token: e.token }).events.length, 3, 'global owner retains access to legacy and account weddings');
});
test('G17 Drive authorization must match the signed-in account and never returns OAuth tokens to the browser', () => {
  const e = bootG(), login = glogin(e, 'linked@gmail.com');
  e.props.GOOGLE_CLIENT_SECRET = 'test-client-secret-that-is-long-enough';
  const mismatchState = beginDrive(e, login).state;
  const mismatch = e.post({ action: 'connectDrive', token: login.token, state: mismatchState, code: e.driveCodeFor('other@gmail.com') });
  assert.eq(mismatch.code, 'drive_account_mismatch');
  assert.ok(!e.props[e.ctx.driveRefreshKey_('linked@gmail.com')], 'mismatched refresh token was not stored');
  const connectedState = beginDrive(e, login).state;
  const connected = e.post({ action: 'connectDrive', token: login.token, state: connectedState, code: e.driveCodeFor('linked@gmail.com') });
  assert.ok(connected.ok && connected.driveConnected);
  assert.ok(!JSON.stringify(connected).includes('refresh:') && !JSON.stringify(connected).includes('access:'));
  assert.eq(e.props[e.ctx.driveRefreshKey_('linked@gmail.com')], 'refresh:linked@gmail.com');
  assert.ok(!JSON.stringify(e.props).includes('access:'));
});
test('G14 workspace creation is capped at 25 new accounts per day, while repeat sign-in is idempotent', () => {
  const e = bootG(), emails = [];
  for (let i = 0; i < e.ctx.MAX_NEW_WORKSPACES_PER_DAY; i++) {
    const email = 'new' + i + '@gmail.com', r = e.ctx.ensureAccountWorkspace_(email);
    assert.ok(r.ok, 'workspace ' + i + ' should be provisioned'); emails.push(email);
  }
  assert.eq(e.ctx.ensureAccountWorkspace_('over-limit@gmail.com').code, 'rate_limited');
  assert.ok(e.ctx.ensureAccountWorkspace_(emails[0]).ok, 'existing workspace sign-in remains available');
  assert.eq(rows(e, 'Accounts'), e.ctx.MAX_NEW_WORKSPACES_PER_DAY);
});
test('G15 account photo storage has a 1 TB application cap and deleted photos release the quota', () => {
  const e = bootG(), login = glogin(e, 'storage-owner@gmail.com');
  assert.ok(connectDrive(e, 'storage-owner@gmail.com', login).ok);
  const limit = e.ctx.ACCOUNT_STORAGE_LIMIT_BYTES;
  assert.eq(limit, 1024 * 1024 * 1024 * 1024, 'per-photographer cap is 1 TB in 1024-based units');
  const made = e.post({ action: 'createEvent', token: login.token, title: 'Wedding', coupleNames: 'A & B', eventDate: '2026-12-20' });
  assert.ok(made.ok);
  e.ctx.appendObj_('StorageReservations', { email: 'storage-owner@gmail.com', eventId: made.event.eventId, uploadId: 'pending-upload', bytes: limit - 800, createdAt: new Date().toISOString() });
  const totalStorage = () => e.ctx.accountStorageUsed_('storage-owner@gmail.com') + e.ctx.accountStorageReserved_('storage-owner@gmail.com');
  const first = uid(), second = uid(), ev = { event: made.event };
  assert.ok(e.post({ action: 'reconcile', token: login.token, eventId: made.event.eventId }).ok);
  assert.eq(totalStorage(), limit - 800, 'reconcile preserves active upload reservations');
  assert.ok(up(e, ev, { uid: first }).ok);
  assert.eq(totalStorage(), limit);
  assert.eq(up(e, ev, { uid: second }).code, 'account_storage_full');
  assert.ok(e.post({ action: 'deletePhoto', token: login.token, eventId: made.event.eventId, uploadId: first }).ok);
  assert.eq(totalStorage(), limit - 800);
  assert.ok(up(e, ev, { uid: second }).ok, 'space freed by delete is reusable');
});
test('G16 upload recovery consumes only its matching storage reservation', () => {
  const e = bootG(), login = glogin(e, 'recovery-owner@gmail.com');
  assert.ok(connectDrive(e, 'recovery-owner@gmail.com', login).ok);
  const made = e.post({ action: 'createEvent', token: login.token, title: 'Wedding', coupleNames: 'A & B', eventDate: '2026-12-20' });
  assert.ok(made.ok);
  const id = 'recovered-upload-1', eventId = made.event.eventId;
  e.ctx.appendObj_('StorageReservations', { email: 'recovery-owner@gmail.com', eventId, uploadId: id, bytes: 800, createdAt: new Date().toISOString() });
  const fileBytes = Array.from(jpeg(800), b => b > 127 ? b - 256 : b);
  e.driveSeedFile('recovery-owner@gmail.com', made.event.folderId, id + '.jpg', fileBytes);
  const recovered = up(e, { event: made.event }, { uid: id });
  assert.ok(recovered.ok && recovered.repaired);
  assert.eq(rows(e, 'Uploads'), 1);
  assert.eq(e.sheetRows('StorageReservations').filter(r => r[0] === 'recovery-owner@gmail.com').length, 0);
  assert.eq(e.ctx.accountStorageUsed_('recovery-owner@gmail.com'), 800);
  assert.eq(e.ctx.accountStorageReserved_('recovery-owner@gmail.com'), 0);
  const failedId = 'failed-write-upload', restore = e.breakSheet('Uploads');
  assert.eq(up(e, { event: made.event }, { uid: failedId }).code, 'server_error');
  restore();
  assert.eq(e.ctx.accountStorageReserved_('recovery-owner@gmail.com'), 800, 'saved Drive file keeps its reservation after a failed sheet write');
  const retry = up(e, { event: made.event }, { uid: failedId });
  assert.ok(retry.ok && retry.repaired);
  assert.eq(rows(e, 'Uploads'), 2);
  assert.eq(e.ctx.accountStorageReserved_('recovery-owner@gmail.com'), 0);
  assert.eq(e.ctx.accountStorageUsed_('recovery-owner@gmail.com'), 1600);
});
test('G18 revoked Drive access returns a clear retryable response without consuming upload reservation', () => {
  const e = bootG(), email = 'revoked-owner@gmail.com', login = glogin(e, email);
  assert.ok(connectDrive(e, email, login).ok);
  const made = e.post({ action: 'createEvent', token: login.token, title: 'Wedding', coupleNames: 'A & B', eventDate: '2026-12-20' });
  assert.ok(made.ok);
  e.driveRevoke(email);
  const failed = up(e, { event: made.event });
  assert.eq(failed.code, 'drive_reconnect_required');
  assert.ok(failed.retryable && /reconnect Google Drive/i.test(failed.error));
  assert.eq(e.ctx.accountStorageReserved_(email), 0);
  assert.eq(rows(e, 'Uploads'), 0);
  assert.eq(e.post({ action: 'stats', token: login.token }).code, 'drive_reconnect_required');
  assert.ok(!e.props[e.ctx.driveRefreshKey_(email)], 'invalid_grant clears the unusable refresh credential');
});
test('G19 disconnect revokes only the signed-in account token and preserves its Drive files and wedding records', () => {
  const e = bootG(), login = glogin(e, 'disconnect-owner@gmail.com');
  assert.ok(connectDrive(e, 'disconnect-owner@gmail.com', login).ok);
  const made = e.post({ action: 'createEvent', token: login.token, title: 'Wedding', coupleNames: 'A & B', eventDate: '2026-12-20' });
  assert.ok(made.ok);
  const folderId = made.event.folderId, refreshKey = e.ctx.driveRefreshKey_('disconnect-owner@gmail.com');
  const result = e.post({ action: 'disconnectDrive', token: login.token });
  assert.ok(result.ok && !result.driveConnected && result.revoked);
  assert.ok(!e.props[refreshKey]);
  assert.ok(e.driveFiles[folderId] && !e.driveFiles[folderId].trashed, 'disconnect does not delete data');
  assert.ok(e.sheetRows('Events').some(r => r[0] === made.event.eventId), 'wedding record remains');
  assert.eq(e.post({ action: 'createEvent', token: login.token, title: 'Blocked', coupleNames: 'A & B', eventDate: '2026-12-20' }).code, 'drive_not_connected');
  const repeated = e.post({ action: 'disconnectDrive', token: login.token });
  assert.ok(repeated.ok && !repeated.driveConnected && !repeated.revoked, 'already-absent credentials are locally disconnected without claiming another Google revocation');
});
test('G20 transient personal-Drive API failure releases the reservation and guest retry succeeds once', () => {
  let unavailable = false;
  const e = bootG({ failDriveRequest: () => unavailable }), email = 'retry-owner@gmail.com', login = glogin(e, email);
  assert.ok(connectDrive(e, email, login).ok);
  const made = e.post({ action: 'createEvent', token: login.token, title: 'Retry wedding', coupleNames: 'A & B', eventDate: '2026-12-20' });
  assert.ok(made.ok);
  const id = 'drive-api-retry-aaaa1111';
  unavailable = true;
  const failed = up(e, { event: made.event }, { uid: id });
  assert.eq(failed.code, 'server_error');
  assert.ok(failed.retryable);
  assert.eq(e.ctx.accountStorageReserved_(email), 0);
  assert.eq(rows(e, 'Uploads'), 0);
  unavailable = false;
  const retried = up(e, { event: made.event }, { uid: id });
  assert.ok(retried.ok);
  assert.eq(rows(e, 'Uploads'), 1);
  assert.eq(e.ctx.accountStorageUsed_(email), 800);
});
test('G5 garbage tokens never reach Google (no quota burn); real-looking ones are rate-limited', () => { const e = bootG(); const before = e.fetchLog.length;
  for (let i = 0; i < 50; i++) e.post({ action: 'googleLogin', idToken: 'junk' + i + '.' + 'a'.repeat(20) + '.' + 'b'.repeat(20) }); assert.eq(e.fetchLog.length, before, 'no Google calls for junk');
  let lim = 0; for (let i = 0; i < 80; i++) { const r = glogin(e, 'owner@gmail.com'); if (r.code === 'rate_limited') lim++; } assert.ok(lim >= 15 && e.fetchLog.length <= 61, 'limited: ' + lim + ' calls ' + e.fetchLog.length); });
test('G6 Google unreachable -> retryable error, not a login; sign-in not set up -> clear message', () => { const e = bootG(); const e2 = createEnv({ googleDown: true }); e2.setup(); e2.ctx.setGoogleClientId(CID); e2.ctx.setAdminEmails('owner@gmail.com');
  const r = e2.post({ action: 'googleLogin', idToken: e2.mkIdToken('owner@gmail.com') }); assert.ok(!r.ok && r.code === 'server_error' && r.retryable === true);
  const e3 = boot(); assert.eq(e3.post({ action: 'googleLogin', idToken: e3.mkIdToken('x@gmail.com') }).code, 'not_setup'); assert.eq(e3.get({ action: 'config' }).googleClientId, ''); });
test('G7 setup helpers validate their input', () => { const e = boot(); let t = 0; try { e.ctx.setGoogleClientId('nope'); } catch (x) { t++; } try { e.ctx.setAdminEmails('not an email'); } catch (x) { t++; } try { e.ctx.setGoogleOAuthRedirectUri('http://bad.example/path'); } catch (x) { t++; } assert.eq(t, 3); });
test('G8 couple wishes: readable with the gallery key or couple token, clean text, newest first; refused otherwise; guests cannot read', () => { const e = bootG(); const ev = mkEvent(e, { coupleEmail: 'asha@gmail.com', coupleEmailConfirmed: true }), id = ev.event.eventId;
  wish(e, ev, { guestName: 'A', message: '=SUM(1)' }); wish(e, ev, { guestName: 'B', message: 'Second' });
  const k = e.post({ action: 'galleryWishes', eventId: id, galleryKey: ev.galleryKey }); assert.ok(k.ok); assert.eq(k.wishes.map(w => w.guestName), ['B', 'A']); assert.eq(k.wishes[1].message, '=SUM(1)', 'apostrophe guard not shown'); assert.ok(!('wishId' in k.wishes[0]));
  const c = glogin(e, 'asha@gmail.com'); assert.ok(e.post({ action: 'galleryWishes', eventId: id, token: c.token }).ok); assert.eq(e.post({ action: 'galleryWishes', eventId: id, galleryKey: 'f'.repeat(32) }).code, 'unauthorized'); assert.eq(e.post({ action: 'galleryWishes', eventId: id }).code, 'unauthorized'); });
test('G9 photo action returns the original for key / couple / admin only, only from that event', () => { const e = bootG(); const A = mkEvent(e, { coupleEmail: 'asha@gmail.com', coupleEmailConfirmed: true }), B = mkEvent(e); const u = uid(); assert.ok(up(e, A, { uid: u, name: 'IMG_9.jpg' }).ok); const ub = uid(); up(e, B, { uid: ub });
  const r = e.post({ action: 'photo', eventId: A.event.eventId, uploadId: u, galleryKey: A.galleryKey }); assert.ok(r.ok && r.data === J && r.name === 'IMG_9.jpg');
  assert.ok(e.post({ action: 'photo', eventId: A.event.eventId, uploadId: u, token: glogin(e, 'asha@gmail.com').token }).ok); assert.ok(e.post({ action: 'photo', eventId: A.event.eventId, uploadId: u, token: e.token }).ok);
  assert.eq(e.post({ action: 'photo', eventId: A.event.eventId, uploadId: u, galleryKey: B.galleryKey }).code, 'unauthorized'); assert.eq(e.post({ action: 'photo', eventId: A.event.eventId, uploadId: ub, galleryKey: A.galleryKey }).code, 'not_found', 'photo of another event'); assert.eq(e.post({ action: 'photo', eventId: A.event.eventId, uploadId: '../x', galleryKey: A.galleryKey }).code, 'bad_request'); });
test('G10 gallery gives the couple names, sizes and the Drive folder link; wrong key still slowed, expired token is not a "guess"', () => { const e = bootG(); const ev = mkEvent(e); up(e, ev, { name: 'a.jpg', guestName: 'Meena' });
  const g = e.post({ action: 'gallery', eventId: ev.event.eventId, galleryKey: ev.galleryKey }); assert.ok(g.ok && g.items[0].name === 'a.jpg' && g.items[0].bytes === 800 && g.event.folderUrl.startsWith('https://drive.google.com/drive/folders/'));
  e.sleeps.length = 0; e.post({ action: 'gallery', eventId: ev.event.eventId, token: 'a'.repeat(48) }); assert.eq(e.sleeps.length, 0); e.post({ action: 'gallery', eventId: ev.event.eventId, galleryKey: 'e'.repeat(32) }); assert.eq(e.sleeps.length, 1); });
test('D1 admin can delete one photo: gone from Drive (bin), sheet, counters and gallery; other photos untouched; needs admin', () => { const e = bootG(); const ev = mkEvent(e), id = ev.event.eventId; const a = uid(), b = uid(); up(e, ev, { uid: a, thumb: b64(jpeg(300)) }); up(e, ev, { uid: b });
  assert.eq(e.post({ action: 'deletePhoto', eventId: id, uploadId: a }).code, 'unauthorized'); assert.eq(e.post({ action: 'deletePhoto', token: glogin(e, 'owner@gmail.com').token + '', eventId: id, uploadId: 'zzzzzzzz-1' }).code, 'not_found');
  assert.ok(adm(e, 'deletePhoto', { eventId: id, uploadId: a }).ok); assert.eq(rows(e, 'Uploads'), 1); assert.eq(e.props['cnt:' + id], '1'); assert.eq(e.props['bytes:' + id], '800'); assert.eq(folderFiles(e, ev).filter(f => !f._trashed).length, 1);
  assert.eq(e.post({ action: 'gallery', eventId: id, galleryKey: ev.galleryKey }).items.map(i => i.uploadId), [b]); assert.eq(adm(e, 'deletePhoto', { eventId: id, uploadId: a }).code, 'not_found', 'second delete'); assert.ok(adm(e, 'reconcile', { eventId: id }).ok); assert.eq(rows(e, 'Uploads'), 1, 'reconcile does not resurrect the deleted photo'); });
test('D2 a photo cannot be deleted through another event', () => { const e = bootG(); const A = mkEvent(e), B = mkEvent(e); const u = uid(); up(e, A, { uid: u }); assert.eq(adm(e, 'deletePhoto', { eventId: B.event.eventId, uploadId: u }).code, 'not_found'); assert.eq(rows(e, 'Uploads'), 1); });
test('G11 logout works for couple tokens too', () => { const e = bootG(); const ev = mkEvent(e, { coupleEmail: 'asha@gmail.com', coupleEmailConfirmed: true }); const c = glogin(e, 'asha@gmail.com'); assert.ok(e.post({ action: 'logout', token: c.token }).ok); assert.eq(e.post({ action: 'gallery', eventId: ev.event.eventId, token: c.token }).code, 'unauthorized'); });

test('G12 setupGoogleSignIn configures the provided OAuth client and Deepak owner account', () => { const e = boot(); e.ctx.setupGoogleSignIn(); assert.eq(e.get({ action: 'config' }).googleClientId, '136500437411-nl6asja155qqfiseioplnkfdjvhqa9jj.apps.googleusercontent.com'); assert.eq(e.props.ADMIN_EMAILS, 'saravanandeepak2007@gmail.com'); });
run('BACKEND (local stand-in for Google, real .gs code)').then(f => process.exit(f ? 1 : 0));
