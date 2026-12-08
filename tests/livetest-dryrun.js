/* Dry-runs app/public/js/livetest.js against the LOCAL stand-in. This checks the test script itself; it is NOT a Google test. */
require('fake-indexeddb/auto'); const fs = require('fs'), path = require('path'), vm = require('vm'); const { createEnv, jpeg } = require('./gas-mock');
['api', 'store', 'uploader', 'livetest'].forEach(n => vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../app/public/js', n + '.js'), 'utf8'), { filename: n + '.js' }));
const cur = createEnv(); const pass = cur.setup();
globalThis.XMLHttpRequest = class { constructor() { this.upload = new Proxy({}, { set() { throw new Error('upload listener!'); } }); } open(m, u) { this.m = m; this.u = u; }
  send(b) { setTimeout(() => { const o = this.m === 'GET' ? cur.get(Object.fromEntries(new URL(this.u).searchParams)) : cur.post(b); this.responseText = JSON.stringify(o); this.status = 200; this.onload(); }, 1); } };
const photos = [1, 2, 3].map(i => ({ bytes: Uint8Array.from(jpeg(900, i)).buffer, thumb: jpeg(300, i).toString('base64'), name: 'p' + i + '.jpg' })); const rows = [];
LL.liveTest({ endpoint: 'http://localhost/exec', passphrase: pass, photos, coupleEmail: 'couple@gmail.com', report: (n, s, d) => { rows.push(s); console.log(s.padEnd(5), n, '|', d.slice(0, 110)); } }).then(() => { const f = rows.filter(r => r === 'FAIL').length; console.log(`\nDRY RUN: ${rows.filter(r => r === 'PASS').length} pass, ${f} fail, ${rows.filter(r => r === 'INFO').length} info`); process.exit(f ? 1 : 0); });
