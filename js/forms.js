window.KhordaParts.push(() => ({
    /* ---------- تعديل أي سجل (للمدير) ---------- */
    deleteActionOf(type) { return { inv: 'deleteInvoice', tx: 'deleteTransaction', move: 'deleteStockMove', pay: 'deletePayment', exp: 'deleteExpense', adv: 'deleteAdvance', ct: 'deleteCashTransfer', wtx: 'deleteWorkerTx', sort: 'deleteSort', ptx: 'deletePartnerTx' }[type]; },
    openEdit(ref) {
      const r = ref.rec;
      this.ledger.show = false;
      if (ref.type === 'inv') this.openInvoice(r.Type, null, r);
      else if (ref.type === 'move') this.openMoveModal(r.Type, null, r);
      else if (ref.type === 'pay') this.openPaymentModal(r.Type, '', '', r);
      else if (ref.type === 'exp' && r.Ref_ID) {
        const inv = this.invoices.find(i => i.ID === r.Ref_ID), mv = (this.data.StockMoves || []).find(m => m.ID === r.Ref_ID);
        if (inv) this.openInvoice(inv.Type, null, inv); else if (mv) this.openMoveModal(mv.Type, null, mv); else this.notify('الفاتورة / الحركة المرتبطة غير موجودة', 'error');
      }
      else if (ref.type === 'exp') this.openExpenseModal('', r);
      else if (ref.type === 'adv') this.openAdvanceModal(r.Type, '', '', r);
      else if (ref.type === 'ct') this.openCashTransferModal(r);
      else if (ref.type === 'sort') this.openSortModal(r);
      else if (ref.type === 'ptx') this.openPtxModal(null, r.Type, r);
      else if (ref.type === 'wtx') { const w = this.workerById(r.Worker_ID); if (r.Type === 'راتب') this.openSalaryModal(w, r); else this.openWtxModal(w, r.Type, r); }
    },

    /* ---------- فواتير الشراء / البيع (متعددة الأصناف) ---------- */
    openTxModal(type, mat, rec) { this.openInvoice(type, mat, rec); },
    invSummary(i) { return i.lines.map(l => l.Material_Name + ' ' + this.txQtyText(l)).join('، '); },
    newLine(mat) {
      const l = { key: ++this.lineKey, Material_ID: mat ? mat.ID : '', Pack_Name: '', useScale: false, Gross: '', Tare: '', Qty: '', Unit_Price: '' };
      if (mat) this.onLineMaterial(l);
      return l;
    },
    openInvoice(type, mat, inv) {
      if (inv) {
        const cash = inv.Party === 'مورد نقدي' || inv.Party === 'عميل نقدي';
        this.invForm = {
          ID: inv.ID, orig: inv.Date, Type: inv.Type, Warehouse_ID: this.txWh(inv), Party: cash ? '' : inv.Party,
          Paid: Math.abs(inv.Paid - inv.Total) < 0.01 ? '' : inv.Paid, Source: this.srcOf(inv), Date: this.dateKey(inv.Date), Notes: inv.Notes || '',
          Truck_No: inv.Truck_No || '', Driver: inv.Driver || '', Photos: this.photoIds(inv.Photos), newPhotos: [],
          lines: inv.lines.map(t => ({ key: ++this.lineKey, Material_ID: t.Material_ID, Pack_Name: t.Pack_Name || '', useScale: !!t.Gross, Gross: t.Gross, Tare: t.Tare, Qty: t.Pack_Name ? t.Pack_Qty : t.Qty, Unit_Price: t.Unit_Price })),
          T: this.newTransport(inv, this.txWh(inv), inv.Type === 'شراء')
        };
      } else {
        const wh = this.myWarehouses.some(w => w.ID === this.workWh) ? this.workWh : (this.myWarehouses[0] || {}).ID;
        this.invForm = { ID: '', Type: type, Warehouse_ID: wh, Party: '', Paid: '', Source: 'CB:' + this.whCashbox(wh), Date: this.today(), Notes: '', Truck_No: '', Driver: '', Photos: [], newPhotos: [], lines: [], T: this.newTransport(null, wh, type === 'شراء') };
        this.invForm.lines.push(this.newLine(mat));
      }
      this.invModal.show = true;
    },
    /* ---------- مصاريف النقل (فاتورة / نقل بين المخازن) ---------- */
    newTransport(rec, wh, inCost) {
      const e = rec ? (this.data.Expenses || []).find(x => x.Ref_ID === rec.ID) : null;
      if (e) return { on: true, Mode: e.Rate_Mode || 'fixed', Rate: e.Rate, Amount: e.Amount, Party: e.Party || '', Pay: e.Credit === 'نعم' ? 'credit' : 'now', In_Cost: e.In_Cost === 'نعم', Source: e.Credit === 'نعم' ? 'CB:' + this.whCashbox(wh) : this.srcOf(e) };
      return { on: false, Mode: 'fixed', Rate: '', Amount: '', Party: '', Pay: 'now', In_Cost: !!inCost, Source: 'CB:' + this.whCashbox(wh) };
    },
    trAmount(t, qty) {
      if (!t || !t.on) return 0;
      return t.Mode === 'fixed' ? this.round(this.num(t.Amount)) : this.round(this.num(t.Rate) * this.num(qty) / (t.Mode === 'ton' ? 1000 : 1));
    },
    trPayload(t, qty, allowInCost) {
      if (!t || !t.on || this.trAmount(t, qty) <= 0) return null;
      return { Mode: t.Mode, Rate: t.Rate, Amount: t.Mode === 'fixed' ? t.Amount : '', Party: t.Party, Credit: t.Pay === 'credit', In_Cost: !!(allowInCost && t.In_Cost), ...(t.Pay === 'credit' ? {} : this.parseSource(t.Source)) };
    },
    trCheck(t, qty) {
      if (!t || !t.on) return '';
      if (this.trAmount(t, qty) <= 0) return 'أدخل مبلغ مصاريف النقل أو ألغِ اختيارها';
      if (t.Pay === 'credit' && !String(t.Party || '').trim()) return 'اكتب اسم الناقل لتسجيل النقل آجلاً على حسابه';
      return '';
    },
    get invQty() { return this.invForm.lines.reduce((s, l) => s + this.lineBase(l), 0); },
    get moveQty() { return this.num(this.moveForm.Qty_Sent) * this.moveFactor; },

    /* ---------- اختيار عدة أصناف مرة واحدة ---------- */
    openPicker() {
      const have = new Set(this.invForm.lines.filter(l => l.Material_ID).map(l => l.Material_ID));
      const rows = this.sortedMaterials.filter(m => !have.has(m.ID)).map(m => ({ id: m.ID, qty: '', pack: '' }));
      if (!rows.length) return this.notify('كل الأصناف مضافة بالفعل', 'error');
      this.pickW = { show: true, q: '', rows };
    },
    get pickRows() {
      const q = this.pickW.q.trim().toLowerCase();
      return this.pickW.rows.filter(r => { const m = this.materialById(r.id); return m && (!q || String(m.Name).toLowerCase().includes(q) || String(m.Category || '').toLowerCase().includes(q)); });
    },
    get pickCount() { return this.pickW.rows.filter(r => this.num(r.qty) > 0).length; },
    applyPicker() {
      const chosen = this.pickW.rows.filter(r => this.num(r.qty) > 0);
      if (!chosen.length) return this.notify('اكتب الكمية أمام الأصناف المطلوبة', 'error');
      this.invForm.lines = this.invForm.lines.filter(l => l.Material_ID || this.num(l.Qty));
      chosen.forEach(r => {
        const l = this.newLine();
        l.Material_ID = r.id; l.Pack_Name = r.pack;
        this.onLineMaterial(l);
        l.Qty = r.qty;
        this.invForm.lines.push(l);
      });
      if (!this.invForm.lines.length) this.invForm.lines.push(this.newLine());
      this.pickW.show = false;
      this.notify('تمت إضافة ' + chosen.length + ' صنف');
    },
    setInvType(type) {
      this.invForm.Type = type;
      if (type === 'بيع' && this.invForm.Source.startsWith('ADV:')) this.invForm.Source = 'CB:' + this.whCashbox(this.invForm.Warehouse_ID);
      this.invForm.lines.forEach(l => this.onLineMaterial(l));
    },
    onInvWarehouseChange() { if (!/^(ADV|PRT):/.test(this.invForm.Source)) this.invForm.Source = 'CB:' + this.whCashbox(this.invForm.Warehouse_ID); },
    lineMat(l) { return this.materialById(l.Material_ID); },
    lineFactor(l) { const p = this.packOf(this.lineMat(l), l.Pack_Name); return p ? this.num(p.Factor) : 1; },
    lineUnitName(l) { return l.Pack_Name || (this.lineMat(l) ? this.lineMat(l).Unit : 'وحدة'); },
    lineUnits(l) { return l.useScale && !l.Pack_Name ? Math.round((this.num(l.Gross) - this.num(l.Tare)) * 1000) / 1000 : this.num(l.Qty); },
    lineBase(l) { return Math.round(this.lineUnits(l) * this.lineFactor(l) * 1000) / 1000; },
    lineTotal(l) { return this.round(this.lineUnits(l) * this.num(l.Unit_Price)); },
    onLineMaterial(l) {
      const m = this.lineMat(l);
      if (!m) return;
      const p = this.packOf(m, l.Pack_Name);
      if (p) { l.useScale = false; l.Unit_Price = this.round(this.invForm.Type === 'شراء' ? (this.num(p.Buy_Price) || this.num(m.Buy_Price) * this.num(p.Factor)) : p.Sell_Price); }
      else { l.Pack_Name = ''; l.Unit_Price = this.invForm.Type === 'شراء' ? m.Buy_Price : m.Sell_Price; }
    },
    get invTotal() { return this.round(this.invForm.lines.reduce((s, l) => s + this.lineTotal(l), 0)); },
    /* تحذير لو الكمية المطلوبة أكبر من المتاح (مع احتساب الفاتورة القديمة عند التعديل) */
    get invShortages() {
      const f = this.invForm;
      if (f.Type !== 'بيع') return [];
      const need = {};
      f.lines.forEach(l => { if (l.Material_ID) need[l.Material_ID] = (need[l.Material_ID] || 0) + this.lineBase(l); });
      const old = f.ID ? this.invoices.find(i => i.ID === f.ID) : null;
      return Object.keys(need).map(id => {
        let avail = this.stockIn(id, f.Warehouse_ID);
        if (old && old.Type === 'بيع' && this.txWh(old) === f.Warehouse_ID) old.lines.filter(l => l.Material_ID === id).forEach(l => { avail += this.num(l.Qty); });
        const m = this.materialById(id);
        return need[id] > avail + 0.0001 ? 'الكمية المطلوبة من ' + m.Name + ' (' + this.fmt(need[id]) + ') أكبر من المتاح (' + this.fmt(avail) + ' ' + m.Unit + ')' : '';
      }).filter(Boolean);
    },
    async saveInvoice() {
      const f = this.invForm;
      for (const [i, l] of f.lines.entries()) {
        if (!l.Material_ID) return this.notify('اختر الصنف في السطر ' + (i + 1), 'error');
        if (this.lineUnits(l) <= 0) return this.notify('الكمية في السطر ' + (i + 1) + ' يجب أن تكون أكبر من صفر', 'error');
        if (l.Unit_Price === '' || this.num(l.Unit_Price) < 0) return this.notify('أدخل السعر في السطر ' + (i + 1), 'error');
      }
      if (this.invShortages.length) return this.notify(this.invShortages[0], 'error');
      if (f.Paid !== '' && this.num(f.Paid) > this.invTotal + 0.001) return this.notify('المدفوع أكبر من إجمالي الفاتورة', 'error');
      const trErr = this.trCheck(f.T, this.invQty);
      if (trErr) return this.notify(trErr, 'error');
      const photos = f.Photos.slice();
      if (f.newPhotos.length) {
        this.loading = true; this.loadingText = 'جاري رفع الصور...';
        for (const data of f.newPhotos) {
          const r = await this.callApi('uploadPhoto', { data, name: 'فاتورة ' + f.Type + (f.Party ? ' - ' + f.Party : '') });
          if (!r || !r.success) { this.loading = false; this.loadingText = ''; return this.notify(r && r.offline && !this.isOffline ? 'رفع الصور يحتاج إنترنت. احذف الصور الجديدة لحفظ الفاتورة بدونها، أو انتظر الاتصال.' : (r && r.error) || 'فشل رفع الصورة', 'error'); }
          photos.push(r.id);
        }
        this.loading = false; this.loadingText = '';
        f.Photos = photos; f.newPhotos = [];
      }
      const payload = {
        ID: f.ID || '', Type: f.Type, Warehouse_ID: f.Warehouse_ID, Party: f.Party, Paid: f.Paid, Notes: f.Notes, Truck_No: f.Truck_No, Driver: f.Driver, Photos: photos.join(','),
        Date: f.ID ? this.editDate(f.orig, f.Date) : this.dateParam(f.Date), ...this.parseSource(f.Source), Transport: this.trPayload(f.T, this.invQty, f.Type === 'شراء'),
        lines: f.lines.map(l => {
          const scale = l.useScale && !l.Pack_Name;
          return { Material_ID: l.Material_ID, Gross: scale ? l.Gross : '', Tare: scale ? l.Tare : '', Qty: l.Pack_Name ? '' : this.lineUnits(l),
            Pack_Name: l.Pack_Name, Pack_Factor: l.Pack_Name ? this.lineFactor(l) : '', Pack_Qty: l.Pack_Name ? this.lineUnits(l) : '', Unit_Price: l.Unit_Price };
        })
      };
      if (await this.run('saveInvoice', payload, f.ID ? 'تم حفظ التعديل' : 'تم حفظ الفاتورة', { queue: true, label: 'فاتورة ' + f.Type + (f.Party ? ' - ' + f.Party : '') + ' (' + this.fmt(this.invTotal) + ' ج)' })) this.invModal.show = false;
    },

    /* ---------- الصور ---------- */
    photoIds(s) { return String(s || '').split(',').map(x => x.trim()).filter(Boolean); },
    localPhoto(id) {
      if (!(id in this.localPhotos)) { this.localPhotos[id] = ''; KhordaLocal.photo(id).then(u => { this.localPhotos[id] = u; }); }
      return this.localPhotos[id];
    },
    photoThumb(id) { return String(id).startsWith('LOCAL-') ? this.localPhoto(id) : 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(id) + '&sz=w200'; },
    photoUrl(id) { return String(id).startsWith('LOCAL-') ? this.localPhoto(id) : 'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/view'; },
    resizeImage(file, max = 1280, q = 0.7) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const k = Math.min(1, max / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          URL.revokeObjectURL(img.src);
          resolve(c.toDataURL('image/jpeg', q));
        };
        img.onerror = () => reject(new Error('تعذر قراءة الصورة'));
        img.src = URL.createObjectURL(file);
      });
    },
    async addPhotos(ev) {
      for (const file of [...ev.target.files]) {
        try { this.invForm.newPhotos.push(await this.resizeImage(file)); } catch (e) { this.notify(e.message, 'error'); }
      }
      ev.target.value = '';
    },

    /* ---------- واتساب ---------- */
    waNumber(phone) {
      let d = String(phone || '').replace(/\D/g, '');
      if (d.startsWith('00')) d = d.slice(2);
      if (d.startsWith('0') && d.length === 11) d = '20' + d.slice(1);
      else if (d.length === 10 && d.startsWith('1')) d = '20' + d;
      return d;
    },
    partyPhone(name) { const p = (this.data.Parties || []).find(x => String(x.Name).trim() === String(name).trim()); return p ? p.Phone : ''; },
    waOpen(phone, text) { window.open('https://wa.me/' + this.waNumber(phone) + '?text=' + encodeURIComponent(text), '_blank'); },
    waInvoice(inv) {
      const lines = inv.lines.map(l => '• ' + l.Material_Name + ': ' + this.txQtyText(l) + ' × ' + this.fmt(l.Unit_Price) + ' = ' + this.fmt(l.Total));
      const rest = inv.Total - inv.Paid;
      const parts = [this.shopName, 'فاتورة ' + inv.Type + ' رقم ' + inv.ID, 'التاريخ: ' + this.fmtDate(inv.Date, true), inv.Truck_No ? 'رقم العربية: ' + inv.Truck_No : '', '', ...lines, '',
        'الإجمالي: ' + this.fmt(inv.Total) + ' ج', 'المدفوع: ' + this.fmt(inv.Paid) + ' ج', rest > 0.001 ? 'المتبقي: ' + this.fmt(rest) + ' ج' : ''];
      if (!this.limited && inv.Party !== 'عميل نقدي' && inv.Party !== 'مورد نقدي') parts.push('رصيد الحساب الحالي: ' + this.balanceText(this.partyBalance(inv.Party)));
      this.waOpen(this.partyPhone(inv.Party), parts.filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n'));
    },
    waStatement(name) {
      const rows = this.partyRows(name).slice(-10);
      const text = [this.shopName, 'كشف حساب: ' + name, 'حتى ' + this.today(), '', ...rows.map(r => (r.opening ? 'رصيد سابق' : this.fmtDate(r.date)) + ' — ' + r.desc + ' — الرصيد: ' + this.balanceText(r.balance)), '', 'الرصيد النهائي: ' + this.balanceText(this.partyBalance(name))].join('\n');
      this.waOpen(this.partyPhone(name), text);
    },
    confirmDelete(action, id, message, key = 'id') {
      this.confirmAction(message, () => this.run(action, { [key]: id }, 'تم الحذف'));
    },

    /* ---------- نقل / هالك / جرد ---------- */
    openMoveModal(type, mat, rec) {
      if (rec) {
        const f = rec.Pack_Name ? this.num(rec.Pack_Factor) || 1 : 1;
        this.moveForm = {
          ID: rec.ID, orig: rec.Date, Type: rec.Type, Material_ID: rec.Material_ID, From_Warehouse: rec.From_Warehouse, To_Warehouse: rec.To_Warehouse || '',
          Pack_Name: rec.Type === 'جرد' ? '' : (rec.Pack_Name || ''),
          Qty_Sent: rec.Type === 'نقل' ? this.num(rec.Qty_Sent) / f : '', Qty_Received: rec.Type === 'نقل' ? this.num(rec.Qty_Received) / f : '',
          Waste_Qty: rec.Type === 'هالك' ? this.num(rec.Waste_Qty) / f : '', Actual_Qty: rec.Type === 'جرد' ? rec.Qty_Received : '',
          Date: this.dateKey(rec.Date), Notes: rec.Notes, T: this.newTransport(rec, rec.From_Warehouse)
        };
      } else {
        const from = this.myWarehouses.some(w => w.ID === (this.stockWh || this.workWh)) ? (this.stockWh || this.workWh) : (this.myWarehouses[0] || {}).ID;
        this.moveForm = { ID: '', Type: type, Material_ID: mat ? mat.ID : '', From_Warehouse: from, To_Warehouse: '', Pack_Name: '', Qty_Sent: '', Qty_Received: '', Waste_Qty: '', Actual_Qty: '', Date: this.today(), Notes: '', T: this.newTransport(null, from) };
      }
      this.moveModal.show = true;
    },
    get moveMat() { return this.materialById(this.moveForm.Material_ID); },
    get moveFactor() { const p = this.packOf(this.moveMat, this.moveForm.Pack_Name); return p ? this.num(p.Factor) : 1; },
    get moveUnitName() { return this.moveForm.Pack_Name || (this.moveMat ? this.moveMat.Unit : ''); },
    get moveAvailable() { return this.stockIn(this.moveForm.Material_ID, this.moveForm.From_Warehouse); },
    get moveWaste() {
      if (this.moveForm.Qty_Received === '' || this.moveForm.Qty_Received === undefined) return 0;
      return Math.max(Math.round((this.num(this.moveForm.Qty_Sent) - this.num(this.moveForm.Qty_Received)) * 1000) / 1000, 0);
    },
    async saveMove() {
      const f = this.moveForm;
      if (!f.Material_ID) return this.notify('اختر الصنف', 'error');
      if (f.Type === 'نقل' && (!f.To_Warehouse || f.To_Warehouse === f.From_Warehouse)) return this.notify('اختر مخزن الاستلام', 'error');
      if (f.Type === 'نقل' && this.num(f.Qty_Sent) <= 0) return this.notify('أدخل الكمية المرسلة', 'error');
      if (f.Type === 'هالك' && this.num(f.Waste_Qty) <= 0) return this.notify('أدخل كمية الهالك', 'error');
      if (f.Type === 'جرد' && f.Actual_Qty === '') return this.notify('أدخل الرصيد الفعلي', 'error');
      const trErr = f.Type === 'نقل' ? this.trCheck(f.T, this.moveQty) : '';
      if (trErr) return this.notify(trErr, 'error');
      const payload = { ...f, Pack_Factor: f.Pack_Name ? this.moveFactor : '', Date: f.ID ? this.editDate(f.orig, f.Date) : this.dateParam(f.Date), Transport: f.Type === 'نقل' ? this.trPayload(f.T, this.moveQty, false) : null };
      delete payload.orig; delete payload.T;
      if (await this.run('saveStockMove', payload, f.ID ? 'تم حفظ التعديل' : 'تم الحفظ', { queue: true, label: f.Type + ' ' + this.unitOf(f.Material_ID) + ' ' + ((this.materialById(f.Material_ID) || {}).Name || '') })) this.moveModal.show = false;
    },

    /* ---------- الأصناف والمخازن والخزائن ---------- */
    openMaterialModal(m) {
      this.matForm = m ? { ID: m.ID, Name: m.Name, Category: m.Category || '', Unit: m.Unit || 'كجم', Buy_Price: m.Buy_Price, Sell_Price: m.Sell_Price, Min_Stock: m.Min_Stock, Notes: m.Notes, Packages: this.packs(m).map(p => ({ ...p })) }
                       : { ID: '', Name: '', Category: this.stockCat || '', Unit: 'كجم', Buy_Price: '', Sell_Price: '', Stock: 0, Warehouse_ID: this.stockWh || this.workWh, Min_Stock: 0, Notes: '', Packages: [] };
      this.matModal.show = true;
    },
    async saveMaterial() {
      if (!this.matForm.Name) return this.notify('أدخل اسم الصنف', 'error');
      const packs = this.matForm.Packages.filter(p => String(p.Name || '').trim());
      if (packs.some(p => this.num(p.Factor) <= 0)) return this.notify('أدخل عدد الوحدات داخل كل عبوة', 'error');
      if (await this.run('saveMaterial', { ...this.matForm, Packages: packs }, 'تم حفظ الصنف')) this.matModal.show = false;
    },
    openWarehouseModal(w) {
      this.whForm = w ? { ID: w.ID, Name: w.Name, Location: w.Location, Notes: w.Notes } : { ID: '', Name: '', Location: '', Notes: '', createCashbox: true, Opening_Balance: 0 };
      this.whModal.show = true;
    },
    async saveWarehouse() {
      if (!this.whForm.Name) return this.notify('أدخل اسم المخزن', 'error');
      if (await this.run('saveWarehouse', this.whForm, 'تم حفظ المخزن')) this.whModal.show = false;
    },
    openCashboxModal(c) {
      this.cbForm = c ? { ID: c.ID, Name: c.Name, Warehouse_ID: c.Warehouse_ID || '', Opening_Balance: c.Opening_Balance, Notes: c.Notes, isGeneral: c.Is_General === 'نعم' }
                      : { ID: '', Name: '', Warehouse_ID: '', Opening_Balance: 0, Notes: '', isGeneral: false };
      this.cbModal.show = true;
    },
    async saveCashbox() {
      if (!this.cbForm.Name) return this.notify('أدخل اسم الخزنة', 'error');
      if (await this.run('saveCashbox', this.cbForm, 'تم حفظ الخزنة')) this.cbModal.show = false;
    },
    openCashTransferModal(rec) {
      if (rec) { this.ctForm = { ID: rec.ID, orig: rec.Date, From_Cashbox: rec.From_Cashbox, To_Cashbox: rec.To_Cashbox, Amount: rec.Amount, Date: this.dateKey(rec.Date), Notes: rec.Notes }; }
      else {
        const from = this.whCashbox(this.workWh);
        this.ctForm = { ID: '', From_Cashbox: from, To_Cashbox: from === this.generalCb ? '' : this.generalCb, Amount: '', Date: this.today(), Notes: '' };
      }
      this.ctModal.show = true;
    },
    async saveCashTransfer() {
      const f = this.ctForm;
      if (!f.To_Cashbox || f.To_Cashbox === f.From_Cashbox) return this.notify('اختر خزنتين مختلفتين', 'error');
      if (this.num(f.Amount) <= 0) return this.notify('أدخل المبلغ', 'error');
      if (await this.run('saveCashTransfer', { ID: f.ID, From_Cashbox: f.From_Cashbox, To_Cashbox: f.To_Cashbox, Amount: f.Amount, Notes: f.Notes, Date: f.ID ? this.editDate(f.orig, f.Date) : this.dateParam(f.Date) }, f.ID ? 'تم حفظ التعديل' : 'تم التحويل', { queue: true, label: 'تحويل ' + this.fmt(f.Amount) + ' ج' })) this.ctModal.show = false;
    },
    openAdvanceModal(type, holder = '', amount = '', rec) {
      if (rec) this.advForm = { ID: rec.ID, orig: rec.Date, Type: rec.Type, Holder: rec.Holder, Cashbox_ID: rec.Cashbox_ID || this.generalCb, Amount: rec.Amount, Date: this.dateKey(rec.Date), Notes: rec.Notes };
      else this.advForm = { ID: '', Type: this.isAdmin ? type : 'رد', Holder: holder, Cashbox_ID: this.generalCb, Amount: amount || '', Date: this.today(), Notes: '' };
      this.advModal.show = true;
    },
    async saveAdvance() {
      const f = this.advForm;
      if (!f.Holder) return this.notify('أدخل اسم المحاسب', 'error');
      if (this.num(f.Amount) <= 0) return this.notify('أدخل المبلغ', 'error');
      if (await this.run('saveAdvance', { ID: f.ID, Type: f.Type, Holder: f.Holder, Cashbox_ID: f.Cashbox_ID, Amount: f.Amount, Notes: f.Notes, Date: f.ID ? this.editDate(f.orig, f.Date) : this.dateParam(f.Date) }, 'تم الحفظ', { queue: true, label: (f.Type === 'صرف' ? 'صرف سلفة لـ ' : 'رد سلفة من ') + f.Holder })) this.advModal.show = false;
    },

    /* ---------- السندات والمصروفات ---------- */
    openPaymentModal(type, party = '', amount = '', rec) {
      if (rec) this.payForm = { ID: rec.ID, orig: rec.Date, Type: rec.Type, Party: rec.Party, Amount: rec.Amount, Source: this.srcOf(rec), Date: this.dateKey(rec.Date), Notes: rec.Notes };
      else this.payForm = { ID: '', Type: type, Party: party, Amount: amount || '', Source: 'CB:' + this.whCashbox(this.workWh), Date: this.today(), Notes: '' };
      this.payModal.show = true;
    },
    setPayType(type) {
      this.payForm.Type = type;
      if (type === 'قبض' && this.payForm.Source.startsWith('ADV:')) this.payForm.Source = 'CB:' + this.whCashbox(this.workWh);
    },
    async savePayment() {
      const f = this.payForm;
      if (!f.Party || this.num(f.Amount) <= 0) return this.notify('أدخل الاسم والمبلغ', 'error');
      const p = { ID: f.ID, Type: f.Type, Party: f.Party, Amount: f.Amount, Notes: f.Notes, Date: f.ID ? this.editDate(f.orig, f.Date) : this.dateParam(f.Date), ...this.parseSource(f.Source) };
      if (await this.run('savePayment', p, f.ID ? 'تم حفظ التعديل' : 'تم حفظ السند', { queue: true, label: 'سند ' + f.Type + ' - ' + f.Party + ' (' + this.fmt(f.Amount) + ' ج)' })) this.payModal.show = false;
    },
    openExpenseModal(source, rec) {
      if (rec) this.expForm = { ID: rec.ID, orig: rec.Date, Category: rec.Category || '', Description: rec.Description === rec.Category ? '' : rec.Description, Amount: rec.Amount, Source: this.srcOf(rec), Warehouse_ID: rec.Warehouse_ID || '', Date: this.dateKey(rec.Date), Notes: rec.Notes };
      else this.expForm = { ID: '', Category: this.expFilter.cat || '', Description: '', Amount: '', Source: source || ('CB:' + this.whCashbox(this.workWh)), Warehouse_ID: this.defaultWh || '', Date: this.today(), Notes: '' };
      this.expModal.show = true;
    },
    async saveExpense() {
      const f = this.expForm;
      if ((!f.Category && !f.Description) || this.num(f.Amount) <= 0) return this.notify('أدخل التصنيف أو البيان والمبلغ', 'error');
      const src = this.parseSource(f.Source);
      const p = { ID: f.ID, Category: f.Category, Description: f.Description, Amount: f.Amount, Notes: f.Notes, Date: f.ID ? this.editDate(f.orig, f.Date) : this.dateParam(f.Date), Warehouse_ID: src.Advance_Holder ? f.Warehouse_ID : '', ...src };
      if (await this.run('saveExpense', p, f.ID ? 'تم حفظ التعديل' : 'تم تسجيل المصروف', { queue: true, label: 'مصروف ' + (f.Category || f.Description) + ' (' + this.fmt(f.Amount) + ' ج)' })) this.expModal.show = false;
    },

    /* ---------- العمال والرواتب ---------- */
    openWorkerModal(w) {
      this.workerForm = w ? { ID: w.ID, Name: w.Name, Job: w.Job, Warehouse_ID: w.Warehouse_ID || '', Phone: w.Phone, Pay_Type: w.Pay_Type || 'شهري', Rate: w.Rate, Active: w.Active !== 'لا', Notes: w.Notes }
                          : { ID: '', Name: '', Job: '', Warehouse_ID: this.defaultWh || '', Phone: '', Pay_Type: 'شهري', Rate: '', Active: true, Opening_Balance: '', Notes: '' };
      this.workerModal.show = true;
    },
    async saveWorker() {
      if (!this.workerForm.Name) return this.notify('أدخل اسم العامل', 'error');
      if (await this.run('saveWorker', this.workerForm, 'تم حفظ بيانات العامل')) this.workerModal.show = false;
    },
    openWtxModal(w, type, rec) {
      if (rec) this.wtxForm = { ID: rec.ID, orig: rec.Date, Worker_ID: rec.Worker_ID, Type: rec.Type, Amount: rec.Amount, Source: this.srcOf(rec), Date: this.dateKey(rec.Date), Notes: rec.Notes };
      else this.wtxForm = { ID: '', Worker_ID: w.ID, Type: this.isAdmin ? type : 'سلفة', Amount: '', Source: 'CB:' + this.whCashbox(w.Warehouse_ID || this.workWh), Date: this.today(), Notes: '' };
      this.wtxModal.show = true;
    },
    async saveWtx() {
      const f = this.wtxForm;
      if (this.num(f.Amount) <= 0) return this.notify('أدخل المبلغ', 'error');
      const p = { ID: f.ID, Worker_ID: f.Worker_ID, Type: f.Type, Amount: f.Amount, Notes: f.Notes, Date: f.ID ? this.editDate(f.orig, f.Date) : this.dateParam(f.Date), ...(f.Type === 'سلفة' ? this.parseSource(f.Source) : {}) };
      if (await this.run('saveWorkerTx', p, 'تم الحفظ', { queue: true, label: f.Type + ' للعامل ' + this.workerName(f.Worker_ID) + ' (' + this.fmt(f.Amount) + ' ج)' })) this.wtxModal.show = false;
    },
    get salWorker() { return this.workerById(this.salForm.Worker_ID); },
    /* الرصيد السابق بدون حركة الراتب نفسها (عند التعديل) */
    get salBalance() {
      const rows = this.workerRows(this.salForm.Worker_ID);
      let b = rows.length ? rows[rows.length - 1].balance : 0;
      const old = this.salForm.ID && (this.data.WorkerTx || []).find(t => t.ID === this.salForm.ID);
      if (old) b -= this.num(old.Gross) - this.num(old.Amount);
      return this.round(b);
    },
    get salAfter() { return this.round(this.num(this.salForm.Gross) + this.salBalance - this.num(this.salForm.Amount)); },
    get salAlreadyPaid() { return this.workerTxs(this.salForm.Worker_ID).some(t => t.Type === 'راتب' && t.Period === this.salForm.Period && t.ID !== this.salForm.ID); },
    salSuggest() { this.salForm.Amount = Math.max(this.round(this.num(this.salForm.Gross) + this.salBalance), 0); },
    openSalaryModal(w, rec) {
      if (rec) this.salForm = { ID: rec.ID, orig: rec.Date, Worker_ID: rec.Worker_ID, Period: rec.Period, WeekDay: String(rec.Period).startsWith('W') ? String(rec.Period).slice(1) : '', byAtt: false, Days: rec.Days, Gross: rec.Gross, Amount: rec.Amount, Source: this.srcOf(rec), Date: this.dateKey(rec.Date), Notes: rec.Notes };
      else {
        const weekly = w.Pay_Type === 'أسبوعي';
        this.salForm = { ID: '', Worker_ID: w.ID, Period: weekly ? this.weekPeriod(this.today()) : this.thisMonth(), WeekDay: this.today(), byAtt: false, Days: '', Gross: w.Pay_Type === 'يومي' ? 0 : this.num(w.Rate), Amount: 0, Source: 'CB:' + this.whCashbox(w.Warehouse_ID || this.workWh), Date: this.today(), Notes: '' };
        this.salFromAttendance();
      }
      this.salModal.show = true;
    },
    salFromAttendance() {
      const w = this.salWorker;
      if (w && w.Pay_Type === 'يومي') { this.salForm.Days = this.attendanceDays(w.ID, this.salForm.Period); this.salForm.Gross = this.round(this.num(this.salForm.Days) * this.num(w.Rate)); }
      if (w && w.Pay_Type === 'أسبوعي') {
        this.salForm.Days = this.attendanceDaysIn(w.ID, this.salForm.Period);
        this.salForm.Gross = this.salForm.byAtt ? this.round(this.num(w.Rate) / 6 * Math.min(this.num(this.salForm.Days), 6)) : this.num(w.Rate);
      }
      this.salSuggest();
    },
    async saveSalary() {
      const f = this.salForm;
      if (!f.Period) return this.notify('حدد الشهر', 'error');
      const p = { ID: f.ID, Worker_ID: f.Worker_ID, Type: 'راتب', Period: f.Period, Days: f.Days, Gross: f.Gross, Amount: f.Amount, Notes: f.Notes, Date: f.ID ? this.editDate(f.orig, f.Date) : this.dateParam(f.Date), ...this.parseSource(f.Source) };
      if (await this.run('saveWorkerTx', p, 'تم حفظ الراتب')) this.salModal.show = false;
    },
    openPayroll(kind) {
      this.payroll = { show: true, kind: kind || 'monthly', Period: kind === 'weekly' ? this.weekPeriod(this.today()) : this.thisMonth(), WeekDay: this.today(), Source: 'CB:' + this.generalCb, Date: this.today(), rows: [] };
      this.buildPayrollRows();
    },
    setPayrollKind(kind) {
      this.payroll.kind = kind;
      this.payroll.Period = kind === 'weekly' ? this.weekPeriod(this.payroll.WeekDay || this.today()) : this.thisMonth();
      this.buildPayrollRows();
    },
    buildPayrollRows() {
      const weeklyRun = this.payroll.kind === 'weekly';
      this.payroll.rows = this.activeWorkers.filter(w => (w.Pay_Type === 'أسبوعي') === weeklyRun).map(w => {
        const daily = w.Pay_Type === 'يومي', weekly = w.Pay_Type === 'أسبوعي';
        const balance = this.workerBalance(w.ID);
        const days = daily || weekly ? this.attendanceDaysIn(w.ID, this.payroll.Period) : '';
        const gross = daily ? this.round(days * this.num(w.Rate)) : this.num(w.Rate);
        const paid = this.workerTxs(w.ID).some(t => t.Type === 'راتب' && t.Period === this.payroll.Period);
        return { id: w.ID, name: w.Name, daily, weekly, rate: this.num(w.Rate), days, gross, balance, amount: Math.max(this.round(gross + balance), 0), on: !paid, paid };
      });
    },
    get payrollTotal() { return this.payroll.rows.filter(r => r.on).reduce((s, r) => s + this.num(r.amount), 0); },
    async savePayroll() {
      const items = this.payroll.rows.filter(r => r.on).map(r => ({ Worker_ID: r.id, Days: r.days, Gross: r.gross, Amount: r.amount }));
      if (!items.length) return this.notify('اختر عاملاً واحداً على الأقل', 'error');
      const p = { Period: this.payroll.Period, Date: this.dateParam(this.payroll.Date), items, ...this.parseSource(this.payroll.Source) };
      if (await this.run('payPayroll', p, 'تم صرف رواتب ' + items.length + ' عامل')) this.buildPayrollRows();
    },

    /* ---------- العملاء والموردين ---------- */
    openPartyModal(p) {
      this.partyForm = p ? { ID: p.ID, Name: p.Name, Phone: p.Phone, Kind: p.Kind || 'عميل', Notes: p.Notes } : { ID: '', Name: '', Phone: '', Kind: 'مورد', Notes: '' };
      this.partyModal.show = true;
    },
    async saveParty() {
      if (!this.partyForm.Name) return this.notify('أدخل الاسم', 'error');
      if (await this.run('saveParty', this.partyForm, 'تم الحفظ')) this.partyModal.show = false;
    },

    /* ---------- الإعدادات ---------- */
    async saveShopSettings() {
      this.loading = true;
      for (const key of ['Shop_Name', 'Shop_Phone']) {
        const res = await this.callApi('saveSetting', { key, value: this.settingsForm[key] });
        if (!res || !res.success) { this.loading = false; return this.notify(res && res.error || 'خطأ', 'error'); }
      }
      this.loading = false;
      this.notify('تم حفظ الإعدادات');
      this.fetchData();
    },
    openUserModal(u) {
      this.userForm = u ? { edit: true, username: u.Username, role: u.Role || 'worker', warehouse: u.Warehouse_ID || '', password: '', active: u.Active !== 'لا' } : { edit: false, username: '', role: 'worker', warehouse: '', password: '', active: true };
      this.userModal.show = true;
    },
    async saveUser() {
      const f = this.userForm;
      if (!f.username || (!f.edit && !f.password)) return this.notify('أدخل اسم المستخدم وكلمة المرور', 'error');
      if (await this.run(f.edit ? 'updateUser' : 'addUser', { username: f.username, password: f.password, role: f.role, warehouse: f.warehouse, active: !!f.active }, f.edit ? 'تم تعديل المستخدم' : 'تمت إضافة المستخدم')) this.userModal.show = false;
    },

    /* ---------- الحضور ---------- */
    attendanceDays(workerId, period) {
      return (this.data.Attendance || []).filter(a => String(a.Worker_ID) === String(workerId) && this.dateKey(a.Date).startsWith(period)).reduce((s, a) => s + (STATUS_DAYS[a.Status] || 0), 0);
    },
    openAttendance() { this.attW = { show: true, day: this.today(), rows: [] }; this.loadAttDay(); },
    loadAttDay() {
      const day = this.attW.day;
      this.attW.rows = this.activeWorkers.map(w => {
        const a = (this.data.Attendance || []).find(x => String(x.Worker_ID) === String(w.ID) && this.dateKey(x.Date) === day);
        return { id: w.ID, name: w.Name, payType: w.Pay_Type, status: a ? a.Status : '', orig: a ? a.Status : '' };
      });
    },
    async saveAttendance() {
      const items = this.attW.rows.filter(r => r.status !== r.orig).map(r => ({ Worker_ID: r.id, Status: r.status }));
      if (!items.length) return this.notify('لا توجد تغييرات', 'error');
      if (await this.run('saveAttendance', { Day: this.attW.day, items }, 'تم حفظ حضور ' + this.attW.day, { queue: true, label: 'حضور ' + this.attW.day })) this.attW.show = false;
    },

    /* ---------- لوحة الأسعار وسجلها ---------- */
    lastPriceChange(id) {
      const r = (this.data.Prices || []).filter(p => String(p.Material_ID) === String(id)).sort((a, b) => new Date(a.Date) - new Date(b.Date));
      return r.length >= 2 ? this.round(this.num(r[r.length - 1].Sell_Price) - this.num(r[r.length - 2].Sell_Price)) : 0;
    },
    openPriceBoard() {
      this.priceBoard = { show: true, scalePacks: true, rows: this.sortedMaterials.map(m => ({ id: m.ID, name: m.Name, unit: m.Unit, oldBuy: this.num(m.Buy_Price), oldSell: this.num(m.Sell_Price), buy: m.Buy_Price, sell: m.Sell_Price, change: this.lastPriceChange(m.ID) })) };
    },
    async savePriceBoard() {
      const items = this.priceBoard.rows.filter(r => this.num(r.buy) !== r.oldBuy || this.num(r.sell) !== r.oldSell).map(r => ({ Material_ID: r.id, Buy_Price: r.buy, Sell_Price: r.sell, scalePacks: this.priceBoard.scalePacks }));
      if (!items.length) return this.notify('لم تغيّر أي سعر', 'error');
      if (await this.run('savePrices', { items }, 'تم تحديث أسعار ' + items.length + ' صنف')) this.priceBoard.show = false;
    },
    openPriceHistory(m) { this.hover.price = null; this.priceHist = { show: true, id: m.ID }; },
    get priceRows() { return (this.data.Prices || []).filter(p => String(p.Material_ID) === String(this.priceHist.id)).sort((a, b) => new Date(a.Date) - new Date(b.Date)); },
    get priceSeries() {
      const r = this.priceRows;
      return { labels: r.map(x => this.fmtDate(x.Date)), series: [{ name: 'سعر البيع', color: 'var(--s1)', values: r.map(x => this.num(x.Sell_Price)) }, { name: 'سعر الشراء', color: 'var(--s2)', values: r.map(x => this.num(x.Buy_Price)) }] };
    },
}));
