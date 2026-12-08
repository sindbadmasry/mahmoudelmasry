/**
 * تشغيل الشركات على Firebase (خطة Spark المجانية) بدون أي سيرفر.
 * -------------------------------------------------------------
 * منطق النظام كله (backend.js) يعمل داخل التطبيق كما في النظام الأوفلاين،
 * و Firestore قاعدة بيانات فقط:
 *  - كل شركة لها مساحة منفصلة: companies/{cid}
 *  - صفوف الجداول مجمّعة في مستندات قليلة (store): الجداول الثابتة في مستند واحد،
 *    وجداول العمليات في مستند لكل نصف شهر (توفير القراءات وعدم تجاوز حجم المستند).
 *  - store/_meta فيه عداد يزيد مع كل حفظ. الحفظ معاملة واحدة تتأكد أن الجهاز رأى آخر نسخة،
 *    وإلا يُحدّث البيانات ويعيد تنفيذ العملية تلقائياً (لا يضيع تعديل جهاز آخر).
 *  - مستمع واحد على store يجعل كل الأجهزة تتحدّث لحظياً.
 *  - الدخول بحسابات Firebase Authentication (بريد داخلي لكل مستخدم)، والحماية بقواعد firestore.rules.
 */
(function () {
  'use strict';
  const L = window.KhordaLocal;
  if (!L) return;

  const KEYS = { Stock: r => r.Material_ID + '|' + r.Warehouse_ID, Settings: r => r.Key, Requests: r => r.Ref, Users: r => r.Username };
  const keyOf = (n, r) => String((KEYS[n] ? KEYS[n](r) : r.ID) || '');
  const READ = { ping: 1, login: 1, getAllData: 1, exportAll: 1, requestCode: 1, getAudit: 1 };
  const USER_ACTIONS = { addUser: 1, updateUser: 1, deleteUser: 1, changePassword: 1 };
  const MAX_DOC = 950000;
  const EMAIL_DOMAIN = '@users.khorda.example.com';
  const AUTH_ERRORS = { 'auth/wrong-password': 1, 'auth/invalid-credential': 1, 'auth/user-not-found': 1, 'auth/invalid-login-credentials': 1, 'auth/invalid-email': 1 };
  const NETWORK = { unavailable: 1, 'deadline-exceeded': 1, 'auth/network-request-failed': 1 };

  function config() {
    const c = (window.KHORDA_CONFIG || {}).firebase;
    if (c && c.apiKey && c.projectId) return c;
    try { const x = JSON.parse(localStorage.getItem('khorda_fb_config') || 'null'); if (x && x.apiKey && x.projectId) return x; } catch (e) { /* */ }
    return null;
  }
  const builtIn = () => { const c = (window.KHORDA_CONFIG || {}).firebase; return !!(c && c.apiKey && c.projectId); };

  /** تطبيق Firebase مستقل لكل شركة: جلسة دخول منفصلة لكل شركة على نفس الجهاز */
  const apps = {};
  function appFor(cid) {
    if (apps[cid]) return apps[cid];
    const cfg = config();
    if (!cfg) throw new Error('لم يتم ضبط إعدادات Firebase بعد');
    if (!window.firebase) throw new Error('مكتبة Firebase غير محمّلة');
    const app = firebase.initializeApp(cfg, 'co-' + cid);
    const db = app.firestore(), auth = app.auth();
    if (cfg.emulator) {
      const [h, p] = cfg.emulator.firestore.split(':');
      db.useEmulator(h, Number(p));
      auth.useEmulator(cfg.emulator.auth, { disableWarnings: true });
    } else {
      db.enablePersistence({ synchronizeTabs: true }).catch(() => {});
    }
    return (apps[cid] = app);
  }
  const newEmail = () => 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10) + EMAIL_DOMAIN;
  const nameKey = (cid, u) => cid + '__' + String(u).replace(/\//g, '_');
  const clean = v => String(v === undefined || v === null ? '' : v).trim();

  function friendly(e) {
    const code = e && e.code;
    if ((code && NETWORK[code]) || (typeof navigator !== 'undefined' && navigator.onLine === false)) return { success: false, offline: true, error: 'لا يوجد اتصال بالإنترنت' };
    if (code === 'permission-denied') return { success: false, error: 'ليس لديك صلاحية، أو الشركة موقوفة. لو استمرت المشكلة: أعد نشر قواعد الأمان (firestore.rules).' };
    if (code === 'auth/too-many-requests') return { success: false, error: 'محاولات كثيرة. انتظر قليلاً ثم حاول مرة أخرى' };
    if (code === 'auth/weak-password') return { success: false, error: 'كلمة المرور ضعيفة (6 أحرف على الأقل)' };
    if (code === 'auth/operation-not-allowed') return { success: false, error: 'فعّل تسجيل الدخول بالبريد وكلمة المرور (Email/Password) من Firebase Console ← Authentication' };
    return { success: false, error: String((e && e.message) || e) };
  }

  /** حساب دخول جديد بدون تغيير جلسة المستخدم الحالي (تطبيق Firebase ثانوي مؤقت) */
  async function createLogin(app, password) {
    const sec = firebase.initializeApp(app.options, 'sec-' + Date.now() + Math.random().toString(36).slice(2));
    try {
      const a = sec.auth();
      const cfg = config();
      if (cfg && cfg.emulator) a.useEmulator(cfg.emulator.auth, { disableWarnings: true });
      await a.setPersistence(firebase.auth.Auth.Persistence.NONE);
      const email = newEmail();
      const cred = await a.createUserWithEmailAndPassword(email, password);
      await a.signOut();
      return { uid: cred.user.uid, email };
    } finally { sec.delete().catch(() => {}); }
  }

  class CloudEngine extends L.LocalEngine {
    async init() {
      this.app = appFor(this.cid);
      this.db = this.app.firestore();
      this.auth = this.app.auth();
      this.coRef = this.db.collection('companies').doc(this.cid);
      this.store = this.coRef.collection('store');
      this.buckets = {}; this.counter = -1; this.members = {}; this.me = null; this.blocked = false;
      this.unsubs = []; this.waiters = []; this.seq = 0;
      this.props = { TOKEN_SECRET: L.uuid() + L.uuid() };
      await this.loadCode();
      this.SHEETS = this.api.SHEETS;
      this.DATED = {};
      this.api.PERIOD_SHEETS.concat(['Prices', 'AuditLog', 'Requests']).forEach(n => { this.DATED[n] = 1; });
      await new Promise(r => { const un = this.auth.onAuthStateChanged(() => { un(); r(); }); });
      if (this.auth.currentUser) await this.start().catch(() => {});
      return this;
    }

    /** بعد الدخول: بيانات الحساب + الاستماع لكل تغييرات الشركة */
    async start() {
      this.stop();
      const u = this.auth.currentUser;
      if (!u) return null;
      const s = await this.db.collection('logins').doc(u.uid).get();
      const d = s.exists ? s.data() : null;
      if (!d || d.cid !== this.cid) { this.me = null; return null; }
      const co = await this.coRef.get();
      this.blocked = !!(co.exists && co.data().blocked);
      this.coName = co.exists ? co.data().name : '';
      if (d.active !== true || this.blocked) { this.me = null; return d; }
      this.me = { username: d.username, role: d.role === 'admin' ? 'admin' : 'worker', warehouse: clean(d.warehouse) };
      let gotStore, gotMembers;
      this.synced = Promise.all([new Promise(r => { gotStore = r; }), new Promise(r => { gotMembers = r; })]);
      this.unsubs.push(this.store.onSnapshot(snap => {
        snap.docChanges().forEach(ch => {
          const id = ch.doc.id;
          if (id === '_meta') { this.counter = Number(ch.doc.data().counter) || 0; return; }
          if (ch.type === 'removed') delete this.buckets[id];
          else { const x = ch.doc.data(); let rows = {}; try { rows = JSON.parse(x.d || '{}'); } catch (e) { /* */ } this.buckets[id] = { s: x.s, v: x.v, rows }; }
        });
        if (!snap.docs.some(x => x.id === '_meta') && this.counter < 0) this.counter = 0;
        gotStore();
        this.notify(snap.metadata.hasPendingWrites);
      }, e => { gotStore(); this.listenError = e; }));
      this.unsubs.push(this.coRef.collection('members').onSnapshot(snap => {
        this.members = {};
        snap.docs.forEach(x => { this.members[x.id] = x.data(); });
        gotMembers();
      }, e => { gotMembers(); this.listenError = e; }));
      this.unsubs.push(this.db.collection('logins').doc(u.uid).onSnapshot(x => {
        const v = x.exists ? x.data() : null;
        if (!v || v.active !== true) { this.me = null; if (this.onAuthLost) this.onAuthLost(); }
        else if (this.me) { this.me.role = v.role === 'admin' ? 'admin' : 'worker'; this.me.warehouse = clean(v.warehouse); }
      }, () => {}));
      return d;
    }
    stop() { this.unsubs.forEach(f => { try { f(); } catch (e) { /* */ } }); this.unsubs = []; }
    notify(own) {
      this.waiters.splice(0).forEach(w => w());
      if (!own && this.onChange) { clearTimeout(this.changeT); this.changeT = setTimeout(() => this.onChange(), 300); }
    }
    waitNewer(counter, ms) {
      if (this.counter > counter) return Promise.resolve();
      return new Promise(resolve => {
        const t = setTimeout(resolve, ms || 8000);
        const check = () => { if (this.counter > counter) { clearTimeout(t); resolve(); } else this.waiters.push(check); };
        this.waiters.push(check);
      });
    }

    /* ---------- تحويل المستندات إلى جداول والعكس ---------- */
    bucketOf(n, r) {
      if (!this.DATED[n]) return n + '__all';
      const d = r.Date instanceof Date ? r.Date.toISOString() : String(r.Date || '');
      if (!/^\d{4}-\d{2}-\d{2}/.test(d)) return n + '__x';
      return n + '__' + d.slice(0, 7) + (Number(d.slice(8, 10)) <= 15 ? 'a' : 'b');
    }
    sheetsFromCache() {
      const by = {};
      Object.keys(this.buckets).forEach(id => {
        const b = this.buckets[id];
        const list = by[b.s] || (by[b.s] = []);
        Object.keys(b.rows).forEach(k => list.push(b.rows[k]));
      });
      by.Users = Object.keys(this.members).map(u => {
        const m = this.members[u];
        return { Username: u, Password_Hash: '', Role: m.Role === 'admin' ? 'admin' : 'worker', Created_At: m.Created_At || '', Warehouse_ID: m.Warehouse_ID || '', Active: m.Active === 'لا' ? 'لا' : 'نعم', _o: 0 };
      });
      const out = {};
      const names = Object.keys(this.SHEETS).concat(Object.keys(by).filter(n => !this.SHEETS[n]));
      names.forEach(n => {
        const rows = (by[n] || []).slice().sort((a, b) => (Number(a._o) || 0) - (Number(b._o) || 0));
        const headers = (this.SHEETS[n] || []).slice();
        rows.forEach(r => Object.keys(r).forEach(k => { if (k !== '_o' && headers.indexOf(k) < 0) headers.push(k); }));
        out[n] = [headers].concat(rows.map(r => headers.map(h => (r[h] === undefined || r[h] === null ? '' : r[h]))));
      });
      return out;
    }
    /** كل الصفوف الحالية في الذاكرة: جدول ← مفتاح ← { صف، نص للمقارنة } */
    snapshotRows() {
      const out = {};
      Object.keys(this.sheets).forEach(n => {
        if (n === 'Users') return;
        const vals = this.sheets[n].getDataRange().getValues();
        const h = vals[0] || [], m = out[n] = {};
        vals.slice(1).forEach(row => {
          if (row.every(v => v === '' || v === null || v === undefined)) return;
          const o = {};
          h.forEach((k, j) => { if (k) o[k] = row[j] instanceof Date ? row[j].toISOString() : (row[j] === undefined || row[j] === null ? '' : row[j]); });
          const key = keyOf(n, o);
          if (key) m[key] = { row: o, json: JSON.stringify(o) };
        });
      });
      return out;
    }
    orderMap() {
      const o = {};
      Object.keys(this.buckets).forEach(id => { const b = this.buckets[id]; Object.keys(b.rows).forEach(k => { o[b.s + '\u0000' + k] = b.rows[k]._o; }); });
      return o;
    }
    planChanges(pre) {
      const post = this.snapshotRows();
      const plan = {};
      const order = this.orderMap();
      let n = 0;
      const B = (id, s) => (plan[id] = plan[id] || { s, set: {}, del: {} });
      Object.keys(post).forEach(name => {
        const a = pre[name] || {}, b = post[name];
        Object.keys(b).forEach(k => {
          if (a[k] && a[k].json === b[k].json) return;
          const row = b[k].row;
          const ok = order[name + '\u0000' + k];
          row._o = ok !== undefined ? ok : Date.now() * 1000 + (++this.seq % 1000);
          const bid = this.bucketOf(name, row);
          B(bid, name).set[k] = row;
          if (a[k]) { const old = this.bucketOf(name, a[k].row); if (old !== bid) B(old, name).del[k] = 1; }
          n++;
        });
        Object.keys(a).forEach(k => { if (!b[k]) { B(this.bucketOf(name, a[k].row), name).del[k] = 1; n++; } });
      });
      Object.keys(pre).forEach(name => {
        if (post[name]) return;
        Object.keys(pre[name]).forEach(k => { B(this.bucketOf(name, pre[name][k].row), name).del[k] = 1; n++; });
      });
      return { plan, n };
    }

    async commit(plan, base) {
      const docs = {};
      Object.keys(plan).forEach(id => {
        const p = plan[id];
        const rows = Object.assign({}, this.buckets[id] ? this.buckets[id].rows : {});
        Object.keys(p.del).forEach(k => { delete rows[k]; });
        Object.keys(p.set).forEach(k => { rows[k] = p.set[k]; });
        const d = JSON.stringify(rows);
        if (d.length > MAX_DOC) throw new Error('حجم بيانات ' + p.s + ' كبير جداً لنفس الفترة. اعمل إقفال فترة لتخفيف البيانات.');
        docs[id] = { s: p.s, rows, d, empty: !Object.keys(rows).length };
      });
      if (Object.keys(docs).length > 450) throw new Error('العملية كبيرة جداً لمرة واحدة');
      const metaRef = this.store.doc('_meta');
      const c = await this.db.runTransaction(async tx => {
        const m = await tx.get(metaRef);
        const cur = m.exists ? Number(m.data().counter) || 0 : 0;
        if (cur !== base) { const e = new Error('conflict'); e.conflict = true; e.cur = cur; throw e; }
        const next = cur + 1;
        Object.keys(docs).forEach(id => {
          const ref = this.store.doc(id);
          if (docs[id].empty) tx.delete(ref);
          else tx.set(ref, { s: docs[id].s, v: next, d: docs[id].d });
        });
        tx.set(metaRef, { counter: next, by: this.me ? this.me.username : '', at: new Date().toISOString() });
        return next;
      });
      Object.keys(docs).forEach(id => {
        if (docs[id].empty) delete this.buckets[id];
        else this.buckets[id] = { s: docs[id].s, v: c, rows: docs[id].rows };
      });
      if (c > this.counter) this.counter = c;
      return c;
    }

    async saveFiles(files) {
      const ids = Object.keys(files);
      for (const id of ids) {
        const f = files[id];
        let s = ''; f.bytes.forEach(b => { s += String.fromCharCode(b); });
        await this.coRef.collection('files').doc(id).set({ name: f.name || '', mime: f.mime || 'image/jpeg', data: btoa(s) });
        await L.idb('files', 'readwrite', st => st.put(f, id));
      }
    }

    /* ---------- الطلبات ---------- */
    request(body) {
      const run = async () => {
        await this.ready;
        try { return await this.handle(body || {}); } catch (e) { return friendly(e); }
      };
      const p = this.chain.then(run, run);
      this.chain = p.catch(() => {});
      return p;
    }

    async handle(body) {
      const action = body.action, data = body.data || {};
      if (action === 'ping') return { success: true, message: 'تم الاتصال بنجاح', company: this.coName || '' };
      if (action === 'login') return this.login(data);
      if (!this.auth.currentUser) return { success: false, authError: true, error: 'انتهت الجلسة، سجّل الدخول مرة أخرى' };
      if (!this.me) await this.start().catch(() => {});
      if (this.blocked) return { success: false, authError: true, error: 'هذه الشركة موقوفة، تواصل مع صاحب التطبيق' };
      if (!this.me) return { success: false, authError: true, error: 'هذا الحساب موقوف أو محذوف' };
      if (USER_ACTIONS[action]) return this.userAction(action, data);
      await this.synced;
      if (this.listenError && this.counter < 0) return friendly(this.listenError);
      for (let attempt = 0; attempt < 5; attempt++) {
        const base = this.counter < 0 ? 0 : this.counter;
        this.setSheets(this.sheetsFromCache());
        const pre = this.snapshotRows();
        const token = this.api.makeToken(this.me.username, this.me.role);
        let res;
        try {
          res = JSON.parse(JSON.stringify(this.api.handle(JSON.parse(JSON.stringify(Object.assign({}, body, { token }))))));
        } catch (e) { return { success: false, error: String(e && e.message || e) }; }
        const files = this.pendingFiles; this.pendingFiles = {};
        if (!res.success || READ[action]) return res;
        const { plan, n } = this.planChanges(pre);
        if (!n && !Object.keys(files).length) return res;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return { success: false, offline: true, error: 'لا يوجد اتصال بالإنترنت' };
        try {
          if (Object.keys(files).length) await this.saveFiles(files);
          if (n) await this.commit(plan, base);
          return res;
        } catch (e) {
          if (e && e.conflict) { await this.waitNewer(base); continue; }
          // القواعد تُقيَّم على أحدث نسخة، فالتعارض قد يظهر كرفض صلاحية: نتأكد من العدّاد
          if (e && e.code === 'permission-denied') {
            const m = await this.store.doc('_meta').get({ source: 'server' }).catch(() => null);
            const cur = m && m.exists ? Number(m.data().counter) || 0 : null;
            if (cur !== null && cur !== base) { await this.waitNewer(base); continue; }
          }
          throw e;
        }
      }
      return { success: false, error: 'تعذر الحفظ بسبب تعديلات متزامنة من أجهزة أخرى، حاول مرة أخرى' };
    }

    async login(data) {
      const username = clean(data.username), password = String(data.password || '');
      if (!username || !password) return { success: false, error: 'أدخل اسم المستخدم وكلمة المرور' };
      const s = await this.db.collection('names').doc(nameKey(this.cid, username)).get();
      if (!s.exists) return { success: false, error: 'اسم المستخدم أو كلمة المرور غير صحيحة' };
      try { await this.auth.signInWithEmailAndPassword(s.data().email, password); }
      catch (e) { if (AUTH_ERRORS[e.code]) return { success: false, error: 'اسم المستخدم أو كلمة المرور غير صحيحة' }; throw e; }
      const d = await this.start();
      if (this.blocked) { await this.logout(); return { success: false, error: 'هذه الشركة موقوفة، تواصل مع صاحب التطبيق' }; }
      if (!this.me) { await this.logout(); return { success: false, error: d && d.active !== true ? 'هذا الحساب موقوف، تواصل مع مدير الشركة لتفعيله' : 'اسم المستخدم أو كلمة المرور غير صحيحة' }; }
      return { success: true, user: Object.assign({}, this.me), token: 'firebase' };
    }
    async logout() { this.stop(); this.me = null; this.buckets = {}; this.counter = -1; this.members = {}; try { await this.auth.signOut(); } catch (e) { /* */ } }

    /* ---------- المستخدمين (حسابات Firebase) ---------- */
    async userAction(action, data) {
      if (action === 'changePassword') {
        const u = this.auth.currentUser;
        const np = String(data.newPassword || '').trim();
        if (np.length < 6) return { success: false, error: 'كلمة المرور الجديدة قصيرة (6 أحرف على الأقل)' };
        try { await u.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(u.email, String(data.oldPassword || ''))); }
        catch (e) { if (AUTH_ERRORS[e.code]) return { success: false, error: 'كلمة المرور الحالية غير صحيحة' }; throw e; }
        await u.updatePassword(np);
        return { success: true };
      }
      if (this.me.role !== 'admin') return { success: false, error: 'هذه العملية متاحة للمدير فقط' };
      const username = clean(data.username);
      const memRef = this.coRef.collection('members').doc(username);
      const nameRef = this.db.collection('names').doc(nameKey(this.cid, username));
      const res = () => ({ success: true });
      if (action === 'addUser') {
        const password = String(data.password || '').trim();
        if (!username || !password) return { success: false, error: 'أدخل اسم المستخدم وكلمة المرور' };
        if (/[\/]/.test(username) || username.length > 60) return { success: false, error: 'اسم المستخدم غير صالح' };
        if (password.length < 6) return { success: false, error: 'كلمة المرور قصيرة (6 أحرف على الأقل)' };
        if (this.members[username] || (await memRef.get()).exists) return { success: false, error: 'اسم المستخدم موجود بالفعل' };
        const role = data.role === 'admin' ? 'admin' : 'worker';
        const wh = role === 'admin' ? '' : clean(data.warehouse);
        const active = data.active === false ? 'لا' : 'نعم';
        const login = await createLogin(this.app, password);
        const b = this.db.batch();
        b.set(memRef, { Role: role, Warehouse_ID: wh, Active: active, Created_At: new Date().toISOString(), uid: login.uid });
        b.set(nameRef, { email: login.email });
        b.set(this.db.collection('logins').doc(login.uid), { cid: this.cid, username, role, warehouse: wh, active: active === 'نعم' });
        await b.commit();
        this.members[username] = { Role: role, Warehouse_ID: wh, Active: active, uid: login.uid };
        return res();
      }
      const m = this.members[username] || ((await memRef.get()).data());
      if (!m) return { success: false, error: 'المستخدم غير موجود' };
      if (action === 'deleteUser') {
        if (username === this.me.username) return { success: false, error: 'لا يمكنك حذف حسابك الحالي' };
        const b = this.db.batch();
        b.delete(memRef); b.delete(nameRef);
        if (m.uid) b.delete(this.db.collection('logins').doc(m.uid));
        await b.commit();
        delete this.members[username];
        return res();
      }
      // updateUser
      const role = data.role === 'admin' ? 'admin' : 'worker';
      if (username === this.me.username && role !== 'admin') return { success: false, error: 'لا يمكنك إلغاء صلاحية المدير عن حسابك الحالي' };
      if (username === this.me.username && data.active === false) return { success: false, error: 'لا يمكنك إيقاف حسابك الحالي' };
      const wh = role === 'admin' ? '' : clean(data.warehouse);
      const active = data.active === false ? 'لا' : 'نعم';
      const password = String(data.password || '').trim();
      if (password && username === this.me.username) return { success: false, error: 'لتغيير كلمة مرورك استخدم «تغيير كلمة المرور»' };
      if (password && password.length < 6) return { success: false, error: 'كلمة المرور قصيرة (6 أحرف على الأقل)' };
      let uid = m.uid;
      const b = this.db.batch();
      if (password) {
        const login = await createLogin(this.app, password);
        if (m.uid) b.delete(this.db.collection('logins').doc(m.uid));
        uid = login.uid;
        b.set(nameRef, { email: login.email });
      }
      b.set(memRef, { Role: role, Warehouse_ID: wh, Active: active, Created_At: m.Created_At || '', uid });
      b.set(this.db.collection('logins').doc(uid), { cid: this.cid, username, role, warehouse: wh, active: active === 'نعم' });
      await b.commit();
      this.members[username] = { Role: role, Warehouse_ID: wh, Active: active, Created_At: m.Created_At || '', uid };
      return res();
    }
  }

  /* ---------- إنشاء شركة جديدة ---------- */
  async function createCompany(name, username, password) {
    name = clean(name); username = clean(username) || 'admin';
    if (!name) throw new Error('اكتب اسم الشركة');
    if (password.length < 6) throw new Error('كلمة المرور 6 أحرف على الأقل');
    const cid = 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const app = appFor(cid);
    const db = app.firestore(), auth = app.auth();
    const email = newEmail();
    const cred = await auth.createUserWithEmailAndPassword(email, password);
    const uid = cred.user.uid;
    const co = db.collection('companies').doc(cid);
    const b = db.batch();
    b.set(co, { name, createdBy: uid, createdAt: new Date().toISOString(), blocked: false });
    b.set(co.collection('store').doc('_meta'), { counter: 0, by: username, at: new Date().toISOString() });
    b.set(co.collection('members').doc(username), { Role: 'admin', Warehouse_ID: '', Active: 'نعم', Created_At: new Date().toISOString(), uid });
    b.set(db.collection('names').doc(nameKey(cid, username)), { email });
    b.set(db.collection('logins').doc(uid), { cid, username, role: 'admin', warehouse: '', active: true });
    await b.commit();
    const e = engine(cid);
    await e.ready;
    await e.start();
    const r = await e.request({ action: 'saveSetting', data: { key: 'Shop_Name', value: name } });
    if (!r.success) throw new Error(r.error);
    return { cid, user: Object.assign({}, e.me) };
  }

  /* ---------- لوحة صاحب التطبيق ---------- */
  async function ownerCompanies(cid) {
    const db = appFor(cid).firestore(), auth = appFor(cid).auth();
    const u = auth.currentUser;
    if (!u) return null;
    const o = await db.collection('owners').doc(u.uid).get().catch(() => null);
    if (!o || !o.exists) return null;
    const s = await db.collection('companies').get();
    return s.docs.map(d => ({ id: d.id, name: d.data().name, createdAt: d.data().createdAt, blocked: !!d.data().blocked }));
  }
  async function setBlocked(cid, target, blocked) {
    await appFor(cid).firestore().collection('companies').doc(target).update({ blocked: !!blocked });
  }

  const engines = {};
  function engine(cid) { return engines[cid] || (engines[cid] = new CloudEngine(cid)); }

  L.photoFallback = async id => {
    for (const cid of Object.keys(engines)) {
      const e = engines[cid];
      if (!e.me) continue;
      const s = await e.coRef.collection('files').doc(id).get();
      if (s.exists) { const x = s.data(), bin = atob(x.data), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return { name: x.name, mime: x.mime, bytes }; }
    }
    return null;
  };

  window.KhordaCloud = {
    config, builtIn, engine, createCompany, ownerCompanies, setBlocked,
    get available() { return !!config() && !!window.firebase; },
    saveConfig(text) {
      let c = text;
      if (typeof text === 'string') {
        const m = /\{[\s\S]*\}/.exec(text);
        if (!m) throw new Error('الصق كود firebaseConfig كما هو');
        // يقبل صيغة JavaScript (مفاتيح بدون علامات تنصيص)
        c = JSON.parse(m[0].replace(/([{,]\s*)([A-Za-z_]\w*)\s*:/g, '$1"$2":').replace(/'/g, '"').replace(/,\s*}/g, '}'));
      }
      if (!c || !c.apiKey || !c.projectId) throw new Error('إعدادات غير مكتملة (apiKey و projectId مطلوبان)');
      localStorage.setItem('khorda_fb_config', JSON.stringify(c));
      return c;
    }
  };
})();
