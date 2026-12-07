/**
 * المحرك المحلي (النظام الأوفلاين)
 * -------------------------------------------------------------
 * يشغّل نفس ملف Code.gs (الباك اند) داخل التطبيق بدلاً من Google Apps Script،
 * مع بدائل محلية لخدمات جوجل: الجداول تُحفظ في قاعدة بيانات المتصفح (IndexedDB)
 * والصور تُحفظ على الجهاز. كل الحسابات والصلاحيات هي نفسها بالضبط في النظامين.
 */
(function () {
  'use strict';

  /* ---------- SHA-256 / HMAC متزامنة (Code.gs يحتاجها بشكل متزامن) ---------- */
  const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];

  function sha256(bytes) {
    const H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    const len = bytes.length, total = ((len + 9 + 63) >> 6) << 6;
    const m = new Uint8Array(total); m.set(bytes); m[len] = 0x80;
    const dv = new DataView(m.buffer);
    dv.setUint32(total - 8, Math.floor(len / 0x20000000)); dv.setUint32(total - 4, (len << 3) >>> 0);
    const w = new Uint32Array(64), r = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < total; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = r(w[i-15], 7) ^ r(w[i-15], 18) ^ (w[i-15] >>> 3), s1 = r(w[i-2], 17) ^ r(w[i-2], 19) ^ (w[i-2] >>> 10);
        w[i] = (w[i-16] + s0 + w[i-7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
        const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    const out = new Uint8Array(32);
    H.forEach((x, i) => { out[i * 4] = x >>> 24; out[i * 4 + 1] = (x >>> 16) & 255; out[i * 4 + 2] = (x >>> 8) & 255; out[i * 4 + 3] = x & 255; });
    return out;
  }

  const enc = new TextEncoder(), dec = new TextDecoder();
  const toBytes = v => v instanceof Uint8Array ? v : Array.isArray(v) ? Uint8Array.from(v.map(b => b & 255)) : enc.encode(String(v));
  const signed = bytes => Array.from(bytes, b => (b > 127 ? b - 256 : b));

  function hmac(value, key) {
    let k = toBytes(key);
    if (k.length > 64) k = sha256(k);
    const pad = new Uint8Array(64); pad.set(k);
    const ipad = pad.map(b => b ^ 0x36), opad = pad.map(b => b ^ 0x5c);
    const msg = toBytes(value);
    const inner = new Uint8Array(64 + msg.length); inner.set(ipad); inner.set(msg, 64);
    const ih = sha256(inner);
    const outer = new Uint8Array(96); outer.set(opad); outer.set(ih, 64);
    return sha256(outer);
  }

  function b64(bytes) { let s = ''; bytes.forEach(b => { s += String.fromCharCode(b); }); return btoa(s); }
  function unb64(str) { const s = atob(str); const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
  const uuid = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2);

  function formatDate(d, tz, fmt) {
    const p = n => String(n).padStart(2, '0');
    return fmt.replace('yyyy', d.getFullYear()).replace('yy', String(d.getFullYear()).slice(2)).replace('MM', p(d.getMonth() + 1))
      .replace('dd', p(d.getDate())).replace('HH', p(d.getHours())).replace('mm', p(d.getMinutes())).replace('ss', p(d.getSeconds()));
  }

  /* ---------- قاعدة البيانات المحلية ---------- */
  const DB_NAME = 'khorda-local';
  let dbPromise = null;
  function db() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const r = indexedDB.open(DB_NAME, 1);
        r.onupgradeneeded = () => {
          const d = r.result;
          ['sheets', 'meta', 'files', 'backups'].forEach(n => { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n); });
        };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    }
    return dbPromise;
  }
  async function idb(store, mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction(store, mode);
      const s = t.objectStore(store);
      let result;
      const req = fn(s);
      if (req) req.onsuccess = () => { result = req.result; };
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }
  async function allWithPrefix(store, prefix) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const out = [];
      const range = IDBKeyRange.bound(prefix, prefix + '￿');
      const req = d.transaction(store).objectStore(store).openCursor(range);
      req.onsuccess = () => { const c = req.result; if (c) { out.push({ key: c.key, value: c.value }); c.continue(); } else resolve(out); };
      req.onerror = () => reject(req.error);
    });
  }

  /* ---------- بديل جدول Google Sheets ---------- */
  class Sheet {
    constructor(name, rows, engine) { this.n = name; this.rows = rows || []; this.e = engine; }
    touch() { this.e.dirty.add(this.n); }
    getName() { return this.n; }
    getLastRow() { let last = this.rows.length; while (last > 0 && this.rows[last - 1].every(v => v === '' || v === null || v === undefined)) last--; return last; }
    getLastColumn() { return this.rows.reduce((m, r) => Math.max(m, r.length), 0); }
    appendRow(r) { this.rows.length = this.getLastRow(); this.rows.push(r.slice()); this.touch(); }
    deleteRow(r) { this.rows.splice(r - 1, 1); this.touch(); }
    setFrozenRows() {}
    clearContents() { this.rows = []; this.touch(); }
    getDataRange() {
      const w = this.getLastColumn(), n = this.getLastRow();
      return { getValues: () => this.rows.slice(0, n).map(r => { const x = r.slice(); while (x.length < w) x.push(''); return x; }) };
    }
    getRange(r, c, nr = 1, nc = 1) {
      const s = this;
      return {
        setValues(v) { v.forEach((row, i) => { while (s.rows.length < r + i) s.rows.push([]); row.forEach((x, j) => { s.rows[r - 1 + i][c - 1 + j] = x; }); }); s.touch(); return this; },
        setFontWeight() { return this; },
        clearContent() { for (let i = 0; i < nr; i++) { const row = s.rows[r - 1 + i]; if (row) for (let j = 0; j < nc; j++) row[c - 1 + j] = ''; } s.touch(); return this; },
        getValues() { const o = []; for (let i = 0; i < nr; i++) { o.push([]); for (let j = 0; j < nc; j++) { const v = (s.rows[r - 1 + i] || [])[c - 1 + j]; o[i].push(v === undefined || v === null ? '' : v); } } return o; }
      };
    }
  }

  let CODE_TEXT = null;
  async function backendCode() {
    if (!CODE_TEXT) {
      const res = await fetch('Code.gs', { cache: 'no-cache' }).catch(() => fetch('Code.gs'));
      if (!res.ok) throw new Error('تعذر تحميل محرك النظام');
      CODE_TEXT = await res.text();
    }
    return CODE_TEXT;
  }

  /* ---------- المحرك ---------- */
  class LocalEngine {
    constructor(companyId, opts) {
      this.cid = companyId;
      this.opts = opts || {};
      this.sheets = {};
      this.order = [];
      this.props = {};
      this.dirty = new Set();
      this.propsDirty = false;
      this.pendingFiles = {};
      this.chain = Promise.resolve();
      this.ready = this.init();
    }

    async init() {
      const rows = await allWithPrefix('sheets', this.cid + ':');
      rows.forEach(({ key, value }) => {
        const name = key.slice(this.cid.length + 1);
        this.sheets[name] = new Sheet(name, value, this);
        this.order.push(this.sheets[name]);
      });
      this.props = (await idb('meta', 'readonly', s => s.get(this.cid + ':props'))) || {};
      await this.loadCode();
      return this;
    }

    async loadCode() {
      const code = await backendCode();
      const shims = this.shims();
      const names = Object.keys(shims);
      // eslint-disable-next-line no-new-func
      const factory = new Function(...names, code + '\n;return { doPost: doPost, exportAll: exportAll_, setup: setup_, reset: resetCache_, makeToken: makeToken_, SHEETS: SHEETS, PERIOD_SHEETS: PERIOD_SHEETS };');
      this.api = factory(...names.map(n => shims[n]));
    }

    /** يستبدل كل الجداول (يستخدمه محرك Firebase قبل كل عملية) */
    setSheets(map) {
      this.sheets = {}; this.order = [];
      Object.keys(map).forEach(n => { const s = new Sheet(n, map[n], this); this.sheets[n] = s; this.order.push(s); });
      this.dirty.clear();
      if (this.api) this.api.reset();
    }

    shims() {
      const self = this;
      const ss = {
        getSheetByName: n => self.sheets[n] || null,
        insertSheet: n => { const s = new Sheet(n, [], self); self.sheets[n] = s; self.order.push(s); self.dirty.add(n); return s; },
        getSheets: () => self.order.slice(),
        deleteSheet: () => {},
        getUrl: () => '',
        getId: () => self.cid
      };
      const blob = (data, mime, name) => ({
        data, mime, name,
        getBytes: () => toBytes(data),
        getDataAsString: () => typeof data === 'string' ? data : dec.decode(toBytes(data)),
        setName(n) { this.name = n; return this; },
        getName() { return this.name; }
      });
      const folder = {
        getId: () => 'LOCAL-FOLDER', getUrl: () => '', isTrashed: () => false,
        createFile(b) {
          const id = 'LOCAL-' + uuid();
          self.pendingFiles[id] = { name: b.name, mime: b.mime || 'image/jpeg', bytes: b.getBytes() };
          return { getId: () => id, getName: () => b.name, setSharing() {}, setTrashed() {} };
        },
        getFiles: () => ({ hasNext: () => false, next: () => null })
      };
      return {
        SpreadsheetApp: { getActiveSpreadsheet: () => ss, openById: () => ss, create: () => ss, getUi: () => ({ alert() {}, createMenu: () => ({ addItem() { return this; }, addToUi() {} }) }) },
        PropertiesService: { getScriptProperties: () => ({
          getProperty: k => (k in self.props ? self.props[k] : null),
          setProperty: (k, v) => { self.props[k] = String(v); self.propsDirty = true; },
          deleteProperty: k => { delete self.props[k]; self.propsDirty = true; }
        }) },
        LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
        ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ t, setMimeType() { return this; } }) },
        Logger: { log() {} },
        Session: { getScriptTimeZone: () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { return 'GMT'; } } },
        DriveApp: {
          createFolder: () => folder, getFolderById: () => folder, getRootFolder: () => folder,
          Access: { ANYONE_WITH_LINK: 1 }, Permission: { VIEW: 1 }
        },
        UrlFetchApp: { fetch: () => { throw new Error('غير متاح في النظام الأوفلاين'); } },
        ScriptApp: {
          getOAuthToken: () => '', getProjectTriggers: () => [], deleteTrigger() {},
          newTrigger: () => ({ timeBased() { return this; }, everyDays() { return this; }, atHour() { return this; }, create() { return {}; } })
        },
        Utilities: {
          DigestAlgorithm: { SHA_256: 'SHA_256' }, Charset: { UTF_8: 'UTF_8' },
          computeDigest: (alg, text) => signed(sha256(toBytes(text))),
          computeHmacSha256Signature: (value, key) => signed(hmac(value, key)),
          base64EncodeWebSafe: data => b64(toBytes(data)).replace(/\+/g, '-').replace(/\//g, '_'),
          base64DecodeWebSafe: s => signed(unb64(String(s).replace(/-/g, '+').replace(/_/g, '/'))),
          base64Decode: s => unb64(String(s)),
          newBlob: blob,
          getUuid: uuid,
          formatDate: formatDate
        }
      };
    }

    /** تنفيذ طلب بنفس صيغة الطلب للسيرفر الأونلاين، بالترتيب (واحد تلو الآخر) */
    request(body) {
      const run = async () => {
        await this.ready;
        let res;
        try {
          const out = this.api.doPost({ postData: { contents: JSON.stringify(body) } });
          res = JSON.parse(out.t);
        } catch (e) {
          res = { success: false, error: String(e && e.message || e) };
        }
        await this.persist();
        return res;
      };
      const p = this.chain.then(run, run);
      this.chain = p.catch(() => {});
      return p;
    }

    async persist() {
      const names = [...this.dirty];
      this.dirty.clear();
      const files = this.pendingFiles;
      this.pendingFiles = {};
      const writeProps = this.propsDirty;
      this.propsDirty = false;
      if (!names.length && !writeProps && !Object.keys(files).length) return;
      const d = await db();
      await new Promise((resolve, reject) => {
        const t = d.transaction(['sheets', 'meta', 'files'], 'readwrite');
        names.forEach(n => { if (this.sheets[n]) t.objectStore('sheets').put(this.sheets[n].rows, this.cid + ':' + n); });
        if (writeProps) t.objectStore('meta').put(this.props, this.cid + ':props');
        Object.keys(files).forEach(id => t.objectStore('files').put(files[id], id));
        t.oncomplete = resolve;
        t.onerror = () => reject(t.error);
      });
    }

    /** نسخة كاملة بصيغة ملف الاسترجاع (نفس صيغة الأونلاين) */
    async exportJSON() {
      await this.ready;
      return this.api.exportAll().backup;
    }
  }

  /* ---------- أدوات عامة للتطبيق ---------- */
  const engines = {};
  window.KhordaLocal = {
    LocalEngine, Sheet, idb, uuid,
    engine(cid) { return engines[cid] || (engines[cid] = new LocalEngine(cid)); },
    /** يضبطه محرك Firebase: جلب صورة غير موجودة على الجهاز */
    photoFallback: null,
    async photo(id) {
      let f = await idb('files', 'readonly', s => s.get(id));
      if (!f && this.photoFallback) { f = await this.photoFallback(id).catch(() => null); if (f) await idb('files', 'readwrite', s => s.put(f, id)); }
      if (!f) return '';
      return URL.createObjectURL(new Blob([f.bytes], { type: f.mime || 'image/jpeg' }));
    },
    async saveSnapshot(cid, json, keep) {
      const key = cid + ':' + new Date().toISOString();
      await idb('backups', 'readwrite', s => s.put(json, key));
      const all = await allWithPrefix('backups', cid + ':');
      const drop = all.map(x => x.key).sort().reverse().slice(Math.max(keep || 14, 1));
      if (drop.length) await idb('backups', 'readwrite', s => { drop.forEach(k => s.delete(k)); });
      return key;
    },
    async listSnapshots(cid) {
      const all = await allWithPrefix('backups', cid + ':');
      return all.map(x => ({ key: x.key, at: x.key.slice(cid.length + 1), size: x.value.length })).sort((a, b) => b.at.localeCompare(a.at));
    },
    async getSnapshot(key) { return idb('backups', 'readonly', s => s.get(key)); },
    /** حذف كل بيانات شركة أوفلاين من الجهاز */
    async wipe(cid) {
      delete engines[cid];
      const d = await db();
      for (const store of ['sheets', 'meta', 'backups']) {
        const keys = (await allWithPrefix(store, cid + ':')).map(x => x.key);
        await new Promise(resolve => { const t = d.transaction(store, 'readwrite'); keys.forEach(k => t.objectStore(store).delete(k)); t.oncomplete = resolve; t.onerror = resolve; });
      }
    },
    sha256Hex(text) { return Array.from(sha256(enc.encode(text)), b => b.toString(16).padStart(2, '0')).join(''); }
  };
})();
