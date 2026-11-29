/**
 * نظام إدارة مخزن الخردة - الباك اند (Google Apps Script)
 * ------------------------------------------------------------
 * طريقة التركيب:
 * 1) أنشئ Google Sheet جديد  ->  Extensions  ->  Apps Script
 * 2) امسح الكود الموجود والصق هذا الملف بالكامل ثم احفظ.
 * 3) Deploy -> New deployment -> Web app
 *      Execute as: Me
 *      Who has access: Anyone
 * 4) انسخ رابط الـ Web app (ينتهي بـ /exec) وضعه في التطبيق من شاشة الإعدادات.
 * 5) أول دخول: المستخدم admin وكلمة المرور admin  (غيّرها فوراً من الإعدادات).
 *
 * الشيتات تُنشأ تلقائياً عند أول طلب.
 */

const SHEETS = {
  Materials:    ['ID', 'Name', 'Unit', 'Buy_Price', 'Sell_Price', 'Stock', 'Avg_Cost', 'Min_Stock', 'Notes', 'Created_At'],
  Transactions: ['ID', 'Date', 'Type', 'Party', 'Material_ID', 'Material_Name', 'Gross', 'Tare', 'Qty', 'Unit_Price', 'Total', 'Paid', 'Cost_Total', 'Notes', 'User'],
  Payments:     ['ID', 'Date', 'Party', 'Type', 'Amount', 'Notes', 'User'],
  Expenses:     ['ID', 'Date', 'Description', 'Amount', 'Notes', 'User'],
  Parties:      ['ID', 'Name', 'Phone', 'Kind', 'Notes', 'Created_At'],
  Users:        ['Username', 'Password_Hash', 'Role', 'Created_At'],
  Settings:     ['Key', 'Value']
};

const TOKEN_DAYS = 30;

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

    // إجراءات لا تحتاج تسجيل دخول
    if (action === 'ping') return json_({ success: true, message: 'تم الاتصال بنجاح', time: new Date().toISOString() });
    if (action === 'login') return json_(login_(data));

    // التحقق من التوكن
    const user = verifyToken_(req.token);
    if (!user) return json_({ success: false, error: 'انتهت الجلسة، سجّل الدخول مرة أخرى', authError: true });

    const handlers = {
      getAllData:        () => getAllData_(user),
      saveMaterial:      () => (requireAdmin_(user), saveMaterial_(data)),
      deleteMaterial:    () => (requireAdmin_(user), deleteMaterial_(data)),
      saveTransaction:   () => saveTransaction_(data, user),
      deleteTransaction: () => (requireAdmin_(user), deleteTransaction_(data)),
      savePayment:       () => savePayment_(data, user),
      deletePayment:     () => (requireAdmin_(user), deleteById_('Payments', data.id)),
      saveExpense:       () => saveExpense_(data, user),
      deleteExpense:     () => (requireAdmin_(user), deleteById_('Expenses', data.id)),
      saveParty:         () => saveParty_(data),
      deleteParty:       () => (requireAdmin_(user), deleteById_('Parties', data.id)),
      saveSetting:       () => (requireAdmin_(user), saveSetting_(data.key, data.value)),
      addUser:           () => (requireAdmin_(user), addUser_(data)),
      deleteUser:        () => (requireAdmin_(user), deleteUser_(data, user)),
      changePassword:    () => changePassword_(data, user)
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

function ss_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function sheet_(name) {
  return ss_().getSheetByName(name);
}

function setup_() {
  const ss = ss_();
  Object.keys(SHEETS).forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
      sh.getRange(1, 1, 1, SHEETS[name].length).setValues([SHEETS[name]]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
  });
  const users = sheet_('Users');
  if (users.getLastRow() < 2) {
    users.appendRow(['admin', hash_('admin'), 'admin', new Date()]);
  }
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('TOKEN_SECRET')) {
    props.setProperty('TOKEN_SECRET', Utilities.getUuid() + Utilities.getUuid());
  }
}

function readSheet_(name) {
  const sh = sheet_(name);
  const values = sh.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0];
  return values.slice(1).map((row, i) => {
    const obj = { _row: i + 2 };
    headers.forEach((h, j) => {
      let v = row[j];
      if (v instanceof Date) v = v.toISOString();
      obj[h] = v;
    });
    return obj;
  });
}

function appendObj_(name, obj) {
  const headers = SHEETS[name];
  sheet_(name).appendRow(headers.map(h => obj[h] === undefined ? '' : obj[h]));
}

function updateRow_(name, rowNum, obj) {
  const headers = SHEETS[name];
  const sh = sheet_(name);
  const current = sh.getRange(rowNum, 1, 1, headers.length).getValues()[0];
  const next = headers.map((h, j) => obj[h] === undefined ? current[j] : obj[h]);
  sh.getRange(rowNum, 1, 1, headers.length).setValues([next]);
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

/* ====================== المصادقة ====================== */

function hash_(text) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'scrap::' + text, Utilities.Charset.UTF_8);
  return bytes.map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}

function sign_(payload) {
  const secret = PropertiesService.getScriptProperties().getProperty('TOKEN_SECRET');
  const sig = Utilities.computeHmacSha256Signature(payload, secret);
  return Utilities.base64EncodeWebSafe(sig);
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
  // التأكد أن المستخدم مازال موجوداً
  const u = findById_('Users', data.u, 'Username');
  if (!u) return null;
  return { username: u.Username, role: u.Role };
}

function requireAdmin_(user) {
  if (user.role !== 'admin') throw new Error('هذه العملية متاحة للمدير فقط');
}

function login_(data) {
  const username = clean_(data.username);
  const u = findById_('Users', username, 'Username');
  if (!u || u.Password_Hash !== hash_(clean_(data.password))) {
    return { success: false, error: 'اسم المستخدم أو كلمة المرور غير صحيحة' };
  }
  return { success: true, user: { username: u.Username, role: u.Role }, token: makeToken_(u.Username, u.Role) };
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
  const result = {
    success: true,
    Materials: strip_(readSheet_('Materials')),
    Transactions: strip_(readSheet_('Transactions')),
    Payments: strip_(readSheet_('Payments')),
    Expenses: strip_(readSheet_('Expenses')),
    Parties: strip_(readSheet_('Parties')),
    Settings: strip_(readSheet_('Settings')),
    Users: []
  };
  if (user.role === 'admin') {
    result.Users = readSheet_('Users').map(u => ({ Username: u.Username, Role: u.Role }));
  }
  return result;
}

/* ====================== الأصناف ====================== */

function saveMaterial_(data) {
  const name = clean_(data.Name);
  if (!name) throw new Error('أدخل اسم الصنف');
  const existing = data.ID ? findById_('Materials', data.ID) : null;
  const dup = readSheet_('Materials').find(m => clean_(m.Name) === name && (!existing || m.ID !== existing.ID));
  if (dup) throw new Error('يوجد صنف بنفس الاسم');

  const obj = {
    Name: name,
    Unit: clean_(data.Unit) || 'كجم',
    Buy_Price: num_(data.Buy_Price),
    Sell_Price: num_(data.Sell_Price),
    Min_Stock: num_(data.Min_Stock),
    Notes: clean_(data.Notes)
  };
  if (existing) {
    // تعديل المخزون يدوياً (جرد) متاح للمدير
    if (data.Stock !== undefined && data.Stock !== '') obj.Stock = num_(data.Stock);
    updateRow_('Materials', existing._row, obj);
    return { success: true, id: existing.ID };
  }
  obj.ID = newId_('M');
  obj.Stock = num_(data.Stock);
  obj.Avg_Cost = num_(data.Buy_Price);
  obj.Created_At = new Date();
  appendObj_('Materials', obj);
  return { success: true, id: obj.ID };
}

function deleteMaterial_(data) {
  const used = readSheet_('Transactions').some(t => String(t.Material_ID) === String(data.id));
  if (used) throw new Error('لا يمكن حذف صنف له حركات مسجلة');
  return deleteById_('Materials', data.id);
}

/* ====================== الحركات (شراء / بيع) ====================== */

function saveTransaction_(data, user) {
  const type = data.Type === 'بيع' ? 'بيع' : 'شراء';
  const mat = findById_('Materials', data.Material_ID);
  if (!mat) throw new Error('اختر الصنف');

  const gross = num_(data.Gross);
  const tare = num_(data.Tare);
  let qty = num_(data.Qty);
  if (gross > 0) qty = gross - tare;
  qty = round_(qty);
  if (qty <= 0) throw new Error('الكمية / الوزن الصافي يجب أن يكون أكبر من صفر');

  const price = num_(data.Unit_Price);
  if (price < 0) throw new Error('السعر غير صالح');
  const total = round_(qty * price, 2);
  const paid = data.Paid === '' || data.Paid === undefined || data.Paid === null ? total : round_(num_(data.Paid), 2);

  const stock = num_(mat.Stock);
  const avg = num_(mat.Avg_Cost) || num_(mat.Buy_Price);
  let costTotal = 0;
  const upd = {};

  if (type === 'شراء') {
    const newStock = stock + qty;
    upd.Avg_Cost = newStock > 0 ? round_(((Math.max(stock, 0) * avg) + total) / (Math.max(stock, 0) + qty), 4) : price;
    upd.Stock = round_(newStock);
    upd.Buy_Price = price;
    costTotal = total;
  } else {
    if (qty > stock + 0.0001 && !data.allowNegative) {
      throw new Error('الكمية المتاحة من ' + mat.Name + ' هي ' + stock + ' ' + mat.Unit + ' فقط');
    }
    upd.Stock = round_(stock - qty);
    costTotal = round_(qty * avg, 2);
  }
  updateRow_('Materials', mat._row, upd);

  const party = clean_(data.Party) || (type === 'شراء' ? 'مورد نقدي' : 'عميل نقدي');
  ensureParty_(party, type === 'شراء' ? 'مورد' : 'عميل');

  const obj = {
    ID: newId_(type === 'شراء' ? 'P' : 'S'),
    Date: data.Date ? new Date(data.Date) : new Date(),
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
    User: user.username
  };
  appendObj_('Transactions', obj);
  return { success: true, id: obj.ID };
}

function deleteTransaction_(data) {
  const t = findById_('Transactions', data.id);
  if (!t) throw new Error('الحركة غير موجودة');
  const mat = findById_('Materials', t.Material_ID);
  if (mat) {
    const qty = num_(t.Qty);
    const stock = num_(mat.Stock);
    if (t.Type === 'شراء') {
      const remaining = stock - qty;
      const upd = { Stock: round_(remaining) };
      if (remaining > 0) {
        const value = stock * num_(mat.Avg_Cost) - num_(t.Total);
        upd.Avg_Cost = round_(Math.max(value, 0) / remaining, 4);
      }
      updateRow_('Materials', mat._row, upd);
    } else {
      updateRow_('Materials', mat._row, { Stock: round_(stock + qty) });
    }
  }
  sheet_('Transactions').deleteRow(t._row);
  return { success: true };
}

/* ====================== المدفوعات والمصروفات ====================== */

function savePayment_(data, user) {
  const party = clean_(data.Party);
  const amount = round_(num_(data.Amount), 2);
  if (!party) throw new Error('اختر الطرف');
  if (amount <= 0) throw new Error('أدخل المبلغ');
  const type = data.Type === 'صرف' ? 'صرف' : 'قبض';
  ensureParty_(party, type === 'صرف' ? 'مورد' : 'عميل');
  appendObj_('Payments', { ID: newId_('PAY'), Date: data.Date ? new Date(data.Date) : new Date(), Party: party, Type: type, Amount: amount, Notes: clean_(data.Notes), User: user.username });
  return { success: true };
}

function saveExpense_(data, user) {
  const desc = clean_(data.Description);
  const amount = round_(num_(data.Amount), 2);
  if (!desc || amount <= 0) throw new Error('أدخل بيان المصروف والمبلغ');
  appendObj_('Expenses', { ID: newId_('EXP'), Date: data.Date ? new Date(data.Date) : new Date(), Description: desc, Amount: amount, Notes: clean_(data.Notes), User: user.username });
  return { success: true };
}

/* ====================== العملاء والموردين ====================== */

function ensureParty_(name, kind) {
  if (name === 'مورد نقدي' || name === 'عميل نقدي') return;
  const exists = readSheet_('Parties').find(p => clean_(p.Name) === name);
  if (!exists) appendObj_('Parties', { ID: newId_('C'), Name: name, Phone: '', Kind: kind, Notes: '', Created_At: new Date() });
}

function saveParty_(data) {
  const name = clean_(data.Name);
  if (!name) throw new Error('أدخل الاسم');
  const all = readSheet_('Parties');
  const existing = data.ID ? all.find(p => p.ID === data.ID) : null;
  if (all.some(p => clean_(p.Name) === name && (!existing || p.ID !== existing.ID))) throw new Error('الاسم موجود بالفعل');
  const obj = { Name: name, Phone: clean_(data.Phone), Kind: clean_(data.Kind) || 'عميل', Notes: clean_(data.Notes) };
  if (existing) {
    // لو تغير الاسم نحدث الحركات المرتبطة
    if (clean_(existing.Name) !== name) renameParty_(clean_(existing.Name), name);
    updateRow_('Parties', existing._row, obj);
    return { success: true };
  }
  obj.ID = newId_('C');
  obj.Created_At = new Date();
  appendObj_('Parties', obj);
  return { success: true };
}

function renameParty_(oldName, newName) {
  ['Transactions', 'Payments'].forEach(name => {
    const sh = sheet_(name);
    const col = SHEETS[name].indexOf('Party') + 1;
    const last = sh.getLastRow();
    if (last < 2) return;
    const range = sh.getRange(2, col, last - 1, 1);
    const vals = range.getValues().map(r => [clean_(r[0]) === oldName ? newName : r[0]]);
    range.setValues(vals);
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
