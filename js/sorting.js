window.KhordaParts.push(() => ({
    /* ---------- الفرز: خام مخلوط → أصناف مفروزة + هالك ---------- */
    get sortBatches() {
      return memo('sorts', this.data.Sorts, () => {
        const map = {}, list = [];
        (this.data.Sorts || []).forEach(r => {
          let b = map[r.Batch_ID];
          if (!b) { b = map[r.Batch_ID] = { ID: r.Batch_ID, Date: r.Date, Warehouse_ID: r.Warehouse_ID, User: r.User, Notes: r.Notes, Edited_By: r.Edited_By, raw: null, outputs: [], inputCost: 0, outputValue: 0, wasteQty: 0 }; list.push(b); }
          if (r.Role === 'خام') { b.raw = r; b.inputCost = this.num(r.Value); b.wasteQty = this.num(r.Waste_Qty); }
          else { b.outputs.push(r); b.outputValue += this.num(r.Value); }
        });
        list.forEach(b => { b.gain = this.round(b.outputValue - b.inputCost); });
        return list.filter(b => b.raw);
      });
    },
    get filteredSorts() {
      const q = this.txSearch.trim().toLowerCase();
      return this.sortBatches.filter(b => this.inRange(b.Date) && this.inWh(b.Warehouse_ID) &&
        this.matchText(q, b.raw.Material_Name, b.Notes, ...b.outputs.map(o => o.Material_Name))).sort(this.byDateDesc);
    },
    sortYield(b) { const q = this.num(b.raw.Qty); return q ? Math.round((q - b.wasteQty) / q * 1000) / 10 : 0; },
    newSortLine() { return { key: ++this.lineKey, Material_ID: '', Qty: '', Value: '' }; },
    openSortModal(rec) {
      if (rec) {
        this.sortForm = { ID: rec.ID, orig: rec.Date, Warehouse_ID: rec.Warehouse_ID, Material_ID: rec.raw.Material_ID, Qty: rec.raw.Qty, Waste_Qty: rec.wasteQty, Date: this.dateKey(rec.Date), Notes: rec.Notes || '',
          outputs: rec.outputs.map(o => ({ key: ++this.lineKey, Material_ID: o.Material_ID, Qty: o.Qty, Value: 'Value' in o ? o.Value : '' })) };
      } else {
        const wh = this.myWarehouses.some(w => w.ID === (this.stockWh || this.workWh)) ? (this.stockWh || this.workWh) : (this.myWarehouses[0] || {}).ID;
        this.sortForm = { ID: '', Warehouse_ID: wh, Material_ID: '', Qty: '', Waste_Qty: '', Date: this.today(), Notes: '', outputs: [this.newSortLine(), this.newSortLine()] };
      }
      this.sortModal.show = true;
    },
    get sortRawMat() { return this.materialById(this.sortForm.Material_ID); },
    get sortAvailable() {
      const f = this.sortForm;
      let a = this.stockIn(f.Material_ID, f.Warehouse_ID);
      const old = f.ID ? this.sortBatches.find(b => b.ID === f.ID) : null;
      if (old && old.raw.Material_ID === f.Material_ID && old.Warehouse_ID === f.Warehouse_ID) a += this.num(old.raw.Qty);
      return a;
    },
    get sortOutQty() { const u = this.sortRawMat ? this.sortRawMat.Unit : ''; return this.sortForm.outputs.filter(o => o.Material_ID && this.unitOf(o.Material_ID) === u).reduce((s, o) => s + this.num(o.Qty), 0); },
    get sortAutoWaste() { return Math.round((this.num(this.sortForm.Qty) - this.sortOutQty) * 1000) / 1000; },
    get sortWaste() { return this.sortForm.Waste_Qty === '' ? Math.max(this.sortAutoWaste, 0) : this.num(this.sortForm.Waste_Qty); },
    get sortInputCost() { return this.round(this.num(this.sortForm.Qty) * this.matAvg(this.sortForm.Material_ID)); },
    get sortOutValue() { return this.round(this.sortForm.outputs.reduce((s, o) => s + this.num(o.Value), 0)); },
    async saveSort() {
      const f = this.sortForm;
      if (!f.Material_ID) return this.notify('اختر الخام المراد فرزه', 'error');
      if (this.num(f.Qty) <= 0) return this.notify('أدخل كمية الخام التي تم فرزها', 'error');
      if (this.num(f.Qty) > this.sortAvailable + 0.0001) return this.notify('المتاح من ' + this.sortRawMat.Name + ' هو ' + this.fmt(this.sortAvailable) + ' ' + this.sortRawMat.Unit + ' فقط', 'error');
      const outs = f.outputs.filter(o => o.Material_ID || o.Qty);
      if (!outs.length) return this.notify('أضف صنفاً ناتجاً واحداً على الأقل', 'error');
      for (const [i, o] of outs.entries()) {
        if (!o.Material_ID) return this.notify('اختر الصنف في سطر الناتج ' + (i + 1), 'error');
        if (o.Material_ID === f.Material_ID) return this.notify('الناتج لا يكون نفس الخام', 'error');
        if (this.num(o.Qty) <= 0) return this.notify('أدخل الكمية في سطر الناتج ' + (i + 1), 'error');
      }
      if (this.sortAutoWaste < -0.0001 && outs.every(o => this.unitOf(o.Material_ID) === this.sortRawMat.Unit)) return this.notify('كمية الناتج أكبر من كمية الخام', 'error');
      const payload = { ID: f.ID || '', Warehouse_ID: f.Warehouse_ID, Material_ID: f.Material_ID, Qty: f.Qty, Waste_Qty: f.Waste_Qty, Notes: f.Notes,
        Date: f.ID ? this.editDate(f.orig, f.Date) : this.dateParam(f.Date), outputs: outs.map(o => ({ Material_ID: o.Material_ID, Qty: o.Qty, Value: o.Value })) };
      if (await this.run('saveSort', payload, f.ID ? 'تم حفظ التعديل' : 'تم حفظ الفرز', { queue: true, label: 'فرز ' + this.fmt(f.Qty) + ' ' + this.sortRawMat.Unit + ' ' + this.sortRawMat.Name })) this.sortModal.show = false;
    },
}));
