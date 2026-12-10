/**
 * Code.gs: entry points.  Guests can only call: event (GET/POST), upload, wish.
 * Everything else needs an admin token (or, for gallery, the event's gallery key).
 * All POST bodies are JSON sent as text/plain so the browser needs no CORS preflight.
 */
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function fail_(code, msg, retryable) { return json_({ ok: false, code: code, error: msg, retryable: !!retryable }); }

function doGet(e) {
  var q = (e && e.parameter) || {};
  if (q.action === 'event') return publicEvent_(q.id);
  if (q.action === 'config') return json_({ ok: true, googleClientId: googleClientId_(), version: APP_VERSION });
  return json_({ ok: true, version: APP_VERSION, serverTime: new Date().toISOString() });
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) return fail_('bad_request', 'Empty request.');
    if (e.postData.contents.length > MAX_REQUEST_CHARS) return fail_('too_large', 'Request is too large.');
    var b; try { b = JSON.parse(e.postData.contents); } catch (x) { return fail_('bad_request', 'Request was not valid JSON.'); }
    if (!b || typeof b !== 'object' || Array.isArray(b) || typeof b.action !== 'string') return fail_('bad_request', 'Bad request.');

    switch (b.action) {                                   // public actions
      case 'event':  return publicEvent_(b.eventId);
      case 'upload': return upload_(b);
      case 'wish':   return wish_(b);
      case 'adminLogin': return adminLogin_(b.passphrase);
      case 'googleLogin': return googleLogin_(b);
      case 'gallery': return gallery_(b, adminScope_(b.token));           // gallery, galleryWishes and photo check the account scope, couple token OR gallery key themselves
      case 'galleryWishes': return galleryWishes_(b, adminScope_(b.token));
      case 'photo': return photo_(b, adminScope_(b.token));
      case 'coupleEvents': return coupleEvents_(b);
      case 'logout': adminLogoutAny_(b.token); return json_({ ok: true });
    }
    var scope = adminScope_(b.token);
    if (!scope) return fail_('unauthorized', 'Please sign in again.');
    if ((b.action === 'emergencyStop' || b.action === 'resume') && scope !== '*') return fail_('forbidden', 'Only a global administrator can change the upload stop for all accounts.');
    var eventActions = ['updateEvent', 'setStatus', 'deleteEvent', 'reissueGalleryKey', 'reconcile', 'deletePhoto', 'wishes', 'exportWishes'];
    if (eventActions.indexOf(b.action) >= 0) {
      var eventRow = (typeof b.eventId === 'string' && EVENT_ID_RE.test(b.eventId)) ? findEventRow_(b.eventId) : null;
      if (!eventRow || eventRow.obj.status === 'deleted' || !adminOwnsEvent_(scope, eventRow.obj)) return fail_('event_not_found', REFUSALS.event_not_found);
    }
    switch (b.action) {                                   // admin actions
      case 'adminLogout': adminLogout_(b.token); return json_({ ok: true });
      case 'stats': return stats_(scope, adminIdentity_(b.token));
      case 'listEvents': return listEvents_(scope);
      case 'beginDriveConnect': return beginDriveConnect_(adminIdentity_(b.token), b.token);
      case 'connectDrive': return connectDrive_(b, adminIdentity_(b.token));
      case 'disconnectDrive': return disconnectDrive_(adminIdentity_(b.token));
      case 'createEvent': return createEvent_(b, adminIdentity_(b.token));
      case 'updateEvent': return updateEvent_(b);
      case 'setStatus': return setStatus_(b);
      case 'deleteEvent': return deleteEvent_(b);
      case 'reissueGalleryKey': return reissueGalleryKey_(b);
      case 'reconcile': return reconcile_(b);
      case 'deletePhoto': return deletePhoto_(b);
      case 'wishes': return wishes_(b);
      case 'exportWishes': return exportWishes_(b);
      case 'emergencyStop': setPaused_(true); log_('admin', 'emergency_stop', '', ''); return json_({ ok: true, uploadsEnabled: false });
      case 'resume': setPaused_(false); log_('admin', 'resume_uploads', '', ''); return json_({ ok: true, uploadsEnabled: true });
      default: return fail_('bad_request', 'Unknown action.');
    }
  } catch (err) {
    console.error(String(err && err.stack || err));       // real reason stays in Apps Script logs; guests get a safe message
    if (String(err && err.message) === 'drive_access_required')
      return fail_('drive_reconnect_required', 'The photographer must reconnect Google Drive before this request can finish.', true);
    if (String(err && err.message) === 'drive_not_configured')
      return fail_('drive_not_configured', 'Google Drive access is not configured. Please contact the site owner.', false);
    if (String(err && err.message) === 'drive_storage_full')
      return fail_('drive_storage_full', 'The photographer\'s Google Drive is full. Free space in Drive, then retry.', true);
    return fail_('server_error', 'The server had a problem. Please try again.', true);
  }
}

/* ---------- run these by hand from the Apps Script editor ---------- */

/** Run ONCE (running it again is safe). Creates the database sheet, folders and the guest-ticket secret, and shows
 *  your admin passphrase ONCE. It NEVER switches uploads on or off: the emergency-stop state is left exactly as it is. */
function setupAll() {
  ensureDb_(); masterFolder_(); thumbsRoot_(); serverSecret_();
  if (props_().getProperty('EMERGENCY_STOP') === null) setPaused_(false);          // first ever setup only: start with uploads ON
  var msg = 'LOUD LEMONS is set up. Database and folders created.';
  if (!props_().getProperty('ADMIN_HASH')) msg += '\nYOUR ADMIN PASSPHRASE (copy it now; it is not stored anywhere readable):\n' + makeAdminPassphrase_();
  else msg += '\nAdmin passphrase already exists. Run resetAdminPassphrase() if you lost it.';
  msg += uploadsPaused_() ? '\nNOTE: uploads are currently STOPPED (emergency stop). Setup does not change that. Run resume() when you are ready.' : '\nUploads are ON.';
  Logger.log(msg);
}
/** EASIEST WAY for beginners: type your two values between the quotes below, save, then Run this function ONCE (see docs/SETUP.md, Part C). */
function setupGoogleSignIn() {
  var CLIENT_ID = '136500437411-nl6asja155qqfiseioplnkfdjvhqa9jj.apps.googleusercontent.com';
  var OWNER_GOOGLE_EMAIL = 'saravanandeepak2007@gmail.com';
  setGoogleClientId(CLIENT_ID); setAdminEmails(OWNER_GOOGLE_EMAIL);
  Logger.log('Done. Google sign-in is switched on for: ' + OWNER_GOOGLE_EMAIL);
}
/** Run ONCE by hand after pasting the code: paste the Google OAuth client id (see docs/SETUP). Example: setGoogleClientId('1234-abc.apps.googleusercontent.com') */
function setGoogleClientId(id) { if (!/^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(String(id))) throw new Error('That does not look like a Google client id (it ends in .apps.googleusercontent.com).'); props_().setProperty('GOOGLE_CLIENT_ID', id); Logger.log('Google client id saved.'); }
/** Run by hand: the Google account(s) of the OWNER who may open the admin dashboard. Example: setAdminEmails('you@gmail.com') (several: comma separated) */
function setAdminEmails(list) { var l = String(list).split(',').map(function (x) { return x.trim().toLowerCase(); }).filter(function (x) { return EMAIL_RE.test(x); }); if (!l.length) throw new Error('Give at least one valid email address.'); props_().setProperty('ADMIN_EMAILS', l.join(',')); Logger.log('Admin emails: ' + l.join(', ')); }
function resetAdminPassphrase() { Logger.log('NEW ADMIN PASSPHRASE (copy now):\n' + makeAdminPassphrase_()); }
function emergencyStop() { setPaused_(true); Logger.log('All uploads and wishes are now refused. Only resume() (or the admin page Resume button) turns them back on.'); }
function resume() { setPaused_(false); Logger.log('Uploads and wishes are accepted again.'); }
