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
