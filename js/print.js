window.KhordaParts.push(() => ({
    /* ---------- الطباعة ---------- */
    printHtml(title, body) {
      if (this.isNative && this.fsPlugin) {
        const html = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${this.escape(title)}</title><style>body{font-family:Tahoma,Arial,sans-serif;padding:16px;max-width:800px;margin:auto;color:#111}h2,h3{margin:4px 0;text-align:center}table{width:100%;border-collapse:collapse;margin-top:12px;font-size:13px}td,th{border:1px solid #999;padding:6px;text-align:center}.muted{color:#555;font-size:12px;text-align:center}.total{font-size:18px;font-weight:bold}.sign{display:flex;justify-content:space-between;margin-top:40px}</style></head><body>${body}</body></html>`;
        this.saveFile('prints/' + this.safeName(title) + '-' + Date.now() + '.html', new Blob([html], { type: 'text/html' }), true);
        return;
      }
      const w = window.open('', '_blank');
      if (!w) return this.notify('اسمح بالنوافذ المنبثقة للطباعة', 'error');
      w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${this.escape(title)}</title>
        <style>body{font-family:Tahoma,Arial,sans-serif;padding:16px;max-width:800px;margin:auto;color:#111}h2,h3{margin:4px 0;text-align:center}
        table{width:100%;border-collapse:collapse;margin-top:12px;font-size:13px}td,th{border:1px solid #999;padding:6px;text-align:center}
        .muted{color:#555;font-size:12px;text-align:center}.total{font-size:18px;font-weight:bold}.sign{display:flex;justify-content:space-between;margin-top:40px}</style></head>
        <body>${body}<script>window.onload=function(){window.print()}<\/script></body></html>`);
      w.document.close();
    },
    printHeader() {
      const phone = this.setting('Shop_Phone', '');
      return `<h2>${this.escape(this.shopName)}</h2>${phone ? `<p class="muted">${this.escape(phone)}</p>` : ''}`;
    },
    printInvoice(inv) {
      const e = s => this.escape(s);
      const rest = inv.Total - inv.Paid;
      const hasScale = inv.lines.some(l => l.Gross);
      const rows = inv.lines.map((l, i) => {
        const unit = l.Pack_Name || this.unitOf(l.Material_ID);
        const qty = l.Pack_Name ? `${this.fmt(l.Pack_Qty)} ${e(l.Pack_Name)}<br><small>(${this.fmt(l.Qty)} ${e(this.unitOf(l.Material_ID))})</small>` : `${this.fmt(l.Qty)} ${e(unit)}`;
        return `<tr><td>${i + 1}</td><td>${e(l.Material_Name)}</td>${hasScale ? `<td>${l.Gross ? this.fmt(l.Gross) : ''}</td><td>${l.Gross ? this.fmt(l.Tare) : ''}</td>` : ''}<td>${qty}</td><td>${this.fmt(l.Unit_Price)} / ${e(unit)}</td><td>${this.fmt(l.Total)}</td></tr>`;
      }).join('');
      const body = `${this.printHeader()}<h3>فاتورة ${e(inv.Type)}</h3>
        <p class="muted">رقم: ${e(inv.ID)} — التاريخ: ${e(this.fmtDate(inv.Date, true))} — ${e(this.whName(this.txWh(inv)))}</p>
        <p><b>${inv.Type === 'شراء' ? 'المورد' : 'العميل'}:</b> ${e(inv.Party)}${inv.Truck_No ? ` — <b>العربية:</b> ${e(inv.Truck_No)}` : ''}${inv.Driver ? ` — <b>السواق:</b> ${e(inv.Driver)}` : ''}</p>
        <table><tr><th>#</th><th>الصنف</th>${hasScale ? '<th>قائم</th><th>فارغ</th>' : ''}<th>الكمية</th><th>السعر</th><th>القيمة</th></tr>${rows}</table>
        <p class="total">الإجمالي: ${this.fmt(inv.Total)} ج</p><p>المدفوع: ${this.fmt(inv.Paid)} ج</p>
        ${rest > 0.001 ? `<p>المتبقي: ${this.fmt(rest)} ج</p>` : ''}
        ${inv.Notes ? `<p>ملاحظات: ${e(inv.Notes)}</p>` : ''}<p class="muted">المستخدم: ${e(inv.User)}</p>`;
      this.printHtml('فاتورة ' + inv.ID, body);
    },
    /* تذكرة ميزان: قائم / فارغ / صافي لكل صنف + بيانات العربية */
    printTicket(inv) {
      const e = s => this.escape(s);
      const rows = inv.lines.map(l => `<tr><td>${e(l.Material_Name)}</td><td>${l.Gross ? this.fmt(l.Gross) : '—'}</td><td>${l.Gross ? this.fmt(l.Tare) : '—'}</td><td><b>${this.fmt(l.Qty)}</b> ${e(this.unitOf(l.Material_ID))}</td></tr>`).join('');
      const net = inv.lines.reduce((s, l) => s + this.num(l.Qty), 0);
      const body = `<div style="max-width:420px;margin:auto;border:2px dashed #333;padding:12px">${this.printHeader()}<h3>تذكرة ميزان</h3>
        <p class="muted">رقم: ${e(inv.ID)} — ${e(this.fmtDate(inv.Date, true))}</p>
        <p><b>${inv.Type === 'شراء' ? 'المورد' : 'العميل'}:</b> ${e(inv.Party)}</p>
        <p><b>رقم العربية:</b> ${e(inv.Truck_No || '..........')} &nbsp; <b>السواق:</b> ${e(inv.Driver || '..........')}</p>
        <table><tr><th>الصنف</th><th>القائم</th><th>الفارغ</th><th>الصافي</th></tr>${rows}<tr><th colspan="3">إجمالي الصافي</th><th>${this.fmt(net)}</th></tr></table>
        <div class="sign"><span>الوزّان: ..........</span><span>السواق: ..........</span></div></div>`;
      this.printHtml('تذكرة ميزان ' + inv.ID, body);
    },
    printMove(m) {
      const e = s => this.escape(s);
      let rows;
      if (m.Type === 'نقل') rows = `<tr><th>من</th><th>إلى</th><th>مرسل</th><th>مستلم</th><th>هالك</th></tr><tr><td>${e(this.whName(m.From_Warehouse))}</td><td>${e(this.whName(m.To_Warehouse))}</td><td>${e(this.moveQtyText(m, m.Qty_Sent))}</td><td>${e(this.moveQtyText(m, m.Qty_Received))}</td><td>${e(this.moveQtyText(m, m.Waste_Qty))}</td></tr>`;
      else if (m.Type === 'جرد') rows = `<tr><th>المخزن</th><th>دفتري</th><th>فعلي</th><th>الفرق</th></tr><tr><td>${e(this.whName(m.From_Warehouse))}</td><td>${this.fmt(m.Qty_Sent)}</td><td>${this.fmt(m.Qty_Received)}</td><td>${this.fmt(-this.num(m.Waste_Qty))} ${e(this.unitOf(m.Material_ID))}</td></tr>`;
      else rows = `<tr><th>المخزن</th><th>كمية الهالك</th></tr><tr><td>${e(this.whName(m.From_Warehouse))}</td><td>${e(this.moveQtyText(m, m.Waste_Qty))}</td></tr>`;
      const title = m.Type === 'نقل' ? 'إذن نقل بين المخازن' : m.Type === 'هالك' ? 'محضر هالك' : 'محضر جرد';
      const body = `${this.printHeader()}<h3>${title}</h3><p class="muted">رقم: ${e(m.ID)} — التاريخ: ${e(this.fmtDate(m.Date, true))}</p>
        <p><b>الصنف:</b> ${e(m.Material_Name)}</p><table>${rows}</table>${m.Notes ? `<p>ملاحظات: ${e(m.Notes)}</p>` : ''}
        <div class="sign"><span>المسلِّم: ............</span><span>المستلِم: ............</span><span>المعتمد: ............</span></div>`;
      this.printHtml(title, body);
    },
    printLedger() {
      const e = s => this.escape(s);
      const rows = this.ledgerRows.map(r => `<tr><td>${r.opening ? '—' : e(this.fmtDate(r.date))}</td><td>${e(r.desc)}</td><td>${r.a ? this.fmt(r.a) : ''}</td><td>${r.b ? this.fmt(r.b) : ''}</td><td>${e(this.ledgerBalanceText(r.balance))}</td></tr>`).join('');
      const body = `${this.printHeader()}<h3>${e(this.ledgerTitle)}</h3><p class="muted">تاريخ الطباعة: ${this.today()}</p>
        <table><tr><th>التاريخ</th><th>البيان</th><th>${e(this.ledgerCols[0])}</th><th>${e(this.ledgerCols[1])}</th><th>الرصيد</th></tr>${rows}</table>
        <p class="total">الرصيد النهائي: ${e(this.ledgerBalanceText(this.ledgerFinal))}</p>`;
      this.printHtml(this.ledgerTitle, body);
    },
    printExpenses() {
      const e = s => this.escape(s);
      const cats = this.expenseByCategory.map(r => `<tr><td>${e(r.cat)}</td><td>${r.count}</td><td>${this.fmt(r.total)}</td></tr>`).join('');
      const sal = this.isAdmin && this.stats.salaries ? `<tr><td>الرواتب والأجور</td><td>—</td><td>${this.fmt(this.stats.salaries)}</td></tr>` : '';
      const list = this.expenseList.map(x => `<tr><td>${e(this.fmtDate(x.Date))}</td><td>${e(x.Category || 'غير مصنف')}</td><td>${e(x.Description !== x.Category ? x.Description : '')}</td><td>${e(this.sourceLabel(x))}</td><td>${this.fmt(x.Amount)}</td></tr>`).join('');
      const range = (this.filter.from || '...') + ' إلى ' + (this.filter.to || '...');
      const body = `${this.printHeader()}<h3>تقرير المصروفات</h3><p class="muted">الفترة: ${e(range)}${this.filter.wh ? ' — ' + e(this.whName(this.filter.wh)) : ''}</p>
        <table><tr><th>التصنيف</th><th>العدد</th><th>الإجمالي</th></tr>${cats}${sal}<tr><th colspan="2">الإجمالي</th><th>${this.fmt(this.expensesTotal + (this.isAdmin ? this.stats.salaries : 0))}</th></tr></table>
        <h3 style="margin-top:20px">التفاصيل</h3><table><tr><th>التاريخ</th><th>التصنيف</th><th>البيان</th><th>من</th><th>المبلغ</th></tr>${list}</table>`;
      this.printHtml('تقرير المصروفات', body);
    },
    printPayroll() {
      const e = s => this.escape(s);
      const rows = this.payroll.rows.map(r => `<tr><td>${e(r.name)}</td><td>${r.daily ? this.fmt(r.days) : '—'}</td><td>${this.fmt(r.gross)}</td><td>${this.fmt(r.balance)}</td><td>${this.fmt(this.num(r.gross) + r.balance)}</td><td>${this.fmt(r.amount)}</td><td style="width:90px"></td></tr>`).join('');
      const body = `${this.printHeader()}<h3>كشف رواتب ${e(this.periodLabel(this.payroll.Period))}</h3>
        <table><tr><th>العامل</th><th>أيام</th><th>المستحق</th><th>رصيد سابق</th><th>الصافي</th><th>المصروف</th><th>التوقيع</th></tr>${rows}
        <tr><th colspan="5">الإجمالي</th><th>${this.fmt(this.payroll.rows.reduce((s, r) => s + this.num(r.amount), 0))}</th><th></th></tr></table>`;
      this.printHtml('كشف رواتب', body);
    },
    periodCards(s) {
      const c = (t, v, cls = '') => `<div class="p-3 bg-slate-50 rounded-xl"><p class="text-[10px] text-slate-400">${this.escape(t)}</p><p class="font-black ${cls}">${v}</p></div>`;
      const cats = Object.entries((s.expenses && s.expenses.byCategory) || {}).map(([k, v]) => this.escape(k) + ': ' + this.fmt(v)).join('<br>') || '—';
      return [
        c('المبيعات', (s.sales.count || 0) + ' عملية / ' + this.fmt(s.sales.total) + ' ج', 'text-blue-700'),
        c('المشتريات', (s.purchases.count || 0) + ' عملية / ' + this.fmt(s.purchases.total) + ' ج', 'text-emerald-700'),
        c('مجمل ربح المبيعات', this.fmt(s.sales.profit) + ' ج'),
        c('الرواتب والأجور', this.fmt(s.salaries && s.salaries.cost) + ' ج'),
        c('المصروفات', this.fmt(s.expenses && s.expenses.total) + ' ج<br><span class="text-[10px] font-bold text-slate-500">' + cats + '</span>', 'text-rose-700'),
        c('الهالك', this.fmt(s.waste && s.waste.value) + ' ج'),
        c('سندات القبض / الصرف', this.fmt(s.payments && s.payments.receipts) + ' / ' + this.fmt(s.payments && s.payments.payments)),
        ...(s.sorting && s.sorting.count ? [c('الفرز', s.sorting.count + ' عملية / ' + this.fmt(s.sorting.inputQty) + ' خام<br><span class="text-[10px] font-bold text-slate-500">التكلفة ' + this.fmt(s.sorting.inputCost) + ' — الناتج ' + this.fmt(s.sorting.outputValue) + ' — هالك ' + this.fmt(s.sorting.wasteQty) + '</span>', s.sorting.gain >= 0 ? 'text-teal-700' : 'text-rose-700')] : []),
        ...(s.balances && s.balances.partners && Object.keys(s.balances.partners).length ? [c('أرصدة الشركاء والقروض', Object.entries(s.balances.partners).map(([k, v]) => this.escape(k) + ': ' + this.escape(this.partnerText(v))).join('<br>'))] : []),
        c('صافي الربح', this.fmt(s.netProfit) + ' ج', s.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700')
      ].join('');
    },
    periodMaterialTable(s) {
      const rows = Object.entries(s.byMaterial || {}).map(([k, r]) => `<tr class="border-t"><td class="p-2">${this.escape(k)}</td><td class="p-2 text-center">${this.fmt(r.buyQty)}</td><td class="p-2 text-center">${this.fmt(r.sellQty)}</td><td class="p-2 text-center">${this.fmt(r.wasteQty)}</td><td class="p-2 text-center">${this.fmt(r.buyValue)}</td><td class="p-2 text-center">${this.fmt(r.sellValue)}</td></tr>`).join('');
      return `<thead class="bg-slate-50 text-slate-500"><tr><th class="p-2 text-right">الصنف</th><th class="p-2">مشتريات</th><th class="p-2">مبيعات</th><th class="p-2">هالك</th><th class="p-2">قيمة الشراء</th><th class="p-2">قيمة البيع</th></tr></thead><tbody>${rows}</tbody>`;
    },
    printPeriod(p) {
      const body = `${this.printHeader()}<h3>ملخص فترة مقفلة حتى ${this.escape(this.fmtDate(p.Cutoff))}</h3>
        <p class="muted">${p.s.from ? 'من ' + this.escape(this.fmtDate(p.s.from)) + ' — ' : ''}أُقفلت ${this.escape(this.fmtDate(p.Closed_At, true))}</p>
        <table><tr><th>البند</th><th>القيمة</th></tr>
        <tr><td>المبيعات</td><td>${p.s.sales.count} عملية / ${this.fmt(p.s.sales.total)}</td></tr>
        <tr><td>المشتريات</td><td>${p.s.purchases.count} عملية / ${this.fmt(p.s.purchases.total)}</td></tr>
        <tr><td>مجمل الربح</td><td>${this.fmt(p.s.sales.profit)}</td></tr>
        <tr><td>المصروفات</td><td>${this.fmt(p.s.expenses && p.s.expenses.total)}</td></tr>
        <tr><td>الرواتب</td><td>${this.fmt(p.s.salaries && p.s.salaries.cost)}</td></tr>
        <tr><td>الهالك</td><td>${this.fmt(p.s.waste && p.s.waste.value)}</td></tr>
        ${p.s.sorting && p.s.sorting.count ? `<tr><td>ربح الفرز</td><td>${this.fmt(p.s.sorting.gain)}</td></tr>` : ''}
        ${p.s.partners && p.s.partners.goodsValue ? `<tr><td>ربح بضاعة الشركاء</td><td>${this.fmt(p.s.partners.goodsValue - p.s.partners.goodsCost)}</td></tr>` : ''}
        <tr><th>صافي الربح</th><th>${this.fmt(p.s.netProfit)}</th></tr></table>
        <table>${this.periodMaterialTable(p.s)}</table>`;
      this.printHtml('ملخص فترة', body);
    }
}));
