import { SUPABASE_URL, SUPABASE_KEY, TIME_ZONE } from './config.js';

// The UMD build of supabase-js defines a global named `supabase`; the client is `db`.
export const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// ---------------------------------------------------------------------------
// HTML templating that escapes every interpolated value unless it is raw().
// ---------------------------------------------------------------------------
export class Raw {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}
export const raw = (s) => new Raw(String(s ?? ''));

export function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function conv(v) {
  if (v == null || v === false) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(conv).join('');
  return esc(v);
}

export function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => { out += s + (i < vals.length ? conv(vals[i]) : ''); });
  return new Raw(out);
}

export function render(el, tpl) { el.innerHTML = conv(tpl); }

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------------------------------------------------------------------------
// Dates (ISO yyyy-mm-dd strings in the hotel's time zone) and money
// ---------------------------------------------------------------------------
export function today() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: TIME_ZONE });
}
export function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function diffDays(a, b) {
  return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
}
export function monthStart(iso = today()) { return iso.slice(0, 7) + '-01'; }
export function monthEnd(iso = today()) {
  const d = new Date(iso.slice(0, 7) + '-01T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}
export function fdate(iso, opts = { day: 'numeric', month: 'short', year: '2-digit' }) {
  if (!iso) return '-';
  const d = new Date(String(iso).length <= 10 ? iso + 'T00:00:00Z' : iso);
  return d.toLocaleDateString('th-TH', { ...opts, timeZone: String(iso).length <= 10 ? 'UTC' : TIME_ZONE });
}
export function fdatetime(ts) {
  if (!ts) return '-';
  return new Date(ts).toLocaleString('th-TH', {
    day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: TIME_ZONE,
  });
}
export function fmonth(ym) {
  return new Date(ym + '-01T00:00:00Z').toLocaleDateString('th-TH', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
export const num = (v) => Number(v) || 0;
export const round2 = (v) => Math.round(num(v) * 100) / 100;
export function money(v, { sign = true } = {}) {
  const s = num(v).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return sign ? '฿' + s : s;
}
export function qty(v) {
  return num(v).toLocaleString('th-TH', { maximumFractionDigits: 2 });
}
export const sum = (rows, f) => rows.reduce((a, r) => a + num(typeof f === 'function' ? f(r) : r[f]), 0);

// ---------------------------------------------------------------------------
// Labels used across pages
// ---------------------------------------------------------------------------
export const LABELS = {
  room: { available: 'ว่าง', occupied: 'มีผู้เข้าพัก', maintenance: 'ปิดซ่อม' },
  booking: { confirmed: 'ยืนยันแล้ว', checked_in: 'เข้าพัก', checked_out: 'เช็คเอาท์แล้ว', cancelled: 'ยกเลิก' },
  hk: { dirty: 'รอทำความสะอาด', cleaning: 'กำลังทำ', clean: 'สะอาดแล้ว', inspected: 'ตรวจแล้ว' },
  invoice: { draft: 'ร่าง', sent: 'ส่งแล้ว', paid: 'ชำระแล้ว', overdue: 'เกินกำหนด', cancelled: 'ยกเลิก' },
  role: { admin: 'ผู้ดูแลระบบ', staff: 'พนักงานต้อนรับ', accountant: 'บัญชี', housekeeping: 'แม่บ้าน' },
  tx: { in: 'รับเข้า', out: 'เบิกออก', adjust: 'ปรับยอด' },
  pay: { cash: 'เงินสด', transfer: 'โอนเงิน', promptpay: 'พร้อมเพย์', card: 'บัตรเครดิต', ota: 'ผ่าน OTA', other: 'อื่นๆ' },
};
export const TONES = {
  available: 'green', occupied: 'blue', maintenance: 'gray',
  confirmed: 'amber', checked_in: 'blue', checked_out: 'gray', cancelled: 'red',
  dirty: 'red', cleaning: 'amber', clean: 'green', inspected: 'teal',
  draft: 'gray', sent: 'amber', paid: 'green', overdue: 'red',
  in: 'green', out: 'red', adjust: 'amber',
};
export const BOOKING_SOURCES = ['Walk-in', 'โทรศัพท์', 'LINE', 'Facebook', 'Booking.com', 'Agoda', 'Expedia', 'Trip.com', 'Airbnb', 'อื่นๆ'];
export const EXPENSE_CATEGORIES = ['ค่าไฟฟ้า', 'ค่าน้ำประปา', 'ค่าอินเทอร์เน็ต', 'เงินเดือน/ค่าแรง', 'วัสดุสิ้นเปลือง', 'ซ่อมบำรุง', 'อาหารและเครื่องดื่ม', 'ค่าซักรีด', 'ค่าคอมมิชชั่น OTA', 'การตลาด', 'ภาษี/ค่าธรรมเนียม', 'อื่นๆ'];
export const ROOM_TYPES = ['Standard', 'Superior', 'Deluxe', 'Family', 'Suite'];
export const NATIONALITIES = ['ไทย', 'จีน', 'ลาว', 'เมียนมา', 'มาเลเซีย', 'สิงคโปร์', 'ญี่ปุ่น', 'เกาหลี', 'อเมริกา', 'อังกฤษ', 'เยอรมนี', 'ฝรั่งเศส', 'อื่นๆ'];
export const payOptions = Object.entries(LABELS.pay).map(([value, label]) => ({ value, label }));
export const opts = (map) => Object.entries(map).map(([value, label]) => ({ value, label }));

export function badge(kind, value) {
  const label = (LABELS[kind] && LABELS[kind][value]) || value || '-';
  return html`<span class="badge badge-${TONES[value] || 'gray'}">${label}</span>`;
}

// ---------------------------------------------------------------------------
// Icons (inline SVG, stroke style)
// ---------------------------------------------------------------------------
const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  booking: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M9 16l2 2 4-4"/>',
  bed: '<path d="M2 4v16M2 8h18a2 2 0 0 1 2 2v10M2 17h20M6 8v9"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  sparkle: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  box: '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3.3 7.5L12 12l8.7-4.5M12 22V12"/>',
  invoice: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h8M8 9h2"/>',
  income: '<path d="M22 7l-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>',
  expense: '<path d="M22 17l-8.5-8.5-5 5L2 7"/><path d="M16 17h6v-6"/>',
  chart: '<path d="M3 3v18h18"/><rect x="7" y="12" width="3" height="6"/><rect x="12" y="8" width="3" height="10"/><rect x="17" y="5" width="3" height="13"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z"/>',
  trash: '<path d="M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  x: '<path d="M18 6L6 18M6 6l12 12"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  print: '<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  login: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/>',
  alert: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  money: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  chevronLeft: '<path d="M15 18l-6-6 6-6"/>',
  chevronRight: '<path d="M9 18l6-6-6-6"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  arrows: '<path d="M7 16V4M3 8l4-4 4 4M17 8v12M21 16l-4 4-4-4"/>',
  hotel: '<path d="M3 21h18M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16"/><path d="M9 7h1M14 7h1M9 11h1M14 11h1M10 21v-4h4v4"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3L21 2M17 6l3 3M14 9l2 2"/>',
};
export function icon(name, cls = '') {
  return raw(`<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`);
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------
const CONSTRAINT_MESSAGES = {
  bookings_no_overlap: 'ห้องนี้มีการจองในช่วงวันดังกล่าวแล้ว กรุณาเลือกห้องหรือวันอื่น',
  bookings_dates_check: 'วันเช็คเอาท์ต้องอยู่หลังวันเช็คอิน',
  inventory_transactions_quantity_check: 'จำนวนต้องไม่ติดลบ',
  invoices_invoice_number_key: 'เลขที่ใบแจ้งหนี้นี้มีอยู่แล้ว',
  users_email_key: 'อีเมลนี้มีอยู่แล้ว',
};
export function friendlyError(err) {
  if (!err) return 'เกิดข้อผิดพลาด';
  const msg = err.message || String(err);
  for (const [name, text] of Object.entries(CONSTRAINT_MESSAGES)) if (msg.includes(name)) return text;
  switch (err.code) {
    case '23P01': return CONSTRAINT_MESSAGES.bookings_no_overlap;
    case '23503': return 'ลบหรือแก้ไขไม่ได้ เพราะมีข้อมูลอื่นอ้างอิงอยู่ (เช่น การจอง ใบแจ้งหนี้ หรือประวัติสต็อก)';
    case '23505': return 'ข้อมูลซ้ำกับที่มีอยู่แล้ว';
    case '23514': return 'ข้อมูลไม่ถูกต้อง: ' + msg;
    case '23502': return 'กรุณากรอกข้อมูลที่จำเป็นให้ครบ';
    case '42501': return 'คุณไม่มีสิทธิ์ทำรายการนี้';
    case 'PGRST301': case 'PGRST303': return 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่';
  }
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ต';
  return msg;
}

/** Await a supabase query, throw a readable Error on failure, return data. */
export async function q(query) {
  const { data, error, count } = await query;
  if (error) {
    const e = new Error(friendlyError(error));
    e.code = error.code;
    throw e;
  }
  return count != null && data == null ? count : data;
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------
export function toast(message, type = 'success') {
  const box = document.getElementById('toasts');
  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  t.setAttribute('role', type === 'error' ? 'alert' : 'status');
  t.textContent = message;
  box.appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, type === 'error' ? 6000 : 3000);
}

// ---------------------------------------------------------------------------
// Modals (stackable)
// ---------------------------------------------------------------------------
const modalStack = [];
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalStack.length) modalStack[modalStack.length - 1].close();
});

export function openModal({ title, body, footer, size = 'md', onClose }) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = conv(html`
    <div class="modal modal-${size}" role="dialog" aria-modal="true" aria-label="${title}">
      <div class="modal-head">
        <h3>${title}</h3>
        <button type="button" class="icon-btn" data-close aria-label="ปิด">${icon('x')}</button>
      </div>
      <div class="modal-body">${body}</div>
      ${footer ? html`<div class="modal-foot">${footer}</div>` : ''}
    </div>`);
  document.getElementById('modals').appendChild(wrap);
  document.body.classList.add('modal-open');
  let closed = false;
  const api = {
    el: wrap,
    body: wrap.querySelector('.modal-body'),
    close() {
      if (closed) return;
      closed = true;
      wrap.remove();
      modalStack.splice(modalStack.indexOf(api), 1);
      if (!modalStack.length) document.body.classList.remove('modal-open');
      onClose && onClose();
    },
  };
  modalStack.push(api);
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) api.close(); });
  wrap.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', api.close));
  setTimeout(() => {
    const f = wrap.querySelector('input:not([type=hidden]):not([disabled]), select, textarea');
    f && f.focus();
  }, 30);
  return api;
}

export function confirmDialog(message, { okText = 'ยืนยัน', danger = false, title = 'ยืนยัน' } = {}) {
  return new Promise((resolve) => {
    let result = false;
    const m = openModal({
      title, size: 'sm',
      body: html`<p class="confirm-text">${message}</p>`,
      footer: html`<button type="button" class="btn" data-close>ยกเลิก</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${okText}</button>`,
      onClose: () => resolve(result),
    });
    const ok = m.el.querySelector('[data-ok]');
    ok.focus();
    ok.addEventListener('click', () => { result = true; m.close(); });
  });
}

// ---------------------------------------------------------------------------
// Forms
// field: { name, label, type, required, options, min, max, step, placeholder,
//          help, full, value, list, disabled, readonly, rows, attrs, hidden, cls }
// ---------------------------------------------------------------------------
function optionList(options, value) {
  return (options || []).map((o) => {
    const v = typeof o === 'object' ? o.value : o;
    const l = typeof o === 'object' ? o.label : o;
    const dis = typeof o === 'object' && o.disabled;
    return html`<option value="${v ?? ''}" ${String(v ?? '') === String(value ?? '') ? raw('selected') : ''} ${dis ? raw('disabled') : ''}>${l}</option>`;
  });
}

export function field(f, values = {}) {
  const v = values[f.name] ?? f.value ?? '';
  const id = 'f-' + f.name;
  const common = html`id="${id}" name="${f.name}" ${f.required ? raw('required') : ''} ${f.disabled ? raw('disabled') : ''} ${f.readonly ? raw('readonly') : ''} ${raw(f.attrs || '')}`;
  let input;
  if (f.type === 'select') {
    input = html`<select ${common}>${f.placeholder != null ? html`<option value="">${f.placeholder}</option>` : ''}${optionList(f.options, v)}</select>`;
  } else if (f.type === 'textarea') {
    input = html`<textarea ${common} rows="${f.rows || 3}" placeholder="${f.placeholder || ''}">${v}</textarea>`;
  } else if (f.type === 'checkbox') {
    return html`<label class="check ${f.full ? 'full' : ''} ${f.cls || ''}" ${f.hidden ? raw('hidden') : ''}>
      <input type="checkbox" ${common} ${v === true || v === 'true' ? raw('checked') : ''}> <span>${f.label}</span></label>`;
  } else {
    const type = f.type || 'text';
    input = html`<input type="${type}" ${common} value="${v}" placeholder="${f.placeholder || ''}"
      ${f.min != null ? html`min="${f.min}"` : ''} ${f.max != null ? html`max="${f.max}"` : ''}
      ${f.step != null ? html`step="${f.step}"` : type === 'number' ? raw('step="any"') : ''}
      ${f.list ? html`list="${id}-list"` : ''} ${type === 'number' ? raw('inputmode="decimal"') : ''}>
      ${f.list ? html`<datalist id="${id}-list">${f.list.map((o) => html`<option value="${o}">`)}</datalist>` : ''}`;
  }
  return html`<div class="field ${f.full ? 'full' : ''} ${f.cls || ''}" ${f.hidden ? raw('hidden') : ''}>
    <label for="${id}">${f.label}${f.required ? html`<span class="req">*</span>` : ''}</label>
    ${input}
    ${f.help ? html`<small class="help">${f.help}</small>` : ''}
  </div>`;
}

export function formFields(fields, values) {
  return html`<div class="form-grid">${fields.map((f) => field(f, values))}</div>`;
}

/** Read typed values from a form for the given field definitions. */
export function readForm(form, fields) {
  const out = {};
  for (const f of fields) {
    if (f.skip) continue;
    const el = form.elements[f.name];
    if (!el) continue;
    if (f.type === 'checkbox') { out[f.name] = el.checked; continue; }
    const val = typeof el.value === 'string' ? el.value.trim() : el.value;
    if (val === '' || val == null) out[f.name] = null;
    else if (f.type === 'number') out[f.name] = Number(val);
    else out[f.name] = val;
  }
  return out;
}

/**
 * Modal with a form. onSubmit(data, form) may throw to show an error and keep
 * the modal open; on success the modal closes.
 */
export function formModal({ title, fields, values = {}, submitText = 'บันทึก', size = 'md', intro, extra, onMount, onSubmit, validate }) {
  const m = openModal({
    title, size,
    body: html`<form novalidate>
      ${intro || ''}
      ${formFields(fields, values)}
      ${extra || ''}
      <p class="form-error" hidden></p>
      <div class="modal-actions">
        <button type="button" class="btn" data-close>ยกเลิก</button>
        <button type="submit" class="btn btn-primary">${submitText}</button>
      </div>
    </form>`,
  });
  const form = m.el.querySelector('form');
  form.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', m.close));
  const errEl = form.querySelector('.form-error');
  const btn = form.querySelector('button[type=submit]');
  const showError = (msg) => { errEl.textContent = msg; errEl.hidden = false; };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.hidden = true;
    const visibleRequired = [...form.querySelectorAll('[required]')].filter((el) => !el.closest('[hidden]'));
    const missing = visibleRequired.find((el) => !String(el.value).trim());
    if (missing) {
      const label = form.querySelector(`label[for="${missing.id}"]`);
      showError('กรุณากรอก ' + (label ? label.textContent.replace('*', '').trim() : 'ข้อมูลที่จำเป็น'));
      missing.focus();
      return;
    }
    const invalid = [...form.querySelectorAll('input')].find((el) => !el.closest('[hidden]') && !el.checkValidity());
    if (invalid) {
      const label = form.querySelector(`label[for="${invalid.id}"]`);
      showError('ค่าไม่ถูกต้อง: ' + (label ? label.textContent.replace('*', '').trim() : invalid.name));
      invalid.focus();
      return;
    }
    const data = readForm(form, fields);
    if (validate) {
      const msg = validate(data, form);
      if (msg) { showError(msg); return; }
    }
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = 'กำลังบันทึก...';
    try {
      await onSubmit(data, form);
      m.close();
    } catch (err) {
      showError(err.message || friendlyError(err));
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  });
  onMount && onMount(form, m);
  return m;
}

// ---------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------
export function emptyRow(cols, text) {
  return html`<tr><td colspan="${cols}" class="empty">${text}</td></tr>`;
}

export function downloadCSV(filename, rows) {
  const csv = rows.map((r) => r.map((c) => {
    const s = String(c ?? '');
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(',')).join('\r\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

export function debounce(fn, ms = 250) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/** Run an async action from a button, with busy state and error toast. */
export async function act(btn, fn, okMsg) {
  if (btn) btn.disabled = true;
  try {
    const r = await fn();
    if (okMsg) toast(okMsg);
    return r;
  } catch (err) {
    toast(err.message || friendlyError(err), 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

export function printHTML(tpl) {
  const root = document.getElementById('print-root');
  render(root, tpl);
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); root.innerHTML = ''; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 50);
}
