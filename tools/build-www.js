// ينسخ ملفات التطبيق إلى مجلد www الذي يُغلّف داخل الـ APK
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(root, 'www');
const files = ['index.html', 'app.css', 'config.js', 'engine.js', 'firebase.js', 'backend.js', 'manifest.json', 'version.json', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'favicon.png'];
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
files.forEach(f => fs.copyFileSync(path.join(root, f), path.join(out, f)));
['vendor', 'js', 'css', 'screens', 'modals'].forEach(d => fs.cpSync(path.join(root, d), path.join(out, d), { recursive: true }));
console.log('www ready:', fs.readdirSync(out).join(', '));
