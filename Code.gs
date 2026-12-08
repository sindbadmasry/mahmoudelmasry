/**
 * نظام إدارة مخزن الخردة - الباك اند (Google Apps Script)
 * ------------------------------------------------------------
 * طريقة التركيب:
 * 1) أنشئ Google Sheet جديد  ->  Extensions  ->  Apps Script
 * 2) امسح الكود الموجود والصق هذا الملف بالكامل ثم احفظ.
 * 3) إنشاء الجداول: من شريط الأدوات اختر الدالة  setup  ثم اضغط Run (▶) ووافق على الصلاحيات.
 *    (مهم بعد كل تحديث للكود: شغّل setup مرة واحدة حتى توافق على أي صلاحيات جديدة مثل Google Drive)
 * 4) Deploy -> New deployment -> Web app
 *      Execute as: Me
 *      Who has access: Anyone
 * 5) انسخ رابط الـ Web app (ينتهي بـ /exec) وضعه في التطبيق من شاشة الإعدادات.
 * 6) أول دخول: المستخدم admin وكلمة المرور admin  (غيّرها فوراً من الإعدادات).
 *
 * عند تعديل الكود لاحقاً: Deploy -> Manage deployments -> Edit -> New version (حتى يبقى نفس الرابط).
 * الشيتات والأعمدة الجديدة تُنشأ تلقائياً، والبيانات القديمة تُرحَّل تلقائياً.
 */

const SCHEMA_VERSION = '7';

const SHEETS = {
  Warehouses:    ['ID', 'Name', 'Location', 'Cashbox_ID', 'Notes', 'Created_At'],
  Cashboxes:     ['ID', 'Name', 'Warehouse_ID', 'Is_General', 'Opening_Balance', 'Notes', 'Created_At'],
  Materials:     ['ID', 'Name', 'Unit', 'Buy_Price', 'Sell_Price', 'Stock', 'Avg_Cost', 'Min_Stock', 'Notes', 'Created_At', 'Category', 'Packages'],
  Stock:         ['Material_ID', 'Warehouse_ID', 'Qty'],
  Transactions:  ['ID', 'Date', 'Type', 'Party', 'Material_ID', 'Material_Name', 'Gross', 'Tare', 'Qty', 'Unit_Price', 'Total', 'Paid', 'Cost_Total', 'Notes', 'User', 'Warehouse_ID', 'Cashbox_ID', 'Advance_Holder', 'Pack_Name', 'Pack_Factor', 'Pack_Qty', 'Edited_By', 'Edited_At', 'Invoice_ID', 'Truck_No', 'Driver', 'Photos', 'Partner_ID'],
  StockMoves:    ['ID', 'Date', 'Type', 'Material_ID', 'Material_Name', 'From_Warehouse', 'To_Warehouse', 'Qty_Sent', 'Qty_Received', 'Waste_Qty', 'Cost_Value', 'Notes', 'User', 'Pack_Name', 'Pack_Factor', 'Edited_By', 'Edited_At'],
  Payments:      ['ID', 'Date', 'Party', 'Type', 'Amount', 'Notes', 'User', 'Cashbox_ID', 'Advance_Holder', 'Edited_By', 'Edited_At', 'Partner_ID'],
  Expenses:      ['ID', 'Date', 'Description', 'Amount', 'Notes', 'User', 'Cashbox_ID', 'Advance_Holder', 'Warehouse_ID', 'Category', 'Edited_By', 'Edited_At', 'Partner_ID', 'Ref_ID', 'Party', 'Credit', 'In_Cost', 'Rate_Mode', 'Rate'],
  Advances:      ['ID', 'Date', 'Holder', 'Type', 'Cashbox_ID', 'Amount', 'Notes', 'User', 'Edited_By', 'Edited_At'],
  CashTransfers: ['ID', 'Date', 'From_Cashbox', 'To_Cashbox', 'Amount', 'Notes', 'User', 'Edited_By', 'Edited_At'],
  Workers:       ['ID', 'Name', 'Job', 'Warehouse_ID', 'Phone', 'Pay_Type', 'Rate', 'Active', 'Opening_Balance', 'Notes', 'Created_At'],
  WorkerTx:      ['ID', 'Date', 'Worker_ID', 'Type', 'Period', 'Days', 'Gross', 'Amount', 'Cashbox_ID', 'Advance_Holder', 'Warehouse_ID', 'Notes', 'User', 'Edited_By', 'Edited_At'],
  Attendance:    ['ID', 'Date', 'Worker_ID', 'Status', 'User'],
  Parties:       ['ID', 'Name', 'Phone', 'Kind', 'Notes', 'Created_At', 'Opening_Balance'],
  Sorts:         ['ID', 'Batch_ID', 'Date', 'Role', 'Material_ID', 'Material_Name', 'Warehouse_ID', 'Qty', 'Value', 'Waste_Qty', 'Notes', 'User', 'Edited_By', 'Edited_At'],
  Partners:      ['ID', 'Name', 'Kind', 'Share', 'Phone', 'Opening_Balance', 'Notes', 'Created_At'],
  PartnerTx:     ['ID', 'Batch_ID', 'Date', 'Partner_ID', 'Type', 'Amount', 'Cashbox_ID', 'Material_ID', 'Material_Name', 'Qty', 'Warehouse_ID', 'Cost_Value', 'Period_From', 'Period_To', 'Notes', 'User', 'Edited_By', 'Edited_At'],
  Prices:        ['ID', 'Date', 'Material_ID', 'Buy_Price', 'Sell_Price', 'User'],
  Periods:       ['ID', 'Closed_At', 'Cutoff', 'Summary', 'User'],
  AuditLog:      ['ID', 'Date', 'User', 'Action', 'Sheet', 'Record_ID', 'Old', 'New'],
  Requests:      ['Ref', 'Date', 'Action', 'User'],
  Users:         ['Username', 'Password_Hash', 'Role', 'Created_At', 'Warehouse_ID', 'Active'],
  Settings:      ['Key', 'Value']
};

/** الجداول التي تحتوي عمليات بتاريخ (تُمسح عند إقفال الفترة) */
const PERIOD_SHEETS = ['Transactions', 'StockMoves', 'Payments', 'Expenses', 'Advances', 'CashTransfers', 'WorkerTx', 'Attendance', 'Sorts', 'PartnerTx'];
const DATE_COLS = ['Date', 'Created_At', 'Edited_At', 'Closed_At', 'Cutoff', 'Period_From', 'Period_To'];
const READ_ACTIONS = ['ping', 'login', 'getAllData', 'exportAll', 'requestCode', 'getAudit'];
const TOKEN_DAYS = 30;
const STATUS_DAYS = { 'حاضر': 1, 'نصف يوم': 0.5, 'غائب': 0 };

/* ====================== تشغيل يدوي من المحرر ====================== */

/**
 * شغّل هذه الدالة من محرر Apps Script (اخترها من القائمة ثم Run) لإنشاء كل الجداول
 * والموافقة على الصلاحيات. آمنة للتشغيل أكثر من مرة: لا تمسح أي بيانات.
 */
function setup() {
  PropertiesService.getScriptProperties().deleteProperty('SCHEMA_VERSION');
  setup_();
  const ss = ss_();
  removeDefaultSheet_(ss);
  try { DriveApp.getRootFolder(); } catch (e) { /* لطلب صلاحية Drive */ }
  const msg = 'تم إنشاء الجداول بنجاح (' + Object.keys(SHEETS).length + ' جدول)\nالشيت: ' + ss.getUrl() + '\nالدخول: admin / admin';
  Logger.log(msg);
  return msg;
}

/** النسخ الاحتياطي اليومي على Google Drive (يُشغّل تلقائياً بالجدولة) */
function dailyBackup() {
  resetCache_();
  setup_();
  return driveBackup_('تلقائي');
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('مخزن الخردة')
    .addItem('إنشاء / تحديث الجداول', 'setupFromMenu')
    .addItem('نسخة احتياطية على Drive الآن', 'backupFromMenu')
    .addToUi();
}

function setupFromMenu() { SpreadsheetApp.getUi().alert(setup()); }
function backupFromMenu() { const r = dailyBackup(); SpreadsheetApp.getUi().alert('تم حفظ النسخة: ' + r.name); }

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
  resetCache_();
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

    if (action === 'ping') return json_({ success: true, message: 'تم الاتصال بنجاح', time: new Date().toISOString(), app: 'scrap-warehouse', version: SCHEMA_VERSION, company: clean_(settingValue_('Shop_Name')) });
    if (action === 'login') return json_(login_(data));

    const user = verifyToken_(req.token);
    if (!user) return json_({ success: false, error: 'انتهت الجلسة، سجّل الدخول مرة أخرى', authError: true });

    const isWrite = READ_ACTIONS.indexOf(action) < 0;
    // منع تكرار نفس العملية (مثلاً عند إعادة الإرسال بعد انقطاع الإنترنت)
    const ref = clean_(req.ref);
    if (isWrite && ref && readSheet_('Requests').some(r => r.Ref === ref)) {
      const dup = { success: true, duplicate: true };
      if (req.withData) dup.data = getAllData_(user);
      return json_(dup);
    }

    const admin = fn => () => { requireAdmin_(user); return fn(); };
    const addOrAdminEdit = fn => () => { if (data.ID) requireAdmin_(user); return fn(); };

    const handlers = {
      getAllData:         () => getAllData_(user),
      // الأصناف والأسعار والمخازن والخزائن
      saveMaterial:       admin(() => saveMaterial_(data, user)),
      deleteMaterial:     admin(() => deleteMaterial_(data, user)),
      savePrices:         admin(() => savePrices_(data, user)),
      saveWarehouse:      admin(() => saveWarehouse_(data)),
      deleteWarehouse:    admin(() => deleteWarehouse_(data, user)),
      saveCashbox:        admin(() => saveCashbox_(data)),
      deleteCashbox:      admin(() => deleteCashbox_(data, user)),
      // فواتير البيع والشراء
      saveInvoice:        addOrAdminEdit(() => saveInvoice_(data, user)),
      saveTransaction:    addOrAdminEdit(() => saveInvoice_(singleLine_(data), user)),
      deleteInvoice:      admin(() => deleteInvoice_(data.id, user)),
      deleteTransaction:  admin(() => deleteInvoice_(data.id, user)),
      uploadPhoto:        () => uploadPhoto_(data, user),
      // نقل / هالك / جرد
      saveStockMove:      addOrAdminEdit(() => { if (data.Type === 'جرد') requireAdmin_(user); return saveStockMove_(data, user); }),
      deleteStockMove:    admin(() => deleteStockMove_(data, user)),
      // الفرز
      saveSort:           addOrAdminEdit(() => saveSort_(data, user)),
      deleteSort:         admin(() => deleteSort_(data.id, user)),
      // الشركاء والقروض
      savePartner:        admin(() => savePartner_(data)),
      deletePartner:      admin(() => deletePartner_(data, user)),
      savePartnerTx:      admin(() => savePartnerTx_(data, user)),
      deletePartnerTx:    admin(() => deletePartnerTx_(data.id, user)),
      distributeProfit:   admin(() => distributeProfit_(data, user)),
      // النقدية
      savePayment:        addOrAdminEdit(() => savePayment_(data, user)),
      deletePayment:      admin(() => deleteById_('Payments', data.id, user)),
      saveExpense:        addOrAdminEdit(() => saveExpense_(data, user)),
      deleteExpense:      admin(() => { notLinked_(data.id); return deleteById_('Expenses', data.id, user); }),
      saveCashTransfer:   addOrAdminEdit(() => saveCashTransfer_(data, user)),
      deleteCashTransfer: admin(() => deleteById_('CashTransfers', data.id, user)),
      saveAdvance:        addOrAdminEdit(() => { if (data.Type === 'صرف') requireAdmin_(user); return saveAdvance_(data, user); }),
      deleteAdvance:      admin(() => deleteById_('Advances', data.id, user)),
      // العمال والرواتب والحضور
      saveWorker:         admin(() => saveWorker_(data)),
      deleteWorker:       admin(() => deleteWorker_(data, user)),
      saveWorkerTx:       addOrAdminEdit(() => { if (data.Type !== 'سلفة') requireAdmin_(user); return saveWorkerTx_(data, user); }),
      deleteWorkerTx:     admin(() => deleteById_('WorkerTx', data.id, user)),
      payPayroll:         admin(() => payPayroll_(data, user)),
      saveAttendance:     () => saveAttendance_(data, user),
      // العملاء والموردين
      saveParty:          () => saveParty_(data),
      deleteParty:        admin(() => deleteById_('Parties', data.id, user)),
      // النسخ الاحتياطي والإقفال والسجل
      exportAll:          admin(() => exportAll_()),
      requestCode:        admin(() => requestCode_(data, user)),
      closePeriod:        admin(() => closePeriod_(data, user)),
      restoreAll:         admin(() => restoreAll_(data, user)),
      backupToDrive:      admin(() => driveBackup_('يدوي - ' + user.username)),
      setAutoBackup:      admin(() => setAutoBackup_(data)),
      getAudit:           admin(() => getAudit_(data)),
      // الإعدادات والمستخدمين
      saveSetting:        admin(() => saveSetting_(data.key, data.value)),
      addUser:            admin(() => addUser_(data)),
      updateUser:         admin(() => updateUser_(data, user)),
      deleteUser:         admin(() => deleteUser_(data, user)),
      changePassword:     () => changePassword_(data, user)
    };

    const fn = handlers[action];
    if (!fn) return json_({ success: false, error: 'إجراء غير معروف: ' + action });
    const result = fn();
    if (isWrite && result && result.success) {
      if (ref) rememberRequest_(ref, action, user);
      if (req.withData) result.data = getAllData_(user);
    }
    return json_(result);
  } catch (err) {
    return json_({ success: false, error: String(err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

/* ====================== أدوات عامة + ذاكرة مؤقتة لكل طلب ====================== */

let CACHE_ = {}, HEAD_ = {};
function resetCache_() { CACHE_ = {}; HEAD_ = {}; }
function invalidate_(name) { delete CACHE_[name]; }

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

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
  if (HEAD_[name]) return HEAD_[name];
  const sh = sheet_(name);
  HEAD_[name] = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  return HEAD_[name];
}

function cell_(h, v) {
  if (v === undefined || v === null) return '';
  if (DATE_COLS.indexOf(h) >= 0 && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) {
    const d = new Date(v);
    if (!isNaN(d)) return d;
  }
  return v;
}

/** يقرأ الجدول مرة واحدة لكل طلب (يُعاد قراءته بعد أي كتابة) */
function readSheet_(name) {
  if (CACHE_[name]) return CACHE_[name];
  const values = sheet_(name).getDataRange().getValues();
  const out = [];
  if (values.length >= 2) {
    const headers = values[0];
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
  }
  CACHE_[name] = out;
  return out;
}

function appendObj_(name, obj) {
  const headers = headers_(name);
  sheet_(name).appendRow(headers.map(h => cell_(h, obj[h])));
  invalidate_(name);
}

function updateRow_(name, rowNum, obj) {
  const headers = headers_(name);
  const range = sheet_(name).getRange(rowNum, 1, 1, headers.length);
  const current = range.getValues()[0];
  range.setValues([headers.map((h, j) => obj[h] === undefined ? current[j] : cell_(h, obj[h]))]);
  invalidate_(name);
}

function deleteRow_(name, rowNum) {
  sheet_(name).deleteRow(rowNum);
  invalidate_(name);
}

function rewriteRows_(name, rows) {
  const sh = sheet_(name);
  const headers = headers_(name);
  const last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, headers.length).clearContent();
  if (rows.length) {
    sh.getRange(2, 1, rows.length, headers.length).setValues(rows.map(o => headers.map(h => cell_(h, o[h]))));
  }
  invalidate_(name);
}

function findById_(name, id, key) {
  key = key || 'ID';
  return readSheet_(name).find(r => String(r[key]) === String(id));
}

function deleteById_(name, id, user) {
  const row = findById_(name, id);
  if (!row) throw new Error('السجل غير موجود');
  if (user) audit_(user, 'حذف', name, id, row, null);
  deleteRow_(name, row._row);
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

/** يوم بدون وقت (منتصف اليوم لتفادي فروق التوقيت) */
function dayOf_(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean_(v));
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  return dateOf_(v);
}

/** تاريخ اليوم بصيغة yyyy-MM-dd (بتوقيت الشيت) */
function dayKey_(v) {
  if (!v) return '';
  const t = clean_(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const d = new Date(v);
  return isNaN(d) ? '' : Utilities.formatDate(d, tz_(), 'yyyy-MM-dd');
}

function tz_() {
  try { return Session.getScriptTimeZone() || 'GMT'; } catch (e) { return 'GMT'; }
}

function stamp_(obj, opts, prefix, user) {
  opts = opts || {};
  obj.ID = opts.id || newId_(prefix);
  obj.User = opts.user || user.username;
  if (opts.editedBy) { obj.Edited_By = opts.editedBy; obj.Edited_At = opts.editedAt || new Date(); }
  return obj;
}

function rememberRequest_(ref, action, user) {
  appendObj_('Requests', { Ref: ref, Date: new Date(), Action: action, User: user.username });
  const rows = readSheet_('Requests');
  if (rows.length > 3000) rewriteRows_('Requests', rows.slice(-1500));
}

/* ====================== سجل التعديلات والحذف ====================== */

function plain_(o) {
  if (!o) return '';
  if (Array.isArray(o)) return JSON.stringify(o.map(x => plain_(x) ? JSON.parse(plain_(x)) : null));
  const c = {};
  Object.keys(o).forEach(k => { if (k !== '_row' && o[k] !== '' && o[k] !== undefined && o[k] !== null) c[k] = o[k] instanceof Date ? o[k].toISOString() : o[k]; });
  return JSON.stringify(c);
}

function audit_(user, action, sheetName, recordId, oldObj, newObj) {
  appendObj_('AuditLog', {
    ID: newId_('LOG'), Date: new Date(), User: user.username, Action: action, Sheet: sheetName,
    Record_ID: String(recordId || ''), Old: plain_(oldObj).slice(0, 45000), New: plain_(newObj).slice(0, 45000)
  });
}

function getAudit_(data) {
  const limit = Math.min(num_(data.limit) || 300, 2000);
  return { success: true, rows: strip_(readSheet_('AuditLog').slice(-limit).reverse()) };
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
  resetCache_();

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

/* ====================== المصادقة والصلاحيات ====================== */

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
  if (!u || u.Active === 'لا') return null;
  return { username: String(u.Username), role: u.Role, warehouse: clean_(u.Warehouse_ID) };
}

function requireAdmin_(user) {
  if (user.role !== 'admin') throw new Error('هذه العملية متاحة للمدير فقط');
}

/** المخازن المسموحة للمستخدم (null = كل المخازن) */
function allowedWh_(user) {
  return user.role === 'admin' || !user.warehouse ? null : [user.warehouse];
}

function checkWh_(user, whId) {
  const allowed = allowedWh_(user);
  if (allowed && allowed.indexOf(String(whId)) < 0) throw new Error('غير مسموح لك بالتعامل على هذا المخزن');
}

/** الموظف المقيّد بمخزن يتعامل على خزنة مخزنه فقط، أو على عهدته الشخصية */
function checkMoney_(user, money) {
  if (money.Partner_ID) { requireAdmin_(user); return; }
  const allowed = allowedWh_(user);
  if (!allowed) return;
  if (money.Advance_Holder) {
    if (money.Advance_Holder !== user.username) throw new Error('يمكنك الصرف من عهدتك الشخصية فقط');
    return;
  }
  const cb = findById_('Cashboxes', money.Cashbox_ID);
  if (!cb || allowed.indexOf(String(cb.Warehouse_ID)) < 0) throw new Error('غير مسموح لك بالتعامل على هذه الخزنة');
}

function login_(data) {
  const u = findById_('Users', clean_(data.username), 'Username');
  if (!u || u.Password_Hash !== hash_(clean_(data.password))) {
    return { success: false, error: 'اسم المستخدم أو كلمة المرور غير صحيحة' };
  }
  if (u.Active === 'لا') return { success: false, error: 'هذا الحساب موقوف، تواصل مع مدير الشركة لتفعيله' };
  return { success: true, user: { username: String(u.Username), role: u.Role, warehouse: clean_(u.Warehouse_ID) }, token: makeToken_(String(u.Username), u.Role) };
}

function addUser_(data) {
  const username = clean_(data.username);
  const password = clean_(data.password);
  if (!username || !password) throw new Error('أدخل اسم المستخدم وكلمة المرور');
  if (findById_('Users', username, 'Username')) throw new Error('اسم المستخدم موجود بالفعل');
  const role = data.role === 'admin' ? 'admin' : 'worker';
  appendObj_('Users', { Username: username, Password_Hash: hash_(password), Role: role, Created_At: new Date(), Warehouse_ID: role === 'admin' ? '' : clean_(data.warehouse), Active: data.active === false ? 'لا' : 'نعم' });
  return { success: true };
}

function updateUser_(data, user) {
  const u = findById_('Users', data.username, 'Username');
  if (!u) throw new Error('المستخدم غير موجود');
  const role = data.role === 'admin' ? 'admin' : 'worker';
  if (String(u.Username) === user.username && role !== 'admin') throw new Error('لا يمكنك إلغاء صلاحية المدير عن حسابك الحالي');
  if (String(u.Username) === user.username && data.active === false) throw new Error('لا يمكنك إيقاف حسابك الحالي');
  const obj = { Role: role, Warehouse_ID: role === 'admin' ? '' : clean_(data.warehouse), Active: data.active === false ? 'لا' : 'نعم' };
  if (clean_(data.password)) obj.Password_Hash = hash_(clean_(data.password));
  updateRow_('Users', u._row, obj);
  return { success: true };
}

function deleteUser_(data, user) {
  if (clean_(data.username) === user.username) throw new Error('لا يمكنك حذف حسابك الحالي');
  const u = findById_('Users', data.username, 'Username');
  if (!u) throw new Error('المستخدم غير موجود');
  audit_(user, 'حذف', 'Users', u.Username, { Username: u.Username, Role: u.Role }, null);
  deleteRow_('Users', u._row);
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

function strip_(rows, drop) {
  return rows.map(r => {
    const o = Object.assign({}, r);
    delete o._row;
    (drop || []).forEach(k => delete o[k]);
    return o;
  });
}

function getAllData_(user) {
  const result = { success: true };
  if (user.role === 'admin') {
    Object.keys(SHEETS).forEach(name => {
      if (['Users', 'AuditLog', 'Requests'].indexOf(name) >= 0) return;
      result[name] = strip_(readSheet_(name));
    });
    result.Users = readSheet_('Users').map(u => ({ Username: String(u.Username), Role: u.Role, Warehouse_ID: clean_(u.Warehouse_ID), Active: u.Active === 'لا' ? 'لا' : 'نعم' }));
    return result;
  }

  // الموظف: يرى بيانات مخزنه وعملياته فقط، بدون التكاليف والأرصدة
  const allowed = allowedWh_(user);
  const inWh = id => !allowed || allowed.indexOf(String(id)) >= 0;
  const main = mainWarehouseId_();
  const mine = r => String(r.User) === user.username || String(r.Advance_Holder || '') === user.username;
  const cashboxes = readSheet_('Cashboxes').filter(c => !allowed || inWh(c.Warehouse_ID));
  const workers = readSheet_('Workers').filter(w => inWh(w.Warehouse_ID));
  const workerIds = workers.map(w => String(w.ID));

  result.Warehouses = strip_(readSheet_('Warehouses'));
  result.Cashboxes = strip_(cashboxes, ['Opening_Balance']);
  result.Materials = strip_(readSheet_('Materials'), ['Avg_Cost']);
  result.Stock = strip_(readSheet_('Stock'));
  result.Transactions = strip_(readSheet_('Transactions').filter(t => inWh(t.Warehouse_ID || main)), ['Cost_Total']);
  result.StockMoves = strip_(readSheet_('StockMoves').filter(m => inWh(m.From_Warehouse) || inWh(m.To_Warehouse)), ['Cost_Value']);
  result.Payments = strip_(readSheet_('Payments').filter(mine));
  result.Expenses = strip_(readSheet_('Expenses').filter(mine));
  result.Advances = strip_(readSheet_('Advances').filter(a => String(a.User) === user.username || String(a.Holder) === user.username));
  result.CashTransfers = strip_(readSheet_('CashTransfers').filter(mine));
  result.Workers = strip_(workers, ['Rate', 'Opening_Balance']);
  result.WorkerTx = strip_(readSheet_('WorkerTx').filter(mine), ['Gross']);
  result.Attendance = strip_(readSheet_('Attendance').filter(a => workerIds.indexOf(String(a.Worker_ID)) >= 0));
  result.Parties = strip_(readSheet_('Parties'), ['Opening_Balance']);
  result.Prices = [];
  result.Periods = [];
  result.Sorts = strip_(readSheet_('Sorts').filter(r => inWh(r.Warehouse_ID)), ['Value']);
  result.Partners = [];
  result.PartnerTx = [];
  result.Settings = strip_(readSheet_('Settings').filter(s => ['Shop_Name', 'Shop_Phone'].indexOf(s.Key) >= 0));
  result.Users = readSheet_('Users').map(u => ({ Username: String(u.Username) }));
  result.limited = true;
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

function deleteWarehouse_(data, user) {
  const id = String(data.id);
  if (readSheet_('Warehouses').length <= 1) throw new Error('لا يمكن حذف آخر مخزن');
  if (readSheet_('Stock').some(s => String(s.Warehouse_ID) === id && Math.abs(num_(s.Qty)) > 0.0001)) throw new Error('المخزن به أرصدة، انقلها أولاً');
  const used = readSheet_('Transactions').some(t => String(t.Warehouse_ID) === id) ||
               readSheet_('StockMoves').some(m => String(m.From_Warehouse) === id || String(m.To_Warehouse) === id) ||
               readSheet_('Workers').some(w => String(w.Warehouse_ID) === id) ||
               readSheet_('Users').some(u => String(u.Warehouse_ID) === id);
  if (used) throw new Error('لا يمكن حذف مخزن له حركات أو عمال أو مستخدمين مرتبطين به');
  readSheet_('Cashboxes').filter(c => String(c.Warehouse_ID) === id).forEach(c => updateRow_('Cashboxes', c._row, { Warehouse_ID: '' }));
  return deleteById_('Warehouses', id, user);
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

function deleteCashbox_(data, user) {
  const id = String(data.id);
  const cb = findById_('Cashboxes', id);
  if (!cb) throw new Error('الخزنة غير موجودة');
  if (cb.Is_General === 'نعم') throw new Error('لا يمكن حذف الخزنة العامة');
  const used = ['Transactions', 'Payments', 'Expenses', 'Advances', 'WorkerTx', 'PartnerTx'].some(n => readSheet_(n).some(r => String(r.Cashbox_ID) === id)) ||
               readSheet_('CashTransfers').some(r => String(r.From_Cashbox) === id || String(r.To_Cashbox) === id);
  if (used) throw new Error('لا يمكن حذف خزنة لها حركات مسجلة');
  readSheet_('Warehouses').filter(w => String(w.Cashbox_ID) === id).forEach(w => updateRow_('Warehouses', w._row, { Cashbox_ID: '' }));
  return deleteById_('Cashboxes', id, user);
}

function resolveWarehouse_(id) {
  id = clean_(id) || mainWarehouseId_();
  const wh = findById_('Warehouses', id);
  if (!wh) throw new Error('المخزن غير موجود');
  return wh;
}

function resolveMoney_(data, wh, allowAdvance, allowPartner) {
  const partnerId = allowPartner ? clean_(data.Partner_ID) : '';
  if (partnerId) {
    const p = findById_('Partners', partnerId);
    if (!p || p.Kind !== 'شريك') throw new Error('الشريك غير موجود');
    return { Cashbox_ID: '', Advance_Holder: '', Partner_ID: p.ID };
  }
  const holder = allowAdvance ? clean_(data.Advance_Holder) : '';
  if (holder) return { Cashbox_ID: '', Advance_Holder: holder, Partner_ID: '' };
  const cbId = clean_(data.Cashbox_ID) || (wh && wh.Cashbox_ID) || generalCashboxId_();
  if (!findById_('Cashboxes', cbId)) throw new Error('الخزنة غير موجودة');
  return { Cashbox_ID: cbId, Advance_Holder: '', Partner_ID: '' };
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

/* ====================== الأصناف والعبوات والأسعار ====================== */

function packages_(mat) {
  try {
    const list = JSON.parse(mat.Packages || '[]');
    return Array.isArray(list) ? list : [];
  } catch (e) { return []; }
}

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

function logPrice_(materialId, buy, sell, user) {
  appendObj_('Prices', { ID: newId_('PR'), Date: new Date(), Material_ID: materialId, Buy_Price: num_(buy), Sell_Price: num_(sell), User: user.username });
}

function saveMaterial_(data, user) {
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
    if (num_(existing.Buy_Price) !== obj.Buy_Price || num_(existing.Sell_Price) !== obj.Sell_Price) logPrice_(existing.ID, obj.Buy_Price, obj.Sell_Price, user);
    updateRow_('Materials', existing._row, obj);
    return { success: true, id: existing.ID };
  }
  obj.ID = newId_('M');
  obj.Stock = 0;
  obj.Avg_Cost = num_(data.Buy_Price);
  obj.Created_At = new Date();
  appendObj_('Materials', obj);
  logPrice_(obj.ID, obj.Buy_Price, obj.Sell_Price, user);
  const opening = num_(data.Stock);
  if (opening) adjustStock_(obj.ID, resolveWarehouse_(data.Warehouse_ID).ID, opening);
  return { success: true, id: obj.ID };
}

/** لوحة أسعار اليوم: تحديث أسعار عدة أصناف مرة واحدة مع حفظ السجل */
function savePrices_(data, user) {
  const items = Array.isArray(data.items) ? data.items : [];
  let changed = 0;
  items.forEach(it => {
    const mat = findById_('Materials', it.Material_ID);
    if (!mat) return;
    const buy = num_(it.Buy_Price), sell = num_(it.Sell_Price);
    if (buy < 0 || sell < 0) throw new Error('سعر غير صالح للصنف ' + mat.Name);
    const oldBuy = num_(mat.Buy_Price), oldSell = num_(mat.Sell_Price);
    if (buy === oldBuy && sell === oldSell) return;
    const upd = { Buy_Price: buy, Sell_Price: sell };
    if (it.scalePacks) {
      const packs = packages_(mat).map(p => ({
        Name: p.Name, Factor: p.Factor,
        Sell_Price: oldSell > 0 ? round_(num_(p.Sell_Price) * sell / oldSell, 2) : round_(sell * num_(p.Factor), 2),
        Buy_Price: num_(p.Buy_Price) ? (oldBuy > 0 ? round_(num_(p.Buy_Price) * buy / oldBuy, 2) : round_(buy * num_(p.Factor), 2)) : 0
      }));
      if (packs.length) upd.Packages = JSON.stringify(packs);
    }
    updateRow_('Materials', mat._row, upd);
    logPrice_(mat.ID, buy, sell, user);
    changed++;
  });
  return { success: true, changed: changed };
}

function deleteMaterial_(data, user) {
  const id = String(data.id);
  if (['Transactions', 'StockMoves', 'Sorts', 'PartnerTx'].some(n => readSheet_(n).some(t => String(t.Material_ID) === id))) {
    throw new Error('لا يمكن حذف صنف له حركات مسجلة');
  }
  readSheet_('Stock').filter(s => String(s.Material_ID) === id).reverse().forEach(s => deleteRow_('Stock', s._row));
  return deleteById_('Materials', id, user);
}

/* ====================== الفواتير (بيع / شراء متعددة الأصناف) ====================== */

/** يحوّل طلب صنف واحد (الصيغة القديمة) إلى فاتورة بسطر واحد */
function singleLine_(d) {
  return {
    ID: d.ID, Type: d.Type, Party: d.Party, Warehouse_ID: d.Warehouse_ID, Date: d.Date, Paid: d.Paid, Notes: d.Notes,
    Cashbox_ID: d.Cashbox_ID, Advance_Holder: d.Advance_Holder, Partner_ID: d.Partner_ID, Truck_No: d.Truck_No, Driver: d.Driver, Photos: d.Photos,
    lines: [{ Material_ID: d.Material_ID, Gross: d.Gross, Tare: d.Tare, Qty: d.Qty, Pack_Name: d.Pack_Name, Pack_Factor: d.Pack_Factor, Pack_Qty: d.Pack_Qty, Unit_Price: d.Unit_Price }]
  };
}

function invoiceLines_(invId) {
  return readSheet_('Transactions').filter(t => String(t.Invoice_ID || t.ID) === String(invId));
}

function invoiceInput_(lines) {
  const h = lines[0];
  return {
    Type: h.Type, Party: h.Party, Warehouse_ID: h.Warehouse_ID, Date: h.Date, Notes: h.Notes,
    Paid: round_(lines.reduce((s, l) => s + num_(l.Paid), 0), 2),
    Cashbox_ID: h.Cashbox_ID, Advance_Holder: h.Advance_Holder, Partner_ID: h.Partner_ID, Truck_No: h.Truck_No, Driver: h.Driver, Photos: h.Photos,
    Transport: transportOf_(h.Invoice_ID || h.ID),
    lines: lines.map(l => ({ Material_ID: l.Material_ID, Gross: l.Gross, Tare: l.Tare, Qty: l.Qty, Pack_Name: l.Pack_Name, Pack_Factor: l.Pack_Factor, Pack_Qty: l.Pack_Qty, Unit_Price: l.Unit_Price }))
  };
}

function saveInvoice_(data, user) {
  if (!data.ID) return createInvoice_(data, user, {});
  const old = invoiceLines_(data.ID);
  if (!old.length) throw new Error('الفاتورة غير موجودة (ربما تم إقفال فترتها)');
  const oldInput = invoiceInput_(old);
  removeTransport_(data.ID);
  removeInvoiceLines_(old);
  try {
    const res = createInvoice_(data, user, { id: data.ID, user: old[0].User, editedBy: user.username });
    audit_(user, 'تعديل', 'Transactions', data.ID, old, invoiceLines_(data.ID));
    return res;
  } catch (e) {
    createInvoice_(oldInput, { username: old[0].User, role: 'admin' }, { id: data.ID, user: old[0].User, editedBy: old[0].Edited_By, editedAt: old[0].Edited_At });
    throw e;
  }
}

function createInvoice_(data, user, opts) {
  const type = data.Type === 'بيع' ? 'بيع' : 'شراء';
  const wh = resolveWarehouse_(data.Warehouse_ID);
  checkWh_(user, wh.ID);
  const rawLines = Array.isArray(data.lines) ? data.lines : [];
  if (!rawLines.length) throw new Error('أضف صنفاً واحداً على الأقل');

  // 1) حساب وتحقق كل السطور قبل أي كتابة
  const lines = rawLines.map((l, i) => {
    const mat = findById_('Materials', l.Material_ID);
    if (!mat) throw new Error('اختر الصنف في السطر ' + (i + 1));
    const packName = clean_(l.Pack_Name);
    const factor = packFactor_(mat, l);
    const gross = packName ? 0 : num_(l.Gross);
    const tare = packName ? 0 : num_(l.Tare);
    const units = packName ? num_(l.Pack_Qty) : (gross > 0 ? gross - tare : num_(l.Qty));
    const qty = round_(units * factor);
    if (qty <= 0) throw new Error('الكمية في السطر ' + (i + 1) + ' (' + mat.Name + ') يجب أن تكون أكبر من صفر');
    const price = num_(l.Unit_Price);
    if (price < 0) throw new Error('السعر غير صالح في السطر ' + (i + 1));
    return { mat: mat, packName: packName, factor: factor, gross: gross, tare: tare, units: units, qty: qty, price: price, total: round_(units * price, 2) };
  });
  if (type === 'بيع') {
    const need = {};
    lines.forEach(l => { need[l.mat.ID] = (need[l.mat.ID] || 0) + l.qty; });
    Object.keys(need).forEach(id => {
      const available = stockQty_(id, wh.ID);
      if (need[id] > available + 0.0001) {
        const m = findById_('Materials', id);
        throw new Error('المتاح من ' + m.Name + ' في ' + wh.Name + ' هو ' + available + ' ' + m.Unit + ' فقط');
      }
    });
  }
  const total = round_(lines.reduce((s, l) => s + l.total, 0), 2);
  const paid = data.Paid === '' || data.Paid === undefined || data.Paid === null ? total : round_(num_(data.Paid), 2);
  if (paid < 0) throw new Error('المدفوع غير صالح');
  if (paid > total + 0.001) throw new Error('المدفوع أكبر من إجمالي الفاتورة');
  const money = resolveMoney_(data, wh, type === 'شراء', true);
  checkMoney_(user, money);
  const party = clean_(data.Party) || (type === 'شراء' ? 'مورد نقدي' : 'عميل نقدي');
  const tr = transportInput_(data.Transport, lines.reduce((s, l) => s + l.qty, 0), wh, user, type === 'شراء');
  ensureParty_(party, type === 'شراء' ? 'مورد' : 'عميل');
  // مصاريف نقل الشراء على تكلفة البضاعة: تُوزّع على السطور بنسبة قيمتها (أو كميتها لو بدون قيمة)
  let trLeft = tr && tr.inCost ? tr.amount : 0;
  const trBase = total > 0 ? total : lines.reduce((s, l) => s + l.qty, 0);
  lines.forEach((l, i) => {
    l.extra = !trLeft ? 0 : i === lines.length - 1 ? round_(trLeft, 2) : round_(tr.amount * (total > 0 ? l.total : l.qty) / trBase, 2);
    trLeft -= l.extra;
  });

  // توزيع المدفوع على السطور بنسبة قيمتها
  let left = paid;
  lines.forEach((l, i) => {
    l.paid = i === lines.length - 1 ? round_(left, 2) : (total > 0 ? round_(paid * l.total / total, 2) : 0);
    left -= l.paid;
  });

  const invId = opts.id || newId_(type === 'شراء' ? 'P' : 'S');
  const date = dateOf_(data.Date);
  const created = [];
  try {
    lines.forEach((l, i) => {
      const mat = findById_('Materials', l.mat.ID);
      const avg = num_(mat.Avg_Cost) || num_(mat.Buy_Price);
      let costTotal;
      if (type === 'شراء') {
        const base = Math.max(num_(mat.Stock), 0);
        costTotal = round_(l.total + l.extra, 2);
        updateRow_('Materials', mat._row, { Avg_Cost: round_((base * avg + costTotal) / (base + l.qty), 4), Buy_Price: round_(l.price / l.factor, 4) });
        adjustStock_(mat.ID, wh.ID, l.qty);
      } else {
        costTotal = round_(l.qty * avg, 2);
        adjustStock_(mat.ID, wh.ID, -l.qty);
      }
      const obj = {
        ID: invId + '-' + (i + 1), Invoice_ID: invId, Date: date, Type: type, Party: party,
        Material_ID: mat.ID, Material_Name: mat.Name, Gross: l.gross || '', Tare: l.gross ? l.tare : '',
        Qty: l.qty, Unit_Price: l.price, Total: l.total, Paid: l.paid, Cost_Total: costTotal, Notes: clean_(data.Notes),
        User: opts.user || user.username, Warehouse_ID: wh.ID, Cashbox_ID: money.Cashbox_ID, Advance_Holder: money.Advance_Holder, Partner_ID: money.Partner_ID,
        Pack_Name: l.packName, Pack_Factor: l.packName ? l.factor : '', Pack_Qty: l.packName ? l.units : '',
        Truck_No: clean_(data.Truck_No), Driver: clean_(data.Driver), Photos: clean_(data.Photos)
      };
      if (opts.editedBy) { obj.Edited_By = opts.editedBy; obj.Edited_At = opts.editedAt || new Date(); }
      appendObj_('Transactions', obj);
      created.push(obj);
    });
    if (tr) addTransport_(tr, invId, date, 'نقل فاتورة ' + type + ' - ' + party, opts, user);
  } catch (e) {
    removeTransport_(invId);
    removeInvoiceLines_(created.map(c => findById_('Transactions', c.ID)).filter(Boolean));
    throw e;
  }
  return { success: true, id: invId, total: total };
}

function removeTransactionLine_(t) {
  const whId = clean_(t.Warehouse_ID) || mainWarehouseId_();
  const mat = findById_('Materials', t.Material_ID);
  const qty = num_(t.Qty);
  if (mat) {
    if (t.Type === 'شراء') {
      const stock = num_(mat.Stock);
      const remaining = stock - qty;
      if (remaining > 0) {
        const value = stock * num_(mat.Avg_Cost) - (t.Cost_Total === '' || t.Cost_Total === undefined ? num_(t.Total) : num_(t.Cost_Total));
        updateRow_('Materials', mat._row, { Avg_Cost: round_(Math.max(value, 0) / remaining, 4) });
      }
      adjustStock_(mat.ID, whId, -qty);
    } else {
      adjustStock_(mat.ID, whId, qty);
    }
  }
  deleteRow_('Transactions', findById_('Transactions', t.ID)._row);
}

function removeInvoiceLines_(lines) {
  lines.slice().reverse().forEach(l => removeTransactionLine_(l));
}

function deleteInvoice_(id, user) {
  let lines = invoiceLines_(id);
  if (!lines.length) {
    const t = findById_('Transactions', id);
    if (t) lines = invoiceLines_(t.Invoice_ID || t.ID);
  }
  if (!lines.length) throw new Error('الفاتورة غير موجودة');
  audit_(user, 'حذف', 'Transactions', lines[0].Invoice_ID || lines[0].ID, lines, null);
  removeTransport_(lines[0].Invoice_ID || lines[0].ID);
  removeInvoiceLines_(lines);
  return { success: true };
}

/** رفع صورة (عربية / بضاعة) إلى Google Drive */
function uploadPhoto_(data, user) {
  const b64 = clean_(data.data).replace(/^data:[^,]+,/, '');
  if (!b64) throw new Error('لا توجد صورة');
  if (b64.length > 8 * 1024 * 1024) throw new Error('الصورة كبيرة جداً');
  const folder = driveFolder_('PHOTO_FOLDER_ID', 'صور مخزن الخردة');
  const name = (clean_(data.name) || 'صورة') + ' - ' + Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH-mm-ss') + '.jpg';
  const file = folder.createFile(Utilities.newBlob(Utilities.base64Decode(b64), 'image/jpeg', name));
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { /* قد تمنعه سياسة الحساب */ }
  return { success: true, id: file.getId() };
}

/* ====================== حركات المخزون: نقل / هالك / جرد ====================== */

function editWithRollback_(sheetName, data, user, removeFn, createFn, toInput) {
  const old = findById_(sheetName, data.ID);
  if (!old) throw new Error('السجل غير موجود (ربما تم إقفال فترته)');
  const oldInput = toInput(old);
  removeFn(old);
  try {
    const res = createFn(data, user, { id: old.ID, user: old.User, editedBy: user.username });
    audit_(user, 'تعديل', sheetName, old.ID, old, findById_(sheetName, old.ID));
    return res;
  } catch (e) {
    createFn(oldInput, { username: old.User, role: 'admin' }, { id: old.ID, user: old.User, editedBy: old.Edited_By, editedAt: old.Edited_At });
    throw e;
  }
}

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
    Date: m.Date, Notes: m.Notes, Transport: m.Type === 'نقل' ? transportOf_(m.ID) : null
  };
}

function createStockMove_(data, user, opts) {
  const type = ['نقل', 'هالك', 'جرد'].indexOf(data.Type) >= 0 ? data.Type : '';
  if (!type) throw new Error('نوع الحركة غير صالح');
  const mat = findById_('Materials', data.Material_ID);
  if (!mat) throw new Error('اختر الصنف');
  const avg = num_(mat.Avg_Cost) || num_(mat.Buy_Price);
  const from = resolveWarehouse_(data.From_Warehouse);
  checkWh_(user, from.ID);
  const available = stockQty_(mat.ID, from.ID);
  const packName = type === 'جرد' ? '' : clean_(data.Pack_Name);
  const factor = packName ? packFactor_(mat, data) : 1;

  let tr = null;
  const obj = {
    Date: dateOf_(data.Date), Type: type, Material_ID: mat.ID, Material_Name: mat.Name,
    From_Warehouse: from.ID, To_Warehouse: '', Qty_Sent: '', Qty_Received: '', Waste_Qty: 0, Cost_Value: 0,
    Notes: clean_(data.Notes), Pack_Name: packName, Pack_Factor: packName ? factor : ''
  };

  if (type === 'نقل') {
    const to = resolveWarehouse_(data.To_Warehouse);
    if (to.ID === from.ID) throw new Error('اختر مخزنين مختلفين');
    const sent = round_(num_(data.Qty_Sent) * factor);
    if (sent <= 0) throw new Error('أدخل الكمية المرسلة');
    const received = data.Qty_Received === '' || data.Qty_Received === undefined || data.Qty_Received === null ? sent : round_(num_(data.Qty_Received) * factor);
    if (received < 0 || received > sent + 0.0001) throw new Error('الكمية المستلمة يجب أن تكون بين صفر والكمية المرسلة');
    if (sent > available + 0.0001) throw new Error('المتاح من ' + mat.Name + ' في ' + from.Name + ' هو ' + available + ' فقط');
    tr = transportInput_(data.Transport, sent, from, user, false);
    adjustStock_(mat.ID, from.ID, -sent);
    adjustStock_(mat.ID, to.ID, received);
    obj.To_Warehouse = to.ID; obj.Qty_Sent = sent; obj.Qty_Received = received; obj.Waste_Qty = round_(sent - received);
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
    obj.Qty_Sent = available; obj.Qty_Received = actual; obj.Waste_Qty = diff;
  }
  obj.Cost_Value = round_(num_(obj.Waste_Qty) * avg, 2);
  stamp_(obj, opts, type === 'نقل' ? 'TR' : type === 'هالك' ? 'WS' : 'AD', user);
  appendObj_('StockMoves', obj);
  if (tr) {
    try { addTransport_(tr, obj.ID, obj.Date, 'نقل ' + mat.Name + ' من ' + from.Name + ' إلى ' + findById_('Warehouses', obj.To_Warehouse).Name, opts, user); }
    catch (e) { removeTransport_(obj.ID); removeStockMove_(findById_('StockMoves', obj.ID)); throw e; }
  }
  return { success: true, id: obj.ID };
}

function removeStockMove_(m) {
  removeTransport_(m.ID);
  if (m.Type === 'نقل') {
    adjustStock_(m.Material_ID, m.From_Warehouse, num_(m.Qty_Sent));
    adjustStock_(m.Material_ID, m.To_Warehouse, -num_(m.Qty_Received));
  } else {
    adjustStock_(m.Material_ID, m.From_Warehouse, num_(m.Waste_Qty));
  }
  deleteRow_('StockMoves', findById_('StockMoves', m.ID)._row);
}

function deleteStockMove_(data, user) {
  const m = findById_('StockMoves', data.id);
  if (!m) throw new Error('الحركة غير موجودة');
  audit_(user, 'حذف', 'StockMoves', m.ID, m, null);
  removeStockMove_(m);
  return { success: true };
}

/* ====================== الفرز: خام مخلوط → أصناف مفروزة + هالك ====================== */

function sortRows_(batchId) {
  return readSheet_('Sorts').filter(r => String(r.Batch_ID) === String(batchId));
}

function sortInput_(rows) {
  const raw = rows.find(r => r.Role === 'خام');
  return {
    Warehouse_ID: raw.Warehouse_ID, Material_ID: raw.Material_ID, Qty: raw.Qty, Date: raw.Date, Notes: raw.Notes,
    Waste_Qty: raw.Waste_Qty,
    outputs: rows.filter(r => r.Role === 'ناتج').map(r => ({ Material_ID: r.Material_ID, Qty: r.Qty, Value: r.Value }))
  };
}

function saveSort_(data, user) {
  if (!data.ID) return createSort_(data, user, {});
  const old = sortRows_(data.ID);
  if (!old.length) throw new Error('عملية الفرز غير موجودة (ربما تم إقفال فترتها)');
  const oldInput = sortInput_(old);
  removeSort_(old);
  try {
    const res = createSort_(data, user, { id: data.ID, user: old[0].User, editedBy: user.username });
    audit_(user, 'تعديل', 'Sorts', data.ID, old, sortRows_(data.ID));
    return res;
  } catch (e) {
    createSort_(oldInput, { username: old[0].User, role: 'admin' }, { id: data.ID, user: old[0].User, editedBy: old[0].Edited_By, editedAt: old[0].Edited_At });
    throw e;
  }
}

function createSort_(data, user, opts) {
  const wh = resolveWarehouse_(data.Warehouse_ID);
  checkWh_(user, wh.ID);
  const raw = findById_('Materials', data.Material_ID);
  if (!raw) throw new Error('اختر الخام المراد فرزه');
  const qty = round_(num_(data.Qty));
  if (qty <= 0) throw new Error('أدخل كمية الخام التي تم فرزها');
  const available = stockQty_(raw.ID, wh.ID);
  if (qty > available + 0.0001) throw new Error('المتاح من ' + raw.Name + ' في ' + wh.Name + ' هو ' + available + ' ' + raw.Unit + ' فقط');
  const outs = (Array.isArray(data.outputs) ? data.outputs : []).map((o, i) => {
    const mat = findById_('Materials', o.Material_ID);
    if (!mat) throw new Error('اختر الصنف في سطر الناتج ' + (i + 1));
    if (mat.ID === raw.ID) throw new Error('الناتج لا يكون نفس الخام');
    const q = round_(num_(o.Qty));
    if (q <= 0) throw new Error('الكمية في سطر الناتج ' + (i + 1) + ' (' + mat.Name + ') يجب أن تكون أكبر من صفر');
    const v = round_(num_(o.Value), 2);
    if (v < 0) throw new Error('القيمة غير صالحة في سطر الناتج ' + (i + 1));
    return { mat: mat, qty: q, value: v };
  });
  if (!outs.length) throw new Error('أضف صنفاً ناتجاً واحداً على الأقل');
  const sameUnit = outs.filter(o => clean_(o.mat.Unit) === clean_(raw.Unit)).reduce((s, o) => s + o.qty, 0);
  const autoWaste = round_(qty - sameUnit);
  if (outs.every(o => clean_(o.mat.Unit) === clean_(raw.Unit)) && autoWaste < -0.0001) throw new Error('كمية الناتج أكبر من كمية الخام');
  const waste = data.Waste_Qty === '' || data.Waste_Qty === undefined || data.Waste_Qty === null ? Math.max(autoWaste, 0) : round_(num_(data.Waste_Qty));
  if (waste < 0) throw new Error('كمية الهالك غير صالحة');

  const avg = num_(raw.Avg_Cost) || num_(raw.Buy_Price);
  const batch = opts.id || newId_('SRT');
  const date = dateOf_(data.Date);
  const notes = clean_(data.Notes);
  const created = [];
  const row = (i, role, mat, q, v, w) => {
    const obj = { ID: batch + '-' + i, Batch_ID: batch, Date: date, Role: role, Material_ID: mat.ID, Material_Name: mat.Name, Warehouse_ID: wh.ID, Qty: q, Value: v, Waste_Qty: w, Notes: notes, User: opts.user || user.username };
    if (opts.editedBy) { obj.Edited_By = opts.editedBy; obj.Edited_At = opts.editedAt || new Date(); }
    appendObj_('Sorts', obj);
    created.push(obj);
  };
  try {
    adjustStock_(raw.ID, wh.ID, -qty);
    row(0, 'خام', raw, qty, round_(qty * avg, 2), waste);
    outs.forEach((o, i) => {
      const mat = findById_('Materials', o.mat.ID);
      const mAvg = num_(mat.Avg_Cost) || num_(mat.Buy_Price);
      const base = Math.max(num_(mat.Stock), 0);
      updateRow_('Materials', mat._row, { Avg_Cost: round_((base * mAvg + o.value) / (base + o.qty), 4) });
      adjustStock_(mat.ID, wh.ID, o.qty);
      row(i + 1, 'ناتج', mat, o.qty, o.value, '');
    });
  } catch (e) {
    removeSort_(created.map(c => findById_('Sorts', c.ID)).filter(Boolean));
    throw e;
  }
  return { success: true, id: batch };
}

function removeSort_(rows) {
  rows.slice().reverse().forEach(r => {
    const mat = findById_('Materials', r.Material_ID);
    const whId = clean_(r.Warehouse_ID) || mainWarehouseId_();
    if (mat) {
      if (r.Role === 'ناتج') {
        const stock = num_(mat.Stock), q = num_(r.Qty), remaining = stock - q;
        if (remaining > 0) updateRow_('Materials', mat._row, { Avg_Cost: round_(Math.max(stock * num_(mat.Avg_Cost) - num_(r.Value), 0) / remaining, 4) });
        adjustStock_(mat.ID, whId, -q);
      } else {
        adjustStock_(mat.ID, whId, num_(r.Qty));
      }
    }
    deleteRow_('Sorts', findById_('Sorts', r.ID)._row);
  });
}

function deleteSort_(id, user) {
  let rows = sortRows_(id);
  if (!rows.length) { const r = findById_('Sorts', id); if (r) rows = sortRows_(r.Batch_ID); }
  if (!rows.length) throw new Error('عملية الفرز غير موجودة');
  audit_(user, 'حذف', 'Sorts', rows[0].Batch_ID, rows, null);
  removeSort_(rows);
  return { success: true };
}

/* ====================== حفظ / تعديل سجل بسيط ====================== */

/* ====================== مصاريف النقل المرتبطة بفاتورة أو نقل بين المخازن ====================== */

/** يحسب ويتحقق من بيانات مصاريف النقل قبل أي كتابة (null = لا يوجد نقل) */
function transportInput_(t, qty, wh, user, allowInCost) {
  if (!t) return null;
  const mode = ['unit', 'ton'].indexOf(t.Mode) >= 0 ? t.Mode : 'fixed';
  const rate = round_(num_(t.Rate), 4);
  const amount = mode === 'fixed' ? round_(num_(t.Amount), 2) : round_(rate * num_(qty) / (mode === 'ton' ? 1000 : 1), 2);
  if (amount <= 0) return null;
  const credit = t.Credit === true || t.Credit === 'نعم';
  const party = clean_(t.Party);
  if (credit && !party) throw new Error('اكتب اسم الناقل لتسجيل مصاريف النقل آجلاً على حسابه');
  let money = { Cashbox_ID: '', Advance_Holder: '', Partner_ID: '' };
  if (!credit) { money = resolveMoney_(t, wh, true, true); checkMoney_(user, money); }
  return { amount: amount, mode: mode, rate: mode === 'fixed' ? '' : rate, credit: credit, party: party, inCost: !!(allowInCost && (t.In_Cost === true || t.In_Cost === 'نعم')), money: money, wh: wh.ID };
}

function addTransport_(tr, refId, date, desc, opts, user) {
  if (tr.party) ensureParty_(tr.party, 'مورد');
  appendObj_('Expenses', {
    ID: newId_('EXP'), Date: date, Category: 'نقل', Description: desc, Amount: tr.amount, Notes: '', User: opts.user || user.username,
    Cashbox_ID: tr.money.Cashbox_ID, Advance_Holder: tr.money.Advance_Holder, Partner_ID: tr.money.Partner_ID, Warehouse_ID: tr.wh,
    Ref_ID: refId, Party: tr.party, Credit: tr.credit ? 'نعم' : '', In_Cost: tr.inCost ? 'نعم' : '', Rate_Mode: tr.mode, Rate: tr.rate
  });
}

function transportOf_(refId) {
  const e = readSheet_('Expenses').find(x => String(x.Ref_ID || '') === String(refId));
  if (!e) return null;
  return { Mode: e.Rate_Mode || 'fixed', Rate: e.Rate, Amount: e.Amount, Party: e.Party, Credit: e.Credit === 'نعم', In_Cost: e.In_Cost === 'نعم',
    Cashbox_ID: e.Cashbox_ID, Advance_Holder: e.Advance_Holder, Partner_ID: e.Partner_ID };
}

function removeTransport_(refId) {
  readSheet_('Expenses').filter(x => String(x.Ref_ID || '') === String(refId)).reverse().forEach(x => deleteRow_('Expenses', x._row));
}

function notLinked_(id) {
  const e = findById_('Expenses', id);
  if (e && clean_(e.Ref_ID)) throw new Error('هذا مصروف نقل مرتبط بفاتورة أو حركة نقل، عدّله أو احذفه من الفاتورة / الحركة نفسها');
}

function upsert_(sheetName, data, obj, prefix, user) {
  if (data.ID) {
    const old = findById_(sheetName, data.ID);
    if (!old) throw new Error('السجل غير موجود (ربما تم إقفال فترته)');
    obj.Edited_By = user.username;
    obj.Edited_At = new Date();
    updateRow_(sheetName, old._row, obj);
    audit_(user, 'تعديل', sheetName, old.ID, old, findById_(sheetName, old.ID));
    return { success: true, id: old.ID };
  }
  obj.ID = newId_(prefix);
  obj.User = user.username;
  appendObj_(sheetName, obj);
  return { success: true, id: obj.ID };
}

/* ====================== النقدية ====================== */

function savePayment_(data, user) {
  const party = clean_(data.Party);
  const amount = round_(num_(data.Amount), 2);
  if (!party) throw new Error('اختر الطرف');
  if (amount <= 0) throw new Error('أدخل المبلغ');
  const type = data.Type === 'صرف' ? 'صرف' : 'قبض';
  const money = resolveMoney_(data, null, type === 'صرف', true);
  checkMoney_(user, money);
  ensureParty_(party, type === 'صرف' ? 'مورد' : 'عميل');
  return upsert_('Payments', data, { Date: dateOf_(data.Date), Party: party, Type: type, Amount: amount, Notes: clean_(data.Notes), Cashbox_ID: money.Cashbox_ID, Advance_Holder: money.Advance_Holder, Partner_ID: money.Partner_ID }, 'PAY', user);
}

function saveExpense_(data, user) {
  if (data.ID) notLinked_(data.ID);
  const desc = clean_(data.Description);
  const category = clean_(data.Category);
  const amount = round_(num_(data.Amount), 2);
  if (!desc && !category) throw new Error('أدخل التصنيف أو البيان');
  if (amount <= 0) throw new Error('أدخل المبلغ');
  const money = resolveMoney_(data, null, true, true);
  checkMoney_(user, money);
  let whId = clean_(data.Warehouse_ID);
  if (!whId && money.Cashbox_ID) {
    const cb = findById_('Cashboxes', money.Cashbox_ID);
    whId = cb ? clean_(cb.Warehouse_ID) : '';
  }
  return upsert_('Expenses', data, { Date: dateOf_(data.Date), Category: category, Description: desc || category, Amount: amount, Notes: clean_(data.Notes), Cashbox_ID: money.Cashbox_ID, Advance_Holder: money.Advance_Holder, Partner_ID: money.Partner_ID, Warehouse_ID: whId }, 'EXP', user);
}

function saveCashTransfer_(data, user) {
  const from = clean_(data.From_Cashbox), to = clean_(data.To_Cashbox);
  const amount = round_(num_(data.Amount), 2);
  if (!from || !to || from === to) throw new Error('اختر خزنتين مختلفتين');
  if (!findById_('Cashboxes', from) || !findById_('Cashboxes', to)) throw new Error('الخزنة غير موجودة');
  if (amount <= 0) throw new Error('أدخل المبلغ');
  checkMoney_(user, { Cashbox_ID: from, Advance_Holder: '' });
  return upsert_('CashTransfers', data, { Date: dateOf_(data.Date), From_Cashbox: from, To_Cashbox: to, Amount: amount, Notes: clean_(data.Notes) }, 'CT', user);
}

function saveAdvance_(data, user) {
  const holder = clean_(data.Holder);
  const amount = round_(num_(data.Amount), 2);
  if (!holder) throw new Error('أدخل اسم المحاسب / المستلم');
  if (amount <= 0) throw new Error('أدخل المبلغ');
  const type = data.Type === 'رد' ? 'رد' : 'صرف';
  const cbId = clean_(data.Cashbox_ID) || generalCashboxId_();
  if (!findById_('Cashboxes', cbId)) throw new Error('الخزنة غير موجودة');
  if (user.role !== 'admin' && holder !== user.username) checkMoney_(user, { Cashbox_ID: cbId, Advance_Holder: '' });
  return upsert_('Advances', data, { Date: dateOf_(data.Date), Holder: holder, Type: type, Cashbox_ID: cbId, Amount: amount, Notes: clean_(data.Notes) }, 'ADV', user);
}

/* ====================== العمال والرواتب والحضور ====================== */

function saveWorker_(data) {
  const name = clean_(data.Name);
  if (!name) throw new Error('أدخل اسم العامل');
  const all = readSheet_('Workers');
  const existing = data.ID ? all.find(w => w.ID === data.ID) : null;
  if (all.some(w => clean_(w.Name) === name && (!existing || w.ID !== existing.ID))) throw new Error('يوجد عامل بنفس الاسم');
  const obj = {
    Name: name, Job: clean_(data.Job), Warehouse_ID: clean_(data.Warehouse_ID), Phone: clean_(data.Phone),
    Pay_Type: ['يومي', 'أسبوعي'].indexOf(data.Pay_Type) >= 0 ? data.Pay_Type : 'شهري', Rate: num_(data.Rate),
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

function deleteWorker_(data, user) {
  if (readSheet_('WorkerTx').some(t => String(t.Worker_ID) === String(data.id))) throw new Error('لا يمكن حذف عامل له حركات، يمكنك إيقافه بدلاً من ذلك');
  return deleteById_('Workers', data.id, user);
}

function saveWorkerTx_(data, user) {
  const worker = findById_('Workers', data.Worker_ID);
  if (!worker) throw new Error('اختر العامل');
  if (worker.Warehouse_ID) checkWh_(user, worker.Warehouse_ID);
  const type = ['سلفة', 'حافز', 'خصم', 'راتب'].indexOf(data.Type) >= 0 ? data.Type : '';
  if (!type) throw new Error('نوع الحركة غير صالح');
  const obj = {
    Date: dateOf_(data.Date), Worker_ID: worker.ID, Type: type, Period: clean_(data.Period),
    Days: '', Gross: '', Amount: round_(num_(data.Amount), 2), Cashbox_ID: '', Advance_Holder: '',
    Warehouse_ID: clean_(worker.Warehouse_ID), Notes: clean_(data.Notes)
  };
  if (type === 'راتب') {
    obj.Days = worker.Pay_Type !== 'شهري' && data.Days !== '' && data.Days !== undefined ? num_(data.Days) : '';
    obj.Gross = round_(num_(data.Gross), 2);
    if (obj.Gross < 0 || obj.Amount < 0) throw new Error('المبالغ غير صالحة');
    if (!obj.Period) throw new Error('حدد فترة الراتب (الشهر أو الأسبوع)');
  } else if (obj.Amount <= 0) {
    throw new Error('أدخل المبلغ');
  }
  if (type === 'سلفة' || type === 'راتب') {
    const money = resolveMoney_(data, null, true);
    checkMoney_(user, money);
    obj.Cashbox_ID = money.Cashbox_ID;
    obj.Advance_Holder = money.Advance_Holder;
  }
  return upsert_('WorkerTx', data, obj, 'WT', user);
}

function payPayroll_(data, user) {
  const items = Array.isArray(data.items) ? data.items : [];
  if (!items.length) throw new Error('لا يوجد عمال محددين');
  const period = clean_(data.Period);
  if (!period) throw new Error('حدد فترة الرواتب');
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
      Days: w.Pay_Type !== 'شهري' && it.Days !== '' && it.Days !== undefined ? num_(it.Days) : '', Gross: round_(num_(it.Gross), 2), Amount: round_(num_(it.Amount), 2),
      Cashbox_ID: money.Cashbox_ID, Advance_Holder: money.Advance_Holder, Warehouse_ID: clean_(w.Warehouse_ID),
      Notes: clean_(it.Notes || data.Notes), User: user.username
    });
  });
  return { success: true, count: items.length };
}

/** تسجيل حضور يوم: { Day: 'yyyy-mm-dd', items: [{Worker_ID, Status}] } */
function saveAttendance_(data, user) {
  const day = clean_(data.Day);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('حدد اليوم');
  const items = Array.isArray(data.items) ? data.items : [];
  const date = dayOf_(day);
  const sameDay = d => { const x = new Date(d); return x.getFullYear() === date.getFullYear() && x.getMonth() === date.getMonth() && x.getDate() === date.getDate(); };
  items.forEach(it => {
    const w = findById_('Workers', it.Worker_ID);
    if (!w) throw new Error('عامل غير موجود');
    if (w.Warehouse_ID) checkWh_(user, w.Warehouse_ID);
    const status = STATUS_DAYS[it.Status] !== undefined ? it.Status : '';
    const existing = readSheet_('Attendance').find(a => String(a.Worker_ID) === String(w.ID) && sameDay(a.Date));
    if (!status) { if (existing) deleteRow_('Attendance', existing._row); return; }
    if (existing) updateRow_('Attendance', existing._row, { Status: status, User: user.username });
    else appendObj_('Attendance', { ID: newId_('AT'), Date: date, Worker_ID: w.ID, Status: status, User: user.username });
  });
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
    invalidate_(name);
  });
}

/* ====================== النسخ الاحتياطي ====================== */

function exportAll_() {
  const sheets = {};
  Object.keys(SHEETS).forEach(name => {
    if (name === 'Requests') return;
    const values = sheet_(name).getDataRange().getValues();
    const headers = values[0] || SHEETS[name];
    const rows = values.slice(1)
      .filter(r => !r.every(v => v === '' || v === null))
      .map(r => r.map(v => v instanceof Date ? v.toISOString() : v));
    sheets[name] = { headers: headers, rows: rows };
  });
  return { success: true, backup: { app: 'scrap-warehouse', schema: SCHEMA_VERSION, exported_at: new Date().toISOString(), sheets: sheets } };
}

function driveFolder_(propKey, name) {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(propKey);
  if (id) {
    try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) { /* أنشئ فولدر جديد */ }
  }
  const folder = DriveApp.createFolder(name);
  props.setProperty(propKey, folder.getId());
  return folder;
}

/** نسخة على Google Drive: ملف استرجاع JSON + ملف Excel، والاحتفاظ بآخر N نسخة */
function driveBackup_(source) {
  const folder = driveFolder_('BACKUP_FOLDER_ID', 'نسخ مخزن الخردة');
  const stamp = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd_HH-mm');
  const name = 'khorda-backup-' + stamp;
  const json = JSON.stringify(exportAll_().backup);
  folder.createFile(Utilities.newBlob(json, 'application/json', name + '.json'));
  try {
    const ss = ss_();
    const url = 'https://docs.google.com/spreadsheets/d/' + ss.getId() + '/export?format=xlsx';
    const blob = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } }).getBlob();
    folder.createFile(blob.setName(name + '.xlsx'));
  } catch (e) { /* ملف JSON يكفي للاسترجاع */ }

  const keep = Math.max(num_(settingValue_('Drive_Keep')) || 30, 1);
  const files = [];
  const it = folder.getFiles();
  while (it.hasNext()) files.push(it.next());
  const stamps = [];
  files.forEach(f => { const m = /khorda-backup-([\d_-]+)\./.exec(f.getName()); if (m && stamps.indexOf(m[1]) < 0) stamps.push(m[1]); });
  stamps.sort().reverse();
  const drop = stamps.slice(keep);
  files.forEach(f => { const m = /khorda-backup-([\d_-]+)\./.exec(f.getName()); if (m && drop.indexOf(m[1]) >= 0) f.setTrashed(true); });

  saveSetting_('Last_Drive_Backup', new Date().toISOString() + ' | ' + source);
  saveSetting_('Drive_Folder_Url', folder.getUrl());
  return { success: true, name: name, url: folder.getUrl() };
}

function settingValue_(key) {
  const s = readSheet_('Settings').find(x => x.Key === key);
  return s ? s.Value : '';
}

/** تفعيل / إيقاف النسخ اليومي التلقائي على Drive */
function setAutoBackup_(data) {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'dailyBackup') ScriptApp.deleteTrigger(t); });
  const hour = Math.min(Math.max(Math.round(num_(data.hour)), 0), 23);
  if (data.enabled) ScriptApp.newTrigger('dailyBackup').timeBased().everyDays(1).atHour(hour).create();
  saveSetting_('Auto_Backup', data.enabled ? 'نعم' : 'لا');
  saveSetting_('Backup_Hour', hour);
  saveSetting_('Drive_Keep', Math.max(Math.round(num_(data.keep)) || 30, 1));
  return { success: true };
}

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

function restoreAll_(data, user) {
  checkCode_('restore', data.code, user);
  const backup = data.backup;
  if (!backup || backup.app !== 'scrap-warehouse' || !backup.sheets) throw new Error('ملف النسخة غير صالح');
  if (!backup.sheets.Users || !(backup.sheets.Users.rows || []).length) throw new Error('النسخة لا تحتوي على مستخدمين');
  const ss = ss_();
  Object.keys(SHEETS).forEach(name => {
    if (name === 'Requests') return;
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
  resetCache_();
  PropertiesService.getScriptProperties().deleteProperty('SCHEMA_VERSION');
  setup_();
  audit_(user, 'استرجاع نسخة', 'الكل', '', null, { exported_at: backup.exported_at });
  return { success: true, exported_at: backup.exported_at };
}

/* ====================== الشركاء والقروض ====================== */
/* رصيد الشريك/المُقرض: موجب = له على الشركة ، سالب = عليه للشركة */

function savePartner_(data) {
  const name = clean_(data.Name);
  if (!name) throw new Error('أدخل الاسم');
  const kind = data.Kind === 'مُقرض' ? 'مُقرض' : 'شريك';
  const share = kind === 'شريك' ? round_(num_(data.Share), 4) : 0;
  if (share < 0 || share > 100) throw new Error('النسبة يجب أن تكون بين 0 و 100');
  const all = readSheet_('Partners');
  const existing = data.ID ? all.find(p => p.ID === data.ID) : null;
  if (all.some(p => clean_(p.Name) === name && (!existing || p.ID !== existing.ID))) throw new Error('الاسم موجود بالفعل');
  const total = all.filter(p => p.Kind === 'شريك' && (!existing || p.ID !== existing.ID)).reduce((s, p) => s + num_(p.Share), 0) + share;
  if (total > 100.0001) throw new Error('مجموع نسب الشركاء أكبر من 100%');
  const obj = { Name: name, Kind: kind, Share: share, Phone: clean_(data.Phone), Opening_Balance: round_(num_(data.Opening_Balance), 2), Notes: clean_(data.Notes) };
  if (existing) {
    if (existing.Kind !== kind && partnerUsed_(existing.ID)) throw new Error('لا يمكن تغيير النوع بعد تسجيل حركات');
    updateRow_('Partners', existing._row, obj);
    return { success: true, id: existing.ID };
  }
  obj.ID = newId_('PRT');
  obj.Created_At = new Date();
  appendObj_('Partners', obj);
  return { success: true, id: obj.ID };
}

function partnerUsed_(id) {
  return ['Transactions', 'Payments', 'Expenses', 'PartnerTx'].some(n => readSheet_(n).some(r => String(r.Partner_ID) === String(id)));
}

function deletePartner_(data, user) {
  const p = findById_('Partners', data.id);
  if (!p) throw new Error('غير موجود');
  if (partnerUsed_(p.ID) || Math.abs(num_(p.Opening_Balance)) > 0.001) throw new Error('لا يمكن الحذف: توجد حركات أو رصيد مسجل');
  return deleteById_('Partners', p.ID, user);
}

function savePartnerTx_(data, user) {
  if (data.ID) {
    const old = findById_('PartnerTx', data.ID);
    if (old && old.Type === 'أرباح') throw new Error('توزيع الأرباح لا يُعدّل، احذفه وأعد التوزيع');
    return editWithRollback_('PartnerTx', data, user, removePartnerTx_, createPartnerTx_, partnerTxInput_);
  }
  return createPartnerTx_(data, user, {});
}

function partnerTxInput_(r) {
  return { Partner_ID: r.Partner_ID, Type: r.Type, Amount: r.Amount, Cashbox_ID: r.Cashbox_ID, Material_ID: r.Material_ID, Qty: r.Qty, Warehouse_ID: r.Warehouse_ID, Date: r.Date, Notes: r.Notes };
}

function createPartnerTx_(data, user, opts) {
  const p = findById_('Partners', data.Partner_ID);
  if (!p) throw new Error('اختر الشريك / المُقرض');
  const type = ['إيداع', 'سحب', 'بضاعة'].indexOf(data.Type) >= 0 ? data.Type : '';
  if (!type) throw new Error('نوع الحركة غير صالح');
  if (type === 'بضاعة' && p.Kind !== 'شريك') throw new Error('سحب البضاعة للشركاء فقط');
  const amount = round_(num_(data.Amount), 2);
  const obj = { Date: dateOf_(data.Date), Partner_ID: p.ID, Type: type, Amount: amount, Cashbox_ID: '', Material_ID: '', Material_Name: '', Qty: '', Warehouse_ID: '', Cost_Value: '', Notes: clean_(data.Notes) };
  if (type === 'بضاعة') {
    const mat = findById_('Materials', data.Material_ID);
    if (!mat) throw new Error('اختر الصنف');
    const wh = resolveWarehouse_(data.Warehouse_ID);
    const qty = round_(num_(data.Qty));
    if (qty <= 0) throw new Error('أدخل الكمية');
    if (amount < 0) throw new Error('أدخل قيمة البضاعة');
    const available = stockQty_(mat.ID, wh.ID);
    if (qty > available + 0.0001) throw new Error('المتاح من ' + mat.Name + ' في ' + wh.Name + ' هو ' + available + ' ' + mat.Unit + ' فقط');
    const avg = num_(mat.Avg_Cost) || num_(mat.Buy_Price);
    adjustStock_(mat.ID, wh.ID, -qty);
    Object.assign(obj, { Material_ID: mat.ID, Material_Name: mat.Name, Qty: qty, Warehouse_ID: wh.ID, Cost_Value: round_(qty * avg, 2) });
  } else {
    if (amount <= 0) throw new Error('أدخل المبلغ');
    const cbId = clean_(data.Cashbox_ID) || generalCashboxId_();
    if (!findById_('Cashboxes', cbId)) throw new Error('الخزنة غير موجودة');
    obj.Cashbox_ID = cbId;
  }
  stamp_(obj, opts, 'PTX', user);
  appendObj_('PartnerTx', obj);
  return { success: true, id: obj.ID };
}

function removePartnerTx_(r) {
  if (r.Type === 'بضاعة') adjustStock_(r.Material_ID, r.Warehouse_ID, num_(r.Qty));
  deleteRow_('PartnerTx', findById_('PartnerTx', r.ID)._row);
}

function deletePartnerTx_(id, user) {
  const r = findById_('PartnerTx', id);
  if (!r) throw new Error('الحركة غير موجودة');
  if (r.Type === 'أرباح') {
    const rows = readSheet_('PartnerTx').filter(x => x.Type === 'أرباح' && String(x.Batch_ID) === String(r.Batch_ID));
    audit_(user, 'حذف', 'PartnerTx', r.Batch_ID, rows, null);
    rows.slice().reverse().forEach(x => deleteRow_('PartnerTx', findById_('PartnerTx', x.ID)._row));
    saveSetting_('Profit_Distributed_To', lastDistribution_());
    return { success: true };
  }
  audit_(user, 'حذف', 'PartnerTx', r.ID, r, null);
  removePartnerTx_(r);
  return { success: true };
}

/** آخر يوم تم توزيع أرباحه (من التوزيعات الحالية أو من فترات مقفلة) */
function lastDistribution_() {
  let last = dayKey_(settingValue_('Profit_Closed_To'));
  readSheet_('PartnerTx').filter(x => x.Type === 'أرباح').forEach(x => { const k = dayKey_(x.Period_To); if (k > last) last = k; });
  return last;
}

/** توزيع صافي ربح فترة على الشركاء حسب نسبهم */
function distributeProfit_(data, user) {
  const from = dayKey_(data.From), to = dayKey_(data.To);
  if (!from || !to || from > to) throw new Error('حدد الفترة');
  const last = lastDistribution_();
  if (last && from <= last) throw new Error('تم توزيع أرباح حتى ' + last + '، ابدأ من اليوم التالي');
  const profit = round_(num_(data.Profit), 2);
  if (!profit) throw new Error('لا يوجد ربح أو خسارة للتوزيع');
  const partners = readSheet_('Partners').filter(p => p.Kind === 'شريك' && num_(p.Share) > 0);
  if (!partners.length) throw new Error('حدد نسب الشركاء أولاً');
  const batch = newId_('DIST');
  const date = dayOf_(to);
  partners.forEach((p, i) => {
    appendObj_('PartnerTx', { ID: batch + '-' + (i + 1), Batch_ID: batch, Date: date, Partner_ID: p.ID, Type: 'أرباح', Amount: round_(profit * num_(p.Share) / 100, 2),
      Period_From: dayOf_(from), Period_To: dayOf_(to), Notes: clean_(data.Notes) || ('صافي ربح ' + from + ' إلى ' + to + ' = ' + profit + ' × ' + num_(p.Share) + '%'), User: user.username });
  });
  saveSetting_('Profit_Distributed_To', to);
  audit_(user, 'توزيع أرباح', 'PartnerTx', batch, null, { from: from, to: to, profit: profit });
  return { success: true, id: batch };
}

/* ====================== إقفال الفترة ====================== */

function closePeriod_(data, user) {
  checkCode_('close', data.code, user);
  const cutoff = new Date(data.cutoff);
  if (isNaN(cutoff)) throw new Error('تاريخ الإقفال غير صالح');
  const isOld = r => { const d = r.Date ? new Date(r.Date) : null; return !d || isNaN(d) || d <= cutoff; };

  const all = {};
  PERIOD_SHEETS.forEach(n => { all[n] = readSheet_(n).slice(); });
  const old = {};
  PERIOD_SHEETS.forEach(n => { old[n] = all[n].filter(isOld); });
  const total = PERIOD_SHEETS.reduce((s, n) => s + old[n].length, 0);
  if (!total) throw new Error('لا توجد عمليات حتى هذا التاريخ');

  const general = generalCashboxId_();
  const cbOf = r => clean_(r.Advance_Holder) || clean_(r.Partner_ID) ? '' : (clean_(r.Cashbox_ID) || general);
  const cbD = {}, partyD = {}, holderD = {}, workerD = {}, partnerD = {};
  const add = (m, k, v) => { k = clean_(k); if (!k || !v) return; m[k] = (m[k] || 0) + v; };
  // صرف: من الخزنة أو العهدة أو من جيب الشريك (يصبح له على الشركة)
  const out = (r, amount) => { if (clean_(r.Partner_ID)) add(partnerD, r.Partner_ID, amount); else if (clean_(r.Advance_Holder)) add(holderD, r.Advance_Holder, -amount); else add(cbD, cbOf(r), -amount); };
  // قبض: في الخزنة أو استلمه الشريك لحسابه (يصبح عليه للشركة)
  const inn = (r, amount) => { if (clean_(r.Partner_ID)) add(partnerD, r.Partner_ID, -amount); else add(cbD, cbOf(r), amount); };

  const materials = {};
  readSheet_('Materials').forEach(m => { materials[m.ID] = m; });
  const S = {
    sales: { count: 0, invoices: 0, total: 0, paid: 0, cost: 0, profit: 0 },
    purchases: { count: 0, invoices: 0, total: 0, paid: 0 },
    payments: { receiptsCount: 0, receipts: 0, paymentsCount: 0, payments: 0 },
    expenses: { count: 0, total: 0, byCategory: {} },
    salaries: { count: 0, cost: 0, paid: 0, loans: 0 },
    waste: { count: 0, value: 0 },
    transfers: { count: 0, total: 0 },
    advances: { issued: 0, returned: 0 },
    sorting: { count: 0, inputQty: 0, inputCost: 0, outputValue: 0, wasteQty: 0, gain: 0 },
    partners: { deposits: 0, withdrawals: 0, paidForCompany: 0, collected: 0, goodsValue: 0, goodsCost: 0, distributed: 0 },
    attendance: old.Attendance.length,
    byMaterial: {},
    records: {}
  };
  PERIOD_SHEETS.forEach(n => { S.records[n] = old[n].length; });
  const matRow = (id, name) => {
    const key = (materials[id] && materials[id].Name) || name || id;
    return S.byMaterial[key] || (S.byMaterial[key] = { buyQty: 0, buyValue: 0, sellQty: 0, sellValue: 0, wasteQty: 0, unit: materials[id] ? materials[id].Unit : '' });
  };
  let firstDate = null;
  const seen = d => { const x = new Date(d); if (!isNaN(x) && (!firstDate || x < firstDate)) firstDate = x; };
  const invSeen = {};

  old.Transactions.forEach(t => {
    seen(t.Date);
    const paid = num_(t.Paid), tot = num_(t.Total), due = tot - paid;
    const mr = matRow(t.Material_ID, t.Material_Name);
    const inv = String(t.Invoice_ID || t.ID);
    const firstLine = !invSeen[inv];
    invSeen[inv] = true;
    if (t.Type === 'بيع') {
      inn(t, paid);
      if (clean_(t.Partner_ID)) S.partners.collected += paid;
      add(partyD, t.Party, due);
      S.sales.count++; S.sales.total += tot; S.sales.paid += paid; S.sales.cost += num_(t.Cost_Total);
      if (firstLine) S.sales.invoices++;
      mr.sellQty += num_(t.Qty); mr.sellValue += tot;
    } else {
      out(t, paid);
      if (clean_(t.Partner_ID)) S.partners.paidForCompany += paid;
      add(partyD, t.Party, -due);
      S.purchases.count++; S.purchases.total += tot; S.purchases.paid += paid;
      if (firstLine) S.purchases.invoices++;
      mr.buyQty += num_(t.Qty); mr.buyValue += tot;
    }
  });
  old.Payments.forEach(p => {
    seen(p.Date);
    const a = num_(p.Amount);
    if (clean_(p.Partner_ID)) { if (p.Type === 'قبض') S.partners.collected += a; else S.partners.paidForCompany += a; }
    if (p.Type === 'قبض') { inn(p, a); add(partyD, p.Party, -a); S.payments.receiptsCount++; S.payments.receipts += a; }
    else { out(p, a); add(partyD, p.Party, a); S.payments.paymentsCount++; S.payments.payments += a; }
  });
  old.Expenses.forEach(e => {
    seen(e.Date);
    const a = num_(e.Amount);
    // آجل على الناقل: يصبح له على الشركة بدل خروجه من الخزنة
    if (e.Credit === 'نعم') add(partyD, e.Party, -a); else out(e, a);
    if (clean_(e.Partner_ID) && e.Credit !== 'نعم') S.partners.paidForCompany += a;
    // نقل محمّل على تكلفة البضاعة: يظهر في تكلفة المبيعات وليس في المصروفات
    if (e.In_Cost === 'نعم') { S.expenses.inCost = (S.expenses.inCost || 0) + a; return; }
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
    else add(holderD, a.Holder, amt);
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
  const batches = {};
  old.Sorts.forEach(r => {
    seen(r.Date);
    batches[r.Batch_ID] = true;
    if (r.Role === 'خام') { S.sorting.inputQty += num_(r.Qty); S.sorting.inputCost += num_(r.Value); S.sorting.wasteQty += num_(r.Waste_Qty); }
    else S.sorting.outputValue += num_(r.Value);
  });
  S.sorting.count = Object.keys(batches).length;
  S.sorting.gain = S.sorting.outputValue - S.sorting.inputCost;
  let distTo = dayKey_(settingValue_('Profit_Closed_To'));
  old.PartnerTx.forEach(r => {
    seen(r.Date);
    const a = num_(r.Amount);
    const cb = clean_(r.Cashbox_ID) || general;
    if (r.Type === 'إيداع') { add(cbD, cb, a); add(partnerD, r.Partner_ID, a); S.partners.deposits += a; }
    else if (r.Type === 'سحب') { add(cbD, cb, -a); add(partnerD, r.Partner_ID, -a); S.partners.withdrawals += a; }
    else if (r.Type === 'بضاعة') { add(partnerD, r.Partner_ID, -a); S.partners.goodsValue += a; S.partners.goodsCost += num_(r.Cost_Value); }
    else if (r.Type === 'أرباح') { add(partnerD, r.Partner_ID, a); S.partners.distributed += a; const k = dayKey_(r.Period_To); if (k > distTo) distTo = k; }
  });
  S.sales.profit = S.sales.total - S.sales.cost;
  S.netProfit = S.sales.profit - S.expenses.total - S.salaries.cost - S.waste.value + S.sorting.gain + S.partners.goodsValue - S.partners.goodsCost;

  const balances = { cashboxes: {}, parties: {}, holders: {}, workers: {}, partners: {} };
  readSheet_('Cashboxes').slice().forEach(c => {
    if (cbD[c.ID]) updateRow_('Cashboxes', c._row, { Opening_Balance: round_(num_(c.Opening_Balance) + cbD[c.ID], 2) });
    balances.cashboxes[c.Name] = round_(num_(c.Opening_Balance) + (cbD[c.ID] || 0), 2);
  });
  Object.keys(partyD).forEach(name => {
    const d = round_(partyD[name], 2);
    if (!d) return;
    const p = readSheet_('Parties').find(x => clean_(x.Name) === name);
    if (p) updateRow_('Parties', p._row, { Opening_Balance: round_(num_(p.Opening_Balance) + d, 2) });
    else appendObj_('Parties', { ID: newId_('C'), Name: name, Phone: '', Kind: d > 0 ? 'عميل' : 'مورد', Notes: '', Created_At: new Date(), Opening_Balance: d });
    balances.parties[name] = d;
  });
  readSheet_('Workers').slice().forEach(w => {
    if (workerD[w.ID]) updateRow_('Workers', w._row, { Opening_Balance: round_(num_(w.Opening_Balance) + workerD[w.ID], 2) });
  });
  readSheet_('Partners').slice().forEach(p => {
    const bal = round_(num_(p.Opening_Balance) + (partnerD[p.ID] || 0), 2);
    if (partnerD[p.ID]) updateRow_('Partners', p._row, { Opening_Balance: bal });
    if (bal || partnerD[p.ID]) balances.partners[p.Name] = bal;
  });
  if (distTo) saveSetting_('Profit_Closed_To', distTo);

  PERIOD_SHEETS.forEach(n => {
    if (old[n].length) rewriteRows_(n, all[n].filter(r => !isOld(r)));
  });
  Object.keys(holderD).forEach(h => {
    const d = round_(holderD[h], 2);
    if (!d) return;
    appendObj_('Advances', { ID: newId_('ADV'), Date: cutoff, Holder: h, Type: 'افتتاحي', Cashbox_ID: '', Amount: d, Notes: 'رصيد مُرحّل من إقفال ' + Utilities.formatDate(cutoff, tz_(), 'yyyy-MM-dd'), User: user.username });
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
  audit_(user, 'إقفال فترة', 'الكل', id, null, { cutoff: S.cutoff, records: S.records });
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
