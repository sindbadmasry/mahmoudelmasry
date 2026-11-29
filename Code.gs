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

const SCHEMA_VERSION = '2';

const SHEETS = {
  Warehouses:    ['ID', 'Name', 'Location', 'Cashbox_ID', 'Notes', 'Created_At'],
  Cashboxes:     ['ID', 'Name', 'Warehouse_ID', 'Is_General', 'Opening_Balance', 'Notes', 'Created_At'],
  Materials:     ['ID', 'Name', 'Unit', 'Buy_Price', 'Sell_Price', 'Stock', 'Avg_Cost', 'Min_Stock', 'Notes', 'Created_At'],
  Stock:         ['Material_ID', 'Warehouse_ID', 'Qty'],
  Transactions:  ['ID', 'Date', 'Type', 'Party', 'Material_ID', 'Material_Name', 'Gross', 'Tare', 'Qty', 'Unit_Price', 'Total', 'Paid', 'Cost_Total', 'Notes', 'User', 'Warehouse_ID', 'Cashbox_ID', 'Advance_Holder'],
  StockMoves:    ['ID', 'Date', 'Type', 'Material_ID', 'Material_Name', 'From_Warehouse', 'To_Warehouse', 'Qty_Sent', 'Qty_Received', 'Waste_Qty', 'Cost_Value', 'Notes', 'User'],
  Payments:      ['ID', 'Date', 'Party', 'Type', 'Amount', 'Notes', 'User', 'Cashbox_ID', 'Advance_Holder'],
  Expenses:      ['ID', 'Date', 'Description', 'Amount', 'Notes', 'User', 'Cashbox_ID', 'Advance_Holder', 'Warehouse_ID'],
  Advances:      ['ID', 'Date', 'Holder', 'Type', 'Cashbox_ID', 'Amount', 'Notes', 'User'],
  CashTransfers: ['ID', 'Date', 'From_Cashbox', 'To_Cashbox', 'Amount', 'Notes', 'User'],
  Parties:       ['ID', 'Name', 'Phone', 'Kind', 'Notes', 'Created_At'],
  Users:         ['Username', 'Password_Hash', 'Role', 'Created_At'],
  Settings:      ['Key', 'Value']
};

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

/** حذف الورقة الافتراضية الفارغة (Sheet1 / ورقة1) بعد إنشاء الجداول */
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
    lock.waitLock(20000);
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
    const handlers = {
      getAllData:         () => getAllData_(user),
      // الأصناف
      saveMaterial:       admin(() => saveMaterial_(data)),
      deleteMaterial:     admin(() => deleteMaterial_(data)),
      // المخازن والخزائن
      saveWarehouse:      admin(() => saveWarehouse_(data)),
      deleteWarehouse:    admin(() => deleteWarehouse_(data)),
      saveCashbox:        admin(() => saveCashbox_(data)),
      deleteCashbox:      admin(() => deleteCashbox_(data)),
      // حركات البيع والشراء
      saveTransaction:    () => saveTransaction_(data, user),
      deleteTransaction:  admin(() => deleteTransaction_(data)),
      // حركات المخزون: نقل / هالك / جرد
      saveStockMove:      () => (data.Type === 'جرد' && requireAdmin_(user), saveStockMove_(data, user)),
      deleteStockMove:    admin(() => deleteStockMove_(data)),
      // النقدية
      savePayment:        () => savePayment_(data, user),
      deletePayment:      admin(() => deleteById_('Payments', data.id)),
      saveExpense:        () => saveExpense_(data, user),
      deleteExpense:      admin(() => deleteById_('Expenses', data.id)),
      saveCashTransfer:   () => saveCashTransfer_(data, user),
      deleteCashTransfer: admin(() => deleteById_('CashTransfers', data.id)),
      saveAdvance:        () => (data.Type === 'صرف' && requireAdmin_(user), saveAdvance_(data, user)),
      deleteAdvance:      admin(() => deleteById_('Advances', data.id)),
      // العملاء والموردين
      saveParty:          () => saveParty_(data),
      deleteParty:        admin(() => deleteById_('Parties', data.id)),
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

function readSheet_(name) {
  const values = sheet_(name).getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0];
  return values.slice(1).map((row, i) => {
    const obj = { _row: i + 2 };
    headers.forEach((h, j) => {
      if (!h) return;
      let v = row[j];
      if (v instanceof Date) v = v.toISOString();
      obj[h] = v;
    });
    return obj;
  });
}

function appendObj_(name, obj) {
  const headers = headers_(name);
  sheet_(name).appendRow(headers.map(h => obj[h] === undefined ? '' : obj[h]));
}

function updateRow_(name, rowNum, obj) {
  const headers = headers_(name);
  const range = sheet_(name).getRange(rowNum, 1, 1, headers.length);
  const current = range.getValues()[0];
  range.setValues([headers.map((h, j) => obj[h] === undefined ? current[j] : obj[h])]);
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
  return prefix + '-' + Utilities.formatDate(new Date(), 'GMT', 'yyMMddHHmmss') + '-' + Math.floor(Math.random() * 900 + 100);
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
  return v ? new Date(v) : new Date();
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

  // إنشاء الشيتات الناقصة وإضافة الأعمدة الجديدة للشيتات القديمة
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

  // الخزنة العامة
  let general = readSheet_('Cashboxes').find(c => c.Is_General === 'نعم');
  if (!general) {
    const opening = readSheet_('Settings').find(s => s.Key === 'Opening_Cash');
    appendObj_('Cashboxes', { ID: 'CB-GENERAL', Name: 'الخزنة العامة', Warehouse_ID: '', Is_General: 'نعم', Opening_Balance: opening ? num_(opening.Value) : 0, Notes: '', Created_At: new Date() });
  }

  // المخزن الرئيسي + خزنته
  if (sheet_('Warehouses').getLastRow() < 2) {
    appendObj_('Cashboxes', { ID: 'CB-MAIN', Name: 'خزنة المخزن الرئيسي', Warehouse_ID: 'WH-MAIN', Is_General: '', Opening_Balance: 0, Notes: '', Created_At: new Date() });
    appendObj_('Warehouses', { ID: 'WH-MAIN', Name: 'المخزن الرئيسي', Location: '', Cashbox_ID: 'CB-MAIN', Notes: '', Created_At: new Date() });
  }

  // ترحيل أرصدة الأصناف القديمة إلى المخزن الرئيسي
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
               readSheet_('StockMoves').some(m => String(m.From_Warehouse) === id || String(m.To_Warehouse) === id);
  if (used) throw new Error('لا يمكن حذف مخزن له حركات مسجلة');
  // فك ربط خزنته (تبقى الخزنة موجودة)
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
  const used = readSheet_('Transactions').some(r => String(r.Cashbox_ID) === id) ||
               readSheet_('Payments').some(r => String(r.Cashbox_ID) === id) ||
               readSheet_('Expenses').some(r => String(r.Cashbox_ID) === id) ||
               readSheet_('Advances').some(r => String(r.Cashbox_ID) === id) ||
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

/** يحدد مصدر/وجهة النقدية: خزنة أو سلفة محاسب */
function resolveMoney_(data, wh, allowAdvance) {
  const holder = allowAdvance ? clean_(data.Advance_Holder) : '';
  if (holder) return { Cashbox_ID: '', Advance_Holder: holder };
  let cbId = clean_(data.Cashbox_ID) || (wh && wh.Cashbox_ID) || generalCashboxId_();
  if (!findById_('Cashboxes', cbId)) throw new Error('الخزنة غير موجودة');
  return { Cashbox_ID: cbId, Advance_Holder: '' };
}

/* ====================== أرصدة المخزون ====================== */

function stockQty_(materialId, warehouseId) {
  const row = readSheet_('Stock').find(s => String(s.Material_ID) === String(materialId) && String(s.Warehouse_ID) === String(warehouseId));
  return row ? num_(row.Qty) : 0;
}

/** يعدل رصيد صنف في مخزن، ويحدّث الإجمالي في شيت الأصناف */
function adjustStock_(materialId, warehouseId, delta) {
  if (!delta) return;
  const row = readSheet_('Stock').find(s => String(s.Material_ID) === String(materialId) && String(s.Warehouse_ID) === String(warehouseId));
  if (row) updateRow_('Stock', row._row, { Qty: round_(num_(row.Qty) + delta) });
  else appendObj_('Stock', { Material_ID: materialId, Warehouse_ID: warehouseId, Qty: round_(delta) });
  const mat = findById_('Materials', materialId);
  if (mat) updateRow_('Materials', mat._row, { Stock: round_(num_(mat.Stock) + delta) });
}

/* ====================== الأصناف ====================== */

function saveMaterial_(data) {
  const name = clean_(data.Name);
  if (!name) throw new Error('أدخل اسم الصنف');
  const existing = data.ID ? findById_('Materials', data.ID) : null;
  if (readSheet_('Materials').some(m => clean_(m.Name) === name && (!existing || m.ID !== existing.ID))) throw new Error('يوجد صنف بنفس الاسم');

  const obj = {
    Name: name,
    Unit: clean_(data.Unit) || 'كجم',
    Buy_Price: num_(data.Buy_Price),
    Sell_Price: num_(data.Sell_Price),
    Min_Stock: num_(data.Min_Stock),
    Notes: clean_(data.Notes)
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

/* ====================== الحركات (شراء / بيع) ====================== */

function saveTransaction_(data, user) {
  const type = data.Type === 'بيع' ? 'بيع' : 'شراء';
  const mat = findById_('Materials', data.Material_ID);
  if (!mat) throw new Error('اختر الصنف');
  const wh = resolveWarehouse_(data.Warehouse_ID);

  const gross = num_(data.Gross);
  const tare = num_(data.Tare);
  let qty = gross > 0 ? gross - tare : num_(data.Qty);
  qty = round_(qty);
  if (qty <= 0) throw new Error('الكمية / الوزن الصافي يجب أن يكون أكبر من صفر');

  const price = num_(data.Unit_Price);
  if (price < 0) throw new Error('السعر غير صالح');
  const total = round_(qty * price, 2);
  const paid = data.Paid === '' || data.Paid === undefined || data.Paid === null ? total : round_(num_(data.Paid), 2);
  const money = resolveMoney_(data, wh, type === 'شراء');

  const totalStock = num_(mat.Stock);
  const avg = num_(mat.Avg_Cost) || num_(mat.Buy_Price);
  let costTotal;

  if (type === 'شراء') {
    const base = Math.max(totalStock, 0);
    updateRow_('Materials', mat._row, { Avg_Cost: round_((base * avg + total) / (base + qty), 4), Buy_Price: price });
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

  const obj = {
    ID: newId_(type === 'شراء' ? 'P' : 'S'),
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
    User: user.username,
    Warehouse_ID: wh.ID,
    Cashbox_ID: money.Cashbox_ID,
    Advance_Holder: money.Advance_Holder
  };
  appendObj_('Transactions', obj);
  return { success: true, id: obj.ID };
}

function deleteTransaction_(data) {
  const t = findById_('Transactions', data.id);
  if (!t) throw new Error('الحركة غير موجودة');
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
  sheet_('Transactions').deleteRow(findById_('Transactions', data.id)._row);
  return { success: true };
}

/* ====================== حركات المخزون: نقل / هالك / جرد ====================== */

function saveStockMove_(data, user) {
  const type = ['نقل', 'هالك', 'جرد'].indexOf(data.Type) >= 0 ? data.Type : '';
  if (!type) throw new Error('نوع الحركة غير صالح');
  const mat = findById_('Materials', data.Material_ID);
  if (!mat) throw new Error('اختر الصنف');
  const avg = num_(mat.Avg_Cost) || num_(mat.Buy_Price);
  const from = resolveWarehouse_(data.From_Warehouse);
  const available = stockQty_(mat.ID, from.ID);

  const obj = {
    ID: newId_(type === 'نقل' ? 'TR' : type === 'هالك' ? 'WS' : 'AD'),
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
    User: user.username
  };

  if (type === 'نقل') {
    const to = resolveWarehouse_(data.To_Warehouse);
    if (to.ID === from.ID) throw new Error('اختر مخزنين مختلفين');
    const sent = round_(num_(data.Qty_Sent));
    if (sent <= 0) throw new Error('أدخل الكمية المرسلة');
    const received = data.Qty_Received === '' || data.Qty_Received === undefined ? sent : round_(num_(data.Qty_Received));
    if (received < 0 || received > sent + 0.0001) throw new Error('الكمية المستلمة يجب أن تكون بين صفر والكمية المرسلة');
    if (sent > available + 0.0001) throw new Error('المتاح من ' + mat.Name + ' في ' + from.Name + ' هو ' + available + ' فقط');
    adjustStock_(mat.ID, from.ID, -sent);
    adjustStock_(mat.ID, to.ID, received);
    obj.To_Warehouse = to.ID;
    obj.Qty_Sent = sent;
    obj.Qty_Received = received;
    obj.Waste_Qty = round_(sent - received);
  } else if (type === 'هالك') {
    const qty = round_(num_(data.Waste_Qty));
    if (qty <= 0) throw new Error('أدخل كمية الهالك');
    if (qty > available + 0.0001) throw new Error('المتاح من ' + mat.Name + ' في ' + from.Name + ' هو ' + available + ' فقط');
    adjustStock_(mat.ID, from.ID, -qty);
    obj.Waste_Qty = qty;
  } else {
    // جرد: الرصيد الفعلي، والفرق = عجز (موجب) أو زيادة (سالب)
    if (data.Actual_Qty === '' || data.Actual_Qty === undefined) throw new Error('أدخل الرصيد الفعلي');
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
  appendObj_('StockMoves', obj);
  return { success: true, id: obj.ID };
}

function deleteStockMove_(data) {
  const m = findById_('StockMoves', data.id);
  if (!m) throw new Error('الحركة غير موجودة');
  if (m.Type === 'نقل') {
    adjustStock_(m.Material_ID, m.From_Warehouse, num_(m.Qty_Sent));
    adjustStock_(m.Material_ID, m.To_Warehouse, -num_(m.Qty_Received));
  } else {
    adjustStock_(m.Material_ID, m.From_Warehouse, num_(m.Waste_Qty));
  }
  sheet_('StockMoves').deleteRow(findById_('StockMoves', data.id)._row);
  return { success: true };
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
  appendObj_('Payments', { ID: newId_('PAY'), Date: dateOf_(data.Date), Party: party, Type: type, Amount: amount, Notes: clean_(data.Notes), User: user.username, Cashbox_ID: money.Cashbox_ID, Advance_Holder: money.Advance_Holder });
  return { success: true };
}

function saveExpense_(data, user) {
  const desc = clean_(data.Description);
  const amount = round_(num_(data.Amount), 2);
  if (!desc || amount <= 0) throw new Error('أدخل بيان المصروف والمبلغ');
  const money = resolveMoney_(data, null, true);
  let whId = clean_(data.Warehouse_ID);
  if (!whId && money.Cashbox_ID) {
    const cb = findById_('Cashboxes', money.Cashbox_ID);
    whId = cb ? clean_(cb.Warehouse_ID) : '';
  }
  appendObj_('Expenses', { ID: newId_('EXP'), Date: dateOf_(data.Date), Description: desc, Amount: amount, Notes: clean_(data.Notes), User: user.username, Cashbox_ID: money.Cashbox_ID, Advance_Holder: money.Advance_Holder, Warehouse_ID: whId });
  return { success: true };
}

function saveCashTransfer_(data, user) {
  const from = clean_(data.From_Cashbox), to = clean_(data.To_Cashbox);
  const amount = round_(num_(data.Amount), 2);
  if (!from || !to || from === to) throw new Error('اختر خزنتين مختلفتين');
  if (!findById_('Cashboxes', from) || !findById_('Cashboxes', to)) throw new Error('الخزنة غير موجودة');
  if (amount <= 0) throw new Error('أدخل المبلغ');
  appendObj_('CashTransfers', { ID: newId_('CT'), Date: dateOf_(data.Date), From_Cashbox: from, To_Cashbox: to, Amount: amount, Notes: clean_(data.Notes), User: user.username });
  return { success: true };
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
  appendObj_('Advances', { ID: newId_('ADV'), Date: dateOf_(data.Date), Holder: holder, Type: type, Cashbox_ID: cbId, Amount: amount, Notes: clean_(data.Notes), User: user.username });
  return { success: true };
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

/* ====================== الإعدادات ====================== */

function saveSetting_(key, value) {
  key = clean_(key);
  if (!key) throw new Error('مفتاح غير صالح');
  const row = findById_('Settings', key, 'Key');
  if (row) updateRow_('Settings', row._row, { Value: value });
  else appendObj_('Settings', { Key: key, Value: value });
  return { success: true };
}
