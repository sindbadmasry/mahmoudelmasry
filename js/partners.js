window.KhordaParts.push(() => ({
    /* ---------- الشركاء والقروض ---------- */
    /* الرصيد: موجب = له على الشركة ، سالب = عليه للشركة */
    get partners() { return this.data.Partners || []; },
    get partnersOnly() { return this.partners.filter(p => p.Kind === 'شريك'); },
    get lenders() { return this.partners.filter(p => p.Kind === 'مُقرض'); },
    partnerById(id) { return this.partners.find(p => String(p.ID) === String(id)); },
    partnerName(id) { const p = this.partnerById(id); return p ? p.Name : '؟'; },
    partnerKind(id) { const p = this.partnerById(id); return p ? p.Kind : ''; },
    get sharesTotal() { return this.round(this.partnersOnly.reduce((s, p) => s + this.num(p.Share), 0)); },
    partnerBalance(id) { const b = this.balances.partner; if (id in b) return b[id]; const r = this.partnerRows(id); return r.length ? r[r.length - 1].balance : 0; },
    partnerText(b) { if (Math.abs(b) < 0.01) return 'مسوّى'; return b > 0 ? 'له ' + this.fmt(b) : 'عليه ' + this.fmt(-b); },
    get totalLoans() { return this.lenders.reduce((s, p) => s + this.partnerBalance(p.ID), 0); },
    ptxTitle(r) {
      const lender = this.partnerKind(r.Partner_ID) === 'مُقرض';
      if (r.Type === 'إيداع') return (lender ? 'استلام قرض في ' : 'إيداع في ') + this.cbName(r.Cashbox_ID || this.generalCb);
      if (r.Type === 'سحب') return (lender ? 'سداد قرض من ' : 'سحب نقدي من ') + this.cbName(r.Cashbox_ID || this.generalCb);
      if (r.Type === 'بضاعة') return 'سحب بضاعة: ' + r.Material_Name + ' ' + this.fmt(r.Qty) + ' ' + this.unitOf(r.Material_ID) + ' من ' + this.whName(r.Warehouse_ID);
      return 'نصيبه من ' + (this.num(r.Amount) >= 0 ? 'الأرباح' : 'الخسائر') + ' (' + this.dateKey(r.Period_From) + ' إلى ' + this.dateKey(r.Period_To) + ')';
    },
    /* كشف الشريك / المُقرض: a = له ، b = عليه */
    partnerRows(id) {
      const p = this.partnerById(id); if (!p) return [];
      const rows = this.openingRow(p.Opening_Balance, 'رصيد سابق');
      const mine = r => String(r.Partner_ID || '') === String(id);
      this.invoices.filter(i => mine(i) && i.Paid).forEach(i => rows.push({ date: i.Date, desc: (i.Type === 'شراء' ? 'دفع فاتورة شراء - ' : 'استلم ثمن فاتورة بيع - ') + i.Party + ' (' + this.invSummary(i) + ')', a: i.Type === 'شراء' ? i.Paid : 0, b: i.Type === 'بيع' ? i.Paid : 0, ref: { type: 'inv', rec: i } }));
      (this.data.Payments || []).filter(mine).forEach(r => rows.push({ date: r.Date, desc: (r.Type === 'صرف' ? 'دفع لـ ' : 'استلم من ') + r.Party + (r.Notes ? ' - ' + r.Notes : ''), a: r.Type === 'صرف' ? this.num(r.Amount) : 0, b: r.Type === 'قبض' ? this.num(r.Amount) : 0, ref: { type: 'pay', rec: r } }));
      (this.data.Expenses || []).filter(mine).forEach(e => rows.push({ date: e.Date, desc: 'دفع مصروف: ' + (e.Category || e.Description), a: this.num(e.Amount), b: 0, ref: { type: 'exp', rec: e } }));
      (this.data.PartnerTx || []).filter(mine).forEach(r => {
        const v = this.num(r.Amount);
        const credit = r.Type === 'إيداع' || (r.Type === 'أرباح' && v > 0);
        rows.push({ date: r.Date, desc: this.ptxTitle(r) + (r.Notes && r.Type !== 'أرباح' ? ' - ' + r.Notes : ''), a: credit ? Math.abs(v) : 0, b: credit ? 0 : Math.abs(v), ref: r.Type === 'أرباح' ? null : { type: 'ptx', rec: r } });
      });
      return this.finishRows(rows);
    },
    /* ملخص كل شريك لتقرير الشركاء */
    partnerSummary(id) {
      const p = this.partnerById(id);
      const s = { opening: this.num(p && p.Opening_Balance), paidFor: 0, deposits: 0, collected: 0, withdrawals: 0, goods: 0, profits: 0 };
      const mine = r => String(r.Partner_ID || '') === String(id);
      this.invoices.filter(mine).forEach(i => { if (i.Type === 'شراء') s.paidFor += i.Paid; else s.collected += i.Paid; });
      (this.data.Payments || []).filter(mine).forEach(r => { if (r.Type === 'صرف') s.paidFor += this.num(r.Amount); else s.collected += this.num(r.Amount); });
      (this.data.Expenses || []).filter(mine).forEach(e => { s.paidFor += this.num(e.Amount); });
      (this.data.PartnerTx || []).filter(mine).forEach(r => {
        const v = this.num(r.Amount);
        if (r.Type === 'إيداع') s.deposits += v; else if (r.Type === 'سحب') s.withdrawals += v; else if (r.Type === 'بضاعة') s.goods += v; else if (r.Type === 'أرباح') s.profits += v;
      });
      s.balance = this.partnerBalance(id);
      return s;
    },
    get partnerTxList() { return (this.data.PartnerTx || []).slice().sort(this.byDateDesc).slice(0, 30); },

    openPartnerModal(p, kind) {
      this.partnerForm = p ? { ID: p.ID, Name: p.Name, Kind: p.Kind, Share: p.Share, Phone: p.Phone, Opening_Balance: p.Opening_Balance, Notes: p.Notes }
        : { ID: '', Name: '', Kind: kind || 'شريك', Share: '', Phone: '', Opening_Balance: '', Notes: '' };
      this.partnerModal.show = true;
    },
    async savePartner() {
      const f = this.partnerForm;
      if (!String(f.Name || '').trim()) return this.notify('أدخل الاسم', 'error');
      if (await this.run('savePartner', { ...f }, 'تم الحفظ')) this.partnerModal.show = false;
    },
    openPtxModal(p, type, rec) {
      if (rec) {
        this.ptxForm = { ID: rec.ID, orig: rec.Date, Partner_ID: rec.Partner_ID, Type: rec.Type, Amount: rec.Amount, Cashbox_ID: rec.Cashbox_ID || this.generalCb, Material_ID: rec.Material_ID || '', Qty: rec.Qty || '', Warehouse_ID: rec.Warehouse_ID || this.workWh, Date: this.dateKey(rec.Date), Notes: rec.Notes || '' };
      } else {
        this.ptxForm = { ID: '', Partner_ID: p ? p.ID : '', Type: type, Amount: '', Cashbox_ID: this.generalCb, Material_ID: '', Qty: '', Warehouse_ID: this.workWh, Date: this.today(), Notes: '' };
      }
      this.ptxModal.show = true;
    },
    get ptxLender() { return this.partnerKind(this.ptxForm.Partner_ID) === 'مُقرض'; },
    ptxTypeName(t, lender) { return lender ? { 'إيداع': 'استلام قرض', 'سحب': 'سداد قرض' }[t] : { 'إيداع': 'إيداع نقدية', 'سحب': 'سحب نقدية', 'بضاعة': 'سحب بضاعة' }[t]; },
    get ptxAvailable() {
      const f = this.ptxForm;
      let a = this.stockIn(f.Material_ID, f.Warehouse_ID);
      const old = f.ID ? (this.data.PartnerTx || []).find(r => r.ID === f.ID) : null;
      if (old && old.Type === 'بضاعة' && old.Material_ID === f.Material_ID && old.Warehouse_ID === f.Warehouse_ID) a += this.num(old.Qty);
      return a;
    },
    async savePtx() {
      const f = this.ptxForm;
      if (!f.Partner_ID) return this.notify('اختر الاسم', 'error');
      if (f.Type === 'بضاعة') {
        if (!f.Material_ID) return this.notify('اختر الصنف', 'error');
        if (this.num(f.Qty) <= 0) return this.notify('أدخل الكمية', 'error');
        if (this.num(f.Qty) > this.ptxAvailable + 0.0001) return this.notify('المتاح ' + this.fmt(this.ptxAvailable) + ' ' + this.unitOf(f.Material_ID) + ' فقط', 'error');
        if (f.Amount === '' || this.num(f.Amount) < 0) return this.notify('أدخل قيمة البضاعة', 'error');
      } else if (this.num(f.Amount) <= 0) return this.notify('أدخل المبلغ', 'error');
      const payload = { ...f, Date: f.ID ? this.editDate(f.orig, f.Date) : this.dateParam(f.Date) };
      delete payload.orig;
      if (await this.run('savePartnerTx', payload, f.ID ? 'تم حفظ التعديل' : 'تم الحفظ')) this.ptxModal.show = false;
    },

    /* ---------- توزيع الأرباح حسب النسب ---------- */
    get lastDistributed() {
      let last = this.dateKey(this.setting('Profit_Closed_To', ''));
      (this.data.PartnerTx || []).filter(r => r.Type === 'أرباح').forEach(r => { const k = this.dateKey(r.Period_To); if (k > last) last = k; });
      return last;
    },
    get firstDataDay() {
      let first = '';
      ['Transactions', 'StockMoves', 'Payments', 'Expenses', 'WorkerTx', 'Sorts', 'PartnerTx'].forEach(k => (this.data[k] || []).forEach(r => { const d = this.dateKey(r.Date); if (d && (!first || d < first)) first = d; }));
      return first || this.today();
    },
    nextDay(k) { const d = new Date(k + 'T12:00:00'); d.setDate(d.getDate() + 1); return this.dateKey(d); },
    get undistributedFrom() { return this.lastDistributed ? this.nextDay(this.lastDistributed) : this.firstDataDay; },
    get undistributed() { return this.undistributedFrom > this.today() ? 0 : this.round(this.profitStats(this.undistributedFrom, this.today(), '').netProfit); },
    openDistribute() {
      if (!this.partnersOnly.some(p => this.num(p.Share) > 0)) return this.notify('حدد نسب الشركاء أولاً', 'error');
      this.distW = { show: true, from: this.undistributedFrom, to: this.today(), notes: '' };
    },
    get distStats() { return this.profitStats(this.distW.from, this.distW.to, ''); },
    get distProfit() { return this.round(this.distStats.netProfit); },
    async saveDistribute() {
      const w = this.distW;
      if (!w.from || !w.to || w.from > w.to) return this.notify('حدد الفترة', 'error');
      if (!this.distProfit) return this.notify('لا يوجد ربح أو خسارة في هذه الفترة', 'error');
      this.confirmAction('توزيع ' + (this.distProfit >= 0 ? 'ربح ' : 'خسارة ') + this.fmt(Math.abs(this.distProfit)) + ' ج على الشركاء حسب نسبهم؟', async () => {
        if (await this.run('distributeProfit', { From: w.from, To: w.to, Profit: this.distProfit, Notes: w.notes }, 'تم توزيع الأرباح')) this.distW.show = false;
      });
    },

    /* ---------- مركز الشركة (الأصول والالتزامات) ---------- */
    get companyPosition() {
      const stock = this.stockValue('');
      const receivable = this.totalReceivable, payable = this.totalPayable;
      const advances = this.totalAdvances, workerLoans = this.workersLoans;
      const workersDue = this.workers.reduce((s, w) => s + Math.max(this.workerBalance(w.ID), 0), 0);
      const loans = Math.max(this.totalLoans, 0);
      const assets = this.totalCash + stock + receivable + advances + workerLoans;
      const liabilities = payable + loans + workersDue;
      const net = assets - liabilities;
      const partnersBal = this.partnersOnly.reduce((s, p) => s + this.partnerBalance(p.ID), 0);
      return { cash: this.totalCash, stock, receivable, advances, workerLoans, payable, loans, workersDue, assets, liabilities, net, partnersBal, capital: net - partnersBal };
    },
    /* نصيب الشريك من صافي قيمة المشروع = رصيده الجاري + نسبته من (رأس المال والأرباح غير الموزعة) */
    partnerWorth(p) { return this.partnerBalance(p.ID) + this.companyPosition.capital * this.num(p.Share) / 100; },
    printPartnersReport() {
      const e = s => this.escape(s), pos = this.companyPosition;
      const rows = this.partners.map(p => { const s = this.partnerSummary(p.ID); return `<tr><td>${e(p.Name)}${p.Kind === 'شريك' ? ' (' + this.fmt(p.Share) + '%)' : ' (مُقرض)'}</td><td>${this.fmt(s.opening)}</td><td>${this.fmt(s.deposits)}</td><td>${this.fmt(s.paidFor)}</td><td>${this.fmt(s.profits)}</td><td>${this.fmt(s.withdrawals)}</td><td>${this.fmt(s.collected)}</td><td>${this.fmt(s.goods)}</td><td><b>${e(this.partnerText(s.balance))}</b></td></tr>`; }).join('');
      const worth = this.partnersOnly.map(p => `<tr><td>${e(p.Name)}</td><td>${this.fmt(p.Share)}%</td><td>${this.fmt(this.partnerBalance(p.ID))}</td><td><b>${this.fmt(this.partnerWorth(p))}</b></td></tr>`).join('');
      const body = `${this.printHeader()}<h3>تقرير الشركاء والقروض حتى ${e(this.today())}</h3>
        <table><tr><th>الاسم</th><th>رصيد سابق</th><th>إيداعات</th><th>دفع عن الشركة</th><th>أرباح</th><th>سحب نقدي</th><th>تحصيل لحسابه</th><th>بضاعة</th><th>الرصيد</th></tr>${rows}</table>
        <h3>مركز الشركة</h3><table>
        <tr><td>النقدية</td><td>${this.fmt(pos.cash)}</td></tr><tr><td>البضاعة (بالتكلفة)</td><td>${this.fmt(pos.stock)}</td></tr>
        <tr><td>مستحقات على العملاء</td><td>${this.fmt(pos.receivable)}</td></tr><tr><td>سلف وعهد وسلف عمال</td><td>${this.fmt(pos.advances + pos.workerLoans)}</td></tr>
        <tr><th>إجمالي الأصول</th><th>${this.fmt(pos.assets)}</th></tr>
        <tr><td>للموردين</td><td>${this.fmt(pos.payable)}</td></tr><tr><td>القروض</td><td>${this.fmt(pos.loans)}</td></tr><tr><td>مستحقات العمال</td><td>${this.fmt(pos.workersDue)}</td></tr>
        <tr><th>إجمالي الالتزامات</th><th>${this.fmt(pos.liabilities)}</th></tr>
        <tr><th>صافي قيمة المشروع</th><th>${this.fmt(pos.net)}</th></tr>
        <tr><td>أرباح لم توزع بعد (من ${e(this.undistributedFrom)})</td><td>${this.fmt(this.undistributed)}</td></tr></table>
        <h3>نصيب كل شريك</h3><table><tr><th>الشريك</th><th>النسبة</th><th>رصيده الجاري</th><th>نصيبه من صافي قيمة المشروع</th></tr>${worth}</table>`;
      this.printHtml('تقرير الشركاء', body);
    },
}));
