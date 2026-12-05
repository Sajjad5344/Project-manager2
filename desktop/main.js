'use strict';
/**
 * مدیریت پروژه تیمی — اپ دسکتاپ (Electron)
 *
 * راه‌کار اتصال (بدون IP دستی و بدون مرورگر):
 *   ۱) هنگام اجرا، چند ثانیه等着 می‌گذارد تا پخش‌های UDP سرورهای هم‌شبکه
 *      (همان فرمت ION_DP که اپ گوشی هم می‌فهمد) را بگیرد.
 *   ۲) اگر سرور یافت شد → این اپ «کلاینت» می‌شود و رابط کاربری را از آن
 *      سرور بارگذاری می‌کند (هم‌گام‌سازی زنده از طریق همان سرور).
 *   ۳) اگر هیچ سروری یافت نشد → این اپ خودش «سرور» می‌شود: سرور را درون
 *      خود اجرا می‌کند و رابط کاربری را از localhost بارگذاری می‌کند.
 *
 * داده‌ها روی همین دستگاه (در صورتی که این اپ سرور باشد) در پوشه
 * داده‌های کاربر ذخیره می‌شوند — قابل نوشتن توسط کاربر عادی.
 */

const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');
const dgram = require('dgram');
const http = require('http');

const DISCOVERY_PORT = 41234;
const DISCOVERY_PREFIX = 'ION_DP';
const DEFAULT_PORT = 8787;
const SCAN_MS = 2500; // مدت زمانی که برای یافتن سرور هم‌شبکه等着 می‌گذارد

let win = null;
let mode = 'idle'; // host | client
let serverStarted = false;

function repoRoot() {
  // در빌د: فایل‌های سرور در resources/ لكن در توسعه در ریشه repo
  return app.isPackaged ? process.resourcesPath : path.join(__dirname, '..');
}

/* ---------------- کشف سرورهای هم‌شبکه (UDP broadcast) ---------------- */

function scanForServers(timeoutMs) {
  return new Promise((resolve) => {
    const found = new Map(); // «ip:port» -> service
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try { sock.close(); } catch (_) { /* بی‌اهمیت */ }
      resolve(Array.from(found.values()));
    };
    let sock;
    try {
      sock = dgram.createSocket('udp4');
    } catch (_) {
      finish();
      return;
    }
    sock.on('error', () => finish());
    sock.on('message', (buf) => {
      const s = buf.toString();
      if (!s.startsWith(DISCOVERY_PREFIX)) return;
      try {
        const j = JSON.parse(s.slice(DISCOVERY_PREFIX.length));
        if (j.nspace !== 'devapp' || j.name !== 'project-manager' || !j.ip || !j.port) return;
        found.set(j.ip + ':' + j.port, j);
      } catch (_) { /* پکیج نامعتبر */ }
    });
    try {
      sock.bind(DISCOVERY_PORT, () => {
        try { sock.setBroadcast(true); } catch (_) { /* بی‌اهمیت */ }
      });
    } catch (_) {
      finish();
      return;
    }
    setTimeout(finish, timeoutMs);
  });
}

/* ---------------- راه‌اندازی سرور درون‌اپ ---------------- */

function startEmbeddedServer(onError) {
  const root = repoRoot();
  process.env.PM_ROOT = root;
  process.env.PORT = String(process.env.PORT || DEFAULT_PORT);
  process.env.PM_DATA = path.join(app.getPath('userData'), 'data.json');
  const { startServer } = require(path.join(root, 'server.js'));
  startServer(onError);
  serverStarted = true;
}

/* ---------------- پنجره ---------------- */

function createWindow(url) {
  win = new BrowserWindow({
    width: 1120,
    height: 780,
    minWidth: 860,
    minHeight: 600,
    title: 'مدیریت پروژه تیمی',
    autoHideMenuBar: true,
    icon: path.join(repoRoot(), 'public', 'icons', 'icon-512.png'),
    webPreferences: {
      contextIsolation: true,
    },
  });
  win.loadURL(url);
  win.on('closed', () => { win = null; });
}

/* ---------------- منطق اصلی ---------------- */

async function decideAndOpen() {
  // اگر قبلاً سرور این اپ راه‌اندازی شده (حالت host)، دوباره همان را باز می‌کنیم
  if (serverStarted) {
    mode = 'host';
    createWindow('http://127.0.0.1:' + (process.env.PORT || DEFAULT_PORT) + '/');
    return;
  }

  // ۱) دنبال سرور هم‌شبکه بگرد
  const servers = await scanForServers(SCAN_MS);
  if (servers.length) {
    const s = servers[0];
    mode = 'client';
    console.log('[اپ] سرور هم‌شبکه یافت شد: ' + s.ip + ':' + s.port + ' — در حالت کلاینت وصل می‌شوم');
    createWindow('http://' + s.ip + ':' + s.port + '/');
    return;
  }

  // ۲) هیچ سروری نبود → این اپ سرور می‌شود
  try {
    startEmbeddedServer((err) => {
      console.error('[اپ] ' + (err && err.message));
    });
    // کمی等着 بگذار تا پورت باز شود
    await new Promise((r) => setTimeout(r, 400));
    mode = 'host';
    console.log('[اپ] سرور درون اپ راه‌اندازی شد — در حالت سرور هستم');
    createWindow('http://127.0.0.1:' + (process.env.PORT || DEFAULT_PORT) + '/');
  } catch (e) {
    console.error('[اپ] راه‌اندازی سرور ناموفق بود:', e && e.message);
    app.quit();
  }
}

function buildMenu() {
  const template = [
    {
      label: 'پروژه',
      submenu: [
        {
          label: 'تجدید بررسی سرور / اتصال',
          click: () => { if (win) win.reload(); },
        },
        { type: 'separator' },
        { label: 'بازنویسی صفحه', click: () => { if (win) win.reload(); } },
        { label: 'خروج', click: () => app.quit() },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  buildMenu();
  decideAndOpen();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && mode) {
      // در صورتی که قبلاً تصمیم گرفته شده، دوباره همان را باز می‌کنیم
      setTimeout(() => { if (!win) decideAndOpen(); }, 100);
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
