/* مدیریت پروژه تیمی — رابط کاربری
 * هم‌گام‌سازی زنده با WebSocket؛ در صورت ناپایداری، فالبک خودکار به حالت پایشی (هر ۲ ثانیه).
 */
'use strict';

/* ================= ابزارهای پایه ================= */

const $ = (sel) => document.querySelector(sel);

function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'html') n.innerHTML = v;
      else if (k === 'value') n.value = String(v);
      else if (k === 'checked') n.checked = v === true;
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else if (v === true) n.setAttribute(k, '');
      else n.setAttribute(k, String(v));
    }
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return n;
}

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const normDigits = (v) =>
  String(v).replace(/[۰-۹]/g, (d) => FA_DIGITS.indexOf(d)).replace(/[٠-٩]/g, (d) => AR_DIGITS.indexOf(d));
const fmt = (n) => (Number(n) || 0).toLocaleString('fa-IR', { maximumFractionDigits: 2 });
const CURRENCY = 'تومان';
const normName = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const hueOf = (s) => {
  let h = 0;
  for (const ch of String(s || '?')) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
};
const avatar = (name, cls) => {
  const first = String(name || '؟').trim().charAt(0) || '؟';
  return el('span', { class: 'avatar ' + (cls || ''), style: `background:hsl(${hueOf(name)},62%,52%)`, text: first });
};

/* آیکون‌های SVG کوچک */
const ICONS = {
  board: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7.5h6M9 11.5h6M9 15.5h4"/>',
  note: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.3 3.4-5.2 6.5-5.2s5.7 1.9 6.5 5.2"/><circle cx="17.5" cy="9.5" r="2.5"/><path d="M16.2 15.3c2.6.4 4.5 1.9 5.3 4.2"/>',
  receipt: '<path d="M5 3h14v18l-2.4-1.6L14.2 21l-2.2-1.6L9.8 21l-2.4-1.6L5 21Z"/><path d="M9 8h6M9 12h6"/>',
  wallet: '<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18"/><circle cx="16.5" cy="14.5" r="1.2"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h12l-2.5 4L17 12H5"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  trash: '<path d="M4 7h16M10 4h4M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/>',
  pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  dots: '<path d="M12 5h.01M12 12h.01M12 19h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M12 11.5V16"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.4 9a2.6 2.6 0 1 1 3.7 2.4c-.8.4-1.1.9-1.1 1.8M12 17h.01"/>',
  download: '<path d="M12 3v11m0 0 4-4m-4 4-4-4"/><path d="M4 17v3h16v-3"/>',
  upload: '<path d="M12 14V3m0 0 4 4m-4-4-4 4"/><path d="M4 17v3h16v-3"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  alert: '<path d="M12 3 2 21h20Z"/><path d="M12 10v4M12 17.5h.01"/>',
  bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 1 3.5 10.9c-.7.5-1 1.3-1 2.1h-5c0-.8-.3-1.6-1-2.1A6 6 0 0 1 12 3Z"/>',
  logo: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7.5h6M9 11.5h6M9 15.5h4"/>',
};
const icon = (name) => {
  const wrap = el('span', { 'aria-hidden': 'true' });
  wrap.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
  return wrap;
};

/* ================= وضعیت و هم‌گام‌سازی ================= */

const S = {
  rev: 0,
  data: null,
  person: '',
  online: [],
  ws: null,
  mode: 'off', // live | poll | off
  wsAttempt: 0,
};
let curTab = '';
let curProjectId = ''; // پروژه‌ی فعلی که داده‌های S.data به آن تعلق دارد
const lock = new Set();          // برگه‌های در حال ویرایش (برای جلوگیری از بازسازی وسط تایپ)
const nodePend = new Map();      // node -> {t, action}
let pendingSwitch = null;        // بعد از افزودن برگه جدید، خودکار به آن برویم

const TAB_ORDER = ['project', 'details', 'members', 'expenses', 'payments', 'stages', 'personal'];
const FIXED = [
  { id: 'project', num: '۱', label: 'پروژه', icon: 'board' },
  { id: 'details', num: '۲', label: 'جزئیات', icon: 'note' },
  { id: 'members', num: '۳', label: 'اعضا', icon: 'users' },
  { id: 'expenses', num: '۴', label: 'هزینه‌ها', icon: 'receipt' },
  { id: 'payments', num: '۵', label: 'پرداخت‌ها', icon: 'wallet' },
  { id: 'stages', num: '۶', label: 'مراحل', icon: 'flag' },
  { id: 'personal', num: '۷', label: 'شخصی', icon: 'check' },
];

function customTabById(id) {
  return (S.data && S.data.customTabs || []).find((t) => t.id === id) || null;
}

/* --- ارسال عملیات --- */
function act(action) {
  if (!S.data) return;
  // پروژه‌ی فعلی را در هر عملیات درج می‌کنیم تا سرور بداند روی کدام پروژه يعمل کند
  if (action && !action.projectId && action.type !== 'addProject' && action.type !== 'deleteProject' && action.type !== 'switchProject') {
    action = { ...action, projectId: curProjectId };
  }
  const msg = { type: 'action', person: S.person, action };
  if (S.ws && S.ws.readyState === 1) {
    S.ws.send(JSON.stringify(msg));
  } else {
    fetch('/api/action', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(msg),
    })
      .then((r) => r.json())
      .then((j) => { if (j && j.ok === false) toast(j.error || 'خطا'); })
      .catch(() => {});
  }
}

/* --- تایپ با تاخیر (بدون ارسال برای هر حرف) --- */
function bindText(node, makeAction, delay) {
  node.setAttribute('data-lock', '1');
  node.addEventListener('focus', () => lock.add('tab:' + curTab));
  node.addEventListener('input', () => {
    const action = makeAction(node.value);
    const prev = nodePend.get(node);
    if (prev) clearTimeout(prev.t);
    const t = setTimeout(() => { nodePend.delete(node); act(action); }, delay == null ? 350 : delay);
    nodePend.set(node, { t, action });
  });
  node.addEventListener('blur', () => {
    const p = nodePend.get(node);
    if (p) { clearTimeout(p.t); nodePend.delete(node); act(p.action); }
    lock.delete('tab:' + curTab);
    scheduleRender();
  });
}

function flushAllPending() {
  for (const [node, p] of Array.from(nodePend)) {
    clearTimeout(p.t);
    nodePend.delete(node);
    if (S.ws && S.ws.readyState === 1) {
      S.ws.send(JSON.stringify({ type: 'action', person: S.person, action: p.action }));
    } else {
      act(p.action);
    }
  }
}
window.addEventListener('beforeunload', flushAllPending);

/* --- اتصال WebSocket + فالبک پایشی --- */
let pollTimer = null;

function connect() {
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  let ws;
  try { ws = new WebSocket(proto + location.host + '/_ws'); } catch (_) { startPolling(); return; }
  S.ws = ws;
  const kill = setTimeout(() => { if (ws.readyState !== 1) { try { ws.close(); } catch (_) {} } }, 5000);

  ws.onopen = () => {
    clearTimeout(kill);
    S.wsAttempt = 0;
    S.mode = 'live';
    stopPolling();
    ws.send(JSON.stringify({ type: 'hello', person: S.person }));
    renderHeader();
  };
  ws.onmessage = (e) => {
    try { handleMsg(JSON.parse(e.data)); } catch (_) {}
  };
  ws.onerror = () => { try { ws.close(); } catch (_) {} };
  ws.onclose = () => {
    if (S.ws === ws) S.ws = null;
    S.mode = 'off';
    renderHeader();
    startPolling();
    S.wsAttempt += 1;
    const delay = Math.min(1000 * Math.pow(2, S.wsAttempt), 15000);
    setTimeout(() => { if (!S.ws) connect(); }, delay);
  };
}

function startPolling() {
  if (pollTimer) return;
  pollOnce();
  pollTimer = setInterval(pollOnce, 2000);
}
function stopPolling() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}
async function pollOnce() {
  try {
    const q = '?rev=' + S.rev + '&person=' + encodeURIComponent(S.person || '');
    const r = await fetch('/api/state' + q);
    const j = await r.json();
    if (S.ws && S.ws.readyState === 1) return; // WS برگرده، پایش را رها کن
    S.mode = 'poll';
    if (!j.unchanged) handleMsg({ type: 'state', rev: j.rev, state: j.state, online: j.online });
    else if (j.online) { S.online = j.online; renderHeader(); }
    renderHeader();
  } catch (_) {
    S.mode = 'off';
    renderHeader();
  }
}

function handleMsg(m) {
  if (m.type === 'init' || m.type === 'state') {
    S.rev = m.rev || S.rev;
    S.data = m.state;
    if (m.online) S.online = m.online;
    // همگام‌سازی پروژه‌ی فعلی با سرور
    const projId = (S.data && S.data.activeProjectId) || '';
    if (projId && projId !== curProjectId) {
      curProjectId = projId;
      localStorage.setItem('pm.project', projId);
    }
    if (pendingSwitch) {
      const tabs = (S.data && S.data.customTabs) || [];
      if (tabs.length) curTab = tabs[tabs.length - 1].id;
      pendingSwitch = null;
      localStorage.setItem('pm.tab', curTab);
    }
    scheduleRender();
  } else if (m.type === 'presence') {
    S.online = m.online || [];
    renderHeader();
  } else if (m.type === 'ack' && m.ok === false) {
    toast(m.error || 'خطا در انجام عملیات');
  }
}

/* ================= رندر ================= */

let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; render(); });
}

function render() {
  if (!S.data) { renderOffline(); return; }
  renderHeader();
  renderTabs();
  renderActive();
}

function renderHeader() {
  const h = $('#header');
  const projectName = (S.data && S.data.project && S.data.project.name) || '';
  document.title = projectName || 'مدیریت پروژه';

  const st = S.mode === 'live' ? ['ok', 'متصل · زنده'] : S.mode === 'poll' ? ['', 'متصل · پایشی'] : ['bad', 'قطع — تلاش مجدد'];

  const avatars = S.online.map((name) => avatar(name));
  const meIn = S.person && S.online.includes(S.person);
  if (S.person && !meIn) avatars.unshift(avatar(S.person));

  h.replaceChildren(
    el('button', { class: 'brand', onclick: () => switchTab('project'), title: 'برو به برگه پروژه' },
      el('span', { class: 'brand-logo' }, icon('logo')),
      el('span', { class: 'grow' },
        el('div', { class: 'brand-title', text: projectName || 'مدیریت پروژه' }),
        el('div', { class: 'brand-sub', text: S.person ? 'پنل ' + S.person : 'بدون نام' }),
      )
    ),
    projectSwitcher(),
    el('div', { class: 'header-tools' },
      avatars.length ? el('div', { class: 'online-avatars', title: 'آنلاین: ' + S.online.join('، ') }, avatars) : null,
      el('span', { class: 'status-pill ' + st[0] }, el('span', { class: 'dot' }), st[1]),
      el('button', { class: 'icon-btn', 'aria-label': 'تنظیمات', onclick: (e) => { e.stopPropagation(); toggleMenu(); } }, icon('dots')),
    )
  );
}

/* --- تغییر پروژه (در نوار بالا) --- */
function projectSwitcher() {
  const projects = (S.data && S.data.projects) || [];
  if (!projects.length) return null;
  const wrap = el('div', { class: 'proj-switcher' });
  for (const p of projects) {
    const active = p.id === curProjectId;
    wrap.append(
      el('button', {
        class: 'proj-chip' + (active ? ' active' : ''),
        onclick: () => switchProject(p.id),
        title: active ? 'پروژه فعلی' : 'switch به این پروژه',
      }, icon('board'), p.name || 'پروژه')
    );
  }
  wrap.append(
    el('button', { class: 'proj-add', title: 'پروژه جدید', onclick: addProjectFlow }, icon('plus'))
  );
  return wrap;
}

function switchProject(id) {
  if (id === curProjectId) return;
  // فوری UI را با داده‌های فعلی يفعله نکنید؛ بعد از ack سرور، handleMsg داده‌های جدید را می‌آورد
  act({ type: 'switchProject', projectId: id });
}

function addProjectFlow() {
  showPrompt('پروژه جدید', { placeholder: 'اسم پروژه را بنویس…', okLabel: 'ایجاد', onOk: (v) => {
    const t = v.trim();
    if (!t) { toast('یک نام بنویس'); return; }
    pendingSwitch = null;
    act({ type: 'addProject', name: t });
  } });
}

function renameProjectFlow() {
  if (!S.data || !S.data.projects) return;
  const proj = S.data.projects.find((p) => p.id === curProjectId);
  if (!proj) return;
  showPrompt('تغییر نام پروژه', { value: proj.name, placeholder: 'نام جدید', onOk: (v) => {
    const t = v.trim();
    if (t) act({ type: 'renameProject', projectId: curProjectId, name: t });
  } });
}

function deleteProjectFlow() {
  if (!S.data || !S.data.projects) return;
  if (S.data.projects.length <= 1) { toast('حداقل یک پروژه باید بماند'); return; }
  const proj = S.data.projects.find((p) => p.id === curProjectId);
  if (!proj) return;
  showConfirm('پروژه «' + (proj.name || 'بدون نام') + '» و همه داده‌هایش حذف شود؟', () => {
    act({ type: 'deleteProject', projectId: curProjectId });
  });
}

function renderOffline() {
  $('#header').replaceChildren();
  renderTabs();
  $('#content').replaceChildren(
    el('div', { class: 'card offline-box' },
      el('div', { class: 'empty-icon' }, icon('alert')),
      el('div', { class: 'empty-title', text: 'اتصال به سرور برقرار نشد' }),
      el('div', { class: 'empty-hint', text: 'مطمئن شوید برنامه سرور روی دستگاه میزبان در حال اجراست و به همان شبکه وصل هستید.' }),
      el('button', { class: 'btn', style: 'margin-top:14px', onclick: () => location.reload() }, icon('plus'), 'تلاش دوباره'),
    )
  );
}

function renderTabs() {
  const nav = $('#tabs');
  const buttons = [];
  for (const f of FIXED) buttons.push(tabBtn(f.id, f.label, f.icon, f.num));
  for (const t of (S.data && S.data.customTabs) || []) buttons.push(tabBtn(t.id, t.title, 'note', null));
  buttons.push(
    el('button', { class: 'tab-btn tab-add', onclick: addTabFlow }, icon('plus'), 'برگه جدید')
  );
  nav.replaceChildren(...buttons);
  const active = nav.querySelector('.tab-btn.active');
  if (active && active.scrollIntoView) {
    try { active.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); } catch (_) {}
  }
}
function tabBtn(id, label, iconName, num) {
  return el('button', {
    class: 'tab-btn' + (curTab === id ? ' active' : ''),
    onclick: () => switchTab(id),
  }, num ? el('span', { class: 'num', text: num }) : null, icon(iconName), label);
}

function switchTab(id) {
  // اگر فیلدی در حال ویرایش است، اول ذخیره‌اش کن
  for (const [node, p] of Array.from(nodePend)) {
    clearTimeout(p.t);
    nodePend.delete(node);
    act(p.action);
  }
  lock.clear();
  curTab = id;
  localStorage.setItem('pm.tab', id);
  renderTabs();
  renderActive();
}

function renderActive() {
  if (!S.data) return;
  const box = $('#content');
  if (lock.has('tab:' + curTab)) return; // وسط تایپ؛ دست نزن
  box.replaceChildren();
  const custom = customTabById(curTab);
  if (custom) renderCustomTab(box, custom);
  else if (curTab === 'project') renderProject(box);
  else if (curTab === 'details') renderDetails(box);
  else if (curTab === 'members') renderMembers(box);
  else if (curTab === 'expenses') renderExpenses(box);
  else if (curTab === 'payments') renderPayments(box);
  else if (curTab === 'stages') renderStages(box);
  else if (curTab === 'personal') renderPersonal(box);
  else { curTab = 'project'; renderProject(box); }
}

function emptyState(iconName, title, hint) {
  return el('div', { class: 'empty' },
    el('div', { class: 'empty-icon' }, icon(iconName)),
    el('div', { class: 'empty-title', text: title }),
    el('div', { class: 'empty-hint', text: hint }),
  );
}
function cardTitle(iconName, text) {
  return el('div', { class: 'card-title' }, icon(iconName), text);
}
function hintText(text) {
  return el('div', { class: 'hint' }, icon('info'), el('span', { text }));
}

/* ---------- تب ۱: پروژه ---------- */
function renderProject(box) {
  const p = S.data.project;
  const nameInp = el('input', { class: 'big-title', value: p.name, placeholder: 'اسم پروژه را اینجا بنویس…' });
  bindText(nameInp, (v) => ({ type: 'setProject', name: v }), 400);

  const noteTa = el('textarea', { class: 'inp', rows: '6', placeholder: 'توضیح کلی پروژه: قرار است چه کار کنیم؟ هدف چیست؟ …' });
  noteTa.value = p.generalNote || '';
  bindText(noteTa, (v) => ({ type: 'setProject', generalNote: v }), 400);

  box.append(
    el('div', { class: 'card' },
      cardTitle('board', 'نام پروژه'),
      nameInp,
      hintText('این نام بالای صفحه و روی همه دستگاه‌ها دیده می‌شود.'),
    ),
    el('div', { class: 'card' },
      cardTitle('bulb', 'توضیح کلی پروژه'),
      noteTa,
      hintText('خودکار ذخیره می‌شود و برای همه اعضای متصل فوری به‌روز می‌شود.'),
    ),
  );

  // مدیریت پروژه‌ها
  const projects = (S.data && S.data.projects) || [];
  if (projects.length > 1) {
    const list = el('div', { class: 'proj-list' });
    for (const pr of projects) {
      const active = pr.id === curProjectId;
      list.append(
        el('div', { class: 'proj-row' + (active ? ' active' : '') },
          el('button', { class: 'proj-row-btn', onclick: () => switchProject(pr.id) },
            icon('board'),
            el('span', { class: 'grow', text: pr.name || 'پروژه' }),
            active ? el('span', { class: 'badge', text: 'فعلی' }) : null,
          ),
          el('button', { class: 'btn-x', title: 'تغییر نام', 'aria-label': 'تغییر نام', onclick: () => {
            // تغییر نام پروژه غیرفعال: فقط پروژه فعلی را می‌توان تغییر نام داد
            if (pr.id === curProjectId) renameProjectFlow();
          } }, icon('pencil')),
          !active ? el('button', { class: 'btn-x', title: 'حذف پروژه', 'aria-label': 'حذف پروژه', onclick: () => {
            if (projects.length <= 1) { toast('حداقل یک پروژه باید بماند'); return; }
            showConfirm('پروژه «' + (pr.name || 'بدون نام') + '» و همه داده‌هایش حذف شود؟', () => {
              act({ type: 'deleteProject', projectId: pr.id });
            });
          } }, icon('trash')) : null,
        )
      );
    }
    box.append(
      el('div', { class: 'card' },
        cardTitle('users', 'مدیریت پروژه‌ها'),
        list,
        el('button', { class: 'btn block', style: 'margin-top:10px', onclick: addProjectFlow }, icon('plus'), 'پروژه جدید'),
        hintText('می‌توانی چندین پروژه داشته باشی و با دکمه‌های بالا بین آن‌ها جابجا شوی. داده‌های هر پروژه جداگانه ذخیره می‌شود.'),
      ),
    );
  } else {
    box.append(
      el('div', { class: 'card' },
        cardTitle('users', 'مدیریت پروژه‌ها'),
        el('div', { class: 'row' },
          el('button', { class: 'btn', onclick: addProjectFlow }, icon('plus'), 'پروژه جدید'),
          el('button', { class: 'btn ghost', onclick: renameProjectFlow }, icon('pencil'), 'تغییر نام'),
        ),
        hintText('برای کار روی چندین پروژه همزمان، پروژه‌های بیشتری اضافه کن. از نوار بالا هم می‌توانی بین پروژه‌ها جابجا شوی.'),
      ),
    );
  }
}

/* ---------- تب ۲: جزئیات ---------- */
function renderDetails(box) {
  const p = S.data.project;
  const ta = el('textarea', { class: 'inp', rows: '14', placeholder: 'تعریف دقیق پروژه را اینجا بنویس…\n\nمثلا: مشخصات فنی، جزئیات قرارها، چیزهایی که باید بدانیم، …' });
  ta.value = p.detailNote || '';
  bindText(ta, (v) => ({ type: 'setProject', detailNote: v }), 400);
  box.append(
    el('div', { class: 'card' },
      cardTitle('note', 'تعریف دقیق پروژه'),
      ta,
      hintText('هر چه بنویسی خودکار ذخیره می‌شود؛ بقیه هم همین صفحه را می‌بینند.'),
    ),
  );
}

/* ---------- تب ۳: اعضا ---------- */
function renderMembers(box) {
  const members = S.data.members || [];
  const wrap = el('div', { class: 'stack' });

  if (!members.length) {
    wrap.append(emptyState('users', 'هنوز عضوی اضافه نشده', 'با دکمه پایین اولین عضو را اضافه کن؛ اسم و وظایف هر نفر اینجا ثبت می‌شود.'));
  }

  for (const m of members) {
    const chips = el('div', { class: 'chips' });
    for (const d of m.duties || []) {
      chips.append(
        el('span', { class: 'chip' },
          el('span', { text: d.text }),
          el('button', { class: 'chip-x', 'aria-label': 'حذف وظیفه', title: 'حذف', onclick: () => {
            act({ type: 'updateMember', id: m.id, duties: (m.duties || []).filter((x) => x.id !== d.id) });
          } }, icon('x')),
        )
      );
    }

    const dutyInp = el('input', { class: 'inp duty-inp', placeholder: 'افزودن وظیفه…', autocomplete: 'off' });
    const addDuty = () => {
      const t = dutyInp.value.trim();
      if (!t) return;
      dutyInp.value = '';
      act({ type: 'updateMember', id: m.id, duties: [...(m.duties || []), { id: uid(), text: t.slice(0, 200) }] });
    };
    dutyInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addDuty(); } });

    const nameInp = el('input', { class: 'inp member-name grow', value: m.name, placeholder: 'اسم عضو' });
    bindText(nameInp, (v) => ({ type: 'updateMember', id: m.id, name: v }));

    wrap.append(
      el('div', { class: 'card' },
        el('div', { class: 'member-head' },
          avatar(m.name, 'big'),
          nameInp,
          el('button', { class: 'btn-x', title: 'حذف عضو', 'aria-label': 'حذف عضو', onclick: () => {
            showConfirm('«' + m.name + '» از اعضا حذف شود؟', () => act({ type: 'deleteMember', id: m.id }));
          } }, icon('trash')),
        ),
        el('div', { class: 'muted small', style: 'margin-top:10px', text: 'وظایف:' }),
        chips,
        el('div', { class: 'duty-row' },
          dutyInp,
          el('button', { class: 'btn small soft', onclick: addDuty }, icon('plus'), 'افزودن'),
        ),
      )
    );
  }

  box.append(wrap, el('button', { class: 'btn block', onclick: () => act({ type: 'addMember', name: '' }) }, icon('plus'), 'افزودن عضو'));
}

/* ---------- تب ۴: هزینه‌ها ---------- */
function renderExpenses(box) {
  const expenses = S.data.expenses || [];
  const members = S.data.members || [];

  /* فرم افزودن */
  const titleInp = el('input', { class: 'inp grow', placeholder: 'نام خرید (مثلا: چسب، رنگ، بلیط…)' });
  const amountInp = el('input', { class: 'inp inp-num', style: 'flex:1 1 110px;min-width:110px', placeholder: 'مبلغ', inputmode: 'decimal', autocomplete: 'off' });
  const payerSel = el('select', { class: 'inp', style: 'flex:1 1 130px;min-width:130px' },
    el('option', { value: '', text: 'پرداخت‌کننده: —' }),
    members.map((m) => el('option', { value: m.id, text: m.name }))
  );
  const addBtn = el('button', { class: 'btn', onclick: submitExpense }, icon('plus'), 'افزودن');
  function submitExpense() {
    const title = titleInp.value.trim();
    const amount = Number(normDigits(amountInp.value).replace(/[^\d.-]/g, '')) || 0;
    if (!title) { toast('نام خرید را بنویس'); titleInp.focus(); return; }
    if (amount <= 0) { toast('مبلغ را درست وارد کن'); amountInp.focus(); return; }
    act({ type: 'addExpense', title, amount, payerId: payerSel.value || null, note: '' });
    titleInp.value = '';
    amountInp.value = '';
    titleInp.focus();
  }
  amountInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submitExpense(); } });
  titleInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submitExpense(); } });

  /* لیست */
  const listCard = el('div', { class: 'card' }, cardTitle('receipt', 'لیست هزینه‌ها'));
  if (!expenses.length) listCard.append(emptyState('receipt', 'هیچ هزینه‌ای ثبت نشده', 'اولین خرید را از فرم بالا اضافه کن؛ جمع کل و سهم هر نفر خودکار حساب می‌شود.'));
  for (const e of expenses) {
    const tInp = el('input', { class: 'inp expense-title', value: e.title });
    bindText(tInp, (v) => ({ type: 'updateExpense', id: e.id, title: v }));

    const aInp = el('input', { class: 'inp inp-num expense-amount', value: e.amount ? String(e.amount) : '', inputmode: 'decimal' });
    bindText(aInp, (v) => ({ type: 'updateExpense', id: e.id, amount: v }));

    const pSel = el('select', { class: 'inp expense-payer' },
      el('option', { value: '', text: '—' }),
      members.map((m) => el('option', { value: m.id, text: m.name }))
    );
    pSel.value = e.payerId || '';
    pSel.addEventListener('change', () => act({ type: 'updateExpense', id: e.id, payerId: pSel.value || null }));

    const nInp = el('input', { class: 'inp expense-note', value: e.note || '', placeholder: 'توضیح…' });
    bindText(nInp, (v) => ({ type: 'updateExpense', id: e.id, note: v }));

    listCard.append(
      el('div', { class: 'expense-row' },
        tInp, aInp, pSel, nInp,
        el('button', { class: 'btn-x', title: 'حذف', onclick: () => act({ type: 'deleteExpense', id: e.id }) }, icon('x')),
      )
    );
  }

  const total = expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  box.append(
    el('div', { class: 'card' },
      cardTitle('plus', 'افزودن هزینه'),
      el('div', { class: 'row' }, titleInp, amountInp, payerSel, addBtn),
      hintText('مبلغ را می‌توانی با ارقام فارسی یا انگلیسی بنویسی. پرداخت‌کننده را برای محاسبه سهم هر نفر انتخاب کن.'),
    ),
    listCard,
    el('div', { class: 'card total-card' },
      el('span', { class: 'muted', text: 'جمع کل هزینه‌ها' }),
      el('span', { class: 'amount-big', text: fmt(total) + ' ' + CURRENCY }),
    ),
  );
}

/* ---------- تب ۵: پرداخت هر نفر ---------- */
function renderPayments(box) {
  const expenses = S.data.expenses || [];
  const members = S.data.members || [];
  const total = expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);

  const per = new Map(); // key -> {name, total, count}
  for (const m of members) per.set(m.id, { name: m.name, total: 0, count: 0 });
  let unknown = { name: 'پرداخت‌کننده نامشخص', total: 0, count: 0 };
  for (const e of expenses) {
    const amt = Number(e.amount) || 0;
    const hit = e.payerId && per.has(e.payerId) ? per.get(e.payerId) : unknown;
    hit.total += amt;
    hit.count += 1;
  }

  const rows = Array.from(per.entries()).map(([id, v]) => ({ id, ...v }));
  rows.sort((a, b) => b.total - a.total);
  if (unknown.count > 0) rows.push({ id: null, ...unknown });

  const list = el('div', { class: 'card' }, cardTitle('wallet', 'سهم و پرداخت هر نفر'));
  if (!expenses.length) {
    list.append(emptyState('wallet', 'هنوز داده‌ای نیست', 'وقتی در برگه «هزینه‌ها» برای هر خرید پرداخت‌کننده را مشخص کنی، خرج هر نفر اینجا جمع می‌شود.'));
  }
  for (const r of rows) {
    const pct = total > 0 ? Math.round((r.total / total) * 100) : 0;
    list.append(
      el('div', { class: 'pay-row' },
        avatar(r.name),
        el('span', { class: 'pay-name', text: r.name }),
        el('div', { class: 'pay-bar' }, el('div', { style: `width:${pct}%` })),
        el('span', { class: 'pay-amount', text: fmt(r.total) + ' ' + CURRENCY }),
        el('span', { class: 'muted small', text: pct + '٪ · ' + fmt(r.count) + ' خرید' }),
      )
    );
  }

  box.append(
    el('div', { class: 'card total-card' },
      el('span', { class: 'muted', text: 'جمع کل' }),
      el('span', { class: 'amount-big', text: fmt(total) + ' ' + CURRENCY }),
    ),
    list,
  );
}

/* ---------- تب ۶: مراحل ---------- */
function renderStages(box) {
  const stages = S.data.stages || [];
  const done = stages.filter((s) => s.done).length;
  const pct = stages.length ? Math.round((done / stages.length) * 100) : 0;

  const listCard = el('div', { class: 'card' }, cardTitle('flag', 'مراحل پروژه'));
  if (!stages.length) listCard.append(emptyState('flag', 'هنوز مرحله‌ای تعریف نشده', 'پروژه را به مرحله‌های کوچک تقسیم کن و هر کدام را که شد، تیک بزن.'));

  stages.forEach((s, i) => {
    const cb = el('input', { type: 'checkbox', checked: s.done });
    cb.addEventListener('change', () => act({ type: 'toggleStage', id: s.id }));

    const tInp = el('input', { class: 'inp stage-title', value: s.title });
    bindText(tInp, (v) => ({ type: 'updateStage', id: s.id, title: v }));

    const dInp = el('input', { class: 'inp stage-detail', value: s.detail || '', placeholder: 'توضیح مرحله…' });
    bindText(dInp, (v) => ({ type: 'updateStage', id: s.id, detail: v }));

    listCard.append(
      el('div', { class: 'stage-row' + (s.done ? ' done' : '') },
        cb,
        el('span', { class: 'muted small', text: (i + 1) + '.' }),
        tInp,
        dInp,
        el('div', { class: 'stage-move' },
          el('button', { class: 'btn-x', title: 'بالا', onclick: () => act({ type: 'moveStage', id: s.id, dir: -1 }) }, icon('up')),
          el('button', { class: 'btn-x', title: 'پایین', onclick: () => act({ type: 'moveStage', id: s.id, dir: 1 }) }, icon('down')),
        ),
        el('button', { class: 'btn-x', title: 'حذف مرحله', onclick: () => act({ type: 'deleteStage', id: s.id }) }, icon('x')),
      )
    );
  });

  box.append(
    el('div', { class: 'card progress-wrap' },
      el('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:8px' },
        el('strong', { text: 'پیشرفت پروژه' }),
        el('span', { class: 'muted', text: fmt(done) + ' از ' + fmt(stages.length) + ' مرحله · ' + pct + '٪' }),
      ),
      el('div', { class: 'progress-track' }, el('div', { class: 'progress-fill', style: `width:${pct}%` })),
    ),
    listCard,
    el('button', { class: 'btn block', onclick: () => act({ type: 'addStage', title: '' }) }, icon('plus'), 'افزودن مرحله'),
  );
}

/* ---------- تب ۷: شخصی ---------- */
function renderPersonal(box) {
  const mine = (S.data.personal && S.data.personal[normName(S.person)]) || [];

  const addInp = el('input', { class: 'inp grow', placeholder: 'یک وظیفه برای خودت بنویس…', autocomplete: 'off' });
  const add = () => {
    const t = addInp.value.trim();
    if (!t) return;
    addInp.value = '';
    act({ type: 'addPersonal', text: t.slice(0, 300) });
  };
  addInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });

  const listCard = el('div', { class: 'card' }, cardTitle('check', 'وظایف من'));
  if (!mine.length) listCard.append(emptyState('check', 'لیستت خالی است', 'هر کاری که مال خودت است را اینجا بنویس و هر وقت انجام شد تیکش را بزن.'));
  for (const it of mine) {
    const cb = el('input', { type: 'checkbox', checked: it.done });
    cb.addEventListener('change', () => act({ type: 'togglePersonal', id: it.id }));
    const tInp = el('input', { class: 'inp todo-text', value: it.text });
    bindText(tInp, (v) => ({ type: 'updatePersonal', id: it.id, text: v }), 450);
    listCard.append(
      el('div', { class: 'todo-row' + (it.done ? ' done' : '') }, cb, tInp,
        el('button', { class: 'btn-x', title: 'حذف', onclick: () => act({ type: 'deletePersonal', id: it.id }) }, icon('x')),
      )
    );
  }

  box.append(
    el('div', { class: 'card' },
      el('div', { class: 'row' },
        icon('lock'),
        el('strong', { text: 'پنل شخصی' + (S.person ? ' — ' + S.person : '') }),
        el('span', { class: 'muted small', text: 'فقط برای خودت نمایش داده می‌شود' }),
      ),
    ),
    el('div', { class: 'card' },
      el('div', { class: 'row' }, addInp, el('button', { class: 'btn', onclick: add }, icon('plus'), 'افزودن')),
    ),
    listCard,
  );
}

/* ---------- تب‌های اضافه ---------- */
function renderCustomTab(box, tab) {
  const addInp = el('input', { class: 'inp grow', placeholder: 'افزودن مورد جدید…', autocomplete: 'off' });
  const add = () => {
    const t = addInp.value.trim();
    if (!t) return;
    addInp.value = '';
    act({ type: 'addItem', tabId: tab.id, text: t.slice(0, 300) });
  };
  addInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });

  const listCard = el('div', { class: 'card' }, cardTitle('note', 'موارد'));
  if (!tab.items.length) listCard.append(emptyState('note', 'خالی است', 'هر چیزی که مربوط به این برگه است را اضافه کن؛ مثل لیست خرید، یادداشت یا کارهای کوچک.'));
  for (const it of tab.items) {
    const cb = el('input', { type: 'checkbox', checked: it.done });
    cb.addEventListener('change', () => act({ type: 'toggleItem', tabId: tab.id, id: it.id }));
    const tInp = el('input', { class: 'inp todo-text', value: it.text });
    bindText(tInp, (v) => ({ type: 'updateItem', tabId: tab.id, id: it.id, text: v }), 450);
    listCard.append(
      el('div', { class: 'todo-row' + (it.done ? ' done' : '') }, cb, tInp,
        el('button', { class: 'btn-x', title: 'حذف', onclick: () => act({ type: 'deleteItem', tabId: tab.id, id: it.id }) }, icon('x')),
      )
    );
  }

  box.append(
    el('div', { class: 'card total-card' },
      el('strong', { text: tab.title }),
      el('div', { class: 'row' },
        el('button', { class: 'btn small soft', onclick: renameTabFlow }, icon('pencil'), 'تغییر نام'),
        el('button', { class: 'btn small danger-ghost', onclick: () => {
          showConfirm('برگه «' + tab.title + '» و همه مواردش حذف شود؟', () => {
            act({ type: 'deleteTab', id: tab.id });
            switchTab('project');
          });
        } }, icon('trash'), 'حذف برگه'),
      ),
    ),
    el('div', { class: 'card' }, el('div', { class: 'row' }, addInp, el('button', { class: 'btn', onclick: add }, icon('plus'), 'افزودن'))),
    listCard,
  );

  function renameTabFlow() {
    showPrompt('تغییر نام برگه', { value: tab.title, placeholder: 'نام جدید', onOk: (v) => {
      const t = v.trim();
      if (t) act({ type: 'renameTab', id: tab.id, title: t });
    } });
  }
}

function addTabFlow() {
  showPrompt('برگه جدید', { placeholder: 'مثلا: لیست خرید، جلسات، ایده‌ها…', okLabel: 'افزودن', onOk: (v) => {
    const t = v.trim();
    if (!t) { toast('یک نام بنویس'); return; }
    pendingSwitch = true;
    act({ type: 'addTab', title: t });
  } });
}

/* ================= مودال، منو، توست ================= */

const modalRoot = () => $('#modal-root');

function showModal(node, opts) {
  const overlay = el('div', { class: 'overlay', onclick: (e) => { if ((opts == null || opts.dismissable !== false) && e.target.classList.contains('overlay')) closeModal(); } },
    el('div', { class: 'modal' }, node));
  modalRoot().replaceChildren(overlay);
  return overlay;
}
function closeModal() { modalRoot().replaceChildren(); }

function showPrompt(title, opts) {
  const input = el('input', { class: 'inp', placeholder: (opts && opts.placeholder) || '', value: (opts && opts.value) || '' });
  const okBtn = el('button', { class: 'btn', onclick: submit }, (opts && opts.okLabel) || 'تایید');
  function submit() {
    const v = input.value;
    if (!v.trim()) { input.focus(); return; }
    closeModal();
    if (opts && opts.onOk) opts.onOk(v);
  }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
  showModal(el('div', {},
    el('h3', { text: title }),
    input,
    el('div', { class: 'modal-actions' },
      el('button', { class: 'btn ghost', onclick: closeModal }, 'انصراف'),
      okBtn,
    )
  ));
  setTimeout(() => input.focus(), 60);
}

function showConfirm(msg, onYes) {
  showModal(el('div', {},
    el('h3', { text: 'مطمئنی؟' }),
    el('p', { class: 'muted', text: msg }),
    el('div', { class: 'modal-actions' },
      el('button', { class: 'btn ghost', onclick: closeModal }, 'انصراف'),
      el('button', { class: 'btn', style: 'background:var(--bad)', onclick: () => { closeModal(); onYes(); } }, 'بله، انجام بده'),
    )
  ));
}

function toast(msg) {
  const root = $('#toast-root');
  const t = el('div', { class: 'toast', text: msg });
  root.replaceChildren(t);
  setTimeout(() => { if (t.parentNode) t.remove(); }, 2600);
}

let menuOpen = false;
function toggleMenu() {
  if (menuOpen) { closeMenu(); return; }
  menuOpen = true;
  const theme = document.documentElement.dataset.theme;
  const menu = el('div', { class: 'menu', onclick: (e) => e.stopPropagation() },
    menuItem('user', 'تغییر نام من', () => { closeMenu(); showGate(true); }),
    menuItem('board', 'پروژه جدید', () => { closeMenu(); addProjectFlow(); }),
    menuItem('help', 'راهنما', () => { closeMenu(); showHelp(); }),
    menuItem('download', 'پشتیبان‌گیری از داده‌ها', () => { closeMenu(); backupData(); }),
    menuItem('upload', 'بازیابی از پشتیبان', () => { closeMenu(); restoreData(); }),
    menuItem(theme === 'dark' ? 'sun' : 'moon', theme === 'dark' ? 'حالت روز' : 'حالت شب', () => {
      closeMenu();
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      localStorage.setItem('pm.theme', next);
    }),
    menuItem('info', 'درباره', () => { closeMenu(); showAbout(); }),
  );
  document.body.append(menu);
  setTimeout(() => document.addEventListener('click', closeMenu, { once: true }), 0);
}
function closeMenu() {
  menuOpen = false;
  const m = document.querySelector('.menu');
  if (m) m.remove();
}
function menuItem(iconName, label, fn) {
  return el('button', { onclick: fn }, icon(iconName), label);
}

function showHelp() {
  showModal(el('div', {},
    el('h3', {}, icon('help'), ' راهنمای سریع'),
    el('div', { class: 'stack' },
      el('div', {}, '• هر تغییری که می‌دهی، فوری برای همه دستگاه‌های متصل به همان شبکه اعمال می‌شود.'),
      el('div', {}, '• برگه «شخصی» فقط روی پنل خودت دیده می‌شود؛ بقیه آن را نمی‌بینند.'),
      el('div', {}, '• در برگه «هزینه‌ها» پرداخت‌کننده هر خرید را انتخاب کن تا در برگه «پرداخت‌ها» سهم هر نفر حساب شود.'),
      el('div', {}, '• با دکمه «پروژه جدید» (نوار بالا یا منو) می‌توانی چندین پروژه بسازی و بین آن‌ها جابجا شوی؛ داده‌های هر پروژه جداگانه ذخیره می‌شود.'),
      el('div', {}, '• با آخرین دکمه نوار برگه‌ها (+ برگه جدید) می‌توانی هر تعداد برگه دلخواه بسازی.'),
      el('div', {}, '• برای تایپ، نیازی به دکمه ذخیره نیست؛ چند لحظه بعد از تایپ، خودکار ذخیره می‌شود.'),
    ),
    el('div', { class: 'modal-actions' }, el('button', { class: 'btn', onclick: closeModal }, 'فهمیدم')),
  ));
}

function showAbout() {
  showModal(el('div', {},
    el('h3', {}, icon('info'), ' درباره'),
    el('div', { class: 'about-line' }, el('span', { class: 'muted', text: 'نام' }), el('span', { text: 'مدیریت پروژه تیمی' })),
    el('div', { class: 'about-line' }, el('span', { class: 'muted', text: 'نسخه' }), el('span', { text: '۱.۰.۰' })),
    el('div', { class: 'about-line' }, el('span', { class: 'muted', text: 'هم‌گام‌سازی' }), el('span', { text: 'شبکه داخلی (بدون اینترنت)' })),
    el('div', { class: 'about-line' }, el('span', { class: 'muted', text: 'ذخیره‌سازی' }), el('span', { text: 'روی دستگاه میزبان (data.json)' })),
    el('div', { class: 'modal-actions' }, el('button', { class: 'btn', onclick: closeModal }, 'بستن')),
  ));
}

function backupData() {
  if (!S.data) { toast('داده‌ای برای پشتیبان‌گیری نیست'); return; }
  const payload = { exportedAt: new Date().toISOString(), by: S.person || 'ناشناس', state: S.data };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: 'project-backup-' + new Date().toISOString().slice(0, 10) + '.json' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('فایل پشتیبان دانلود شد');
}

function restoreData() {
  const inp = el('input', { type: 'file', accept: '.json,application/json', style: 'display:none' });
  inp.addEventListener('change', () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    f.text().then((txt) => {
      let j;
      try { j = JSON.parse(txt); } catch (_) { toast('فایل نامعتبر است'); return; }
      const st = j && j.state ? j.state : j;
      showConfirm('داده‌های فعلی با فایل پشتیبان جایگزین شود؟', () => {
        act({ type: 'importState', state: st });
        toast('بازیابی انجام شد');
      });
    });
  });
  document.body.append(inp);
  inp.click();
  inp.remove();
}

/* ================= ورود (انتخاب نام) ================= */

function showGate(allowCancel) {
  const suggestions = [];
  const seen = new Set();
  for (const m of (S.data && S.data.members) || []) {
    const nm = String(m.name || '').trim();
    if (nm && !seen.has(normName(nm))) { seen.add(normName(nm)); suggestions.push(nm); }
  }
  const input = el('input', { class: 'inp', placeholder: 'اسم تو چیست؟', value: allowCancel ? S.person : '' });
  const chipsRow = el('div', { class: 'chips', style: 'justify-content:center;margin-top:10px' });
  for (const nm of suggestions.slice(0, 12)) {
    chipsRow.append(el('button', { class: 'chip', style: 'cursor:pointer;border:0;font:inherit', onclick: () => { input.value = nm; submit(); } }, nm));
  }
  function submit() {
    const name = input.value.trim().slice(0, 60);
    if (!name) { input.focus(); return; }
    S.person = name;
    localStorage.setItem('pm.person', name);
    closeModal();
    renderHeader();
    if (S.ws && S.ws.readyState === 1) {
      S.ws.send(JSON.stringify({ type: 'hello', person: S.person }));
    }
    pollOnce();
    toast('سلام ' + name + ' 👋');
  }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });

  const card = el('div', {},
    el('img', { class: 'modal-logo', src: '/icons/icon-192.png', alt: '' }),
    el('h3', { style: 'text-align:center', text: 'به مدیریت پروژه خوش آمدی' }),
    el('p', { class: 'muted small', style: 'text-align:center;margin:0 0 14px', text: 'با نام خودت وارد شو تا پنل شخصی داشته باشی.' }),
    input,
    chipsRow,
    el('div', { class: 'modal-actions', style: 'justify-content:center' },
      allowCancel ? el('button', { class: 'btn ghost', onclick: closeModal }, 'انصراف') : null,
      el('button', { class: 'btn', onclick: submit }, 'شروع'),
    ),
  );
  showModal(card, { dismissable: allowCancel === true });
  setTimeout(() => input.focus(), 60);
}

/* ================= شروع ================= */

function applyTheme() {
  const saved = localStorage.getItem('pm.theme');
  const sys = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = saved || sys;
}

async function boot() {
  applyTheme();
  S.person = localStorage.getItem('pm.person') || '';
  curTab = localStorage.getItem('pm.tab') || 'project';

  try {
    const q = S.person ? '?person=' + encodeURIComponent(S.person) : '';
    const r = await fetch('/api/state' + q);
    const j = await r.json();
    S.rev = j.rev;
    S.data = j.state;
    S.online = j.online || [];
    // project فعلی: أول از localStorage، در غیر این صورت از سرور
    curProjectId = (S.data && S.data.activeProjectId) || localStorage.getItem('pm.project') || '';
    if (curProjectId) localStorage.setItem('pm.project', curProjectId);
  } catch (_) { S.data = null; }

  render();
  if (!S.person) showGate(false);
  connect();

  // ثبت Service Worker برای نصب به‌عنوان اپ (در شبکه داخلی ممکن است پشتیبانی نشود؛ مشکلی ایجاد نمی‌کند)
  if ('serviceWorker' in navigator) {
    try { navigator.serviceWorker.register('/sw.js').catch(() => {}); } catch (_) {}
  }
}

boot();
