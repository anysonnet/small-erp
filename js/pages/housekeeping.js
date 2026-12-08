import {
  db, q, html, render, icon, badge, fdatetime, formModal, confirmDialog, toast, act, emptyRow, $$, LABELS, opts,
} from '../lib.js';
import { state } from '../state.js';

const NEXT = {
  dirty: { to: 'cleaning', label: 'เริ่มทำความสะอาด' },
  cleaning: { to: 'clean', label: 'ทำเสร็จแล้ว' },
  clean: { to: 'inspected', label: 'ตรวจผ่าน' },
};

function taskForm(task, rooms, staff, defaults = {}) {
  const fields = [
    { name: 'room_id', label: 'ห้อง', type: 'select', required: true, placeholder: '— เลือกห้อง —', options: rooms.map((r) => ({ value: r.id, label: r.name })) },
    { name: 'status', label: 'สถานะ', type: 'select', options: opts(LABELS.hk) },
    { name: 'assigned_to', label: 'มอบหมายให้', type: 'select', placeholder: '— ยังไม่มอบหมาย —', options: staff.map((u) => ({ value: u.id, label: u.name || u.email })) },
    { name: 'notes', label: 'หมายเหตุ / สิ่งที่ต้องทำ', type: 'textarea', full: true, rows: 3, placeholder: 'เช่น เปลี่ยนผ้าปู, เติมน้ำดื่ม, แจ้งซ่อมก๊อกน้ำ' },
  ];
  formModal({
    title: task ? 'แก้ไขงานแม่บ้าน' : 'เพิ่มงานแม่บ้าน', fields, values: task || { status: 'dirty', ...defaults },
    onSubmit: async (d) => {
      if (['clean', 'inspected'].includes(d.status) && !task?.cleaned_at) d.cleaned_at = new Date().toISOString();
      if (task) await q(db.from('housekeeping').update(d).eq('id', task.id));
      else await q(db.from('housekeeping').insert(d));
      toast('บันทึกงานแล้ว');
      state.refresh();
    },
  });
}

let showDone = false;

export default {
  async render(el, { setActions }) {
    const since = new Date(Date.now() - 14 * 86400000).toISOString();
    const [rooms, staff, open, done] = await Promise.all([
      q(db.from('rooms').select('id,name,status').order('name')),
      q(db.from('users').select('id,name,email,role').order('name')),
      q(db.from('housekeeping').select('*, rooms(name), users(name,email)').in('status', ['dirty', 'cleaning']).order('created_at')),
      q(db.from('housekeeping').select('*, rooms(name), users(name,email)').in('status', ['clean', 'inspected']).gte('updated_at', since).order('updated_at', { ascending: false }).limit(200)),
    ]);
    setActions(html`<button class="btn btn-primary" id="add">${icon('plus')} เพิ่มงาน</button>`)
      .querySelector('#add').addEventListener('click', () => taskForm(null, rooms, staff));

    const openByRoom = new Map();
    open.forEach((t) => { if (!openByRoom.has(t.room_id)) openByRoom.set(t.room_id, t); });
    const list = showDone ? done : open;

    render(el, html`
      <h3 class="section-h">สถานะห้อง</h3>
      <div class="hk-board">${rooms.map((r) => {
        const t = openByRoom.get(r.id);
        const st = t ? t.status : 'ready';
        return html`<button class="hk-room hk-${st}" data-room="${r.id}" title="${t ? LABELS.hk[t.status] : 'พร้อมใช้งาน'}">
          <span class="hk-name">${r.name}</span>
          <span class="hk-st">${t ? LABELS.hk[t.status] : r.status === 'maintenance' ? 'ปิดซ่อม' : 'พร้อมใช้งาน'}</span>
        </button>`;
      })}</div>
      <div class="toolbar">
        <div class="tabs">
          <button class="tab ${!showDone ? 'active' : ''}" data-tab="open">งานค้าง <span class="count">${open.length}</span></button>
          <button class="tab ${showDone ? 'active' : ''}" data-tab="done">เสร็จแล้ว (14 วัน) <span class="count">${done.length}</span></button>
        </div>
      </div>
      <div class="card"><div class="table-wrap"><table class="table">
        <thead><tr><th>ห้อง</th><th>สถานะ</th><th>ผู้รับผิดชอบ</th><th>หมายเหตุ</th><th>${showDone ? 'เสร็จเมื่อ' : 'สร้างเมื่อ'}</th><th class="actions-col"></th></tr></thead>
        <tbody>${list.length ? list.map((t) => html`<tr>
          <td><b>${t.rooms?.name || '-'}</b></td>
          <td>${badge('hk', t.status)}</td>
          <td>${t.users ? t.users.name || t.users.email : html`<span class="muted">-</span>`}</td>
          <td class="wrap">${t.notes || ''}</td>
          <td class="small">${fdatetime(showDone ? (t.cleaned_at || t.updated_at) : t.created_at)}</td>
          <td class="actions-col">
            ${NEXT[t.status] ? html`<button class="btn btn-sm btn-primary" data-next="${t.id}">${NEXT[t.status].label}</button>` : ''}
            <button class="icon-btn" data-edit="${t.id}" title="แก้ไข" aria-label="แก้ไข">${icon('edit')}</button>
            <button class="icon-btn" data-del="${t.id}" title="ลบ" aria-label="ลบ">${icon('trash')}</button>
          </td>
        </tr>`) : emptyRow(6, showDone ? 'ไม่มีงานที่เสร็จในช่วงนี้' : 'ไม่มีงานค้าง ทุกห้องพร้อมใช้งาน 🎉')}</tbody>
      </table></div></div>`);

    const find = (id) => [...open, ...done].find((t) => t.id === id);
    $$('[data-tab]', el).forEach((b) => b.addEventListener('click', () => { showDone = b.dataset.tab === 'done'; state.refresh(); }));
    $$('[data-room]', el).forEach((b) => b.addEventListener('click', () => {
      const t = openByRoom.get(b.dataset.room);
      t ? taskForm(t, rooms, staff) : taskForm(null, rooms, staff, { room_id: b.dataset.room });
    }));
    $$('[data-next]', el).forEach((b) => b.addEventListener('click', () => act(b, async () => {
      const t = find(b.dataset.next);
      const to = NEXT[t.status].to;
      const patch = { status: to };
      if (to === 'clean') patch.cleaned_at = new Date().toISOString();
      if (to === 'cleaning' && !t.assigned_to && state.profile?.id) patch.assigned_to = state.profile.id;
      await q(db.from('housekeeping').update(patch).eq('id', t.id));
      toast(`${t.rooms?.name || ''}: ${LABELS.hk[to]}`);
      state.refresh();
    })));
    $$('[data-edit]', el).forEach((b) => b.addEventListener('click', () => taskForm(find(b.dataset.edit), rooms, staff)));
    $$('[data-del]', el).forEach((b) => b.addEventListener('click', () => act(b, async () => {
      if (!(await confirmDialog('ลบงานนี้?', { danger: true, okText: 'ลบ', title: 'ลบงานแม่บ้าน' }))) return;
      await q(db.from('housekeeping').delete().eq('id', b.dataset.del));
      toast('ลบงานแล้ว');
      state.refresh();
    })));
  },
};
