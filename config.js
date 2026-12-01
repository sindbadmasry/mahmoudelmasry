/**
 * إعدادات التطبيق
 * googleClientId: معرّف عميل الويب (Web client ID) من مشروع Google Cloud
 * يُستخدم لتسجيل دخول صاحب الشركة بحساب جوجل الخاص به وحفظ النسخ الاحتياطية على Drive الخاص به.
 * مثال: '1234567890-abc123.apps.googleusercontent.com'
 */
window.KHORDA_CONFIG = Object.assign({
  // مزامنة النسخ مع Google Drive (مخفية حالياً، والنسخ الاحتياطي على الجهاز فقط)
  enableDriveSync: false,
  googleClientId: ''
}, window.KHORDA_CONFIG || {});
