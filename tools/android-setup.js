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
// 4b) توحيد إصدار androidx.browser لكل الوحدات (إضافة تسجيل الدخول تطلب 1.9.0 وأخرى 1.4.0)
const rootGradle = path.join(root, 'android', 'build.gradle');
let rg = fs.readFileSync(rootGradle, 'utf8');
if (!rg.includes("force 'androidx.browser:browser")) {
  rg += `
subprojects {
    configurations.configureEach {
        resolutionStrategy { force 'androidx.browser:browser:1.9.0' }
    }
}
`;
  fs.writeFileSync(rootGradle, rg);
}

// 5) الواجهة الرئيسية مع دعم تسجيل الدخول بجوجل (صلاحية Drive) عبر إضافة SocialLogin
const pkg = require(path.join(root, 'capacitor.config.json')).appId;
const mainDir = path.join(app, 'src/main/java', ...pkg.split('.'));
fs.mkdirSync(mainDir, { recursive: true });
fs.writeFileSync(path.join(mainDir, 'MainActivity.java'), `package ${pkg};

import android.content.Intent;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginHandle;
import ee.forgr.capacitor.social.login.GoogleProvider;
import ee.forgr.capacitor.social.login.ModifiedMainActivityForSocialLoginPlugin;
import ee.forgr.capacitor.social.login.SocialLoginPlugin;

public class MainActivity extends BridgeActivity implements ModifiedMainActivityForSocialLoginPlugin {
    @Override
    public void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode >= GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MIN && requestCode < GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MAX) {
            PluginHandle handle = getBridge().getPlugin("SocialLogin");
            if (handle == null) return;
            Plugin plugin = handle.getInstance();
            if (plugin instanceof SocialLoginPlugin) ((SocialLoginPlugin) plugin).handleGoogleLoginIntent(requestCode, data);
        }
    }

    @Override
    public void IHaveModifiedTheMainActivityForTheUseWithSocialLoginPlugin() {}
}
`);
console.log('android configured: version', version, 'build', build);
