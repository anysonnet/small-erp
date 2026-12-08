import {
  db, q, html, render, icon, badge, money, qty, num, round2, sum, today, fdatetime, formModal, confirmDialog, toast, act,
  emptyRow, debounce, downloadCSV, $, $$, LABELS,
} from '../lib.js';
import { state } from '../state.js';

const CATEGORIES = ['ของใช้ในห้องพัก', 'ผ้าและเครื่องนอน', 'น้ำยาทำความสะอาด', 'เครื่องดื่ม/มินิบาร์', 'อาหาร', 'อะไหล่/ซ่อมบำรุง', 'เครื่องเขียน/สำนักงาน', 'อื่นๆ'];
const UNITS = ['ชิ้น', 'ขวด', 'แพ็ค', 'ม้วน', 'กล่อง', 'ถุง', 'ชุด', 'ลิตร', 'กก.'];
const isLow = (i) => num(i.current_stock) <= num(i.min_stock);

function itemForm(item = null) {
  const fields = [
    { name: 'name', label: 'ชื่อสินค้า', required: true, full: true },
    { name: 'category', label: 'หมวดหมู่', list: CATEGORIES },
    { name: 'unit', label: 'หน่วยนับ', list: UNITS },
    { name: 'min_stock', label: 'จุดสั่งซื้อ (แจ้งเตือนเมื่อเหลือไม่เกิน)', type: 'number', min: 0 },
    { name: 'cost_price', label: 'ต้นทุนต่อหน่วย (บาท)', type: 'number', min: 0, step: '0.01' },
    ...(item ? [] : [{ name: 'initial', label: 'ยอดคงเหลือเริ่มต้น', type: 'number', min: 0, skip: true, help: 'บันทึกเป็นรายการ "ปรับยอด" ในประวัติ' }]),
  ];
  formModal({
    title: item ? 'แก้ไขสินค้า' : 'เพิ่มสินค้า', fields, values: item || { min_stock: 0, unit: 'ชิ้น' },
    intro: item ? html`<p class="muted small">แก้ยอดคงเหลือได้จากปุ่ม "รับเข้า/เบิกออก" เพื่อให้มีประวัติครบ</p>` : '',
    onSubmit: async (d, form) => {
      d.min_stock = d.min_stock ?? 0;
      if (item) {
        await q(db.from('inventory_items').update(d).eq('id', item.id));
      } else {
        const created = await q(db.from('inventory_items').insert({ ...d, current_stock: 0 }).select('id').single());
        const initial = num(form.elements.initial.value);
        if (initial > 0) await q(db.from('inventory_transactions').insert({ item_id: created.id, type: 'adjust', quantity: initial, notes: 'ยอดเริ่มต้น' }));
      }
      toast('บันทึกสินค้าแล้ว');
      state.refresh();
    },
  });
}

function movementForm(item, rooms, type = 'in') {
  const fields = [
    { name: 'type', label: 'ประเภท', type: 'select', required: true, options: [
      { value: 'in', label: 'รับเข้า (+)' }, { value: 'out', label: 'เบิกออก (−)' }, { value: 'adjust', label: 'ปรับยอด (ตรวจนับ)' }] },
    { name: 'quantity', label: 'จำนวน', type: 'number', required: true, min: 0, help: ' ' },
    { name: 'room_id', label: 'เบิกไปใช้ที่ห้อง', type: 'select', placeholder: '— ไม่ระบุ —', options: rooms.map((r) => ({ value: r.id, label: r.name })), cls: 'only-out' },
    { name: 'notes', label: 'หมายเหตุ', full: true, placeholder: 'เช่น ซื้อจากร้าน..., ตรวจนับประจำเดือน' },
    { name: 'as_expense', label: 'บันทึกเป็นรายจ่ายด้วย', type: 'checkbox', skip: true, cls: 'only-in only-money', full: true },
    { name: 'expense_amount', label: 'จำนวนเงินรายจ่าย (บาท)', type: 'number', min: 0, step: '0.01', skip: true, cls: 'only-in only-exp only-money' },
  ];
  formModal({
    title: `${item.name}`, fields, values: { type, as_expense: !state.isHousekeeping },
    intro: html`<p class="muted">คงเหลือปัจจุบัน <b>${qty(item.current_stock)} ${item.unit || ''}</b></p>`,
    validate: (d) => {
      if (!(d.quantity >= 0)) return 'กรุณาใส่จำนวน';
      if (d.type !== 'adjust' && !(d.quantity > 0)) return 'จำนวนต้องมากกว่า 0';
      return null;
    },
    onMount: (form) => {
      const el = form.elements;
      const help = el.quantity.closest('.field').querySelector('.help');
      let expTouched = false;
      const update = () => {
        const t = el.type.value;
        $$('.only-out', form).forEach((f) => { f.hidden = t !== 'out'; });
        $$('.only-in', form).forEach((f) => { f.hidden = t !== 'in'; });
        $$('.only-exp', form).forEach((f) => { f.hidden = t !== 'in' || !el.as_expense.checked; });
        if (state.isHousekeeping) $$('.only-money', form).forEach((f) => { f.hidden = true; });
        const n = num(el.quantity.value);
        const after = t === 'in' ? num(item.current_stock) + n : t === 'out' ? num(item.current_stock) - n : n;
        help.textContent = el.quantity.value ? `คงเหลือหลังบันทึก: ${qty(after)} ${item.unit || ''}${after < 0 ? ' (ติดลบ!)' : ''}` : t === 'adjust' ? 'ใส่ยอดที่นับได้จริง' : '';
        if (!expTouched && item.cost_price) el.expense_amount.value = round2(n * num(item.cost_price)) || '';
      };
      ['type', 'quantity', 'as_expense'].forEach((k) => el[k].addEventListener('input', update));
      el.type.addEventListener('change', update);
      el.as_expense.addEventListener('change', update);
      el.expense_amount.addEventListener('input', () => { expTouched = true; });
      update();
    },
    onSubmit: async (d, form) => {
      const row = { item_id: item.id, type: d.type, quantity: d.quantity, notes: d.notes, room_id: d.type === 'out' ? d.room_id : null };
      await q(db.from('inventory_transactions').insert(row));
      const amount = num(form.elements.expense_amount.value);
      if (d.type === 'in' && form.elements.as_expense.checked && amount > 0) {
        await q(db.from('expenses').insert({ description: `ซื้อ ${item.name} ${qty(d.quantity)} ${item.unit || ''}`.trim(), amount, category: 'วัสดุสิ้นเปลือง', date: today() }));
      }
      toast(`${LABELS.tx[d.type]} ${item.name} แล้ว`);
      state.refresh();
    },
  });
}

let tab = 'items';
let search = '';

export default {
  async render(el, { setActions }) {
    const canManage = !state.isHousekeeping;
    if (canManage) {
      setActions(html`<button class="btn btn-primary" id="add">${icon('plus')} เพิ่มสินค้า</button>`)
        .querySelector('#add').addEventListener('click', () => itemForm());
    }
    const [items, rooms, txs] = await Promise.all([
      q(db.from('inventory_items').select('*').order('name')),
      q(db.from('rooms').select('id,name').order('name')),
      q(db.from('inventory_transactions').select('*, inventory_items(name,unit), rooms(name), users(name,email)').order('created_at', { ascending: false }).limit(300)),
    ]);
    const low = items.filter(isLow);
    const value = sum(items, (i) => Math.max(num(i.current_stock), 0) * num(i.cost_price));

    const draw = () => {
      const s = search.toLowerCase();
      const rows = (tab === 'low' ? low : items).filter((i) => !s || i.name.toLowerCase().includes(s) || (i.category || '').toLowerCase().includes(s));
      render(el, html`
        <div class="stats stats-3">
          <div class="stat"><div class="stat-label">รายการสินค้า</div><div class="stat-value">${items.length}</div></div>
          <div class="stat"><div class="stat-label">ใกล้หมด / หมด</div><div class="stat-value ${low.length ? 'text-red' : ''}">${low.length}</div></div>
          <div class="stat"><div class="stat-label">มูลค่าคงคลัง (ตามต้นทุน)</div><div class="stat-value">${money(value)}</div></div>
        </div>
        <div class="toolbar">
          <div class="tabs">
            <button class="tab ${tab === 'items' ? 'active' : ''}" data-tab="items">สินค้าทั้งหมด <span class="count">${items.length}</span></button>
            <button class="tab ${tab === 'low' ? 'active' : ''}" data-tab="low">ใกล้หมด <span class="count">${low.length}</span></button>
            <button class="tab ${tab === 'history' ? 'active' : ''}" data-tab="history">ประวัติเคลื่อนไหว</button>
          </div>
          <div class="toolbar-right">
            ${tab !== 'history' ? html`<label class="search">${icon('search')}<input type="search" id="q" placeholder="ชื่อ / หมวด" value="${search}"></label>` : ''}
            <button class="btn" id="csv">${icon('download')} CSV</button>
          </div>
        </div>
        ${tab === 'history' ? html`<div class="card"><div class="table-wrap"><table class="table">
          <thead><tr><th>เวลา</th><th>สินค้า</th><th>ประเภท</th><th class="num">จำนวน</th><th>ห้อง</th><th>หมายเหตุ</th><th>ผู้บันทึก</th></tr></thead>
          <tbody>${txs.length ? txs.map((t) => html`<tr>
            <td class="small">${fdatetime(t.created_at)}</td><td>${t.inventory_items?.name || '-'}</td><td>${badge('tx', t.type)}</td>
            <td class="num">${t.type === 'in' ? '+' : t.type === 'out' ? '−' : '='}${qty(t.quantity)} ${t.inventory_items?.unit || ''}</td>
            <td>${t.rooms?.name || '-'}</td><td class="wrap">${t.notes || ''}</td><td class="small">${t.users?.name || t.users?.email || '-'}</td>
          </tr>`) : emptyRow(7, 'ยังไม่มีการเคลื่อนไหว')}</tbody></table></div></div>`
        : html`<div class="card"><div class="table-wrap"><table class="table">
          <thead><tr><th>สินค้า</th><th>หมวด</th><th class="num">คงเหลือ</th><th class="num">จุดสั่งซื้อ</th><th class="num">ต้นทุน/หน่วย</th><th class="actions-col"></th></tr></thead>
          <tbody>${rows.length ? rows.map((i) => html`<tr>
            <td><b>${i.name}</b></td><td>${i.category || '-'}</td>
            <td class="num"><b class="${isLow(i) ? 'text-red' : 'text-green'}">${qty(i.current_stock)}</b> <span class="muted small">${i.unit || ''}</span>${isLow(i) ? html` <span class="badge badge-red">ต้องสั่ง</span>` : ''}</td>
            <td class="num">${qty(i.min_stock)}</td><td class="num">${i.cost_price != null ? money(i.cost_price) : '-'}</td>
            <td class="actions-col">
              <button class="btn btn-sm btn-primary" data-move="in" data-id="${i.id}">รับเข้า</button>
              <button class="btn btn-sm" data-move="out" data-id="${i.id}">เบิก</button>
              <button class="icon-btn" data-move="adjust" data-id="${i.id}" title="ปรับยอด" aria-label="ปรับยอด">${icon('arrows')}</button>
              ${canManage ? html`<button class="icon-btn" data-edit="${i.id}" title="แก้ไข" aria-label="แก้ไข">${icon('edit')}</button>
              <button class="icon-btn" data-del="${i.id}" title="ลบ" aria-label="ลบ">${icon('trash')}</button>` : ''}
            </td></tr>`) : emptyRow(6, tab === 'low' ? 'ไม่มีสินค้าใกล้หมด' : 'ยังไม่มีสินค้า')}</tbody></table></div></div>`}`);

      $$('[data-tab]', el).forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; draw(); }));
      const qi = $('#q', el);
      qi?.addEventListener('input', debounce(() => { search = qi.value.trim(); draw(); const v = $('#q', el); v.focus(); v.setSelectionRange(v.value.length, v.value.length); }, 250));
      $('#csv', el).addEventListener('click', () => (tab === 'history'
        ? downloadCSV(`stock-history-${today()}.csv`, [['เวลา', 'สินค้า', 'ประเภท', 'จำนวน', 'หน่วย', 'ห้อง', 'หมายเหตุ'],
          ...txs.map((t) => [t.created_at, t.inventory_items?.name, LABELS.tx[t.type], num(t.quantity), t.inventory_items?.unit, t.rooms?.name, t.notes])])
        : downloadCSV(`stock-${today()}.csv`, [['สินค้า', 'หมวด', 'คงเหลือ', 'หน่วย', 'จุดสั่งซื้อ', 'ต้นทุน/หน่วย', 'มูลค่า'],
          ...rows.map((i) => [i.name, i.category, num(i.current_stock), i.unit, num(i.min_stock), num(i.cost_price), round2(num(i.current_stock) * num(i.cost_price))])])));
      $$('[data-move]', el).forEach((b) => b.addEventListener('click', () => movementForm(items.find((i) => i.id === b.dataset.id), rooms, b.dataset.move)));
      $$('[data-edit]', el).forEach((b) => b.addEventListener('click', () => itemForm(items.find((i) => i.id === b.dataset.edit))));
      $$('[data-del]', el).forEach((b) => b.addEventListener('click', () => act(b, async () => {
        const it = items.find((i) => i.id === b.dataset.del);
        if (!(await confirmDialog(`ลบ ${it.name}? สินค้าที่มีประวัติเคลื่อนไหวจะลบไม่ได้`, { danger: true, okText: 'ลบ', title: 'ลบสินค้า' }))) return;
        await q(db.from('inventory_items').delete().eq('id', it.id));
        toast('ลบสินค้าแล้ว');
        state.refresh();
      })));
    };
    draw();
  },
};
