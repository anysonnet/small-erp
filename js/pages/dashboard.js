import {
  db, q, html, render, icon, badge, money, fdate, today, monthStart, monthEnd, num, sum, qty, act, $$, LABELS, fmonth,
} from '../lib.js';
import { state } from '../state.js';
import { BOOKING_SELECT, openBookingForm, openBooking, checkIn, checkOut, balanceOf } from './bookings.js';
import { entryForm } from './finance.js';
import { invoiceBalance, effectiveStatus } from './invoices.js';

export default {
  async render(el, { setActions }) {
    const t = today();
    const ms = monthStart(t); const me = monthEnd(t);
    setActions(html`<button class="btn btn-primary" id="new-booking">${icon('plus')} จองห้องพัก</button>`)
      .querySelector('#new-booking').addEventListener('click', (e) => act(e.currentTarget, () => openBookingForm()));

    const [rooms, current, sales, expenses, items, hk, invs] = await Promise.all([
      q(db.from('rooms').select('id,name,status').order('name')),
      q(db.from('bookings').select(BOOKING_SELECT).in('status', ['confirmed', 'checked_in']).lte('check_in', t).order('check_in')),
      q(db.from('sales').select('amount,date').gte('date', ms).lte('date', me)),
      q(db.from('expenses').select('amount,date').gte('date', ms).lte('date', me)),
      q(db.from('inventory_items').select('id,name,current_stock,min_stock,unit')),
      q(db.from('housekeeping').select('id, status, rooms(name)').in('status', ['dirty', 'cleaning'])),
      q(db.from('invoices').select('id, invoice_number, status, due_date, total_amount, customers(name), sales(amount), bookings(sales(amount, invoice_id))').in('status', ['sent', 'overdue'])),
    ]);

    const arrivals = current.filter((b) => b.status === 'confirmed');
    const inHouse = current.filter((b) => b.status === 'checked_in');
    const departures = inHouse.filter((b) => b.check_out <= t);
    const occupied = rooms.filter((r) => r.status === 'occupied').length;
    const sellable = rooms.filter((r) => r.status !== 'maintenance').length;
    const available = rooms.filter((r) => r.status === 'available').length;
    const income = sum(sales, 'amount');
    const expense = sum(expenses, 'amount');
    const todayIncome = sum(sales.filter((s) => s.date === t), 'amount');
    const lowStock = items.filter((i) => num(i.current_stock) <= num(i.min_stock));
    const unpaid = invs.map((i) => ({ ...i, bal: invoiceBalance(i) })).filter((i) => i.bal > 0);
    const occ = sellable ? Math.round((occupied / sellable) * 100) : 0;

    const bookingRow = (b, kind) => html`<li class="list-row" data-open="${b.id}">
      <div><b>${b.customers?.name || '-'}</b> <span class="muted">· ${b.rooms?.name || '-'}</span>
        <div class="muted small">${fdate(b.check_in)} – ${fdate(b.check_out)} ${balanceOf(b) > 0 ? html`· <span class="text-red">ค้าง ${money(balanceOf(b))}</span>` : ''}</div></div>
      <button class="btn btn-sm btn-primary" data-${kind}="${b.id}">${kind === 'in' ? 'เช็คอิน' : 'เช็คเอาท์'}</button>
    </li>`;

    render(el, html`
      <div class="greeting">
        <div>
          <div class="greeting-h">สวัสดี ${state.profile?.name || ''}</div>
          <div class="muted">${fdate(t, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
        </div>
        <div class="quick">
          <button class="btn" data-quick="income">${icon('income')} รับเงิน</button>
          <button class="btn" data-quick="expenses">${icon('expense')} จ่ายเงิน</button>
        </div>
      </div>

      <div class="stats stats-4">
        <a class="stat link-card" href="#/rooms"><div class="stat-label">อัตราเข้าพักวันนี้</div><div class="stat-value text-blue">${occ}%</div><div class="stat-foot">${occupied}/${sellable} ห้อง · ว่าง ${available}</div></a>
        <a class="stat link-card" href="#/income"><div class="stat-label">รายรับวันนี้</div><div class="stat-value text-green">${money(todayIncome)}</div><div class="stat-foot">เดือนนี้ ${money(income)}</div></a>
        <a class="stat link-card" href="#/expenses"><div class="stat-label">รายจ่าย${fmonth(t.slice(0, 7))}</div><div class="stat-value text-red">${money(expense)}</div><div class="stat-foot">กำไร ${money(income - expense)}</div></a>
        <a class="stat link-card" href="#/invoices"><div class="stat-label">ค้างรับ (ใบแจ้งหนี้)</div><div class="stat-value">${money(sum(unpaid, 'bal'))}</div><div class="stat-foot">${unpaid.length} ใบ</div></a>
      </div>

      <div class="grid-2">
        <section class="card card-pad">
          <div class="card-h"><h3>${icon('login')} เช็คอินวันนี้</h3><span class="count">${arrivals.length}</span></div>
          ${arrivals.length ? html`<ul class="list">${arrivals.map((b) => bookingRow(b, 'in'))}</ul>` : html`<p class="muted">ไม่มีแขกที่รอเช็คอิน</p>`}
        </section>
        <section class="card card-pad">
          <div class="card-h"><h3>${icon('logout')} เช็คเอาท์วันนี้</h3><span class="count">${departures.length}</span></div>
          ${departures.length ? html`<ul class="list">${departures.map((b) => bookingRow(b, 'out'))}</ul>` : html`<p class="muted">ไม่มีแขกที่ต้องเช็คเอาท์</p>`}
        </section>
        <section class="card card-pad">
          <div class="card-h"><h3>${icon('users')} แขกที่พักอยู่</h3><span class="count">${inHouse.length}</span></div>
          ${inHouse.length ? html`<ul class="list">${inHouse.map((b) => html`<li class="list-row" data-open="${b.id}"><div><b>${b.rooms?.name}</b> · ${b.customers?.name}<div class="muted small">ออก ${fdate(b.check_out)}</div></div>${balanceOf(b) > 0 ? html`<span class="text-red small">ค้าง ${money(balanceOf(b))}</span>` : ''}</li>`)}</ul>` : html`<p class="muted">ยังไม่มีแขกเข้าพัก</p>`}
        </section>
        <section class="card card-pad">
          <div class="card-h"><h3>${icon('sparkle')} ห้องรอทำความสะอาด</h3><a href="#/housekeeping" class="small">ดูทั้งหมด</a></div>
          ${hk.length ? html`<div class="chips">${hk.map((h) => html`<span class="chip chip-${h.status}">${h.rooms?.name} · ${LABELS.hk[h.status]}</span>`)}</div>` : html`<p class="muted">ทุกห้องสะอาดพร้อมใช้งาน</p>`}
        </section>
        <section class="card card-pad">
          <div class="card-h"><h3>${icon('box')} สินค้าใกล้หมด</h3><a href="#/inventory" class="small">ไปที่สต็อก</a></div>
          ${lowStock.length ? html`<ul class="list">${lowStock.slice(0, 8).map((i) => html`<li class="list-row"><span>${i.name}</span><span class="text-red">${qty(i.current_stock)} ${i.unit || ''} <span class="muted small">(ขั้นต่ำ ${qty(i.min_stock)})</span></span></li>`)}</ul>` : html`<p class="muted">สต็อกเพียงพอทุกรายการ</p>`}
        </section>
        <section class="card card-pad">
          <div class="card-h"><h3>${icon('invoice')} ใบแจ้งหนี้ค้างชำระ</h3><a href="#/invoices" class="small">ดูทั้งหมด</a></div>
          ${unpaid.length ? html`<ul class="list">${unpaid.slice(0, 8).map((i) => html`<li class="list-row"><div>${i.invoice_number} <span class="muted">· ${i.customers?.name || '-'}</span></div><span>${money(i.bal)} ${badge('invoice', effectiveStatus(i))}</span></li>`)}</ul>` : html`<p class="muted">ไม่มีใบแจ้งหนี้ค้างชำระ</p>`}
        </section>
      </div>
      ${!rooms.length ? html`<div class="alert alert-info">${icon('alert')}<div>เริ่มต้นใช้งาน: เพิ่มห้องพักที่เมนู <a href="#/rooms">ห้องพัก</a> และตั้งค่าข้อมูลโรงแรมที่ <a href="#/settings">ตั้งค่า</a></div></div>` : ''}`);

    $$('[data-quick]', el).forEach((b) => b.addEventListener('click', () => entryForm(b.dataset.quick)));
    $$('[data-open]', el).forEach((li) => li.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      act(null, () => openBooking(li.dataset.open));
    }));
    $$('[data-in], [data-out]', el).forEach((btn) => btn.addEventListener('click', () => act(btn, async () => {
      const b = current.find((x) => x.id === (btn.dataset.in || btn.dataset.out));
      const done = btn.dataset.in ? await checkIn(b) : await checkOut(b);
      if (done) state.refresh();
    })));
  },
};
