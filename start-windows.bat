@echo off
chcp 65001 >nul
title Team Project Manager
rem ===== اجرای برنامه مدیریت پروژه روی ویندوز =====
rem نیازی به نصب چیزی غیر از Node.js نیست.

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   [خطا] Node.js روی این سیستم نصب نیست.
  echo.
  echo   ۱) به سایت https://nodejs.org بروید
  echo   ۲) نسخه LTS را دانلود و نصب کنید (فقط Next بزنید تا آخر)
  echo   ۳) بعد از نصب، این فایل را دوباره اجرا کنید
  echo.
  pause
  exit /b 1
)

cd /d "%~dp0"
echo.
echo   در حال اجرا... این پنجره را باز نگه دارید.
echo   آدرس برنامه بعد از اجرا اینجا نوشته می‌شود.
echo.
node server.js
echo.
echo   سرور متوقف شد.
pause
