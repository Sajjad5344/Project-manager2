/* تست‌های سرور — بدون وابستگی خارجی
 * اجرا:  node tests/protocol.test.js
 * یک سرور موقت روی پورت ۸۷۹۹ بالا می‌آید و همه چیز تست می‌شود:
 * HTTP استاتیک، API، هندشیک WebSocket، فریم‌های ماسک‌شده، پیام تکه‌تکه،
 * ping/pong، هم‌گام‌سازی دو کلاینت، حریم خصوصی داده شخصی و فالبک پایشی.
 */
'use strict';

const net = require('net');
const crypto = require('crypto');
const path = require('path');
const { spawn } = require('child_process');
const assert = require('assert');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const PORT = 8799;
const BASE = `http://127.0.0.1:${PORT}`;

/* ---- کلاینت WebSocket دستی (فقط برای تست) ---- */

function encodeFrame(payload, opcode, fin) {
  const mask = crypto.randomBytes(4);
  const masked = Buffer.from(payload);
  for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i & 3];
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = (fin ? 0x80 : 0) | opcode;
    header[1] = 0x80 | len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = (fin ? 0x80 : 0) | opcode;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = (fin ? 0x80 : 0) | opcode;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, mask, masked]);
}

class WSClient {
  constructor(port) {
    this.port = port;
    this.queue = [];
    this.waiters = [];
    this.buf = Buffer.alloc(0);
    this.msgBuf = null;
    this.ponged = false;
    this.closed = false;
  }
  connect() {
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString('base64');
      this.sock = net.connect(this.port, '127.0.0.1');
      this.sock.on('error', (e) => { if (!this.handshook) reject(e); });
      let head = '';
      const onData = (d) => {
        if (this.handshook) return;
        head += d.toString('latin1');
        const idx = head.indexOf('\r\n\r\n');
        if (idx === -1) return;
        const first = head.split('\r\n')[0];
        const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
        if (!first.includes('101')) return reject(new Error('handshake failed: ' + first));
        if (!head.includes('Sec-WebSocket-Accept: ' + accept)) return reject(new Error('bad Sec-WebSocket-Accept'));
        this.handshook = true;
        const rest = Buffer.from(head.slice(idx + 4), 'latin1');
        head = '';
        this.sock.removeListener('data', onData);
        this.sock.on('data', (c) => this._onData(c));
        if (rest.length) this._onData(rest);
        resolve(this);
      };
      this.sock.on('data', onData);
      this.sock.write(
        `GET /_ws HTTP/1.1\r\nHost: 127.0.0.1:${this.port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
        `Sec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`
      );
      this.sock.on('close', () => { this.closed = true; this._drain(); });
    });
  }
  _onData(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    for (;;) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0], b1 = this.buf[1];
      const fin = (b0 & 0x80) !== 0, op = b0 & 0x0f;
      let len = b1 & 0x7f, off = 2;
      if (len === 126) {
        if (this.buf.length < 4) return;
        len = this.buf.readUInt16BE(2); off = 4;
      } else if (len === 127) {
        if (this.buf.length < 10) return;
        len = Number(this.buf.readBigUInt64BE(2)); off = 10;
      }
      if (this.buf.length < off + len) return;
      const payload = Buffer.from(this.buf.subarray(off, off + len));
      this.buf = this.buf.subarray(off + len);
      if (op === 0x8) { this.closed = true; try { this.sock.destroy(); } catch (_) {} this._drain(); return; }
      if (op === 0x9) { this.sock.write(encodeFrame(payload, 0xA, true)); continue; }
      if (op === 0xA) { this.ponged = true; this._drain(); continue; }
      if (op === 0x1 || op === 0x2 || op === 0x0) {
        if (!this.msgBuf) this.msgBuf = { text: op === 0x1, chunks: [] };
        this.msgBuf.chunks.push(payload);
        if (fin) {
          const whole = Buffer.concat(this.msgBuf.chunks).toString('utf8');
          const wasText = this.msgBuf.text;
          this.msgBuf = null;
          if (wasText) {
            try { this.queue.push(JSON.parse(whole)); } catch (_) { this.queue.push({ raw: whole }); }
            this._drain();
          }
        }
      }
    }
  }
  send(obj, opts) {
    const raw = typeof obj === 'string' ? obj : JSON.stringify(obj);
    const buf = Buffer.from(raw, 'utf8');
    if (opts && opts.fragments > 1) {
      const n = opts.fragments;
      const size = Math.ceil(buf.length / n);
      for (let i = 0; i < buf.length; i += size) {
        const part = Buffer.from(buf.subarray(i, Math.min(i + size, buf.length)));
        const fin = i + size >= buf.length;
        this.sock.write(encodeFrame(part, i === 0 ? 0x1 : 0x0, fin));
      }
    } else {
      this.sock.write(encodeFrame(buf, 0x1, true));
    }
  }
  ping() { this.sock.write(encodeFrame(Buffer.alloc(0), 0x9, true)); }
  wait(pred, desc, timeout) {
    desc = desc || 'message';
    timeout = timeout || 4000;
    return new Promise((resolve, reject) => {
      let timer;
      const cleanup = () => {
        clearTimeout(timer);
        const i = this.waiters.indexOf(check);
        if (i !== -1) this.waiters.splice(i, 1);
      };
      const check = () => {
        if (this.closed) { cleanup(); reject(new Error('socket closed while waiting: ' + desc)); return true; }
        const idx = this.queue.findIndex(pred);
        if (idx !== -1) { const m = this.queue.splice(idx, 1)[0]; cleanup(); resolve(m); return true; }
        return false;
      };
      timer = setTimeout(() => { cleanup(); reject(new Error('timeout waiting: ' + desc)); }, timeout);
      this.waiters.push(check);
      check();
    });
  }
  _drain() { for (const w of [...this.waiters]) w(); }
  close() { try { this.sock.destroy(); } catch (_) {} }
}

function rawGet(pathname) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(PORT, '127.0.0.1', () => {
      sock.write(`GET ${pathname} HTTP/1.1\r\nHost: test\r\nConnection: close\r\n\r\n`);
    });
    let data = '';
    sock.on('data', (d) => { data += d.toString('latin1'); });
    sock.on('error', reject);
    sock.on('close', () => resolve(data));
    setTimeout(() => resolve(data), 3000);
  });
}

async function waitFor(fn, desc, timeout) {
  const start = Date.now();
  timeout = timeout || 8000;
  for (;;) {
    let ok = false;
    try { ok = await fn(); } catch (_) {}
    if (ok) return;
    if (Date.now() - start > timeout) throw new Error('timeout: ' + desc);
    await new Promise((r) => setTimeout(r, 100));
  }
}

/* ---- تست‌ها ---- */

(async () => {
  const dataFile = '/tmp/pm-test-data.json';
  try { require('fs').unlinkSync(dataFile); } catch (_) {}

  const srv = spawn(process.execPath, ['server.js', '--port', String(PORT), '--data', dataFile], {
    cwd: path.join(__dirname, '..'),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  srv.stdout.on('data', () => {});
  srv.stderr.on('data', (d) => process.stderr.write('[server-err] ' + d));

  await waitFor(async () => (await fetch(BASE + '/api/health')).ok, 'server start');

  /* HTTP استاتیک */
  const home = await fetch(BASE + '/');
  assert.equal(home.status, 200);
  assert.ok((await home.text()).includes('مدیریت پروژه'), 'index html');
  const css = await fetch(BASE + '/styles.css');
  assert.equal(css.status, 200);
  assert.ok(css.headers.get('content-type').includes('text/css'));
  // درخواست خام برای تست traversal واقعی (fetch آدرس را نرمال می‌کند)
  // URL constructor و normalize هر دو مسیر را امن می‌کنند؛ مهم این است که ۲۰۰ و محتوای فایل برنگردد
  const raw = await rawGet('/../../etc/passwd');
  assert.ok(!raw.includes('200 OK'), 'path traversal blocked');
  assert.ok(raw.includes('403') || raw.includes('404'), 'path traversal rejected: ' + raw.split('\r\n')[0]);
  const raw2 = await rawGet('/%2e%2e/%2e%2e/etc/passwd');
  assert.ok(!raw2.includes('200 OK'), 'encoded traversal blocked');
  assert.equal((await fetch(BASE + '/fonts/Vazirmatn-var.woff2')).status, 200);

  /* API حالت */
  let j = await (await fetch(BASE + '/api/state')).json();
  assert.ok(j.rev >= 1, 'initial rev');
  assert.ok(j.state && j.state.project, 'state shape');

  /* هندشیک و پیام‌های WS */
  const A = new WSClient(PORT);
  await A.connect();
  A.send({ type: 'hello', person: 'علی' });
  const initA = await A.wait((m) => m.type === 'init', 'init A');
  assert.ok(initA.state, 'init A state');
  assert.equal(initA.rev, j.rev, 'init rev matches');

  const B = new WSClient(PORT);
  await B.connect();
  B.send({ type: 'hello', person: 'سارا' });
  await B.wait((m) => m.type === 'init', 'init B');
  const pres = await A.wait((m) => m.type === 'presence' && m.online.includes('سارا') && m.online.includes('علی'), 'presence');

  /* عملیات از طریق WS و پخش به همه */
  A.send({ type: 'action', person: 'علی', action: { type: 'addExpense', title: 'چسب و ابزار', amount: '۱۲۰۰۰۰', payerId: null } });
  const stA = await A.wait((m) => m.type === 'state' && (m.state.expenses || []).length === 1, 'state A after expense');
  const stB = await B.wait((m) => m.type === 'state' && (m.state.expenses || []).length === 1, 'state B after expense');
  assert.equal(stA.state.expenses[0].amount, 120000, 'persian digits normalized');
  assert.equal(stB.rev, stA.rev, 'same rev for all clients');

  /* حریم خصوصی تب شخصی */
  A.send({ type: 'action', person: 'علی', action: { type: 'addPersonal', text: 'کار شخصی علی' } });
  const stA2 = await A.wait((m) => m.type === 'state' && Object.keys(m.state.personal).includes('علی'), 'A sees own personal');
  const stB2 = await B.wait((m) => m.type === 'state' && m.rev === stA2.rev, 'B state same rev');
  assert.ok(!Object.keys(stB2.state.personal).includes('علی'), 'B must NOT see A personal');
  assert.ok(stB2.state.expenses.length === 1, 'B still sees public data');

  /* پیام تکه‌تکه (fragmented) با حجم بالا */
  const big = 'ت'.repeat(70000);
  B.send({ type: 'action', person: 'سارا', action: { type: 'setProject', detailNote: big } }, { fragments: 7 });
  const stBig = await B.wait((m) => m.type === 'state' && (m.state.project.detailNote || '').length === 20000, 'fragmented big message');
  await A.wait((m) => m.type === 'state' && (m.state.project.detailNote || '').length === 20000, 'A got big note');

  /* ping → pong */
  A.ping();
  await waitFor(() => A.ponged, 'pong received');

  /* عملیات از طریق HTTP (فالبک پایشی) */
  const r1 = await fetch(BASE + '/api/action', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ person: 'سارا', action: { type: 'addMember', name: 'رضا' } }),
  });
  const j1 = await r1.json();
  assert.ok(j1.ok, 'http action ok');
  await A.wait((m) => m.type === 'state' && (m.state.members || []).length === 1, 'WS broadcast after http action');

  const j2 = await (await fetch(BASE + '/api/state?person=' + encodeURIComponent('علی'))).json();
  assert.equal(j2.state.members[0].name, 'رضا');
  assert.ok(Object.keys(j2.state.personal).includes('علی'), 'personal via query');
  const jSame = await (await fetch(BASE + '/api/state?rev=' + j2.rev)).json();
  assert.ok(jSame.unchanged, 'unchanged response for same rev');

  /* خطای عملیات ناشناخته */
  const rBad = await fetch(BASE + '/api/action', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ person: 'سارا', action: { type: 'noSuchAction' } }),
  });
  assert.equal(rBad.status, 400, 'unknown action rejected');

  /* قطع اتصال → به‌روزرسانی presence */
  A.close();
  await B.wait((m) => m.type === 'presence' && !m.online.includes('علی'), 'presence after disconnect', 6000);

  /* ذخیره روی دیسک */
  await waitFor(async () => {
    try {
      const saved = JSON.parse(require('fs').readFileSync(dataFile, 'utf8'));
      return saved.projects && saved.projects[0].members && saved.projects[0].members.length === 1;
    } catch (_) { return false; }
  }, 'data persisted to disk');

  /* === مدیریت پروژه‌های متعدد === */
  //清空 B 的队列，避免匹配到之前的 stale 状态消息
  B.queue.length = 0;
  // اضافه کردن پروژه دوم (از B — A قبلاً قطع شده)
  B.send({ type: 'action', person: 'سارا', action: { type: 'addProject', name: 'پروژه دوم' } });
  const stP2 = await B.wait((m) => m.type === 'state' && (m.state.projects || []).length === 2, 'two projects');
  assert.equal(stP2.state.projects[1].name, 'پروژه دوم', 'second project name');
  assert.equal(stP2.state.activeProjectId, stP2.state.projects[1].id, 'new project is active');

  // داده‌های پروژه دوم خالی است
  assert.equal((stP2.state.members || []).length, 0, 'second project has no members');
  assert.equal((stP2.state.expenses || []).length, 0, 'second project has no expenses');

  // اضافه کردن هزینه به پروژه دوم
  B.send({ type: 'action', person: 'سارا', action: { type: 'addExpense', projectId: stP2.state.projects[1].id, title: 'خریج پروژه دو', amount: '۵۰۰۰۰' } });
  const stP2e = await B.wait((m) => m.type === 'state' && (m.state.expenses || []).length === 1, 'expense in project 2');
  assert.equal(stP2e.state.expenses[0].title, 'خریج پروژه دو', 'expense title');

  // برگشت به پروژه اول: هزینه‌ها از پروژه دوم ناپدید می‌شود، اعضا از پروژه اول باقی می‌ماند
  B.send({ type: 'action', person: 'سارا', action: { type: 'switchProject', projectId: stP2.state.projects[0].id } });
  const stP1 = await B.wait((m) => m.type === 'state' && m.state.activeProjectId === stP2.state.projects[0].id, 'switched to project 1');
  assert.equal((stP1.state.expenses || []).length, 1, 'project 1 expenses intact (1 from earlier)');
  assert.equal(stP1.state.expenses[0].title, 'چسب و ابزار', 'project 1 keeps its own expense');
  assert.equal((stP1.state.members || []).length, 1, 'project 1 members intact');

  // حذف پروژه دوم
  B.send({ type: 'action', person: 'سارا', action: { type: 'deleteProject', projectId: stP2.state.projects[1].id } });
  const stDel = await B.wait((m) => m.type === 'state' && (m.state.projects || []).length === 1, 'project deleted');
  assert.equal(stDel.state.activeProjectId, stP2.state.projects[0].id, 'active back to remaining');

  // حذف آخرین پروژه رد می‌شود
  B.send({ type: 'action', person: 'سارا', action: { type: 'deleteProject', projectId: stP2.state.projects[0].id } });
  const rDel = await B.wait((m) => m.type === 'ack' && m.ok === false, 'delete last project rejected');
  assert.ok(rDel, 'cannot delete last project');

  srv.kill();
  console.log('✅ همه تست‌ها پاس شد (' + pres.online.length + ' نفر آنلاین در تست)');
  process.exit(0);
})().catch((e) => {
  console.error('❌ تست شکست خورد:', e && e.message);
  process.exit(1);
});
