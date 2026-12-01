/**
 * نظام إدارة مخزن الخردة - الباك اند (Google Apps Script)
 * ------------------------------------------------------------
 * طريقة التركيب:
 * 1) أنشئ Google Sheet جديد  ->  Extensions  ->  Apps Script
 * 2) امسح الكود الموجود والصق هذا الملف بالكامل ثم احفظ.
 * 3) إنشاء الجداول: من شريط الأدوات اختر الدالة  setup  ثم اضغط Run (▶) ووافق على الصلاحيات.
 *    (أو من الشيت نفسه: قائمة "مخزن الخردة" ← "إنشاء / تحديث الجداول")
 *    ملاحظة: الجداول تُنشأ تلقائياً أيضاً مع أول طلب من التطبيق.
 * 4) Deploy -> New deployment -> Web app
 *      Execute as: Me
 *      Who has access: Anyone
 * 5) انسخ رابط الـ Web app (ينتهي بـ /exec) وضعه في التطبيق من شاشة الإعدادات.
 * 6) أول دخول: المستخدم admin وكلمة المرور admin  (غيّرها فوراً من الإعدادات).
 *
 * عند تعديل الكود لاحقاً: Deploy -> Manage deployments -> Edit -> New version (حتى يبقى نفس الرابط).
 * الشيتات والأعمدة الجديدة تُنشأ تلقائياً، والبيانات القديمة تُرحَّل تلقائياً.
 */

const SCHEMA_VERSION = '3';

const SHEETS = {
  Warehouses:    ['ID', 'Name', 'Location', 'Cashbox_ID', 'Notes', 'Created_At'],
  Cashboxes:     ['ID', 'Name', 'Warehouse_ID', 'Is_General', 'Opening_Balance', 'Notes', 'Created_At'],
  Materials:     ['ID', 'Name', 'Unit', 'Buy_Price', 'Sell_Price', 'Stock', 'Avg_Cost', 'Min_Stock', 'Notes', 'Created_At', 'Category', 'Packages'],
  Stock:         ['Material_ID', 'Warehouse_ID', 'Qty'],
  Transactions:  ['ID', 'Date', 'Type', 'Party', 'Material_ID', 'Material_Name', 'Gross', 'Tare', 'Qty', 'Unit_Price', 'Total', 'Paid', 'Cost_Total', 'Notes', 'User', 'Warehouse_ID', 'Cashbox_ID', 'Advance_Holder', 'Pack_Name', 'Pack_Factor', 'Pack_Qty', 'Edited_By', 'Edited_At'],
  StockMoves:    ['ID', 'Date', 'Type', 'Material_ID', 'Material_Name', 'From_Warehouse', 'To_Warehouse', 'Qty_Sent', 'Qty_Received', 'Waste_Qty', 'Cost_Value', 'Notes', 'User', 'Pack_Name', 'Pack_Factor', 'Edited_By', 'Edited_At'],
  Payments:      ['ID', 'Date', 'Party', 'Type', 'Amount', 'Notes', 'User', 'Cashbox_ID', 'Advance_Holder', 'Edited_By', 'Edited_At'],
  Expenses:      ['ID', 'Date', 'Description', 'Amount', 'Notes', 'User', 'Cashbox_ID', 'Advance_Holder', 'Warehouse_ID', 'Category', 'Edited_By', 'Edited_At'],
  Advances:      ['ID', 'Date', 'Holder', 'Type', 'Cashbox_ID', 'Amount', 'Notes', 'User', 'Edited_By', 'Edited_At'],
  CashTransfers: ['ID', 'Date', 'From_Cashbox', 'To_Cashbox', 'Amount', 'Notes', 'User', 'Edited_By', 'Edited_At'],
  Workers:       ['ID', 'Name', 'Job', 'Warehouse_ID', 'Phone', 'Pay_Type', 'Rate', 'Active', 'Opening_Balance', 'Notes', 'Created_At'],
  WorkerTx:      ['ID', 'Date', 'Worker_ID', 'Type', 'Period', 'Days', 'Gross', 'Amount', 'Cashbox_ID', 'Advance_Holder', 'Warehouse_ID', 'Notes', 'User', 'Edited_By', 'Edited_At'],
  Parties:       ['ID', 'Name', 'Phone', 'Kind', 'Notes', 'Created_At', 'Opening_Balance'],
  Periods:       ['ID', 'Closed_At', 'Cutoff', 'Summary', 'User'],
  Users:         ['Username', 'Password_Hash', 'Role', 'Created_At'],
  Settings:      ['Key', 'Value']
};

/** الجداول التي تحتوي عمليات بتاريخ (تُمسح عند إقفال الفترة) */
const PERIOD_SHEETS = ['Transactions', 'StockMoves', 'Payments', 'Expenses', 'Advances', 'CashTransfers', 'WorkerTx'];
const DATE_COLS = ['Date', 'Created_At', 'Edited_At', 'Closed_At', 'Cutoff'];
const TOKEN_DAYS = 30;

/* ====================== إنشاء الجداول (تشغيل يدوي) ====================== */

/**
 * شغّل هذه الدالة من محرر Apps Script (اخترها من القائمة ثم Run) لإنشاء كل الجداول.
 * آمنة للتشغيل أكثر من مرة: لا تمسح أي بيانات، فقط تنشئ الناقص وتضيف الأعمدة الجديدة.
 */
function setup() {
  PropertiesService.getScriptProperties().deleteProperty('SCHEMA_VERSION');
  setup_();
  const ss = ss_();
  removeDefaultSheet_(ss);
  const msg = 'تم إنشاء الجداول بنجاح (' + Object.keys(SHEETS).length + ' جدول)\nالشيت: ' + ss.getUrl() + '\nالدخول: admin / admin';
  Logger.log(msg);
  return msg;
}

/** قائمة داخل الشيت */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('مخزن الخردة')
    .addItem('إنشاء / تحديث الجداول', 'setupFromMenu')
    .addToUi();
}

function setupFromMenu() {
  SpreadsheetApp.getUi().alert(setup());
}

function removeDefaultSheet_(ss) {
  ss.getSheets().forEach(sh => {
    const name = sh.getName();
    if (SHEETS[name]) return;
    if (['Sheet1', 'ورقة1', 'ورقة 1', 'الورقة1'].indexOf(name) >= 0 && sh.getLastRow() === 0 && ss.getSheets().length > 1) {
      ss.deleteSheet(sh);
    }
  });
}

/* ====================== نقاط الدخول ====================== */

function doGet(e) {
  return json_({ success: true, app: 'scrap-warehouse', message: 'الخادم يعمل. استخدم POST للتعامل مع التطبيق.' });
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse(e.postData.contents || '{}');
  } catch (err) {
    return json_({ success: false, error: 'طلب غير صالح' });
  }
  const action = req.action;
  const data = req.data || {};

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
  } catch (err) {
    return json_({ success: false, error: 'الخادم مشغول، حاول مرة أخرى' });
  }

  try {
    setup_();

    if (action === 'ping') return json_({ success: true, message: 'تم الاتصال بنجاح', time: new Date().toISOString() });
    if (action === 'login') return json_(login_(data));

    const user = verifyToken_(req.token);
    if (!user) return json_({ success: false, error: 'انتهت الجلسة، سجّل الدخول مرة أخرى', authError: true });

    const admin = fn => () => { requireAdmin_(user); return fn(); };
    // الإضافة متاحة للجميع، التعديل (وجود ID) للمدير فقط
    const addOrAdminEdit = fn => () => { if (data.ID) requireAdmin_(user); return fn(); };

    const handlers = {
      getAllData:         () => getAllData_(user),
      // الأصناف والمخازن والخزائن
      saveMaterial:       admin(() => saveMaterial_(data)),
      deleteMaterial:     admin(() => deleteMaterial_(data)),
      saveWarehouse:      admin(() => saveWarehouse_(data)),
      deleteWarehouse:    admin(() => deleteWarehouse_(data)),
      saveCashbox:        admin(() => saveCashbox_(data)),
      deleteCashbox:      admin(() => deleteCashbox_(data)),
      // البيع والشراء
      saveTransaction:    addOrAdminEdit(() => saveTransaction_(data, user)),
      deleteTransaction:  admin(() => deleteTransaction_(data)),
      // نقل / هالك / جرد
      saveStockMove:      addOrAdminEdit(() => { if (data.Type === 'جرد') requireAdmin_(user); return saveStockMove_(data, user); }),
      deleteStockMove:    admin(() => deleteStockMove_(data)),
      // النقدية
      savePayment:        addOrAdminEdit(() => savePayment_(data, user)),
      deletePayment:      admin(() => deleteById_('Payments', data.id)),
      saveExpense:        addOrAdminEdit(() => saveExpense_(data, user)),
      deleteExpense:      admin(() => deleteById_('Expenses', data.id)),
      saveCashTransfer:   addOrAdminEdit(() => saveCashTransfer_(data, user)),
      deleteCashTransfer: admin(() => deleteById_('CashTransfers', data.id)),
      saveAdvance:        addOrAdminEdit(() => { if (data.Type === 'صرف') requireAdmin_(user); return saveAdvance_(data, user); }),
      deleteAdvance:      admin(() => deleteById_('Advances', data.id)),
      // العمال والرواتب
      saveWorker:         admin(() => saveWorker_(data)),
      deleteWorker:       admin(() => deleteWorker_(data)),
      saveWorkerTx:       addOrAdminEdit(() => { if (data.Type !== 'سلفة') requireAdmin_(user); return saveWorkerTx_(data, user); }),
      deleteWorkerTx:     admin(() => deleteById_('WorkerTx', data.id)),
      payPayroll:         admin(() => payPayroll_(data, user)),
      // العملاء والموردين
      saveParty:          () => saveParty_(data),
      deleteParty:        admin(() => deleteById_('Parties', data.id)),
      // النسخ الاحتياطي والإقفال
      exportAll:          admin(() => exportAll_()),
      requestCode:        admin(() => requestCode_(data, user)),
      closePeriod:        admin(() => closePeriod_(data, user)),
      restoreAll:         admin(() => restoreAll_(data, user)),
      // الإعدادات والمستخدمين
      saveSetting:        admin(() => saveSetting_(data.key, data.value)),
      addUser:            admin(() => addUser_(data)),
      deleteUser:         admin(() => deleteUser_(data, user)),
      changePassword:     () => changePassword_(data, user)
    };

    const fn = handlers[action];
    if (!fn) return json_({ success: false, error: 'إجراء غير معروف: ' + action });
    return json_(fn());
  } catch (err) {
    return json_({ success: false, error: String(err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

/* ====================== أدوات عامة ====================== */

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * الشيت المستخدم كقاعدة بيانات:
 * - لو السكريبت مربوط بشيت (Extensions -> Apps Script) يستخدم نفس الشيت.
 * - لو السكريبت مستقل (script.google.com) ينشئ شيت جديد مرة واحدة ويحفظ رقمه.
 */
let SS_CACHE_ = null;
function ss_() {
  if (SS_CACHE_) return SS_CACHE_;
  let ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { ss = null; }
  if (!ss) {
    const props = PropertiesService.getScriptProperties();
    const id = props.getProperty('SPREADSHEET_ID');
    if (id) {
      ss = SpreadsheetApp.openById(id);
    } else {
      ss = SpreadsheetApp.create('مخزن الخردة - قاعدة البيانات');
      props.setProperty('SPREADSHEET_ID', ss.getId());
    }
  }
  SS_CACHE_ = ss;
  return ss;
}

function sheet_(name) {
  return ss_().getSheetByName(name);
}

function headers_(name) {
  const sh = sheet_(name);
  return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
}

/** يحوّل نصوص التاريخ إلى تواريخ حقيقية في أعمدة التاريخ */
function cell_(h, v) {
  if (v === undefined || v === null) return '';
  if (DATE_COLS.indexOf(h) >= 0 && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) {
    const d = new Date(v);
    if (!isNaN(d)) return d;
  }
  return v;
}

function readSheet_(name) {
  const values = sheet_(name).getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0];
  const out = [];
  values.slice(1).forEach((row, i) => {
    if (row.every(v => v === '' || v === null)) return;
    const obj = { _row: i + 2 };
    headers.forEach((h, j) => {
      if (!h) return;
      let v = row[j];
      if (v instanceof Date) v = v.toISOString();
      obj[h] = v;
    });
    out.push(obj);
  });
  return out;
}

function appendObj_(name, obj) {
  const headers = headers_(name);
  sheet_(name).appendRow(headers.map(h => cell_(h, obj[h])));
}

function updateRow_(name, rowNum, obj) {
  const headers = headers_(name);
  const range = sheet_(name).getRange(rowNum, 1, 1, headers.length);
  const current = range.getValues()[0];
  range.setValues([headers.map((h, j) => obj[h] === undefined ? current[j] : cell_(h, obj[h]))]);
}

/** يستبدل كل صفوف البيانات في الجدول بالصفوف المعطاة (يبقي صف العناوين) */
function rewriteRows_(name, rows) {
  const sh = sheet_(name);
  const headers = headers_(name);
  const last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, headers.length).clearContent();
  if (rows.length) {
    sh.getRange(2, 1, rows.length, headers.length).setValues(rows.map(o => headers.map(h => cell_(h, o[h]))));
  }
}

function findById_(name, id, key) {
  key = key || 'ID';
  return readSheet_(name).find(r => String(r[key]) === String(id));
}

function deleteById_(name, id) {
  const row = findById_(name, id);
  if (!row) throw new Error('السجل غير موجود');
  sheet_(name).deleteRow(row._row);
  return { success: true };
}

function newId_(prefix) {
  return prefix + '-' + Utilities.formatDate(new Date(), 'GMT', 'yyMMddHHmmss') + '-' + Math.floor(Math.random() * 9000 + 1000);
}

function num_(v) {
  const n = Number(v);
  return isNaN(n) ? 0 : n;
}

function round_(n, d) {
  const p = Math.pow(10, d === undefined ? 3 : d);
  return Math.round(n * p) / p;
}

function clean_(v) {
  return String(v === undefined || v === null ? '' : v).trim();
}

function dateOf_(v) {
  if (!v) return new Date();
  const d = new Date(v);
  return isNaN(d) ? new Date() : d;
}

/** حقول التعديل: رقم السجل، المستخدم الأصلي، ومن عدّل */
function stamp_(obj, opts, prefix, user) {
  opts = opts || {};
  obj.ID = opts.id || newId_(prefix);
  obj.User = opts.user || user.username;
  if (opts.editedBy) { obj.Edited_By = opts.editedBy; obj.Edited_At = opts.editedAt || new Date(); }
  return obj;
}

/* ====================== التهيئة والترحيل ====================== */

function setup_() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('TOKEN_SECRET')) {
    props.setProperty('TOKEN_SECRET', Utilities.getUuid() + Utilities.getUuid());
  }
  const ss = ss_();
  const allExist = Object.keys(SHEETS).every(n => ss.getSheetByName(n));
  if (allExist && props.getProperty('SCHEMA_VERSION') === SCHEMA_VERSION) return;

  Object.keys(SHEETS).forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
      sh.getRange(1, 1, 1, SHEETS[name].length).setValues([SHEETS[name]]).setFontWeight('bold');
      sh.setFrozenRows(1);
      return;
    }
    const existing = sh.getLastColumn() > 0 ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0] : [];
    const missing = SHEETS[name].filter(h => existing.indexOf(h) < 0);
    if (missing.length) {
      sh.getRange(1, existing.length + 1, 1, missing.length).setValues([missing]).setFontWeight('bold');
    }
  });

  if (sheet_('Users').getLastRow() < 2) {
    appendObj_('Users', { Username: 'admin', Password_Hash: hash_('admin'), Role: 'admin', Created_At: new Date() });
  }

  if (!readSheet_('Cashboxes').find(c => c.Is_General === 'نعم')) {
    const opening = readSheet_('Settings').find(s => s.Key === 'Opening_Cash');
    appendObj_('Cashboxes', { ID: 'CB-GENERAL', Name: 'الخزنة العامة', Warehouse_ID: '', Is_General: 'نعم', Opening_Balance: opening ? num_(opening.Value) : 0, Notes: '', Created_At: new Date() });
  }

  if (sheet_('Warehouses').getLastRow() < 2) {
    appendObj_('Cashboxes', { ID: 'CB-MAIN', Name: 'خزنة المخزن الرئيسي', Warehouse_ID: 'WH-MAIN', Is_General: '', Opening_Balance: 0, Notes: '', Created_At: new Date() });
    appendObj_('Warehouses', { ID: 'WH-MAIN', Name: 'المخزن الرئيسي', Location: '', Cashbox_ID: 'CB-MAIN', Notes: '', Created_At: new Date() });
  }

  if (sheet_('Stock').getLastRow() < 2) {
    const mainWh = mainWarehouseId_();
    readSheet_('Materials').forEach(m => {
      if (num_(m.Stock) !== 0) appendObj_('Stock', { Material_ID: m.ID, Warehouse_ID: mainWh, Qty: num_(m.Stock) });
    });
  }

  props.setProperty('SCHEMA_VERSION', SCHEMA_VERSION);
}

function mainWarehouseId_() {
  const all = readSheet_('Warehouses');
  const main = all.find(w => w.ID === 'WH-MAIN') || all[0];
  return main ? main.ID : '';
}

function generalCashboxId_() {
  const g = readSheet_('Cashboxes').find(c => c.Is_General === 'نعم');
  return g ? g.ID : '';
}

/* ====================== المصادقة ====================== */

function hash_(text) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'scrap::' + text, Utilities.Charset.UTF_8);
  return bytes.map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}

function sign_(payload) {
  const secret = PropertiesService.getScriptProperties().getProperty('TOKEN_SECRET');
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload, secret));
}

function makeToken_(username, role) {
  const exp = Date.now() + TOKEN_DAYS * 24 * 3600 * 1000;
  const payload = Utilities.base64EncodeWebSafe(JSON.stringify({ u: username, r: role, e: exp }), Utilities.Charset.UTF_8);
  return payload + '.' + sign_(payload);
}

function verifyToken_(token) {
  if (!token || token.indexOf('.') < 0) return null;
  const parts = token.split('.');
  if (sign_(parts[0]) !== parts[1]) return null;
  let data;
  try {
    data = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString('UTF-8'));
  } catch (e) { return null; }
  if (!data.e || data.e < Date.now()) return null;
  const u = findById_('Users', data.u, 'Username');
  if (!u) return null;
  return { username: String(u.Username), role: u.Role };
}

function requireAdmin_(user) {
  if (user.role !== 'admin') throw new Error('هذه العملية متاحة للمدير فقط');
}

function login_(data) {
  const u = findById_('Users', clean_(data.username), 'Username');
  if (!u || u.Password_Hash !== hash_(clean_(data.password))) {
    return { success: false, error: 'اسم المستخدم أو كلمة المرور غير صحيحة' };
  }
  return { success: true, user: { username: String(u.Username), role: u.Role }, token: makeToken_(String(u.Username), u.Role) };
}

function addUser_(data) {
  const username = clean_(data.username);
  const password = clean_(data.password);
  if (!username || !password) throw new Error('أدخل اسم المستخدم وكلمة المرور');
  if (findById_('Users', username, 'Username')) throw new Error('اسم المستخدم موجود بالفعل');
  appendObj_('Users', { Username: username, Password_Hash: hash_(password), Role: data.role === 'admin' ? 'admin' : 'worker', Created_At: new Date() });
  return { success: true };
}

function deleteUser_(data, user) {
  if (clean_(data.username) === user.username) throw new Error('لا يمكنك حذف حسابك الحالي');
  const u = findById_('Users', data.username, 'Username');
  if (!u) throw new Error('المستخدم غير موجود');
  sheet_('Users').deleteRow(u._row);
  return { success: true };
}

function changePassword_(data, user) {
  const u = findById_('Users', user.username, 'Username');
  if (!u || u.Password_Hash !== hash_(clean_(data.oldPassword))) throw new Error('كلمة المرور الحالية غير صحيحة');
  if (clean_(data.newPassword).length < 4) throw new Error('كلمة المرور الجديدة قصيرة (4 أحرف على الأقل)');
  updateRow_('Users', u._row, { Password_Hash: hash_(clean_(data.newPassword)) });
  return { success: true };
}

/* ====================== جلب البيانات ====================== */

function strip_(rows) {
  return rows.map(r => { const o = Object.assign({}, r); delete o._row; return o; });
}

function getAllData_(user) {
  const result = { success: true };
  Object.keys(SHEETS).forEach(name => {
    if (name === 'Users') return;
    result[name] = strip_(readSheet_(name));
  });
  result.Users = readSheet_('Users').map(u => ({ Username: String(u.Username), Role: user.role === 'admin' ? u.Role : '' }));
  return result;
}

/* ====================== المخازن والخزائن ====================== */

function saveWarehouse_(data) {
  const name = clean_(data.Name);
  if (!name) throw new Error('أدخل اسم المخزن');
  const all = readSheet_('Warehouses');
  const existing = data.ID ? all.find(w => w.ID === data.ID) : null;
  if (all.some(w => clean_(w.Name) === name && (!existing || w.ID !== existing.ID))) throw new Error('يوجد مخزن بنفس الاسم');
  const obj = { Name: name, Location: clean_(data.Location), Notes: clean_(data.Notes) };
  if (existing) {
    updateRow_('Warehouses', existing._row, obj);
    return { success: true, id: existing.ID };
  }
  obj.ID = newId_('WH');
  obj.Created_At = new Date();
  if (data.createCashbox !== false) {
    const cbId = newId_('CB');
    appendObj_('Cashboxes', { ID: cbId, Name: 'خزنة ' + name, Warehouse_ID: obj.ID, Is_General: '', Opening_Balance: num_(data.Opening_Balance), Notes: '', Created_At: new Date() });
    obj.Cashbox_ID = cbId;
  }
  appendObj_('Warehouses', obj);
  return { success: true, id: obj.ID };
}

function deleteWarehouse_(data) {
  const id = String(data.id);
  if (readSheet_('Warehouses').length <= 1) throw new Error('لا يمكن حذف آخر مخزن');
  if (readSheet_('Stock').some(s => String(s.Warehouse_ID) === id && Math.abs(num_(s.Qty)) > 0.0001)) throw new Error('المخزن به أرصدة، انقلها أولاً');
  const used = readSheet_('Transactions').some(t => String(t.Warehouse_ID) === id) ||
               readSheet_('StockMoves').some(m => String(m.From_Warehouse) === id || String(m.To_Warehouse) === id) ||
               readSheet_('Workers').some(w => String(w.Warehouse_ID) === id);
  if (used) throw new Error('لا يمكن حذف مخزن له حركات أو عمال مسجلين');
  readSheet_('Cashboxes').filter(c => String(c.Warehouse_ID) === id).forEach(c => updateRow_('Cashboxes', c._row, { Warehouse_ID: '' }));
  return deleteById_('Warehouses', id);
}

function saveCashbox_(data) {
  const name = clean_(data.Name);
  if (!name) throw new Error('أدخل اسم الخزنة');
  const all = readSheet_('Cashboxes');
  const existing = data.ID ? all.find(c => c.ID === data.ID) : null;
  if (all.some(c => clean_(c.Name) === name && (!existing || c.ID !== existing.ID))) throw new Error('توجد خزنة بنفس الاسم');
  const obj = { Name: name, Warehouse_ID: clean_(data.Warehouse_ID), Opening_Balance: num_(data.Opening_Balance), Notes: clean_(data.Notes) };
  if (existing) {
    if (existing.Is_General === 'نعم') obj.Warehouse_ID = '';
    updateRow_('Cashboxes', existing._row, obj);
    return { success: true, id: existing.ID };
  }
  obj.ID = newId_('CB');
  obj.Is_General = '';
  obj.Created_At = new Date();
  appendObj_('Cashboxes', obj);
  return { success: true, id: obj.ID };
}

function deleteCashbox_(data) {
  const id = String(data.id);
  const cb = findById_('Cashboxes', id);
  if (!cb) throw new Error('الخزنة غير موجودة');
  if (cb.Is_General === 'نعم') throw new Error('لا يمكن حذف الخزنة العامة');
  const used = ['Transactions', 'Payments', 'Expenses', 'Advances', 'WorkerTx'].some(n => readSheet_(n).some(r => String(r.Cashbox_ID) === id)) ||
               readSheet_('CashTransfers').some(r => String(r.From_Cashbox) === id || String(r.To_Cashbox) === id);
  if (used) throw new Error('لا يمكن حذف خزنة لها حركات مسجلة');
  readSheet_('Warehouses').filter(w => String(w.Cashbox_ID) === id).forEach(w => updateRow_('Warehouses', w._row, { Cashbox_ID: '' }));
  sheet_('Cashboxes').deleteRow(cb._row);
  return { success: true };
}

function resolveWarehouse_(id) {
  id = clean_(id) || mainWarehouseId_();
  const wh = findById_('Warehouses', id);
  if (!wh) throw new Error('المخزن غير موجود');
  return wh;
}

/** مصدر/وجهة النقدية: خزنة أو سلفة محاسب */
function resolveMoney_(data, wh, allowAdvance) {
  const holder = allowAdvance ? clean_(data.Advance_Holder) : '';
  if (holder) return { Cashbox_ID: '', Advance_Holder: holder };
  const cbId = clean_(data.Cashbox_ID) || (wh && wh.Cashbox_ID) || generalCashboxId_();
  if (!findById_('Cashboxes', cbId)) throw new Error('الخزنة غير موجودة');
  return { Cashbox_ID: cbId, Advance_Holder: '' };
}

/* ====================== أرصدة المخزون ====================== */

function stockQty_(materialId, warehouseId) {
  const row = readSheet_('Stock').find(s => String(s.Material_ID) === String(materialId) && String(s.Warehouse_ID) === String(warehouseId));
  return row ? num_(row.Qty) : 0;
}

function adjustStock_(materialId, warehouseId, delta) {
  if (!delta) return;
  const row = readSheet_('Stock').find(s => String(s.Material_ID) === String(materialId) && String(s.Warehouse_ID) === String(warehouseId));
  if (row) updateRow_('Stock', row._row, { Qty: round_(num_(row.Qty) + delta) });
  else appendObj_('Stock', { Material_ID: materialId, Warehouse_ID: warehouseId, Qty: round_(delta) });
  const mat = findById_('Materials', materialId);
  if (mat) updateRow_('Materials', mat._row, { Stock: round_(num_(mat.Stock) + delta) });
}

/* ====================== الأصناف والعبوات ====================== */

function packages_(mat) {
  try {
    const list = JSON.parse(mat.Packages || '[]');
    return Array.isArray(list) ? list : [];
  } catch (e) { return []; }
}

/** معامل التحويل: كم وحدة أساسية في العبوة */
function packFactor_(mat, data) {
  const name = clean_(data.Pack_Name);
  if (!name) return 1;
  let f = num_(data.Pack_Factor);
  if (!(f > 0)) {
    const p = packages_(mat).find(x => clean_(x.Name) === name);
    f = p ? num_(p.Factor) : 0;
  }
  if (!(f > 0)) throw new Error('العبوة "' + name + '" غير معرّفة للصنف ' + mat.Name);
  return f;
}

function saveMaterial_(data) {
  const name = clean_(data.Name);
  if (!name) throw new Error('أدخل اسم الصنف');
  const existing = data.ID ? findById_('Materials', data.ID) : null;
  if (readSheet_('Materials').some(m => clean_(m.Name) === name && (!existing || m.ID !== existing.ID))) throw new Error('يوجد صنف بنفس الاسم');

  const packs = (Array.isArray(data.Packages) ? data.Packages : []).filter(p => clean_(p.Name)).map(p => {
    if (!(num_(p.Factor) > 0)) throw new Error('أدخل عدد الوحدات داخل العبوة "' + clean_(p.Name) + '"');
    return { Name: clean_(p.Name), Factor: num_(p.Factor), Sell_Price: num_(p.Sell_Price), Buy_Price: num_(p.Buy_Price) };
  });
  const names = packs.map(p => p.Name);
  if (names.some((n, i) => names.indexOf(n) !== i)) throw new Error('يوجد عبوتان بنفس الاسم');

  const obj = {
    Name: name,
    Unit: clean_(data.Unit) || 'كجم',
    Buy_Price: num_(data.Buy_Price),
    Sell_Price: num_(data.Sell_Price),
    Min_Stock: num_(data.Min_Stock),
    Notes: clean_(data.Notes),
    Category: clean_(data.Category),
    Packages: packs.length ? JSON.stringify(packs) : ''
  };
  if (existing) {
    updateRow_('Materials', existing._row, obj);
    return { success: true, id: existing.ID };
  }
  obj.ID = newId_('M');
  obj.Stock = 0;
  obj.Avg_Cost = num_(data.Buy_Price);
  obj.Created_At = new Date();
  appendObj_('Materials', obj);
  const opening = num_(data.Stock);
  if (opening) adjustStock_(obj.ID, resolveWarehouse_(data.Warehouse_ID).ID, opening);
  return { success: true, id: obj.ID };
}

function deleteMaterial_(data) {
  const id = String(data.id);
  if (readSheet_('Transactions').some(t => String(t.Material_ID) === id) || readSheet_('StockMoves').some(m => String(m.Material_ID) === id)) {
    throw new Error('لا يمكن حذف صنف له حركات مسجلة');
  }
  readSheet_('Stock').filter(s => String(s.Material_ID) === id).reverse().forEach(s => sheet_('Stock').deleteRow(s._row));
  return deleteById_('Materials', id);
}

/* ====================== التعديل مع التراجع عند الفشل ====================== */

/**
 * تعديل سجل له أثر على المخزون: يلغي أثر القديم، يطبّق الجديد بنفس الرقم،
 * ولو فشل الجديد (مثلاً الكمية غير متاحة) يرجّع القديم كما كان.
 */
function editWithRollback_(sheetName, data, user, removeFn, createFn, toInput) {
  const old = findById_(sheetName, data.ID);
  if (!old) throw new Error('السجل غير موجود (ربما تم إقفال فترته)');
  removeFn(old);
  try {
    return createFn(data, user, { id: old.ID, user: old.User, editedBy: user.username });
  } catch (e) {
    createFn(toInput(old), { username: old.User }, { id: old.ID, user: old.User, editedBy: old.Edited_By, editedAt: old.Edited_At });
    throw e;
  }
}

/* ====================== الحركات (شراء / بيع) ====================== */

function saveTransaction_(data, user) {
  if (data.ID) return editWithRollback_('Transactions', data, user, removeTransaction_, createTransaction_, txInput_);
  return createTransaction_(data, user, {});
}

function txInput_(t) {
  return {
    Type: t.Type, Party: t.Party, Material_ID: t.Material_ID, Warehouse_ID: t.Warehouse_ID,
    Gross: t.Gross, Tare: t.Tare, Qty: t.Qty, Pack_Name: t.Pack_Name, Pack_Factor: t.Pack_Factor, Pack_Qty: t.Pack_Qty,
    Unit_Price: t.Unit_Price, Paid: t.Paid, Date: t.Date, Notes: t.Notes, Cashbox_ID: t.Cashbox_ID, Advance_Holder: t.Advance_Holder
  };
}

function createTransaction_(data, user, opts) {
  const type = data.Type === 'بيع' ? 'بيع' : 'شراء';
  const mat = findById_('Materials', data.Material_ID);
  if (!mat) throw new Error('اختر الصنف');
  const wh = resolveWarehouse_(data.Warehouse_ID);
  const packName = clean_(data.Pack_Name);
  const factor = packFactor_(mat, data);

  const gross = packName ? 0 : num_(data.Gross);
  const tare = packName ? 0 : num_(data.Tare);
  const unitsQty = packName ? num_(data.Pack_Qty) : (gross > 0 ? gross - tare : num_(data.Qty));
  const qty = round_(unitsQty * factor);
  if (qty <= 0) throw new Error('الكمية / الوزن الصافي يجب أن يكون أكبر من صفر');

  const price = num_(data.Unit_Price);
  if (price < 0) throw new Error('السعر غير صالح');
  const total = round_(unitsQty * price, 2);
  const paid = data.Paid === '' || data.Paid === undefined || data.Paid === null ? total : round_(num_(data.Paid), 2);
  const money = resolveMoney_(data, wh, type === 'شراء');

  const totalStock = num_(mat.Stock);
  const avg = num_(mat.Avg_Cost) || num_(mat.Buy_Price);
  let costTotal;
  if (type === 'شراء') {
    const base = Math.max(totalStock, 0);
    updateRow_('Materials', mat._row, { Avg_Cost: round_((base * avg + total) / (base + qty), 4), Buy_Price: round_(price / factor, 4) });
    costTotal = total;
    adjustStock_(mat.ID, wh.ID, qty);
  } else {
    const available = stockQty_(mat.ID, wh.ID);
    if (qty > available + 0.0001) throw new Error('المتاح من ' + mat.Name + ' في ' + wh.Name + ' هو ' + available + ' ' + mat.Unit + ' فقط');
    costTotal = round_(qty * avg, 2);
    adjustStock_(mat.ID, wh.ID, -qty);
  }

  const party = clean_(data.Party) || (type === 'شراء' ? 'مورد نقدي' : 'عميل نقدي');
  ensureParty_(party, type === 'شراء' ? 'مورد' : 'عميل');

  const obj = stamp_({
    Date: dateOf_(data.Date),
    Type: type,
    Party: party,
    Material_ID: mat.ID,
    Material_Name: mat.Name,
    Gross: gross || '',
    Tare: gross ? tare : '',
    Qty: qty,
    Unit_Price: price,
    Total: total,
    Paid: paid,
    Cost_Total: costTotal,
    Notes: clean_(data.Notes),
    Warehouse_ID: wh.ID,
    Cashbox_ID: money.Cashbox_ID,
    Advance_Holder: money.Advance_Holder,
    Pack_Name: packName,
    Pack_Factor: packName ? factor : '',
    Pack_Qty: packName ? unitsQty : ''
  }, opts, type === 'شراء' ? 'P' : 'S', user);
  appendObj_('Transactions', obj);
  return { success: true, id: obj.ID };
}

function removeTransaction_(t) {
  const whId = clean_(t.Warehouse_ID) || mainWarehouseId_();
  const mat = findById_('Materials', t.Material_ID);
  const qty = num_(t.Qty);
  if (mat) {
    if (t.Type === 'شراء') {
      const stock = num_(mat.Stock);
      const remaining = stock - qty;
      if (remaining > 0) {
        const value = stock * num_(mat.Avg_Cost) - num_(t.Total);
        updateRow_('Materials', mat._row, { Avg_Cost: round_(Math.max(value, 0) / remaining, 4) });
      }
      adjustStock_(mat.ID, whId, -qty);
    } else {
      adjustStock_(mat.ID, whId, qty);
    }
  }
  sheet_('Transactions').deleteRow(findById_('Transactions', t.ID)._row);
}

function deleteTransaction_(data) {
  const t = findById_('Transactions', data.id);
  if (!t) throw new Error('الحركة غير موجودة');
  removeTransaction_(t);
  return { success: true };
}

/* ====================== حركات المخزون: نقل / هالك / جرد ====================== */

function saveStockMove_(data, user) {
  if (data.ID) return editWithRollback_('StockMoves', data, user, removeStockMove_, createStockMove_, moveInput_);
  return createStockMove_(data, user, {});
}

function moveInput_(m) {
  const f = clean_(m.Pack_Name) ? (num_(m.Pack_Factor) || 1) : 1;
  return {
    Type: m.Type, Material_ID: m.Material_ID, From_Warehouse: m.From_Warehouse, To_Warehouse: m.To_Warehouse,
    Pack_Name: m.Type === 'جرد' ? '' : m.Pack_Name, Pack_Factor: m.Pack_Factor,
    Qty_Sent: num_(m.Qty_Sent) / f, Qty_Received: m.Type === 'جرد' ? '' : num_(m.Qty_Received) / f,
    Waste_Qty: num_(m.Waste_Qty) / f, Actual_Qty: m.Type === 'جرد' ? m.Qty_Received : '',
    Date: m.Date, Notes: m.Notes
  };
}

function createStockMove_(data, user, opts) {
  const type = ['نقل', 'هالك', 'جرد'].indexOf(data.Type) >= 0 ? data.Type : '';
  if (!type) throw new Error('نوع الحركة غير صالح');
  const mat = findById_('Materials', data.Material_ID);
  if (!mat) throw new Error('اختر الصنف');
  const avg = num_(mat.Avg_Cost) || num_(mat.Buy_Price);
  const from = resolveWarehouse_(data.From_Warehouse);
  const available = stockQty_(mat.ID, from.ID);
  const packName = type === 'جرد' ? '' : clean_(data.Pack_Name);
  const factor = packName ? packFactor_(mat, data) : 1;

  const obj = {
    Date: dateOf_(data.Date),
    Type: type,
    Material_ID: mat.ID,
    Material_Name: mat.Name,
    From_Warehouse: from.ID,
    To_Warehouse: '',
    Qty_Sent: '',
    Qty_Received: '',
    Waste_Qty: 0,
    Cost_Value: 0,
    Notes: clean_(data.Notes),
    Pack_Name: packName,
    Pack_Factor: packName ? factor : ''
  };

  if (type === 'نقل') {
    const to = resolveWarehouse_(data.To_Warehouse);
    if (to.ID === from.ID) throw new Error('اختر مخزنين مختلفين');
    const sent = round_(num_(data.Qty_Sent) * factor);
    if (sent <= 0) throw new Error('أدخل الكمية المرسلة');
    const received = data.Qty_Received === '' || data.Qty_Received === undefined || data.Qty_Received === null ? sent : round_(num_(data.Qty_Received) * factor);
    if (received < 0 || received > sent + 0.0001) throw new Error('الكمية المستلمة يجب أن تكون بين صفر والكمية المرسلة');
    if (sent > available + 0.0001) throw new Error('المتاح من ' + mat.Name + ' في ' + from.Name + ' هو ' + available + ' فقط');
    adjustStock_(mat.ID, from.ID, -sent);
    adjustStock_(mat.ID, to.ID, received);
    obj.To_Warehouse = to.ID;
    obj.Qty_Sent = sent;
    obj.Qty_Received = received;
    obj.Waste_Qty = round_(sent - received);
  } else if (type === 'هالك') {
    const qty = round_(num_(data.Waste_Qty) * factor);
    if (qty <= 0) throw new Error('أدخل كمية الهالك');
    if (qty > available + 0.0001) throw new Error('المتاح من ' + mat.Name + ' في ' + from.Name + ' هو ' + available + ' فقط');
    adjustStock_(mat.ID, from.ID, -qty);
    obj.Waste_Qty = qty;
  } else {
    if (data.Actual_Qty === '' || data.Actual_Qty === undefined || data.Actual_Qty === null) throw new Error('أدخل الرصيد الفعلي');
    const actual = round_(num_(data.Actual_Qty));
    if (actual < 0) throw new Error('الرصيد الفعلي لا يكون سالباً');
    const diff = round_(available - actual);
    if (Math.abs(diff) < 0.0001) throw new Error('الرصيد الفعلي مطابق للرصيد الدفتري');
    adjustStock_(mat.ID, from.ID, -diff);
    obj.Qty_Sent = available;
    obj.Qty_Received = actual;
    obj.Waste_Qty = diff;
  }
  obj.Cost_Value = round_(num_(obj.Waste_Qty) * avg, 2);
  stamp_(obj, opts, type === 'نقل' ? 'TR' : type === 'هالك' ? 'WS' : 'AD', user);
  appendObj_('StockMoves', obj);
  return { success: true, id: obj.ID };
}

function removeStockMove_(m) {
  if (m.Type === 'نقل') {
    adjustStock_(m.Material_ID, m.From_Warehouse, num_(m.Qty_Sent));
    adjustStock_(m.Material_ID, m.To_Warehouse, -num_(m.Qty_Received));
  } else {
    adjustStock_(m.Material_ID, m.From_Warehouse, num_(m.Waste_Qty));
  }
  sheet_('StockMoves').deleteRow(findById_('StockMoves', m.ID)._row);
}

function deleteStockMove_(data) {
  const m = findById_('StockMoves', data.id);
  if (!m) throw new Error('الحركة غير موجودة');
  removeStockMove_(m);
  return { success: true };
}

/* ====================== حفظ / تعديل سجل بسيط (بدون أثر على المخزون) ====================== */

function upsert_(sheetName, data, obj, prefix, user) {
  if (data.ID) {
    const old = findById_(sheetName, data.ID);
    if (!old) throw new Error('السجل غير موجود (ربما تم إقفال فترته)');
    obj.Edited_By = user.username;
    obj.Edited_At = new Date();
    updateRow_(sheetName, old._row, obj);
    return { success: true, id: old.ID };
  }
  obj.ID = newId_(prefix);
  obj.User = user.username;
  appendObj_(sheetName, obj);
  return { success: true, id: obj.ID };
}

/* ====================== النقدية: سندات / مصروفات / تحويلات / سلف ====================== */

function savePayment_(data, user) {
  const party = clean_(data.Party);
  const amount = round_(num_(data.Amount), 2);
  if (!party) throw new Error('اختر الطرف');
  if (amount <= 0) throw new Error('أدخل المبلغ');
  const type = data.Type === 'صرف' ? 'صرف' : 'قبض';
  const money = resolveMoney_(data, null, type === 'صرف');
  ensureParty_(party, type === 'صرف' ? 'مورد' : 'عميل');
  return upsert_('Payments', data, { Date: dateOf_(data.Date), Party: party, Type: type, Amount: amount, Notes: clean_(data.Notes), Cashbox_ID: money.Cashbox_ID, Advance_Holder: money.Advance_Holder }, 'PAY', user);
}

function saveExpense_(data, user) {
  const desc = clean_(data.Description);
  const category = clean_(data.Category);
  const amount = round_(num_(data.Amount), 2);
  if (!desc && !category) throw new Error('أدخل التصنيف أو البيان');
  if (amount <= 0) throw new Error('أدخل المبلغ');
  const money = resolveMoney_(data, null, true);
  let whId = clean_(data.Warehouse_ID);
  if (!whId && money.Cashbox_ID) {
    const cb = findById_('Cashboxes', money.Cashbox_ID);
    whId = cb ? clean_(cb.Warehouse_ID) : '';
  }
  return upsert_('Expenses', data, { Date: dateOf_(data.Date), Category: category, Description: desc || category, Amount: amount, Notes: clean_(data.Notes), Cashbox_ID: money.Cashbox_ID, Advance_Holder: money.Advance_Holder, Warehouse_ID: whId }, 'EXP', user);
}

function saveCashTransfer_(data, user) {
  const from = clean_(data.From_Cashbox), to = clean_(data.To_Cashbox);
  const amount = round_(num_(data.Amount), 2);
  if (!from || !to || from === to) throw new Error('اختر خزنتين مختلفتين');
  if (!findById_('Cashboxes', from) || !findById_('Cashboxes', to)) throw new Error('الخزنة غير موجودة');
  if (amount <= 0) throw new Error('أدخل المبلغ');
  return upsert_('CashTransfers', data, { Date: dateOf_(data.Date), From_Cashbox: from, To_Cashbox: to, Amount: amount, Notes: clean_(data.Notes) }, 'CT', user);
}

/** السلفة (العهدة): صرف = تخرج من الخزنة وتصبح التزاماً على المحاسب ، رد = يرجعها للخزنة */
function saveAdvance_(data, user) {
  const holder = clean_(data.Holder);
  const amount = round_(num_(data.Amount), 2);
  if (!holder) throw new Error('أدخل اسم المحاسب / المستلم');
  if (amount <= 0) throw new Error('أدخل المبلغ');
  const type = data.Type === 'رد' ? 'رد' : 'صرف';
  const cbId = clean_(data.Cashbox_ID) || generalCashboxId_();
  if (!findById_('Cashboxes', cbId)) throw new Error('الخزنة غير موجودة');
  return upsert_('Advances', data, { Date: dateOf_(data.Date), Holder: holder, Type: type, Cashbox_ID: cbId, Amount: amount, Notes: clean_(data.Notes) }, 'ADV', user);
}

/* ====================== العمال والرواتب ====================== */

function saveWorker_(data) {
  const name = clean_(data.Name);
  if (!name) throw new Error('أدخل اسم العامل');
  const all = readSheet_('Workers');
  const existing = data.ID ? all.find(w => w.ID === data.ID) : null;
  if (all.some(w => clean_(w.Name) === name && (!existing || w.ID !== existing.ID))) throw new Error('يوجد عامل بنفس الاسم');
  const obj = {
    Name: name, Job: clean_(data.Job), Warehouse_ID: clean_(data.Warehouse_ID), Phone: clean_(data.Phone),
    Pay_Type: data.Pay_Type === 'يومي' ? 'يومي' : 'شهري', Rate: num_(data.Rate),
    Active: data.Active === false || data.Active === 'لا' ? 'لا' : 'نعم', Notes: clean_(data.Notes)
  };
  if (existing) {
    updateRow_('Workers', existing._row, obj);
    return { success: true, id: existing.ID };
  }
  obj.ID = newId_('W');
  obj.Opening_Balance = num_(data.Opening_Balance);
  obj.Created_At = new Date();
  appendObj_('Workers', obj);
  return { success: true, id: obj.ID };
}

function deleteWorker_(data) {
  if (readSheet_('WorkerTx').some(t => String(t.Worker_ID) === String(data.id))) throw new Error('لا يمكن حذف عامل له حركات، يمكنك إيقافه بدلاً من ذلك');
  return deleteById_('Workers', data.id);
}

/** سلفة (نقدية للعامل) / حافز / خصم / راتب */
function saveWorkerTx_(data, user) {
  const worker = findById_('Workers', data.Worker_ID);
  if (!worker) throw new Error('اختر العامل');
  const type = ['سلفة', 'حافز', 'خصم', 'راتب'].indexOf(data.Type) >= 0 ? data.Type : '';
  if (!type) throw new Error('نوع الحركة غير صالح');
  const obj = {
    Date: dateOf_(data.Date), Worker_ID: worker.ID, Type: type, Period: clean_(data.Period),
    Days: '', Gross: '', Amount: round_(num_(data.Amount), 2), Cashbox_ID: '', Advance_Holder: '',
    Warehouse_ID: clean_(worker.Warehouse_ID), Notes: clean_(data.Notes)
  };
  if (type === 'راتب') {
    obj.Days = worker.Pay_Type === 'يومي' ? num_(data.Days) : '';
    obj.Gross = round_(num_(data.Gross), 2);
    if (obj.Gross < 0 || obj.Amount < 0) throw new Error('المبالغ غير صالحة');
    if (!obj.Period) throw new Error('حدد شهر الراتب');
  } else if (obj.Amount <= 0) {
    throw new Error('أدخل المبلغ');
  }
  if (type === 'سلفة' || type === 'راتب') {
    const money = resolveMoney_(data, null, true);
    obj.Cashbox_ID = money.Cashbox_ID;
    obj.Advance_Holder = money.Advance_Holder;
  }
  return upsert_('WorkerTx', data, obj, 'WT', user);
}

/** صرف رواتب عدة عمال مرة واحدة */
function payPayroll_(data, user) {
  const items = Array.isArray(data.items) ? data.items : [];
  if (!items.length) throw new Error('لا يوجد عمال محددين');
  const period = clean_(data.Period);
  if (!period) throw new Error('حدد شهر الرواتب');
  const workers = readSheet_('Workers');
  const money = resolveMoney_(data, null, true);
  const date = dateOf_(data.Date);
  items.forEach(it => {
    const w = workers.find(x => String(x.ID) === String(it.Worker_ID));
    if (!w) throw new Error('عامل غير موجود');
    if (num_(it.Gross) < 0 || num_(it.Amount) < 0) throw new Error('مبالغ غير صالحة للعامل ' + w.Name);
  });
  items.forEach(it => {
    const w = workers.find(x => String(x.ID) === String(it.Worker_ID));
    appendObj_('WorkerTx', {
      ID: newId_('WT'), Date: date, Worker_ID: w.ID, Type: 'راتب', Period: period,
      Days: w.Pay_Type === 'يومي' ? num_(it.Days) : '', Gross: round_(num_(it.Gross), 2), Amount: round_(num_(it.Amount), 2),
      Cashbox_ID: money.Cashbox_ID, Advance_Holder: money.Advance_Holder, Warehouse_ID: clean_(w.Warehouse_ID),
      Notes: clean_(it.Notes || data.Notes), User: user.username
    });
  });
  return { success: true, count: items.length };
}

/* ====================== العملاء والموردين ====================== */

function ensureParty_(name, kind) {
  if (name === 'مورد نقدي' || name === 'عميل نقدي') return;
  if (!readSheet_('Parties').some(p => clean_(p.Name) === name)) {
    appendObj_('Parties', { ID: newId_('C'), Name: name, Phone: '', Kind: kind, Notes: '', Created_At: new Date() });
  }
}

function saveParty_(data) {
  const name = clean_(data.Name);
  if (!name) throw new Error('أدخل الاسم');
  const all = readSheet_('Parties');
  const existing = data.ID ? all.find(p => p.ID === data.ID) : null;
  if (all.some(p => clean_(p.Name) === name && (!existing || p.ID !== existing.ID))) throw new Error('الاسم موجود بالفعل');
  const obj = { Name: name, Phone: clean_(data.Phone), Kind: clean_(data.Kind) || 'عميل', Notes: clean_(data.Notes) };
  if (existing) {
    if (clean_(existing.Name) !== name) renameColumnValue_(['Transactions', 'Payments'], 'Party', clean_(existing.Name), name);
    updateRow_('Parties', existing._row, obj);
    return { success: true };
  }
  obj.ID = newId_('C');
  obj.Created_At = new Date();
  appendObj_('Parties', obj);
  return { success: true };
}

function renameColumnValue_(sheetNames, column, oldVal, newVal) {
  sheetNames.forEach(name => {
    const sh = sheet_(name);
    const col = headers_(name).indexOf(column) + 1;
    const last = sh.getLastRow();
    if (col < 1 || last < 2) return;
    const range = sh.getRange(2, col, last - 1, 1);
    range.setValues(range.getValues().map(r => [clean_(r[0]) === oldVal ? newVal : r[0]]));
  });
}

/* ====================== النسخ الاحتياطي ====================== */

function exportAll_() {
  const sheets = {};
  Object.keys(SHEETS).forEach(name => {
    const values = sheet_(name).getDataRange().getValues();
    const headers = values[0] || SHEETS[name];
    const rows = values.slice(1)
      .filter(r => !r.every(v => v === '' || v === null))
      .map(r => r.map(v => v instanceof Date ? v.toISOString() : v));
    sheets[name] = { headers: headers, rows: rows };
  });
  return { success: true, backup: { app: 'scrap-warehouse', schema: SCHEMA_VERSION, exported_at: new Date().toISOString(), sheets: sheets } };
}

/** رقم تأكيد متغير يظهر للمدير فقط، صالح 5 دقائق ولمرة واحدة */
function requestCode_(data, user) {
  const purpose = data.purpose === 'restore' ? 'restore' : 'close';
  const code = String(Math.floor(100000 + Math.random() * 900000));
  PropertiesService.getScriptProperties().setProperty('CONFIRM_CODE', JSON.stringify({ code: code, purpose: purpose, user: user.username, exp: Date.now() + 5 * 60 * 1000, tries: 0 }));
  return { success: true, code: code };
}

function checkCode_(purpose, code, user) {
  const props = PropertiesService.getScriptProperties();
  const raw = props.getProperty('CONFIRM_CODE');
  if (!raw) throw new Error('اطلب رقم تأكيد جديد');
  const c = JSON.parse(raw);
  if (c.purpose !== purpose || c.user !== user.username || Date.now() > c.exp) {
    props.deleteProperty('CONFIRM_CODE');
    throw new Error('رقم التأكيد منتهي، اطلب رقماً جديداً');
  }
  if (clean_(code) !== c.code) {
    c.tries = (c.tries || 0) + 1;
    if (c.tries >= 3) { props.deleteProperty('CONFIRM_CODE'); throw new Error('رقم التأكيد خطأ 3 مرات، اطلب رقماً جديداً'); }
    props.setProperty('CONFIRM_CODE', JSON.stringify(c));
    throw new Error('رقم التأكيد غير صحيح');
  }
  props.deleteProperty('CONFIRM_CODE');
}

/** استرجاع نسخة احتياطية: يستبدل محتوى كل الجداول بمحتوى النسخة */
function restoreAll_(data, user) {
  checkCode_('restore', data.code, user);
  const backup = data.backup;
  if (!backup || backup.app !== 'scrap-warehouse' || !backup.sheets) throw new Error('ملف النسخة غير صالح');
  if (!backup.sheets.Users || !(backup.sheets.Users.rows || []).length) throw new Error('النسخة لا تحتوي على مستخدمين');
  const ss = ss_();
  Object.keys(SHEETS).forEach(name => {
    const part = backup.sheets[name];
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    sh.clearContents();
    const headers = part && part.headers && part.headers.length ? part.headers : SHEETS[name];
    const rows = part && Array.isArray(part.rows) ? part.rows : [];
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    if (rows.length) {
      sh.getRange(2, 1, rows.length, headers.length).setValues(rows.map(r => headers.map((h, j) => cell_(h, r[j]))));
    }
  });
  PropertiesService.getScriptProperties().deleteProperty('SCHEMA_VERSION');
  setup_();
  return { success: true, exported_at: backup.exported_at };
}

/* ====================== إقفال الفترة ====================== */

/**
 * يمسح كل العمليات حتى تاريخ الإقفال، ويحوّل أثرها إلى أرصدة افتتاحية:
 * الخزائن، العملاء والموردين، عُهد المحاسبين، أرصدة العمال. المخزون لا يتغير.
 * ويحفظ ملخص الفترة (عدد وإجمالي كل نوع عمليات) في جدول Periods.
 */
function closePeriod_(data, user) {
  checkCode_('close', data.code, user);
  const cutoff = new Date(data.cutoff);
  if (isNaN(cutoff)) throw new Error('تاريخ الإقفال غير صالح');
  const isOld = r => { const d = r.Date ? new Date(r.Date) : null; return !d || isNaN(d) || d <= cutoff; };

  const all = {};
  PERIOD_SHEETS.forEach(n => { all[n] = readSheet_(n); });
  const old = {};
  PERIOD_SHEETS.forEach(n => { old[n] = all[n].filter(isOld); });
  const total = PERIOD_SHEETS.reduce((s, n) => s + old[n].length, 0);
  if (!total) throw new Error('لا توجد عمليات حتى هذا التاريخ');

  const general = generalCashboxId_();
  const cbOf = r => clean_(r.Advance_Holder) ? '' : (clean_(r.Cashbox_ID) || general);
  const cbD = {}, partyD = {}, holderD = {}, workerD = {};
  const add = (m, k, v) => { k = clean_(k); if (!k || !v) return; m[k] = (m[k] || 0) + v; };
  const out = (r, amount) => { if (clean_(r.Advance_Holder)) add(holderD, r.Advance_Holder, -amount); else add(cbD, cbOf(r), -amount); };

  const materials = {};
  readSheet_('Materials').forEach(m => { materials[m.ID] = m; });
  const matRow = (id, name) => {
    const key = (materials[id] && materials[id].Name) || name || id;
    return S.byMaterial[key] || (S.byMaterial[key] = { buyQty: 0, buyValue: 0, sellQty: 0, sellValue: 0, wasteQty: 0, unit: materials[id] ? materials[id].Unit : '' });
  };
  let firstDate = null;
  const seen = d => { const x = new Date(d); if (!isNaN(x) && (!firstDate || x < firstDate)) firstDate = x; };

  const S = {
    sales: { count: 0, total: 0, paid: 0, cost: 0, profit: 0 },
    purchases: { count: 0, total: 0, paid: 0 },
    payments: { receiptsCount: 0, receipts: 0, paymentsCount: 0, payments: 0 },
    expenses: { count: 0, total: 0, byCategory: {} },
    salaries: { count: 0, cost: 0, paid: 0, loans: 0 },
    waste: { count: 0, value: 0 },
    transfers: { count: 0, total: 0 },
    advances: { issued: 0, returned: 0 },
    byMaterial: {},
    records: {}
  };
  PERIOD_SHEETS.forEach(n => { S.records[n] = old[n].length; });

  old.Transactions.forEach(t => {
    seen(t.Date);
    const paid = num_(t.Paid), tot = num_(t.Total), due = tot - paid;
    const mr = matRow(t.Material_ID, t.Material_Name);
    if (t.Type === 'بيع') {
      add(cbD, cbOf(t), paid);
      add(partyD, t.Party, due);
      S.sales.count++; S.sales.total += tot; S.sales.paid += paid; S.sales.cost += num_(t.Cost_Total);
      mr.sellQty += num_(t.Qty); mr.sellValue += tot;
    } else {
      out(t, paid);
      add(partyD, t.Party, -due);
      S.purchases.count++; S.purchases.total += tot; S.purchases.paid += paid;
      mr.buyQty += num_(t.Qty); mr.buyValue += tot;
    }
  });
  old.Payments.forEach(p => {
    seen(p.Date);
    const a = num_(p.Amount);
    if (p.Type === 'قبض') { add(cbD, cbOf(p), a); add(partyD, p.Party, -a); S.payments.receiptsCount++; S.payments.receipts += a; }
    else { out(p, a); add(partyD, p.Party, a); S.payments.paymentsCount++; S.payments.payments += a; }
  });
  old.Expenses.forEach(e => {
    seen(e.Date);
    const a = num_(e.Amount);
    out(e, a);
    const cat = clean_(e.Category) || 'غير مصنف';
    S.expenses.count++; S.expenses.total += a;
    S.expenses.byCategory[cat] = (S.expenses.byCategory[cat] || 0) + a;
  });
  old.Advances.forEach(a => {
    seen(a.Date);
    const amt = num_(a.Amount);
    const cb = clean_(a.Cashbox_ID) || general;
    if (a.Type === 'صرف') { add(cbD, cb, -amt); add(holderD, a.Holder, amt); S.advances.issued += amt; }
    else if (a.Type === 'رد') { add(cbD, cb, amt); add(holderD, a.Holder, -amt); S.advances.returned += amt; }
    else add(holderD, a.Holder, amt); // رصيد افتتاحي
  });
  old.CashTransfers.forEach(t => {
    seen(t.Date);
    const a = num_(t.Amount);
    add(cbD, t.From_Cashbox, -a); add(cbD, t.To_Cashbox, a);
    S.transfers.count++; S.transfers.total += a;
  });
  old.WorkerTx.forEach(w => {
    seen(w.Date);
    const a = num_(w.Amount);
    if (w.Type === 'سلفة') { out(w, a); add(workerD, w.Worker_ID, -a); S.salaries.loans += a; }
    else if (w.Type === 'حافز') { add(workerD, w.Worker_ID, a); S.salaries.cost += a; }
    else if (w.Type === 'خصم') { add(workerD, w.Worker_ID, -a); S.salaries.cost -= a; }
    else if (w.Type === 'راتب') { out(w, a); add(workerD, w.Worker_ID, num_(w.Gross) - a); S.salaries.cost += num_(w.Gross); S.salaries.paid += a; S.salaries.count++; }
  });
  old.StockMoves.forEach(m => {
    seen(m.Date);
    S.waste.value += num_(m.Cost_Value);
    if (num_(m.Waste_Qty)) { S.waste.count++; matRow(m.Material_ID, m.Material_Name).wasteQty += num_(m.Waste_Qty); }
  });
  S.sales.profit = S.sales.total - S.sales.cost;
  S.netProfit = S.sales.profit - S.expenses.total - S.salaries.cost - S.waste.value;

  // تحويل الأثر إلى أرصدة افتتاحية
  const balances = { cashboxes: {}, parties: {}, holders: {}, workers: {} };
  readSheet_('Cashboxes').forEach(c => {
    if (cbD[c.ID]) updateRow_('Cashboxes', c._row, { Opening_Balance: round_(num_(c.Opening_Balance) + cbD[c.ID], 2) });
    balances.cashboxes[c.Name] = round_(num_(c.Opening_Balance) + (cbD[c.ID] || 0), 2);
  });
  const parties = readSheet_('Parties');
  Object.keys(partyD).forEach(name => {
    const d = round_(partyD[name], 2);
    if (!d) return;
    const p = parties.find(x => clean_(x.Name) === name);
    if (p) updateRow_('Parties', p._row, { Opening_Balance: round_(num_(p.Opening_Balance) + d, 2) });
    else appendObj_('Parties', { ID: newId_('C'), Name: name, Phone: '', Kind: d > 0 ? 'عميل' : 'مورد', Notes: '', Created_At: new Date(), Opening_Balance: d });
    balances.parties[name] = d;
  });
  readSheet_('Workers').forEach(w => {
    if (workerD[w.ID]) updateRow_('Workers', w._row, { Opening_Balance: round_(num_(w.Opening_Balance) + workerD[w.ID], 2) });
  });

  // مسح العمليات القديمة
  PERIOD_SHEETS.forEach(n => {
    if (old[n].length) rewriteRows_(n, all[n].filter(r => !isOld(r)));
  });
  // رصيد افتتاحي للعُهد
  Object.keys(holderD).forEach(h => {
    const d = round_(holderD[h], 2);
    if (!d) return;
    appendObj_('Advances', { ID: newId_('ADV'), Date: cutoff, Holder: h, Type: 'افتتاحي', Cashbox_ID: '', Amount: d, Notes: 'رصيد مُرحّل من إقفال ' + Utilities.formatDate(cutoff, 'GMT', 'yyyy-MM-dd'), User: user.username });
    balances.holders[h] = d;
  });

  S.from = firstDate ? firstDate.toISOString() : '';
  S.cutoff = cutoff.toISOString();
  S.backupHash = clean_(data.backupHash);
  S.balances = balances;
  const roundAll = o => { Object.keys(o).forEach(k => { if (typeof o[k] === 'number') o[k] = round_(o[k], 2); else if (o[k] && typeof o[k] === 'object') roundAll(o[k]); }); };
  roundAll(S);
  const id = newId_('PER');
  appendObj_('Periods', { ID: id, Closed_At: new Date(), Cutoff: cutoff, Summary: JSON.stringify(S), User: user.username });
  return { success: true, id: id, summary: S };
}

/* ====================== الإعدادات ====================== */

function saveSetting_(key, value) {
  key = clean_(key);
  if (!key) throw new Error('مفتاح غير صالح');
  const row = findById_('Settings', key, 'Key');
  if (row) updateRow_('Settings', row._row, { Value: value });
  else appendObj_('Settings', { Key: key, Value: value });
  return { success: true };
}
