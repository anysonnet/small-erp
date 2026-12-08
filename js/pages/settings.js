import { db, q, html, render, icon, formFields, readForm, toast, fdate, $, $$, LABELS, opts } from '../lib.js';
import { state } from '../state.js';

const HOTEL_FIELDS = [
  { name: 'name', label: 'ชื่อโรงแรม/กิจการ', required: true, full: true },
  { name: 'address', label: 'ที่อยู่', type: 'textarea', rows: 2, full: true },
  { name: 'phone', label: 'เบอร์โทร', type: 'tel' },
  { name: 'email', label: 'อีเมล', type: 'email' },
  { name: 'tax_id', label: 'เลขประจำตัวผู้เสียภาษี' },
  { name: 'vat_rate', label: 'อัตรา VAT (%)', type: 'number', min: 0, max: 100, step: '0.01' },
  { name: 'invoice_note', label: 'ข้อความท้ายใบแจ้งหนี้ (ค่าเริ่มต้น)', type: 'textarea', rows: 2, full: true, placeholder: 'เช่น ชำระผ่านบัญชี ธ.กสิกรไทย 123-4-56789-0 ชื่อบัญชี ...' },
];

function bindForm(form, onSave) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    const missing = [...form.querySelectorAll('[required]')].find((x) => !x.value.trim());
    if (missing) { toast('กรุณากรอกข้อมูลที่จำเป็น', 'error'); missing.focus(); return; }
    btn.disabled = true;
    try { await onSave(); } catch (err) { toast(err.message, 'error'); } finally { btn.disabled = false; }
  });
}

export default {
  async render(el) {
    const [settings, staff] = await Promise.all([
      q(db.from('hotel_settings').select('*').eq('id', 1).maybeSingle()),
      q(db.from('users').select('*').order('created_at')),
    ]);
    const admin = state.isAdmin;
    const me = state.profile || {};

    render(el, html`
      <div class="grid-2 settings">
        <section class="card card-pad">
          <div class="card-h"><h3>${icon('hotel')} ข้อมูลโรงแรม</h3></div>
          <p class="muted small">ใช้แสดงบนหัวใบแจ้งหนี้/ใบเสร็จ ${admin ? '' : '· แก้ไขได้เฉพาะผู้ดูแลระบบ'}</p>
          <form id="hotel-form">
            ${formFields(HOTEL_FIELDS.map((f) => ({ ...f, disabled: !admin })), settings || {})}
            ${admin ? html`<div class="form-actions"><button type="submit" class="btn btn-primary">บันทึกข้อมูลโรงแรม</button></div>` : ''}
          </form>
        </section>

        <div class="stack">
          <section class="card card-pad">
            <div class="card-h"><h3>${icon('users')} บัญชีของฉัน</h3></div>
            <form id="me-form">
              ${formFields([
                { name: 'name', label: 'ชื่อที่แสดง', required: true },
                { name: 'email', label: 'อีเมล', disabled: true },
              ], me)}
              <div class="form-actions"><button type="submit" class="btn">บันทึกชื่อ</button></div>
            </form>
            <form id="pw-form" class="pw-form">
              ${formFields([
                { name: 'password', label: 'รหัสผ่านใหม่', type: 'password', required: true, attrs: 'minlength="8" autocomplete="new-password"' },
                { name: 'password2', label: 'ยืนยันรหัสผ่านใหม่', type: 'password', required: true, attrs: 'autocomplete="new-password"' },
              ], {})}
              <div class="form-actions"><button type="submit" class="btn">${icon('key')} เปลี่ยนรหัสผ่าน</button></div>
            </form>
          </section>

          <section class="card card-pad">
            <div class="card-h"><h3>${icon('users')} พนักงาน</h3></div>
            <div class="table-wrap"><table class="table table-sm">
              <thead><tr><th>ชื่อ</th><th>บทบาท</th><th>เพิ่มเมื่อ</th></tr></thead>
              <tbody>${staff.map((u) => html`<tr>
                <td><b>${u.name || '-'}</b><div class="muted small">${u.email}</div></td>
                <td>${admin && u.id !== me.id
                  ? html`<select data-role="${u.id}" aria-label="บทบาทของ ${u.name || u.email}">${opts(LABELS.role).map((o) => html`<option value="${o.value}" ${o.value === u.role ? 'selected' : ''}>${o.label}</option>`)}</select>`
                  : LABELS.role[u.role] || u.role}</td>
                <td class="small">${fdate(u.created_at)}</td>
              </tr>`)}</tbody>
            </table></div>
            <details class="help-box">
              <summary>วิธีเพิ่มพนักงานใหม่</summary>
              <ol>
                <li>เปิด Supabase Dashboard → <b>Authentication → Users</b></li>
                <li>กด <b>Add user → Create new user</b> ใส่อีเมลและรหัสผ่าน ติ๊ก <b>Auto Confirm User</b></li>
                <li>พนักงานจะปรากฏในรายการนี้อัตโนมัติ จากนั้นผู้ดูแลระบบกำหนดบทบาทได้ที่นี่</li>
              </ol>
              <p class="muted small">ผู้ใช้คนแรกของระบบจะได้บทบาทผู้ดูแลระบบอัตโนมัติ</p>
            </details>
          </section>
        </div>
      </div>`);

    if (admin) {
      const hf = $('#hotel-form', el);
      bindForm(hf, async () => {
        const d = readForm(hf, HOTEL_FIELDS);
        d.vat_rate = d.vat_rate ?? 0;
        const saved = await q(db.from('hotel_settings').update(d).eq('id', 1).select().single());
        state.settings = saved;
        document.getElementById('hotel-name').textContent = saved.name;
        toast('บันทึกข้อมูลโรงแรมแล้ว');
      });
    }
    const mf = $('#me-form', el);
    bindForm(mf, async () => {
      const name = mf.elements.name.value.trim();
      await q(db.from('users').update({ name }).eq('id', me.id));
      state.profile = { ...state.profile, name };
      document.getElementById('me-name').textContent = name;
      toast('บันทึกชื่อแล้ว');
      state.refresh();
    });
    const pf = $('#pw-form', el);
    bindForm(pf, async () => {
      const p1 = pf.elements.password.value; const p2 = pf.elements.password2.value;
      if (p1.length < 8) throw new Error('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');
      if (p1 !== p2) throw new Error('รหัสผ่านทั้งสองช่องไม่ตรงกัน');
      const { error } = await db.auth.updateUser({ password: p1 });
      if (error) throw new Error(error.message);
      pf.reset();
      toast('เปลี่ยนรหัสผ่านแล้ว');
    });
    $$('[data-role]', el).forEach((s) => s.addEventListener('change', async () => {
      try {
        await q(db.from('users').update({ role: s.value }).eq('id', s.dataset.role));
        toast('เปลี่ยนบทบาทแล้ว');
      } catch (err) {
        toast(err.message, 'error');
        state.refresh();
      }
    }));
  },
};
