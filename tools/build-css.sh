#!/usr/bin/env bash
# يبني ملف app.css من كلاسات Tailwind المستخدمة في index.html (يُشغّل بعد أي تعديل في الواجهة)
set -e
cd "$(dirname "$0")/.."
npx --yes tailwindcss@3.4.17 -i tools/tailwind.css -o app.css --content "index.html,screens/*.html,modals/*.html,js/*.js" --minify
