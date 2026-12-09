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
