#!/usr/bin/env node
/**
 * مدیریت پروژه تیمی — سرور محلی (بدون هیچ وابستگی خارجی؛ فقط Node.js)
 *
 * وظایف این سرور:
 *   ۱) سروکردن فایل‌های رابط کاربری از پوشه public/
 *   ۲) هم‌گام‌سازی زنده بین همه دستگاه‌های متصل با WebSocket روی مسیر /_ws
 *   ۳) ذخیره داده‌ها در فایل data.json (کنار همین فایل)
 *
 * اجرا:    node server.js [--port 8787] [--data مسیر-فایل-داده]
 * متغیرها: PORT , PM_DATA
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const dgram = require('dgram');

/* ---------------- کشف خودکار روی شبکه (UDP broadcast) ---------------- */

// این سرور هر ۲ ثانیه یک پکیج UDP broadcast می‌فرستد تا دستگاه‌های هم‌شبکه
// (نسخه دسکتاپ Electron و اپلیکیشن گوشی) بتوانند آن را خودکار پیدا کنند و
// نیازی به وارد کردن IP نداشته باشند.
// فرمت دقیقاً با پلاگرین کشف گوشی (@webnativellc/cordova-plugin-ionic-discover)
// سازگار است: prefix «ION_DP» + JSON با فیلد nspace=«devapp».

const DISCOVERY_PORT = 41234;
const DISCOVERY_PREFIX = 'ION_DP';
const DISCOVERY_NS = 'devapp';
const DISCOVERY_NAME = 'project-manager';

function ipToLong(ip) {
  const p = String(ip).split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
}
function longToIp(n) {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}
// محاسبه broadcast آدرس از netmask (همรูป «۲۵۵.۲۵۵.۲۵۵.۰» و هم «/۲۴»)
function broadcastFor(ip, netmask) {
  const ipLong = ipToLong(ip);
  if (ipLong == null) return null;
  let maskLong;
  if (typeof netmask === 'string' && netmask.startsWith('/')) {
    const bits = Number(netmask.slice(1));
    if (!Number.isInteger(bits) || bits < 0 || bits > 32) return null;
    maskLong = bits === 0 ? 0 : (((1 << bits) - 1) << (32 - bits)) >>> 0;
  } else {
    maskLong = ipToLong(netmask);
  }
  if (maskLong == null) return null;
  return longToIp((ipLong & maskLong) | (~maskLong & 0xffffffff));
}

let discoverySocket = null;
function startDiscovery() {
  try {
    const sock = dgram.createSocket('udp4');
    const send = () => {
      try {
        const nets = os.networkInterfaces();
        const seen = new Set();
        for (const list of Object.values(nets)) {
          for (const ni of list || []) {
            if (ni.family !== 'IPv4' || ni.internal) continue;
            const bcast = broadcastFor(ni.address, ni.netmask);
            if (!bcast || seen.has(bcast)) continue;
            seen.add(bcast);
            const msg = Buffer.from(
              DISCOVERY_PREFIX + JSON.stringify({
                t: Date.now(),
                id: 'pm-' + uid().slice(0, 8),
                nspace: DISCOVERY_NS,
                name: DISCOVERY_NAME,
                host: os.hostname(),
                ip: ni.address,
                port: PORT,
                path: '/',
                secure: false,
              })
            );
            sock.send(msg, 0, msg.length, DISCOVERY_PORT, bcast, () => {});
          }
        }
      } catch (_) { /* بی‌اهمیت */ }
    };
    sock.on('error', () => { try { sock.close(); } catch (_) { /* بی‌اهمیت */ } });
    sock.bind(() => {
      try { sock.setBroadcast(true); } catch (_) { /* برخی محیط‌ها اجازه نمی‌دهند */ }
      send();
      setInterval(send, 2000).unref();
      discoverySocket = sock;
    });
  } catch (_) { /* discovery مهم نیست؛ سرور بدون آن هم کار می‌کند */ }
}

/* ---------------- تنظیمات ---------------- */

// حالت SEA (Single Executable Application): وقتی کل سرور داخل یک فایل اجرایی تکی بسته شده
// (مثل project-manager.exe)، فایل‌های رابط کاربری از داخل خود فایل اجرایی خوانده می‌شوند
// و داده‌ها کنار همان فایل ذخیره می‌شود.
let SEA = null;
// PM_ROOT: وقتی سرور از داخل اپ دسکتاپ (Electron) اجرا می‌شود، مسیر ریشه
// (جایی که public/ در آن است) از این متغیر محیطی می‌آید.
let ROOT = process.env.PM_ROOT || __dirname;
try {
  const sea = require('node:sea');
  if (sea.isSea()) {
    SEA = sea;
    ROOT = path.dirname(process.execPath);
  }
} catch (_) { /* نسخه‌های قدیمی Node ماژول node:sea ندارند */ }

const PUBLIC_DIR = path.join(ROOT, 'public');

function argVal(name) {
  const i = process.argv.indexOf('--' + name);
  return i > -1 ? process.argv[i + 1] : undefined;
}

const PORT = Number(process.env.PORT || argVal('port') || 8787);

// مسیر ذخیره داده‌ها:
//   - اگر PM_DATA یا --data داده شد: همان مسیر
//   - در حالت SEA (تک‌فایل exe): کنار خود فایل اجرایی ( قابل نوشتن توسط کاربر است)
//   - در بقیه موارد (deb/AppImage/کد): پوشه داده‌های کاربر
//     (Linux: ~/.local/share/project-manager/data.json — /opt روت است و نوشتن در آن
//      برای کاربر عادی ممکن نیست، پس جابه‌جا می‌شود)
function defaultDataFile() {
  if (SEA) return path.join(ROOT, 'data.json');
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'project-manager', 'data.json');
  }
  const xdg = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(xdg, 'project-manager', 'data.json');
}
const DATA_FILE = path.resolve(process.env.PM_DATA || argVal('data') || defaultDataFile());

/* ---------------- ابزارها ---------------- */

const uid = () => crypto.randomBytes(8).toString('hex');
const nowISO = () => new Date().toISOString();
const asText = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

// تبدیل ارقام فارسی/عربی به لاتین (برای مبالغ)
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
function toLatinDigits(v) {
  return String(v)
    .replace(/[۰-۹]/g, (d) => FA_DIGITS.indexOf(d))
    .replace(/[٠-٩]/g, (d) => AR_DIGITS.indexOf(d));
}

function normPerson(s) {
  return asText(s, 60).trim().replace(/\s+/g, ' ').toLowerCase();
}
function idOf(v) {
  return typeof v === 'string' && /^[\w-]{1,32}$/.test(v) ? v : uid();
}
function idOrNull(v) {
  return typeof v === 'string' && /^[\w-]{1,32}$/.test(v) ? v : null;
}
function asAmount(v) {
  let n = Number(toLatinDigits(typeof v === 'string' ? v : String(v == null ? '' : v)).replace(/[^\d.-]/g, ''));
  if (!Number.isFinite(n) || n < 0) n = 0;
  return Math.min(n, 1e12);
}
function asBool(v) {
  return v === true;
}
function asDuties(v) {
  if (!Array.isArray(v)) return [];
  return v
    .slice(0, 50)
    .map((d) => ({ id: idOf(d && d.id), text: asText(d && d.text, 200).trim() }))
    .filter((d) => d.text);
}
function asItems(v, maxText) {
  if (!Array.isArray(v)) return [];
  return v
    .slice(0, 500)
    .map((it) => ({
      id: idOf(it && it.id),
      text: asText(it && it.text, maxText),
      done: asBool(it && it.done),
    }))
    .filter((it) => it.text);
}

/* ---------------- مدل داده ---------------- */

function defaultProject(name) {
  return {
    id: uid(),
    name: asText(name, 60).trim() || 'پروژه',
    project: { name: '', generalNote: '', detailNote: '' }, // تب ۱ و ۲
    members: [],   // تب ۳: {id, name, duties:[{id,text}]}
    expenses: [],  // تب ۴ و ۵: {id, title, amount, payerId, note}
    stages: [],    // تب ۶: {id, title, detail, done}
    customTabs: [],// تب‌های اضافه: {id, title, items:[{id,text,done}]}
    personal: {},  // تب ۷: نام‌شخص -> [{id, text, done}]  (فقط برای خود شخص فرستاده می‌شود)
  };
}

function defaultState() {
  const p = defaultProject('پروژه اصلی');
  return {
    rev: 1,
    updatedAt: nowISO(),
    activeProjectId: p.id,
    projects: [p],
  };
}

// 들له‌سازی یک پروژه: هر حوزه را به‌صورت مستقل تنیت می‌کند.
function sanitizeProject(raw, fallbackName) {
  const p = defaultProject(fallbackName || (raw && raw.name));
  if (!raw || typeof raw !== 'object') return p;
  if (raw.project && typeof raw.project === 'object') {
    p.project.name = asText(raw.project.name, 120);
    p.project.generalNote = asText(raw.project.generalNote, 5000);
    p.project.detailNote = asText(raw.project.detailNote, 20000);
  }
  if (Array.isArray(raw.members)) {
    p.members = raw.members.slice(0, 200).map((m) => ({
      id: idOf(m && m.id),
      name: asText(m && m.name, 60).trim() || 'عضو',
      duties: asDuties(m && m.duties),
    }));
  }
  if (Array.isArray(raw.expenses)) {
    p.expenses = raw.expenses.slice(0, 3000).map((e) => ({
      id: idOf(e && e.id),
      title: asText(e && e.title, 120) || 'بدون عنوان',
      amount: asAmount(e && e.amount),
      payerId: idOrNull(e && e.payerId),
      note: asText(e && e.note, 300),
    }));
  }
  if (Array.isArray(raw.stages)) {
    p.stages = raw.stages.slice(0, 500).map((s) => ({
      id: idOf(s && s.id),
      title: asText(s && s.title, 120) || 'مرحله',
      detail: asText(s && s.detail, 1000),
      done: asBool(s && s.done),
    }));
  }
  if (Array.isArray(raw.customTabs)) {
    p.customTabs = raw.customTabs.slice(0, 50).map((t) => ({
      id: idOf(t && t.id),
      title: asText(t && t.title, 60).trim() || 'برگه',
      items: asItems(t && t.items, 300),
    }));
  }
  if (raw.personal && typeof raw.personal === 'object') {
    for (const [k, v] of Object.entries(raw.personal)) {
      const key = normPerson(k);
      if (!key) continue;
      p.personal[key] = asItems(v, 300);
    }
  }
  return p;
}

function sanitizeState(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const d = defaultState();

  // ساختار جدید: projects آرایه‌ای از پروژه‌ها
  if (Array.isArray(raw.projects) && raw.projects.length) {
    d.projects = raw.projects.slice(0, 50).map((p) => sanitizeProject(p)).filter(Boolean);
    if (!d.projects.length) d.projects = [defaultProject('پروژه اصلی')];
    const active = idOrNull(raw.activeProjectId) || d.projects[0].id;
    d.activeProjectId = d.projects.some((p) => p.id === active) ? active : d.projects[0].id;
  } else if (raw.project || raw.members || raw.expenses || raw.stages || raw.customTabs || raw.personal) {
    // ساختار قدیمی (تک پروژه): داده‌های پهن را در یک پروژه جابه‌جا می‌کنیم
    const p = sanitizeProject({
      project: raw.project,
      members: raw.members,
      expenses: raw.expenses,
      stages: raw.stages,
      customTabs: raw.customTabs,
      personal: raw.personal,
    }, 'پروژه اصلی');
    d.projects = [p];
    d.activeProjectId = p.id;
  }
  d.rev = Math.max(1, Number(raw.rev) || 1);
  return d;
}

// ساختن پروژه‌ای که باید عملیات روی آن اعمال شود
function projectForAction(action) {
  const id = idOrNull(action && action.projectId) || state.activeProjectId;
  return state.projects.find((p) => p.id === id) || state.projects[0] || null;
}

/* ---------------- بارگذاری و ذخیره ---------------- */

let state = loadState();

function loadState() {
  // می‌گذاری داده‌های قدیمی: اگر فایل جدید exist نباشد و data.json قدیمی
  // کنار خود سرور (مسیر نسبی قبلی) باشد، آن را به مسیر جدید کپی می‌کنیم.
  try {
    if (!fs.existsSync(DATA_FILE)) {
      const legacy = path.join(ROOT, 'data.json');
      if (fs.existsSync(legacy) && legacy !== DATA_FILE) {
        fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
        fs.copyFileSync(legacy, DATA_FILE);
        console.log('→ داده‌های قدیمی از ' + legacy + ' به ' + DATA_FILE + ' جابه‌جا شد.');
      }
    }
  } catch (_) { /* بی‌اهمیت */ }
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const s = sanitizeState(JSON.parse(raw));
    if (s) return s;
  } catch (e) {
    if (e.code !== 'ENOENT') {
      try {
        fs.renameSync(DATA_FILE, DATA_FILE + '.corrupt-' + Date.now());
      } catch (_) { /* بی‌اهمیت */ }
      console.error('⚠️  فایل داده قابل خواندن نبود؛ از فایل خراب نسخه پشتیبان گرفته شد و از صفر شروع می‌کنیم.');
    }
  }
  return defaultState();
}

let saveTimer = null;
let saveDirty = false;
function scheduleSave() {
  saveDirty = true;
  if (saveTimer) return;
  saveTimer = setTimeout(flushSave, 400);
}
function flushSave() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  if (!saveDirty) return;
  saveDirty = false;
  const tmp = DATA_FILE + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
    fs.renameSync(tmp, DATA_FILE);
  } catch (e) {
    saveDirty = true;
    console.error('⚠️  ذخیره داده ناموفق بود:', e.message);
  }
}
function saveSyncBestEffort() {
  try {
    fs.writeFileSync(DATA_FILE + '.tmp', JSON.stringify(state, null, 2));
    fs.renameSync(DATA_FILE + '.tmp', DATA_FILE);
  } catch (_) { /* بی‌اهمیت */ }
}

process.on('SIGINT', () => { flushSave(); process.exit(0); });
process.on('SIGTERM', () => { flushSave(); process.exit(0); });
process.on('exit', () => { if (saveDirty || saveTimer) saveSyncBestEffort(); });
process.on('uncaughtException', (e) => console.error('خطای پیش‌بینی‌نشده:', e && e.message));
process.on('unhandledRejection', (e) => console.error('خطای promise:', e && (e.message || e)));

/* ---------------- اعمال عملیات‌ها (Mutation) ---------------- */

const OK = { ok: true };
const err = (message) => ({ ok: false, error: message });

function applyAction(person, action) {
  const r = applyActionInner(person, action);
  if (r.ok) {
    state.rev += 1;
    state.updatedAt = nowISO();
    scheduleSave();
  }
  return r;
}

function applyActionInner(person, action) {
  if (!action || typeof action.type !== 'string') return err('عملیات نامعتبر است');
  const key = normPerson(person || '');
  const t = action.type;

  /* --- مدیریت پروژه‌ها --- */
  if (t === 'addProject') {
    const name = asText(action.name, 60).trim() || 'پروژه جدید';
    const p = defaultProject(name);
    state.projects.push(p);
    state.activeProjectId = p.id;
    return OK;
  }
  if (t === 'deleteProject') {
    if (state.projects.length <= 1) return err('حداقل یک پروژه باید بماند');
    const id = idOrNull(action.projectId) || state.activeProjectId;
    const i = state.projects.findIndex((p) => p.id === id);
    if (i < 0) return err('پروژه پیدا نشد');
    state.projects.splice(i, 1);
    if (state.activeProjectId === id) state.activeProjectId = state.projects[0].id;
    return OK;
  }
  if (t === 'renameProject') {
    const id = idOrNull(action.projectId) || state.activeProjectId;
    const p = state.projects.find((x) => x.id === id);
    if (!p) return err('پروژه پیدا نشد');
    const name = asText(action.name, 60).trim();
    if (name) p.name = name;
    return OK;
  }
  if (t === 'switchProject') {
    const id = idOrNull(action.projectId) || state.activeProjectId;
    if (!state.projects.some((p) => p.id === id)) return err('پروژه پیدا نشد');
    state.activeProjectId = id;
    return OK;
  }

  // تمام عملیات‌های داده روی پروژه فعلی (یا پروژه‌ی مشخص در action) اعمال می‌شوند
  const proj = projectForAction(action);
  if (!proj) return err('پروژه پیدا نشد');

  switch (t) {
    /* --- تب ۱ و ۲ --- */
    case 'setProject': {
      if ('name' in action) proj.project.name = asText(action.name, 120);
      if ('generalNote' in action) proj.project.generalNote = asText(action.generalNote, 5000);
      if ('detailNote' in action) proj.project.detailNote = asText(action.detailNote, 20000);
      return OK;
    }

    /* --- تب ۳: اعضا --- */
    case 'addMember': {
      proj.members.push({
        id: uid(),
        name: asText(action.name, 60).trim() || 'عضو جدید',
        duties: asDuties(action.duties),
      });
      return OK;
    }
    case 'updateMember': {
      const m = proj.members.find((x) => x.id === action.id);
      if (!m) return err('عضو پیدا نشد');
      if ('name' in action) m.name = asText(action.name, 60).trim() || m.name;
      if ('duties' in action) m.duties = asDuties(action.duties);
      return OK;
    }
    case 'deleteMember': {
      const i = proj.members.findIndex((x) => x.id === action.id);
      if (i >= 0) {
        proj.members.splice(i, 1);
        for (const e of proj.expenses) if (e.payerId === action.id) e.payerId = null;
      }
      return OK;
    }

    /* --- تب ۴: هزینه‌ها --- */
    case 'addExpense': {
      const title = asText(action.title, 120).trim();
      if (!title) return err('عنوان خرید را بنویسید');
      proj.expenses.push({
        id: uid(),
        title,
        amount: asAmount(action.amount),
        payerId: idOrNull(action.payerId),
        note: asText(action.note, 300),
      });
      return OK;
    }
    case 'updateExpense': {
      const e = proj.expenses.find((x) => x.id === action.id);
      if (!e) return err('هزینه پیدا نشد');
      if ('title' in action && asText(action.title, 120).trim()) e.title = asText(action.title, 120).trim();
      if ('amount' in action) e.amount = asAmount(action.amount);
      if ('payerId' in action) e.payerId = idOrNull(action.payerId);
      if ('note' in action) e.note = asText(action.note, 300);
      return OK;
    }
    case 'deleteExpense': {
      const i = proj.expenses.findIndex((x) => x.id === action.id);
      if (i >= 0) proj.expenses.splice(i, 1);
      return OK;
    }

    /* --- تب ۶: مراحل --- */
    case 'addStage': {
      proj.stages.push({
        id: uid(),
        title: asText(action.title, 120).trim() || 'مرحله جدید',
        detail: asText(action.detail, 1000),
        done: false,
      });
      return OK;
    }
    case 'updateStage': {
      const s = proj.stages.find((x) => x.id === action.id);
      if (!s) return err('مرحله پیدا نشد');
      if ('title' in action && asText(action.title, 120).trim()) s.title = asText(action.title, 120).trim();
      if ('detail' in action) s.detail = asText(action.detail, 1000);
      return OK;
    }
    case 'toggleStage': {
      const s = proj.stages.find((x) => x.id === action.id);
      if (!s) return err('مرحله پیدا نشد');
      s.done = !s.done;
      return OK;
    }
    case 'deleteStage': {
      const i = proj.stages.findIndex((x) => x.id === action.id);
      if (i >= 0) proj.stages.splice(i, 1);
      return OK;
    }
    case 'moveStage': {
      const i = proj.stages.findIndex((x) => x.id === action.id);
      const j = i + (action.dir === -1 ? -1 : 1);
      if (i < 0 || j < 0 || j >= proj.stages.length) return OK;
      const [row] = proj.stages.splice(i, 1);
      proj.stages.splice(j, 0, row);
      return OK;
    }

    /* --- تب‌های اضافه --- */
    case 'addTab': {
      proj.customTabs.push({
        id: uid(),
        title: asText(action.title, 60).trim() || 'برگه جدید',
        items: [],
      });
      return OK;
    }
    case 'renameTab': {
      const tb = proj.customTabs.find((x) => x.id === action.id);
      if (!tb) return err('برگه پیدا نشد');
      const title = asText(action.title, 60).trim();
      if (title) tb.title = title;
      return OK;
    }
    case 'deleteTab': {
      const i = proj.customTabs.findIndex((x) => x.id === action.id);
      if (i >= 0) proj.customTabs.splice(i, 1);
      return OK;
    }
    case 'addItem': {
      const tb = proj.customTabs.find((x) => x.id === action.tabId);
      if (!tb) return err('برگه پیدا نشد');
      const text = asText(action.text, 300).trim();
      if (!text) return err('متن خالی است');
      tb.items.push({ id: uid(), text, done: false });
      return OK;
    }
    case 'updateItem': {
      const tb = proj.customTabs.find((x) => x.id === action.tabId);
      const it = tb && tb.items.find((x) => x.id === action.id);
      if (!it) return err('مورد پیدا نشد');
      const text = asText(action.text, 300).trim();
      if (text) it.text = text;
      return OK;
    }
    case 'toggleItem': {
      const tb = proj.customTabs.find((x) => x.id === action.tabId);
      const it = tb && tb.items.find((x) => x.id === action.id);
      if (!it) return err('مورد پیدا نشد');
      it.done = !it.done;
      return OK;
    }
    case 'deleteItem': {
      const tb = proj.customTabs.find((x) => x.id === action.tabId);
      if (!tb) return err('برگه پیدا نشد');
      const i = tb.items.findIndex((x) => x.id === action.id);
      if (i >= 0) tb.items.splice(i, 1);
      return OK;
    }

    /* --- تب ۷: شخصی (فقط برای خود شخص) --- */
    case 'addPersonal': {
      if (!key) return err('ابتدا نام خود را انتخاب کنید');
      const text = asText(action.text, 300).trim();
      if (!text) return err('متن خالی است');
      if (!Array.isArray(proj.personal[key])) proj.personal[key] = [];
      proj.personal[key].push({ id: uid(), text, done: false });
      return OK;
    }
    case 'updatePersonal': {
      if (!key) return err('ابتدا نام خود را انتخاب کنید');
      const list = proj.personal[key] || [];
      const it = list.find((x) => x.id === action.id);
      if (!it) return err('مورد پیدا نشد');
      const text = asText(action.text, 300).trim();
      if (text) it.text = text;
      return OK;
    }
    case 'togglePersonal': {
      if (!key) return err('ابتدا نام خود را انتخاب کنید');
      const list = proj.personal[key] || [];
      const it = list.find((x) => x.id === action.id);
      if (!it) return err('مورد پیدا نشد');
      it.done = !it.done;
      return OK;
    }
    case 'deletePersonal': {
      if (!key) return err('ابتدا نام خود را انتخاب کنید');
      const list = proj.personal[key] || [];
      const i = list.findIndex((x) => x.id === action.id);
      if (i >= 0) list.splice(i, 1);
      return OK;
    }

    /* --- بازیابی از پشتیبان --- */
    case 'importState': {
      const s = sanitizeState(action.state);
      if (!s) return err('ساختار داده نامعتبر است');
      s.rev = state.rev + 1;
      s.updatedAt = nowISO();
      state = s;
      return OK;
    }

    default:
      return err('عملیات ناشناخته: ' + t);
  }
}

/* ---------------- خروجی عمومی برای هر شخص ---------------- */

// داده «عمومی» برای همه ارسال می‌شود؛ داده «شخصی» فقط به صاحبش می‌رسد.
// این خروجی شامل لیست پروژه‌ها و داده‌های کامل پروژه فعال است.
function publicStateFor(person) {
  const key = normPerson(person || '');
  const proj = state.projects.find((p) => p.id === state.activeProjectId) || state.projects[0];
  const mine = key && Array.isArray(proj.personal[key]) ? proj.personal[key] : [];
  return {
    activeProjectId: state.activeProjectId,
    projects: state.projects.map((p) => ({ id: p.id, name: p.name })),
    project: proj.project,
    members: proj.members,
    expenses: proj.expenses,
    stages: proj.stages,
    customTabs: proj.customTabs,
    personal: mine.length ? { [key]: mine } : {},
  };
}

/* ---------------- WebSocket (پیاده‌سازی سبک، بدون کتابخانه) ---------------- */

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const WS_MAX_PAYLOAD = 2 * 1024 * 1024; // ۲ مگابایت
const wsClients = new Set();

function wsSend(client, opcode, payload) {
  if (!wsClients.has(client)) return;
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const len = data.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  try { client.socket.write(Buffer.concat([header, data])); } catch (_) { /* بی‌اهمیت */ }
}
function wsSendJson(client, obj) {
  wsSend(client, 0x1, JSON.stringify(obj));
}
function wsClose(client, code) {
  const b = Buffer.allocUnsafe(2);
  b.writeUInt16BE(code || 1000, 0);
  wsSend(client, 0x8, b);
  wsClients.delete(client);
  try { client.socket.end(); } catch (_) { /* بی‌اهمیت */ }
}

function handleUpgrade(req, socket) {
  const url = (req.url || '').split('?')[0];
  const wsKey = req.headers['sec-websocket-key'];
  const ok =
    url === '/_ws' &&
    (req.headers.upgrade || '').toLowerCase() === 'websocket' &&
    typeof wsKey === 'string' && wsKey.length > 0 &&
    req.headers['sec-websocket-version'] === '13';
  if (!ok) {
    socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  const accept = crypto.createHash('sha1').update(wsKey + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
  );
  socket.setNoDelay(true);

  const client = { socket, buf: Buffer.alloc(0), frags: null, fragOp: 0, alive: true, person: '' };
  wsClients.add(client);

  const cleanup = () => {
    if (!wsClients.delete(client)) return;
    try { socket.destroy(); } catch (_) { /* بی‌اهمیت */ }
    if (client.person) console.log('[-] ' + client.person + ' قطع شد');
    broadcastPresence();
  };

  socket.on('data', (chunk) => {
    client.buf = client.buf.length ? Buffer.concat([client.buf, chunk]) : chunk;
    try { drainFrames(client, cleanup); } catch (_) { cleanup(); }
  });
  socket.on('close', cleanup);
  socket.on('error', cleanup);
  socket.on('end', cleanup);
}

function drainFrames(client, cleanup) {
  for (;;) {
    const buf = client.buf;
    if (buf.length < 2) return;
    const b0 = buf[0];
    const b1 = buf[1];
    const fin = (b0 & 0x80) !== 0;
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let off = 2;
    if (len === 126) {
      if (buf.length < 4) return;
      len = buf.readUInt16BE(2);
      off = 4;
    } else if (len === 127) {
      if (buf.length < 10) return;
      const big = buf.readBigUInt64BE(2);
      if (big > BigInt(WS_MAX_PAYLOAD)) { wsClose(client, 1009); return; }
      len = Number(big);
      off = 10;
    }
    if (len > WS_MAX_PAYLOAD) { wsClose(client, 1009); return; }
    const maskOff = off;
    if (masked) off += 4;
    if (buf.length < off + len) return;
    const payload = Buffer.from(buf.subarray(off, off + len)); // کپی برای امنیت و unmask
    if (masked) {
      for (let i = 0; i < payload.length; i++) payload[i] ^= buf[maskOff + (i & 3)];
    }
    client.buf = buf.subarray(off + len);

    if (opcode === 0x8) { wsClose(client, 1000); return; }              // close
    if (opcode === 0x9) { client.alive = true; wsSend(client, 0xA, payload); continue; } // ping → pong
    if (opcode === 0xA) { client.alive = true; continue; }               // pong

    if (opcode === 0x1 || opcode === 0x2 || opcode === 0x0) {
      if (!masked) { wsClose(client, 1002); return; } // فریم کلاینت باید ماسک باشد
      if (opcode !== 0x0) {
        if (fin) {
          if (opcode === 0x1) deliverText(client, payload.toString('utf8'));
          continue;
        }
        client.frags = [payload];
        client.fragOp = opcode;
        continue;
      }
      if (!client.frags) continue; // ادامه بدون شروع
      client.frags.push(payload);
      if (fin) {
        const whole = Buffer.concat(client.frags);
        const op = client.fragOp;
        client.frags = null;
        client.fragOp = 0;
        if (op === 0x1) deliverText(client, whole.toString('utf8'));
      }
      continue;
    }
    wsClose(client, 1002); // opcode ناشناخته
    return;
  }
}

function deliverText(client, str) {
  let msg;
  try { msg = JSON.parse(str); } catch (_) { return; }
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'hello') {
    client.person = normPerson(asText(msg.person, 60));
    wsSendJson(client, { type: 'init', rev: state.rev, state: publicStateFor(client.person), online: onlineList() });
    broadcastPresence();
    if (client.person) console.log('[+] ' + client.person + ' وصل شد');
    return;
  }
  if (msg.type === 'action') {
    const r = applyAction(client.person, msg.action);
    if (r.ok) {
      broadcastState();
      wsSendJson(client, { type: 'ack', ok: true, rev: state.rev });
    } else {
      wsSendJson(client, { type: 'ack', ok: false, error: r.error });
    }
  }
}

function onlineList() {
  const seen = new Set();
  for (const c of wsClients) if (c.person) seen.add(c.person);
  return Array.from(seen);
}
function broadcastPresence() {
  const online = onlineList();
  for (const c of wsClients) wsSendJson(c, { type: 'presence', online });
}
function broadcastState() {
  for (const c of wsClients) {
    wsSendJson(c, { type: 'state', rev: state.rev, state: publicStateFor(c.person), online: onlineList() });
  }
}

// نگه‌داشتن اتصال‌های مرده را می‌بوسد (ping/pong)
setInterval(() => {
  for (const c of Array.from(wsClients)) {
    if (!c.alive) {
      wsClients.delete(c);
      try { c.socket.destroy(); } catch (_) { /* بی‌اهمیت */ }
      continue;
    }
    c.alive = false;
    wsSend(c, 0x9, Buffer.alloc(0));
  }
}, 25000).unref();

/* ---------------- HTTP ---------------- */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

function json(res, obj, code) {
  const buf = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code || 200, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': buf.length,
    'x-content-type-options': 'nosniff',
  });
  res.end(buf);
}

function readBody(req, cb, limit) {
  const chunks = [];
  let size = 0;
  req.on('data', (c) => {
    size += c.length;
    if (size > (limit || 8 * 1024 * 1024)) { req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => cb(Buffer.concat(chunks)));
  req.on('error', () => cb(Buffer.alloc(0)));
}

function serveStatic(req, res, pathname) {
  let p;
  try { p = decodeURIComponent(pathname); } catch (_) { p = '/'; }
  if (p === '/' || p === '') p = '/index.html';

  // حالت تک‌فایل اجرایی: فایل‌های UI از داخل خود exe خوانده می‌شوند
  if (SEA) {
    const key = p.replace(/^\/+/, '');
    if (!key || key.includes('..') || key.includes('\\')) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    let buf = null;
    try { buf = Buffer.from(SEA.getRawAsset(key)); } catch (_) { /* asset موجود نیست */ }
    if (!buf) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('404 — پیدا نشد');
      return;
    }
    const ext = path.extname(key).toLowerCase();
    const immutable = !(ext === '.html' || ext === '.webmanifest' || key === 'sw.js');
    res.writeHead(200, {
      'content-type': MIME[ext] || 'application/octet-stream',
      'x-content-type-options': 'nosniff',
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    if (req.method === 'HEAD') res.end();
    else res.end(buf);
    return;
  }

  const file = path.normalize(path.join(PUBLIC_DIR, p));
  if (!file.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  fs.readFile(file, (e, buf) => {
    if (e) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('404 — پیدا نشد');
      return;
    }
    const ext = path.extname(file).toLowerCase();
    const headers = {
      'content-type': MIME[ext] || 'application/octet-stream',
      'x-content-type-options': 'nosniff',
    };
    if (ext === '.html' || ext === '.webmanifest' || (ext === '.js' && p === '/sw.js')) {
      headers['cache-control'] = 'no-cache';
    } else if (p.startsWith('/fonts/') || p.startsWith('/icons/')) {
      headers['cache-control'] = 'public, max-age=31536000, immutable';
    } else {
      headers['cache-control'] = 'no-cache';
    }
    res.writeHead(200, headers);
    if (req.method === 'HEAD') res.end();
    else res.end(buf);
  });
}

function handleHttp(req, res) {
  const u = new URL(req.url, 'http://localhost');
  const p = u.pathname;

  if (p === '/api/health') {
    return json(res, { ok: true, rev: state.rev, online: onlineList().length });
  }
  if (p === '/api/state') {
    const person = u.searchParams.get('person') || '';
    const rev = Number(u.searchParams.get('rev') || 0);
    if (rev && rev === state.rev) return json(res, { unchanged: true, rev: state.rev });
    return json(res, { rev: state.rev, state: publicStateFor(person), online: onlineList() });
  }
  if (p === '/api/action' && req.method === 'POST') {
    return readBody(req, (buf) => {
      let body;
      try { body = JSON.parse(buf.toString('utf8') || '{}'); } catch (_) { body = null; }
      if (!body || typeof body !== 'object') return json(res, { ok: false, error: 'درخواست نامعتبر' }, 400);
      const person = normPerson(asText(body.person, 60));
      const r = applyAction(person, body.action);
      if (r.ok) {
        broadcastState();
        return json(res, { ok: true, rev: state.rev });
      }
      return json(res, { ok: false, error: r.error }, 400);
    });
  }
  if (req.method === 'GET' || req.method === 'HEAD') {
    return serveStatic(req, res, p);
  }
  res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('Method Not Allowed');
}

/* ---------------- شروع ---------------- */

function startServer(onError) {
  const server = http.createServer((req, res) => {
    try { handleHttp(req, res); } catch (e) {
      try { json(res, { error: 'خطای داخلی سرور' }, 500); } catch (_) { /* بی‌اهمیت */ }
    }
  });
  server.on('upgrade', handleUpgrade);
  server.on('error', (e) => {
    if (e && e.code === 'EADDRINUSE') {
      const msg = '❌ پورت ' + PORT + ' اشغال است. برنامه دیگری روی همین پورت اجراست.';
      if (onError) { onError(new Error(msg)); return; }
      console.error(msg);
      console.error('   می‌توانید پورت دیگر بدهید:  node server.js --port 9000');
      process.exit(1);
    }
    throw e;
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log('');
    console.log('✅ سرور «مدیریت پروژه» اجرا شد');
    startDiscovery();
    console.log('');
    console.log('   روی همین دستگاه:        http://localhost:' + PORT);
    const ips = [];
    const nets = os.networkInterfaces();
    for (const list of Object.values(nets)) {
      for (const ni of list || []) {
        if (ni.family === 'IPv4' && !ni.internal) ips.push(ni.address);
      }
    }
    for (const ip of ips) {
      console.log('   روی بقیه دستگاه‌ها:      http://' + ip + ':' + PORT);
    }
    if (!ips.length) console.log('   ⚠️ هیچ کارت شبکه‌ای پیدا نشد؛ بعد از اتصال به شبکه، برنامه را دوباره اجرا کنید.');
    console.log('');
    console.log('   همه دستگاه‌ها باید به همان شبکه / هات‌اسپات وصل باشند.');
    console.log('   این پنجره را باز نگه دارید (بستنش = خاموش‌شدن سرور).');
    console.log('   داده‌ها در فایل زیر ذخیره می‌شود:');
    console.log('   ' + DATA_FILE);
    console.log('');
  });

  // اگر IP بعد از اجرای سرور عوض شد (مثلا هات‌اسپات تازه وصل شده)، دوباره چاپ می‌کنیم
  setInterval(() => {
    const ips = [];
    const nets = os.networkInterfaces();
    for (const list of Object.values(nets)) {
      for (const ni of list || []) {
        if (ni.family === 'IPv4' && !ni.internal) ips.push(ni.address);
      }
    }
    console.log('[شبکه] آدرس‌های فعال: ' + (ips.length ? ips.map((ip) => 'http://' + ip + ':' + PORT).join('  |  ') : '—'));
  }, 60000).unref();

  return server;
}

// وقتی به‌صورت مستقل اجرا شد (node server.js) خودکار شروع می‌شود؛
// وقتی از داخل اپ دسکتاپ (Electron) require شد، فقط تابع startServer برمی‌گردد.
if (require.main === module) {
  startServer();
}

module.exports = { startServer };
