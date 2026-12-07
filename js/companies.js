window.KhordaParts.push(() => ({
    /* ---------- الشركات ---------- */
    ck(k) { return k + ':' + (this.company ? this.company.id : ''); },
    get isOffline() { return !!(this.company && this.company.mode === 'offline'); },
    get isCloud() { return !!(this.company && this.company.mode === 'cloud'); },
    get cloudReady() { return !!(window.KhordaCloud && KhordaCloud.available); },
    cloudEngine() { return KhordaCloud.engine(this.company.id); },
    /* تحديث تلقائي لما جهاز آخر يعدّل البيانات */
    hookCloud(c) {
      if (c.mode !== 'cloud' || !this.cloudReady) return;
      let e; try { e = KhordaCloud.engine(c.id); } catch (x) { return; }
      e.onChange = async () => {
        if (!this.isLoggedIn || !this.company || this.company.id !== c.id || this.loading) return;
        const r = await this.callApi('getAllData');
        if (r && r.success) this.applyData(r);
      };
      e.onAuthLost = () => { if (this.isLoggedIn && this.company && this.company.id === c.id) { this.notify('تم إيقاف حسابك أو حذفه', 'error'); this.logout(); } };
    },
    saveCompanies() { this.storageSet(COMPANIES_KEY, JSON.stringify(this.companies)); },
    selectCompany(c) {
      this.company = c;
      this.apiUrl = c.mode === 'online' ? c.url : '';
      this.apiForm.url = this.apiUrl;
      this.storageSet(CURRENT_KEY, c.id);
      this.ownerList = null;
      this.hookCloud(c);
      this.isLoggedIn = false; this.token = ''; this.user = { username: '', role: '' };
      this.data = EMPTY_DATA(); this.localPhotos = {}; this.offlineSnaps = []; this.backupReminder = '';
      try { this.gdrive = Object.assign({ email: '', folderId: '', last: '', token: '', exp: 0 }, JSON.parse(this.storageGet('khorda_gdrive:' + c.id) || '{}')); } catch (e) { this.gdrive = { email: '', folderId: '', last: '', token: '', exp: 0 }; }
      this.currentTab = 'home';
      this.defaultWh = this.storageGet(this.ck('scrap_default_wh')) || '';
      try { this.queue = JSON.parse(this.storageGet(this.ck(QUEUE_KEY)) || '[]'); this.failedQueue = JSON.parse(this.storageGet(this.ck(FAILED_KEY)) || '[]'); } catch (e) { this.queue = []; this.failedQueue = []; }
      const saved = this.storageGet(this.ck(SESSION_KEY));
      if (saved) {
        try {
          const s = JSON.parse(saved);
          this.user = s.user; this.token = s.token; this.isLoggedIn = true;
          try { const cache = JSON.parse(this.storageGet(this.ck(CACHE_KEY)) || 'null'); if (cache && cache.user === s.user.username) this.applyData(cache.data, false); } catch (e) {}
          this.fetchData().then(() => { this.flushQueue(); this.afterLogin(); });
        } catch (e) { this.storageRemove(this.ck(SESSION_KEY)); }
      }
    },
    switchCompany(c) { if (!this.company || this.company.id !== c.id) this.selectCompany(c); this.coScreen = false; },
    async removeCompany(c) {
      if (c.mode === 'offline' && window.KhordaLocal) await KhordaLocal.wipe(c.id);
      [SESSION_KEY, QUEUE_KEY, FAILED_KEY, CACHE_KEY, 'scrap_default_wh', 'khorda_lastauto', 'khorda_lastext', 'khorda_gdrive'].forEach(k => this.storageRemove(k + ':' + c.id));
      this.companies = this.companies.filter(x => x.id !== c.id);
      this.saveCompanies();
      if (this.company && this.company.id === c.id) {
        this.company = null; this.isLoggedIn = false; this.data = EMPTY_DATA();
        if (this.companies[0]) this.selectCompany(this.companies[0]);
      }
      this.coScreen = true;
      this.notify('تمت إزالة الشركة من هذا الجهاز');
    },
    openWizard(mode) { this.wizard = { show: true, mode, name: '', adminUser: 'admin', pass: '', pass2: '', url: '', status: '', ok: false, cfg: '', cid: '' }; },
    /* ---------- شركة أونلاين على Firebase ---------- */
    saveCloudConfig(text) {
      try { KhordaCloud.saveConfig(text); this.notify('تم حفظ إعدادات Firebase'); return true; }
      catch (e) { this.notify(e.message, 'error'); return false; }
    },
    async createCloud() {
      const w = this.wizard;
      if (!this.cloudReady && !(w.cfg && this.saveCloudConfig(w.cfg))) return;
      if (!w.name.trim()) return this.notify('اكتب اسم الشركة', 'error');
      if (w.pass.length < 6) return this.notify('كلمة المرور 6 أحرف على الأقل', 'error');
      if (w.pass !== w.pass2) return this.notify('كلمتا المرور غير متطابقتين', 'error');
      if (navigator.onLine === false) return this.notify('إنشاء الشركة يحتاج إنترنت', 'error');
      this.loading = true; this.loadingText = 'جاري إنشاء الشركة...';
      let r;
      try { r = await KhordaCloud.createCompany(w.name, w.adminUser, w.pass); }
      catch (e) {
        this.loading = false; this.loadingText = '';
        const code = e && e.code;
        return this.notify(code === 'auth/operation-not-allowed' ? 'فعّل Email/Password من Firebase Console ← Authentication' : code === 'permission-denied' ? 'قواعد الأمان (firestore.rules) غير منشورة على Firebase' : 'تعذر إنشاء الشركة: ' + (e.message || e), 'error');
      }
      this.loading = false; this.loadingText = '';
      const c = { id: r.cid, name: w.name.trim(), mode: 'cloud' };
      this.companies.push(c); this.saveCompanies();
      this.wizard.show = false; this.coScreen = false;
      this.selectCompany(c);
      this.user = r.user; this.token = 'firebase'; this.isLoggedIn = true; this.currentTab = 'home';
      this.storageSet(this.ck(SESSION_KEY), JSON.stringify({ user: r.user, token: 'firebase' }));
      await this.fetchData();
      this.afterLogin();
    },
    saveCloudJoin() {
      const w = this.wizard;
      let c = this.companies.find(x => x.mode === 'cloud' && x.id === w.cid);
      if (!c) { c = { id: w.cid, name: w.name.trim() || 'شركة', mode: 'cloud' }; this.companies.push(c); this.saveCompanies(); }
      this.wizard.show = false; this.coScreen = false;
      this.selectCompany(c);
    },
    async loadOwner() {
      if (!this.isCloud || !this.isAdmin) return;
      try { this.ownerList = await KhordaCloud.ownerCompanies(this.company.id); } catch (e) { this.ownerList = null; }
    },
    async toggleBlocked(co) {
      try { await KhordaCloud.setBlocked(this.company.id, co.id, !co.blocked); co.blocked = !co.blocked; this.notify(co.blocked ? 'تم إيقاف الشركة' : 'تم تفعيل الشركة'); }
      catch (e) { this.notify('تعذر التعديل: ' + (e.message || e), 'error'); }
    },
    async createOffline() {
      const w = this.wizard;
      const name = w.name.trim(), u = (w.adminUser || 'admin').trim();
      if (!name) return this.notify('اكتب اسم الشركة', 'error');
      if (w.pass.length < 4) return this.notify('كلمة المرور 4 أحرف على الأقل', 'error');
      if (w.pass !== w.pass2) return this.notify('كلمتا المرور غير متطابقتين', 'error');
      const id = 'c-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      this.loading = true; this.loadingText = 'جاري إنشاء قاعدة البيانات على الجهاز...';
      try {
        const e = KhordaLocal.engine(id);
        const ok = r => { if (!r || !r.success) throw new Error(r && r.error || 'خطأ'); return r; };
        const T = ok(await e.request({ action: 'login', data: { username: 'admin', password: 'admin' } })).token;
        ok(await e.request({ action: 'saveSetting', token: T, data: { key: 'Shop_Name', value: name } }));
        if (u === 'admin') ok(await e.request({ action: 'changePassword', token: T, data: { oldPassword: 'admin', newPassword: w.pass } }));
        else {
          ok(await e.request({ action: 'addUser', token: T, data: { username: u, password: w.pass, role: 'admin' } }));
          const T2 = ok(await e.request({ action: 'login', data: { username: u, password: w.pass } })).token;
          ok(await e.request({ action: 'deleteUser', token: T2, data: { username: 'admin' } }));
        }
      } catch (err) {
        this.loading = false; this.loadingText = '';
        if (window.KhordaLocal) await KhordaLocal.wipe(id);
        return this.notify('تعذر إنشاء الشركة: ' + err.message, 'error');
      }
      this.loading = false; this.loadingText = '';
      const c = { id, name, mode: 'offline' };
      this.companies.push(c); this.saveCompanies();
      this.wizard.show = false; this.coScreen = false;
      this.selectCompany(c);
      this.loginForm = { username: u, password: w.pass };
      await this.login();
      this.loginForm.password = '';
    },
    /** يقبل رابط /exec مباشرة أو رابط دعوة التطبيق (#join=...) */
    parseJoin(text) {
      text = String(text || '').trim();
      const f = /[#&?]fb=([^&\s]+)/.exec(text);
      if (f) {
        const g = k => { const x = new RegExp('[#&?]' + k + '=([^&\\s]*)').exec(text); return x ? decodeURIComponent(x[1]) : ''; };
        const cfg = g('cfg');
        return { cloud: true, cid: decodeURIComponent(f[1]), name: g('name'), cfg: cfg ? (() => { try { return JSON.parse(decodeURIComponent(escape(atob(cfg)))); } catch (e) { return null; } })() : null };
      }
      const m = /[#&?]join=([^&\s]+)(?:&name=([^&\s]*))?/.exec(text);
      if (m) { const url = decodeURIComponent(m[1]); return this.validUrl(url) ? { url, name: m[2] ? decodeURIComponent(m[2]) : '' } : null; }
      return this.validUrl(text) ? { url: text, name: '' } : null;
    },
    async useJoinText(text) {
      const j = this.parseJoin(text);
      if (!j) { this.wizard.ok = false; this.wizard.status = 'الرابط غير صحيح. يجب أن يكون رابط دعوة من مدير الشركة أو رابط /exec'; return; }
      if (j.cloud) {
        const cur = KhordaCloud.config();
        if (j.cfg && !(cur && cur.projectId === j.cfg.projectId)) { try { KhordaCloud.saveConfig(j.cfg); } catch (e) { /* */ } }
        if (!this.cloudReady) { this.wizard.ok = false; this.wizard.status = 'إعدادات Firebase غير موجودة في الرابط. اطلب رابط دعوة جديد من المدير'; return; }
        this.wizard.cid = j.cid; this.wizard.url = '';
        if (j.name) this.wizard.name = j.name;
        this.wizard.ok = true; this.wizard.status = 'رابط صحيح ✓' + (j.name ? ' — ' + j.name : '');
        return;
      }
      this.wizard.url = j.url;
      if (j.name) this.wizard.name = j.name;
      await this.wizardTest();
    },
    async wizardTest() {
      const w = this.wizard, url = String(w.url || '').trim();
      if (!this.validUrl(url)) { w.ok = false; w.status = 'الرابط غير صحيح، يجب أن يكون بالشكل https://script.google.com/macros/s/.../exec'; return; }
      w.status = 'جاري الاختبار...'; w.ok = false;
      const res = await this.callApi('ping', {}, url);
      if (res && res.success) {
        w.ok = true; w.url = url;
        if (res.company && !w.name) w.name = res.company;
        w.status = 'تم الاتصال بنجاح ✓' + (res.company ? ' — ' + res.company : '');
      } else w.status = 'فشل الاتصال: ' + (res && res.error || 'تأكد من الرابط ومن نشر السكريبت بصلاحية Anyone');
    },
    async connectOnline() {
      await this.wizardTest();
      if (this.wizard.ok) this.saveOnline(false);
    },
    saveOnline(join) {
      const w = this.wizard;
      if (!w.ok) return;
      let c = this.companies.find(x => x.mode === 'online' && x.url === w.url);
      if (!c) { c = { id: 'c-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: w.name.trim() || 'شركة', mode: 'online', url: w.url }; this.companies.push(c); this.saveCompanies(); }
      this.wizard.show = false; this.coScreen = false;
      this.selectCompany(c);
      if (!join) { this.loginForm.username = 'admin'; this.notify('ادخل بـ admin / admin ثم غيّر كلمة المرور من الإعدادات'); }
    },
    handleJoinHash() {
      if (!/#(join|fb)=/.test(location.hash)) return;
      const text = location.hash;
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
      this.openWizard('join');
      this.wizard.url = text;
      this.useJoinText(text);
    },
    get joinLink() {
      if (this.isCloud) {
        let l = APP_URL + '#fb=' + encodeURIComponent(this.company.id) + '&name=' + encodeURIComponent(this.shopName);
        if (!KhordaCloud.builtIn()) { const c = Object.assign({}, KhordaCloud.config()); delete c.emulator; l += '&cfg=' + encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(c))))); }
        return l;
      }
      return APP_URL + '#join=' + encodeURIComponent(this.apiUrl) + '&name=' + encodeURIComponent(this.shopName);
    },
    loadScript(src) {
      return new Promise((resolve, reject) => {
        if (document.querySelector('script[data-src="' + src + '"]')) return resolve();
        const sc = document.createElement('script'); sc.src = src; sc.dataset.src = src;
        sc.onload = resolve; sc.onerror = () => reject(new Error('تعذر تحميل ' + src));
        document.head.appendChild(sc);
      });
    },
    async showInvite() {
      try { await this.loadScript('vendor/qrcode.min.js'); } catch (e) { return this.notify(e.message, 'error'); }
      const qr = qrcode(0, 'M'); qr.addData(this.joinLink); qr.make();
      this.qrW = { show: true, svg: qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true }), link: this.joinLink };
    },
    async copyText(text, msg) {
      try { await navigator.clipboard.writeText(text); }
      catch (e) { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (x) {} t.remove(); }
      this.notify(msg || 'تم النسخ');
    },
    async copyCode() {
      try { const r = await fetch('Code.gs', { cache: 'no-cache' }); await this.copyText(await r.text(), 'تم نسخ كود النظام — الصقه في Apps Script'); }
      catch (e) { this.notify('تعذر نسخ الكود', 'error'); }
    },
    async openScanner() {
      this.scanW = { show: true, error: '' };
      try { await this.loadScript('vendor/jsQR.js'); } catch (e) { this.scanW.error = e.message; return; }
      try {
        this.scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      } catch (e) { this.scanW.error = 'تعذر فتح الكاميرا. اسمح للتطبيق باستخدام الكاميرا، أو اختر صورة الـ QR'; return; }
      const video = document.getElementById('qrVideo');
      video.srcObject = this.scanStream;
      await video.play().catch(() => {});
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
      const tick = () => {
        if (!this.scanW.show) return;
        if (video.readyState >= 2 && video.videoWidth) {
          canvas.width = video.videoWidth; canvas.height = video.videoHeight;
          ctx.drawImage(video, 0, 0);
          const code = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
          if (code && code.data) { this.stopScanner(); this.useJoinText(code.data); return; }
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    stopScanner() {
      this.scanW.show = false;
      if (this.scanStream) { this.scanStream.getTracks().forEach(t => t.stop()); this.scanStream = null; }
    },
    async scanImage(ev) {
      const file = ev.target.files[0]; ev.target.value = '';
      if (!file) return;
      try {
        await this.loadScript('vendor/jsQR.js');
        const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
        const k = Math.min(1, 1600 / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, c.width, c.height);
        const code = jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
        if (!code) { this.wizard.ok = false; this.wizard.status = 'لم يتم العثور على QR في الصورة'; return; }
        this.useJoinText(code.data);
      } catch (e) { this.notify('تعذر قراءة الصورة', 'error'); }
    },

    /* ---------- تحديثات التطبيق (APK) ---------- */
    async checkUpdate() {
      if (!this.isNative) return;
      try {
        const r = await fetch(APP_URL + 'version.json?t=' + Date.now(), { cache: 'no-store' });
        const v = await r.json();
        const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
        if (v && v.version && newer(v.version, APP_VERSION)) this.updateInfo = v;
      } catch (e) {}
    },
    openUpdate() { window.open(this.updateInfo && this.updateInfo.apk || 'https://github.com/sindbadmasry/Khorda/releases/latest/download/khorda.apk', '_system'); },

    /* ---------- ملفات الجهاز (داخل تطبيق الأندرويد) ---------- */
    get fsPlugin() { return window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.Filesystem; },
    blobToBase64(blob) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); }); },
    async nativeWrite(path, blob) {
      const FS = this.fsPlugin, data = await this.blobToBase64(blob);
      const full = 'Khorda/' + path;
      try { await FS.writeFile({ path: full, data, directory: 'DOCUMENTS', recursive: true }); return { directory: 'DOCUMENTS', path: full, label: 'Documents/' + full }; }
      catch (e) { await FS.writeFile({ path: full, data, directory: 'DATA', recursive: true }); return { directory: 'DATA', path: full, label: 'ملفات التطبيق/' + full, internal: true }; }
    },
    async nativeShare(files, title) {
      try {
        const uris = [];
        for (const f of files) uris.push((await this.fsPlugin.getUri({ path: f.path, directory: f.directory })).uri);
        await Capacitor.Plugins.Share.share({ title: title || 'مخزن الخردة', files: uris });
      } catch (e) { /* أغلق المستخدم نافذة المشاركة */ }
    },
    safeName(s) { return String(s || 'company').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'company'; },

    /* ---------- النظام الأوفلاين: نسخ تلقائي وصور ---------- */
    async afterLogin() {
      this.updateReminder();
      this.autoGoogleUpload();
      if (this.isCloud) this.loadOwner();
      if (!this.isOffline) return;
      await this.autoLocalBackup();
      this.refreshSnaps();
    },
    async autoLocalBackup() {
      const cid = this.company.id, today = this.today();
      if (this.storageGet('khorda_lastauto:' + cid) === today) { this.updateReminder(); return; }
      try {
        const json = JSON.stringify(await KhordaLocal.engine(cid).exportJSON());
        await KhordaLocal.saveSnapshot(cid, json, 14);
        if (this.isNative) {
          const w = await this.nativeWrite(this.safeName(this.company.name) + '/auto/khorda-backup-' + today + '.json', new Blob([json], { type: 'application/json' }));
          try {
            const dir = 'Khorda/' + this.safeName(this.company.name) + '/auto';
            const list = (await this.fsPlugin.readdir({ path: dir, directory: 'DOCUMENTS' })).files.map(f => f.name || f).filter(n => /\.json$/.test(n)).sort();
            for (const n of list.slice(0, Math.max(list.length - 14, 0))) await this.fsPlugin.deleteFile({ path: dir + '/' + n, directory: 'DOCUMENTS' });
          } catch (e) {}
        }
        this.storageSet('khorda_lastauto:' + cid, today);
        if (!this.driveSyncOn) this.storageSet('khorda_lastext:' + cid, today);
      } catch (e) { /* لا نوقف العمل بسبب النسخ التلقائي */ }
      this.updateReminder();
    },
    /* ---------- Google Drive الخاص بصاحب الشركة (تسجيل دخول بحسابه هو) ---------- */
    get driveSyncOn() { return !!(window.KHORDA_CONFIG && KHORDA_CONFIG.enableDriveSync); },
    get driveReady() { return this.driveSyncOn && !!(window.KHORDA_CONFIG && KHORDA_CONFIG.googleClientId) && (!this.isNative || !!(window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.SocialLogin)); },
    saveGdrive() { this.storageSet('khorda_gdrive:' + this.company.id, JSON.stringify(this.gdrive)); },
    reminderAction() { if (this.driveReady && !this.gdrive.email) this.connectGoogle(); else if (this.driveReady) this.uploadToGoogle(true); else this.backupNow(); },
    /** يرجع توكن صالح، ولو انتهى يطلب من المستخدم تسجيل الدخول (يحتاج ضغطة من المستخدم) */
    async googleToken() {
      const g = this.gdrive;
      if (g.token && g.exp > Date.now() + 60000) return g.token;
      const clientId = KHORDA_CONFIG.googleClientId;
      const scopes = ['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/userinfo.email'];
      let token, expiresIn = 3600;
      if (this.isNative) {
        const SL = Capacitor.Plugins.SocialLogin;
        if (!this._slReady) { await SL.initialize({ google: { webClientId: clientId } }); this._slReady = true; }
        const r = await SL.login({ provider: 'google', options: { scopes } });
        token = r && r.result && r.result.accessToken && r.result.accessToken.token;
        if (!token) throw new Error('لم يتم منح صلاحية Drive');
      } else {
        await this.loadScript('https://accounts.google.com/gsi/client');
        token = await new Promise((resolve, reject) => {
          const tc = google.accounts.oauth2.initTokenClient({
            client_id: clientId, scope: scopes.join(' '),
            callback: r => { if (r && r.access_token) { expiresIn = Number(r.expires_in) || 3600; resolve(r.access_token); } else reject(new Error(r && r.error_description || 'تم إلغاء تسجيل الدخول')); },
            error_callback: e => reject(new Error(e && e.type === 'popup_closed' ? 'تم إغلاق نافذة تسجيل الدخول' : 'تعذر فتح نافذة تسجيل الدخول'))
          });
          tc.requestAccessToken(g.email ? { prompt: '', login_hint: g.email } : { prompt: 'consent' });
        });
      }
      g.token = token; g.exp = Date.now() + expiresIn * 1000;
      this.saveGdrive();
      return token;
    },
    async gapi(url, opts = {}) {
      const token = await this.googleToken();
      const r = await fetch(url, Object.assign({}, opts, { headers: Object.assign({ Authorization: 'Bearer ' + token }, opts.headers || {}) }));
      if (r.status === 401) { this.gdrive.token = ''; this.gdrive.exp = 0; this.saveGdrive(); throw new Error('انتهت صلاحية الدخول، اضغط مرة أخرى'); }
      if (!r.ok) throw new Error('خطأ من Google Drive (' + r.status + ')');
      return r.status === 204 ? null : r.json();
    },
    async connectGoogle() {
      if (!this.driveReady) return;
      try {
        this.gdrive.token = ''; this.gdrive.exp = 0;
        await this.googleToken();
        const info = await this.gapi('https://www.googleapis.com/oauth2/v3/userinfo');
        this.gdrive.email = info.email || 'حساب Google';
        this.saveGdrive();
        this.notify('تم ربط ' + this.gdrive.email);
        await this.uploadToGoogle(true);
      } catch (e) { this.loading = false; this.notify(e.message || 'تعذر تسجيل الدخول', 'error'); }
    },
    async disconnectGoogle() {
      const token = this.gdrive.token;
      try {
        if (this.isNative) await Capacitor.Plugins.SocialLogin.logout({ provider: 'google' });
        else if (token && window.google && google.accounts) google.accounts.oauth2.revoke(token, () => {});
      } catch (e) {}
      this.gdrive = { email: '', folderId: '', last: '', token: '', exp: 0 };
      this.saveGdrive();
      this.notify('تم فصل حساب Google من هذا الجهاز');
    },
    async googleFolder() {
      const g = this.gdrive, api = 'https://www.googleapis.com/drive/v3/files';
      if (g.folderId) {
        try { const f = await this.gapi(api + '/' + g.folderId + '?fields=id,trashed'); if (f && !f.trashed) return g.folderId; } catch (e) { if (/انتهت/.test(e.message)) throw e; }
      }
      const name = 'نسخ مخزن الخردة - ' + (this.setting('Shop_Name', '') || this.company.name);
      const q = encodeURIComponent("mimeType='application/vnd.google-apps.folder' and trashed=false and name='" + name.replace(/'/g, "\\'") + "'");
      const found = await this.gapi(api + '?q=' + q + '&fields=files(id)&spaces=drive');
      g.folderId = found.files && found.files[0] ? found.files[0].id : (await this.gapi(api + '?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder' }) })).id;
      this.saveGdrive();
      return g.folderId;
    },
    async googleUploadFile(folderId, name, blob) {
      const boundary = 'khorda' + Date.now().toString(36);
      const meta = JSON.stringify({ name, parents: [folderId] });
      const body = new Blob(['--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n--' + boundary + '\r\nContent-Type: ' + (blob.type || 'application/octet-stream') + '\r\n\r\n', blob, '\r\n--' + boundary + '--']);
      return this.gapi('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body });
    },
    /** رفع نسخة (Excel + ملف استرجاع) على Drive صاحب الشركة، والاحتفاظ بآخر 30 نسخة */
    async uploadToGoogle(manual) {
      if (!this.driveReady || !this.gdrive.email) return false;
      if (manual) { this.loading = true; this.loadingText = 'جاري الرفع على Google Drive...'; }
      try {
        const res = await this.callApi('exportAll');
        if (!res || !res.success) throw new Error(res && res.error || 'تعذر تجهيز النسخة');
        await this.ensureXLSX();
        const json = JSON.stringify(res.backup), xlsx = this.buildXlsx(res.backup);
        const folderId = await this.googleFolder();
        const stamp = 'khorda-backup-' + this.stampName();
        await this.googleUploadFile(folderId, stamp + '.json', new Blob([json], { type: 'application/json' }));
        await this.googleUploadFile(folderId, stamp + '.xlsx', xlsx);
        try {
          const list = await this.gapi('https://www.googleapis.com/drive/v3/files?q=' + encodeURIComponent("'" + folderId + "' in parents and trashed=false") + '&fields=files(id,name)&pageSize=500');
          const stamps = [...new Set((list.files || []).map(f => f.name.replace(/\.(json|xlsx)$/, '')))].sort().reverse();
          const drop = stamps.slice(30);
          for (const f of (list.files || []).filter(f => drop.includes(f.name.replace(/\.(json|xlsx)$/, '')))) await this.gapi('https://www.googleapis.com/drive/v3/files/' + f.id, { method: 'DELETE' });
        } catch (e) {}
        this.gdrive.last = new Date().toISOString();
        this.saveGdrive();
        this.storageSet('khorda_lastext:' + this.company.id, this.today());
        this.updateReminder();
        if (manual) this.notify('تم رفع النسخة على Google Drive (' + this.gdrive.email + ')');
        return true;
      } catch (e) {
        if (manual) this.notify(e.message || 'فشل الرفع', 'error');
        return false;
      } finally {
        if (manual) { this.loading = false; this.loadingText = ''; }
      }
    },
    /* رفع تلقائي مرة يومياً لو تسجيل الدخول ما زال صالحاً (بدون أي نافذة) */
    autoGoogleUpload() {
      const g = this.gdrive;
      if (!this.isAdmin || !this.driveReady || !g.email || (g.last && this.dateKey(g.last) === this.today())) return;
      if (g.token && g.exp > Date.now() + 60000) this.uploadToGoogle(false);
    },
    /* تذكير يومي لمدير الشركة بأخذ نسخة على Google Drive الخاص به (في النظامين) */
    updateReminder() {
      if (!this.company || !this.isAdmin) { this.backupReminder = ''; return; }
      const last = this.storageGet('khorda_lastext:' + this.company.id);
      if (last === this.today()) { this.backupReminder = ''; return; }
      const days = last ? Math.floor((new Date(this.today()) - new Date(last)) / 864e5) : null;
      const where = this.driveSyncOn ? 'على Google Drive الخاص بك' : 'احتياطية';
      this.backupReminder = (days === null ? 'لم تأخذ أي نسخة ' + where + ' بعد' : 'آخر نسخة ' + where + ' منذ ' + days + (days === 1 ? ' يوم' : ' أيام')) + ' — خذ نسخة اليوم';
    },
    async refreshSnaps() { if (this.isOffline) this.offlineSnaps = await KhordaLocal.listSnapshots(this.company.id); },
    async downloadSnapshot(key) {
      const json = await KhordaLocal.getSnapshot(key);
      const name = 'khorda-backup-' + key.split(':').slice(1).join(':').slice(0, 16).replace(/[T:]/g, '_') + '.json';
      await this.saveFile(name, new Blob([json], { type: 'application/json' }), true);
    },
    async restoreSnapshot(key) {
      const b = JSON.parse(await KhordaLocal.getSnapshot(key));
      this.restoreW = { show: true, backup: b, counts: Object.keys(b.sheets).filter(n => b.sheets[n].rows.length).map(n => [SHEET_LABELS[n] || n, b.sheets[n].rows.length]), error: '', code: '', input: '' };
    },
    /** حفظ ملف: تنزيل في المتصفح، أو حفظ في ملفات الموبايل + مشاركة داخل التطبيق */
    async saveFile(name, blob, share) {
      if (this.isNative && this.fsPlugin) {
        const w = await this.nativeWrite(this.safeName(this.company ? this.company.name : '') + '/' + name, blob);
        if (share) await this.nativeShare([w], name);
        return w;
      }
      this.download(blob, name);
      return { label: 'التنزيلات/' + name };
    },

    storageGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    storageSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    storageRemove(k) { try { localStorage.removeItem(k); } catch (e) {} },
}));
