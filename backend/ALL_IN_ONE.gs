/* ===== Config.gs ===== */
/** LOUD LEMONS backend - Phase 2 (fixed). Config.gs: constants only. No secrets live in code. */
var APP_VERSION = 'phase3-1';
var MASTER_FOLDER_NAME = 'LOUD LEMONS';
var THUMBS_FOLDER_NAME = '_thumbnails';
var DB_NAME = 'LOUD LEMONS Database';

var MAX_PHOTO_BYTES = 4 * 1024 * 1024;           // per photo, after phone compression
var MAX_THUMB_BYTES = 120 * 1024;                // per thumbnail
var MAX_REQUEST_CHARS = 7 * 1024 * 1024;         // whole request body
var MAX_IMAGE_PIXELS = 64 * 1000 * 1000;         // width x height ceiling read from the JPEG header
var ACCOUNT_STORAGE_LIMIT_BYTES = 1024 * 1024 * 1024 * 1024;
var MAX_NEW_WORKSPACES_PER_DAY = 25;
var DEFAULT_UPLOAD_LIMIT = 150;
var MAX_UPLOAD_LIMIT = 5000;
var MAX_WISHES_PER_EVENT = 2000;
var GALLERY_PAGE_SIZE = 12;
var TOKEN_TTL_SEC = 6 * 60 * 60;                 // admin session: 6 h (CacheService maximum)
var EVENT_CACHE_SEC = 60;
var TZ_OFFSET = '+05:30';                        // India: event expiry is end of that day, IST
var LIM = { name: 60, message: 500, title: 80, couple: 80, filename: 80 };

/* ---- secrets: lengths ---- */
var GALLERY_KEY_HEX = 32;                        // 32 hex characters = 128 bits
var LOGIN_HASH_ROUNDS = 300;                     // passphrase is 96 random bits, so rounds only add a little cost per guess
var GUESS_WINDOW_SEC = 10 * 60;                  // how long wrong-guess counters are remembered
var GUESS_DELAY_STEP_MS = 100;                   // each recent wrong guess adds this much waiting ...
var GUESS_DELAY_MAX_MS = 1000;                   // ... up to this cap (correct answers are never delayed or blocked)
var GUESS_SLEEP_COUNT = 30;                      // after this many recent wrong guesses we stop sleeping: a flood must not tie up Apps Script's limited parallel runs

/* ---- guest abuse limits (Apps Script cannot see a visitor's IP, so limits are per event and per guest session) ---- */
var SESSION_TTL_SEC = 24 * 60 * 60;              // a guest "session ticket" is valid for a day
var SESSION_MAX_PHOTOS = 200;                    // photos one session ticket may add
var SESSION_MAX_WISHES = 5;                      // wishes one session ticket may add
var EVENT_PHOTOS_PER_MIN = 120;                  // all guests together, per event, per minute
var EVENT_WISHES_PER_MIN = 30;

var EVENT_COLS  = ['eventId','title','coupleNames','eventDate','status','expiresAt','folderId','thumbsFolderId','uploadLimit','theme','coupleEmail','shared','galleryKeyHash','createdAt','updatedAt','ownerEmail','storageMode'];
var ACCOUNT_COLS = ['email','folderId','thumbsFolderId','createdAt','usedBytes','storageMode'];
var STORAGE_RESERVATION_COLS = ['email','eventId','uploadId','bytes','createdAt'];
var UPLOAD_COLS = ['uploadId','eventId','fileId','thumbId','originalName','guestName','uploadedAt','bytes','status'];
var WISH_COLS   = ['wishId','eventId','guestName','message','createdAt'];
var LOG_COLS    = ['ts','actor','action','eventId','detail'];
var TABS = { Events: EVENT_COLS, Accounts: ACCOUNT_COLS, StorageReservations: STORAGE_RESERVATION_COLS, Uploads: UPLOAD_COLS, Wishes: WISH_COLS, ActivityLog: LOG_COLS };

function props_() { return PropertiesService.getScriptProperties(); }
function cache_() { return CacheService.getScriptCache(); }

/* ===== Security.gs ===== */
/** Security.gs: sanitising, hashing, admin login. (Guest limits live in Abuse.gs.) */

function sanitizeText_(s, max, keepNewlines) {
  s = String(s == null ? '' : s).replace(/\r\n?/g, '\n');
  s = s.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '');          // invisible / bidi tricks
  s = s.replace(keepNewlines ? /[\u0000-\u0009\u000B-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g, ' ');
  s = s.replace(/<\/?[A-Za-z!][^>]*>/g, '');                                        // strip HTML-looking tags; "I <3 you" stays intact (pages use textContent anyway)
  return s.trim().slice(0, max);
}
/** Spreadsheet formula injection guard: text starting with = + - @ is stored with a leading apostrophe. */
function sheetSafe_(s) { s = String(s); return /^[=+\-@\t\r]/.test(s) ? "'" + s : s; }
/** Undo sheetSafe_ for display (admin pages). The CSV export applies sheetSafe_ again. */
function unsheet_(s) { s = String(s == null ? '' : s); return /^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s; }

function bytesToHex_(bytes) { return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join(''); }
function sha256_(str) { return bytesToHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, str, Utilities.Charset.UTF_8)); }
/** Random hex using EVERY random bit: a version-4 UUID has 6 fixed bits (the '4' and the variant digit), so those two digits are dropped. */
function randomHex_(n) { var s = ''; while (s.length < n) { var u = Utilities.getUuid().replace(/-/g, ''); s += u.slice(0, 12) + u.slice(13, 16) + u.slice(17); } return s.slice(0, n); }
function safeEqual_(a, b) { a = String(a); b = String(b); var d = a.length ^ b.length; for (var i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; }
function hashSecret_(salt, secret) { var h = secret; for (var i = 0; i < LOGIN_HASH_ROUNDS; i++) h = sha256_(salt + h + secret); return h; }

/** Wrong guesses make the NEXT wrong guess wait a little longer. A correct answer is never delayed or refused. */
function guessPenalty_(counterKey) {
  var c = cache_(), n = Number(c.get(counterKey) || 0) + 1;
  c.put(counterKey, String(n), GUESS_WINDOW_SEC);
  if (n <= GUESS_SLEEP_COUNT) Utilities.sleep(Math.min(n * GUESS_DELAY_STEP_MS, GUESS_DELAY_MAX_MS));   // bounded: at most 30 short sleeps per 10 minutes
  return n;
}

var ADMIN_PASS_RE = /^[a-f0-9]{6}(-[a-f0-9]{6}){3}$/;   // 4 groups of 6 hex = 96 random bits

/** Creates a new random admin passphrase, stores only a salted hash, returns the passphrase ONCE. */
function makeAdminPassphrase_() {
  var pass = randomHex_(24).replace(/(.{6})/g, '$1-').slice(0, -1);
  var salt = randomHex_(32);
  props_().setProperty('ADMIN_SALT', salt);
  props_().setProperty('ADMIN_HASH', hashSecret_(salt, pass));
  return pass;
}

/**
 * Admin login. There is NO lock-out: a stranger cannot stop the real admin from signing in, because the correct
 * passphrase is always accepted. Guessing a 96-bit passphrase is hopeless anyway; wrong guesses are slowed down
 * (and only the first few are written to the activity log) so they cannot flood the log or the quota.
 */
function adminLogin_(pass) {
  var salt = props_().getProperty('ADMIN_SALT'), hash = props_().getProperty('ADMIN_HASH');
  if (!salt || !hash) return fail_('not_setup', 'Admin is not set up yet.', false);
  var p = typeof pass === 'string' ? pass.trim().toLowerCase() : '';
  if (!ADMIN_PASS_RE.test(p) || !safeEqual_(hashSecret_(salt, p), hash)) {      // wrong shape = no hashing work at all
    var n = guessPenalty_('loginfails');
    if (n <= 20) log_('admin', 'login_failed', '', 'recent wrong attempts: ' + n);
    return fail_('unauthorized', 'Wrong passphrase.', false);
  }
  var token = randomHex_(48);
  cache_().put('tok:' + sha256_(token), '*', TOKEN_TTL_SEC);        // only a hash of the token is kept server-side
  log_('admin', 'login_ok', '', '');
  return json_({ ok: true, token: token, expiresInSec: TOKEN_TTL_SEC });
}
function adminScope_(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{48}$/.test(token)) return '';
  var scope = cache_().get('tok:' + sha256_(token)) || '';
  return scope === '1' || scope === '*' || scope.indexOf('*:') === 0 ? '*' : scope;
}
function adminIdentity_(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{48}$/.test(token)) return '';
  var scope = cache_().get('tok:' + sha256_(token)) || '';
  return scope.indexOf('*:') === 0 ? scope.slice(2) : (scope === '1' || scope === '*' ? '*' : scope);
}
function isAdmin_(token) { return !!adminScope_(token); }
function adminOwnsEvent_(scope, ev) { return scope === '*' || (!!scope && normEmail_(ev.ownerEmail) === normEmail_(scope)); }
function adminLogout_(token) { if (isAdmin_(token)) cache_().remove('tok:' + sha256_(token)); }

/* ===== Auth.gs ===== */
/** Auth.gs: Google sign-in creates a private photographer account, or grants couple access where linked.
 *
 *  How it works: the page gets a Google ID token (a signed proof of who the person is) from Google's own sign-in button
 *  and sends it here. We ask Google to verify it (tokeninfo), check that it was made for OUR client id, and then hand back
 *  our own short-lived token: global admin for configured owners, scoped admin for new accounts, or couple for linked
 *  wedding emails. The owner passphrase login still works as a global-admin fallback. */

var GOOGLE_ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
var JWT_RE = /^[A-Za-z0-9_-]{10,2000}\.[A-Za-z0-9_-]{10,2000}\.[A-Za-z0-9_-]{10,2000}$/;
var TOKENINFO_PER_MIN = 60;                      // cap on checks sent to Google per minute (protects the daily UrlFetch quota)

function googleClientId_() { return props_().getProperty('GOOGLE_CLIENT_ID') || ''; }
function adminEmails_() { return String(props_().getProperty('ADMIN_EMAILS') || '').split(',').map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean); }
function normEmail_(e) { return unsheet_(e).trim().toLowerCase(); }

function jwtPayload_(t) {
  try { return JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(t.split('.')[1])).getDataAsString()); } catch (e) { return null; }
}

/** Returns { ok:true, email } or { ok:false, code, msg, retryable } */
function verifyGoogleToken_(idToken) {
  var cid = googleClientId_();
  if (!cid) return { ok: false, code: 'not_setup', msg: 'Google sign-in is not set up yet.', retryable: false };
  if (typeof idToken !== 'string' || !JWT_RE.test(idToken)) return { ok: false, code: 'unauthorized', msg: 'Sign-in failed. Please try again.', retryable: false };
  var pl = jwtPayload_(idToken);                                              // cheap local pre-check so garbage never costs a Google call
  if (!pl || pl.aud !== cid || GOOGLE_ISSUERS.indexOf(pl.iss) < 0 || !(Number(pl.exp) > Date.now() / 1000)) return { ok: false, code: 'unauthorized', msg: 'Sign-in failed. Please try again.', retryable: false };
  if (bump_('rl:tokeninfo:' + minuteBucket_(), 120) > TOKENINFO_PER_MIN) return { ok: false, code: 'rate_limited', msg: 'Too many sign-in attempts. Wait a minute and try again.', retryable: true };
  var res;
  try { res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), { muteHttpExceptions: true }); }
  catch (e) { return { ok: false, code: 'server_error', msg: 'Could not reach Google to check the sign-in. Try again.', retryable: true }; }
  if (res.getResponseCode() !== 200) return { ok: false, code: 'unauthorized', msg: 'Sign-in failed. Please try again.', retryable: false };
  var info; try { info = JSON.parse(res.getContentText()); } catch (e) { return { ok: false, code: 'server_error', msg: 'Unexpected answer from Google.', retryable: true }; }
  if (info.aud !== cid || GOOGLE_ISSUERS.indexOf(info.iss) < 0 || String(info.email_verified) !== 'true' || !(Number(info.exp) > Date.now() / 1000) || !info.email)
    return { ok: false, code: 'unauthorized', msg: 'Sign-in failed. Please try again.', retryable: false };
  return { ok: true, email: String(info.email).toLowerCase() };
}

function eventsForEmail_(email) {
  return readAll_('Events').filter(function (e) { return e.status !== 'deleted' && normEmail_(e.coupleEmail) === email; });
}

function googleLogin_(b) {
  var v = verifyGoogleToken_(b.idToken);
  if (!v.ok) return fail_(v.code, v.msg, v.retryable);
  if (adminEmails_().indexOf(v.email) >= 0) {
    var adminRecord = ensureAccountRecord_(v.email);
    if (!adminRecord.ok) return fail_(adminRecord.code, adminRecord.error, adminRecord.retryable);
    var token = randomHex_(48);
    cache_().put('tok:' + sha256_(token), '*:' + v.email, TOKEN_TTL_SEC); log_('admin', 'google_login_admin', '', v.email);
    return json_({ ok: true, role: 'admin', token: token, email: v.email, driveConnected: driveLinked_(v.email), expiresInSec: TOKEN_TTL_SEC });
  }
  if (eventsForEmail_(v.email).length) {
    var coupleToken = randomHex_(48);
    cache_().put('ctok:' + sha256_(coupleToken), v.email, TOKEN_TTL_SEC); log_('couple', 'google_login_couple', '', v.email);
    return json_({ ok: true, role: 'couple', token: coupleToken, email: v.email, driveConnected: false, expiresInSec: TOKEN_TTL_SEC });
  }
  var account = ensureAccountRecord_(v.email);
  if (!account.ok) return fail_(account.code, account.error, account.retryable);
  var token = randomHex_(48);
  cache_().put('tok:' + sha256_(token), v.email, TOKEN_TTL_SEC); log_('admin', 'google_login_workspace', '', v.email);
  return json_({ ok: true, role: 'admin', token: token, email: v.email, driveConnected: driveLinked_(v.email), expiresInSec: TOKEN_TTL_SEC });
}
/** The couple's e-mail for a valid couple token, otherwise '' */
function coupleEmailOf_(token) { return (typeof token === 'string' && /^[a-f0-9]{48}$/.test(token)) ? (cache_().get('ctok:' + sha256_(token)) || '') : ''; }
function coupleOwns_(token, ev) { var m = coupleEmailOf_(token); return !!m && normEmail_(ev.coupleEmail) === m; }

/** Events of the signed-in couple (safe fields only). */
function coupleEvents_(b) {
  var m = coupleEmailOf_(b.token); if (!m) return fail_('unauthorized', 'Please sign in again.');
  return json_({ ok: true, email: m, events: eventsForEmail_(m).map(function (e) { var ev = parseEvent_(e);
    return { eventId: ev.eventId, title: ev.title, coupleNames: ev.coupleNames, eventDate: ev.eventDate, status: ev.status, theme: ev.theme,
      uploads: Number(props_().getProperty('cnt:' + ev.eventId) || 0), wishes: Number(props_().getProperty('wcnt:' + ev.eventId) || 0) }; }) });
}
function adminLogoutAny_(token) { if (isAdmin_(token)) adminLogout_(token); else if (coupleEmailOf_(token)) cache_().remove('ctok:' + sha256_(token)); }

/* ===== Abuse.gs ===== */
/** Abuse.gs: emergency stop state, guest session tickets, and rate limits.
 *  Apps Script cannot see a visitor's IP address, so limits are per event and per guest ticket. They make flooding
 *  slow and expensive; they cannot make it impossible. The couple's real protection is the per-event photo limit
 *  plus the admin's Close / Emergency stop buttons. */

/* ---- emergency stop: its own property, never touched by setup. Missing = STOPPED (fail closed). ---- */
function uploadsPaused_() { return props_().getProperty('EMERGENCY_STOP') !== 'false'; }
function setPaused_(paused) { props_().setProperty('EMERGENCY_STOP', paused ? 'true' : 'false'); }

function lockOrNull_(ms) { var l = LockService.getScriptLock(); try { l.waitLock(ms || 8000); return l; } catch (e) { return null; } }
function minuteBucket_() { return Math.floor(Date.now() / 60000); }
function bump_(key, ttl) { var c = cache_(), n = Number(c.get(key) || 0) + 1; c.put(key, String(n), ttl || 120); return n; }

/* ---- guest session tickets: signed with a secret that never leaves the server ---- */
function serverSecret_() {
  var s = props_().getProperty('SERVER_SECRET');
  if (!s) { s = randomHex_(64); props_().setProperty('SERVER_SECRET', s); }
  return s;
}
function hmacHex_(msg) { return bytesToHex_(Utilities.computeHmacSha256Signature(msg, serverSecret_())); }
function newSession_(eventId) {
  var ts = Math.floor(Date.now() / 1000).toString(36), rnd = randomHex_(16);
  return ts + '.' + rnd + '.' + hmacHex_(eventId + '|' + ts + '|' + rnd).slice(0, 32);
}
/** { ok:true, id } or { ok:false, code } */
function checkSession_(eventId, tok) {
  var m = /^([a-z0-9]{1,10})\.([a-f0-9]{16})\.([a-f0-9]{32})$/.exec(typeof tok === 'string' ? tok : '');
  if (!m || !safeEqual_(hmacHex_(eventId + '|' + m[1] + '|' + m[2]).slice(0, 32), m[3])) return { ok: false, code: 'session_invalid' };
  if (Date.now() / 1000 - parseInt(m[1], 36) > SESSION_TTL_SEC) return { ok: false, code: 'session_expired' };
  return { ok: true, id: m[2] };
}

/* ===== SheetService.gs ===== */
/** SheetService.gs: the Google Sheet "database". Every column is plain text so Sheets never runs formulas. */

function ensureDb_() {
  var p = props_(), id = p.getProperty('DB_ID'), ss;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) { ss = SpreadsheetApp.create(DB_NAME); p.setProperty('DB_ID', ss.getId()); }
  Object.keys(TABS).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name), cols = TABS[name];
    if (sh.getLastRow() < 1) sh.appendRow(cols);
    else {
      var header = sh.getRange(1, 1, 1, cols.length).getValues()[0], changed = false;
      cols.forEach(function (col, i) {
        if (!header[i]) { header[i] = col; changed = true; }
        else if (header[i] !== col) throw new Error('Database column mismatch in ' + name + '.');
      });
      if (changed) sh.getRange(1, 1, 1, cols.length).setValues([header]);
    }
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@');
  });
  var def = ss.getSheetByName('Sheet1'); if (def && ss.getSheets().length > 1) { try { ss.deleteSheet(def); } catch (e) {} }
  return ss;
}
function db_() { var id = props_().getProperty('DB_ID'); if (!id) throw new Error('not_setup'); return SpreadsheetApp.openById(id); }
function sheet_(name) { return db_().getSheetByName(name); }
function rowObj_(cols, row) { var o = {}; cols.forEach(function (c, i) { o[c] = row[i] == null ? '' : row[i]; }); return o; }
function objRow_(cols, o) { return cols.map(function (c) { return o[c] == null ? '' : String(o[c]); }); }
function readAll_(name) { var v = sheet_(name).getDataRange().getValues(), cols = TABS[name]; return v.slice(1).map(function (r) { return rowObj_(cols, r); }); }
function appendObj_(name, o) { sheet_(name).appendRow(objRow_(TABS[name], o)); }
function findEventRow_(eventId) {
  var v = sheet_('Events').getDataRange().getValues();
  for (var i = 1; i < v.length; i++) if (String(v[i][0]) === eventId) return { row: i + 1, obj: rowObj_(EVENT_COLS, v[i]) };
  return null;
}
function findAccountRow_(email) {
  var v = sheet_('Accounts').getDataRange().getValues(), normalized = String(email).trim().toLowerCase();
  for (var i = 1; i < v.length; i++) if (String(v[i][0]).trim().toLowerCase() === normalized) return { row: i + 1, obj: rowObj_(ACCOUNT_COLS, v[i]) };
  return null;
}
function writeEventRow_(row, o) { sheet_('Events').getRange(row, 1, 1, EVENT_COLS.length).setValues([objRow_(EVENT_COLS, o)]); cache_().remove('ev:' + o.eventId); }
function writeAccountRow_(row, o) { sheet_('Accounts').getRange(row, 1, 1, ACCOUNT_COLS.length).setValues([objRow_(ACCOUNT_COLS, o)]); }
function log_(actor, action, eventId, detail) {
  try { appendObj_('ActivityLog', { ts: new Date().toISOString(), actor: actor, action: action, eventId: eventId || '', detail: sheetSafe_(sanitizeText_(detail, 200)) }); } catch (e) {}
}

/* ===== DriveOAuth.gs ===== */
/** DriveOAuth.gs: user-owned Drive access. Refresh tokens stay only in Script Properties. */

var DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
var DRIVE_API_ROOT = 'https://www.googleapis.com/drive/v3';
var DRIVE_UPLOAD_ROOT = 'https://www.googleapis.com/upload/drive/v3';

function driveSecret_() { return props_().getProperty('GOOGLE_CLIENT_SECRET') || ''; }
function driveRefreshKey_(email) { return 'DRIVE_REFRESH_' + sha256_(normEmail_(email)); }
function driveLinked_(email) { return !!(email && props_().getProperty(driveRefreshKey_(email))); }
function driveAccessCacheKey_(email) { return 'drive_access:' + sha256_(normEmail_(email)); }
function driveStateCacheKey_(state) { return 'drive_oauth_state:' + sha256_(state); }
function driveRedirectUri_() { return props_().getProperty('GOOGLE_OAUTH_REDIRECT_URI') || ''; }

function setGoogleOAuthClientSecret(secret) {
  secret = String(secret || '').trim();
  if (secret.length < 20 || secret.length > 500) throw new Error('Enter the OAuth web-client secret from Google Cloud.');
  props_().setProperty('GOOGLE_CLIENT_SECRET', secret);
  Logger.log('Google OAuth client secret saved in Script Properties; this is not application-level encryption.');
}

function setGoogleOAuthRedirectUri(uri) {
  uri = String(uri || '').trim();
  if (!/^https:\/\/[A-Za-z0-9.-]+(?::\d+)?$/.test(uri)) throw new Error('Enter the HTTPS origin of the page that requests Drive authorization, with no path or trailing slash.');
  props_().setProperty('GOOGLE_OAUTH_REDIRECT_URI', uri);
  Logger.log('Google OAuth popup origin saved.');
}

function oauthJson_(url, payload) {
  var response = UrlFetchApp.fetch(url, { method: 'post', payload: payload, muteHttpExceptions: true });
  var text = response.getContentText(), result;
  try { result = JSON.parse(text); } catch (e) { result = null; }
  if (response.getResponseCode() !== 200 || !result) {
    if (result && result.error === 'invalid_grant') throw new Error('drive_invalid_grant');
    if (result && result.error === 'invalid_client') throw new Error('drive_not_configured');
    throw new Error('drive_oauth_unavailable');
  }
  return result;
}

function beginDriveConnect_(adminIdentity, sessionToken) {
  if (!adminIdentity || adminIdentity === '*' || !EMAIL_RE.test(adminIdentity))
    return fail_('forbidden', 'Sign in with the Google account that will own this Drive connection.');
  if (!driveRedirectUri_()) return fail_('drive_not_configured', 'The Google OAuth popup origin is not configured. Please contact the site owner.');
  var state = randomHex_(64);
  cache_().put(driveStateCacheKey_(state), JSON.stringify({
    email: normEmail_(adminIdentity),
    sessionHash: sha256_(sessionToken),
    redirectUri: driveRedirectUri_()
  }), 600);
  return json_({ ok: true, state: state });
}

function consumeDriveState_(state, email, sessionToken) {
  if (typeof state !== 'string' || !/^[a-f0-9]{64}$/.test(state)) return null;
  // Apps Script doPost does not expose request headers, so validate a one-use state bound to this admin session.
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var key = driveStateCacheKey_(state), value = cache_().get(key);
    if (!value) return null;
    var record;
    try { record = JSON.parse(value); } catch (e) { return null; }
    if (!record || record.email !== normEmail_(email) || record.sessionHash !== sha256_(sessionToken) ||
        record.redirectUri !== driveRedirectUri_()) return null;
    cache_().remove(key);
    return record;
  } finally { lock.releaseLock(); }
}

function exchangeDriveCode_(email, code, redirectUri) {
  email = normEmail_(email);
  if (!EMAIL_RE.test(email) || typeof code !== 'string' || !/^[A-Za-z0-9/+=_-]{20,4096}$/.test(code) ||
      redirectUri !== driveRedirectUri_())
    return { ok: false, code: 'bad_request', error: 'Could not connect Google Drive. Please try again.' };
  var clientId = googleClientId_(), clientSecret = driveSecret_();
  if (!clientId || !clientSecret || !redirectUri) return { ok: false, code: 'drive_not_configured', error: 'Google Drive linking is not configured yet. Please contact the site owner.' };
  try {
    var tokens = oauthJson_('https://oauth2.googleapis.com/token', {
      code: code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code'
    });
    if (!tokens.access_token) return { ok: false, code: 'drive_link_failed', error: 'Google did not grant Drive access. Please approve the Drive permission and try again.' };
    var identity = tokens.id_token ? verifyGoogleToken_(tokens.id_token) : null;
    if (!identity || !identity.ok || normEmail_(identity.email) !== email)
      return { ok: false, code: 'drive_account_mismatch', error: 'The Google Drive account must match the Google account you signed in with.' };
    if (tokens.scope && String(tokens.scope).split(/\s+/).indexOf(DRIVE_FILE_SCOPE) < 0)
      return { ok: false, code: 'drive_scope_missing', error: 'Google did not grant the required Drive permission. Reconnect and approve access to files created by this app.' };
    var about;
    try {
      about = driveRequestWithToken_(tokens.access_token, 'get', DRIVE_API_ROOT + '/about?fields=user(emailAddress)');
    } catch (driveError) {
      if (String(driveError && driveError.message) === 'drive_access_required')
        return { ok: false, code: 'drive_scope_missing', error: 'Google did not grant the required Drive permission. Reconnect and approve access to files created by this app.' };
      throw driveError;
    }
    if (!about.user || normEmail_(about.user.emailAddress) !== email)
      return { ok: false, code: 'drive_account_mismatch', error: 'The Google Drive account must match the Google account you signed in with.' };
    var refresh = tokens.refresh_token || props_().getProperty(driveRefreshKey_(email));
    if (!refresh) return { ok: false, code: 'drive_refresh_missing', error: 'Google did not provide ongoing Drive access. Reconnect and approve the requested permission.' };
    props_().setProperty(driveRefreshKey_(email), refresh);
    cache_().remove(driveAccessCacheKey_(email));
    return { ok: true };
  } catch (e) {
    console.error('Google Drive connection failed: ' + String(e && e.message || e));
    return { ok: false, code: 'drive_link_failed', error: 'Could not verify access to this Google Drive. Check the account and try again.' };
  }
}

function driveAccessToken_(email) {
  email = normEmail_(email);
  var cached = cache_().get(driveAccessCacheKey_(email));
  if (cached) return cached;
  var refresh = props_().getProperty(driveRefreshKey_(email)), secret = driveSecret_();
  if (!secret) throw new Error('drive_not_configured');
  if (!refresh) throw new Error('drive_access_required');
  var result;
  try {
    result = oauthJson_('https://oauth2.googleapis.com/token', {
      client_id: googleClientId_(), client_secret: secret, refresh_token: refresh, grant_type: 'refresh_token'
    });
  } catch (e) {
    if (String(e && e.message) === 'drive_invalid_grant') {
      props_().deleteProperty(driveRefreshKey_(email));
      cache_().remove(driveAccessCacheKey_(email));
      throw new Error('drive_access_required');
    }
    if (String(e && e.message) === 'drive_not_configured') throw e;
    throw new Error('drive_unavailable');
  }
  if (!result.access_token) throw new Error('drive_access_required');
  var ttl = Math.max(60, Math.min(3000, (Number(result.expires_in) || 3600) - 60));
  cache_().put(driveAccessCacheKey_(email), result.access_token, ttl);
  return result.access_token;
}

function driveRequestWithToken_(accessToken, method, url, payload, contentType) {
  var options = { method: method || 'get', headers: { Authorization: 'Bearer ' + accessToken }, muteHttpExceptions: true };
  if (payload != null) options.payload = payload;
  if (contentType) options.contentType = contentType;
  var response = UrlFetchApp.fetch(url, options), status = response.getResponseCode();
  if (status < 200 || status >= 300) {
    var reason = '';
    try {
      var error = JSON.parse(response.getContentText()).error;
      reason = error && error.errors && error.errors[0] && error.errors[0].reason || '';
    } catch (e) {}
    if (status === 401 || reason === 'authError') throw new Error('drive_unauthorized');
    if (reason === 'insufficientPermissions' || reason === 'insufficientFilePermissions') throw new Error('drive_access_required');
    if (reason === 'storageQuotaExceeded') throw new Error('drive_storage_full');
    throw new Error('drive_api_error_' + status);
  }
  var text = response.getContentText();
  if (!text) return {};
  try { return JSON.parse(text); } catch (e) { return { _content: response.getContent() }; }
}

function driveRequest_(email, method, url, payload, contentType) {
  try {
    return driveRequestWithToken_(driveAccessToken_(email), method, url, payload, contentType);
  } catch (e) {
    if (String(e && e.message) !== 'drive_unauthorized') throw e;
    cache_().remove(driveAccessCacheKey_(email));
    try {
      return driveRequestWithToken_(driveAccessToken_(email), method, url, payload, contentType);
    } catch (retryError) {
      if (String(retryError && retryError.message) === 'drive_unauthorized') {
        props_().deleteProperty(driveRefreshKey_(email));
        cache_().remove(driveAccessCacheKey_(email));
        throw new Error('drive_access_required');
      }
      throw retryError;
    }
  }
}

function driveCreateFolder_(email, name, parentId) {
  var metadata = { name: name, mimeType: 'application/vnd.google-apps.folder' };
  if (parentId) metadata.parents = [parentId];
  return driveRequest_(email, 'post', DRIVE_API_ROOT + '/files?fields=id,name,mimeType,webViewLink',
    JSON.stringify(metadata), 'application/json; charset=UTF-8');
}

function driveFileQuery_(email, folderId, name, foldersOnly) {
  var q = "'" + String(folderId).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "' in parents and trashed = false";
  if (name != null) q += " and name = '" + String(name).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
  if (foldersOnly) q += " and mimeType = 'application/vnd.google-apps.folder'";
  var all = [], pageToken = '';
  do {
    var url = DRIVE_API_ROOT + '/files?q=' + encodeURIComponent(q) + '&pageSize=1000&fields=nextPageToken,files(id,name,mimeType,size,webViewLink,webContentLink,trashed)';
    if (pageToken) url += '&pageToken=' + encodeURIComponent(pageToken);
    var response = driveRequest_(email, 'get', url);
    all = all.concat(response.files || []);
    pageToken = response.nextPageToken || '';
  } while (pageToken);
  return all;
}

function driveCreatePhoto_(email, folderId, name, bytes, mimeType) {
  var boundary = 'll_' + randomHex_(24), metadata = JSON.stringify({ name: name, mimeType: mimeType, parents: [folderId] });
  var head = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + metadata +
    '\r\n--' + boundary + '\r\nContent-Type: ' + mimeType + '\r\n\r\n';
  var tail = '\r\n--' + boundary + '--';
  var headBytes = Utilities.newBlob(head, 'text/plain').getBytes(), tailBytes = Utilities.newBlob(tail, 'text/plain').getBytes();
  var body = headBytes.concat(bytes, tailBytes);
  return driveRequest_(email, 'post', DRIVE_UPLOAD_ROOT + '/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink',
    Utilities.newBlob(body, 'multipart/related; boundary=' + boundary), 'multipart/related; boundary=' + boundary);
}

function driveReadPhoto_(email, fileId) {
  var data = driveRequest_(email, 'get', DRIVE_API_ROOT + '/files/' + encodeURIComponent(fileId) + '?alt=media');
  return data._content || [];
}

function driveTrash_(email, fileId) {
  driveRequest_(email, 'patch', DRIVE_API_ROOT + '/files/' + encodeURIComponent(fileId), JSON.stringify({ trashed: true }), 'application/json; charset=UTF-8');
}

function driveShareViewer_(email, folderId, viewerEmail) {
  driveRequest_(email, 'post', DRIVE_API_ROOT + '/files/' + encodeURIComponent(folderId) +
    '/permissions?sendNotificationEmail=true&fields=id', JSON.stringify({ type: 'user', role: 'reader', emailAddress: viewerEmail }),
    'application/json; charset=UTF-8');
  return true;
}

function connectDrive_(b, adminIdentity) {
  if (!adminIdentity || adminIdentity === '*' || !EMAIL_RE.test(adminIdentity))
    return fail_('forbidden', 'Sign in with the Google account that will own this Drive connection.');
  var state = consumeDriveState_(b.state, adminIdentity, b.token);
  if (!state) return fail_('oauth_state_invalid', 'This Google Drive request expired or was already used. Start the connection again.');
  var result = exchangeDriveCode_(adminIdentity, b.code, state.redirectUri);
  if (!result.ok) return fail_(result.code, result.error, false);
  var workspace = ensurePersonalWorkspace_(adminIdentity);
  if (!workspace.ok) return fail_(workspace.code, workspace.error, workspace.retryable);
  log_('admin', 'drive_connected', '', adminIdentity);
  return json_({ ok: true, driveConnected: true, folderUrl: 'https://drive.google.com/drive/folders/' + workspace.folderId });
}

function disconnectDrive_(adminIdentity) {
  if (!adminIdentity || adminIdentity === '*' || !EMAIL_RE.test(adminIdentity))
    return fail_('forbidden', 'Sign in with the Google account that owns this Drive connection.');
  var key = driveRefreshKey_(adminIdentity), refresh = props_().getProperty(key);
  cache_().remove(driveAccessCacheKey_(adminIdentity));
  if (!refresh) return json_({ ok: true, driveConnected: false, revoked: false });
  try {
    var response = UrlFetchApp.fetch('https://oauth2.googleapis.com/revoke', {
      method: 'post', payload: { token: refresh }, contentType: 'application/x-www-form-urlencoded',
      muteHttpExceptions: true
    });
    if (response.getResponseCode() !== 200) {
      console.error('Google Drive revocation returned HTTP ' + response.getResponseCode());
      return fail_('drive_disconnect_failed', 'Google could not revoke this Drive connection. Your connection is still active; try again.', true);
    }
  } catch (e) {
    console.error('Google Drive revocation failed: ' + String(e && e.message || e));
    return fail_('drive_disconnect_failed', 'Could not reach Google to disconnect Drive. Your connection is still active; try again.', true);
  }
  props_().deleteProperty(key);
  cache_().remove(driveAccessCacheKey_(adminIdentity));
  log_('admin', 'drive_disconnected', '', adminIdentity);
  return json_({ ok: true, driveConnected: false, revoked: true });
}

/* ===== DriveService.gs ===== */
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

/* ===== Events.gs ===== */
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

/* ===== Uploads.gs ===== */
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

/* ===== Wishes.gs ===== */
/** Wishes.gs: guest messages. Same event checks as uploads; wish ids stop double submits.
 *  The counter is only kept if the row was really written: a failed save rolls the counter back. */

function wish_(b) {
  if (uploadsPaused_()) return fail_('disabled', REFUSALS.disabled, true);
  var ev = getEvent_(b.eventId), st = acceptState_(ev);
  if (!st.ok) return fail_(st.code, REFUSALS[st.code]);
  var sess = checkSession_(ev.eventId, b.session);
  if (!sess.ok) return fail_(sess.code, REFUSALS[sess.code], true);
  var wid = String(b.wishId || '');
  if (!UID_RE.test(wid)) return fail_('bad_request', 'Missing or invalid wish id.');
  if (b.message != null && typeof b.message !== 'string') return fail_('bad_request', 'Bad message.');
  if (b.website) return json_({ ok: true, duplicate: false });                      // hidden "honeypot" field: only bots fill it. Pretend it worked.
  var name = sanitizeText_(b.guestName, LIM.name), msg = sanitizeText_(b.message, LIM.message, true);
  if (!name) return fail_('bad_request', 'Please enter your name.');
  if (!msg) return fail_('bad_request', 'Please write a message.');
  var cache = cache_(), key = 'w:' + ev.eventId + ':' + wid, wcnt = 'wcnt:' + ev.eventId, props = props_();
  var lock = lockOrNull_(8000); if (!lock) return fail_('busy', 'The server is busy. Try again in a moment.', true);
  try {
    if (cache.get(key) === 'done') return json_({ ok: true, duplicate: true });
    var exists = readAll_('Wishes').some(function (w) { return w.wishId === wid && w.eventId === ev.eventId; });   // permanent memory
    if (exists) { cache.put(key, 'done', 21600); return json_({ ok: true, duplicate: true }); }
    var sameKey = 'wd:' + ev.eventId + ':' + sha256_(sess.id + '|' + name + '|' + msg);   // the SAME phone sending the same words again = a repeat; another guest with the same words is a new wish
    if (cache.get(sameKey)) return json_({ ok: true, duplicate: true });
    if (Number(props.getProperty(wcnt) || 0) >= MAX_WISHES_PER_EVENT) return fail_('event_full', 'This event has reached its wish limit.');
    var minKey = 'rl:w:' + ev.eventId + ':' + minuteBucket_(), sKey = 'ss:' + sess.id + ':w';
    if (Number(cache.get(minKey) || 0) >= EVENT_WISHES_PER_MIN) return fail_('rate_limited', REFUSALS.rate_limited, true);
    if (Number(cache.get(sKey) || 0) >= SESSION_MAX_WISHES) return fail_('session_limit', REFUSALS.session_limit, false);
    addToCounter_(wcnt, 1);                                                          // reserve ...
    try {
      appendObj_('Wishes', { wishId: wid, eventId: ev.eventId, guestName: sheetSafe_(name), message: sheetSafe_(msg), createdAt: new Date().toISOString() });
    } catch (err) { addToCounter_(wcnt, -1); throw err; }                            // ... and give it back if the write failed (the phone retries)
    bump_(minKey, 120); bump_(sKey, 21600);
    cache.put(key, 'done', 21600); cache.put(sameKey, '1', 21600);
  } finally { lock.releaseLock(); }
  return json_({ ok: true, duplicate: false });
}

/* ===== Admin.gs ===== */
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

/* ===== Code.gs ===== */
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
