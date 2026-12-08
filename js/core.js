const API_URL_KEY = 'scrap_api_url';
const COMPANIES_KEY = 'khorda_companies', CURRENT_KEY = 'khorda_current';
const APP_URL = 'https://sindbadmasry.github.io/Khorda/';
const APP_VERSION = '5.8.0';
const SESSION_KEY = 'scrap_session';
const XLSX_URL = 'vendor/xlsx.full.min.js';
const SHEET_LABELS = {
  Warehouses: 'المخازن', Cashboxes: 'الخزائن', Materials: 'الأصناف', Stock: 'أرصدة المخازن', Transactions: 'البيع والشراء',
  StockMoves: 'النقل والهالك والجرد', Payments: 'السندات', Expenses: 'المصروفات', Advances: 'السلف والعهد', CashTransfers: 'تحويلات الخزائن',
  Workers: 'العمال', WorkerTx: 'حركات العمال والرواتب', Attendance: 'الحضور', Parties: 'العملاء والموردين', Sorts: 'الفرز', Partners: 'الشركاء والمُقرضين', PartnerTx: 'حركات الشركاء والقروض', Prices: 'سجل الأسعار', Periods: 'الفترات المقفلة', AuditLog: 'سجل التعديلات', Users: 'المستخدمين', Settings: 'الإعدادات'
};
const EMPTY_DATA = () => ({ Warehouses: [], Cashboxes: [], Materials: [], Stock: [], Transactions: [], StockMoves: [], Payments: [], Expenses: [], Advances: [], CashTransfers: [], Workers: [], WorkerTx: [], Attendance: [], Parties: [], Sorts: [], Partners: [], PartnerTx: [], Prices: [], Periods: [], Settings: [], Users: [] });
const SHEET_AR = Object.assign({}, SHEET_LABELS, { Transactions: 'فاتورة بيع/شراء', AuditLog: 'السجل', Attendance: 'الحضور', Prices: 'الأسعار', 'الكل': 'كل البيانات' });
const STATUS_DAYS = { 'حاضر': 1, 'نصف يوم': 0.5, 'غائب': 0 };
const QUEUE_KEY = 'scrap_queue', FAILED_KEY = 'scrap_failed', CACHE_KEY = 'scrap_cache';
/* حساب مرة واحدة لكل نسخة بيانات (يُعاد عند تحميل بيانات جديدة) */
const MEMO = new Map();
function memo(key, src, fn) {
  const raw = window.Alpine && Alpine.raw ? Alpine.raw(src) : src;
  const m = MEMO.get(key);
  if (m && m.src === raw) return m.val;
  const val = fn();
  MEMO.set(key, { src: raw, val });
  return val;
}
function niceStep(raw) {
  if (!(raw > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

/* SHA-256 بديل للمتصفحات التي لا توفر crypto.subtle (صفحة غير آمنة / ملف محلي) */
function sha256Fallback(bytes) {
  const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  const H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const len = bytes.length, total = ((len + 9 + 63) >> 6) << 6;
  const m = new Uint8Array(total); m.set(bytes); m[len] = 0x80;
  const dv = new DataView(m.buffer);
  dv.setUint32(total - 8, Math.floor(len / 0x20000000)); dv.setUint32(total - 4, (len << 3) >>> 0);
  const w = new Uint32Array(64), r = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < total; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = r(w[i-15], 7) ^ r(w[i-15], 18) ^ (w[i-15] >>> 3), s1 = r(w[i-2], 17) ^ r(w[i-2], 19) ^ (w[i-2] >>> 10);
      w[i] = (w[i-16] + s0 + w[i-7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return H.map(x => x.toString(16).padStart(8, '0')).join('');
}

/* تخزين بسيط لفولدر النسخ (IndexedDB) */
const kv = {
  db() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('scrap-backup', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  },
  async get(k) { try { const db = await this.db(); return await new Promise(res => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(null); }); } catch (e) { return null; } },
  async set(k, v) { try { const db = await this.db(); await new Promise(res => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = res; }); } catch (e) {} }
};


/* أجزاء التطبيق: كل ملف في js/ يضيف دواله هنا ثم تُدمج في كائن واحد (مع الحفاظ على الـ getters) */
window.KhordaParts = window.KhordaParts || [];
function scrapApp() {
  const app = {
    loading: false, loadingText: '',
    isLoggedIn: false,
    user: { username: '', role: '' },
    token: '',
    apiUrl: '',
    defaultWh: '',
    currentTab: 'home',
    tabs: [
      { id: 'home', name: 'الرئيسية', icon: 'fa-solid fa-house' },
      { id: 'moves', name: 'الحركات', icon: 'fa-solid fa-right-left' },
      { id: 'stock', name: 'المخازن', icon: 'fa-solid fa-warehouse' },
      { id: 'cash', name: 'الخزائن', icon: 'fa-solid fa-vault' },
      { id: 'exp', name: 'المصروفات', icon: 'fa-solid fa-receipt' },
      { id: 'parties', name: 'الحسابات', icon: 'fa-solid fa-address-book' }
    ],
    data: EMPTY_DATA(),
    loginForm: { username: '', password: '' },
    filter: { from: '', to: '', wh: '' },
    toast: { show: false, message: '', type: 'ok', timer: null },
    confirmBox: { show: false, message: '', fn: null },

    txSearch: '', txFilter: 'all', matSearch: '', partySearch: '', partyFilter: 'all', stockWh: '', stockCat: '',
    expSub: 'list', expFilter: { cat: '', q: '' }, workerSearch: '', showInactive: false,

    apiModal: false,
    apiForm: { url: '', status: '', ok: false },
    invModal: { show: false }, invForm: { Source: '', lines: [], Photos: [], newPhotos: [], T: { on: false, Mode: 'fixed', Rate: '', Amount: '', Party: '', Pay: 'now', In_Cost: false, Source: '' } }, lineKey: 0,
    priceBoard: { show: false, rows: [], scalePacks: true }, priceHist: { show: false, id: '' },
    attW: { show: false, day: '', rows: [] }, auditW: { show: false, rows: [], filter: '' },
    userModal: { show: false }, queueModal: false, queue: [], failedQueue: [], online: true, flushing: false,
    hover: { daily: null, price: null }, showDailyTable: false, driveForm: { enabled: false, hour: 2, keep: 30 },
    companies: [], company: null, coScreen: false, isNative: false, updateInfo: null,
    wizard: { show: false, mode: '', name: '', adminUser: 'admin', pass: '', pass2: '', url: '', status: '', ok: false, cfg: '', cid: '' },
    ownerList: null,
    pdfW: { show: false, url: '', name: '', title: '', file: null, canShare: false },
    pickW: { show: false, q: '', rows: [] },
    qrW: { show: false, svg: '', link: '' }, scanW: { show: false, error: '' }, scanStream: null,
    localPhotos: {}, offlineSnaps: [], backupReminder: '', gdrive: { email: '', folderId: '', last: '', token: '', exp: 0 },
    moveModal: { show: false }, moveForm: { Pack_Name: '', T: { on: false, Mode: 'fixed', Rate: '', Amount: '', Party: '', Pay: 'now', In_Cost: false, Source: '' } },
    sortModal: { show: false }, sortForm: { outputs: [] },
    partnerModal: { show: false }, partnerForm: {}, ptxModal: { show: false }, ptxForm: {},
    distW: { show: false, from: '', to: '', notes: '' }, partnersReport: false,
    matModal: { show: false }, matForm: { Packages: [] },
    whModal: { show: false }, whForm: {},
    cbModal: { show: false }, cbForm: {},
    ctModal: { show: false }, ctForm: {},
    advModal: { show: false }, advForm: {},
    payModal: { show: false }, payForm: { Source: '' },
    expModal: { show: false }, expForm: { Source: '' },
    partyModal: { show: false }, partyForm: {},
    workerModal: { show: false }, workerForm: {},
    wtxModal: { show: false }, wtxForm: { Source: '' },
    salModal: { show: false }, salForm: { Source: '' },
    payroll: { show: false, Period: '', Source: '', Date: '', rows: [] },
    ledger: { show: false, kind: '', key: '' },
    periodView: null,
    closeW: { show: false, step: 1, cutoff: '', hash: '', verified: false, where: '', verifyError: '', code: '', input: '', result: null },
    restoreW: { show: false, backup: null, counts: [], error: '', code: '', input: '' },
    backupDirName: '', lastBackup: '',
    settingsForm: { Shop_Name: '', Shop_Phone: '' },
    userForm: { username: '', password: '', role: 'worker', warehouse: '', active: true },
    pwForm: { oldPassword: '', newPassword: '' },

    /* ---------- التهيئة ---------- */
    init() {
      this.isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
      this.setMonth();
      try { this.companies = JSON.parse(this.storageGet(COMPANIES_KEY) || '[]'); } catch (e) { this.companies = []; }
      // ترحيل الإعداد القديم (رابط واحد) إلى شركة أونلاين
      const oldUrl = this.storageGet(API_URL_KEY);
      if (!this.companies.length && oldUrl) {
        const id = 'c-' + Date.now().toString(36);
        let name = 'شركتي';
        try { const c = JSON.parse(this.storageGet(CACHE_KEY) || 'null'); const s = c && c.data && (c.data.Settings || []).find(x => x.Key === 'Shop_Name'); if (s && s.Value) name = s.Value; } catch (e) {}
        this.companies = [{ id, name, mode: 'online', url: oldUrl }];
        [SESSION_KEY, QUEUE_KEY, FAILED_KEY, CACHE_KEY, 'scrap_default_wh'].forEach(k => { const v = this.storageGet(k); if (v !== null) this.storageSet(k + ':' + id, v); });
        this.saveCompanies();
        this.storageSet(CURRENT_KEY, id);
      }
      kv.get('dir').then(h => { if (h) this.backupDirName = h.name; });
      this.online = navigator.onLine !== false;
      window.addEventListener('online', () => { this.online = true; this.flushQueue(); });
      window.addEventListener('offline', () => { this.online = false; });
      setInterval(() => { if (this.isLoggedIn && this.queue.length) this.flushQueue(); }, 30000);
      const cur = this.companies.find(c => c.id === this.storageGet(CURRENT_KEY)) || this.companies[0];
      if (cur) this.selectCompany(cur);
      this.handleJoinHash();
      this.checkUpdate();
    },
  };
  for (const part of window.KhordaParts) Object.defineProperties(app, Object.getOwnPropertyDescriptors(part()));
  return app;
}
