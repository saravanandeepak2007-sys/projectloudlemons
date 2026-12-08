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
