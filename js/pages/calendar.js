import { db, q, html, render, icon, today, addDays, diffDays, fdate, act, $, $$, LABELS } from '../lib.js';
import { state } from '../state.js';
import { openBookingForm, openBooking } from './bookings.js';

const DAYS = 14;
let start = null;

export default {
  async render(el, { setActions }) {
    const t = today();
    if (!start) start = addDays(t, -1);
    const end = addDays(start, DAYS);
    setActions(html`<button class="btn btn-primary" id="new-booking">${icon('plus')} จองห้องพัก</button>`)
      .querySelector('#new-booking').addEventListener('click', (e) => act(e.currentTarget, () => openBookingForm()));

    const [rooms, bookings] = await Promise.all([
      q(db.from('rooms').select('id,name,type,status').order('name')),
      q(db.from('bookings').select('id, room_id, check_in, check_out, status, customers(name)')
        .neq('status', 'cancelled').lt('check_in', end).gt('check_out', start)),
    ]);
    const days = Array.from({ length: DAYS }, (_, i) => addDays(start, i));
    const occupiedPerDay = days.map((d) => bookings.filter((b) => b.check_in <= d && b.check_out > d).length);

    render(el, html`
      <div class="toolbar">
        <div class="toolbar-left">
          <button class="btn btn-sm" id="prev" aria-label="ก่อนหน้า">${icon('chevronLeft')}</button>
          <button class="btn btn-sm" id="today">วันนี้</button>
          <button class="btn btn-sm" id="next" aria-label="ถัดไป">${icon('chevronRight')}</button>
          <input type="date" id="jump" value="${start}" aria-label="ไปที่วันที่">
          <span class="muted">${fdate(start, { day: 'numeric', month: 'short' })} – ${fdate(addDays(end, -1), { day: 'numeric', month: 'short', year: 'numeric' })}</span>
        </div>
        <div class="legend">
          <span><i class="lg lg-confirmed"></i>${LABELS.booking.confirmed}</span>
          <span><i class="lg lg-checked_in"></i>${LABELS.booking.checked_in}</span>
          <span><i class="lg lg-checked_out"></i>${LABELS.booking.checked_out}</span>
        </div>
      </div>
      ${rooms.length ? html`<div class="card cal-wrap"><div class="cal" style="grid-template-columns: 110px repeat(${DAYS}, minmax(48px, 1fr)); grid-template-rows: auto repeat(${rooms.length + 1}, 44px);">
        <div class="cal-corner" style="grid-row:1;grid-column:1">ห้อง</div>
        ${days.map((d, i) => {
          const dt = new Date(d + 'T00:00:00Z');
          const wd = dt.getUTCDay();
          return html`<div class="cal-day ${d === t ? 'is-today' : ''} ${wd === 0 || wd === 6 ? 'is-weekend' : ''}" style="grid-row:1;grid-column:${i + 2}">
            <span>${dt.toLocaleDateString('th-TH', { weekday: 'short', timeZone: 'UTC' })}</span><b>${dt.getUTCDate()}</b></div>`;
        })}
        ${rooms.map((r, ri) => html`
          <div class="cal-room ${r.status === 'maintenance' ? 'is-maint' : ''}" style="grid-row:${ri + 2};grid-column:1"><b>${r.name}</b><span>${r.status === 'maintenance' ? 'ปิดซ่อม' : r.type || ''}</span></div>
          ${days.map((d, i) => html`<button class="cal-cell ${d === t ? 'is-today' : ''} ${d < t ? 'is-past' : ''}" style="grid-row:${ri + 2};grid-column:${i + 2}" data-room="${r.id}" data-date="${d}" aria-label="จอง ${r.name} วันที่ ${fdate(d)}" ${d < t ? 'disabled' : ''}></button>`)}`)}
        ${bookings.map((b) => {
          const ri = rooms.findIndex((r) => r.id === b.room_id);
          if (ri < 0) return '';
          const s = Math.max(0, diffDays(start, b.check_in));
          const e = Math.min(DAYS, diffDays(start, b.check_out));
          if (e <= s) return '';
          return html`<button class="cal-bar bar-${b.status} ${b.check_in < start ? 'cut-left' : ''} ${b.check_out > end ? 'cut-right' : ''}"
            style="grid-row:${ri + 2};grid-column:${s + 2} / ${e + 2}" data-booking="${b.id}"
            title="${b.customers?.name || ''} · ${fdate(b.check_in)}–${fdate(b.check_out)} · ${LABELS.booking[b.status]}">${b.customers?.name || '-'}</button>`;
        })}
        <div class="cal-room cal-total" style="grid-row:${rooms.length + 2};grid-column:1">จองแล้ว</div>
        ${occupiedPerDay.map((n, i) => html`<div class="cal-total-cell" style="grid-row:${rooms.length + 2};grid-column:${i + 2}">${n}/${rooms.length}</div>`)}
      </div></div>
      <p class="muted small">คลิกช่องว่างเพื่อจองห้องในวันนั้น · คลิกแถบการจองเพื่อดูรายละเอียด</p>`
      : html`<div class="empty-state">${icon('bed', 'big')}<p>ยังไม่มีห้องพัก</p><a class="btn btn-primary" href="#/rooms">เพิ่มห้องพัก</a></div>`}`);

    const move = (n) => { start = addDays(start, n); state.refresh(); };
    $('#prev', el).addEventListener('click', () => move(-7));
    $('#next', el).addEventListener('click', () => move(7));
    $('#today', el).addEventListener('click', () => { start = addDays(t, -1); state.refresh(); });
    $('#jump', el).addEventListener('change', (e) => { if (e.target.value) { start = e.target.value; state.refresh(); } });
    $$('.cal-cell', el).forEach((c) => c.addEventListener('click', () => act(c, () => openBookingForm({ room_id: c.dataset.room, check_in: c.dataset.date }))));
    $$('.cal-bar', el).forEach((b) => b.addEventListener('click', () => act(b, () => openBooking(b.dataset.booking))));
  },
};
