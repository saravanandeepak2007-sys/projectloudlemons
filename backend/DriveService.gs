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
function createEventFolders_(eventId, title) {
  var orig = masterFolder_().createFolder(sanitizeText_(title, 60) + ' [' + eventId.slice(0, 6) + ']');
  var th = thumbsRoot_().createFolder(eventId);
  makePrivate_(orig); makePrivate_(th);
  return { folderId: orig.getId(), thumbsFolderId: th.getId() };
}
/** View-only share with the couple's Google account. Drive may email them a notice. */
function shareWithCouple_(folderId, email) {
  var f = DriveApp.getFolderById(folderId); f.addViewer(email);
  return f.getViewers().some(function (u) { return String(u.getEmail()).toLowerCase() === email.toLowerCase(); });
}
function fileByName_(folder, name) { var it = folder.getFilesByName(name); return it.hasNext() ? it.next() : null; }
