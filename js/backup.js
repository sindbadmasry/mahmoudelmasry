window.KhordaParts.push(() => ({
    /* ---------- النسخ على Google Drive ---------- */
    get driveLastText() { const [d, src] = String(this.setting('Last_Drive_Backup', '')).split(' | '); return this.fmtDate(d, true) + (src ? ' (' + src + ')' : ''); },
    async saveAutoBackup() {
      await this.run('setAutoBackup', { enabled: this.driveForm.enabled, hour: this.driveForm.hour, keep: this.driveForm.keep }, this.driveForm.enabled ? 'تم تفعيل النسخ اليومي على Drive' : 'تم إيقاف النسخ اليومي');
    },
    async backupToDrive() {
      this.loading = true; this.loadingText = 'جاري حفظ النسخة...';
      const res = await this.callApi('backupToDrive', {}, null, { withData: true });
      this.loading = false; this.loadingText = '';
      if (res && res.success) { this.notify('تم حفظ النسخة: ' + res.name); if (res.data) this.applyData(res.data); }
      else this.notify(res && res.error || 'فشل حفظ النسخة', 'error');
    },
    async changePassword() {
      if (!this.pwForm.oldPassword || !this.pwForm.newPassword) return this.notify('أدخل كلمتي المرور', 'error');
      if (await this.run('changePassword', this.pwForm, 'تم تغيير كلمة المرور')) this.pwForm = { oldPassword: '', newPassword: '' };
    },

    /* ---------- النسخ الاحتياطي ---------- */
    get canPickFolder() { return typeof window.showDirectoryPicker === 'function'; },
    async pickBackupDir() {
      const h = await window.showDirectoryPicker({ id: 'scrap-backup', mode: 'readwrite' });
      await kv.set('dir', h);
      this.backupDirName = h.name;
      return h;
    },
    /* يجب أن تُستدعى مباشرة بعد ضغطة الزر (قبل أي انتظار) لأن المتصفح يطلب إذناً */
    async getBackupDir() {
      if (!this.canPickFolder) return null;
      const h = await kv.get('dir');
      if (h) {
        try {
          let p = await h.queryPermission({ mode: 'readwrite' });
          if (p !== 'granted') p = await h.requestPermission({ mode: 'readwrite' });
          if (p === 'granted') return h;
        } catch (e) {}
      }
      return this.pickBackupDir();
    },
    async sha256(text) {
      const bytes = new TextEncoder().encode(text);
      if (window.crypto && crypto.subtle) {
        const buf = await crypto.subtle.digest('SHA-256', bytes);
        return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
      }
      return sha256Fallback(bytes);
    },
    stampName() { const d = new Date(); return this.today() + '_' + this.pad(d.getHours()) + '-' + this.pad(d.getMinutes()); },
    ensureXLSX() {
      if (window.XLSX) return Promise.resolve();
      return new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = XLSX_URL; s.onload = res; s.onerror = () => rej(new Error('تعذر تحميل مكتبة Excel، تأكد من الإنترنت'));
        document.head.appendChild(s);
      });
    },
    buildXlsx(backup) {
      const wb = XLSX.utils.book_new();
      wb.Workbook = { Views: [{ RTL: true }] };
      const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
      const info = [['نسخة احتياطية - ' + this.shopName], ['تاريخ النسخة', new Date(backup.exported_at)], ['إصدار البيانات', backup.schema], [], ['الجدول', 'عدد السجلات']];
      Object.keys(backup.sheets).forEach(n => info.push([SHEET_LABELS[n] || n, backup.sheets[n].rows.length]));
      info.push([], ['ملاحظة', 'لاسترجاع البيانات استخدم ملف JSON المحفوظ بجانب هذا الملف']);
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(info, { cellDates: true }), 'ملخص');
      Object.keys(backup.sheets).forEach(n => {
        const part = backup.sheets[n];
        const hide = n === 'Users' ? part.headers.indexOf('Password_Hash') : -1;
        const keep = (r) => r.filter((_, j) => j !== hide);
        const aoa = [keep(part.headers)].concat(part.rows.map(r => keep(r).map(v => typeof v === 'string' && iso.test(v) ? new Date(v) : v)));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa, { cellDates: true }), (SHEET_LABELS[n] || n).slice(0, 31));
      });
      return new Blob([XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellDates: true })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    },
    download(blob, name) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    },
    /* يأخذ نسخة كاملة ويحفظها، ويرجع بصمة ملف الاسترجاع وهل تم التأكد منه */
    async makeBackup() {
      let dir = null;
      if (this.canPickFolder) {
        try { dir = await this.getBackupDir(); } catch (e) { if (e && e.name === 'AbortError') return null; dir = null; }
      }
      this.loading = true; this.loadingText = 'جاري تجهيز النسخة الاحتياطية...';
      try {
        const res = await this.callApi('exportAll');
        if (!res || !res.success) throw new Error(res && res.error || 'تعذر جلب البيانات');
        const json = JSON.stringify(res.backup);
        const hash = await this.sha256(json);
        await this.ensureXLSX();
        const xlsx = this.buildXlsx(res.backup);
        const folder = 'khorda-backup-' + this.stampName();
        const jsonBlob = new Blob([json], { type: 'application/json' });
        if (dir) {
          const sub = await dir.getDirectoryHandle(folder, { create: true });
          for (const [name, blob] of [['data.xlsx', xlsx], ['restore.json', jsonBlob]]) {
            const fh = await sub.getFileHandle(name, { create: true });
            const w = await fh.createWritable(); await w.write(blob); await w.close();
          }
          const back = await (await (await sub.getFileHandle('restore.json')).getFile()).text();
          const verified = (await this.sha256(back)) === hash;
          if (this.company) this.storageSet('khorda_lastext:' + this.company.id, this.today());
          this.updateReminder();
          return { hash, verified, where: 'تم الحفظ في: ' + dir.name + ' / ' + folder };
        }
        if (this.isNative && this.fsPlugin) {
          const a = await this.nativeWrite(this.safeName(this.company.name) + '/' + folder + '/data.xlsx', xlsx);
          const b = await this.nativeWrite(this.safeName(this.company.name) + '/' + folder + '/restore.json', jsonBlob);
          const back = await this.fsPlugin.readFile({ path: b.path, directory: b.directory, encoding: 'utf8' });
          const verified = (await this.sha256(back.data)) === hash;
          if (!b.internal) this.storageSet('khorda_lastext:' + this.company.id, this.today());
          if (this.driveSyncOn) await this.nativeShare([a, b], folder);
          this.updateReminder();
          return { hash, verified, where: 'تم الحفظ في: ' + b.label.replace('/restore.json', '') };
        }
        const files = [new File([xlsx], folder + '.xlsx', { type: xlsx.type }), new File([jsonBlob], folder + '.json', { type: 'application/json' })];
        let shared = false;
        if (this.driveSyncOn && navigator.canShare && navigator.canShare({ files })) {
          this.loading = false;
          try { await navigator.share({ files, title: folder }); shared = true; } catch (e) { if (e && e.name === 'AbortError') return { hash, verified: false, where: 'تم إلغاء المشاركة' }; }
        }
        if (!shared) { this.download(xlsx, folder + '.xlsx'); this.download(jsonBlob, folder + '.json'); }
        if (this.company) this.storageSet('khorda_lastext:' + this.company.id, this.today());
        this.updateReminder();
        return { hash, verified: false, where: shared ? 'تمت مشاركة النسخة: ' + folder : 'تم التنزيل في مجلد التنزيلات باسم: ' + folder };
      } finally {
        this.loading = false; this.loadingText = '';
      }
    },
    async backupNow() {
      try {
        const r = await this.makeBackup();
        if (!r) return;
        this.lastBackup = r.where + (r.verified ? ' ✓' : '');
        this.notify('تم أخذ النسخة الاحتياطية');
      } catch (e) { this.notify(e.message || 'فشل النسخ الاحتياطي', 'error'); }
    },

    /* ---------- إقفال الفترة ---------- */
    openCloseWizard() {
      this.closeW = { show: true, step: 1, cutoff: this.today(), hash: '', verified: false, where: '', verifyError: '', code: '', input: '', result: null };
    },
    get cutoffEnd() { const [y, m, d] = String(this.closeW.cutoff || this.today()).split('-').map(Number); return new Date(y, m - 1, d, 23, 59, 59, 999); },
    get closePreview() {
      if (!this.closeW.show) return { count: 0, lines: [] };
      const end = this.cutoffEnd;
      const old = r => { const d = new Date(r.Date); return isNaN(d) || d <= end; };
      const pick = k => (this.data[k] || []).filter(old);
      const inv = this.invoices.filter(old), sales = inv.filter(t => t.Type === 'بيع'), buys = inv.filter(t => t.Type === 'شراء');
      const sum = (l, f) => l.reduce((s, r) => s + this.num(r[f]), 0);
      const counts = ['Transactions', 'StockMoves', 'Payments', 'Expenses', 'Advances', 'CashTransfers', 'WorkerTx', 'Attendance'].map(k => pick(k).length);
      const count = counts.reduce((a, b) => a + b, 0);
      return {
        count,
        lines: [
          ['فواتير البيع', sales.length + ' بإجمالي ' + this.fmt(sum(sales, 'Total'))],
          ['فواتير الشراء', buys.length + ' بإجمالي ' + this.fmt(sum(buys, 'Total'))],
          ['المصروفات', pick('Expenses').length + ' بإجمالي ' + this.fmt(sum(pick('Expenses'), 'Amount'))],
          ['حركات العمال والرواتب', pick('WorkerTx').length],
          ['سندات / سلف / تحويلات', counts[2] + ' / ' + counts[4] + ' / ' + counts[5]],
          ['نقل وهالك وجرد', counts[1]],
          ['سجلات الحضور', counts[7]],
          ['إجمالي العمليات التي ستُقفل', count]
        ]
      };
    },
    async closeBackup() {
      this.closeW.verifyError = '';
      try {
        const r = await this.makeBackup();
        if (!r) return;
        this.closeW.hash = r.hash; this.closeW.verified = r.verified; this.closeW.where = r.where;
      } catch (e) { this.notify(e.message || 'فشل النسخ الاحتياطي', 'error'); }
    },
    async verifyBackupFile(ev) {
      const file = ev.target.files[0]; if (!file) return;
      const text = await file.text();
      const ok = (await this.sha256(text)) === this.closeW.hash;
      this.closeW.verified = ok;
      this.closeW.verifyError = ok ? '' : 'هذا الملف لا يطابق النسخة التي تم تنزيلها الآن. اختر ملف الـ JSON الصحيح.';
      ev.target.value = '';
    },
    async requestCode(purpose) {
      this.loading = true;
      const res = await this.callApi('requestCode', { purpose });
      this.loading = false;
      if (!res || !res.success) return this.notify(res && res.error || 'خطأ', 'error');
      if (purpose === 'close') { this.closeW.code = res.code; this.closeW.input = ''; }
      else { this.restoreW.code = res.code; this.restoreW.input = ''; }
    },
    async runClose() {
      this.loading = true; this.loadingText = 'جاري إقفال الفترة...';
      const res = await this.callApi('closePeriod', { cutoff: this.cutoffEnd.toISOString(), code: this.closeW.input.trim(), backupHash: this.closeW.hash });
      this.loading = false; this.loadingText = '';
      if (!res || !res.success) {
        this.notify(res && res.error || 'فشل الإقفال', 'error');
        if (res && /اطلب/.test(res.error || '')) this.closeW.code = '';
        return;
      }
      this.closeW.result = res.summary;
      await this.fetchData();
    },

    /* ---------- الاسترجاع ---------- */
    openRestore() { this.restoreW = { show: true, backup: null, counts: [], error: '', code: '', input: '' }; },
    async loadRestoreFile(ev) {
      const file = ev.target.files[0]; if (!file) return;
      this.restoreW.error = ''; this.restoreW.backup = null; this.restoreW.code = '';
      try {
        const b = JSON.parse(await file.text());
        if (b.app !== 'scrap-warehouse' || !b.sheets) throw new Error();
        this.restoreW.backup = b;
        this.restoreW.counts = Object.keys(b.sheets).filter(n => b.sheets[n].rows.length).map(n => [SHEET_LABELS[n] || n, b.sheets[n].rows.length]);
      } catch (e) { this.restoreW.error = 'الملف غير صالح. اختر ملف الاسترجاع (.json) الخاص بالنسخة الاحتياطية.'; }
      ev.target.value = '';
    },
    async runRestore() {
      this.loading = true; this.loadingText = 'جاري استرجاع البيانات...';
      const res = await this.callApi('restoreAll', { code: this.restoreW.input.trim(), backup: this.restoreW.backup });
      this.loading = false; this.loadingText = '';
      if (!res || !res.success) {
        this.notify(res && res.error || 'فشل الاسترجاع', 'error');
        if (res && /اطلب/.test(res.error || '')) this.restoreW.code = '';
        return;
      }
      this.restoreW.show = false;
      this.notify('تم استرجاع النسخة بنجاح');
      await this.fetchData();
      this.refreshSnaps();
    },
}));
