/** Uploads.gs: one photo per request. The folder always comes from OUR Events record, never from the guest.
 *
 *  RECOVERY RULE (the Drive-saved-but-Sheet-failed problem):
 *  The file name in Drive is "<uploadId>.jpg". A photo counts as fully saved ONLY when BOTH the Drive file AND its
 *  row in the Uploads sheet exist. If a retry finds the file but no row, it REPAIRS the row and says so
 *  ("repaired": true). It never answers "duplicate" for a photo that has no database record. */

var UID_RE = /^[a-z0-9-]{8,48}$/;
var B64_RE = /^[A-Za-z0-9+\/]+={0,2}$/;

/** Reads the JPEG's own structure (not just its first bytes): start marker, a real frame header with sane size,
 *  a start-of-scan, and the end marker. Returns { width, height } or null. It cannot fully decode a picture, but
 *  it rejects random bytes, text, other formats and truncated files that only start with the JPEG signature. */
function jpegInfo_(bytes) {
  var n = bytes.length; if (n < 64) return null;
  function u(i) { return bytes[i] & 255; }
  if (u(0) !== 0xFF || u(1) !== 0xD8 || u(2) !== 0xFF) return null;
  if (u(n - 2) !== 0xFF || u(n - 1) !== 0xD9) return null;
  var pos = 2, info = null, guard = 0;
  while (pos + 4 <= n && guard++ < 200) {
    if (u(pos) !== 0xFF) return null;
    var m = u(pos + 1);
    if (m === 0xFF) { pos++; continue; }
    if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { pos += 2; continue; }
    if (m === 0xD9) return null;
    var len = (u(pos + 2) << 8) | u(pos + 3);
    if (len < 2 || pos + 2 + len > n) return null;
    if (m === 0xC0 || m === 0xC1 || m === 0xC2) {                      // baseline / extended / progressive frame header
      if (len < 8) return null;
      var h = (u(pos + 5) << 8) | u(pos + 6), w = (u(pos + 7) << 8) | u(pos + 8), comps = u(pos + 9);
      if (u(pos + 4) !== 8 || !(w >= 1 && h >= 1 && w * h <= MAX_IMAGE_PIXELS) || (comps !== 1 && comps !== 3)) return null;
      info = { width: w, height: h };
    }
    if (m === 0xDA) return info;                                        // reached the picture data; a frame header must have come first
    pos += 2 + len;
  }
  return null;
}

/** Counter helpers. addToCounter_ must only be called while holding the script lock. */
function addToCounter_(key, delta) { var p = props_(); p.setProperty(key, String(Math.max(0, Number(p.getProperty(key) || 0) + delta))); }
function adjustCounter_(key, delta) {
  var lock = lockOrNull_(5000); if (!lock) return false;
  try { addToCounter_(key, delta); return true; } finally { try { lock.releaseLock(); } catch (e) {} }
}
function uploadRowExists_(eventId, uid) {
  return readAll_('Uploads').some(function (u) { return u.uploadId === uid && u.eventId === eventId; });
}
function accountStorageUsedFromRows_(email) {
  var owned = {};
  readAll_('Events').forEach(function (e) { if (e.status !== 'deleted' && normEmail_(e.ownerEmail) === normEmail_(email)) owned[e.eventId] = true; });
  return readAll_('Uploads').reduce(function (sum, u) { return owned[u.eventId] ? sum + (Number(u.bytes) || 0) : sum; }, 0);
}
function accountStorageUsed_(email) {
  return accountStorageUsedFromRows_(email);
}
function accountStorageReserved_(email) {
  var pending = {};
  readAll_('Uploads').forEach(function (u) { pending[u.eventId + ':' + u.uploadId] = true; });
  return readAll_('StorageReservations').reduce(function (sum, r) {
    return normEmail_(r.email) === normEmail_(email) && !pending[r.eventId + ':' + r.uploadId] ? sum + (Number(r.bytes) || 0) : sum;
  }, 0);
}
function changeAccountStorageLocked_(email, delta) {
  var row = findAccountRow_(email);
  if (!row) throw new Error('Workspace account record is missing.');
  var used = row.obj.usedBytes === '' ? accountStorageUsedFromRows_(email) : Number(row.obj.usedBytes) || 0;
  row.obj.usedBytes = String(Math.max(0, used + delta));
  writeAccountRow_(row.row, row.obj);
}
function findStorageReservation_(email, eventId, uid) {
  var v = sheet_('StorageReservations').getDataRange().getValues(), normalized = normEmail_(email);
  for (var i = 1; i < v.length; i++) {
    if (normEmail_(String(v[i][0])) === normalized && String(v[i][1]) === eventId && String(v[i][2]) === uid)
      return { row: i + 1, obj: rowObj_(STORAGE_RESERVATION_COLS, v[i]) };
  }
  return null;
}
function reserveAccountStorageLocked_(email, eventId, uid, bytes) {
  if (findStorageReservation_(email, eventId, uid)) return;
  appendObj_('StorageReservations', { email: email, eventId: eventId, uploadId: uid, bytes: bytes, createdAt: new Date().toISOString() });
}
function releaseAccountStorageLocked_(email, eventId, uid) {
  var reservation = findStorageReservation_(email, eventId, uid);
  if (reservation) sheet_('StorageReservations').deleteRow(reservation.row);
}
function storageReservationFileExists_(eventId, uid) {
  var event = findEventRow_(eventId);
  return !!(event && event.obj.status !== 'deleted' && fileByName_(driveFolderById_(event.obj.folderId, driveOwnerForEvent_(event.obj)), uid + '.jpg'));
}
function refreshAccountStorageLocked_(email) {
  var row = findAccountRow_(email);
  if (!row) throw new Error('Workspace account record is missing.');
  var uploads = {};
  readAll_('Uploads').forEach(function (u) { uploads[u.eventId + ':' + u.uploadId] = true; });
  var reservations = sheet_('StorageReservations').getDataRange().getValues(), now = Date.now();
  for (var i = reservations.length - 1; i >= 1; i--) {
    if (normEmail_(String(reservations[i][0])) !== normEmail_(email)) continue;
    var pending = uploads[String(reservations[i][1]) + ':' + String(reservations[i][2])];
    var created = Date.parse(String(reservations[i][4] || ''));
    var stale = !isFinite(created) || now - created > 10 * 60 * 1000;
    if (pending || (stale && !storageReservationFileExists_(String(reservations[i][1]), String(reservations[i][2])))) sheet_('StorageReservations').deleteRow(i + 1);
  }
  var used = accountStorageUsedFromRows_(email);
  row.obj.usedBytes = String(used);
  writeAccountRow_(row.row, row.obj);
  return used + accountStorageReserved_(email);
}
function adjustAccountReservation_(email, eventId, uid) {
  var lock = lockOrNull_(5000); if (!lock) return false;
  try {
    releaseAccountStorageLocked_(email, eventId, uid);
    return true;
  } finally { try { lock.releaseLock(); } catch (e) {} }
}
function uploadRow_(ev, uid, fileId, thumbId, size, b, status) {
  return { uploadId: uid, eventId: ev.eventId, fileId: fileId, thumbId: thumbId || '', originalName: sheetSafe_(sanitizeText_(b.name, LIM.filename)),
    guestName: sheetSafe_(sanitizeText_(b.guestName, LIM.name)), uploadedAt: new Date().toISOString(), bytes: size, status: status };
}

function upload_(b) {
  if (uploadsPaused_()) return fail_('disabled', REFUSALS.disabled, true);
  var ev = getEvent_(b.eventId), st = acceptState_(ev);
  if (!st.ok) return fail_(st.code, REFUSALS[st.code]);
  var sess = checkSession_(ev.eventId, b.session);
  if (!sess.ok) return fail_(sess.code, REFUSALS[sess.code], true);
  var uid = String(b.uid || '');
  if (!UID_RE.test(uid)) return fail_('bad_request', 'Missing or invalid upload id.');
  if (b.mime !== 'image/jpeg') return fail_('bad_type', 'Only JPEG photos are accepted.');
  if (typeof b.data !== 'string' || b.data.length < 64) return fail_('bad_request', 'No photo data.');
  if (b.data.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4 + 8) return fail_('too_large', 'This photo is too large.');
  if (!B64_RE.test(b.data)) return fail_('bad_type', 'Photo data is not valid.');
  var bytes = Utilities.base64Decode(b.data);
  if (bytes.length > MAX_PHOTO_BYTES) return fail_('too_large', 'This photo is too large.');
  if (!jpegInfo_(bytes)) return fail_('bad_type', 'That file is not a real JPEG photo.');
  var thumbBytes = null;
  if (b.thumb != null && b.thumb !== '') {
    if (typeof b.thumb !== 'string' || b.thumb.length > Math.ceil(MAX_THUMB_BYTES / 3) * 4 + 8 || !B64_RE.test(b.thumb)) return fail_('bad_type', 'Thumbnail is not valid.');
    thumbBytes = Utilities.base64Decode(b.thumb);
    if (thumbBytes.length > MAX_THUMB_BYTES || !jpegInfo_(thumbBytes)) return fail_('bad_type', 'Thumbnail is not valid.');
  }
  var cache = cache_(), key = 'u:' + ev.eventId + ':' + uid;

  var lock = lockOrNull_(8000); if (!lock) return fail_('busy', 'The server is busy. Try again in a moment.', true);
  try {                                                  // short lock: only "have I seen this id?"
    var state = cache.get(key);
    if (state === 'done') return json_({ ok: true, duplicate: true, uid: uid });
    if (state === 'pending') return fail_('busy', 'This photo is already being saved.', true);
    cache.put(key, 'pending', 90);
  } finally { lock.releaseLock(); }

  var committed = false;
  try {
    var driveOwner = driveOwnerForEvent_(ev), folder = driveFolderById_(ev.folderId, driveOwner);    // trusted folder from OUR record
    var existing = fileByName_(folder, uid + '.jpg');    // Drive is the permanent memory; the cache can expire
    var res = existing ? recoverUpload_(ev, uid, existing, thumbBytes, b) : newUpload_(ev, uid, bytes, thumbBytes, b, sess, folder);
    if (res.fail) return res.fail;
    cache.put(key, 'done', 21600); committed = true;
    return json_(res.body);
  } finally { if (!committed) cache.remove(key); }       // any failure: let the phone retry this id
}

/** The file is in Drive already. Make sure the database knows about it; repair the row if it does not. */
function recoverUpload_(ev, uid, file, thumbBytes, b) {
  var lock = lockOrNull_(10000); if (!lock) return { fail: fail_('busy', 'The server is busy. Try again in a moment.', true) };
  try {
    var accountEmail = ev.ownerEmail && ev.ownerEmail !== '*' ? ev.ownerEmail : '';
    if (uploadRowExists_(ev.eventId, uid)) {
      if (accountEmail) refreshAccountStorageLocked_(accountEmail);
      return { body: { ok: true, duplicate: true, uid: uid } };
    }
    var size = file.getSize(), driveOwner = driveOwnerForEvent_(ev);
    if (accountEmail) {
      var total = refreshAccountStorageLocked_(accountEmail), reservation = findStorageReservation_(accountEmail, ev.eventId, uid);
      if (total - (reservation ? Number(reservation.obj.bytes) || 0 : 0) + size > ACCOUNT_STORAGE_LIMIT_BYTES)
        return { fail: fail_('account_storage_full', 'This photographer workspace has reached its 1 TB application photo limit. Delete photos to free space.') };
    }
    try {
      var thumbId = '', tf = driveFolderById_(ev.thumbsFolderId, driveOwner), t0 = fileByName_(tf, uid + '.jpg');
      if (t0) thumbId = t0.getId();
      else if (thumbBytes) { try { thumbId = tf.createFile(Utilities.newBlob(thumbBytes, 'image/jpeg', uid + '.jpg')).getId(); } catch (e) { thumbId = ''; } }
      appendObj_('Uploads', uploadRow_(ev, uid, file.getId(), thumbId, size, b, 'saved'));
      if (accountEmail) refreshAccountStorageLocked_(accountEmail);
    } catch (err) { throw err; }   // retry can repair the existing Drive file
    addToCounter_('cnt:' + ev.eventId, 1); addToCounter_('bytes:' + ev.eventId, size);
    log_('system', 'repaired_upload', ev.eventId, uid);
    return { body: { ok: true, duplicate: false, repaired: true, uid: uid } };
  } finally { try { lock.releaseLock(); } catch (e) {} }
}

/** A brand-new photo: reserve a slot (limit + rate checks), write Drive, then the database row. */
function newUpload_(ev, uid, bytes, thumbBytes, b, sess, folder) {
  var cntKey = 'cnt:' + ev.eventId, cache = cache_(), props = props_(), accountEmail = ev.ownerEmail && ev.ownerEmail !== '*' ? ev.ownerEmail : '';
  var lock = lockOrNull_(8000); if (!lock) return { fail: fail_('busy', 'The server is busy. Try again in a moment.', true) };
  try {
    if (Number(props.getProperty(cntKey) || 0) >= ev.uploadLimit) return { fail: fail_('event_full', 'This event has reached its photo limit.') };
    if (accountEmail && refreshAccountStorageLocked_(accountEmail) + bytes.length > ACCOUNT_STORAGE_LIMIT_BYTES)
      return { fail: fail_('account_storage_full', 'This photographer workspace has reached its 1 TB application photo limit. Delete photos to free space.') };
    var minKey = 'rl:p:' + ev.eventId + ':' + minuteBucket_(), sKey = 'ss:' + sess.id + ':p';
    if (Number(cache.get(minKey) || 0) >= EVENT_PHOTOS_PER_MIN) return { fail: fail_('rate_limited', REFUSALS.rate_limited, true) };
    if (Number(cache.get(sKey) || 0) >= SESSION_MAX_PHOTOS) return { fail: fail_('session_limit', REFUSALS.session_limit, false) };
    if (accountEmail) reserveAccountStorageLocked_(accountEmail, ev.eventId, uid, bytes.length);
    try { addToCounter_(cntKey, 1); }                                   // reserve a slot
    catch (err) { if (accountEmail) releaseAccountStorageLocked_(accountEmail, ev.eventId, uid); throw err; }
  } finally { lock.releaseLock(); }
  try {
    var file = folder.createFile(Utilities.newBlob(bytes, 'image/jpeg', uid + '.jpg'));
    var thumbId = '';
    if (thumbBytes) { try { thumbId = driveFolderById_(ev.thumbsFolderId, driveOwnerForEvent_(ev)).createFile(Utilities.newBlob(thumbBytes, 'image/jpeg', uid + '.jpg')).getId(); } catch (e) { thumbId = ''; } }
    appendObj_('Uploads', uploadRow_(ev, uid, file.getId(), thumbId, bytes.length, b, 'saved'));
    adjustCounter_('bytes:' + ev.eventId, bytes.length);
    bump_('rl:p:' + ev.eventId + ':' + minuteBucket_(), 120); bump_('ss:' + sess.id + ':p', 21600);   // budgets are used up only by photos that were really saved
    return { body: { ok: true, duplicate: false, uid: uid } };
  } catch (err) {
    // The file may already be in Drive. We KEEP it: the phone's retry finds it and repairs the missing row.
    adjustCounter_(cntKey, -1);                                         // give the slot back; the repair takes it again
    if (accountEmail && !file) adjustAccountReservation_(accountEmail, ev.eventId, uid);
    throw err;
  }
}
