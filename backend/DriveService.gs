/** DriveService.gs: private folders. Nothing here ever makes a folder public. */

function masterFolder_() {
  var p = props_(), id = p.getProperty('MASTER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var it = DriveApp.getFoldersByName(MASTER_FOLDER_NAME), f = it.hasNext() ? it.next() : DriveApp.createFolder(MASTER_FOLDER_NAME);
  p.setProperty('MASTER_ID', f.getId()); return f;
}
function thumbsRoot_() {
  var p = props_(), id = p.getProperty('THUMBS_ROOT_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var f = masterFolder_().createFolder(THUMBS_FOLDER_NAME); p.setProperty('THUMBS_ROOT_ID', f.getId()); return f;
}
function makePrivate_(folder) { folder.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); try { folder.setShareableByEditors(false); } catch (e) {} }
function driveIterator_(items) { var i = 0; return { hasNext: function () { return i < items.length; }, next: function () { return items[i++]; } }; }
function driveOwnerForEvent_(ev) { return ev && ev.storageMode === 'personal' ? normEmail_(ev.ownerEmail) : ''; }
function driveFolderById_(id, ownerEmail) {
  if (!ownerEmail) return DriveApp.getFolderById(id);
  return {
    getId: function () { return id; },
    getUrl: function () { return 'https://drive.google.com/drive/folders/' + id; },
    createFolder: function (name) { var f = driveCreateFolder_(ownerEmail, name, id); return driveFolderById_(f.id, ownerEmail); },
    getFoldersByName: function (name) { return driveIterator_(driveFileQuery_(ownerEmail, id, name, true).map(function (f) { return driveFolderById_(f.id, ownerEmail); })); },
    createFile: function (blob) { var f = driveCreatePhoto_(ownerEmail, id, blob.getName(), blob.getBytes(), blob.getContentType() || 'application/octet-stream'); return driveFileById_(f.id, ownerEmail, f); },
    getFilesByName: function (name) { return driveIterator_(driveFileQuery_(ownerEmail, id, name, false).filter(function (f) { return f.mimeType !== 'application/vnd.google-apps.folder'; }).map(function (f) { return driveFileById_(f.id, ownerEmail, f); })); },
    getFiles: function () { return driveIterator_(driveFileQuery_(ownerEmail, id, null, false).filter(function (f) { return f.mimeType !== 'application/vnd.google-apps.folder'; }).map(function (f) { return driveFileById_(f.id, ownerEmail, f); })); },
    setTrashed: function (value) { if (value) driveTrash_(ownerEmail, id); return this; }
  };
}
function driveFileById_(id, ownerEmail, metadata) {
  if (!ownerEmail) return DriveApp.getFileById(id);
  var meta = metadata || null;
  function getMeta() {
    if (!meta) meta = driveRequest_(ownerEmail, 'get', DRIVE_API_ROOT + '/files/' + encodeURIComponent(id) + '?fields=id,name,size,mimeType,webViewLink');
    return meta;
  }
  return {
    getId: function () { return id; },
    getName: function () { return getMeta().name || ''; },
    getSize: function () { return Number(getMeta().size) || 0; },
    getBlob: function () { return Utilities.newBlob(driveReadPhoto_(ownerEmail, id), getMeta().mimeType || 'application/octet-stream', getMeta().name || 'photo'); },
    setTrashed: function (value) { if (value) driveTrash_(ownerEmail, id); return this; }
  };
}
function ensureAccountWorkspace_(email) {
  email = String(email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return { ok: false, code: 'bad_request', error: 'A verified Google email is required for a workspace.' };
  var lock = lockOrNull_(8000);
  if (!lock) return { ok: false, code: 'busy', error: 'Workspace setup is busy. Please sign in again in a moment.', retryable: true };
  try {
    ensureDb_();
    var row = findAccountRow_(email);
    if (row) {
      try {
        DriveApp.getFolderById(row.obj.folderId);
        DriveApp.getFolderById(row.obj.thumbsFolderId);
        if (row.obj.usedBytes === '') {
          row.obj.usedBytes = String(accountStorageUsedFromRows_(email));
          writeAccountRow_(row.row, row.obj);
        }
        return { ok: true, folderId: row.obj.folderId, thumbsFolderId: row.obj.thumbsFolderId };
      } catch (e) { log_('system', 'workspace_repair', '', email); }
    }
    if (!row && adminEmails_().indexOf(email) < 0) {
      var today = new Date().toISOString().slice(0, 10), createdToday = readAll_('Accounts').filter(function (a) { return String(a.createdAt).slice(0, 10) === today; }).length;
      if (createdToday >= MAX_NEW_WORKSPACES_PER_DAY) return { ok: false, code: 'rate_limited', error: 'Today\'s new workspace limit has been reached. Please try again tomorrow.', retryable: true };
    }
    var root = masterFolder_(), name = 'account-' + sha256_(email), folders = root.getFoldersByName(name);
    var workspace = folders.hasNext() ? folders.next() : root.createFolder(name);
    makePrivate_(workspace);
    var thumbs = workspace.getFoldersByName(THUMBS_FOLDER_NAME), thumbFolder = thumbs.hasNext() ? thumbs.next() : workspace.createFolder(THUMBS_FOLDER_NAME);
    makePrivate_(thumbFolder);
    var account = { email: email, folderId: workspace.getId(), thumbsFolderId: thumbFolder.getId(), createdAt: row ? row.obj.createdAt : new Date().toISOString(),
      usedBytes: row && row.obj.usedBytes !== '' ? row.obj.usedBytes : String(accountStorageUsedFromRows_(email)) };
    if (row) writeAccountRow_(row.row, account); else appendObj_('Accounts', account);
    return { ok: true, folderId: account.folderId, thumbsFolderId: account.thumbsFolderId };
  } finally { try { lock.releaseLock(); } catch (e) {} }
}
function ensureAccountRecord_(email) {
  email = String(email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return { ok: false, code: 'bad_request', error: 'A verified Google email is required for a workspace.' };
  var lock = lockOrNull_(8000);
  if (!lock) return { ok: false, code: 'busy', error: 'Workspace setup is busy. Please sign in again in a moment.', retryable: true };
  try {
    ensureDb_();
    var row = findAccountRow_(email);
    if (row) return { ok: true };
    if (adminEmails_().indexOf(email) < 0) {
      var today = new Date().toISOString().slice(0, 10), createdToday = readAll_('Accounts').filter(function (a) { return String(a.createdAt).slice(0, 10) === today; }).length;
      if (createdToday >= MAX_NEW_WORKSPACES_PER_DAY) return { ok: false, code: 'rate_limited', error: 'Today\'s new workspace limit has been reached. Please try again tomorrow.', retryable: true };
    }
    appendObj_('Accounts', { email: email, folderId: '', thumbsFolderId: '', createdAt: new Date().toISOString(),
      usedBytes: String(accountStorageUsedFromRows_(email)), storageMode: 'personal' });
    return { ok: true };
  } finally { try { lock.releaseLock(); } catch (e) {} }
}
function ensurePersonalWorkspace_(email) {
  email = normEmail_(email);
  if (!driveLinked_(email)) return { ok: false, code: 'drive_not_connected', error: 'Connect this Google account\'s Drive first.', retryable: false };
  var account = ensureAccountRecord_(email);
  if (!account.ok) return account;
  try {
    var row = findAccountRow_(email), rootId = row.obj.storageMode === 'personal' ? row.obj.folderId : '', thumbsId = row.obj.storageMode === 'personal' ? row.obj.thumbsFolderId : '';
    if (rootId) {
      try { driveRequest_(email, 'get', DRIVE_API_ROOT + '/files/' + encodeURIComponent(rootId) + '?fields=id'); }
      catch (e) { rootId = ''; thumbsId = ''; }
    }
    if (!rootId) {
      var roots = driveFileQuery_(email, 'root', 'LOUD LEMONS', true);
      rootId = roots.length ? roots[0].id : driveCreateFolder_(email, 'LOUD LEMONS', '').id;
    }
    if (!thumbsId) {
      var thumbs = driveFileQuery_(email, rootId, THUMBS_FOLDER_NAME, true);
      thumbsId = thumbs.length ? thumbs[0].id : driveCreateFolder_(email, THUMBS_FOLDER_NAME, rootId).id;
    }
    row.obj.folderId = rootId; row.obj.thumbsFolderId = thumbsId; row.obj.storageMode = 'personal';
    if (row.obj.usedBytes === '') row.obj.usedBytes = String(accountStorageUsedFromRows_(email));
    writeAccountRow_(row.row, row.obj);
    return { ok: true, folderId: rootId, thumbsFolderId: thumbsId, storageMode: 'personal', email: email };
  } catch (e) {
    console.error('Personal Drive workspace setup failed: ' + String(e && e.message || e));
    return { ok: false, code: 'drive_workspace_failed', error: 'Could not create the private workspace in your Google Drive. Please reconnect and try again.', retryable: true };
  }
}
function createEventFolders_(eventId, title, workspace) {
  var ownerEmail = workspace && workspace.storageMode === 'personal' ? workspace.email : '';
  var parent = workspace ? driveFolderById_(workspace.folderId, ownerEmail) : masterFolder_();
  var thumbsParent = workspace ? driveFolderById_(workspace.thumbsFolderId, ownerEmail) : thumbsRoot_();
  var orig = parent.createFolder(sanitizeText_(title, 60) + ' [' + eventId.slice(0, 6) + ']');
  var th = thumbsParent.createFolder(eventId);
  if (!ownerEmail) { makePrivate_(orig); makePrivate_(th); }
  return { folderId: orig.getId(), thumbsFolderId: th.getId() };
}
/** View-only share with the couple's Google account. Drive may email them a notice. */
function shareWithCouple_(folderId, email, driveOwner) {
  if (driveOwner) return driveShareViewer_(driveOwner, folderId, email);
  var f = DriveApp.getFolderById(folderId); f.addViewer(email);
  return f.getViewers().some(function (u) { return String(u.getEmail()).toLowerCase() === email.toLowerCase(); });
}
function fileByName_(folder, name) { var it = folder.getFilesByName(name); return it.hasNext() ? it.next() : null; }
