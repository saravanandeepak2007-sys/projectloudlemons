/** Events.gs: create / edit / open / close / archive / delete. Admin only (checked in Code.gs). */

var EVENT_ID_RE = /^[a-f0-9]{20}$/;
var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
var HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
var EMAIL_RE = /^[A-Za-z0-9._%+\-]{1,64}@[A-Za-z0-9.\-]{1,190}\.[A-Za-z]{2,}$/;
var GALLERY_KEY_RE = /^[a-f0-9]{32}$/;

/** A real calendar date: month 1-12, day within that month, leap years respected (2024-02-29 yes, 2025-02-29 and 2100-02-29 no). */
function validDate_(s) {
  var m = DATE_RE.exec(typeof s === 'string' ? s : ''); if (!m) return false;
  var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1) return false;
  var leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  var dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  return d <= dim;
}
function addDays_(s, n) { var d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function cleanTheme_(t) {
  t = (t && typeof t === 'object') ? t : {};
  var o = { preset: sanitizeText_(t.preset || 'classic', 20).replace(/[^a-z0-9-]/gi, '') || 'classic' };
  ['accent', 'background', 'text'].forEach(function (k) { if (typeof t[k] === 'string' && HEX_COLOR_RE.test(t[k])) o[k] = t[k]; });
  return o;
}
function parseEvent_(o) { o.uploadLimit = Number(o.uploadLimit) || DEFAULT_UPLOAD_LIMIT; o.shared = o.shared === 'true' || o.shared === true; try { o.theme = JSON.parse(o.theme || '{}'); } catch (e) { o.theme = {}; } return o; }

function getEvent_(eventId) {
  if (typeof eventId !== 'string' || !EVENT_ID_RE.test(eventId)) return null;
  var c = cache_(), hit = c.get('ev:' + eventId);
  if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  var r = findEventRow_(eventId); if (!r) return null;
  var ev = parseEvent_(r.obj); c.put('ev:' + eventId, JSON.stringify(ev), EVENT_CACHE_SEC);
  return ev;
}
/** { ok:true } if guests may send to this event right now, otherwise the refusal code. (The emergency stop is checked separately.) */
function acceptState_(ev) {
  if (!ev || ev.status === 'deleted') return { ok: false, code: 'event_not_found' };
  if (ev.status !== 'open') return { ok: false, code: 'event_closed' };
  if (Date.now() > new Date(ev.expiresAt + 'T23:59:59' + TZ_OFFSET).getTime()) return { ok: false, code: 'event_expired' };
  return { ok: true };
}
var REFUSALS = { event_not_found: 'This event was not found.', event_closed: 'This event is not accepting photos.', event_expired: 'This event has ended.',
  disabled: 'Uploads are paused right now.', rate_limited: 'Lots of guests are sending right now. We will try again in a moment.',
  session_invalid: 'Please reload the page and try again.', session_expired: 'Your session ended. Reconnecting.', session_limit: 'This device has reached its limit for this event.' };

/** What a GUEST may know about an event. No folder ids, no email, no limits. Also hands out a signed guest session ticket. */
function publicEvent_(eventId) {
  var ev = getEvent_(eventId), st = acceptState_(ev);
  if (!ev || ev.status === 'deleted') return fail_('event_not_found', REFUSALS.event_not_found, false);
  var paused = uploadsPaused_(), accepting = st.ok && !paused;
  var body = { ok: true, event: { eventId: ev.eventId, title: ev.title, coupleNames: ev.coupleNames, eventDate: ev.eventDate, theme: ev.theme, accepting: accepting,
    state: !st.ok ? st.code : (paused ? 'disabled' : 'open') } };
  if (accepting) {
    // Tickets are stateless (signed, nothing stored), so a flood of requests here cannot use up any budget or keep real guests out.
    body.session = newSession_(ev.eventId);
  }
  return json_(body);
}
function adminView_(ev) { var c = {}; for (var k in ev) c[k] = ev[k]; delete c.galleryKeyHash; delete c.ownerEmail; c.uploads = Number(props_().getProperty('cnt:' + ev.eventId) || 0); c.bytes = Number(props_().getProperty('bytes:' + ev.eventId) || 0); c.wishes = Number(props_().getProperty('wcnt:' + ev.eventId) || 0); return c; }
function newGalleryKey_() { return randomHex_(GALLERY_KEY_HEX); }

function createEvent_(b, ownerEmail) {
  var title = sanitizeText_(b.title, LIM.title), couple = sanitizeText_(b.coupleNames, LIM.couple);
  if (!title || !couple) return fail_('bad_request', 'Title and couple names are required.');
  if (!validDate_(b.eventDate)) return fail_('bad_request', 'Event date must be a real date like 2026-12-31.');
  var expires = b.expiresAt ? b.expiresAt : addDays_(b.eventDate, 30);
  if (!validDate_(expires) || expires < b.eventDate) return fail_('bad_request', 'Expiry date is invalid.');
  var limit = b.uploadLimit == null ? DEFAULT_UPLOAD_LIMIT : Math.floor(Number(b.uploadLimit));
  if (!(limit >= 1 && limit <= MAX_UPLOAD_LIMIT)) return fail_('bad_request', 'Upload limit must be 1 to ' + MAX_UPLOAD_LIMIT + '.');
  var email = b.coupleEmail ? String(b.coupleEmail).trim() : '';
  if (email && !EMAIL_RE.test(email)) return fail_('bad_request', 'Couple email is not valid.');
  if (email && b.coupleEmailConfirmed !== true) return fail_('bad_request', 'Confirm that the email is the couple\'s Google account.');

  ownerEmail = ownerEmail || '*';
  var workspace = null, storageMode = '';
  if (ownerEmail !== '*') {
    if (!driveLinked_(ownerEmail)) return fail_('drive_not_connected', 'Connect this Google account\'s Drive before creating new weddings.');
    workspace = ensurePersonalWorkspace_(ownerEmail);
    if (!workspace.ok) return fail_(workspace.code, workspace.error, workspace.retryable);
    storageMode = 'personal';
  }
  var eventId = randomHex_(20), folders = createEventFolders_(eventId, couple + ' - ' + title, workspace);
  var galleryKey = newGalleryKey_(), shared = false;
  if (email) shared = shareWithCouple_(folders.folderId, email, storageMode === 'personal' ? ownerEmail : '');
  var ev = { eventId: eventId, title: title, coupleNames: couple, eventDate: b.eventDate, status: 'open', expiresAt: expires, folderId: folders.folderId,
    thumbsFolderId: folders.thumbsFolderId, uploadLimit: limit, theme: JSON.stringify(cleanTheme_(b.theme)), coupleEmail: sheetSafe_(email), shared: shared,
    galleryKeyHash: sha256_(galleryKey), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), ownerEmail: sheetSafe_(ownerEmail), storageMode: storageMode };
  appendObj_('Events', ev); log_('admin', 'create_event', eventId, title);
  return json_({ ok: true, event: adminView_(parseEvent_(ev)), galleryKey: galleryKey, sharedWithCouple: shared });
}
function updateEvent_(b) {
  var r = (typeof b.eventId === 'string' && EVENT_ID_RE.test(b.eventId)) ? findEventRow_(b.eventId) : null;
  if (!r || r.obj.status === 'deleted') return fail_('event_not_found', REFUSALS.event_not_found);
  var o = r.obj, sharedNow = null;
  if (b.title != null) { o.title = sanitizeText_(b.title, LIM.title); if (!o.title) return fail_('bad_request', 'Title is empty.'); }
  if (b.coupleNames != null) { o.coupleNames = sanitizeText_(b.coupleNames, LIM.couple); if (!o.coupleNames) return fail_('bad_request', 'Couple names are empty.'); }
  if (b.eventDate != null) { if (!validDate_(b.eventDate)) return fail_('bad_request', 'Event date must be a real date like 2026-12-31.'); o.eventDate = b.eventDate; }
  if (b.expiresAt != null) { if (!validDate_(b.expiresAt)) return fail_('bad_request', 'Expiry date must be a real date like 2026-12-31.'); o.expiresAt = b.expiresAt; }
  if (String(o.expiresAt) < String(o.eventDate)) return fail_('bad_request', 'Expiry date cannot be before the event date.');
  if (b.uploadLimit != null) { var l = Math.floor(Number(b.uploadLimit)); if (!(l >= 1 && l <= MAX_UPLOAD_LIMIT)) return fail_('bad_request', 'Bad upload limit.'); o.uploadLimit = l; }
  if (b.theme != null) o.theme = JSON.stringify(cleanTheme_(b.theme));
  if (b.coupleEmail) {
    var email = String(b.coupleEmail).trim();
    if (!EMAIL_RE.test(email)) return fail_('bad_request', 'Couple email is not valid.');
    if (b.coupleEmailConfirmed !== true) return fail_('bad_request', 'Confirm that the email is the couple\'s Google account.');
    sharedNow = shareWithCouple_(o.folderId, email, o.storageMode === 'personal' ? normEmail_(o.ownerEmail) : ''); o.coupleEmail = sheetSafe_(email); o.shared = sharedNow;
  }
  o.updatedAt = new Date().toISOString(); writeEventRow_(r.row, o); log_('admin', 'update_event', o.eventId, '');
  return json_({ ok: true, event: adminView_(parseEvent_(o)), sharedWithCouple: sharedNow });
}
/** status: open | closed | archived  (delete has its own action) */
function setStatus_(b) {
  if (['open', 'closed', 'archived'].indexOf(b.status) < 0) return fail_('bad_request', 'Unknown status.');
  var r = (typeof b.eventId === 'string' && EVENT_ID_RE.test(b.eventId)) ? findEventRow_(b.eventId) : null;
  if (!r || r.obj.status === 'deleted') return fail_('event_not_found', REFUSALS.event_not_found);
  r.obj.status = b.status; r.obj.updatedAt = new Date().toISOString(); writeEventRow_(r.row, r.obj); log_('admin', 'status_' + b.status, r.obj.eventId, '');
  return json_({ ok: true, event: adminView_(parseEvent_(r.obj)) });
}
/** Makes a brand-new couple gallery key; the old one stops working at once. The new key is shown once. */
function reissueGalleryKey_(b) {
  var r = (typeof b.eventId === 'string' && EVENT_ID_RE.test(b.eventId)) ? findEventRow_(b.eventId) : null;
  if (!r || r.obj.status === 'deleted') return fail_('event_not_found', REFUSALS.event_not_found);
  var key = newGalleryKey_(); r.obj.galleryKeyHash = sha256_(key); r.obj.updatedAt = new Date().toISOString(); writeEventRow_(r.row, r.obj); log_('admin', 'reissue_gallery_key', r.obj.eventId, '');
  return json_({ ok: true, galleryKey: key });
}
/** Delete = Drive folders go to the Drive bin (recoverable ~30 days) and the event stops working. Needs the exact event id typed back. */
function deleteEvent_(b) {
  var r = (typeof b.eventId === 'string' && EVENT_ID_RE.test(b.eventId)) ? findEventRow_(b.eventId) : null;
  if (!r || r.obj.status === 'deleted') return fail_('event_not_found', REFUSALS.event_not_found);
  if (b.confirm !== r.obj.eventId) return fail_('confirm_required', 'Type the event id to confirm deletion.');
  var lock = lockOrNull_(10000); if (!lock) return fail_('busy', 'The server is busy. Try again in a moment.', true);
  try {
    r = findEventRow_(b.eventId);
    if (!r || r.obj.status === 'deleted') return fail_('event_not_found', REFUSALS.event_not_found);
    if (r.obj.ownerEmail && r.obj.ownerEmail !== '*') refreshAccountStorageLocked_(r.obj.ownerEmail);
    var driveOwner = driveOwnerForEvent_(r.obj);
    [r.obj.folderId, r.obj.thumbsFolderId].forEach(function (id) { try { driveFolderById_(id, driveOwner).setTrashed(true); } catch (e) {} });
    var freed = readAll_('Uploads').filter(function (u) { return u.eventId === r.obj.eventId; }).reduce(function (sum, u) { return sum + (Number(u.bytes) || 0); }, 0);
    r.obj.status = 'deleted'; r.obj.updatedAt = new Date().toISOString(); writeEventRow_(r.row, r.obj);
    if (r.obj.ownerEmail && r.obj.ownerEmail !== '*') changeAccountStorageLocked_(r.obj.ownerEmail, -freed);
    log_('admin', 'delete_event', r.obj.eventId, '');
    return json_({ ok: true });
  } finally { try { lock.releaseLock(); } catch (e) {} }
}
function listEvents_(adminScope) { return json_({ ok: true, events: readAll_('Events').filter(function (e) { return e.status !== 'deleted' && adminOwnsEvent_(adminScope, e); }).map(function (e) { return adminView_(parseEvent_(e)); }) }); }
