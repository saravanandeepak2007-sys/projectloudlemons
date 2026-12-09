/** SheetService.gs: the Google Sheet "database". Every column is plain text so Sheets never runs formulas. */

function ensureDb_() {
  var p = props_(), id = p.getProperty('DB_ID'), ss;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) { ss = SpreadsheetApp.create(DB_NAME); p.setProperty('DB_ID', ss.getId()); }
  Object.keys(TABS).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name), cols = TABS[name];
    if (sh.getLastRow() < 1) sh.appendRow(cols);
    else {
      var header = sh.getRange(1, 1, 1, cols.length).getValues()[0], changed = false;
      cols.forEach(function (col, i) {
        if (!header[i]) { header[i] = col; changed = true; }
        else if (header[i] !== col) throw new Error('Database column mismatch in ' + name + '.');
      });
      if (changed) sh.getRange(1, 1, 1, cols.length).setValues([header]);
    }
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@');
  });
  var def = ss.getSheetByName('Sheet1'); if (def && ss.getSheets().length > 1) { try { ss.deleteSheet(def); } catch (e) {} }
  return ss;
}
function db_() { var id = props_().getProperty('DB_ID'); if (!id) throw new Error('not_setup'); return SpreadsheetApp.openById(id); }
function sheet_(name) { return db_().getSheetByName(name); }
function rowObj_(cols, row) { var o = {}; cols.forEach(function (c, i) { o[c] = row[i] == null ? '' : row[i]; }); return o; }
function objRow_(cols, o) { return cols.map(function (c) { return o[c] == null ? '' : String(o[c]); }); }
function readAll_(name) { var v = sheet_(name).getDataRange().getValues(), cols = TABS[name]; return v.slice(1).map(function (r) { return rowObj_(cols, r); }); }
function appendObj_(name, o) { sheet_(name).appendRow(objRow_(TABS[name], o)); }
function findEventRow_(eventId) {
  var v = sheet_('Events').getDataRange().getValues();
  for (var i = 1; i < v.length; i++) if (String(v[i][0]) === eventId) return { row: i + 1, obj: rowObj_(EVENT_COLS, v[i]) };
  return null;
}
function findAccountRow_(email) {
  var v = sheet_('Accounts').getDataRange().getValues(), normalized = String(email).trim().toLowerCase();
  for (var i = 1; i < v.length; i++) if (String(v[i][0]).trim().toLowerCase() === normalized) return { row: i + 1, obj: rowObj_(ACCOUNT_COLS, v[i]) };
  return null;
}
function writeEventRow_(row, o) { sheet_('Events').getRange(row, 1, 1, EVENT_COLS.length).setValues([objRow_(EVENT_COLS, o)]); cache_().remove('ev:' + o.eventId); }
function writeAccountRow_(row, o) { sheet_('Accounts').getRange(row, 1, 1, ACCOUNT_COLS.length).setValues([objRow_(ACCOUNT_COLS, o)]); }
function log_(actor, action, eventId, detail) {
  try { appendObj_('ActivityLog', { ts: new Date().toISOString(), actor: actor, action: action, eventId: eventId || '', detail: sheetSafe_(sanitizeText_(detail, 200)) }); } catch (e) {}
}
