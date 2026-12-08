import {
  db, q, html, render, icon, money, fdate, fmonth, today, monthStart, monthEnd, num, sum, formModal, confirmDialog, toast, act,
  emptyRow, debounce, downloadCSV, $, $$, LABELS, payOptions, EXPENSE_CATEGORIES,
} from '../lib.js';
import { state } from '../state.js';
import { openBooking } from './bookings.js';

const CONFIG = {
  income: {
    table: 'sales', noun: 'รายรับ', tone: 'text-green',
    select: '*, bookings(id, rooms(name), customers(name)), invoices(invoice_number)',
    fields: [
      { name: 'date', label: 'วันที่', type: 'date', required: true },
      { name: 'amount', label: 'จำนวนเงิน (บาท)', type: 'number', required: true, min: 0.01, step: '0.01' },
      { name: 'description', label: 'รายการ', required: true, full: true, placeholder: 'เช่น ค่าห้องพัก, ค่าอาหารเช้า, ค่าซักรีด' },
      { name: 'payment_method', label: 'ช่องทางรับเงิน', type: 'select', options: payOptions },
    ],
    defaults: () => ({ date: today(), payment_method: 'cash' }),
    group: (r) => LABELS.pay[r.payment_method] || r.payment_method || 'ไม่ระบุ',
    groupLabel: 'ช่องทาง',
  },
  expenses: {
    table: 'expenses', noun: 'รายจ่าย', tone: 'text-red',
    select: '*',
    fields: [
      { name: 'date', label: 'วันที่', type: 'date', required: true },
      { name: 'amount', label: 'จำนวนเงิน (บาท)', type: 'number', required: true, min: 0.01, step: '0.01' },
      { name: 'description', label: 'รายการ', required: true, full: true, placeholder: 'เช่น ค่าไฟเดือน ธ.ค.' },
      { name: 'category', label: 'หมวดหมู่', list: EXPENSE_CATEGORIES, full: true },
    ],
    defaults: () => ({ date: today() }),
    group: (r) => r.category || 'ไม่ระบุ',
    groupLabel: 'หมวดหมู่',
  },
};

export function entryForm(kind, row = null) {
  const c = CONFIG[kind];
  formModal({
    title: (row ? 'แก้ไข' : 'เพิ่ม') + c.noun, fields: c.fields, values: row || c.defaults(),
    validate: (d) => (d.amount > 0 ? null : 'จำนวนเงินต้องมากกว่า 0'),
    onSubmit: async (d) => {
      if (row) await q(db.from(c.table).update(d).eq('id', row.id));
      else await q(db.from(c.table).insert(d));
      toast('บันทึก' + c.noun + 'แล้ว');
      state.refresh();
    },
  });
}

function makePage(kind) {
  const c = CONFIG[kind];
  const ui = { month: today().slice(0, 7), search: '' };
  return {
    async render(el, { setActions }) {
      setActions(html`<button class="btn btn-primary" id="add">${icon('plus')} เพิ่ม${c.noun}</button>`)
        .querySelector('#add').addEventListener('click', () => entryForm(kind));
      const from = ui.month ? monthStart(ui.month + '-01') : '1900-01-01';
      const to = ui.month ? monthEnd(ui.month + '-01') : '2999-12-31';
      const rows = await q(db.from(c.table).select(c.select).gte('date', from).lte('date', to)
        .order('date', { ascending: false }).order('created_at', { ascending: false }).limit(5000));

      const draw = () => {
        const s = ui.search.toLowerCase();
        const list = rows.filter((r) => !s || r.description.toLowerCase().includes(s) || c.group(r).toLowerCase().includes(s));
        const total = sum(list, 'amount');
        const groups = {};
        list.forEach((r) => { const g = c.group(r); groups[g] = (groups[g] || 0) + num(r.amount); });
        const sorted = Object.entries(groups).sort((a, b) => b[1] - a[1]);
        render(el, html`
          <div class="toolbar">
            <div class="toolbar-left">
              <label class="inline-field">เดือน <input type="month" id="month" value="${ui.month}"></label>
              <button class="btn btn-sm ${ui.month ? '' : 'active'}" id="all-time">ทั้งหมด</button>
            </div>
            <div class="toolbar-right">
              <label class="search">${icon('search')}<input type="search" id="q" placeholder="ค้นหารายการ" value="${ui.search}"></label>
              <button class="btn" id="csv">${icon('download')} CSV</button>
            </div>
          </div>
          <div class="split">
            <div class="card">
              <div class="table-wrap"><table class="table">
                <thead><tr><th>วันที่</th><th>รายการ</th><th>${c.groupLabel}</th><th class="num">จำนวนเงิน</th><th class="actions-col"></th></tr></thead>
                <tbody>${list.length ? list.map((r) => html`<tr>
                  <td>${fdate(r.date)}</td>
                  <td class="wrap">${r.description}
                    ${r.bookings ? html`<div><button class="link small" data-booking="${r.bookings.id}">การจอง: ${r.bookings.rooms?.name || ''} ${r.bookings.customers?.name || ''}</button></div>` : ''}
                    ${r.invoices ? html`<div class="muted small">ใบแจ้งหนี้ ${r.invoices.invoice_number}</div>` : ''}</td>
                  <td>${c.group(r)}</td>
                  <td class="num ${c.tone}">${money(r.amount)}</td>
                  <td class="actions-col">
                    <button class="icon-btn" data-edit="${r.id}" title="แก้ไข" aria-label="แก้ไข">${icon('edit')}</button>
                    <button class="icon-btn" data-del="${r.id}" title="ลบ" aria-label="ลบ">${icon('trash')}</button>
                  </td></tr>`) : emptyRow(5, 'ไม่มี' + c.noun + 'ในช่วงนี้')}</tbody>
                ${list.length ? html`<tfoot><tr><td colspan="3">รวม ${list.length} รายการ</td><td class="num ${c.tone}"><b>${money(total)}</b></td><td></td></tr></tfoot>` : ''}
              </table></div>
            </div>
            <div class="card card-pad side-card">
              <div class="stat-label">${c.noun}รวม ${ui.month ? fmonth(ui.month) : 'ทั้งหมด'}</div>
              <div class="stat-value ${c.tone}">${money(total)}</div>
              <h4 class="sub-h">แยกตาม${c.groupLabel}</h4>
              ${sorted.length ? sorted.map(([g, v]) => html`<div class="bar-row">
                <div class="bar-label"><span>${g}</span><span>${money(v)}</span></div>
                <div class="bar"><div style="width:${total ? Math.max(2, (v / total) * 100) : 0}%"></div></div></div>`) : html`<p class="muted">-</p>`}
            </div>
          </div>`);

        $('#month', el).addEventListener('change', (e) => { ui.month = e.target.value; state.refresh(); });
        $('#all-time', el).addEventListener('click', () => { ui.month = ''; state.refresh(); });
        const qi = $('#q', el);
        qi.addEventListener('input', debounce(() => { ui.search = qi.value.trim(); draw(); const v = $('#q', el); v.focus(); v.setSelectionRange(v.value.length, v.value.length); }, 250));
        $('#csv', el).addEventListener('click', () => downloadCSV(`${kind}-${ui.month || 'all'}.csv`, [
          ['วันที่', 'รายการ', c.groupLabel, 'จำนวนเงิน'], ...list.map((r) => [r.date, r.description, c.group(r), num(r.amount)]),
        ]));
        $$('[data-booking]', el).forEach((b) => b.addEventListener('click', () => act(b, () => openBooking(b.dataset.booking))));
        $$('[data-edit]', el).forEach((b) => b.addEventListener('click', () => entryForm(kind, rows.find((r) => r.id === b.dataset.edit))));
        $$('[data-del]', el).forEach((b) => b.addEventListener('click', () => act(b, async () => {
          const r = rows.find((x) => x.id === b.dataset.del);
          if (!(await confirmDialog(`ลบ${c.noun} "${r.description}" ${money(r.amount)}?`, { danger: true, okText: 'ลบ', title: 'ลบ' + c.noun }))) return;
          await q(db.from(c.table).delete().eq('id', r.id));
          toast('ลบแล้ว');
          state.refresh();
        })));
      };
      draw();
    },
  };
}

export const incomePage = makePage('income');
export const expensePage = makePage('expenses');
