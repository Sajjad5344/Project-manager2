#!/usr/bin/env bash
# ===== ساخت بسته deb برای اوبونتو/دبیان =====
# پیش‌نیاز: dpkg-deb (روی اوبونتو از قبل هست)
# خروجی:   dist/project-manager_<نسخه>_all.deb
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(node -p "require('./package.json').version")
STAGE_ROOT=$(mktemp -d)
PKG="$STAGE_ROOT/project-manager_$VERSION"
mkdir -p "$PKG/DEBIAN" \
         "$PKG/opt/project-manager" \
         "$PKG/usr/bin" \
         "$PKG/usr/share/applications" \
         "$PKG/usr/share/icons/hicolor/512x512/apps" \
         "$PKG/usr/share/doc/project-manager"

# فایل‌های برنامه
cp server.js package.json README.md "$PKG/opt/project-manager/"
cp -r public "$PKG/opt/project-manager/public"

# فرمان خط فرمانی
cat > "$PKG/usr/bin/project-manager" <<'EOF'
#!/bin/sh
# اجرای سرور «مدیریت پروژه»
exec node /opt/project-manager/server.js "$@"
EOF
chmod 755 "$PKG/usr/bin/project-manager"

# میان‌بر دسکتاپ
cat > "$PKG/usr/share/applications/project-manager.desktop" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=مدیریت پروژه
Name[en]=Project Manager
Comment=مدیریت پروژه تیمی با هم‌گام‌سازی روی شبکه داخلی
GenericName=مدیریت پروژه
Exec=/usr/bin/project-manager
Icon=project-manager
Terminal=true
Categories=Office;ProjectManagement;
Keywords=project;tasks;manager;
EOF

# آیکون
cp public/icons/icon-512.png "$PKG/usr/share/icons/hicolor/512x512/apps/project-manager.png"

# فایل کنترل بسته
cat > "$PKG/DEBIAN/control" <<EOF
Package: project-manager
Version: $VERSION
Section: utils
Priority: optional
Architecture: all
Depends: nodejs (>= 16)
Maintainer: Sajjad <Sajjad5344@users.noreply.github.com>
Homepage: https://github.com/Sajjad5344/Project-manager2
Description: مدیریت پروژه تیمی با هم‌گام‌سازی زنده روی شبکه داخلی
 برنامه‌ای برای نظم دادن به پروژه‌های گروهی؛ تب‌های پروژه، اعضا، هزینه‌ها،
 پرداخت هر نفر، مراحل و پنل شخصی + برگه‌های دلخواه. همه دستگاه‌های متصل به
 یک شبکه/هات‌اسپات اطلاعات را به‌صورت زنده به‌روز می‌بینند.
 .
 پس از نصب، فرمان «project-manager» را اجرا کنید و آدرس چاپ‌شده را روی
 بقیه دستگاه‌ها در مرورگر باز کنید.
EOF

mkdir -p dist
dpkg-deb --build --root-owner-group "$PKG" "dist/project-manager_${VERSION}_all.deb"
rm -rf "$STAGE_ROOT"
echo "✅ ساخته شد: dist/project-manager_${VERSION}_all.deb"
