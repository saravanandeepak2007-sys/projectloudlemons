const results = []; let current = '';
function test(name, fn) { results.push({ name, fn }); }
const assert = { ok(c, m) { if (!c) throw new Error(m || 'not ok'); }, eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || 'not equal') + ': got ' + JSON.stringify(a) + ' expected ' + JSON.stringify(b)); } };
async function run(title) { let pass = 0, fail = 0; console.log('\n== ' + title + ' =='); for (const t of results) { try { await t.fn(); pass++; console.log('PASS  ' + t.name); } catch (e) { fail++; console.log('FAIL  ' + t.name + '\n      ' + e.message); } } console.log(`\n${title}: ${pass} passed, ${fail} failed`); results.length = 0; return fail; }
module.exports = { test, assert, run };
