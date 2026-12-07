window.KhordaParts.push(() => ({
    /* ---------- الرسوم البيانية (SVG) ---------- */
    chartBox: { W: 640, H: 240, L: 58, R: 86, T: 14, B: 30 },
    lineChart(key, ds) {
      const { W, H, L, R, T, B } = this.chartBox;
      const n = ds.labels.length;
      if (!n) return '<p class="text-center text-slate-400 text-xs font-bold py-10">لا توجد بيانات في هذه الفترة</p>';
      const all = ds.series.flatMap(s => s.values);
      let max = Math.max(0, ...all), min = Math.min(0, ...all);
      if (max === min) max = min + 1;
      const step = niceStep((max - min) / 4);
      max = Math.ceil(max / step) * step; min = Math.floor(min / step) * step;
      const x = i => L + (n === 1 ? (W - L - R) / 2 : i * (W - L - R) / (n - 1));
      const y = v => T + (max - v) * (H - T - B) / (max - min);
      const e = v => this.escape(v);
      let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${e(ds.series.map(s => s.name).join(' و '))}" style="font-family:Cairo,sans-serif;display:block">`;
      for (let v = min; v <= max + step / 2; v += step) {
        svg += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)" stroke-width="1"/>`;
        svg += `<text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--axis)">${e(this.fmt(v))}</text>`;
      }
      [...new Set([0, Math.floor((n - 1) / 2), n - 1])].forEach(i => { svg += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" font-size="11" fill="var(--axis)">${e(ds.labels[i])}</text>`; });
      const ends = [];
      ds.series.forEach(s => {
        const pts = s.values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
        svg += n > 1 ? `<polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` : `<circle cx="${x(0)}" cy="${y(s.values[0])}" r="4" fill="${s.color}"/>`;
        ends.push({ y: y(s.values[n - 1]), name: s.name, color: s.color });
      });
      ends.sort((a, b) => a.y - b.y);
      for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;
      ends.forEach(d => { svg += `<circle cx="${x(n - 1) + 8}" cy="${d.y - 4}" r="3" fill="${d.color}"/><text x="${x(n - 1) + 14}" y="${d.y}" font-size="11" font-weight="700" fill="var(--ink)">${e(d.name)}</text>`; });
      const h = this.hover[key];
      if (h !== null && h !== undefined && h < n) {
        svg += `<line x1="${x(h)}" x2="${x(h)}" y1="${T}" y2="${H - B}" stroke="var(--axis)" stroke-width="1" stroke-dasharray="3 3"/>`;
        ds.series.forEach(s => { svg += `<circle cx="${x(h)}" cy="${y(s.values[h])}" r="5" fill="${s.color}" stroke="#fff" stroke-width="2"/>`; });
      }
      return svg + '</svg>';
    },
    chartMove(ev, key, n) {
      if (!n) return;
      const { W, L, R } = this.chartBox;
      const rect = ev.currentTarget.getBoundingClientRect();
      const fx = (ev.clientX - rect.left) / rect.width * W;
      const i = n <= 1 ? 0 : Math.round((fx - L) / ((W - L - R) / (n - 1)));
      this.hover[key] = Math.max(0, Math.min(n - 1, i));
    },
    tipStyle(key, n) {
      const { W, L, R } = this.chartBox;
      const i = this.hover[key] || 0;
      const px = n <= 1 ? (L + (W - L - R) / 2) : L + i * (W - L - R) / (n - 1);
      const pct = Math.min(80, Math.max(15, px / W * 100));
      return `left:${pct}%;transform:translateX(-50%)`;
    },

    /* ---------- التقارير ---------- */
    get dailySeries() {
      const inv = this.invoices.filter(i => this.inRange(i.Date) && this.inWh(this.txWh(i)));
      const keys = inv.map(i => this.dateKey(i.Date)).filter(Boolean).sort();
      const from = this.filter.from || keys[0], to = this.filter.to || keys[keys.length - 1];
      const empty = { labels: [], monthly: false, series: [{ name: 'المبيعات', color: 'var(--s1)', values: [] }, { name: 'المشتريات', color: 'var(--s2)', values: [] }] };
      if (!from || !to || from > to) return empty;
      const d0 = new Date(from + 'T12:00:00'), d1 = new Date(to + 'T12:00:00');
      const monthly = (d1 - d0) / 864e5 > 62;
      const labels = [], idx = {};
      if (monthly) {
        const c = new Date(d0.getFullYear(), d0.getMonth(), 1);
        while (c <= d1) { const k = c.getFullYear() + '-' + this.pad(c.getMonth() + 1); idx[k] = labels.length; labels.push(k); c.setMonth(c.getMonth() + 1); }
      } else {
        const c = new Date(d0);
        while (c <= d1) { const k = this.dateKey(c); idx[k] = labels.length; labels.push(k); c.setDate(c.getDate() + 1); }
      }
      const sales = labels.map(() => 0), buys = labels.map(() => 0);
      inv.forEach(i => { const k = monthly ? this.dateKey(i.Date).slice(0, 7) : this.dateKey(i.Date); const j = idx[k]; if (j === undefined) return; if (i.Type === 'بيع') sales[j] += i.Total; else buys[j] += i.Total; });
      return { labels, monthly, series: [{ name: 'المبيعات', color: 'var(--s1)', values: sales.map(v => this.round(v)) }, { name: 'المشتريات', color: 'var(--s2)', values: buys.map(v => this.round(v)) }] };
    },
    get profitByMaterial() {
      const map = {};
      this.transactions.filter(t => t.Type === 'بيع' && this.inRange(t.Date) && this.inWh(this.txWh(t))).forEach(t => {
        const r = map[t.Material_Name] || (map[t.Material_Name] = { name: t.Material_Name, unit: this.unitOf(t.Material_ID), profit: 0, qty: 0 });
        r.profit += this.num(t.Total) - this.num(t.Cost_Total); r.qty += this.num(t.Qty);
      });
      const list = Object.values(map).sort((a, b) => b.profit - a.profit);
      const top = Math.max(1, ...list.map(r => Math.abs(r.profit)));
      return list.map(r => ({ ...r, profit: this.round(r.profit), pct: Math.max(2, Math.abs(r.profit) / top * 100) }));
    },
    get whReport() {
      const rows = {};
      const row = id => rows[id] || (rows[id] = { name: id ? this.whName(id) : 'عام (غير مرتبط بمخزن)', sales: 0, gross: 0, expenses: 0, salaries: 0, waste: 0 });
      this.warehouses.forEach(w => row(w.ID));
      this.transactions.filter(t => t.Type === 'بيع' && this.inRange(t.Date)).forEach(t => { const r = row(this.txWh(t)); r.sales += this.num(t.Total); r.gross += this.num(t.Total) - this.num(t.Cost_Total); });
      (this.data.Expenses || []).filter(e => this.inRange(e.Date)).forEach(e => { row(e.Warehouse_ID || '').expenses += this.num(e.Amount); });
      (this.data.WorkerTx || []).filter(t => this.inRange(t.Date)).forEach(t => { row(t.Warehouse_ID || '').salaries += this.salaryCost(t); });
      (this.data.StockMoves || []).filter(m => this.inRange(m.Date)).forEach(m => { row(m.Type === 'نقل' ? m.To_Warehouse : m.From_Warehouse).waste += this.num(m.Cost_Value); });
      return Object.entries(rows).filter(([id, r]) => id || r.expenses || r.salaries).map(([, r]) => ({ ...r, net: this.round(r.gross - r.expenses - r.salaries - r.waste) }));
    },
    /* أعمار الديون: المدفوعات تُخصم من أقدم الفواتير أولاً */
    get aging() {
      const now = new Date();
      return this.allParties.filter(p => p.balance > 0.001).map(p => {
        const debits = [];
        let credit = 0;
        this.partyRows(p.Name).forEach(r => { if (r.a) debits.push({ date: r.opening ? '2000-01-01' : r.date, amt: r.a }); if (r.b) credit += r.b; });
        debits.sort((a, b) => new Date(a.date) - new Date(b.date));
        const b = [0, 0, 0, 0];
        debits.forEach(d => {
          const used = Math.min(credit, d.amt); credit -= used;
          const left = d.amt - used;
          if (left > 0.001) { const days = (now - new Date(d.date)) / 864e5; b[days <= 30 ? 0 : days <= 60 ? 1 : days <= 90 ? 2 : 3] += left; }
        });
        return { name: p.Name, b: b.map(v => this.round(v)), total: this.round(b.reduce((s, v) => s + v, 0)) };
      }).filter(r => r.total > 0.001).sort((a, b) => b.b[3] - a.b[3] || b.total - a.total);
    },
    printAging() {
      const e = s => this.escape(s);
      const rows = this.aging.map(r => `<tr><td>${e(r.name)}</td>${r.b.map(v => `<td>${v ? this.fmt(v) : '—'}</td>`).join('')}<td><b>${this.fmt(r.total)}</b></td></tr>`).join('');
      this.printHtml('أعمار الديون', `${this.printHeader()}<h3>أعمار الديون المستحقة لنا</h3><p class="muted">حتى ${this.today()}</p><table><tr><th>العميل</th><th>حتى 30 يوم</th><th>31-60</th><th>61-90</th><th>أكثر من 90</th><th>الإجمالي</th></tr>${rows}</table>`);
    },

    /* ---------- سجل التعديلات ---------- */
    async openAudit() {
      this.auditW = { show: true, rows: [], filter: '' };
      this.loading = true;
      const res = await this.callApi('getAudit', { limit: 500 });
      this.loading = false;
      if (res && res.success) this.auditW.rows = res.rows; else this.notify(res && res.error || 'تعذر تحميل السجل', 'error');
    },
    auditLines(r) {
      const parse = v => { try { return v ? JSON.parse(v) : null; } catch (e) { return null; } };
      const o = parse(r.Old), n = parse(r.New);
      const desc = x => {
        if (!x) return '';
        if (Array.isArray(x)) { const f = x[0] || {}; return 'فاتورة ' + (f.Type || '') + ' - ' + (f.Party || '') + ': ' + x.map(l => l.Material_Name + ' ' + this.fmt(l.Qty)).join('، ') + ' = ' + this.fmt(x.reduce((s, l) => s + this.num(l.Total), 0)) + ' (مدفوع ' + this.fmt(x.reduce((s, l) => s + this.num(l.Paid), 0)) + ')'; }
        return ['Type', 'Party', 'Holder', 'Material_Name', 'Category', 'Description', 'Name', 'Username', 'Amount', 'Total', 'Qty_Sent', 'Waste_Qty'].filter(k => x[k] !== undefined).map(k => x[k]).join(' - ');
      };
      if (r.Action === 'حذف') return ['المحذوف: ' + desc(o), 'رقم السجل: ' + r.Record_ID];
      if (r.Action === 'تعديل') {
        if (Array.isArray(o) || Array.isArray(n)) return ['قبل: ' + desc(o), 'بعد: ' + desc(n)];
        const skip = ['Edited_By', 'Edited_At', 'User', 'ID'];
        const keys = [...new Set([...Object.keys(o || {}), ...Object.keys(n || {})])].filter(k => !skip.includes(k) && String((o || {})[k] ?? '') !== String((n || {})[k] ?? ''));
        const val = (k, v) => v === undefined || v === '' ? '—' : (k === 'Date' ? this.fmtDate(v, true) : k === 'Cashbox_ID' ? this.cbName(v) : String(v));
        return keys.length ? keys.slice(0, 8).map(k => k + ': ' + val(k, (o || {})[k]) + ' ← ' + val(k, (n || {})[k])) : ['بدون تغيير في القيم'];
      }
      return [desc(n) || JSON.stringify(n || {})];
    },
}));
