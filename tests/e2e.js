const { setup, login, go, PORT } = require('./harness.js');
const assert = require('assert');

let step = 0;
const ok = (msg) => console.log(`✔ ${++step}. ${msg}`);
const modal = '#modals .modal-backdrop:last-child';

async function fill(page, values) {
  for (const [name, v] of Object.entries(values)) {
    const el = page.locator(`${modal} [name="${name}"]`);
    const tag = await el.evaluate((e) => e.tagName + ':' + (e.type || ''));
    if (tag.startsWith('SELECT')) await el.selectOption(v);
    else if (tag.endsWith('checkbox')) { if (v) await el.check(); else await el.uncheck(); }
    else await el.fill(String(v));
    await el.dispatchEvent('change');
  }
}
async function submit(page) {
  await page.click(`${modal} button[type=submit]`);
}
async function modalClosed(page, n = 0) {
  await page.waitForFunction((n) => document.querySelectorAll('#modals .modal-backdrop').length === n, n, { timeout: 5000 });
  await page.waitForTimeout(250);
  await page.waitForFunction(() => !document.querySelector('.page .loading'));
}
async function confirmOk(page) {
  await page.click(`${modal} [data-ok]`);
}
const lastToast = (page) => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).pop());
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' });

(async () => {
  const { browser, page, errors, mock } = await setup();
  const db = mock.db;
  try {
    // anon cannot see data and sees login
    await page.goto(`http://127.0.0.1:${PORT}/index.html`);
    await page.waitForSelector('#login-form:visible');
    await page.fill('#login-email', 'owner@hotel.test'); await page.fill('#login-password', 'wrong');
    await page.click('#login-btn');
    await page.waitForSelector('#login-error:not([hidden])');
    assert.match(await page.textContent('#login-error'), /อีเมลหรือรหัสผ่านไม่ถูกต้อง/);
    ok('wrong password rejected with Thai message');

    await login(page);
    assert.match(await page.textContent('#me-name'), /จิรวัฒน์/);
    assert.match(await page.textContent('#me-role'), /ผู้ดูแลระบบ/);
    ok('login shows profile + admin role');

    // ---- rooms
    await go(page, 'rooms');
    for (const [name, type, price] of [['ห้อง 101', 'Standard', 900], ['ห้อง 102', 'Deluxe', 1500], ['ห้อง 201', 'Suite', 2500]]) {
      await page.click('#page-actions #add');
      await fill(page, { name, type, price_per_night: price });
      await submit(page); await modalClosed(page);
    }
    assert.equal(db.rooms.length, 3);
    assert.equal(await page.locator('.room-card').count(), 3);
    ok('added 3 rooms via form');

    // required-field validation
    await page.click('#page-actions #add');
    await submit(page);
    assert.match(await page.textContent(`${modal} .form-error`), /กรุณากรอก ชื่อ\/เลขห้อง/);
    await page.click(`${modal} [data-close]`); await modalClosed(page);
    ok('required validation message');

    // ---- booking with new customer
    const r101 = db.rooms.find((r) => r.name === 'ห้อง 101');
    await go(page, 'bookings');
    await page.click('#page-actions #new-booking');
    await page.waitForSelector(`${modal} [name=customer_id]`);
    assert.equal(await page.locator(`${modal} [name=customer_id]`).inputValue(), '__new');
    await fill(page, { new_name: 'สมชาย ใจดี', new_phone: '0812345678', check_in: today, check_out: addDays(today, 2), room_id: r101.id, source: 'LINE' });
    await page.waitForTimeout(300);
    assert.equal(await page.locator(`${modal} [name=total_amount]`).inputValue(), '1800');
    assert.match(await page.textContent(`${modal} .field:has([name=total_amount]) .help`), /2 คืน/);
    await submit(page); await modalClosed(page);
    assert.equal(db.bookings.length, 1); assert.equal(db.customers.length, 1);
    assert.equal(Number(db.bookings[0].total_amount), 1800);
    ok('booking + new customer created, price auto 2×900');

    // overlap is flagged before saving
    await page.click('#page-actions #new-booking');
    await page.waitForSelector(`${modal} [name=customer_id]`);
    await fill(page, { customer_id: db.customers[0].id, check_in: addDays(today, 1), check_out: addDays(today, 3) });
    await page.waitForTimeout(400);
    const optText = await page.locator(`${modal} [name=room_id] option[value="${r101.id}"]`).textContent();
    assert.match(optText, /ไม่ว่าง/);
    assert.equal(await page.locator(`${modal} [name=room_id] option[value="${r101.id}"]`).isDisabled(), true);
    // server-side overlap message (force by enabling option)
    await page.evaluate((id) => { const o = document.querySelector(`#modals [name=room_id] option[value="${id}"]`); o.disabled = false; }, r101.id);
    await fill(page, { room_id: r101.id });
    await page.evaluate((id) => { const o = document.querySelector(`#modals [name=room_id] option[value="${id}"]`); o.disabled = false; }, r101.id);
    await submit(page);
    await page.waitForSelector(`${modal} .form-error:not([hidden])`);
    assert.match(await page.textContent(`${modal} .form-error`), /มีการจองในช่วงวันดังกล่าวแล้ว/);
    await page.click(`${modal} [data-close]`); await modalClosed(page);
    assert.equal(db.bookings.length, 1);
    ok('double booking flagged in form and rejected by server with Thai message');

    // future booking for room 102 for an existing customer (used for calendar/reports)
    const r102 = db.rooms.find((r) => r.name === 'ห้อง 102');
    await page.click('#page-actions #new-booking');
    await page.waitForSelector(`${modal} [name=customer_id]`);
    await fill(page, { customer_id: db.customers[0].id, check_in: addDays(today, 5), check_out: addDays(today, 8), room_id: r102.id, guests: 2 });
    await page.waitForTimeout(300);
    await submit(page); await modalClosed(page);
    assert.equal(db.bookings.length, 2);
    assert.equal(Number(db.bookings[1].total_amount), 4500);
    ok('second booking 3×1500 = 4500');

    // ---- check-in from dashboard
    await go(page, 'dashboard');
    await page.click('[data-in]');
    await confirmOk(page); await modalClosed(page);
    assert.equal(db.bookings[0].status, 'checked_in');
    assert.equal(r101.status, 'occupied');
    ok('check-in from dashboard → room occupied');

    // ---- partial payment from booking detail
    await go(page, 'bookings');
    await page.click(`tr[data-id="${db.bookings[0].id}"] td:first-child`);
    await page.waitForSelector(`${modal} [data-a=pay]`);
    await page.click(`${modal} [data-a=pay]`);
    await page.waitForSelector(`${modal} [name=amount]`);
    assert.equal(await page.locator(`${modal} [name=amount]`).inputValue(), '1800');
    await fill(page, { amount: 500, payment_method: 'transfer' });
    await submit(page); await modalClosed(page);
    assert.equal(db.sales.length, 1); assert.equal(db.sales[0].booking_id, db.bookings[0].id);
    ok('partial payment 500 recorded against booking');

    // ---- checkout → balance payment modal
    await page.click(`tr[data-id="${db.bookings[0].id}"] [data-act=checkout]`);
    await page.waitForSelector(`${modal} [data-ok]`);
    assert.match(await page.textContent(`${modal} .confirm-text`), /ยอดค้างชำระ ฿1,300.00/);
    await confirmOk(page);
    await page.waitForSelector(`${modal} [name=amount]`);
    assert.equal(await page.locator(`${modal} [name=amount]`).inputValue(), '1300');
    await submit(page); await modalClosed(page);
    assert.equal(db.bookings[0].status, 'checked_out');
    assert.equal(r101.status, 'available');
    assert.equal(db.housekeeping.length, 1);
    assert.equal(db.sales.length, 2);
    ok('check-out → balance 1300 collected, room available, housekeeping task created');

    // ---- housekeeping flow
    await go(page, 'housekeeping');
    assert.equal(await page.locator('.hk-room.hk-dirty').count(), 1);
    await page.click('[data-next]'); await page.waitForTimeout(400);
    assert.equal(db.housekeeping[0].status, 'cleaning');
    assert.ok(db.housekeeping[0].assigned_to);
    await page.click('[data-next]'); await page.waitForTimeout(400);
    assert.equal(db.housekeeping[0].status, 'clean');
    assert.ok(db.housekeeping[0].cleaned_at);
    assert.equal(await page.locator('.hk-room.hk-dirty, .hk-room.hk-cleaning').count(), 0);
    // add a task assigned to the maid
    await page.click('#page-actions #add');
    await fill(page, { room_id: db.rooms[2].id, assigned_to: db.users[1].id, notes: 'เปลี่ยนหลอดไฟ' });
    await submit(page); await modalClosed(page);
    assert.equal(db.housekeeping.length, 2);
    ok('housekeeping dirty → cleaning → clean, new assigned task');

    // ---- inventory
    await go(page, 'inventory');
    await page.click('#page-actions #add');
    await fill(page, { name: 'สบู่ก้อน', category: 'ของใช้ในห้องพัก', unit: 'ก้อน', min_stock: 5, cost_price: 8, initial: 10 });
    await submit(page); await modalClosed(page);
    const soap = db.inventory_items[0];
    assert.equal(Number(soap.current_stock), 10);
    await page.click(`[data-move=out][data-id="${soap.id}"]`);
    await fill(page, { quantity: 7, room_id: r101.id, notes: 'เติมห้อง' });
    assert.match(await page.textContent(`${modal} .field:has([name=quantity]) .help`), /คงเหลือหลังบันทึก: 3/);
    await submit(page); await modalClosed(page);
    assert.equal(Number(soap.current_stock), 3);
    assert.equal(await page.locator('.badge:has-text("ต้องสั่ง")').count(), 1);
    await page.click(`[data-move=in][data-id="${soap.id}"]`);
    await fill(page, { quantity: 20 });
    assert.equal(await page.locator(`${modal} [name=expense_amount]`).inputValue(), '160');
    await submit(page); await modalClosed(page);
    assert.equal(Number(soap.current_stock), 23);
    assert.equal(db.expenses.length, 1); assert.equal(Number(db.expenses[0].amount), 160);
    await page.click('[data-tab=history]'); await page.waitForTimeout(150);
    assert.equal(await page.locator('.page table tbody tr').count(), 3);
    ok('inventory: initial 10, out 7 (low-stock flag), in 20 + expense 160, history 3 rows');

    // ---- invoice with VAT, payment, print
    await go(page, 'invoices');
    await page.click('#page-actions #new-inv');
    await page.waitForSelector(`${modal} #lines`);
    await fill(page, { customer_id: db.customers[0].id, booking_id: db.bookings[1].id, vat_mode: 'exclusive', status: 'sent' });
    await page.fill(`${modal} [data-k=description][data-i="0"]`, 'ค่าห้องพัก Deluxe');
    await page.fill(`${modal} [data-k=quantity][data-i="0"]`, '3');
    await page.fill(`${modal} [data-k=unit_price][data-i="0"]`, '1500');
    await page.click(`${modal} #add-line`);
    await page.fill(`${modal} [data-k=description][data-i="1"]`, 'อาหารเช้า');
    await page.fill(`${modal} [data-k=quantity][data-i="1"]`, '2');
    await page.fill(`${modal} [data-k=unit_price][data-i="1"]`, '150');
    assert.match(await page.textContent(`${modal} #totals`), /฿4,800.00[\s\S]*฿336.00[\s\S]*฿5,136.00/);
    await submit(page); await modalClosed(page);
    const inv = db.invoices[0];
    assert.equal(inv.invoice_number, 'INV-2612-0001');
    assert.equal(Number(inv.total_amount), 5136); assert.equal(Number(inv.tax_amount), 336);
    assert.equal(db.invoice_items.length, 2);
    ok('invoice INV-2612-0001: 2 lines, VAT 7% exclusive = 5,136');

    // edit invoice: re-open shows VAT mode preserved and lines
    await page.click(`tr[data-id="${inv.id}"] td:first-child`);
    await page.waitForSelector(`${modal} #lines tr`);
    assert.equal(await page.locator(`${modal} [name=vat_mode]`).inputValue(), 'exclusive');
    assert.equal(await page.locator(`${modal} #lines tr`).count(), 2);
    await page.click(`${modal} [data-del="1"]`);
    await submit(page); await modalClosed(page);
    assert.equal(db.invoice_items.length, 1); assert.equal(Number(inv.total_amount), 4815);
    ok('invoice edit: VAT mode restored, line removed, total 4,815');

    await page.click(`tr[data-id="${inv.id}"] [data-act=pay]`);
    await page.waitForSelector(`${modal} [name=amount]`);
    assert.equal(await page.locator(`${modal} [name=amount]`).inputValue(), '4815');
    await submit(page); await modalClosed(page);
    assert.equal(inv.status, 'paid');
    const pay = db.sales.find((s) => s.invoice_id === inv.id);
    assert.equal(pay.booking_id, db.bookings[1].id);
    await page.click(`tr[data-id="${inv.id}"] [data-act=print]`);
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => window.__printed), 1);
    assert.match(await page.textContent('#print-root'), /Life Hotel[\s\S]*ใบเสร็จรับเงิน[\s\S]*INV-2612-0001/);
    ok('invoice paid in full → status paid, payment linked to booking, print renders receipt');

    // booking detail now reflects invoice payment as paid
    await go(page, 'bookings');
    const row2 = page.locator(`tr[data-id="${db.bookings[1].id}"]`);
    assert.match(await row2.textContent(), /ชำระครบ/);
    ok('booking balance accounts for invoice payment');

    // ---- income / expenses
    await go(page, 'income');
    assert.equal(await page.locator('.page table tbody tr').count(), 3);
    assert.match(await page.textContent('.side-card'), /฿6,615.00/);
    await go(page, 'expenses');
    await page.click('#page-actions #add');
    await fill(page, { amount: 3200, description: 'ค่าไฟฟ้า', category: 'ค่าไฟฟ้า' });
    await submit(page); await modalClosed(page);
    assert.equal(db.expenses.length, 2);
    await page.click(`[data-del="${db.expenses[1].id}"]`);
    await confirmOk(page); await modalClosed(page);
    assert.equal(db.expenses.length, 1);
    ok('income totals 6,615; expense add + delete');

    // ---- reports
    await go(page, 'reports');
    const stats = await page.textContent('.stats-4');
    assert.match(stats, /฿6,615.00/); assert.match(stats, /฿160.00/); assert.match(stats, /฿6,455.00/);
    assert.ok(await page.locator('.chart-col').count() >= 28);
    ok('reports: income 6,615 / expense 160 / profit 6,455, daily chart');

    // ---- customers
    await go(page, 'customers');
    await page.click('tr[data-id] td:first-child');
    await page.waitForSelector(`${modal} [data-a=delete]`);
    assert.match(await page.textContent(modal), /2 ครั้ง/);
    await page.click(`${modal} [data-a=delete]`);
    await confirmOk(page);
    await page.waitForTimeout(500);
    assert.match(await lastToast(page), /ลบหรือแก้ไขไม่ได้/);
    assert.equal(db.customers.length, 1);
    await page.keyboard.press('Escape'); await modalClosed(page);
    ok('customer detail; delete blocked (has bookings) with friendly message');

    // ---- calendar
    await go(page, 'calendar');
    assert.ok(await page.locator('.cal-bar').count() >= 2);
    await page.click(`.cal-cell[data-room="${db.rooms[2].id}"][data-date="${addDays(today, 3)}"]`);
    await page.waitForSelector(`${modal} [name=room_id]`);
    assert.equal(await page.locator(`${modal} [name=room_id]`).inputValue(), db.rooms[2].id);
    assert.equal(await page.locator(`${modal} [name=check_in]`).inputValue(), addDays(today, 3));
    await page.keyboard.press('Escape'); await modalClosed(page);
    ok('calendar shows bookings; empty cell opens booking prefilled');

    // ---- rooms: delete room with bookings blocked, maintenance toggle
    await go(page, 'rooms');
    await page.click(`[data-act=maint][data-id="${db.rooms[2].id}"]`); await page.waitForTimeout(400);
    assert.equal(db.rooms[2].status, 'maintenance');
    await page.click(`[data-act=delete][data-id="${r101.id}"]`); await confirmOk(page); await page.waitForTimeout(400);
    assert.match(await lastToast(page), /ลบหรือแก้ไขไม่ได้/);
    ok('room maintenance toggle; delete room with history blocked');

    // ---- settings
    await go(page, 'settings');
    await page.fill('#hotel-form [name=address]', '123 ร่องขุ่น เชียงราย');
    await page.fill('#hotel-form [name=tax_id]', '0105555555555');
    await page.click('#hotel-form button[type=submit]'); await page.waitForTimeout(400);
    assert.equal(db.hotel_settings[0].tax_id, '0105555555555');
    await page.selectOption(`[data-role="${db.users[1].id}"]`, 'housekeeping'); await page.waitForTimeout(400);
    assert.equal(db.users[1].role, 'housekeeping');
    await page.fill('#pw-form [name=password]', 'newpass123'); await page.fill('#pw-form [name=password2]', 'newpass12');
    await page.click('#pw-form button[type=submit]'); await page.waitForTimeout(300);
    assert.match(await lastToast(page), /ไม่ตรงกัน/);
    ok('settings: hotel info saved, role changed, password mismatch caught');

    // ---- XSS: names are escaped
    db.customers[0].name = '<img src=x onerror="window.__xss=1">';
    await go(page, 'customers');
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    assert.match(await page.textContent('table'), /<img src=x/);
    ok('HTML in data is escaped (no XSS)');

    // ---- non-admin cannot edit hotel settings
    await page.click('#logout-btn');
    await page.waitForSelector('#login-form:visible');
    await login(page, 'maid@hotel.test', 'pass1234');
    // maid has the housekeeping role (set in step 22): sees only her menus
    assert.match(await page.textContent('#page-title'), /แม่บ้าน/);
    const navItems = await page.locator('#nav .nav-item').allTextContents();
    assert.deepEqual(navItems.map((s) => s.trim()), ['แม่บ้าน', 'สต็อกสินค้า', 'ตั้งค่า']);
    await page.evaluate(() => { location.hash = '#/income'; });
    await page.waitForTimeout(500);
    assert.match(await page.textContent('#page-title'), /แม่บ้าน/);
    assert.equal(await page.evaluate(() => location.hash), '#/housekeeping');
    await go(page, 'inventory');
    assert.equal(await page.locator('#page-actions #add').count(), 0);
    assert.equal(await page.locator('[data-edit]').count(), 0);
    await page.click(`[data-move=out][data-id="${soap.id}"]`);
    assert.equal(await page.locator(`${modal} [name=as_expense]`).isVisible(), false);
    await page.click(`${modal} [name=type]`);
    await fill(page, { type: 'in' });
    assert.equal(await page.locator(`${modal} [name=as_expense]`).isVisible(), false);
    await fill(page, { type: 'out', quantity: 2, room_id: r101.id });
    await submit(page); await modalClosed(page);
    assert.equal(Number(soap.current_stock), 21);
    assert.equal(db.expenses.length, 1);
    await go(page, 'settings');
    assert.equal(await page.locator('#hotel-form [name=name]').isDisabled(), true);
    assert.equal(await page.locator('[data-role]').count(), 0);
    ok('housekeeping role: only housekeeping/stock/settings menus, redirected from income, can record stock use, no money fields');
  } catch (e) {
    console.error('✘ FAILED after step', step, '\n', e);
    await page.screenshot({ path: __dirname + '/fail.png' });
    process.exitCode = 1;
  }
  console.log('browser errors:', errors);
  await browser.close();
})();
