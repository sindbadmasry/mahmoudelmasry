window.KhordaParts.push(() => ({
    /* ---------- أدوات ---------- */
    num(v) { const n = Number(v); return isNaN(n) ? 0 : n; },
    round(n) { return Math.round(this.num(n) * 100) / 100; },
    fmt(v) { return this.num(v).toLocaleString('en-US', { maximumFractionDigits: 2 }); },
    pad(n) { return String(n).padStart(2, '0'); },
    today() { const d = new Date(); return d.getFullYear() + '-' + this.pad(d.getMonth() + 1) + '-' + this.pad(d.getDate()); },
    thisMonth() { return this.today().slice(0, 7); },
    dateKey(v) { if (!v) return ''; const d = new Date(v); if (isNaN(d)) return ''; return d.getFullYear() + '-' + this.pad(d.getMonth() + 1) + '-' + this.pad(d.getDate()); },
    fmtDate(v, withTime) {
      if (!v) return ''; const d = new Date(v); if (isNaN(d)) return String(v);
      let s = this.dateKey(v);
      if (withTime && (d.getHours() || d.getMinutes())) s += ' ' + this.pad(d.getHours()) + ':' + this.pad(d.getMinutes());
      return s;
    },
    inRange(v) { const k = this.dateKey(v); if (!k) return false; return (!this.filter.from || k >= this.filter.from) && (!this.filter.to || k <= this.filter.to); },
    setToday() { this.filter.from = this.today(); this.filter.to = this.today(); },
    setMonth() { this.filter.from = this.thisMonth() + '-01'; this.filter.to = this.today(); },
    setAll() { this.filter.from = ''; this.filter.to = ''; },
    byDateDesc(a, b) { return new Date(b.Date) - new Date(a.Date); },
    notify(message, type = 'ok') {
      clearTimeout(this.toast.timer);
      this.toast.message = message; this.toast.type = type; this.toast.show = true;
      this.toast.timer = setTimeout(() => this.toast.show = false, 3500);
    },
    confirmAction(message, fn) { this.confirmBox = { show: true, message, fn }; },
    runConfirm() { const fn = this.confirmBox.fn; this.confirmBox.show = false; if (fn) fn(); },
    escape(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
    dateParam(d) { return d === this.today() ? '' : d; },
    /* عند التعديل: لو اليوم لم يتغير نحتفظ بالوقت الأصلي */
    editDate(orig, formDate) { return orig && this.dateKey(orig) === formDate ? orig : this.dateParam(formDate); },
    srcOf(r) { return r.Partner_ID ? 'PRT:' + r.Partner_ID : r.Advance_Holder ? 'ADV:' + r.Advance_Holder : 'CB:' + (r.Cashbox_ID || this.generalCb); },
    uniq(list) { return [...new Set(list.map(x => String(x || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ar')); },

    /* ---------- الاتصال بالسكريبت ---------- */
    async callApi(action, data = {}, url, opts = {}) {
      if (!url && this.isCloud) {
        if (!this.cloudReady) return { success: false, error: 'إعدادات Firebase غير موجودة على هذا الجهاز. افتح رابط الدعوة مرة أخرى' };
        try {
          const res = await this.cloudEngine().request({ action, data, token: this.token, ref: opts.ref || '', withData: !!opts.withData });
          this.online = !(res && res.offline);
          if (res && res.authError) { this.notify(res.error, 'error'); this.logout(); }
          return res;
        } catch (e) { return { success: false, error: 'خطأ في الاتصال بـ Firebase: ' + (e.message || e) }; }
      }
      if (!url && this.isOffline) {
        try {
          const res = await KhordaLocal.engine(this.company.id).request({ action, data, token: this.token, ref: opts.ref || '', withData: !!opts.withData });
          if (res && res.authError) { this.notify(res.error, 'error'); this.logout(); }
          return res;
        } catch (e) { return { success: false, error: 'خطأ في قاعدة البيانات المحلية: ' + (e.message || e) }; }
      }
      const target = url || this.apiUrl;
      if (!target) { this.notify('اضبط رابط الشركة من الإعدادات أولاً', 'error'); return { success: false, error: 'no url' }; }
      try {
        const res = await fetch(target, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action, data, token: this.token, ref: opts.ref || '', withData: !!opts.withData })
        });
        const json = await res.json();
        this.online = true;
        if (json && json.authError) { this.notify(json.error, 'error'); this.logout(); }
        return json;
      } catch (e) {
        if (navigator.onLine === false) this.online = false;
        return { success: false, offline: true, error: 'لا يوجد اتصال بالإنترنت أو الخادم لا يستجيب' };
      }
    },
    uuid() { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10); },
    /* opts.queue: لو انقطع الإنترنت تُحفظ العملية على الجهاز وتُرسل لاحقاً (للإضافات فقط) */
    async run(action, payload, okMsg, opts = {}) {
      const ref = this.uuid();
      this.loading = true;
      const res = await this.callApi(action, payload, null, { ref, withData: true });
      this.loading = false;
      if (res && res.success) {
        if (okMsg) this.notify(okMsg);
        if (res.data) this.applyData(res.data); else await this.fetchData();
        return true;
      }
      if (res && res.offline && opts.queue && !payload.ID && !this.isOffline) {
        this.queue.push({ ref, action, data: payload, label: opts.label || okMsg || action, at: new Date().toISOString() });
        this.saveQueue();
        this.notify('لا يوجد إنترنت: تم حفظ العملية على الجهاز وستُرسل تلقائياً عند عودة الاتصال');
        return true;
      }
      if (res && !res.authError && res.error !== 'no url') this.notify(res.error || 'حدث خطأ', 'error');
      return false;
    },
    saveQueue() { this.storageSet(this.ck(QUEUE_KEY), JSON.stringify(this.queue)); this.storageSet(this.ck(FAILED_KEY), JSON.stringify(this.failedQueue)); },
    async flushQueue() {
      if (this.flushing || !this.queue.length || !this.isLoggedIn || this.isOffline) return;
      this.flushing = true;
      let sent = 0, failed = 0;
      while (this.queue.length) {
        const it = this.queue[0];
        const res = await this.callApi(it.action, it.data, null, { ref: it.ref });
        if (!res || res.offline || res.authError) break;
        this.queue.shift();
        if (res.success) sent++; else { failed++; this.failedQueue.push({ ...it, error: res.error || 'خطأ' }); }
        this.saveQueue();
      }
      this.flushing = false;
      if (sent || failed) {
        this.notify(failed ? 'تم إرسال ' + sent + ' عملية، و' + failed + ' عملية رفضها الخادم' : 'تم إرسال ' + sent + ' عملية محفوظة', failed ? 'error' : 'ok');
        await this.fetchData();
      }
    },
    retryFailed(i) { const it = this.failedQueue.splice(i, 1)[0]; this.queue.push({ ...it, ref: this.uuid(), error: undefined }); this.saveQueue(); this.flushQueue(); },
    get queueBannerText() {
      if (!this.online) return 'لا يوجد اتصال بالإنترنت' + (this.queue.length ? ' — ' + this.queue.length + ' عملية محفوظة على الجهاز' : '');
      if (this.queue.length) return this.queue.length + ' عملية في انتظار الإرسال';
      return this.failedQueue.length + ' عملية محفوظة رفضها الخادم';
    },
    validUrl(u) { return /^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec\/?$/.test(String(u || '').trim()); },
    openApiModal() { this.apiForm = { url: this.apiUrl, status: '', ok: false }; this.apiModal = true; },
    saveApiUrl() {
      const u = String(this.apiForm.url || '').trim();
      if (!this.validUrl(u)) { this.apiForm.status = 'الرابط غير صحيح. يجب أن يكون بالشكل: https://script.google.com/macros/s/.../exec'; this.apiForm.ok = false; return false; }
      const changed = u !== this.apiUrl;
      this.apiUrl = u;
      if (this.company && this.company.mode === 'online') { this.company.url = u; const c = this.companies.find(x => x.id === this.company.id); if (c) c.url = u; this.saveCompanies(); }
      this.apiForm.status = 'تم حفظ الرابط'; this.apiForm.ok = true;
      this.notify('تم حفظ رابط السكريبت');
      if (changed && this.isLoggedIn) { this.notify('تم تغيير الرابط، سجّل الدخول مرة أخرى'); this.logout(); }
      return true;
    },
    async testApi() {
      const u = String(this.apiForm.url || '').trim();
      if (!this.validUrl(u)) { this.apiForm.status = 'الرابط غير صحيح'; this.apiForm.ok = false; return; }
      this.apiForm.status = 'جاري الاختبار...'; this.apiForm.ok = true;
      const res = await this.callApi('ping', {}, u);
      this.apiForm.ok = !!(res && res.success);
      this.apiForm.status = this.apiForm.ok ? 'تم الاتصال بنجاح ✓' : ('فشل الاتصال: ' + (res && res.error || ''));
    },

    /* ---------- الدخول ---------- */
    async login() {
      if (!this.company) { this.coScreen = true; return; }
      if (!this.isOffline && !this.isCloud && !this.apiUrl) { this.openApiModal(); return; }
      if (!this.loginForm.username || !this.loginForm.password) return this.notify('أدخل اسم المستخدم وكلمة المرور', 'error');
      this.loading = true;
      const res = await this.callApi('login', this.loginForm);
      this.loading = false;
      if (res && res.success) {
        this.user = res.user; this.token = res.token; this.isLoggedIn = true; this.currentTab = 'home';
        this.storageSet(this.ck(SESSION_KEY), JSON.stringify({ user: res.user, token: res.token }));
        this.loginForm.password = '';
        await this.fetchData();
        this.flushQueue();
        this.afterLogin();
      } else {
        this.notify(res && res.error || 'خطأ في تسجيل الدخول', 'error');
      }
    },
    logout() {
      if (this.isCloud && this.cloudReady) { try { this.cloudEngine().logout(); } catch (e) {} }
      this.ownerList = null;
      this.storageRemove(this.ck(SESSION_KEY));
      this.isLoggedIn = false; this.token = ''; this.user = { username: '', role: '' };
      this.data = EMPTY_DATA();
      this.storageRemove(this.ck(CACHE_KEY));
    },
    async fetchData() {
      this.loading = true;
      const res = await this.callApi('getAllData');
      this.loading = false;
      if (res && res.success) this.applyData(res);
      else if (res && res.offline) this.notify('لا يوجد اتصال — يتم عرض آخر بيانات محفوظة', 'error');
      else if (res && !res.authError && res.error !== 'no url') this.notify(res.error || 'تعذر تحميل البيانات', 'error');
    },
    applyData(res, cache = true) {
      this.data = Object.assign(EMPTY_DATA(), res);
      this.settingsForm = { Shop_Name: this.setting('Shop_Name', ''), Shop_Phone: this.setting('Shop_Phone', '') };
      this.driveForm = { enabled: this.setting('Auto_Backup', '') === 'نعم', hour: this.num(this.setting('Backup_Hour', 2)), keep: this.num(this.setting('Drive_Keep', 30)) };
      if (this.defaultWh && !this.whById(this.defaultWh)) this.defaultWh = '';
      const shop = String(this.setting('Shop_Name', '') || '').trim();
      if (shop && this.company && this.company.name !== shop) { this.company.name = shop; const c = this.companies.find(x => x.id === this.company.id); if (c) c.name = shop; this.saveCompanies(); }
      if (cache && !this.isOffline) { try { localStorage.setItem(this.ck(CACHE_KEY), JSON.stringify({ user: this.user.username, data: res })); } catch (e) {} }
    },

    /* ---------- مراجع ---------- */
    get isAdmin() { return this.user.role === 'admin'; },
    get limited() { return !!this.data.limited; },
    get myWarehouses() { const w = this.user.warehouse; return w && !this.isAdmin ? this.warehouses.filter(x => x.ID === w) : this.warehouses; },
    /* الفواتير: تجميع سطور الأصناف حسب رقم الفاتورة */
    get invoices() {
      return memo('invoices', this.data.Transactions, () => {
        const map = {}, list = [];
        this.transactions.forEach(t => {
          const id = t.Invoice_ID || t.ID;
          let inv = map[id];
          if (!inv) {
            inv = map[id] = { ID: id, Type: t.Type, Date: t.Date, Party: t.Party, Warehouse_ID: t.Warehouse_ID, Cashbox_ID: t.Cashbox_ID, Advance_Holder: t.Advance_Holder, Partner_ID: t.Partner_ID, Notes: t.Notes, User: t.User, Edited_By: t.Edited_By, Truck_No: t.Truck_No, Driver: t.Driver, Photos: t.Photos, lines: [], Total: 0, Paid: 0, Cost: 0 };
            list.push(inv);
          }
          inv.lines.push(t); inv.Total += this.num(t.Total); inv.Paid += this.num(t.Paid); inv.Cost += this.num(t.Cost_Total);
        });
        list.forEach(i => { i.Total = this.round(i.Total); i.Paid = this.round(i.Paid); });
        return list;
      });
    },
    /* كل الأرصدة مرة واحدة لكل تحميل بيانات (أسرع مع كثرة العمليات) */
    get balances() {
      return memo('balances', this.data, () => {
        const last = rows => rows.length ? rows[rows.length - 1].balance : 0;
        const b = { party: {}, cash: {}, holder: {}, worker: {}, partner: {} };
        const names = new Set((this.data.Parties || []).map(p => String(p.Name).trim()));
        this.transactions.forEach(t => names.add(String(t.Party).trim()));
        (this.data.Payments || []).forEach(p => names.add(String(p.Party).trim()));
        names.forEach(n => { if (n) b.party[n] = last(this.partyRows(n)); });
        (this.data.Cashboxes || []).forEach(c => { b.cash[c.ID] = last(this.cashboxRows(c.ID)); });
        this.holders.forEach(h => { b.holder[h] = last(this.holderRows(h)); });
        (this.data.Workers || []).forEach(w => { b.worker[w.ID] = last(this.workerRows(w.ID)); });
        (this.data.Partners || []).forEach(p => { b.partner[p.ID] = last(this.partnerRows(p.ID)); });
        return b;
      });
    },
    setting(key, def) { const s = (this.data.Settings || []).find(x => x.Key === key); return s && s.Value !== '' ? s.Value : def; },
    get shopName() { return this.setting('Shop_Name', '') || 'مخزن الخردة'; },
    get materials() { return this.data.Materials || []; },
    get sortedMaterials() { return this.materials.slice().sort((a, b) => String(a.Category || 'ي').localeCompare(String(b.Category || 'ي'), 'ar') || String(a.Name).localeCompare(String(b.Name), 'ar')); },
    get warehouses() { return this.data.Warehouses || []; },
    get cashboxes() { return (this.data.Cashboxes || []).slice().sort((a, b) => (b.Is_General === 'نعم') - (a.Is_General === 'نعم')); },
    get transactions() { return this.data.Transactions || []; },
    get mainWh() { const w = this.warehouses.find(x => x.ID === 'WH-MAIN') || this.warehouses[0]; return w ? w.ID : ''; },
    get generalCb() { const c = (this.data.Cashboxes || []).find(x => x.Is_General === 'نعم'); return c ? c.ID : ''; },
    get workWh() { return this.defaultWh || this.mainWh; },
    whById(id) { return this.warehouses.find(w => String(w.ID) === String(id)); },
    whName(id) { const w = this.whById(id); return w ? w.Name : (id ? '؟' : '-'); },
    cbName(id) { const c = (this.data.Cashboxes || []).find(x => String(x.ID) === String(id)); return c ? c.Name : '؟'; },
    whCashbox(whId) { const w = this.whById(whId); return (w && w.Cashbox_ID) || this.generalCb; },
    materialById(id) { return this.materials.find(m => String(m.ID) === String(id)); },
    unitOf(id) { const m = this.materialById(id); return m ? m.Unit : ''; },
    matAvg(id) { const m = this.materialById(id); return m ? this.num(m.Avg_Cost || m.Buy_Price) : 0; },
    get selectedMaterial() { return this.materialById(this.txForm.Material_ID); },
    txWh(t) { return t.Warehouse_ID || this.mainWh; },
    moneyCb(r) { return r.Advance_Holder || r.Partner_ID || r.Credit === 'نعم' ? '' : (r.Cashbox_ID || this.generalCb); },
    /* مصروف يدخل في الأرباح والخسائر (نقل الشراء المحمّل على التكلفة لا يُحسب مرتين) */
    plExp(e) { return e.In_Cost === 'نعم' ? 0 : this.num(e.Amount); },
    sourceLabel(r) { return r.Credit === 'نعم' ? 'آجل على ' + r.Party : r.Partner_ID ? 'الشريك ' + this.partnerName(r.Partner_ID) : r.Advance_Holder ? 'سلفة ' + r.Advance_Holder : this.cbName(this.moneyCb(r)); },
    get matCategories() { return this.uniq(this.materials.map(m => m.Category)); },
    get expCategories() { return this.uniq((this.data.Expenses || []).map(e => e.Category || '')); },

    /* ---------- العبوات ---------- */
    packs(m) {
      if (!m || !m.Packages) return [];
      try { const l = typeof m.Packages === 'string' ? JSON.parse(m.Packages) : m.Packages; return Array.isArray(l) ? l : []; } catch (e) { return []; }
    },
    packOf(m, name) { return this.packs(m).find(p => p.Name === name); },
    /* "253 قطعة" → "25 كرتونة + 3" بأكبر عبوة */
    packText(m, qty) {
      const ps = this.packs(m).filter(p => this.num(p.Factor) > 1).sort((a, b) => b.Factor - a.Factor);
      if (!ps.length) return '';
      const p = ps[0], f = this.num(p.Factor);
      const whole = Math.trunc(qty / f), rest = this.round(qty - whole * f);
      return this.fmt(whole) + ' ' + p.Name + (rest ? ' + ' + this.fmt(rest) : '');
    },
    txQtyText(t) {
      const unit = this.unitOf(t.Material_ID);
      if (t.Pack_Name) return this.fmt(t.Pack_Qty) + ' ' + t.Pack_Name + ' (' + this.fmt(t.Qty) + ' ' + unit + ')';
      return this.fmt(t.Qty) + ' ' + unit;
    },
    moveQtyText(m, q) {
      const unit = this.unitOf(m.Material_ID), f = this.num(m.Pack_Factor);
      if (m.Pack_Name && f) return this.fmt(this.num(q) / f) + ' ' + m.Pack_Name + ' (' + this.fmt(q) + ' ' + unit + ')';
      return this.fmt(q) + ' ' + unit;
    },

    /* ---------- المخزون ---------- */
    stockIn(matId, whId) {
      const r = (this.data.Stock || []).find(s => String(s.Material_ID) === String(matId) && String(s.Warehouse_ID) === String(whId));
      return r ? this.num(r.Qty) : 0;
    },
    stockBreakdown(matId) {
      return (this.data.Stock || []).filter(s => String(s.Material_ID) === String(matId) && Math.abs(this.num(s.Qty)) > 0.0001).map(s => ({ wh: s.Warehouse_ID, qty: this.num(s.Qty) }));
    },
    matQty(m) { return this.stockWh ? this.stockIn(m.ID, this.stockWh) : this.num(m.Stock); },
    isLow(m) { return this.num(m.Min_Stock) > 0 && this.matQty(m) <= this.num(m.Min_Stock); },
    stockValue(whId) {
      return this.materials.reduce((s, m) => s + Math.max(whId ? this.stockIn(m.ID, whId) : this.num(m.Stock), 0) * this.matAvg(m.ID), 0);
    },
    get filteredMaterials() {
      const q = this.matSearch.trim().toLowerCase();
      return this.sortedMaterials.filter(m => (!q || String(m.Name).toLowerCase().includes(q)) && (!this.stockCat || String(m.Category || '').trim() === this.stockCat));
    },

    /* ---------- الخزائن والسلف ---------- */
    cashboxBalance(id) { const b = this.balances.cash; if (id in b) return b[id]; const rows = this.cashboxRows(id); return rows.length ? rows[rows.length - 1].balance : 0; },
    get totalCash() { return (this.data.Cashboxes || []).reduce((s, c) => s + this.cashboxBalance(c.ID), 0); },
    get holders() {
      const set = new Set();
      (this.data.Advances || []).forEach(a => a.Holder && set.add(String(a.Holder).trim()));
      ['Transactions', 'Payments', 'Expenses', 'WorkerTx'].forEach(k => (this.data[k] || []).forEach(r => r.Advance_Holder && set.add(String(r.Advance_Holder).trim())));
      return [...set];
    },
    get holderSuggestions() { return [...new Set([...this.holders, ...(this.data.Users || []).map(u => String(u.Username))])]; },
    holderBalance(name) { name = String(name || '').trim(); const b = this.balances.holder; if (name in b) return b[name]; const rows = this.holderRows(name); return rows.length ? rows[rows.length - 1].balance : 0; },
    holderText(b) { if (Math.abs(b) < 0.01) return 'مسوّاة'; return b > 0 ? 'التزام عليه ' + this.fmt(b) : 'له ' + this.fmt(-b) + ' (صرف من جيبه)'; },
    get totalAdvances() { return this.holders.reduce((s, h) => s + Math.max(this.holderBalance(h), 0), 0); },
    /* allowPartner: 'pay' = دفعها الشريك من جيبه ، 'get' = استلمها الشريك لحسابه */
    moneyOptions(allowAdvance, allowPartner) {
      const opts = this.cashboxes.map(c => ({ v: 'CB:' + c.ID, n: c.Name }));
      if (allowAdvance) this.holders.forEach(h => opts.push({ v: 'ADV:' + h, n: 'سلفة: ' + h }));
      if (allowPartner && this.isAdmin) this.partnersOnly.forEach(p => opts.push({ v: 'PRT:' + p.ID, n: (allowPartner === 'get' ? 'استلمها الشريك: ' : 'دفعها الشريك: ') + p.Name }));
      return opts;
    },
    parseSource(s) {
      s = String(s || '');
      if (s.startsWith('PRT:')) return { Cashbox_ID: '', Advance_Holder: '', Partner_ID: s.slice(4) };
      if (s.startsWith('ADV:')) return { Cashbox_ID: '', Advance_Holder: s.slice(4), Partner_ID: '' };
      return { Cashbox_ID: s.startsWith('CB:') ? s.slice(3) : '', Advance_Holder: '', Partner_ID: '' };
    },
    get recentCashMoves() {
      const list = [];
      (this.data.CashTransfers || []).forEach(t => list.push({ ...t, title: 'تحويل: ' + this.cbName(t.From_Cashbox) + ' ← ' + this.cbName(t.To_Cashbox), del: 'deleteCashTransfer', ref: { type: 'ct', rec: t } }));
      (this.data.Advances || []).forEach(a => list.push({ ...a, title: a.Type === 'افتتاحي' ? 'رصيد مُرحّل لعهدة ' + a.Holder : (a.Type === 'صرف' ? 'صرف سلفة لـ ' : 'رد سلفة من ') + a.Holder + ' (' + this.cbName(a.Cashbox_ID) + ')', del: 'deleteAdvance', ref: a.Type === 'افتتاحي' ? null : { type: 'adv', rec: a } }));
      return list.sort(this.byDateDesc).slice(0, 30);
    },

    /* ---------- العمال ---------- */
    get workers() { return this.data.Workers || []; },
    get activeWorkers() { return this.workers.filter(w => w.Active !== 'لا'); },
    workerById(id) { return this.workers.find(w => String(w.ID) === String(id)); },
    workerName(id) { const w = this.workerById(id); return w ? w.Name : ''; },
    get filteredWorkers() {
      const q = this.workerSearch.trim().toLowerCase();
      return this.workers.filter(w => (this.showInactive || w.Active !== 'لا') && (!q || String(w.Name).toLowerCase().includes(q) || String(w.Job).toLowerCase().includes(q)));
    },
    workerTxs(id) { return (this.data.WorkerTx || []).filter(t => String(t.Worker_ID) === String(id)); },
    workerBalance(id) { const b = this.balances.worker; if (id in b) return b[id]; const rows = this.workerRows(id); return rows.length ? rows[rows.length - 1].balance : 0; },
    workerText(b) { if (Math.abs(b) < 0.01) return 'خالص'; return b > 0 ? 'له ' + this.fmt(b) : 'عليه ' + this.fmt(-b); },
    get workersLoans() { return this.workers.reduce((s, w) => s + Math.max(-this.workerBalance(w.ID), 0), 0); },
    lastSalaryText(id) {
      const s = this.workerTxs(id).filter(t => t.Type === 'راتب').sort(this.byDateDesc)[0];
      return s ? 'آخر راتب: ' + this.periodLabel(s.Period) : 'لم يُصرف راتب بعد';
    },
    payTypeLabel(t) { return { 'يومي': 'يومية', 'أسبوعي': 'أسبوعي', 'شهري': 'شهري' }[t] || 'شهري'; },
    /* الأسبوع يبدأ يوم السبت: الفترة تُحفظ بالشكل W + تاريخ أول يوم */
    weekStart(day) {
      const d = new Date((day || this.today()) + 'T12:00:00');
      d.setDate(d.getDate() - (d.getDay() + 1) % 7);
      return this.dateKey(d);
    },
    weekPeriod(day) { return 'W' + this.weekStart(day); },
    weekRange(period) {
      const from = String(period).slice(1), d = new Date(from + 'T12:00:00');
      d.setDate(d.getDate() + 6);
      return [from, this.dateKey(d)];
    },
    periodLabel(p) {
      if (!p) return '';
      if (String(p).startsWith('W')) { const [a, b] = this.weekRange(p); return 'أسبوع ' + a.slice(5).replace('-', '/') + ' إلى ' + b.slice(5).replace('-', '/'); }
      return 'شهر ' + p;
    },
    attendanceDaysIn(workerId, period) {
      if (!String(period).startsWith('W')) return this.attendanceDays(workerId, period);
      const [a, b] = this.weekRange(period);
      return (this.data.Attendance || []).filter(x => String(x.Worker_ID) === String(workerId) && this.dateKey(x.Date) >= a && this.dateKey(x.Date) <= b).reduce((s, x) => s + (STATUS_DAYS[x.Status] || 0), 0);
    },
    get salWeekly() { return !!(this.salWorker && this.salWorker.Pay_Type === 'أسبوعي'); },
    salaryCost(t) { return t.Type === 'راتب' ? this.num(t.Gross) : t.Type === 'حافز' ? this.num(t.Amount) : t.Type === 'خصم' ? -this.num(t.Amount) : 0; },

    /* ---------- التقارير ---------- */
    inWh(whId) { return !this.filter.wh || String(whId) === String(this.filter.wh); },
    get stats() { return this.profitStats(this.filter.from, this.filter.to, this.filter.wh); },
    /* أرقام الربح لأي فترة (تُستخدم في الرئيسية وفي توزيع أرباح الشركاء) */
    profitStats(from, to, wh) {
      const inR = v => { const k = this.dateKey(v); return !!k && (!from || k >= from) && (!to || k <= to); };
      const inW = id => !wh || String(id) === String(wh);
      const s = { buyTotal: 0, buyCount: 0, sellTotal: 0, sellCount: 0, grossProfit: 0, expenses: 0, salaries: 0, wasteLoss: 0, sortGain: 0, partnerGoods: 0, netProfit: 0 };
      this.invoices.filter(i => inR(i.Date) && inW(this.txWh(i))).forEach(i => {
        if (i.Type === 'شراء') { s.buyTotal += i.Total; s.buyCount++; }
        else { s.sellTotal += i.Total; s.sellCount++; s.grossProfit += i.Total - i.Cost; }
      });
      s.expenses = (this.data.Expenses || []).filter(e => inR(e.Date) && inW(e.Warehouse_ID)).reduce((a, e) => a + this.plExp(e), 0);
      s.salaries = (this.data.WorkerTx || []).filter(t => inR(t.Date) && inW(t.Warehouse_ID)).reduce((a, t) => a + this.salaryCost(t), 0);
      s.wasteLoss = (this.data.StockMoves || []).filter(m => inR(m.Date) && inW(m.Type === 'نقل' ? m.To_Warehouse : m.From_Warehouse)).reduce((a, m) => a + this.num(m.Cost_Value), 0);
      s.sortGain = (this.data.Sorts || []).filter(r => inR(r.Date) && inW(r.Warehouse_ID)).reduce((a, r) => a + (r.Role === 'خام' ? -1 : 1) * this.num(r.Value), 0);
      s.partnerGoods = (this.data.PartnerTx || []).filter(r => r.Type === 'بضاعة' && inR(r.Date) && inW(r.Warehouse_ID)).reduce((a, r) => a + this.num(r.Amount) - this.num(r.Cost_Value), 0);
      s.netProfit = s.grossProfit - s.expenses - s.salaries - s.wasteLoss + s.sortGain + s.partnerGoods;
      return s;
    },
    get materialReport() {
      const map = {};
      const row = (id, name) => map[id] || (map[id] = { id, name, inQty: 0, outQty: 0, wasteQty: 0, inValue: 0, outValue: 0 });
      this.transactions.filter(t => this.inRange(t.Date) && this.inWh(this.txWh(t))).forEach(t => {
        const r = row(t.Material_ID, t.Material_Name);
        if (t.Type === 'شراء') { r.inQty += this.num(t.Qty); r.inValue += this.num(t.Total); }
        else { r.outQty += this.num(t.Qty); r.outValue += this.num(t.Total); }
      });
      (this.data.StockMoves || []).filter(m => this.inRange(m.Date) && this.inWh(m.Type === 'نقل' ? m.To_Warehouse : m.From_Warehouse) && this.num(m.Waste_Qty) !== 0)
        .forEach(m => { row(m.Material_ID, m.Material_Name).wasteQty += this.num(m.Waste_Qty); });
      return Object.values(map);
    },
    get periodExpenses() { return (this.data.Expenses || []).filter(e => this.inRange(e.Date) && (!this.filter.wh || String(e.Warehouse_ID) === String(this.filter.wh))).sort(this.byDateDesc); },
    get expenseList() {
      const q = this.expFilter.q.trim().toLowerCase();
      return this.periodExpenses.filter(e => (!this.expFilter.cat || String(e.Category || '').trim() === this.expFilter.cat) && this.matchText(q, e.Description, e.Notes, e.Category));
    },
    get expenseByCategory() {
      const q = this.expFilter.q.trim().toLowerCase();
      const map = {};
      this.periodExpenses.filter(e => e.In_Cost !== 'نعم' && this.matchText(q, e.Description, e.Notes, e.Category)).forEach(e => {
        const c = String(e.Category || '').trim() || 'غير مصنف';
        map[c] = map[c] || { cat: c, total: 0, count: 0 };
        map[c].total += this.num(e.Amount); map[c].count++;
      });
      return Object.values(map).sort((a, b) => b.total - a.total);
    },
    get expensesTotal() { return this.expenseByCategory.reduce((s, r) => s + r.total, 0); },
    matchText(q, ...vals) { return !q || vals.some(v => String(v || '').toLowerCase().includes(q)); },
    get filteredInvoices() {
      const q = this.txSearch.trim().toLowerCase();
      return this.invoices.filter(i => (this.txFilter === 'all' || i.Type === this.txFilter) && this.inRange(i.Date) && this.inWh(this.txWh(i)) &&
        this.matchText(q, i.Party, i.Notes, i.Truck_No, i.Driver, ...i.lines.map(l => l.Material_Name))).sort(this.byDateDesc);
    },
    get filteredMoves() {
      const q = this.txSearch.trim().toLowerCase();
      return (this.data.StockMoves || []).filter(m => this.inRange(m.Date) && (this.inWh(m.From_Warehouse) || this.inWh(m.To_Warehouse)) && this.matchText(q, m.Material_Name, m.Notes)).sort(this.byDateDesc);
    },
    get filteredPayments() {
      const q = this.txSearch.trim().toLowerCase();
      return (this.data.Payments || []).filter(p => this.inRange(p.Date) && this.matchText(q, p.Party, p.Notes)).sort(this.byDateDesc);
    },
    get periods() {
      return (this.data.Periods || []).map(p => { let s = {}; try { s = JSON.parse(p.Summary || '{}'); } catch (e) {} return { ...p, s: Object.assign({ sales: { count: 0, total: 0 }, purchases: { count: 0, total: 0 }, netProfit: 0 }, s) }; })
        .sort((a, b) => new Date(b.Cutoff) - new Date(a.Cutoff));
    },

    /* ---------- العملاء والموردين ---------- */
    partyBalance(name) { name = String(name || '').trim(); const b = this.balances.party; if (name in b) return b[name]; const rows = this.partyRows(name); return rows.length ? rows[rows.length - 1].balance : 0; },
    balanceText(b) { if (Math.abs(b) < 0.01) return 'خالص'; return this.fmt(Math.abs(b)) + (b > 0 ? ' عليه' : ' له'); },
    get allParties() {
      const map = {};
      (this.data.Parties || []).forEach(p => { map[String(p.Name).trim()] = { ...p }; });
      this.transactions.forEach(t => { const n = String(t.Party).trim(); if (n && !map[n]) map[n] = { Name: n, Kind: t.Type === 'شراء' ? 'مورد' : 'عميل', Phone: '' }; });
      // العميل/المورد النقدي يظهر فقط لو عليه أو له رصيد
      return Object.values(map).map(p => ({ ...p, balance: this.partyBalance(p.Name) }))
        .filter(p => p.ID || (p.Name !== 'مورد نقدي' && p.Name !== 'عميل نقدي') || Math.abs(p.balance) > 0.001);
    },
    get filteredParties() {
      const q = this.partySearch.trim().toLowerCase();
      return this.allParties.filter(p => {
        if (!this.matchText(q, p.Name, p.Phone)) return false;
        if (this.partyFilter === 'debt') return p.balance > 0.001;
        if (this.partyFilter === 'credit') return p.balance < -0.001;
        if (this.partyFilter === 'مورد' || this.partyFilter === 'عميل') return String(p.Kind).includes(this.partyFilter);
        return true;
      }).sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
    },
    get totalReceivable() { return this.allParties.reduce((s, p) => s + (p.balance > 0 ? p.balance : 0), 0); },
    get totalPayable() { return this.allParties.reduce((s, p) => s + (p.balance < 0 ? -p.balance : 0), 0); },

    /* ---------- كشوف الحساب ---------- */
    openingRow(amount, desc) { const a = this.num(amount); return a ? [{ date: '2000-01-01', opening: true, desc, a: a > 0 ? a : 0, b: a < 0 ? -a : 0 }] : []; },
    finishRows(rows) {
      rows.sort((x, y) => (y.opening ? 1 : 0) - (x.opening ? 1 : 0) || new Date(x.date) - new Date(y.date));
      let bal = 0;
      rows.forEach(r => { bal += this.num(r.a) - this.num(r.b); r.balance = this.round(bal); });
      return rows;
    },
    /* عميل/مورد: a = عليه ، b = له */
    partyRows(name) {
      name = String(name || '').trim(); if (!name) return [];
      const p = (this.data.Parties || []).find(x => String(x.Name).trim() === name);
      const rows = this.openingRow(p && p.Opening_Balance, 'رصيد مُرحّل من فترة سابقة');
      this.invoices.filter(i => String(i.Party).trim() === name).forEach(i => {
        const due = i.Total - i.Paid;
        if (Math.abs(due) < 0.001) return;
        rows.push({ date: i.Date, desc: 'فاتورة ' + i.Type + ': ' + this.invSummary(i) + ' = ' + this.fmt(i.Total) + ' (مدفوع ' + this.fmt(i.Paid) + ')', a: i.Type === 'بيع' ? due : 0, b: i.Type === 'شراء' ? due : 0, ref: { type: 'inv', rec: i } });
      });
      (this.data.Payments || []).filter(p => String(p.Party).trim() === name).forEach(p => {
        rows.push({ date: p.Date, desc: 'سند ' + p.Type + (p.Notes ? ' - ' + p.Notes : ''), a: p.Type === 'صرف' ? this.num(p.Amount) : 0, b: p.Type === 'قبض' ? this.num(p.Amount) : 0, ref: { type: 'pay', rec: p } });
      });
      (this.data.Expenses || []).filter(e => e.Credit === 'نعم' && String(e.Party || '').trim() === name).forEach(e => {
        rows.push({ date: e.Date, desc: 'مصاريف ' + (e.Description || e.Category), a: 0, b: this.num(e.Amount), ref: { type: 'exp', rec: e } });
      });
      return this.finishRows(rows);
    },
    /* خزنة: a = وارد ، b = منصرف */
    cashboxRows(id) {
      const cb = (this.data.Cashboxes || []).find(c => String(c.ID) === String(id));
      if (!cb) return [];
      const rows = this.openingRow(cb.Opening_Balance, 'رصيد افتتاحي');
      this.invoices.filter(i => this.moneyCb(i) === id && i.Paid).forEach(i => {
        rows.push({ date: i.Date, desc: 'فاتورة ' + i.Type + ' - ' + i.Party + ' (' + this.invSummary(i) + ')', a: i.Type === 'بيع' ? i.Paid : 0, b: i.Type === 'شراء' ? i.Paid : 0, ref: { type: 'inv', rec: i } });
      });
      (this.data.Payments || []).filter(p => this.moneyCb(p) === id).forEach(p => rows.push({ date: p.Date, desc: 'سند ' + p.Type + ' - ' + p.Party, a: p.Type === 'قبض' ? this.num(p.Amount) : 0, b: p.Type === 'صرف' ? this.num(p.Amount) : 0, ref: { type: 'pay', rec: p } }));
      (this.data.Expenses || []).filter(e => this.moneyCb(e) === id).forEach(e => rows.push({ date: e.Date, desc: 'مصروف: ' + (e.Category || e.Description), a: 0, b: this.num(e.Amount), ref: { type: 'exp', rec: e } }));
      (this.data.Advances || []).filter(a => a.Type !== 'افتتاحي' && String(a.Cashbox_ID || this.generalCb) === id).forEach(a => rows.push({ date: a.Date, desc: (a.Type === 'صرف' ? 'صرف سلفة لـ ' : 'رد سلفة من ') + a.Holder, a: a.Type === 'رد' ? this.num(a.Amount) : 0, b: a.Type === 'صرف' ? this.num(a.Amount) : 0, ref: { type: 'adv', rec: a } }));
      (this.data.CashTransfers || []).forEach(t => {
        if (t.From_Cashbox === id) rows.push({ date: t.Date, desc: 'تحويل إلى ' + this.cbName(t.To_Cashbox), a: 0, b: this.num(t.Amount), ref: { type: 'ct', rec: t } });
        if (t.To_Cashbox === id) rows.push({ date: t.Date, desc: 'تحويل من ' + this.cbName(t.From_Cashbox), a: this.num(t.Amount), b: 0, ref: { type: 'ct', rec: t } });
      });
      (this.data.PartnerTx || []).filter(r => (r.Type === 'إيداع' || r.Type === 'سحب') && String(r.Cashbox_ID || this.generalCb) === id).forEach(r => {
        const lender = this.partnerKind(r.Partner_ID) === 'مُقرض';
        rows.push({ date: r.Date, desc: (r.Type === 'إيداع' ? (lender ? 'استلام قرض من ' : 'إيداع من الشريك ') : (lender ? 'سداد قرض لـ ' : 'سحب للشريك ')) + this.partnerName(r.Partner_ID), a: r.Type === 'إيداع' ? this.num(r.Amount) : 0, b: r.Type === 'سحب' ? this.num(r.Amount) : 0, ref: { type: 'ptx', rec: r } });
      });
      (this.data.WorkerTx || []).filter(t => (t.Type === 'سلفة' || t.Type === 'راتب') && this.moneyCb(t) === id && this.num(t.Amount)).forEach(t => rows.push({ date: t.Date, desc: (t.Type === 'راتب' ? 'راتب ' + t.Period + ': ' : 'سلفة عامل: ') + this.workerName(t.Worker_ID), a: 0, b: this.num(t.Amount), ref: { type: 'wtx', rec: t } }));
      return this.finishRows(rows);
    },
    /* سلفة: a = استلم ، b = صرف/رد */
    holderRows(name) {
      name = String(name || '').trim(); if (!name) return [];
      const rows = [];
      const mine = r => String(r.Advance_Holder || '').trim() === name;
      (this.data.Advances || []).filter(a => String(a.Holder).trim() === name).forEach(a => {
        if (a.Type === 'افتتاحي') { const v = this.num(a.Amount); rows.push({ date: a.Date, desc: 'رصيد مُرحّل', a: v > 0 ? v : 0, b: v < 0 ? -v : 0 }); return; }
        rows.push({ date: a.Date, desc: a.Type === 'صرف' ? 'استلام سلفة من ' + this.cbName(a.Cashbox_ID) : 'رد إلى ' + this.cbName(a.Cashbox_ID), a: a.Type === 'صرف' ? this.num(a.Amount) : 0, b: a.Type === 'رد' ? this.num(a.Amount) : 0, ref: { type: 'adv', rec: a } });
      });
      (this.data.Expenses || []).filter(mine).forEach(e => rows.push({ date: e.Date, desc: 'مصروف: ' + (e.Category || e.Description), a: 0, b: this.num(e.Amount), ref: { type: 'exp', rec: e } }));
      this.invoices.filter(i => mine(i) && i.Paid).forEach(i => rows.push({ date: i.Date, desc: 'فاتورة شراء - ' + i.Party + ' (' + this.invSummary(i) + ')', a: 0, b: i.Paid, ref: { type: 'inv', rec: i } }));
      (this.data.Payments || []).filter(mine).forEach(p => rows.push({ date: p.Date, desc: 'دفع لـ ' + p.Party, a: 0, b: this.num(p.Amount), ref: { type: 'pay', rec: p } }));
      (this.data.WorkerTx || []).filter(t => mine(t) && this.num(t.Amount)).forEach(t => rows.push({ date: t.Date, desc: (t.Type === 'راتب' ? 'راتب ' : 'سلفة ') + this.workerName(t.Worker_ID), a: 0, b: this.num(t.Amount), ref: { type: 'wtx', rec: t } }));
      return this.finishRows(rows);
    },
    /* عامل: a = مستحق له ، b = مصروف له / عليه */
    workerRows(id) {
      const w = this.workerById(id); if (!w) return [];
      const rows = this.openingRow(w.Opening_Balance, 'رصيد سابق');
      this.workerTxs(id).forEach(t => {
        const ref = { type: 'wtx', rec: t };
        const note = t.Notes ? ' - ' + t.Notes : '';
        if (t.Type === 'سلفة') rows.push({ date: t.Date, desc: 'سلفة' + note, a: 0, b: this.num(t.Amount), ref });
        else if (t.Type === 'حافز') rows.push({ date: t.Date, desc: 'حافز' + note, a: this.num(t.Amount), b: 0, ref });
        else if (t.Type === 'خصم') rows.push({ date: t.Date, desc: 'خصم' + note, a: 0, b: this.num(t.Amount), ref });
        else rows.push({ date: t.Date, desc: 'راتب ' + t.Period + (t.Days ? ' (' + this.fmt(t.Days) + ' يوم)' : '') + ' - صُرف ' + this.fmt(t.Amount) + note, a: this.num(t.Gross), b: this.num(t.Amount), ref });
      });
      return this.finishRows(rows);
    },
    openLedger(kind, key) { this.ledger = { show: true, kind, key }; },
    get ledgerRows() {
      const { kind, key } = this.ledger;
      if (!this.ledger.show) return [];
      return { party: () => this.partyRows(key), cashbox: () => this.cashboxRows(key), holder: () => this.holderRows(key), worker: () => this.workerRows(key), partner: () => this.partnerRows(key) }[kind]();
    },
    get ledgerFinal() { const r = this.ledgerRows; return r.length ? r[r.length - 1].balance : 0; },
    get ledgerTitle() {
      const { kind, key } = this.ledger;
      return { party: 'كشف حساب: ' + key, cashbox: 'كشف خزنة: ' + this.cbName(key), holder: 'كشف سلفة: ' + key, worker: 'كشف عامل: ' + this.workerName(key), partner: (this.partnerKind(key) === 'مُقرض' ? 'كشف قرض: ' : 'كشف حساب الشريك: ') + this.partnerName(key) }[kind] || '';
    },
    get ledgerCols() { return { party: ['عليه', 'له'], cashbox: ['وارد', 'منصرف'], holder: ['استلم', 'صرف / رد'], worker: ['مستحق له', 'صُرف / عليه'], partner: ['له', 'عليه'] }[this.ledger.kind] || ['', '']; },
    ledgerBalanceText(b) {
      return { party: () => this.balanceText(b), holder: () => this.holderText(b), worker: () => this.workerText(b), partner: () => this.partnerText(b) }[this.ledger.kind]?.() ?? this.fmt(b);
    },
}));
