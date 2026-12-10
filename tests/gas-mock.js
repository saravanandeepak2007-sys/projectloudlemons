/* A local STAND-IN for Google Apps Script services (Drive, Sheets, Cache, Properties, Lock, Utilities).
   It runs the REAL backend/*.gs files. Passing here does NOT prove Google behaves the same. */
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const { ORDER } = require('../tools/build-allinone');

function createEnv(opts = {}) {
  let clock = 0, idc = 0; const nid = p => p + (++idc).toString(36) + crypto.randomBytes(6).toString('hex');
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(Date.now() + clock); } static now() { return Date.now() + clock; } }
  const fetchLog = [], oauthRequests = [], tokenInfo = {}, driveCodes = {}, driveAccess = {}, driveRefresh = {}, driveFiles = {}, logs = [], sleeps = [], props = {}, cacheStore = {}, files = {}, folders = {}, sheetsBook = {};
  const blob = (bytes, mime, name) => ({ getBytes: () => typeof bytes === 'string' ? Array.from(Buffer.from(bytes, 'utf8'), b => b > 127 ? b - 256 : b) : bytes,
    getContentType: () => mime, getName: () => name,
    getDataAsString: () => Buffer.from(typeof bytes === 'string' ? bytes : bytes.map ? bytes.map(x => x & 255) : bytes).toString('utf8') });
  const iter = arr => { let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] }; };
  const mkFolder = name => { const f = { _id: nid('fo'), _name: name, _files: [], _viewers: [], _editors: [], _sharing: 'PRIVATE', _trashed: false, _children: [],
    getId() { return f._id; }, getName() { return f._name; }, getUrl() { return 'https://drive.google.com/drive/folders/' + f._id; },
    createFolder(n) { const c = mkFolder(n); f._children.push(c); return c; },
    getFoldersByName(n) { return iter(f._children.filter(x => x._name === n && !x._trashed)); },
    createFile(b) { if (opts.failCreateFile && opts.failCreateFile()) throw new Error('Drive hiccup'); const x = { _id: nid('fi'), _blob: b, _name: b.getName(), getId() { return x._id; }, getName() { return x._name; }, getBlob() { return x._blob; }, getSize() { return x._blob.getBytes().length; }, setTrashed(t) { x._trashed = t; return x; } }; files[x._id] = x; f._files.push(x); return x; },
    getFilesByName(n) { return iter(f._files.filter(x => x._name === n && !x._trashed)); }, getFiles() { return iter(f._files.filter(x => !x._trashed)); },
    addViewer(e) { f._viewers.push(e); return f; }, getViewers() { return f._viewers.map(e => ({ getEmail: () => e })); },
    setSharing(a, p) { f._sharing = a + '/' + p; return f; }, setShareableByEditors() { return f; }, setTrashed(t) { f._trashed = t; return f; } };
    folders[f._id] = f; return f; };
  const DriveApp = { Access: { PRIVATE: 'PRIVATE', ANYONE_WITH_LINK: 'ANYONE_WITH_LINK' }, Permission: { NONE: 'NONE', VIEW: 'VIEW' },
    createFolder: n => mkFolder(n), getFoldersByName: n => iter(Object.values(folders).filter(f => f._name === n && !f._trashed)),
    getFolderById: id => { if (!folders[id]) throw new Error('No folder ' + id); return folders[id]; }, getFileById: id => { if (!files[id]) throw new Error('No file ' + id); return files[id]; },
    getStorageUsed: () => Object.values(files).reduce((a, x) => a + x.getSize(), 0), getStorageLimit: () => 15 * 1024 ** 3 };
  const mkSheet = name => { const s = { _rows: [], _text: false, getLastRow: () => s._rows.length, getMaxRows: () => 1000, setFrozenRows() {},
    appendRow(r) { s._rows.push(s._text ? r.map(String) : r.slice()); },
    getDataRange: () => ({ getValues: () => s._rows.map(r => r.slice()) }), deleteRow(n) { s._rows.splice(n - 1, 1); },
    getRange: (r, c, nr, nc) => ({ getValues() { return Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (s._rows[r - 1 + i] || [])[c - 1 + j] ?? '')); },
      setNumberFormat(f) { if (f === '@') s._text = true; }, setValues(v) { v.forEach((row, i) => { s._rows[r - 1 + i] = s._text ? row.map(String) : row.slice(); }); } }) }; return s; };
  const SpreadsheetApp = { create: name => { const id = nid('ss'); const sh = { Sheet1: mkSheet('Sheet1') };
      sheetsBook[id] = { getId: () => id, getSheetByName: n => sh[n] || null, insertSheet: n => (sh[n] = mkSheet(n)), getSheets: () => Object.values(sh), deleteSheet: s => { for (const k in sh) if (sh[k] === s) delete sh[k]; }, _sh: sh }; return sheetsBook[id]; },
    openById: id => { if (!sheetsBook[id]) throw new Error('No sheet'); return sheetsBook[id]; } };
  const signed = buf => Array.from(buf, b => (b > 127 ? b - 256 : b));
  const Utilities = { DigestAlgorithm: { SHA_256: 'SHA_256' }, Charset: { UTF_8: 'UTF_8' }, getUuid: () => crypto.randomUUID(), sleep: ms => { sleeps.push(ms); },
    computeHmacSha256Signature: (v, k) => signed(crypto.createHmac('sha256', k).update(v, 'utf8').digest()),
    computeDigest: (a, s) => signed(crypto.createHash('sha256').update(s, 'utf8').digest()),
    base64DecodeWebSafe: s => signed(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')), base64Decode: s => signed(Buffer.from(s, 'base64')), base64Encode: b => Buffer.from(b.map ? b.map(x => x & 255) : b).toString('base64'), newBlob: blob };
  const cacheApi = { get: k => { const e = cacheStore[k]; if (!e) return null; if (e.exp < Date.now() + clock) { delete cacheStore[k]; return null; } return e.v; },
    put: (k, v, ttl) => { cacheStore[k] = { v: String(v), exp: Date.now() + clock + (ttl || 600) * 1000 }; }, remove: k => { delete cacheStore[k]; } };
  const httpResponse = (status, data, bytes) => ({ getResponseCode: () => status,
    getContentText: () => data == null ? Buffer.from(bytes || []).toString('utf8') : JSON.stringify(data),
    getContent: () => bytes || Buffer.from(data == null ? '' : JSON.stringify(data)) });
  const emailFromToken = options => {
    const auth = options && options.headers && options.headers.Authorization || '', token = auth.replace(/^Bearer\s+/i, '');
    return driveAccess[token] || '';
  };
  const driveFetch = (url, options) => {
    const u = new URL(url), method = String(options && options.method || 'get').toLowerCase(), email = emailFromToken(options);
    if (u.hostname === 'www.googleapis.com' && opts.failDriveRequest && opts.failDriveRequest(url, options || {}))
      return httpResponse(503, { error: { errors: [{ reason: 'backendError' }] } });
    if (u.hostname === 'oauth2.googleapis.com' && u.pathname === '/revoke') {
      const body = options.payload || {}, owner = driveRefresh[body.token];
      if (owner) {
        delete driveRefresh[body.token];
        Object.keys(driveAccess).forEach(token => { if (driveAccess[token] === owner) delete driveAccess[token]; });
      }
      return httpResponse(200, {});
    }
    if (u.hostname === 'oauth2.googleapis.com' && u.pathname === '/token') {
      const body = options.payload || {}, code = body.code, refresh = body.refresh_token;
      oauthRequests.push({ url, payload: Object.assign({}, body) });
      if (body.grant_type === 'authorization_code' && driveCodes[code]) {
        const owner = driveCodes[code], access = 'access:' + owner + ':' + Math.random().toString(36).slice(2);
        driveAccess[access] = owner; driveRefresh['refresh:' + owner] = owner;
        return httpResponse(200, { access_token: access, id_token: mkIdToken(owner, { aud: props.GOOGLE_CLIENT_ID || '123456789-testclient.apps.googleusercontent.com' }), expires_in: 3600, refresh_token: 'refresh:' + owner,
          scope: opts.driveScope || 'openid email https://www.googleapis.com/auth/drive.file', token_type: 'Bearer' });
      }
      if (body.grant_type === 'refresh_token' && driveRefresh[refresh]) {
        const owner = driveRefresh[refresh], access = 'access:' + owner + ':' + Math.random().toString(36).slice(2);
        driveAccess[access] = owner;
        oauthRequests.push({ url, payload: Object.assign({}, body) });
        return httpResponse(200, { access_token: access, expires_in: 3600, token_type: 'Bearer' });
      }
      return httpResponse(400, { error: 'invalid_grant' });
    }
    if (u.hostname === 'www.googleapis.com' && u.pathname === '/drive/v3/about') {
      return email ? httpResponse(200, { user: { emailAddress: email } }) : httpResponse(401, { error: 'unauthorized' });
    }
    if (u.hostname === 'www.googleapis.com' && u.pathname.indexOf('/drive/v3/files') === 0 ||
        u.hostname === 'www.googleapis.com' && u.pathname.indexOf('/upload/drive/v3/files') === 0) {
      if (!email) return httpResponse(401, { error: 'unauthorized' });
      if (u.pathname.indexOf('/upload/drive/v3/files') === 0 && method === 'post') {
        const all = Buffer.from(options.payload.getBytes().map ? options.payload.getBytes().map(b => b & 255) : options.payload.getBytes()), boundary = (options.contentType || '').split('boundary=')[1];
        const marker = Buffer.from('--' + boundary + '\r\n'), second = Buffer.from('\r\n--' + boundary + '\r\n');
        const end = Buffer.from('\r\n--' + boundary + '--'), firstStart = all.indexOf(marker), firstSep = all.indexOf(Buffer.from('\r\n\r\n'), firstStart);
        const metaEnd = all.indexOf(second, firstSep + 4), metadata = JSON.parse(all.subarray(firstSep + 4, metaEnd).toString('utf8'));
        const dataStart = all.indexOf(Buffer.from('\r\n\r\n'), metaEnd) + 4, dataEnd = all.indexOf(end, dataStart);
        return httpResponse(200, addDriveFile(email, metadata, all.subarray(dataStart, dataEnd)));
      }
      if (u.pathname === '/drive/v3/files' && method === 'post') {
        const metadata = typeof options.payload === 'string' ? JSON.parse(options.payload) : options.payload;
        return httpResponse(200, addDriveFile(email, metadata, Buffer.alloc(0)));
      }
      if (u.pathname === '/drive/v3/files' && method === 'get') {
        const q = u.searchParams.get('q') || '', parent = (q.match(/'([^']+)' in parents/) || [])[1] || '', name = (q.match(/name = '((?:\\.|[^'])*)'/) || [])[1];
        const isFolder = q.indexOf("mimeType = 'application/vnd.google-apps.folder'") >= 0;
        const result = Object.values(driveFiles).filter(f => f.owner === email && f.parentId === (parent === 'root' ? '' : parent) && !f.trashed &&
          (name == null || f.name === name) && (!isFolder || f.mimeType === 'application/vnd.google-apps.folder'));
        return httpResponse(200, { files: result.map(driveMeta), nextPageToken: '' });
      }
      const match = u.pathname.match(/\/drive\/v3\/files\/([^/]+)(?:\/permissions)?$/);
      if (match) {
        const id = decodeURIComponent(match[1]), file = driveFiles[id];
        if (!file || file.owner !== email) return httpResponse(404, { error: 'notFound' });
        if (u.pathname.endsWith('/permissions') && method === 'post') {
          const permission = typeof options.payload === 'string' ? JSON.parse(options.payload) : options.payload;
          file.permissions.push(permission); return httpResponse(200, { id: 'perm-' + file.permissions.length });
        }
        if (method === 'patch') { const update = typeof options.payload === 'string' ? JSON.parse(options.payload) : options.payload; file.trashed = !!update.trashed; return httpResponse(200, driveMeta(file)); }
        if (method === 'get' && u.searchParams.get('alt') === 'media') return httpResponse(200, null, file.bytes);
        if (method === 'get') return httpResponse(200, driveMeta(file));
      }
    }
    return httpResponse(404, { error: 'notFound' });
  };
  function driveMeta(file) { return { id: file.id, name: file.name, mimeType: file.mimeType, size: String(file.bytes.length),
    webViewLink: 'https://drive.google.com/file/d/' + file.id + '/view', webContentLink: 'https://drive.google.com/uc?export=download&id=' + file.id, trashed: file.trashed }; }
  function addDriveFile(owner, metadata, bytes) {
    const id = 'drive-' + (++idc).toString(36), file = { id, owner, name: metadata.name, mimeType: metadata.mimeType || 'application/octet-stream',
      parentId: metadata.parents && metadata.parents[0] || '', bytes: Buffer.from(bytes), permissions: [], trashed: false };
    driveFiles[id] = file; return driveMeta(file);
  }
  const ctx = { console: { error: (...a) => logs.push(a.join(' ')), log() {} }, Logger: { log: m => logs.push(String(m)) }, Date: FakeDate, JSON, Math, Object, String, Number, Array, RegExp, Error,
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: k => { delete props[k]; } }) },
    CacheService: { getScriptCache: () => cacheApi }, LockService: { getScriptLock: () => ({ waitLock() { if (opts.lockBusy && opts.lockBusy()) throw new Error('lock timeout'); }, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'JSON' }, createTextOutput: s => ({ _s: s, setMimeType() { return this; }, getContent() { return this._s; } }) },
    UrlFetchApp: { fetch: (url, options) => { fetchLog.push(url);
      const requestUrl = new URL(url);
      if (requestUrl.hostname === 'oauth2.googleapis.com' && (requestUrl.pathname === '/token' || requestUrl.pathname === '/revoke') ||
          requestUrl.hostname === 'www.googleapis.com' && (requestUrl.pathname.indexOf('/drive/') === 0 || requestUrl.pathname.indexOf('/upload/') === 0)) return driveFetch(url, options || {});
      const t = decodeURIComponent(url.split('id_token=')[1]); if (opts.googleDown) throw new Error('network'); const r = tokenInfo[t];
      return { getResponseCode: () => (r ? 200 : 400), getContentText: () => JSON.stringify(r || { error: 'invalid_token' }) }; } },
    DriveApp, SpreadsheetApp, Utilities };
  vm.createContext(ctx);
  const src = ORDER.map(n => fs.readFileSync(path.join(__dirname, '..', 'backend', n + '.gs'), 'utf8')).join('\n');
  vm.runInContext(src, ctx, { filename: 'backend-bundle.gs' });
  const post = obj => JSON.parse(ctx.doPost({ postData: { contents: typeof obj === 'string' ? obj : JSON.stringify(obj) } }).getContent());
  const get = q => JSON.parse(ctx.doGet({ parameter: q || {} }).getContent());
  /* a fake Google ID token for tests: payload is readable like a real one; Google's verdict is whatever we register in tokenInfo */
  const mkIdToken = (email, over = {}) => { const b = o => Buffer.from(JSON.stringify(o)).toString('base64url'); const pl = Object.assign({ aud: '123456789-testclient.apps.googleusercontent.com', iss: 'https://accounts.google.com', exp: Math.floor((Date.now() + clock) / 1000) + 3600, email, email_verified: 'true' }, over);
    const t = b({ alg: 'RS256' }) + '.' + b(pl) + '.' + crypto.randomBytes(24).toString('base64url'); tokenInfo[t] = Object.assign({}, pl, { email_verified: String(pl.email_verified) }); return t; };
  return { ctx, post, get, fetchLog, oauthRequests, tokenInfo, mkIdToken, props, cacheStore, files, folders, sheetsBook, logs, sleeps, driveFiles,
    driveCodeFor(email) { const code = 'drive-code-' + (++idc).toString(36) + '-' + crypto.randomBytes(8).toString('hex'); driveCodes[code] = email.toLowerCase(); return code; },
    driveSeedFile(email, parentId, name, bytes) { return addDriveFile(email.toLowerCase(), { name, mimeType: 'image/jpeg', parents: [parentId] }, Buffer.from(bytes)); },
    driveRevoke(email) {
      const owner = email.toLowerCase(), refresh = 'refresh:' + owner;
      delete driveRefresh[refresh];
      Object.keys(driveAccess).forEach(token => { if (driveAccess[token] === owner) delete driveAccess[token]; });
      delete cacheStore[ctx.driveAccessCacheKey_(owner)];
    },
    /* make appends to one sheet fail (simulates Google Sheets being down); returns a function that fixes it */
    breakSheet(name) { const sh = sheetsBook[props.DB_ID]._sh[name], real = sh.appendRow; sh.appendRow = () => { throw new Error('Sheets down'); }; return () => { sh.appendRow = real; }; },
    sessionFor(id) { const r = JSON.parse(ctx.doGet({ parameter: { action: 'event', id } }).getContent()); return r.session; }, advance: ms => { clock += ms; },
    sheetRows: (name) => { const id = props.DB_ID; return sheetsBook[id]._sh[name]._rows; },
    setup() { ctx.setupAll(); const m = logs.join('\n').match(/PASSPHRASE[^\n]*\n([a-f0-9-]+)/); return m ? m[1] : null; } };
}
/* A structurally valid JPEG (start marker, JFIF header, frame header 64x64, start-of-scan, filler data, end marker) of n bytes.
   It is not a viewable picture, but it has the real JPEG skeleton the server checks. */
const jpeg = (n = 500, seed = 1, w = 64, h = 64) => {
  const head = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    0xff, 0xda, 0x00, 0x0c, 0x03, 0x01, 0x00, 0x02, 0x11, 0x03, 0x11, 0x00, 0x3f, 0x00]);
  const b = Buffer.alloc(Math.max(n, head.length + 2), (seed & 0x7f) || 1); head.copy(b, 0); b[b.length - 2] = 0xff; b[b.length - 1] = 0xd9; return b; };
module.exports = { createEnv, jpeg };
