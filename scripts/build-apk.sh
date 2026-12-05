#!/usr/bin/env bash
# ===== ساخت APK اندروید (پوسته WebView با Cordova) =====
# این اسکریپت روی GitHub Actions اجرا می‌شود (نیازمند Android SDK + JDK 17)
# خروجی: dist/project-manager-v<نسخه>-android.apk
set -euo pipefail
REPO_ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$REPO_ROOT"

# کل خروجی برای اشکال‌زدایی ذخیره می‌شود
exec > >(tee /tmp/apk-build.log) 2>&1

VERSION=$(node -p "require('./package.json').version")
WORK=$(mktemp -d)

echo "→ نصب Cordova CLI…"
npm install -g cordova@12 --no-fund --no-audit --silent

echo "→ ساخت پروژه Cordova…"
cordova telemetry off || true
cordova create "$WORK/app" app.projectmanager.team "مدیریت پروژه" --no-telemetry

# صفحه لانچر + پیکربندی + آیکون
rm -rf "$WORK/app/www"/*
cp apk/launcher/index.html "$WORK/app/www/index.html"
sed -i "s/version=\"[^\"]*\"/version=\"$VERSION\"/" apk/config.xml
cp apk/config.xml "$WORK/app/config.xml"
mkdir -p "$WORK/app/res"
cp public/icons/icon-512.png "$WORK/app/res/icon.png"

echo "→ افزودن پلتفرم اندروید (android@13 — سازگار با JDK 17)…"
cd "$WORK/app"
cordova platform add android@13 --no-telemetry

echo "→ افزودن پلاگین کشف خودکار سرور (UDP broadcast)…"
cordova plugin add "$REPO_ROOT/apk/plugin/cordova-plugin-ionic-discover" --no-telemetry

# اجازه ترافیک HTTP شبکه داخلی (Cleartext)
MANIFEST="platforms/android/app/src/main/AndroidManifest.xml"
if ! grep -q usesCleartextTraffic "$MANIFEST"; then
  sed -i 's|<application |<application android:usesCleartextTraffic="true" |' "$MANIFEST"
fi
grep -q usesCleartextTraffic "$MANIFEST"

echo "→ بررسی پیش‌نیازها…"
cordova requirements android || true

echo "→ بیلد APK (debug — قابل نصب روی هر گوشی)…"
cordova build android --no-telemetry

APK_SRC="platforms/android/app/build/outputs/apk/debug/app-debug.apk"
test -f "$APK_SRC"
APK_ABS="$PWD/$APK_SRC"

cd - >/dev/null
mkdir -p dist
cp "$APK_ABS" "dist/project-manager-v$VERSION-android.apk"

# اعتبارسنجی ساده
python3 - "$APK_ABS" <<'PY'
import sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
names = z.namelist()
assert any('classes.dex' in n for n in names), 'classes.dex missing'
assert any('AndroidManifest.xml' == n.split('/')[-1] for n in names), 'manifest missing'
icons = [n for n in names if 'mipmap' in n or 'res/' in n]
print('→ APK OK:', len(names), 'فایل؛ آیکون‌ها:', len(icons))
PY

rm -rf "$WORK"
echo "✅ ساخته شد: dist/project-manager-v$VERSION-android.apk"
