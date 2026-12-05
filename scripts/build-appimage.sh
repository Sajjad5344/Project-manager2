#!/usr/bin/env bash
# ===== ساخت AppImage برای لینوکس =====
# نیازمند دانلود appimagetool از گیت‌هاب (روی GitHub Actions بدون مشکل اجرا می‌شود)
# خروجی: dist/Project-Manager-<نسخه>-x86_64.AppImage
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(node -p "require('./package.json').version")
APPDIR_ROOT=$(mktemp -d)
APPDIR="$APPDIR_ROOT/Project-Manager.AppDir"
mkdir -p "$APPDIR/usr/bin" \
         "$APPDIR/usr/lib/project-manager" \
         "$APPDIR/usr/share/applications" \
         "$APPDIR/usr/share/icons/hicolor/512x512/apps"

# برنامه + باینری Node (AppImage خودکفا است و Node را همراه خودش می‌برد)
cp server.js package.json README.md "$APPDIR/usr/lib/project-manager/"
cp -r public "$APPDIR/usr/lib/project-manager/public"
cp "$(command -v node)" "$APPDIR/usr/bin/node"
chmod 755 "$APPDIR/usr/bin/node"

# AppRun — نقطه ورود AppImage
cat > "$APPDIR/AppRun" <<'EOF'
#!/bin/bash
HERE="$(dirname "$(readlink -f "$0")")"
# داده‌ها در پوشه کاربری ذخیره می‌شود (چون AppImage فقط-خواندنی است)
export PM_DATA="${PM_DATA:-${XDG_DATA_HOME:-$HOME/.local/share}/project-manager/data.json}"
mkdir -p "$(dirname "$PM_DATA")"
exec "$HERE/usr/bin/node" "$HERE/usr/lib/project-manager/server.js" "$@"
EOF
chmod 755 "$APPDIR/AppRun"

# میان‌بر دسکتاپ و آیکون
cat > "$APPDIR/usr/share/applications/project-manager.desktop" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=مدیریت پروژه
Name[en]=Project Manager
Comment=مدیریت پروژه تیمی با هم‌گام‌سازی روی شبکه داخلی
Exec=AppRun
Icon=project-manager
Terminal=true
Categories=Office;ProjectManagement;
EOF
cp "$APPDIR/usr/share/applications/project-manager.desktop" "$APPDIR/project-manager.desktop"
cp public/icons/icon-512.png "$APPDIR/usr/share/icons/hicolor/512x512/apps/project-manager.png"
ln -sf usr/share/icons/hicolor/512x512/apps/project-manager.png "$APPDIR/.DirIcon"

# دانلود appimagetool و ساخت AppImage
TOOL=/tmp/appimagetool-x86_64.AppImage
if [ ! -x "$TOOL" ]; then
  echo "→ دانلود appimagetool…"
  curl -fsSL -o "$TOOL" https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage
  chmod +x "$TOOL"
fi
mkdir -p dist
ARCH=x86_64 "$TOOL" --appimage-extract-and-run "$APPDIR" "dist/Project-Manager-$VERSION-x86_64.AppImage"
rm -rf "$APPDIR_ROOT"
echo "✅ ساخته شد: dist/Project-Manager-$VERSION-x86_64.AppImage"
