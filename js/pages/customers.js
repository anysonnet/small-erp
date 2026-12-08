import {
  db, q, html, render, icon, badge, money, fdate, today, sum, num, formModal, openModal, confirmDialog, toast, act,
  emptyRow, debounce, downloadCSV, $, $$, NATIONALITIES,
} from '../lib.js';
import { state } from '../state.js';
import { openBookingForm, openBooking, paidOf } from './bookings.js';

export function customerForm(c = null, { onSaved } = {}) {
  const fields = [
    { name: 'name', label: 'ชื่อ-นามสกุล', required: true, full: true },
    { name: 'phone', label: 'เบอร์โทร', type: 'tel' },
    { name: 'email', label: 'อีเมล', type: 'email' },
    { name: 'id_card', label: 'เลขบัตรประชาชน / พาสปอร์ต' },
    { name: 'nationality', label: 'สัญชาติ', list: NATIONALITIES },
  ];
  formModal({
    title: c ? 'แก้ไขข้อมูลลูกค้า' : 'เพิ่มลูกค้า', fields, values: c || { nationality: 'ไทย' },
    onSubmit: async (d) => {
      const saved = c
        ? await q(db.from('customers').update(d).eq('id', c.id).select().single())
        : await q(db.from('customers').insert(d).select().single());
      toast('บันทึกข้อมูลลูกค้าแล้ว');
      onSaved ? onSaved(saved) : state.refresh();
    },
  });
}

async function openCustomer(c) {
  const bookings = await q(db.from('bookings').select('id, check_in, check_out, status, total_amount, rooms(name), sales(amount)').eq('customer_id', c.id).order('check_in', { ascending: false }));
  const valid = bookings.filter((b) => b.status !== 'cancelled');
  const m = openModal({
    title: c.name, size: 'lg',
    body: html`
      <dl class="dl">
        <div><dt>เบอร์โทร</dt><dd>${c.phone || '-'}</dd></div>
        <div><dt>อีเมล</dt><dd>${c.email || '-'}</dd></div>
        <div><dt>เลขบัตร/พาสปอร์ต</dt><dd>${c.id_card || '-'}</dd></div>
        <div><dt>สัญชาติ</dt><dd>${c.nationality || '-'}</dd></div>
        <div><dt>จำนวนครั้งที่เข้าพัก</dt><dd>${valid.length} ครั้ง</dd></div>
        <div><dt>ยอดใช้จ่ายรวม</dt><dd><b>${money(sum(valid, 'total_amount'))}</b></dd></div>
      </dl>
      <h4 class="sub-h">ประวัติการจอง</h4>
      <div class="table-wrap"><table class="table table-sm">
        <thead><tr><th>ห้อง</th><th>เข้าพัก</th><th class="num">ราคา</th><th class="num">ชำระแล้ว</th><th>สถานะ</th></tr></thead>
        <tbody>${bookings.length ? bookings.map((b) => html`<tr class="clickable" data-b="${b.id}"><td>${b.rooms?.name || '-'}</td><td>${fdate(b.check_in)} – ${fdate(b.check_out)}</td><td class="num">${money(b.total_amount)}</td><td class="num">${money(paidOf(b))}</td><td>${badge('booking', b.status)}</td></tr>`) : emptyRow(5, 'ยังไม่มีประวัติการจอง')}</tbody>
      </table></div>
      <div class="action-bar">
        <button class="btn btn-primary" data-a="book">${icon('plus')} จองห้องให้ลูกค้านี้</button>
        <button class="btn" data-a="edit">${icon('edit')} แก้ไข</button>
        <button class="btn btn-danger-outline" data-a="delete">${icon('trash')} ลบ</button>
      </div>`,
  });
  $$('[data-b]', m.el).forEach((tr) => tr.addEventListener('click', () => { m.close(); act(null, () => openBooking(tr.dataset.b)); }));
  $$('[data-a]', m.el).forEach((btn) => btn.addEventListener('click', () => act(btn, async () => {
    if (btn.dataset.a === 'book') { m.close(); return openBookingForm({ customer_id: c.id }); }
    if (btn.dataset.a === 'edit') { m.close(); return customerForm(c); }
    const ok = await confirmDialog(`ลบลูกค้า ${c.name}? ลูกค้าที่มีประวัติการจองหรือใบแจ้งหนี้จะลบไม่ได้`, { danger: true, okText: 'ลบ', title: 'ลบลูกค้า' });
    if (!ok) return;
    await q(db.from('customers').delete().eq('id', c.id));
    toast('ลบลูกค้าแล้ว');
    m.close();
    state.refresh();
  })));
}

let search = '';

export default {
  async render(el, { setActions }) {
    setActions(html`<button class="btn btn-primary" id="add">${icon('plus')} เพิ่มลูกค้า</button>`)
      .querySelector('#add').addEventListener('click', () => customerForm());
    const all = await q(db.from('customers').select('*, bookings(id, status, total_amount, check_in)').order('created_at', { ascending: false }).limit(5000));
    const stats = (c) => {
      const v = (c.bookings || []).filter((b) => b.status !== 'cancelled');
      const last = v.map((b) => b.check_in).sort().pop();
      return { stays: v.length, spend: sum(v, 'total_amount'), last };
    };
    const draw = () => {
      const s = search.toLowerCase();
      const rows = all.filter((c) => !s || [c.name, c.phone, c.email, c.id_card].some((v) => (v || '').toLowerCase().includes(s)));
      render(el, html`
        <div class="toolbar">
          <div class="muted">ลูกค้าทั้งหมด ${all.length} ราย</div>
          <div class="toolbar-right">
            <label class="search">${icon('search')}<input type="search" id="q" placeholder="ชื่อ เบอร์ อีเมล เลขบัตร" value="${search}"></label>
            <button class="btn" id="csv">${icon('download')} CSV</button>
          </div>
        </div>
        <div class="card"><div class="table-wrap"><table class="table">
          <thead><tr><th>ชื่อ</th><th>ติดต่อ</th><th>สัญชาติ</th><th class="num">เข้าพัก</th><th class="num">ยอดใช้จ่าย</th><th>ล่าสุด</th></tr></thead>
          <tbody>${rows.length ? rows.map((c) => {
            const st = stats(c);
            return html`<tr class="clickable" data-id="${c.id}">
              <td><b>${c.name}</b>${c.id_card ? html`<div class="muted small">${c.id_card}</div>` : ''}</td>
              <td>${c.phone || '-'}<div class="muted small">${c.email || ''}</div></td>
              <td>${c.nationality || '-'}</td>
              <td class="num">${st.stays}</td>
              <td class="num">${money(st.spend)}</td>
              <td>${st.last ? fdate(st.last) : '-'}</td>
            </tr>`;
          }) : emptyRow(6, search ? 'ไม่พบลูกค้าที่ค้นหา' : 'ยังไม่มีลูกค้า')}</tbody>
        </table></div></div>`);
      const qi = $('#q', el);
      qi.addEventListener('input', debounce(() => { search = qi.value.trim(); draw(); const v = $('#q', el); v.focus(); v.setSelectionRange(v.value.length, v.value.length); }, 250));
      $('#csv', el).addEventListener('click', () => downloadCSV(`customers-${today()}.csv`, [
        ['ชื่อ', 'เบอร์โทร', 'อีเมล', 'เลขบัตร/พาสปอร์ต', 'สัญชาติ', 'จำนวนครั้งที่เข้าพัก', 'ยอดใช้จ่าย', 'เข้าพักล่าสุด'],
        ...rows.map((c) => { const st = stats(c); return [c.name, c.phone, c.email, c.id_card, c.nationality, st.stays, num(st.spend), st.last]; }),
      ]));
      $$('tr[data-id]', el).forEach((tr) => tr.addEventListener('click', () => act(null, () => openCustomer(all.find((c) => c.id === tr.dataset.id)))));
    };
    draw();
  },
};
