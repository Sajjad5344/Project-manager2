#!/usr/bin/env bash
# ===== ساخت بسته‌های انتشار برای ویندوز، اوبونتو و اندروید (Termux) =====
# اجرا:   ./scripts/package.sh
# خروجی:  پوشه dist/
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(node -p "require('./package.json').version" 2>/dev/null || echo "1.0.0")
NAME="project-manager"
STAGE_ROOT=$(mktemp -d)
STAGE="$STAGE_ROOT/$NAME-v$VERSION"

mkdir -p "$STAGE"
cp -r server.js public package.json README.md \
      start-windows.bat start-linux.sh start-termux.sh tests "$STAGE"/
chmod +x "$STAGE"/start-linux.sh "$STAGE"/start-termux.sh

mkdir -p dist

echo "→ بسته اوبونتو (tar.gz)…"
tar -czf "dist/$NAME-v$VERSION-ubuntu.tar.gz" -C "$STAGE_ROOT" "$(basename "$STAGE")"

echo "→ بسته ویندوز (zip)…"
python3 - "dist/$NAME-v$VERSION-windows.zip" "$STAGE" <<'PY'
import os, sys, zipfile
out, stage = sys.argv[1], sys.argv[2]
top = os.path.basename(stage.rstrip('/'))
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for root, dirs, files in os.walk(stage):
        for f in sorted(files):
            p = os.path.join(root, f)
            z.write(p, os.path.join(top, os.path.relpath(p, stage)))
PY

echo "→ بسته اندروید / Termux (zip)…"
cp "dist/$NAME-v$VERSION-windows.zip" "dist/$NAME-v$VERSION-android-termux.zip"

rm -rf "$STAGE_ROOT"
echo ""
echo "✅ بسته‌ها ساخته شدند:"
ls -lh dist/
