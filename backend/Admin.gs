/** Admin.gs: stats, wishes, thumbnail gallery, CSV export, counter repair. */

function csvCell_(s) { s = sheetSafe_(String(s == null ? '' : s)); return '"' + s.replace(/"/g, '""') + '"'; }

function stats_(adminScope, adminIdentity) {
  var evs = readAll_('Events').filter(function (e) { return e.status !== 'deleted' && adminOwnsEvent_(adminScope, e); }), used = null, limit = null;
  var workspaceStorage = null;
  if (adminIdentity && adminIdentity !== '*') {
    var linkedAccount = findAccountRow_(adminIdentity);
    if (linkedAccount && linkedAccount.obj.storageMode === 'personal' && linkedAccount.obj.folderId && !driveLinked_(adminIdentity))
      return fail_('drive_reconnect_required', 'Your Google Drive permission expired. Reconnect Google Drive to continue.', false);
  }
  if (adminIdentity && adminIdentity !== '*' && driveLinked_(adminIdentity)) {
    var account = findAccountRow_(adminIdentity);
    if (account && account.obj.folderId) {
      try { driveRequest_(adminIdentity, 'get', DRIVE_API_ROOT + '/files/' + encodeURIComponent(account.obj.folderId) + '?fields=id'); }
      catch (e) {
        if (String(e && e.message) === 'drive_access_required') return fail_('drive_reconnect_required', 'Your Google Drive permission expired. Reconnect Google Drive to continue.', false);
        throw e;
      }
    }
  }
  if (adminIdentity === '*') { try { used = DriveApp.getStorageUsed(); limit = DriveApp.getStorageLimit(); } catch (e) {} }
  if (adminIdentity && adminIdentity !== '*') workspaceStorage = { usedBytes: accountStorageUsed_(adminIdentity) + accountStorageReserved_(adminIdentity), limitBytes: ACCOUNT_STORAGE_LIMIT_BYTES };
  var list = evs.map(function (e) { return adminView_(parseEvent_(e)); });
  return json_({ ok: true, drive: { usedBytes: used, limitBytes: limit }, workspaceStorage: workspaceStorage, uploadsEnabled: !uploadsPaused_(), isGlobalAdmin: adminScope === '*', version: APP_VERSION,
    totals: { events: list.length, uploads: list.reduce(function (a, e) { return a + e.uploads; }, 0), wishes: list.reduce(function (a, e) { return a + e.wishes; }, 0), bytes: list.reduce(function (a, e) { return a + e.bytes; }, 0) }, events: list });
}
function wishesFor_(eventId) {
  if (!EVENT_ID_RE.test(String(eventId))) return null;
  return readAll_('Wishes').filter(function (w) { return w.eventId === eventId; }).map(function (w) { w.guestName = unsheet_(w.guestName); w.message = unsheet_(w.message); return w; });
}
function wishes_(b) { var w = wishesFor_(b.eventId); return w ? json_({ ok: true, wishes: w }) : fail_('bad_request', 'Bad event id.'); }
function exportWishes_(b) {
  var w = wishesFor_(b.eventId); if (!w) return fail_('bad_request', 'Bad event id.');
  var rows = [['Guest', 'Message', 'Time']].concat(w.map(function (x) { return [x.guestName, x.message, x.createdAt]; }));
  return json_({ ok: true, csv: rows.map(function (r) { return r.map(csvCell_).join(','); }).join('\r\n') });
}

function galleryKeyOk_(ev, key) { return typeof key === 'string' && GALLERY_KEY_RE.test(key) && safeEqual_(sha256_(key), ev.galleryKeyHash); }

/** Thumbnail page. Allowed for the admin token OR for the event's 128-bit gallery key. Page numbers start at 1.
 *  Wrong keys are slowed down per event (never blocked, so the couple can always get in with the right key). */
/** Shared by gallery, galleryWishes and photo: returns { ev } or { fail }. Allowed: the admin token, the signed-in couple of THIS event, or the gallery key. */
function galleryAuth_(b, adminScope) {
  var ev = (typeof b.eventId === 'string' && EVENT_ID_RE.test(b.eventId)) ? getEvent_(b.eventId) : null;
  if (!ev || ev.status === 'deleted') return { fail: fail_('event_not_found', REFUSALS.event_not_found) };
  if (adminOwnsEvent_(adminScope, ev) || coupleOwns_(b.token, ev) || galleryKeyOk_(ev, b.galleryKey)) return { ev: ev };
  if (typeof b.galleryKey === 'string' && b.galleryKey) guessPenalty_('gf:' + ev.eventId);          // only key guesses are slowed; an expired sign-in is not a guess
  return { fail: fail_('unauthorized', 'This link is not valid.') };
}
function gallery_(b, adminScope) {
  var a = galleryAuth_(b, adminScope); if (a.fail) return a.fail; var ev = a.ev;
  var all = readAll_('Uploads').filter(function (u) { return u.eventId === ev.eventId; }).reverse();
  var page = Math.max(1, Math.floor(Number(b.page)) || 1), start = (page - 1) * GALLERY_PAGE_SIZE, slice = all.slice(start, start + GALLERY_PAGE_SIZE);
  var items = slice.map(function (u) {
    var thumb = '';
    if (u.thumbId) { try { thumb = Utilities.base64Encode(driveFileById_(u.thumbId, driveOwnerForEvent_(ev)).getBlob().getBytes()); } catch (e) {} }
    return { uploadId: u.uploadId, name: unsheet_(u.originalName), guestName: unsheet_(u.guestName), uploadedAt: u.uploadedAt, bytes: Number(u.bytes) || 0, thumb: thumb,
      driveUrl: 'https://drive.google.com/file/d/' + u.fileId + '/view', downloadUrl: 'https://drive.google.com/uc?export=download&id=' + u.fileId };
  });
  return json_({ ok: true, page: page, pageSize: GALLERY_PAGE_SIZE, total: all.length, hasMore: start + GALLERY_PAGE_SIZE < all.length, items: items,
    event: { title: ev.title, coupleNames: ev.coupleNames, eventDate: ev.eventDate, theme: ev.theme, folderUrl: 'https://drive.google.com/drive/folders/' + ev.folderId } });
}

function galleryWishes_(b, adminScope) {
  var a = galleryAuth_(b, adminScope); if (a.fail) return a.fail;
  return json_({ ok: true, wishes: wishesFor_(a.ev.eventId).reverse().map(function (w) { return { guestName: w.guestName, message: w.message, createdAt: w.createdAt }; }) });
}

/** One original photo as base64 (<= 4 MB), so the couple can see it large and download it without a Google sign-in. */
function photo_(b, adminScope) {
  var a = galleryAuth_(b, adminScope); if (a.fail) return a.fail;
  var uid = String(b.uploadId || ''); if (!UID_RE.test(uid)) return fail_('bad_request', 'Bad photo id.');
  var row = readAll_('Uploads').filter(function (u) { return u.uploadId === uid && u.eventId === a.ev.eventId; })[0];
  if (!row) return fail_('not_found', 'Photo not found.');
  var file; try { file = driveFileById_(row.fileId, driveOwnerForEvent_(a.ev)); } catch (e) { return fail_('not_found', 'Photo not found.'); }
  if (file.getSize() > MAX_PHOTO_BYTES) return fail_('too_large', 'Photo is too large to send here. Use the Google Drive link.');
  return json_({ ok: true, uploadId: uid, name: unsheet_(row.originalName), mime: 'image/jpeg', data: Utilities.base64Encode(file.getBlob().getBytes()) });
}

/** Admin: removes one photo (Drive original + thumbnail go to the Drive bin) and its row, then fixes the counters. */
function deletePhoto_(b) {
  var r = (typeof b.eventId === 'string' && EVENT_ID_RE.test(b.eventId)) ? findEventRow_(b.eventId) : null;
  if (!r || r.obj.status === 'deleted') return fail_('event_not_found', REFUSALS.event_not_found);
  var uid = String(b.uploadId || ''); if (!UID_RE.test(uid)) return fail_('bad_request', 'Bad photo id.');
  var lock = lockOrNull_(10000); if (!lock) return fail_('busy', 'The server is busy. Try again in a moment.', true);
  try {
    var v = sheet_('Uploads').getDataRange().getValues(), at = -1, row = null;
    for (var i = 1; i < v.length; i++) if (String(v[i][0]) === uid && String(v[i][1]) === r.obj.eventId) { at = i + 1; row = rowObj_(UPLOAD_COLS, v[i]); break; }
    if (!row) return fail_('not_found', 'Photo not found.');
    if (r.obj.ownerEmail && r.obj.ownerEmail !== '*') refreshAccountStorageLocked_(r.obj.ownerEmail);
    var driveOwner = driveOwnerForEvent_(r.obj);
    [row.fileId, row.thumbId].forEach(function (id) { if (id) { try { driveFileById_(id, driveOwner).setTrashed(true); } catch (e) {} } });
    sheet_('Uploads').deleteRow(at);
    addToCounter_('cnt:' + r.obj.eventId, -1); addToCounter_('bytes:' + r.obj.eventId, -(Number(row.bytes) || 0));
    if (r.obj.ownerEmail && r.obj.ownerEmail !== '*') changeAccountStorageLocked_(r.obj.ownerEmail, -(Number(row.bytes) || 0));
    cache_().remove('u:' + r.obj.eventId + ':' + uid);
    log_('admin', 'delete_photo', r.obj.eventId, uid);
    return json_({ ok: true });
  } finally { try { lock.releaseLock(); } catch (e) {} }
}

/** Repair tool: (1) photos that are in the Drive folder but missing from the database get a row ("recovered"),
 *  (2) the photo / wish / byte counters are recomputed from the real rows. Safe to run any time. */
function reconcile_(b) {
  var r = (typeof b.eventId === 'string' && EVENT_ID_RE.test(b.eventId)) ? findEventRow_(b.eventId) : null;
  if (!r || r.obj.status === 'deleted') return fail_('event_not_found', REFUSALS.event_not_found);
  var id = r.obj.eventId, lock = lockOrNull_(15000); if (!lock) return fail_('busy', 'The server is busy. Try again in a moment.', true);
  try {
    var rows = readAll_('Uploads').filter(function (u) { return u.eventId === id; }), known = {}, adopted = 0;
    rows.forEach(function (u) { known[u.uploadId] = 1; });
    var driveOwner = driveOwnerForEvent_(r.obj);
    var it = driveFolderById_(r.obj.folderId, driveOwner).getFiles(), tf = driveFolderById_(r.obj.thumbsFolderId, driveOwner);
    while (it.hasNext()) {
      var f = it.next(), m = /^([a-z0-9-]{8,48})\.jpg$/.exec(f.getName());
      if (!m || known[m[1]]) continue;
      var th = fileByName_(tf, f.getName());
      appendObj_('Uploads', { uploadId: m[1], eventId: id, fileId: f.getId(), thumbId: th ? th.getId() : '', originalName: 'recovered', guestName: '', uploadedAt: new Date().toISOString(), bytes: f.getSize(), status: 'recovered' });
      known[m[1]] = 1; rows.push({ bytes: f.getSize() }); adopted++;
    }
    var wishes = readAll_('Wishes').filter(function (w) { return w.eventId === id; }).length;
    var bytes = rows.reduce(function (a, u) { return a + (Number(u.bytes) || 0); }, 0);
    props_().setProperty('cnt:' + id, String(rows.length)); props_().setProperty('bytes:' + id, String(bytes)); props_().setProperty('wcnt:' + id, String(wishes));
    if (r.obj.ownerEmail && r.obj.ownerEmail !== '*') {
      refreshAccountStorageLocked_(r.obj.ownerEmail);
    }
    log_('admin', 'reconcile', id, 'adopted ' + adopted);
    return json_({ ok: true, adopted: adopted, uploads: rows.length, wishes: wishes, bytes: bytes });
  } finally { try { lock.releaseLock(); } catch (e) {} }
}
