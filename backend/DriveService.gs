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
function createEventFolders_(eventId, title, workspace) {
  var parent = workspace ? DriveApp.getFolderById(workspace.folderId) : masterFolder_();
  var thumbsParent = workspace ? DriveApp.getFolderById(workspace.thumbsFolderId) : thumbsRoot_();
  var orig = parent.createFolder(sanitizeText_(title, 60) + ' [' + eventId.slice(0, 6) + ']');
  var th = thumbsParent.createFolder(eventId);
  makePrivate_(orig); makePrivate_(th);
  return { folderId: orig.getId(), thumbsFolderId: th.getId() };
}
/** View-only share with the couple's Google account. Drive may email them a notice. */
function shareWithCouple_(folderId, email) {
  var f = DriveApp.getFolderById(folderId); f.addViewer(email);
  return f.getViewers().some(function (u) { return String(u.getEmail()).toLowerCase() === email.toLowerCase(); });
}
function fileByName_(folder, name) { var it = folder.getFilesByName(name); return it.hasNext() ? it.next() : null; }
