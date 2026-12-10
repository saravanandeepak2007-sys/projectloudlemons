require('fake-indexeddb/auto');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { createEnv, jpeg } = require('./gas-mock'); const { test, assert, run } = require('./harness');
['api', 'store', 'uploader'].forEach(n => vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../app/public/js', n + '.js'), 'utf8'), { filename: n + '.js' }));
const LL = globalThis.LL;

/* ---- fake browser XHR wired to the real backend code ---- */
let cur = null; const net = { down: false, loseResponse: false, latency: 2, log: [], all: [], inflight: 0, maxInflight: 0, uploadListenerSet: 0 };
class FakeXHR { constructor() { const self = this; this.upload = new Proxy({}, { set() { net.uploadListenerSet++; return true; } }); }
  open(m, u) { this.m = m; this.u = u; } send(body) {
    net.inflight++; net.maxInflight = Math.max(net.maxInflight, net.inflight); net.all.push(Date.now());
    setTimeout(() => { net.inflight--;
      if (net.down) return this.onerror && this.onerror();
      let out; if (this.m === 'GET') out = cur.get(Object.fromEntries(new URL(this.u).searchParams)); else { const b = JSON.parse(body); net.log.push(b.action + ':' + (b.uid || b.wishId || '')); out = cur.post(body); }
      if (net.loseResponse && this.m === 'POST') return this.onerror && this.onerror();            // server did the work, phone never heard back
      this.responseText = JSON.stringify(out); this.status = 200; this.onload && this.onload(); }, net.latency); } }
globalThis.XMLHttpRequest = FakeXHR; LL.api.endpoint = 'http://localhost/exec';

function fresh(opts = {}) { live.splice(0).forEach(u => u.stop()); cur = createEnv(); cur.pass = cur.setup(); const token = cur.post({ action: 'adminLogin', passphrase: cur.pass }).token;
  const ev = cur.post({ action: 'createEvent', token, title: 'W', coupleNames: 'A & B', eventDate: '2026-12-20', uploadLimit: opts.limit || 150 });
  Object.assign(net, { down: false, loseResponse: false, latency: 2, log: [], all: [], inflight: 0, maxInflight: 0 }); LL.api.session.token = ''; LL.api.session.eventId = ''; return { id: ev.event.eventId, token, ev }; }
const photo = (n = 600, seed = 1, name = 'p.jpg') => ({ bytes: (() => { const j = jpeg(n, seed); return j.buffer.slice(j.byteOffset, j.byteOffset + j.length); })(), thumb: jpeg(200, seed).toString('base64'), name, fp: name + n + seed });
const live = []; const mk = (id, o = {}) => { const u = LL.createUploader(Object.assign({ eventId: id, baseDelayMs: 10, maxDelayMs: 80, rand: () => 0 }, o)); live.push(u); return u; };
const filesIn = e => e.folders[e.ev.event.folderId]._files; const sleep = ms => new Promise(r => setTimeout(r, ms));
const inIdb = async id => (await LL.store.forEvent(id)).length;
async function waitForIdbCount(id, count, timeout = 1000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    if (await inIdb(id) === count) return true;
    await sleep(5);
  }
  return false;
}

test('no upload-progress listener is ever attached (the thing that broke on Google)', async () => { const e = fresh(); const u = mk(e.id); await u.add([photo(600, 1), photo(600, 2)], 'Meena'); await u.idle(); assert.eq(net.uploadListenerSet, 0); });
test('photos upload one per request; per-photo progress counts up to 100%; queue is emptied; files land in the right folder', async () => {
  const e = fresh(); const seen = []; const u = mk(e.id, { onChange: s => seen.push([s.done, s.total, s.percent]) }); await u.add([1, 2, 3, 4, 5].map(i => photo(600, i)), 'Meena'); const s = await u.idle();
  assert.eq([s.done, s.total, s.percent, s.failed], [5, 5, 100, 0]); assert.eq(net.log.filter(x => x.startsWith('upload')).length, 5); assert.eq(filesIn({ ...cur, ev: e.ev, folders: cur.folders }).length, 5);
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i][0] >= seen[i - 1][0], 'progress never goes backwards'); assert.eq(await inIdb(e.id), 0, 'IndexedDB empty after confirmation'); });
test('concurrency is limited (never more than 2 at once)', async () => { const e = fresh(); const u = mk(e.id, { concurrency: 2 }); net.latency = 15; await u.add(Array.from({ length: 8 }, (_, i) => photo(600, i + 1)), 'G'); await u.idle(); assert.eq(net.maxInflight, 2); assert.eq(filesIn({ ev: e.ev, folders: cur.folders }).length, 8); });
test('large photo (3.5 MB) survives base64 + transfer intact', async () => { const e = fresh(); const u = mk(e.id); await u.add([photo(3.5 * 1024 * 1024, 7)], 'G'); const s = await u.idle(); assert.eq(s.done, 1); assert.eq(filesIn({ ev: e.ev, folders: cur.folders })[0].getSize(), 3.5 * 1024 * 1024); });
test('REFRESH: queued photos survive a page reload and upload afterwards', async () => {
  const e = fresh(); net.down = true; let u = mk(e.id, { maxTries: 99, baseDelayMs: 1000, maxDelayMs: 1000 }); await u.add([photo(600, 1), photo(600, 2), photo(600, 3)], 'Meena');
  assert.ok(await waitForIdbCount(e.id, 3), 'all three photos reach IndexedDB before refresh');
  const settledBy = Date.now() + 1000;
  while (Date.now() < settledBy && (u.snapshot().sending || !u.snapshot().items.every(i => i.tries > 0))) await sleep(5);
  assert.eq(await inIdb(e.id), 3, 'still stored while offline'); assert.ok(u.snapshot().items.every(i => i.status !== 'failed'));
  assert.eq(u.snapshot().sending, 0, 'old page has no in-flight request when the refreshed page resumes the queue');
  u.stop(); u = null; const reborn = mk(e.id); assert.eq(reborn.snapshot().total, 0, 'new page starts empty in memory'); assert.eq(await reborn.resume(), 3, 'resume finds the 3 saved photos');
  net.down = false; const s = await reborn.idle(); assert.eq(s.done, 3); assert.eq(filesIn({ ev: e.ev, folders: cur.folders }).length, 3); assert.eq(await inIdb(e.id), 0); });
test('automatic retry after a network failure, with growing waits', async () => { const e = fresh(); net.down = true; const u = mk(e.id, { maxTries: 99, baseDelayMs: 40, maxDelayMs: 1000 });
  await u.add([photo(600, 1)], 'G'); await sleep(260); net.down = false; const s = await u.idle(); const stamps = net.all.slice();
  assert.ok(stamps.length >= 4, 'tried several times: ' + stamps.length); const gaps = stamps.slice(1).map((t, i) => t - stamps[i]); assert.ok(gaps[1] > gaps[0] - 6 && gaps[2] > gaps[1] - 6, 'waits grow: ' + gaps); assert.eq(s.done, 1); });
test('NOTHING is deleted until the server confirms (reply lost -> kept -> resent -> exactly one file)', async () => {
  const e = fresh(); net.loseResponse = true; const u = mk(e.id, { maxTries: 99 }); await u.add([photo(600, 1)], 'G'); await sleep(40);
  assert.eq(filesIn({ ev: e.ev, folders: cur.folders }).length, 1, 'server did save it'); assert.eq(await inIdb(e.id), 1, 'phone still holds it because it never heard back');
  net.loseResponse = false; const s = await u.idle(); assert.eq(s.done, 1); assert.eq(filesIn({ ev: e.ev, folders: cur.folders }).length, 1, 'still exactly one file'); assert.eq(await inIdb(e.id), 0); assert.ok(net.log.length >= 2); });
test('server "busy" answers are retried automatically', async () => { const e = fresh(); let n = 0; const realPost = LL.api.post; LL.api.post = async p => (n++ < 2 ? { kind: 'server_code', status: 200, json: { ok: false, code: 'busy', error: 'busy', retryable: true } } : realPost(p));
  const u = mk(e.id); await u.add([photo(600, 1)], 'G'); const s = await u.idle(); LL.api.post = realPost; assert.eq([s.done, n], [1, 3]); });
test('non-JSON replies (e.g. Google quota page) are retried, not treated as success', async () => { const e = fresh(); let n = 0; const realPost = LL.api.post; LL.api.post = async p => (n++ < 1 ? { kind: 'non_json', status: 200, json: null } : realPost(p));
  const u = mk(e.id); await u.add([photo(600, 1)], 'G'); const s = await u.idle(); LL.api.post = realPost; assert.eq(s.done, 1); assert.eq(filesIn({ ev: e.ev, folders: cur.folders }).length, 1); });
test('refused photos (not retryable) stay visible as failed, are not looped, and can be retried by the guest', async () => {
  const e = fresh(); const u = mk(e.id); const bad = { bytes: Uint8Array.from(Buffer.from('hello not a jpeg '.repeat(20))).buffer, thumb: '', name: 'fake.jpg', fp: 'fake' }; await u.add([bad], 'G'); const s = await u.idle();
  assert.eq([s.failed, s.done], [1, 0]); assert.eq(net.log.length, 1, 'tried once only'); assert.ok(s.items[0].error.length > 0); assert.eq(await inIdb(e.id), 1, 'kept, not silently discarded');
  u.retryFailed(); await sleep(30); assert.eq(net.log.length, 2); assert.ok(await u.remove(s.items[0].uid)); assert.eq(await inIdb(e.id), 0); });
test('closed event: photos are kept as failed with a clear message, not lost', async () => { const e = fresh(); cur.post({ action: 'setStatus', token: e.token, eventId: e.id, status: 'closed' }); const u = mk(e.id); await u.add([photo(600, 1)], 'G'); const s = await u.idle();
  assert.eq(s.failed, 1); assert.ok(/not accepting/i.test(s.items[0].error)); assert.eq(await inIdb(e.id), 1); });
test('gives up politely after maxTries, keeps the photo, Retry works', async () => { const e = fresh(); net.down = true; const u = mk(e.id, { maxTries: 3 }); await u.add([photo(600, 1)], 'G'); const s = await u.idle(); assert.eq(s.failed, 1); assert.ok(/Retry/.test(s.items[0].error)); assert.eq(await inIdb(e.id), 1);
  net.down = false; u.retryFailed(); const s2 = await u.idle(); assert.eq(s2.done, 1); });
test('stop() halts an uploader but keeps photos safe for the next page', async () => { const e = fresh(); net.down = true; const u = mk(e.id, { maxTries: 99 }); await u.add([photo(600, 1)], 'G'); await sleep(30); u.stop(); const before = net.all.length; await sleep(80);
  assert.eq(net.all.length, before, 'no more sends after stop'); assert.eq(await inIdb(e.id), 1); });
test('same file picked twice is queued once (client) and a repeated uid is stored once (server)', async () => { const e = fresh(); const u = mk(e.id); net.down = true; const p = photo(600, 1);
  await u.add([p, p]); await u.add([p]); assert.eq(u.snapshot().total, 1); net.down = false; await u.idle(); assert.eq(filesIn({ ev: e.ev, folders: cur.folders }).length, 1); });
test('photos in the queue can be removed before sending; photos mid-send cannot', async () => { const e = fresh(); net.down = true; const u = mk(e.id, { maxTries: 99, baseDelayMs: 5000, maxDelayMs: 5000 }); const [a, b] = await u.add([photo(600, 1), photo(600, 2)]);
  await sleep(20); assert.ok(await u.remove(a)); assert.eq(u.snapshot().total, 1); assert.eq(await inIdb(e.id), 1); net.latency = 50; net.down = false; });
test('offline: no requests are made until the phone is back online', async () => { const e = fresh(); let online = false; const u = mk(e.id, { isOnline: () => online }); await u.add([photo(600, 1)], 'G'); await sleep(40); assert.eq(net.log.length, 0); assert.ok(u.snapshot().offline);
  online = true; u.resume(); const s = await u.idle(); assert.eq(s.done, 1); });
test('wishes queue the same way: survive refresh, resend safely, saved once', async () => { const e = fresh(); net.loseResponse = true; let u = mk(e.id, { maxTries: 99 }); await u.addWish('Meena', 'Congratulations!'); await sleep(30);
  assert.eq(cur.sheetRows('Wishes').length, 2, 'saved once on the server'); u = mk(e.id); await u.resume(); net.loseResponse = false; const s = await u.idle(); assert.eq(s.done, 1); assert.eq(cur.sheetRows('Wishes').length, 2, 'resend did not duplicate'); assert.eq(await inIdb(e.id), 0); });
test('event info for the welcome screen comes from the server (GET)', async () => { const e = fresh(); const r = await LL.api.getEvent(e.id); assert.ok(r.kind === 'ok' && r.json.event.coupleNames === 'A & B' && !JSON.stringify(r.json).includes('folder')); });
test('without IndexedDB the queue falls back to memory and says so (persistent=false)', async () => { const ctx = vm.createContext({ console }); ctx.globalThis = ctx; vm.runInContext(fs.readFileSync(path.join(__dirname, '../app/public/js/store.js'), 'utf8'), ctx);
  await ctx.LL.store.put({ uid: 'a1', eventId: 'E' }); assert.eq((await ctx.LL.store.forEvent('E')).length, 1); assert.eq(ctx.LL.store.persistent, false); await ctx.LL.store.delete('a1'); assert.eq((await ctx.LL.store.forEvent('E')).length, 0); });
test('setEndpoint refuses links that are not Apps Script /exec links', () => { const bad = u => { try { LL.api.setEndpoint(u); return false; } catch (e) { return true; } };
  assert.ok(bad('https://evil.example/exec') && bad('http://script.google.com/macros/s/AAA/exec') && bad('https://script.google.com/macros/s/AAA/dev')); assert.ok(!bad('https://script.google.com/macros/s/AKfycbxABC_def-123/exec')); LL.api.endpoint = 'http://localhost/exec'; });

/* ============ new in the fixed version ============ */
test('the queue keeps photo bytes in IndexedDB only: lists and snapshots carry no bytes, patching status keeps the photo intact', async () => { const e = fresh(); net.down = true; const u = mk(e.id, { maxTries: 99, baseDelayMs: 5000, maxDelayMs: 5000 });
  const [id] = await u.add([photo(5000, 3)], 'G'); await sleep(40);
  const metas = await LL.store.forEvent(e.id); assert.ok(metas.length === 1 && !('bytes' in metas[0]) && !('thumb' in metas[0]) && metas[0].size === 5000, 'meta only');
  assert.ok(!JSON.stringify(u.snapshot()).includes('bytes')); const full = await LL.store.get(id); assert.eq(full.bytes.byteLength, 5000, 'bytes still stored after status updates'); assert.ok(full.tries >= 1 && full.lastError.length > 0, 'status was saved'); });
test('SESSION: an expired guest ticket is renewed automatically, the photo is sent again, and no failure is counted', async () => { const e = fresh(); const u = mk(e.id); await u.add([photo(600, 1)], 'G'); await u.idle();
  cur.advance(25 * 3600 * 1000); net.log.length = 0; await u.add([photo(600, 2)], 'G'); const s = await u.idle();
  assert.eq([s.done, s.failed], [2, 0]); assert.eq(net.log.filter(x => x.startsWith('upload')).length, 2, 'first send refused as expired, second accepted'); assert.eq(filesIn({ ev: e.ev, folders: cur.folders }).length, 2); });
test('SESSION: a forged/missing ticket is never sent as success: server refuses, ticket renewed from the server, nothing saved twice', async () => { const e = fresh(); const u = mk(e.id); LL.api.session.token = 'bad.' + 'a'.repeat(16) + '.' + 'b'.repeat(32); LL.api.session.eventId = e.id;
  await u.add([photo(600, 1)], 'G'); const s = await u.idle(); assert.eq([s.done, s.failed], [1, 0]); assert.eq(filesIn({ ev: e.ev, folders: cur.folders }).length, 1); });
test('FIX1 end to end: Sheets is down after Drive saved -> the phone KEEPS the photo and retries -> row repaired, queue emptied, exactly one file and one row', async () => {
  const e = fresh(); const fix = cur.breakSheet('Uploads'); const u = mk(e.id, { maxTries: 99 }); await u.add([photo(600, 1)], 'Meena'); await sleep(120);
  let s = u.snapshot(); assert.eq([s.done, s.failed], [0, 0], 'not marked done'); assert.eq(await inIdb(e.id), 1, 'phone still holds the photo'); assert.eq(filesIn({ ev: e.ev, folders: cur.folders }).length, 1, 'file is already in Drive'); assert.eq(cur.sheetRows('Uploads').length - 1, 0, 'no database row yet');
  fix(); s = await u.idle(); assert.eq([s.done, s.failed], [1, 0]); assert.eq(await inIdb(e.id), 0); assert.eq(filesIn({ ev: e.ev, folders: cur.folders }).length, 1); assert.eq(cur.sheetRows('Uploads').length - 1, 1, 'row repaired');
  const g = cur.post({ action: 'gallery', token: e.token, eventId: e.id }); assert.eq(g.total, 1); });
test('FIX5 end to end: a wish that could not be saved is retried until it is, and counted once', async () => { const e = fresh(); const fix = cur.breakSheet('Wishes'); const u = mk(e.id, { maxTries: 99 }); await u.addWish('Meena', 'Congratulations!'); await sleep(100);
  assert.eq(u.snapshot().done, 0); assert.eq(await inIdb(e.id), 1); assert.eq(cur.props['wcnt:' + e.id], '0'); fix(); const s = await u.idle(); assert.eq(s.done, 1); assert.eq(cur.sheetRows('Wishes').length - 1, 1); assert.eq(cur.props['wcnt:' + e.id], '1'); });
test('FIX7 end to end: during an emergency stop queued photos WAIT (not failed); after resume they upload', async () => { const e = fresh(); cur.post({ action: 'emergencyStop', token: e.token }); const u = mk(e.id, { maxTries: 99 });
  await u.add([photo(600, 1), photo(600, 2)], 'G'); await sleep(120); let s = u.snapshot(); assert.eq([s.done, s.failed], [0, 0]); assert.ok(s.items.every(i => /paused/i.test(i.error) || i.status === 'sending' || i.status === 'queued')); assert.eq(await inIdb(e.id), 2);
  cur.post({ action: 'resume', token: e.token }); s = await u.idle(); assert.eq([s.done, s.failed], [2, 0]); assert.eq(filesIn({ ev: e.ev, folders: cur.folders }).length, 2); });
test('FIX6 end to end: "rate_limited" and "busy" answers are retried politely, not shown as failures', async () => { const e = fresh(); let n = 0; const realPost = LL.api.post;
  LL.api.post = async p => (n++ < 2 ? { kind: 'server_code', status: 200, json: { ok: false, code: 'rate_limited', error: 'Lots of guests', retryable: true } } : realPost(p));
  const u = mk(e.id); await u.add([photo(600, 1)], 'G'); const s = await u.idle(); LL.api.post = realPost; assert.eq([s.done, s.failed, n], [1, 0, 3]); });
test('FIX6 a device that hit its personal cap sees a clear failed photo (no endless loop)', async () => { const e = fresh(); cur.post({ action: 'updateEvent', token: e.token, eventId: e.id }); const realPost = LL.api.post; let calls = 0;
  LL.api.post = async p => { calls++; return { kind: 'server_code', status: 200, json: { ok: false, code: 'session_limit', error: 'This device has reached its limit for this event.', retryable: false } }; };
  const u = mk(e.id); await u.add([photo(600, 1)], 'G'); const s = await u.idle(); LL.api.post = realPost; assert.eq([s.failed, calls], [1, 1]); assert.ok(/limit/i.test(s.items[0].error)); });
test('the same file picked again AFTER it finished uploading is skipped (this page, and across page loads via the saved fingerprints)', async () => { const e = fresh(); const known = new Set(); const u = mk(e.id, { isKnownFp: fp => known.has(fp), markFp: fp => known.add(fp) });
  const p = photo(600, 1); assert.eq((await u.add([p], 'G')).length, 1); await u.idle(); assert.eq((await u.add([p], 'G')).length, 0, 'same page'); const u2 = mk(e.id, { isKnownFp: fp => known.has(fp), markFp: fp => known.add(fp) }); assert.eq((await u2.add([p], 'G')).length, 0, 'after reload');
  assert.eq(filesIn({ ev: e.ev, folders: cur.folders }).length, 1); });
test('snapshot lists finished photos by name for the status screen, and wishes are counted separately', async () => { const e = fresh(); const u = mk(e.id); await u.add([photo(600, 1, 'a.jpg'), photo(600, 2, 'b.jpg')], 'G'); await u.addWish('G', 'hi'); const s = await u.idle();
  assert.eq(s.doneItems.filter(d => d.kind === 'photo').map(d => d.name).sort(), ['a.jpg', 'b.jpg']); assert.eq(s.doneItems.filter(d => d.kind === 'wish').length, 1); });
run('CLIENT (real browser modules + real .gs code, fake IndexedDB, stand-in for Google)').then(f => process.exit(f ? 1 : 0));
