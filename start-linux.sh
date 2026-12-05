#!/usr/bin/env bash
# ===== اجرای برنامه مدیریت پروژه روی لینوکس/اوبونتو =====
# نیازی به نصب چیزی غیر از Node.js نیست:  sudo apt install nodejs

cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  [خطا] Node.js نصب نیست."
  echo "  نصب روی اوبونتو:   sudo apt install nodejs"
  echo "  یا:                curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash - && sudo apt install -y nodejs"
  echo ""
  exit 1
fi

echo ""
echo "  در حال اجرا... با Ctrl+C متوقف می‌شود."
echo ""
node server.js
