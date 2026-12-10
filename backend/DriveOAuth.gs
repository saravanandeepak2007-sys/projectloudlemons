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
