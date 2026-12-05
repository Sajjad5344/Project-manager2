#!/usr/bin/env bash
# ===== اجرای برنامه مدیریت پروژه روی اندروید با Termux =====
# نصب Termux از F-Droid، بعد داخل Termux:
#   pkg install nodejs-lts
#   sh start-termux.sh

cd "$(dirname "$0")" || exit 1

# نگه‌داشتن روشن‌ماندن گوشی تا سرور قطع نشود (در صورت وجود Termux:API)
command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock 2>/dev/null

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  [خطا] Node.js در Termux نصب نیست."
  echo "  این دستور را اجرا کنید:   pkg install nodejs-lts"
  echo ""
  exit 1
fi

echo ""
echo "  در حال اجرا... این جلسه Termux را باز نگه دارید."
echo ""
node server.js
