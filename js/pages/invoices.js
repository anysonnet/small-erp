import {
  db, q, html, raw, render, icon, badge, money, fdate, today, addDays, num, sum, round2, qty,
  formModal, confirmDialog, toast, act, emptyRow, debounce, printHTML, downloadCSV, $, $$, LABELS, opts,
} from '../lib.js';
import { state } from '../state.js';
import { paymentModal } from './bookings.js';

const INVOICE_SELECT = '*, customers(id,name,phone,email), sales(amount), bookings(id, check_in, check_out, rooms(name), sales(amount, invoice_id))';

/** Payments recorded against the invoice itself or its booking (not tied to another invoice). */
export function invoicePaid(inv) {
  const own = sum(inv.sales || [], 'amount');
  const viaBooking = sum((inv.bookings?.sales || []).filter((s) => !s.invoice_id), 'amount');
  return round2(own + viaBooking);
}
export const invoiceBalance = (inv) => round2(num(inv.total_amount) - invoicePaid(inv));
export function effectiveStatus(inv) {
  if (inv.status === 'sent' && inv.due_date && inv.due_date < today()) return 'overdue';
  return inv.status;
}

// VAT modes: none, exclusive (added on top), inclusive (already in prices)
function computeTotals(items, mode, rate) {
  const gross = round2(sum(items, (i) => num(i.quantity) * num(i.unit_price)));
  if (mode === 'exclusive') {
    const tax = round2(gross * rate / 100);
    return { subtotal: gross, tax_amount: tax, total_amount: round2(gross + tax) };
  }
  if (mode === 'inclusive') {
    const tax = round2(gross * rate / (100 + rate));
    return { subtotal: round2(gross - tax), tax_amount: tax, total_amount: gross };
  }
  return { subtotal: gross, tax_amount: 0, total_amount: gross };
}

// ---------------------------------------------------------------------------
// Editor
// ---------------------------------------------------------------------------
export async function openInvoiceEditor({ id = null, prefill = null } = {}) {
  const [customers, bookings, inv, items] = await Promise.all([
    q(db.from('customers').select('id,name').order('name')),
    q(db.from('bookings').select('id, customer_id, check_in, check_out, customers(name), rooms(name)').neq('status', 'cancelled').order('check_in', { ascending: false }).limit(300)),
    id ? q(db.from('invoices').select('*').eq('id', id).single()) : null,
    id ? q(db.from('invoice_items').select('*').eq('invoice_id', id).order('position')) : [],
  ]);
  const rate = num(state.settings?.vat_rate ?? 7);
  const base = inv || {
    customer_id: prefill?.customer_id || '', booking_id: prefill?.booking_id || '',
    issue_date: today(), due_date: addDays(today(), 7), status: 'draft', notes: state.settings?.invoice_note || '',
  };
  let lines = id ? items.map((i) => ({ description: i.description, quantity: num(i.quantity), unit_price: num(i.unit_price) }))
    : (prefill?.items || []);
  if (!lines.length) lines = [{ description: '', quantity: 1, unit_price: '' }];
  let vatMode = 'none';
  if (inv && num(inv.tax_amount) > 0) {
    const gross = round2(sum(lines, (l) => l.quantity * l.unit_price));
    vatMode = Math.abs(gross - num(inv.subtotal)) < 0.01 ? 'exclusive' : 'inclusive';
  }
  base.vat_mode = vatMode;

  const fields = [
    { name: 'customer_id', label: 'ลูกค้า', type: 'select', placeholder: '— ไม่ระบุ —', options: customers.map((c) => ({ value: c.id, label: c.name })) },
    { name: 'booking_id', label: 'อ้างอิงการจอง', type: 'select', placeholder: '— ไม่ระบุ —',
      options: bookings.map((b) => ({ value: b.id, label: `${b.rooms?.name || '-'} · ${b.customers?.name || '-'} · ${fdate(b.check_in)}–${fdate(b.check_out)}` })) },
    { name: 'issue_date', label: 'วันที่ออก', type: 'date', required: true },
    { name: 'due_date', label: 'ครบกำหนดชำระ', type: 'date' },
    { name: 'status', label: 'สถานะ', type: 'select', options: opts(LABELS.invoice).filter((o) => o.value !== 'overdue') },
    { name: 'vat_mode', label: 'ภาษีมูลค่าเพิ่ม', type: 'select', skip: true, options: [
      { value: 'none', label: 'ไม่มี VAT' },
      { value: 'exclusive', label: `VAT ${rate}% บวกเพิ่มจากราคา` },
      { value: 'inclusive', label: `VAT ${rate}% รวมอยู่ในราคาแล้ว` },
    ] },
  ];
  const notesField = [{ name: 'notes', label: 'หมายเหตุ', type: 'textarea', full: true, rows: 2 }];

  formModal({
    title: inv ? `ใบแจ้งหนี้ ${inv.invoice_number}` : 'สร้างใบแจ้งหนี้', size: 'xl', fields: [...fields, ...notesField], values: base,
    intro: '',
    extra: html`
      <h4 class="sub-h">รายการ</h4>
      <div class="table-wrap"><table class="table table-sm lines">
        <thead><tr><th>รายละเอียด</th><th class="num" style="width:90px">จำนวน</th><th class="num" style="width:130px">ราคา/หน่วย</th><th class="num" style="width:130px">รวม</th><th style="width:40px"></th></tr></thead>
        <tbody id="lines"></tbody>
      </table></div>
      <button type="button" class="btn btn-sm" id="add-line">${icon('plus')} เพิ่มรายการ</button>
      <div class="totals" id="totals"></div>`,
    onMount: (form) => {
      // move the notes field below the lines
      const notes = form.elements.notes.closest('.field');
      form.querySelector('.totals').after(notes);
      notes.classList.add('notes-after');
      const tbody = $('#lines', form);
      const totalsEl = $('#totals', form);
      const drawTotals = () => {
        const t = computeTotals(lines, form.elements.vat_mode.value, rate);
        render(totalsEl, html`
          <div><span>ยอดก่อนภาษี</span><b>${money(t.subtotal)}</b></div>
          <div><span>VAT</span><b>${money(t.tax_amount)}</b></div>
          <div class="grand"><span>ยอดรวมทั้งสิ้น</span><b>${money(t.total_amount)}</b></div>`);
        $$('tr', tbody).forEach((tr, i) => { tr.querySelector('.amt').textContent = money(num(lines[i].quantity) * num(lines[i].unit_price), { sign: false }); });
      };
      const drawLines = () => {
        render(tbody, lines.map((l, i) => html`<tr>
          <td><input data-k="description" data-i="${i}" value="${l.description}" placeholder="เช่น ค่าห้องพัก, ค่าอาหาร" aria-label="รายละเอียด"></td>
          <td><input data-k="quantity" data-i="${i}" type="number" step="any" min="0" class="num" value="${l.quantity}" aria-label="จำนวน"></td>
          <td><input data-k="unit_price" data-i="${i}" type="number" step="0.01" min="0" class="num" value="${l.unit_price}" aria-label="ราคาต่อหน่วย"></td>
          <td class="num amt"></td>
          <td><button type="button" class="icon-btn" data-del="${i}" aria-label="ลบรายการ">${icon('trash')}</button></td>
        </tr>`));
        drawTotals();
      };
      tbody.addEventListener('input', (e) => {
        const k = e.target.dataset.k; if (!k) return;
        lines[+e.target.dataset.i][k] = k === 'description' ? e.target.value : e.target.value;
        drawTotals();
      });
      tbody.addEventListener('click', (e) => {
        const b = e.target.closest('[data-del]'); if (!b) return;
        lines.splice(+b.dataset.del, 1);
        if (!lines.length) lines.push({ description: '', quantity: 1, unit_price: '' });
        drawLines();
      });
      $('#add-line', form).addEventListener('click', () => {
        lines.push({ description: '', quantity: 1, unit_price: '' });
        drawLines();
        $$('input[data-k="description"]', tbody).pop().focus();
      });
      form.elements.vat_mode.addEventListener('change', drawTotals);
      form.elements.booking_id.addEventListener('change', () => {
        const b = bookings.find((x) => x.id === form.elements.booking_id.value);
        if (b && !form.elements.customer_id.value) form.elements.customer_id.value = b.customer_id;
      });
      drawLines();
    },
    validate: (d, form) => {
      const valid = lines.filter((l) => String(l.description).trim() && num(l.quantity) > 0);
      if (!valid.length) return 'กรุณาใส่อย่างน้อย 1 รายการ พร้อมรายละเอียดและจำนวน';
      if (lines.some((l) => num(l.quantity) < 0 || num(l.unit_price) < 0)) return 'จำนวนและราคาต้องไม่ติดลบ';
      if (d.due_date && d.due_date < d.issue_date) return 'วันครบกำหนดต้องไม่ก่อนวันที่ออก';
      return null;
    },
    onSubmit: async (d, form) => {
      const valid = lines.filter((l) => String(l.description).trim() && num(l.quantity) > 0)
        .map((l) => ({ description: String(l.description).trim(), quantity: num(l.quantity), unit_price: num(l.unit_price) }));
      const totals = computeTotals(valid, form.elements.vat_mode.value, rate);
      const payload = {
        customer_id: d.customer_id, booking_id: d.booking_id, issue_date: d.issue_date, due_date: d.due_date,
        status: d.status || 'draft', notes: d.notes, ...totals,
      };
      let invoiceId = id;
      if (id) {
        await q(db.from('invoices').update(payload).eq('id', id));
        await q(db.from('invoice_items').delete().eq('invoice_id', id));
      } else {
        const created = await q(db.from('invoices').insert(payload).select('id, invoice_number').single());
        invoiceId = created.id;
        id = created.id; // a retry after a failed item insert updates instead of duplicating
      }
      await q(db.from('invoice_items').insert(valid.map((l, i) => ({ ...l, position: i, invoice_id: invoiceId }))));
      toast('บันทึกใบแจ้งหนี้แล้ว');
      if (location.hash.startsWith('#/invoices')) state.refresh(); else state.go('invoices');
    },
  });
}

// ---------------------------------------------------------------------------
// Print
// ---------------------------------------------------------------------------
export async function printInvoice(id) {
  const [inv, items] = await Promise.all([
    q(db.from('invoices').select(INVOICE_SELECT).eq('id', id).single()),
    q(db.from('invoice_items').select('*').eq('invoice_id', id).order('position')),
  ]);
  const s = state.settings || {};
  const paid = invoicePaid(inv);
  const st = effectiveStatus(inv);
  printHTML(html`<div class="invoice-print">
    <div class="ip-head">
      <div>
        <div class="ip-hotel">${s.name || ''}</div>
        <div>${s.address || ''}</div>
        <div>${s.phone ? 'โทร ' + s.phone : ''} ${s.email ? ' · ' + s.email : ''}</div>
        ${s.tax_id ? html`<div>เลขประจำตัวผู้เสียภาษี ${s.tax_id}</div>` : ''}
      </div>
      <div class="ip-title">
        <div class="ip-doc">${st === 'paid' ? 'ใบเสร็จรับเงิน / ใบแจ้งหนี้' : 'ใบแจ้งหนี้'}</div>
        <div>เลขที่ <b>${inv.invoice_number}</b></div>
        <div>วันที่ ${fdate(inv.issue_date, { day: 'numeric', month: 'long', year: 'numeric' })}</div>
        ${inv.due_date ? html`<div>ครบกำหนด ${fdate(inv.due_date, { day: 'numeric', month: 'long', year: 'numeric' })}</div>` : ''}
      </div>
    </div>
    <div class="ip-to">
      <div class="muted">ลูกค้า</div>
      <div><b>${inv.customers?.name || '-'}</b></div>
      <div>${inv.customers?.phone || ''} ${inv.customers?.email ? ' · ' + inv.customers.email : ''}</div>
      ${inv.bookings ? html`<div>ห้องพัก: ${inv.bookings.rooms?.name || '-'} · ${fdate(inv.bookings.check_in)} – ${fdate(inv.bookings.check_out)}</div>` : ''}
    </div>
    <table class="ip-table">
      <thead><tr><th style="width:40px">#</th><th>รายละเอียด</th><th class="num">จำนวน</th><th class="num">ราคา/หน่วย</th><th class="num">จำนวนเงิน</th></tr></thead>
      <tbody>${items.map((it, i) => html`<tr><td>${i + 1}</td><td>${it.description}</td><td class="num">${qty(it.quantity)}</td><td class="num">${money(it.unit_price, { sign: false })}</td><td class="num">${money(num(it.quantity) * num(it.unit_price), { sign: false })}</td></tr>`)}</tbody>
    </table>
    <div class="ip-totals">
      <div><span>ยอดก่อนภาษี</span><span>${money(inv.subtotal)}</span></div>
      <div><span>ภาษีมูลค่าเพิ่ม</span><span>${money(inv.tax_amount)}</span></div>
      <div class="grand"><span>ยอดรวมทั้งสิ้น</span><span>${money(inv.total_amount)}</span></div>
      ${paid > 0 ? html`<div><span>ชำระแล้ว</span><span>${money(paid)}</span></div>
        <div class="grand"><span>คงค้าง</span><span>${money(Math.max(num(inv.total_amount) - paid, 0))}</span></div>` : ''}
    </div>
    ${inv.notes ? html`<div class="ip-notes">${inv.notes}</div>` : ''}
    <div class="ip-sign"><div>ผู้รับเงิน ____________________</div><div>วันที่ ____________________</div></div>
  </div>`);
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
const TABS = [
  { id: 'open', label: 'ค้างชำระ', match: (i) => ['sent', 'overdue'].includes(effectiveStatus(i)) },
  { id: 'draft', label: 'ร่าง', match: (i) => i.status === 'draft' },
  { id: 'paid', label: 'ชำระแล้ว', match: (i) => i.status === 'paid' },
  { id: 'cancelled', label: 'ยกเลิก', match: (i) => i.status === 'cancelled' },
  { id: 'all', label: 'ทั้งหมด', match: () => true },
];
let tab = 'all';
let search = '';

async function payInvoice(inv) {
  const balance = invoiceBalance(inv);
  paymentModal({
    invoice_id: inv.id, booking_id: inv.booking_id, amount: Math.max(balance, 0), title: `รับชำระ ${inv.invoice_number}`,
    description: `ชำระใบแจ้งหนี้ ${inv.invoice_number}${inv.customers?.name ? ' - ' + inv.customers.name : ''}`,
    onDone: async (d) => {
      if (round2(invoicePaid(inv) + d.amount) >= round2(inv.total_amount)) {
        await q(db.from('invoices').update({ status: 'paid' }).eq('id', inv.id));
        toast('ใบแจ้งหนี้ชำระครบแล้ว');
      }
      state.refresh();
    },
  });
}

export default {
  async render(el, { setActions }) {
    setActions(html`<button class="btn btn-primary" id="new-inv">${icon('plus')} สร้างใบแจ้งหนี้</button>`)
      .querySelector('#new-inv').addEventListener('click', (e) => act(e.currentTarget, () => openInvoiceEditor()));
    const all = await q(db.from('invoices').select(INVOICE_SELECT).order('issue_date', { ascending: false }).order('created_at', { ascending: false }).limit(2000));
    const outstanding = sum(all.filter(TABS[0].match), invoiceBalance);

    const draw = () => {
      const cur = TABS.find((x) => x.id === tab);
      const s = search.toLowerCase();
      const rows = all.filter(cur.match).filter((i) => !s || i.invoice_number.toLowerCase().includes(s) || (i.customers?.name || '').toLowerCase().includes(s));
      render(el, html`
        <div class="stats stats-3">
          <div class="stat"><div class="stat-label">ใบแจ้งหนี้ทั้งหมด</div><div class="stat-value">${all.length}</div></div>
          <div class="stat"><div class="stat-label">ค้างชำระ</div><div class="stat-value text-red">${money(outstanding)}</div></div>
          <div class="stat"><div class="stat-label">เกินกำหนด</div><div class="stat-value">${all.filter((i) => effectiveStatus(i) === 'overdue').length} ใบ</div></div>
        </div>
        <div class="toolbar">
          <div class="tabs">${TABS.map((x) => html`<button class="tab ${x.id === tab ? 'active' : ''}" data-tab="${x.id}">${x.label} <span class="count">${all.filter(x.match).length}</span></button>`)}</div>
          <div class="toolbar-right">
            <label class="search">${icon('search')}<input type="search" id="q" placeholder="เลขที่ / ชื่อลูกค้า" value="${search}"></label>
            <button class="btn" id="csv">${icon('download')} CSV</button>
          </div>
        </div>
        <div class="card"><div class="table-wrap"><table class="table">
          <thead><tr><th>เลขที่</th><th>วันที่</th><th>ลูกค้า</th><th class="num">ยอดรวม</th><th class="num">คงค้าง</th><th>สถานะ</th><th class="actions-col"></th></tr></thead>
          <tbody>${rows.length ? rows.map((i) => {
            const bal = invoiceBalance(i);
            return html`<tr class="clickable" data-id="${i.id}">
              <td><b>${i.invoice_number}</b></td>
              <td>${fdate(i.issue_date)}${i.due_date ? html`<div class="muted small">ครบ ${fdate(i.due_date)}</div>` : ''}</td>
              <td>${i.customers?.name || '-'}</td>
              <td class="num">${money(i.total_amount)}</td>
              <td class="num ${bal > 0 && i.status !== 'cancelled' ? 'text-red' : 'muted'}">${i.status === 'cancelled' ? '-' : money(Math.max(bal, 0))}</td>
              <td>${badge('invoice', effectiveStatus(i))}</td>
              <td class="actions-col">
                ${bal > 0 && !['cancelled', 'draft'].includes(i.status) ? html`<button class="btn btn-sm btn-primary" data-act="pay">รับชำระ</button>` : ''}
                ${i.status === 'draft' ? html`<button class="btn btn-sm" data-act="send">ออกใบแจ้งหนี้</button>` : ''}
                <button class="icon-btn" data-act="print" title="พิมพ์" aria-label="พิมพ์">${icon('print')}</button>
                <button class="icon-btn" data-act="delete" title="ลบ" aria-label="ลบ">${icon('trash')}</button>
              </td>
            </tr>`;
          }) : emptyRow(7, 'ไม่มีใบแจ้งหนี้ในหมวดนี้')}</tbody>
        </table></div></div>`);
      $$('[data-tab]', el).forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; draw(); }));
      const qi = $('#q', el);
      qi.addEventListener('input', debounce(() => { search = qi.value.trim(); draw(); const v = $('#q', el); v.focus(); v.setSelectionRange(v.value.length, v.value.length); }, 250));
      $('#csv', el).addEventListener('click', () => downloadCSV(`invoices-${today()}.csv`, [
        ['เลขที่', 'วันที่ออก', 'ครบกำหนด', 'ลูกค้า', 'ก่อนภาษี', 'VAT', 'ยอดรวม', 'ชำระแล้ว', 'คงค้าง', 'สถานะ'],
        ...rows.map((i) => [i.invoice_number, i.issue_date, i.due_date, i.customers?.name, num(i.subtotal), num(i.tax_amount), num(i.total_amount), invoicePaid(i), invoiceBalance(i), LABELS.invoice[effectiveStatus(i)]]),
      ]));
      $$('tr[data-id]', el).forEach((tr) => tr.addEventListener('click', (e) => {
        const inv = all.find((x) => x.id === tr.dataset.id);
        const btn = e.target.closest('[data-act]');
        if (!btn) return act(null, () => openInvoiceEditor({ id: inv.id }));
        e.stopPropagation();
        act(btn, async () => {
          if (btn.dataset.act === 'print') return printInvoice(inv.id);
          if (btn.dataset.act === 'pay') return payInvoice(inv);
          if (btn.dataset.act === 'send') {
            await q(db.from('invoices').update({ status: 'sent' }).eq('id', inv.id));
            toast('เปลี่ยนสถานะเป็น "ส่งแล้ว"');
            return state.refresh();
          }
          if (btn.dataset.act === 'delete') {
            const ok = await confirmDialog(`ลบใบแจ้งหนี้ ${inv.invoice_number}? รายการรับเงินที่ผูกไว้จะยังอยู่ในรายรับ`, { danger: true, okText: 'ลบ', title: 'ลบใบแจ้งหนี้' });
            if (!ok) return;
            await q(db.from('invoices').delete().eq('id', inv.id));
            toast('ลบใบแจ้งหนี้แล้ว');
            state.refresh();
          }
        });
      }));
    };
    draw();
  },
};
