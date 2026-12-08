window.KhordaParts.push(() => ({
    /* ---------- الطباعة ---------- */
    /* ستايل الطباعة الملون (نفسه في نافذة الطباعة وملف PDF) */
    printCss(s) {
      return `${s}{font-family:'Cairo',Tahoma,Arial,sans-serif;color:#1e293b;direction:rtl;-webkit-print-color-adjust:exact;print-color-adjust:exact}
        ${s} .pd-head{background:#d97706;color:#fff;border-radius:14px;padding:12px 16px;margin-bottom:8px;text-align:center}
        ${s} .pd-head h2{margin:0;color:#fff;font-size:22px}${s} .pd-head p{margin:2px 0 0;color:#fff;font-size:12px;text-align:center}
        ${s} h2,${s} h3{margin:6px 0;text-align:center}${s} h3{color:#b45309;font-size:18px}
        ${s} table{width:100%;border-collapse:collapse;margin-top:12px;font-size:13px}
        ${s} td,${s} th{border:1px solid #cbd5e1;padding:6px;text-align:center}
        ${s} th{background:#fef3c7;color:#92400e;font-weight:800}${s} tr:nth-child(even) td{background:#f8fafc}
        ${s} td.blank{background:#fff;min-width:80px}
        ${s} .muted{color:#64748b;font-size:12px;text-align:center}${s} .total{font-size:18px;font-weight:bold;color:#065f46}
        ${s} .sign{display:flex;justify-content:space-between;margin-top:40px;font-weight:700}
        ${s} .pd-foot{margin-top:18px;padding-top:6px;border-top:1px solid #e2e8f0;color:#94a3b8;font-size:10px;text-align:center}`;
    },
    printHtml(title, body) {
      if (this._pdfNext) { this._pdfNext = false; return this.makePdf(title, body); }
      const css = this.printCss('body') + 'body{padding:16px;max-width:800px;margin:auto}';
      if (this.isNative && this.fsPlugin) {
        const html = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${this.escape(title)}</title><style>${css}</style></head><body>${body}</body></html>`;
        this.saveFile('prints/' + this.safeName(title) + '-' + Date.now() + '.html', new Blob([html], { type: 'text/html' }), true);
        return;
      }
      const w = window.open('', '_blank');
      if (!w) return this.notify('اسمح بالنوافذ المنبثقة للطباعة', 'error');
      w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${this.escape(title)}</title>
        <style>${css}</style></head>
        <body>${body}<script>window.onload=function(){window.print()}<\/script></body></html>`);
      w.document.close();
    },
    printHeader() {
      const phone = this.setting('Shop_Phone', '');
      return `<div class="pd-head"><h2>${this.escape(this.shopName)}</h2>${phone ? `<p>${this.escape(phone)}</p>` : ''}</div>`;
    },

    /* ---------- ملف PDF ملون للمشاركة (واتساب وغيره) ---------- */
    asPdf(fn) { this._pdfNext = true; try { fn(); } finally { this._pdfNext = false; } },
    async makePdf(title, body) {
      if (this.loading) return;
      if (!document.getElementById('pdfStyle')) {
        const st = document.createElement('style'); st.id = 'pdfStyle';
        st.textContent = this.printCss('.pdf-render') + '.pdf-render{position:fixed;top:0;left:-10000px;width:780px;background:#fff;padding:0;z-index:-1}.pdf-render .pd{padding:16px;background:#fff}';
        document.head.appendChild(st);
      }
      this.loading = true; this.loadingText = 'جاري تجهيز ملف PDF...';
      const box = document.createElement('div');
      box.className = 'pdf-render';
      const now = new Date();
      box.innerHTML = '<div class="pd">' + body + '<div class="pd-foot">صدر ' + this.escape(this.today() + ' ' + String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0')) + ' · ' + this.escape(this.user.username) + '</div></div>';
      document.body.appendChild(box);
      try {
        await this.loadScript('vendor/html2pdf/html2pdf.bundle.min.js');
        if (document.fonts && document.fonts.ready) await document.fonts.ready;
        let blob;
        try { blob = await this.nativePdf(box.firstElementChild); }
        catch (err) { blob = await this.canvasPdf(box); }
        const name = this.safeName(title) + ' ' + this.today() + '.pdf';
        if (this.isNative && this.fsPlugin) { await this.saveFile('pdf/' + name, blob, true); return; }
        const file = new File([blob], name, { type: 'application/pdf' });
        if (this.pdfW.url) URL.revokeObjectURL(this.pdfW.url);
        this.pdfW = { show: true, file, name, title, url: URL.createObjectURL(blob), canShare: !!(navigator.canShare && navigator.canShare({ files: [file] })) };
      } catch (e) {
        this.notify('تعذّر إنشاء ملف PDF: ' + (e.message || e), 'error');
      } finally {
        box.remove();
        this.loading = false; this.loadingText = '';
      }
    },
    async toDataUrl(url) {
      const blob = await (await fetch(url)).blob();
      return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
    },
    async pdfFonts() {
      if (this._pdfFonts) return this._pdfFonts;
      let fonts = '';
      for (const w of [400, 700, 900]) {
        for (const [sub, range] of [['arabic', 'U+0600-06FF,U+0750-077F,U+200C-200E,U+FB50-FDFF,U+FE70-FEFC'], ['latin', 'U+0000-00FF,U+2000-206F,U+20AC,U+2212']]) {
          const data = await this.toDataUrl('vendor/cairo/cairo-' + sub + '-' + w + '-normal.woff2');
          fonts += "@font-face{font-family:'Cairo';font-weight:" + w + ';src:url(' + data + ") format('woff2');unicode-range:" + range + ';}';
        }
      }
      return (this._pdfFonts = fonts);
    },
    async newJsPdf() {
      return html2pdf().set({ jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }, html2canvas: { scale: 1 } }).from(document.createElement('div')).toPdf().get('pdf');
    },
    /** يرسم التقرير بمحرك المتصفح نفسه (نص عربي سليم) ثم يقسّمه على صفحات A4 بدون قطع السطور */
    async nativePdf(el) {
      const W = el.offsetWidth, H = el.scrollHeight, S = Math.max(1, Math.min(2, 32000 / H));
      const top0 = el.getBoundingClientRect().top, left0 = el.getBoundingClientRect().left;
      const rects = [...el.querySelectorAll('tr, h2, h3, p, .pd-head, .sign, .pd-foot')]
        .map(x => { const r = x.getBoundingClientRect(); return { t: r.top - top0, b: r.bottom - top0 }; });
      const M = { t: 10, x: 8, b: 10 };
      const pageW = 210 - 2 * M.x, pageH = 297 - M.t - M.b;
      const pagePx = Math.floor(W * pageH / pageW);
      // رأس الجدول يتكرر أعلى كل صفحة يبدأ فيها الجدول من المنتصف
      const heads = [...el.querySelectorAll('table')].map(t => {
        const r = t.getBoundingClientRect(), first = t.rows[0], th = first && first.querySelector('th') ? first.getBoundingClientRect() : null;
        return th ? { b: r.bottom - top0, ht: th.top - top0, hh: th.height } : null;
      }).filter(Boolean);
      const headAt = y => heads.find(h => y > h.ht + h.hh + 1 && y < h.b - 1);
      const cuts = [0], pageHead = [null];
      while (H - cuts[cuts.length - 1] > pagePx - (pageHead[pageHead.length - 1] ? pageHead[pageHead.length - 1].hh : 0)) {
        const start = cuts[cuts.length - 1], ph = pageHead[pageHead.length - 1];
        let cut = start + pagePx - (ph ? ph.hh : 0), moved = true;
        while (moved) { moved = false; for (const r of rects) if (r.t < cut - 1 && r.b > cut + 1 && r.t > start + 40) { cut = r.t; moved = true; } }
        cut = Math.floor(cut);
        cuts.push(cut); pageHead.push(headAt(cut) || null);
      }
      cuts.push(H);
      const clone = el.cloneNode(true);
      const PROPS = ['display', 'box-sizing', 'width', 'min-width', 'max-width', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
        'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'border-top', 'border-right', 'border-bottom', 'border-left',
        'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius',
        'background-color', 'color', 'font-family', 'font-size', 'font-weight', 'line-height', 'text-align',
        'direction', 'white-space', 'vertical-align', 'flex-grow', 'flex-shrink', 'flex-basis', 'flex-direction', 'flex-wrap',
        'row-gap', 'column-gap', 'align-items', 'justify-content', 'opacity', 'overflow', 'border-collapse', 'height'];
      const src = [el, ...el.querySelectorAll('*')], dst = [clone, ...clone.querySelectorAll('*')];
      src.forEach((o, i) => { const cs = getComputedStyle(o); dst[i].setAttribute('style', PROPS.map(k => k + ':' + cs.getPropertyValue(k)).join(';')); dst[i].removeAttribute('class'); });
      clone.style.width = W + 'px';
      for (const img of clone.querySelectorAll('img')) img.setAttribute('src', await this.toDataUrl(img.getAttribute('src')));
      const css = (await this.pdfFonts()).replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W * S + '" height="' + H * S + '" viewBox="0 0 ' + W + ' ' + H + '">' +
        '<foreignObject x="0" y="0" width="' + W + '" height="' + H + '"><div xmlns="http://www.w3.org/1999/xhtml" style="width:' + W + 'px;background:#fff">' +
        '<style>' + css + '</style>' + new XMLSerializer().serializeToString(clone) + '</div></foreignObject></svg>';
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('svg')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
      if (img.decode) await img.decode().catch(() => {});
      await new Promise(r => setTimeout(r, 60));
      // نقطة للتأكد أن المتصفح رسم الرأس البرتقالي فعلاً، وإلا نستخدم الطريقة البديلة
      const hd0 = el.querySelector('.pd-head'), hr = hd0 && hd0.getBoundingClientRect();
      const probe = hr ? { x: hr.left - left0 + 6, y: hr.top - top0 + hr.height / 2 } : null;
      const pdf = await this.newJsPdf();
      const blank = pdf.internal.getNumberOfPages();
      for (let i = 0; i < cuts.length - 1; i++) {
        const y = cuts[i], ph = pageHead[i], hd = ph ? ph.hh : 0, h = cuts[i + 1] - y + hd;
        const c = document.createElement('canvas');
        c.width = W * S; c.height = Math.ceil(h * S);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        if (ph) ctx.drawImage(img, 0, ph.ht * S, W * S, hd * S, 0, 0, W * S, hd * S);
        ctx.drawImage(img, 0, y * S, W * S, (h - hd) * S, 0, hd * S, W * S, (h - hd) * S);
        if (i === 0 && probe) {
          const px = ctx.getImageData(Math.round(probe.x * S), Math.round(probe.y * S), 1, 1).data;
          if (!(px[0] > 180 && px[2] < 120 && px[0] - px[2] > 100)) throw new Error('render check failed');
        }
        pdf.addPage('a4', 'portrait');
        pdf.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', M.x, M.t, pageW, h * pageW / W);
      }
      for (let k = blank; k >= 1; k--) pdf.deletePage(k);
      return pdf.output('blob');
    },
    /* البديل: html2pdf مع وضع كل كلمة في عنصر مستقل حتى لا تضيع المسافات العربية */
    async canvasPdf(box) {
      const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT), nodes = [];
      while (walker.nextNode()) if (/\S/.test(walker.currentNode.nodeValue) && /\s/.test(walker.currentNode.nodeValue)) nodes.push(walker.currentNode);
      nodes.forEach(n => {
        const frag = document.createDocumentFragment();
        n.nodeValue.split(/(\s+)/).forEach(part => { if (!part) return; const sp = document.createElement('span'); sp.textContent = /^\s+$/.test(part) ? ' ' : part; frag.appendChild(sp); });
        n.parentNode.replaceChild(frag, n);
      });
      return html2pdf().set({
        margin: [10, 8, 10, 8], image: { type: 'jpeg', quality: 0.95 },
        html2canvas: { scale: 2, backgroundColor: '#ffffff' },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        pagebreak: { mode: ['css', 'legacy'], avoid: ['tr', 'h3', '.pd-head', '.sign'] }
      }).from(box.firstElementChild).outputPdf('blob');
    },
    async sharePdf() {
      try { await navigator.share({ files: [this.pdfW.file], title: this.pdfW.title }); }
      catch (e) { if (e.name !== 'AbortError') this.notify('تعذّرت المشاركة، نزّل الملف ثم أرسله من واتساب', 'error'); }
    },
    downloadPdf() { this.download(this.pdfW.file, this.pdfW.name); },

    /* ---------- كشف الجرد: الرصيد الدفتري + عمود فاضي للجرد الفعلي ---------- */
    printStockCount() {
      const e = s => this.escape(s);
      const mats = this.filteredMaterials;
      if (!mats.length) return this.notify('لا توجد أصناف للطباعة', 'error');
      const whs = this.stockWh ? [this.stockWh] : this.myWarehouses.map(w => w.ID);
      const sections = whs.map((wh, k) => {
        const rows = mats.map((m, i) => {
          const q = this.stockIn(m.ID, wh);
          const pk = this.packs(m)[0];
          const packTxt = pk && this.num(pk.Factor) > 0 ? this.fmt(Math.floor(q / this.num(pk.Factor) * 100) / 100) + ' ' + e(pk.Name) : '';
          return `<tr><td>${i + 1}</td><td style="text-align:right"><b>${e(m.Name)}</b>${m.Category ? `<br><small>${e(m.Category)}</small>` : ''}</td><td><b>${this.fmt(q)}</b> ${e(m.Unit)}${packTxt ? `<br><small>${packTxt}</small>` : ''}</td><td class="blank"></td><td class="blank"></td><td class="blank"></td></tr>`;
        }).join('');
        return `${k ? '<div style="break-before:page;page-break-before:always"></div>' : ''}${this.printHeader()}<h3>كشف جرد — ${e(this.whName(wh))}</h3>
          <p class="muted">تاريخ الجرد: ${this.today()}${this.stockCat ? ' — التصنيف: ' + e(this.stockCat) : ''} — عدد الأصناف: ${mats.length}</p>
          <table><tr><th>#</th><th>الصنف</th><th>الرصيد الدفتري</th><th>الجرد الفعلي</th><th>الفرق</th><th>ملاحظات</th></tr>${rows}</table>
          <div class="sign"><span>القائم بالجرد: ............</span><span>المراجع: ............</span><span>المدير: ............</span></div>`;
      }).join('');
      this.printHtml('كشف جرد ' + (this.stockWh ? this.whName(this.stockWh) : 'المخازن'), sections);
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
