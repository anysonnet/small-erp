import {
  db, q, html, raw, render, icon, badge, money, fdate, today, addDays, diffDays, num, sum, round2,
  formModal, openModal, confirmDialog, toast, act, emptyRow, debounce, $, $$,
  BOOKING_SOURCES, LABELS, opts, payOptions, downloadCSV,
} from '../lib.js';
import { state } from '../state.js';
import { openInvoiceEditor } from './invoices.js';

export const BOOKING_SELECT = '*, customers(id,name,phone,email), rooms(id,name,type,price_per_night), sales(amount)';

export const paidOf = (b) => sum(b.sales || [], 'amount');
export const balanceOf = (b) => round2(num(b.total_amount) - paidOf(b));

// ---------------------------------------------------------------------------
// Payment (creates a row in sales)
// ---------------------------------------------------------------------------
export function paymentModal({ booking_id = null, invoice_id = null, amount = 0, description = '', title = 'บันทึกรับชำระ', onDone }) {
  const fields = [
    { name: 'amount', label: 'จำนวนเงิน (บาท)', type: 'number', required: true, min: 0.01, step: '0.01' },
    { name: 'payment_method', label: 'ช่องทางชำระ', type: 'select', options: payOptions, required: true },
    { name: 'date', label: 'วันที่รับเงิน', type: 'date', required: true },
    { name: 'description', label: 'รายละเอียด', required: true, full: true },
  ];
  formModal({
    title, fields, submitText: 'บันทึกรับเงิน',
    values: { amount: amount > 0 ? round2(amount) : '', payment_method: 'cash', date: today(), description },
    validate: (d) => (d.amount > 0 ? null : 'จำนวนเงินต้องมากกว่า 0'),
    onSubmit: async (d) => {
      await q(db.from('sales').insert({ ...d, booking_id, invoice_id }));
      toast('บันทึกรับเงิน ' + money(d.amount) + ' แล้ว');
      onDone && (await onDone(d));
    },
  });
}

// ---------------------------------------------------------------------------
// Booking form (create / edit)
// ---------------------------------------------------------------------------
export async function openBookingForm({ booking = null, room_id = null, check_in = null, customer_id = null } = {}) {
  const [customers, rooms] = await Promise.all([
    q(db.from('customers').select('id,name,phone').order('name')),
    q(db.from('rooms').select('id,name,type,price_per_night,status,capacity').order('name')),
  ]);
  if (!rooms.length) {
    toast('ยังไม่มีห้องพัก กรุณาเพิ่มห้องก่อน', 'error');
    state.go('rooms');
    return;
  }
  const isEdit = !!booking;
  const ci = booking?.check_in || check_in || today();
  const values = booking ? { ...booking } : {
    customer_id: customer_id || (customers.length ? '' : '__new'),
    room_id: room_id || '', check_in: ci, check_out: addDays(ci, 1), guests: 1, source: 'Walk-in',
  };
  const roomLabel = (r) => `${r.name} · ${r.type || '-'} · ${money(r.price_per_night)}/คืน`;
  const fields = [
    {
      name: 'customer_id', label: 'ลูกค้า', type: 'select', required: true, full: true, placeholder: '— เลือกลูกค้า —',
      options: [{ value: '__new', label: '+ เพิ่มลูกค้าใหม่' }, ...customers.map((c) => ({ value: c.id, label: c.phone ? `${c.name} (${c.phone})` : c.name }))],
    },
    { name: 'new_name', label: 'ชื่อลูกค้าใหม่', cls: 'new-cust', hidden: values.customer_id !== '__new', skip: true },
    { name: 'new_phone', label: 'เบอร์โทร', type: 'tel', cls: 'new-cust', hidden: values.customer_id !== '__new', skip: true },
    { name: 'check_in', label: 'วันเช็คอิน', type: 'date', required: true },
    { name: 'check_out', label: 'วันเช็คเอาท์', type: 'date', required: true },
    { name: 'room_id', label: 'ห้องพัก', type: 'select', required: true, full: true, placeholder: '— เลือกห้อง —', options: rooms.map((r) => ({ value: r.id, label: roomLabel(r) })) },
    { name: 'guests', label: 'จำนวนผู้เข้าพัก', type: 'number', min: 1, step: 1 },
    { name: 'source', label: 'ช่องทางการจอง', type: 'select', placeholder: '-', options: BOOKING_SOURCES },
    { name: 'total_amount', label: 'ราคารวม (บาท)', type: 'number', min: 0, step: '0.01', required: true, help: ' ' },
    ...(isEdit ? [{ name: 'status', label: 'สถานะ', type: 'select', options: opts(LABELS.booking) }] : []),
    { name: 'notes', label: 'หมายเหตุ', type: 'textarea', full: true, rows: 2 },
  ];

  let createdCustomerId = null;
  formModal({
    title: isEdit ? 'แก้ไขการจอง' : 'จองห้องพัก', fields, values, size: 'lg',
    submitText: isEdit ? 'บันทึก' : 'ยืนยันการจอง',
    validate: (d, form) => {
      if (d.check_out <= d.check_in) return 'วันเช็คเอาท์ต้องอยู่หลังวันเช็คอิน';
      if (d.customer_id === '__new' && !form.elements.new_name.value.trim()) return 'กรุณากรอกชื่อลูกค้าใหม่';
      const opt = form.elements.room_id.selectedOptions[0];
      if (opt && opt.disabled) return 'ห้องที่เลือกไม่ว่างในช่วงวันนี้';
      return null;
    },
    onMount: (form) => {
      const el = form.elements;
      const priceHelp = el.total_amount.closest('.field').querySelector('.help');
      let manualTotal = isEdit;
      const toggleNew = () => {
        const isNew = el.customer_id.value === '__new';
        $$('.new-cust', form).forEach((f) => { f.hidden = !isNew; });
        if (isNew) el.new_name.focus();
      };
      const recalc = () => {
        const room = rooms.find((r) => r.id === el.room_id.value);
        const nights = el.check_in.value && el.check_out.value ? diffDays(el.check_in.value, el.check_out.value) : 0;
        if (room && nights > 0) {
          priceHelp.textContent = `${nights} คืน × ${money(room.price_per_night)} = ${money(nights * num(room.price_per_night))}`;
          if (!manualTotal) el.total_amount.value = round2(nights * num(room.price_per_night));
        } else {
          priceHelp.textContent = nights > 0 ? `${nights} คืน` : 'วันเช็คเอาท์ต้องหลังวันเช็คอิน';
        }
      };
      const checkAvailability = debounce(async () => {
        const inD = el.check_in.value; const outD = el.check_out.value;
        if (!inD || !outD || outD <= inD) return;
        let query = db.from('bookings').select('room_id').in('status', ['confirmed', 'checked_in']).lt('check_in', outD).gt('check_out', inD);
        if (isEdit) query = query.neq('id', booking.id);
        const { data } = await query;
        const busy = new Set((data || []).map((b) => b.room_id));
        [...el.room_id.options].forEach((o) => {
          const r = rooms.find((x) => x.id === o.value);
          if (!r) return;
          const isBusy = busy.has(r.id);
          const isMaint = r.status === 'maintenance';
          o.disabled = isBusy;
          o.textContent = roomLabel(r) + (isBusy ? ' — ไม่ว่าง' : isMaint ? ' — ปิดซ่อม' : '');
        });
      }, 200);
      el.customer_id.addEventListener('change', toggleNew);
      el.check_in.addEventListener('change', () => {
        if (el.check_in.value && (!el.check_out.value || el.check_out.value <= el.check_in.value)) el.check_out.value = addDays(el.check_in.value, 1);
        el.check_out.min = el.check_in.value ? addDays(el.check_in.value, 1) : '';
        recalc(); checkAvailability();
      });
      el.check_out.addEventListener('change', () => { recalc(); checkAvailability(); });
      el.room_id.addEventListener('change', recalc);
      el.total_amount.addEventListener('input', () => { manualTotal = true; });
      el.check_out.min = addDays(el.check_in.value, 1);
      recalc(); checkAvailability();
    },
    onSubmit: async (d, form) => {
      let customerId = d.customer_id;
      if (customerId === '__new') {
        if (!createdCustomerId) {
          const c = await q(db.from('customers').insert({
            name: form.elements.new_name.value.trim(),
            phone: form.elements.new_phone.value.trim() || null,
          }).select('id').single());
          createdCustomerId = c.id;
        }
        customerId = createdCustomerId;
      }
      const payload = {
        customer_id: customerId, room_id: d.room_id, check_in: d.check_in, check_out: d.check_out,
        guests: d.guests || 1, source: d.source, total_amount: d.total_amount, notes: d.notes,
      };
      if (isEdit) {
        payload.status = d.status;
        await q(db.from('bookings').update(payload).eq('id', booking.id));
        toast('บันทึกการจองแล้ว');
      } else {
        await q(db.from('bookings').insert(payload));
        toast('จองห้องเรียบร้อย');
      }
      state.refresh();
    },
  });
}

// ---------------------------------------------------------------------------
// Status actions
// ---------------------------------------------------------------------------
export async function checkIn(b) {
  const early = b.check_in > today();
  const ok = await confirmDialog(
    early ? `ยังไม่ถึงวันเช็คอิน (${fdate(b.check_in)}) ต้องการเช็คอินก่อนกำหนดหรือไม่?`
      : `เช็คอิน ${b.customers?.name || ''} เข้าห้อง ${b.rooms?.name || ''}?`,
    { okText: 'เช็คอิน', title: 'เช็คอิน' });
  if (!ok) return false;
  await q(db.from('bookings').update({ status: 'checked_in' }).eq('id', b.id));
  toast('เช็คอินเรียบร้อย ห้อง ' + (b.rooms?.name || '') + ' มีผู้เข้าพักแล้ว');
  return true;
}

export async function checkOut(b) {
  const balance = balanceOf(b);
  const ok = await confirmDialog(
    html`เช็คเอาท์ ${b.customers?.name || ''} ออกจากห้อง ${b.rooms?.name || ''}?
      ${balance > 0 ? html`<br><b class="text-red">ยอดค้างชำระ ${money(balance)}</b>` : ''}
      <br><small class="muted">ระบบจะสร้างงานทำความสะอาดห้องให้แม่บ้านอัตโนมัติ</small>`,
    { okText: 'เช็คเอาท์', title: 'เช็คเอาท์' });
  if (!ok) return false;
  await q(db.from('bookings').update({ status: 'checked_out' }).eq('id', b.id));
  toast('เช็คเอาท์เรียบร้อย');
  if (balance > 0) {
    paymentModal({
      booking_id: b.id, amount: balance, title: 'รับชำระยอดค้าง',
      description: `ค่าห้องพัก ${b.rooms?.name || ''} - ${b.customers?.name || ''} (${fdate(b.check_in)}–${fdate(b.check_out)})`,
      onDone: () => state.refresh(),
    });
  }
  return true;
}

export async function cancelBooking(b) {
  const ok = await confirmDialog(`ยกเลิกการจองของ ${b.customers?.name || ''} ห้อง ${b.rooms?.name || ''} (${fdate(b.check_in)}–${fdate(b.check_out)})?`,
    { okText: 'ยกเลิกการจอง', danger: true, title: 'ยกเลิกการจอง' });
  if (!ok) return false;
  await q(db.from('bookings').update({ status: 'cancelled' }).eq('id', b.id));
  toast('ยกเลิกการจองแล้ว');
  return true;
}

export async function deleteBooking(b) {
  const ok = await confirmDialog('ลบการจองนี้ถาวร? (รายรับและใบแจ้งหนี้ที่ผูกไว้จะยังอยู่ แต่จะไม่เชื่อมกับการจองนี้แล้ว)',
    { okText: 'ลบ', danger: true, title: 'ลบการจอง' });
  if (!ok) return false;
  await q(db.from('bookings').delete().eq('id', b.id));
  toast('ลบการจองแล้ว');
  return true;
}

export function invoiceFromBooking(b) {
  const nights = diffDays(b.check_in, b.check_out);
  openInvoiceEditor({
    prefill: {
      customer_id: b.customer_id, booking_id: b.id,
      items: [{
        description: `ค่าห้องพัก ${b.rooms?.name || ''} ${b.rooms?.type ? '(' + b.rooms.type + ')' : ''} ${fdate(b.check_in)} – ${fdate(b.check_out)}`.replace(/\s+/g, ' ').trim(),
        quantity: nights, unit_price: nights ? round2(num(b.total_amount) / nights) : num(b.total_amount),
      }],
    },
  });
}

// ---------------------------------------------------------------------------
// Booking detail
// ---------------------------------------------------------------------------
export async function openBooking(id) {
  const [b, payments, invs] = await Promise.all([
    q(db.from('bookings').select(BOOKING_SELECT).eq('id', id).single()),
    q(db.from('sales').select('*').eq('booking_id', id).order('date')),
    q(db.from('invoices').select('id,invoice_number,status,total_amount').eq('booking_id', id)),
  ]);
  const nights = diffDays(b.check_in, b.check_out);
  const paid = paidOf(b);
  const balance = balanceOf(b);
  const actionsFor = [];
  if (b.status === 'confirmed') actionsFor.push(html`<button class="btn btn-primary" data-a="checkin">${icon('login')} เช็คอิน</button>`);
  if (b.status === 'checked_in') actionsFor.push(html`<button class="btn btn-primary" data-a="checkout">${icon('logout')} เช็คเอาท์</button>`);
  if (b.status !== 'cancelled') actionsFor.push(html`<button class="btn" data-a="pay">${icon('money')} รับชำระ</button>`);
  if (!invs.length && b.status !== 'cancelled') actionsFor.push(html`<button class="btn" data-a="invoice">${icon('invoice')} ออกใบแจ้งหนี้</button>`);
  actionsFor.push(html`<button class="btn" data-a="edit">${icon('edit')} แก้ไข</button>`);
  if (b.status === 'confirmed') actionsFor.push(html`<button class="btn btn-danger-outline" data-a="cancel">ยกเลิกการจอง</button>`);
  if (b.status !== 'checked_in') actionsFor.push(html`<button class="btn btn-danger-outline" data-a="delete">${icon('trash')} ลบ</button>`);

  const m = openModal({
    title: 'รายละเอียดการจอง', size: 'lg',
    body: html`
      <div class="detail-head">
        <div>
          <div class="detail-title">${b.customers?.name || '-'}</div>
          <div class="muted">${b.customers?.phone || ''} ${b.customers?.email ? '· ' + b.customers.email : ''}</div>
        </div>
        ${badge('booking', b.status)}
      </div>
      <dl class="dl">
        <div><dt>ห้อง</dt><dd>${b.rooms?.name || '-'} <span class="muted">${b.rooms?.type || ''}</span></dd></div>
        <div><dt>เข้าพัก</dt><dd>${fdate(b.check_in)} – ${fdate(b.check_out)} <span class="muted">(${nights} คืน)</span></dd></div>
        <div><dt>ผู้เข้าพัก</dt><dd>${b.guests || 1} คน</dd></div>
        <div><dt>ช่องทาง</dt><dd>${b.source || '-'}</dd></div>
        <div><dt>ราคารวม</dt><dd><b>${money(b.total_amount)}</b></dd></div>
        <div><dt>ชำระแล้ว</dt><dd class="text-green">${money(paid)}</dd></div>
        <div><dt>คงค้าง</dt><dd class="${balance > 0 ? 'text-red' : ''}"><b>${money(Math.max(balance, 0))}</b>${balance < 0 ? html` <span class="muted small">(ชำระเกิน ${money(-balance)})</span>` : ''}</dd></div>
        ${b.notes ? html`<div class="full"><dt>หมายเหตุ</dt><dd>${b.notes}</dd></div>` : ''}
      </dl>
      <h4 class="sub-h">ประวัติการชำระเงิน</h4>
      <div class="table-wrap"><table class="table table-sm">
        <thead><tr><th>วันที่</th><th>รายการ</th><th>ช่องทาง</th><th class="num">จำนวน</th></tr></thead>
        <tbody>${payments.length ? payments.map((p) => html`<tr><td>${fdate(p.date)}</td><td>${p.description}</td><td>${LABELS.pay[p.payment_method] || p.payment_method || '-'}</td><td class="num">${money(p.amount)}</td></tr>`) : emptyRow(4, 'ยังไม่มีการชำระเงิน')}</tbody>
      </table></div>
      ${invs.length ? html`<h4 class="sub-h">ใบแจ้งหนี้</h4><ul class="plain-list">${invs.map((i) => html`<li><a href="#/invoices" data-inv="${i.id}">${i.invoice_number}</a> · ${money(i.total_amount)} ${badge('invoice', i.status)}</li>`)}</ul>` : ''}
      <div class="action-bar">${actionsFor}</div>`,
  });
  const after = async (fn) => { const done = await fn(); if (done) { m.close(); state.refresh(); } };
  m.el.querySelectorAll('[data-inv]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault(); m.close(); openInvoiceEditor({ id: a.dataset.inv });
  }));
  m.el.querySelectorAll('[data-a]').forEach((btn) => btn.addEventListener('click', () => act(btn, async () => {
    switch (btn.dataset.a) {
      case 'checkin': return after(() => checkIn(b));
      case 'checkout': return after(() => checkOut(b));
      case 'cancel': return after(() => cancelBooking(b));
      case 'delete': return after(() => deleteBooking(b));
      case 'edit': m.close(); return openBookingForm({ booking: b });
      case 'invoice': m.close(); return invoiceFromBooking(b);
      case 'pay':
        return paymentModal({
          booking_id: b.id, amount: Math.max(balance, 0),
          description: `ค่าห้องพัก ${b.rooms?.name || ''} - ${b.customers?.name || ''} (${fdate(b.check_in)}–${fdate(b.check_out)})`,
          onDone: () => { m.close(); state.refresh(); },
        });
    }
  })));
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
const TABS = [
  { id: 'active', label: 'รอเข้าพัก / กำลังพัก', match: (b) => ['confirmed', 'checked_in'].includes(b.status) },
  { id: 'checked_out', label: 'เช็คเอาท์แล้ว', match: (b) => b.status === 'checked_out' },
  { id: 'cancelled', label: 'ยกเลิก', match: (b) => b.status === 'cancelled' },
  { id: 'all', label: 'ทั้งหมด', match: () => true },
];
let tab = 'active';
let search = '';

export default {
  async render(el, { setActions }) {
    setActions(html`<button class="btn btn-primary" id="new-booking">${icon('plus')} จองห้องพัก</button>`)
      .querySelector('#new-booking').addEventListener('click', (e) => act(e.currentTarget, () => openBookingForm()));
    const all = await q(db.from('bookings').select(BOOKING_SELECT).order('check_in', { ascending: false }).limit(2000));
    const t = today();

    const draw = () => {
      const cur = TABS.find((x) => x.id === tab);
      const s = search.toLowerCase();
      let rows = all.filter(cur.match).filter((b) => !s
        || (b.customers?.name || '').toLowerCase().includes(s)
        || (b.customers?.phone || '').includes(s)
        || (b.rooms?.name || '').toLowerCase().includes(s)
        || (b.source || '').toLowerCase().includes(s));
      if (tab === 'active') rows = rows.sort((a, b) => a.check_in.localeCompare(b.check_in));
      const counts = Object.fromEntries(TABS.map((x) => [x.id, all.filter(x.match).length]));
      render(el, html`
        <div class="toolbar">
          <div class="tabs">${TABS.map((x) => html`<button class="tab ${x.id === tab ? 'active' : ''}" data-tab="${x.id}">${x.label} <span class="count">${counts[x.id]}</span></button>`)}</div>
          <div class="toolbar-right">
            <label class="search">${icon('search')}<input type="search" id="q" placeholder="ค้นหาชื่อ เบอร์ ห้อง" value="${search}"></label>
            <button class="btn" id="csv">${icon('download')} CSV</button>
          </div>
        </div>
        <div class="card"><div class="table-wrap"><table class="table">
          <thead><tr><th>ลูกค้า</th><th>ห้อง</th><th>เข้าพัก</th><th class="num">ราคา</th><th class="num">คงค้าง</th><th>สถานะ</th><th class="actions-col"></th></tr></thead>
          <tbody>${rows.length ? rows.map((b) => {
            const bal = balanceOf(b);
            const nights = diffDays(b.check_in, b.check_out);
            const arriving = b.status === 'confirmed' && b.check_in <= t;
            const leaving = b.status === 'checked_in' && b.check_out <= t;
            return html`<tr class="clickable" data-id="${b.id}">
              <td><b>${b.customers?.name || '-'}</b><div class="muted small">${b.customers?.phone || ''} ${b.source ? '· ' + b.source : ''}</div></td>
              <td>${b.rooms?.name || '-'}</td>
              <td>${fdate(b.check_in)} – ${fdate(b.check_out)}<div class="muted small">${nights} คืน · ${b.guests || 1} คน</div></td>
              <td class="num">${money(b.total_amount)}</td>
              <td class="num ${bal > 0 && b.status !== 'cancelled' ? 'text-red' : 'muted'}">${b.status === 'cancelled' ? '-' : bal > 0 ? money(bal) : 'ชำระครบ'}</td>
              <td>${badge('booking', b.status)}${arriving ? html` <span class="badge badge-amber">ถึงวันเข้าพัก</span>` : ''}${leaving ? html` <span class="badge badge-red">ถึงวันออก</span>` : ''}</td>
              <td class="actions-col">
                ${b.status === 'confirmed' ? html`<button class="btn btn-sm btn-primary" data-act="checkin">เช็คอิน</button>` : ''}
                ${b.status === 'checked_in' ? html`<button class="btn btn-sm btn-primary" data-act="checkout">เช็คเอาท์</button>` : ''}
              </td>
            </tr>`;
          }) : emptyRow(7, search ? 'ไม่พบการจองที่ค้นหา' : 'ยังไม่มีการจองในหมวดนี้')}</tbody>
        </table></div></div>`);

      $$('[data-tab]', el).forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; draw(); }));
      const qi = $('#q', el);
      qi.addEventListener('input', debounce(() => { search = qi.value.trim(); draw(); $('#q', el).focus(); const v = $('#q', el); v.setSelectionRange(v.value.length, v.value.length); }, 250));
      $('#csv', el).addEventListener('click', () => downloadCSV(`bookings-${t}.csv`, [
        ['ลูกค้า', 'เบอร์โทร', 'ห้อง', 'เช็คอิน', 'เช็คเอาท์', 'คืน', 'ผู้เข้าพัก', 'ช่องทาง', 'ราคา', 'ชำระแล้ว', 'คงค้าง', 'สถานะ', 'หมายเหตุ'],
        ...rows.map((b) => [b.customers?.name, b.customers?.phone, b.rooms?.name, b.check_in, b.check_out, diffDays(b.check_in, b.check_out), b.guests,
          b.source, num(b.total_amount), paidOf(b), balanceOf(b), LABELS.booking[b.status], b.notes]),
      ]));
      $$('tr[data-id]', el).forEach((tr) => tr.addEventListener('click', (e) => {
        const b = all.find((x) => x.id === tr.dataset.id);
        const btn = e.target.closest('[data-act]');
        if (btn) {
          e.stopPropagation();
          act(btn, async () => {
            const done = btn.dataset.act === 'checkin' ? await checkIn(b) : await checkOut(b);
            if (done) state.refresh();
          });
        } else {
          act(null, () => openBooking(b.id));
        }
      }));
    };
    draw();
  },
};
