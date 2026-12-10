/* Builds backend/ALL_IN_ONE.gs (the single file you paste into Apps Script) from the module files.
   Run:  node tools/build-allinone.js        Check only:  node tools/build-allinone.js --check */
const fs = require('fs'), path = require('path');
const ORDER = ['Config', 'Security', 'Auth', 'Abuse', 'SheetService', 'DriveOAuth', 'DriveService', 'Events', 'Uploads', 'Wishes', 'Admin', 'Code'];
const dir = path.join(__dirname, '..', 'backend');
function build() { return ORDER.map(n => '/* ===== ' + n + '.gs ===== */\n' + fs.readFileSync(path.join(dir, n + '.gs'), 'utf8').replace(/\s+$/, '') + '\n').join('\n'); }
const target = path.join(dir, 'ALL_IN_ONE.gs');
if (require.main === module) {
const out = build();
if (process.argv.includes('--check')) { const cur = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : ''; if (cur !== out) { console.error('ALL_IN_ONE.gs is OUT OF DATE. Run: node tools/build-allinone.js'); process.exit(1); } console.log('ALL_IN_ONE.gs is up to date'); }
else { fs.writeFileSync(target, out); console.log('Wrote ' + target + ' (' + out.length + ' chars)'); }
}
module.exports = { ORDER, build, target };
