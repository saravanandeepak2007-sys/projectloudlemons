/* Local demo: serves the built website from ./site and a STAND-IN for Google behind /exec (the same backend .gs code
   running on fake Drive/Sheets in memory). Lets you try every page on your own computer before deploying anything.
   Run:  node tools/local-demo-server.js        then open the addresses it prints.
   NOTHING here touches Google. Everything vanishes when you stop it. */
const http = require('http'), fs = require('fs'), path = require('path');
const { createEnv } = require('../tests/gas-mock');
const ROOT = process.env.SITE_DIR || path.join(__dirname, '..', 'site'), TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.txt': 'text/plain', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const CLIENT_ID = '123456789-localdemo.apps.googleusercontent.com', OWNER = 'owner@example.com';

function start(port, opts) {
  opts = opts || {}; const env = createEnv(); const passphrase = env.setup();
  if (opts.fakeGoogle) { env.ctx.setGoogleClientId(CLIENT_ID); env.ctx.setAdminEmails(OWNER); env.props.GOOGLE_CLIENT_SECRET = 'local-demo-only-oauth-client-secret'; }
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); const cors = { 'Access-Control-Allow-Origin': '*' };
    if (u.pathname === '/exec') {
      if (req.method === 'POST') { let b = ''; req.on('data', d => b += d); req.on('end', () => { const out = env.post(b); res.writeHead(200, Object.assign({ 'Content-Type': 'application/json' }, cors)); res.end(JSON.stringify(out)); }); return; }
      const out = env.get(Object.fromEntries(u.searchParams)); res.writeHead(200, Object.assign({ 'Content-Type': 'application/json' }, cors)); return res.end(JSON.stringify(out));
    }
    if (u.pathname === '/__demo/idtoken') {   // DEMO ONLY: makes a fake Google sign-in token so the Google button flow can be tried without Google
      const t = env.mkIdToken(String(u.searchParams.get('email') || OWNER), { aud: CLIENT_ID }); res.writeHead(200, Object.assign({ 'Content-Type': 'application/json' }, cors)); return res.end(JSON.stringify({ token: t })); }
    if (u.pathname === '/__demo/drivecode') { // DEMO ONLY: returns a one-use fake OAuth code for the local stand-in
      const code = env.driveCodeFor(String(u.searchParams.get('email') || OWNER)); res.writeHead(200, Object.assign({ 'Content-Type': 'application/json' }, cors)); return res.end(JSON.stringify({ code })); }
    if (u.pathname === '/js/config.js') { res.writeHead(200, { 'Content-Type': TYPES['.js'] }); return res.end('window.LL_CONFIG = { endpoint: "http://localhost:' + server.address().port + '/exec" };'); }
    let f = path.normalize(path.join(ROOT, u.pathname === '/' ? 'index.html' : u.pathname)); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  return new Promise(r => server.listen(port || 0, '127.0.0.1', () => {
    const actualPort = server.address().port;
    if (opts.fakeGoogle) env.props.GOOGLE_OAUTH_REDIRECT_URI = 'http://127.0.0.1:' + actualPort;
    r({ server, env, passphrase, port: actualPort, close: () => new Promise(c => server.close(c)) });
  }));
}
module.exports = { start, CLIENT_ID, OWNER };
if (require.main === module) start(Number(process.env.PORT) || 8080).then(s => {
  console.log('\nLOUD LEMONS local demo (stand-in for Google, nothing is saved)\n');
  console.log('Website:      http://localhost:' + s.port + '/');
  console.log('Google sign-in is OFF in this demo (it needs your own client id). Use the passphrase below.');
  console.log('Admin passphrase for this demo run:  ' + s.passphrase);
  console.log('\nSign in with the owner passphrase, create a wedding, then open its guest link and gallery link from the Share tab.\nPress Ctrl+C to stop.\n');
});
