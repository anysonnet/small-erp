import {
  db, q, html, render, icon, badge, money, fdate, today, formModal, confirmDialog, toast, act, $$,
  LABELS, ROOM_TYPES, opts,
} from '../lib.js';
import { state } from '../state.js';
import { openBookingForm, openBooking } from './bookings.js';

export function roomForm(room = null) {
  const fields = [
    { name: 'name', label: 'ชื่อ/เลขห้อง', required: true, placeholder: 'เช่น ห้อง 101' },
    { name: 'type', label: 'ประเภทห้อง', list: ROOM_TYPES, placeholder: 'เช่น Deluxe' },
    { name: 'price_per_night', label: 'ราคาต่อคืน (บาท)', type: 'number', required: true, min: 0, step: '0.01' },
    { name: 'capacity', label: 'รองรับ (คน)', type: 'number', min: 1, step: 1 },
    { name: 'status', label: 'สถานะ', type: 'select', options: opts(LABELS.room) },
    { name: 'description', label: 'รายละเอียด / สิ่งอำนวยความสะดวก', type: 'textarea', full: true, rows: 2 },
  ];
  formModal({
    title: room ? 'แก้ไขห้องพัก' : 'เพิ่มห้องพัก', fields,
    values: room || { capacity: 2, status: 'available' },
    onSubmit: async (d) => {
      if (room) await q(db.from('rooms').update(d).eq('id', room.id));
      else await q(db.from('rooms').insert(d));
      toast(room ? 'บันทึกห้องแล้ว' : 'เพิ่มห้องแล้ว');
      state.refresh();
    },
  });
}

export default {
  async render(el, { setActions }) {
    setActions(html`<button class="btn btn-primary" id="add">${icon('plus')} เพิ่มห้อง</button>`)
      .querySelector('#add').addEventListener('click', () => roomForm());
    const t = today();
    const [rooms, active, hk] = await Promise.all([
      q(db.from('rooms').select('*').order('name')),
      q(db.from('bookings').select('id, room_id, status, check_in, check_out, customers(name)').in('status', ['confirmed', 'checked_in']).gte('check_out', t).order('check_in')),
      q(db.from('housekeeping').select('room_id, status').in('status', ['dirty', 'cleaning'])),
    ]);
    const dirty = new Map(hk.map((h) => [h.room_id, h.status]));
    const counts = { available: 0, occupied: 0, maintenance: 0 };
    rooms.forEach((r) => { counts[r.status] = (counts[r.status] || 0) + 1; });

    render(el, html`
      <div class="stats stats-4">
        <div class="stat"><div class="stat-label">ห้องทั้งหมด</div><div class="stat-value">${rooms.length}</div></div>
        <div class="stat"><div class="stat-label">ว่าง</div><div class="stat-value text-green">${counts.available}</div></div>
        <div class="stat"><div class="stat-label">มีผู้เข้าพัก</div><div class="stat-value text-blue">${counts.occupied}</div></div>
        <div class="stat"><div class="stat-label">ปิดซ่อม</div><div class="stat-value muted">${counts.maintenance}</div></div>
      </div>
      ${rooms.length ? html`<div class="room-grid">${rooms.map((r) => {
        const inHouse = active.find((b) => b.room_id === r.id && b.status === 'checked_in');
        const next = active.find((b) => b.room_id === r.id && b.status === 'confirmed');
        return html`<div class="room-card room-${r.status}">
          <div class="room-top">
            <div><div class="room-name">${r.name}</div><div class="muted small">${r.type || '-'} · ${r.capacity || 2} คน</div></div>
            ${badge('room', r.status)}
          </div>
          <div class="room-price">${money(r.price_per_night)} <span class="muted small">/ คืน</span></div>
          ${dirty.has(r.id) ? html`<div class="room-note text-red">${icon('sparkle')} ${LABELS.hk[dirty.get(r.id)]}</div>` : ''}
          ${inHouse ? html`<button class="room-note link" data-booking="${inHouse.id}">${icon('users')} ${inHouse.customers?.name || ''} · ออก ${fdate(inHouse.check_out)}</button>` : ''}
          ${next ? html`<button class="room-note link" data-booking="${next.id}">${icon('calendar')} จองถัดไป ${fdate(next.check_in)} · ${next.customers?.name || ''}</button>` : ''}
          ${r.description ? html`<div class="room-desc muted small">${r.description}</div>` : ''}
          <div class="room-actions">
            <button class="btn btn-sm btn-primary" data-act="book" data-id="${r.id}">จอง</button>
            ${r.status === 'maintenance'
              ? html`<button class="btn btn-sm" data-act="open" data-id="${r.id}">เปิดใช้งาน</button>`
              : r.status === 'available' ? html`<button class="btn btn-sm" data-act="maint" data-id="${r.id}">ปิดซ่อม</button>` : ''}
            <button class="icon-btn" data-act="edit" data-id="${r.id}" title="แก้ไข" aria-label="แก้ไข">${icon('edit')}</button>
            <button class="icon-btn" data-act="delete" data-id="${r.id}" title="ลบ" aria-label="ลบ">${icon('trash')}</button>
          </div>
        </div>`;
      })}</div>` : html`<div class="empty-state">${icon('bed', 'big')}<p>ยังไม่มีห้องพัก</p><button class="btn btn-primary" id="add2">${icon('plus')} เพิ่มห้องแรก</button></div>`}`);

    el.querySelector('#add2')?.addEventListener('click', () => roomForm());
    $$('[data-booking]', el).forEach((b) => b.addEventListener('click', () => act(b, () => openBooking(b.dataset.booking))));
    $$('[data-act]', el).forEach((btn) => btn.addEventListener('click', () => act(btn, async () => {
      const r = rooms.find((x) => x.id === btn.dataset.id);
      switch (btn.dataset.act) {
        case 'book': return openBookingForm({ room_id: r.id });
        case 'edit': return roomForm(r);
        case 'maint':
        case 'open':
          await q(db.from('rooms').update({ status: btn.dataset.act === 'maint' ? 'maintenance' : 'available' }).eq('id', r.id));
          toast(btn.dataset.act === 'maint' ? `ปิดซ่อม ${r.name}` : `เปิดใช้งาน ${r.name}`);
          return state.refresh();
        case 'delete': {
          const ok = await confirmDialog(`ลบ ${r.name}? ห้องที่มีประวัติการจองจะลบไม่ได้ (ให้ตั้งเป็น "ปิดซ่อม" แทน)`, { danger: true, okText: 'ลบ', title: 'ลบห้องพัก' });
          if (!ok) return;
          await q(db.from('rooms').delete().eq('id', r.id));
          toast('ลบห้องแล้ว');
          return state.refresh();
        }
      }
    })));
  },
};
