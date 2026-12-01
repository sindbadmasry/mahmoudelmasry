// يضبط مشروع الأندرويد بعد "npx cap add android": الصلاحيات، رقم الإصدار، الأيقونات وشاشة البداية
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), app = path.join(root, 'android', 'app');
const version = require(path.join(root, 'version.json')).version;
const build = parseInt(process.env.BUILD_NUMBER || '1', 10);

// 1) الصلاحيات: الكاميرا (مسح QR وتصوير العربية) والكتابة في Documents على أندرويد 9 وأقدم
const manifestPath = path.join(app, 'src/main/AndroidManifest.xml');
let manifest = fs.readFileSync(manifestPath, 'utf8');
const perms = [
  '<uses-permission android:name="android.permission.CAMERA" />',
  '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
  '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
  '<uses-feature android:name="android.hardware.camera" android:required="false" />'
];
perms.forEach(p => { if (!manifest.includes(p.split(' ')[1])) manifest = manifest.replace('</manifest>', '    ' + p + '\n</manifest>'); });
if (!manifest.includes('requestLegacyExternalStorage')) manifest = manifest.replace('<application', '<application\n        android:requestLegacyExternalStorage="true"');
fs.writeFileSync(manifestPath, manifest);

// 2) رقم الإصدار
const gradlePath = path.join(app, 'build.gradle');
let gradle = fs.readFileSync(gradlePath, 'utf8');
gradle = gradle.replace(/versionCode \d+/, 'versionCode ' + build).replace(/versionName "[^"]*"/, 'versionName "' + version + '"');
fs.writeFileSync(gradlePath, gradle);

// 3) الأيقونة: أيقونة دائرية لكل المقاسات (بدون الأيقونة المتكيفة حتى لا تُقص)
const res = path.join(app, 'src/main/res');
fs.rmSync(path.join(res, 'mipmap-anydpi-v26'), { recursive: true, force: true });
fs.readdirSync(res).filter(d => d.startsWith('mipmap-')).forEach(d => {
  ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png'].forEach(f => {
    const target = path.join(res, d, f);
    if (fs.existsSync(target)) fs.copyFileSync(path.join(root, 'icon-512.png'), target);
  });
});
// 4) شاشة البداية
fs.readdirSync(res).filter(d => d.startsWith('drawable')).forEach(d => {
  const target = path.join(res, d, 'splash.png');
  if (fs.existsSync(target)) fs.copyFileSync(path.join(root, 'tools/splash', d.includes('land') ? 'splash-land.png' : 'splash.png'), target);
});
console.log('android configured: version', version, 'build', build);
