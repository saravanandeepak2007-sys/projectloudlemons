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
