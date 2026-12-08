import {
  db, q, html, render, icon, money, fdate, fmonth, today, addDays, diffDays, monthStart, monthEnd, num, sum, round2,
  downloadCSV, $, $$, LABELS,
} from '../lib.js';
import { state } from '../state.js';

let range = null;

function presets() {
  const t = today();
  const lastMonth = addDays(monthStart(t), -1);
  return [
    { id: 'this-month', label: 'เดือนนี้', from: monthStart(t), to: monthEnd(t) },
    { id: 'last-month', label: 'เดือนก่อน', from: monthStart(lastMonth), to: lastMonth },
    { id: 'last-30', label: '30 วันล่าสุด', from: addDays(t, -29), to: t },
    { id: 'this-year', label: 'ปีนี้', from: t.slice(0, 4) + '-01-01', to: t.slice(0, 4) + '-12-31' },
  ];
}

function groupSum(rows, key, val = 'amount') {
  const m = {};
  rows.forEach((r) => { const k = key(r); m[k] = (m[k] || 0) + num(typeof val === 'function' ? val(r) : r[val]); });
  return Object.entries(m).sort((a, b) => b[1] - a[1]);
}

function barList(entries, total, tone) {
  if (!entries.length) return html`<p class="muted">ไม่มีข้อมูล</p>`;
  return entries.map(([k, v]) => html`<div class="bar-row">
    <div class="bar-label"><span>${k}</span><span>${money(v)} <span class="muted small">${total ? Math.round((v / total) * 100) : 0}%</span></span></div>
    <div class="bar bar-${tone}"><div style="width:${total ? Math.max(1.5, (v / total) * 100) : 0}%"></div></div></div>`);
}

export default {
  async render(el, { setActions }) {
    if (!range) range = { ...presets()[0] };
    const { from, to } = range;
    const toExcl = addDays(to, 1);
    const [sales, expenses, bookings, rooms] = await Promise.all([
      q(db.from('sales').select('amount, date, payment_method').gte('date', from).lte('date', to)),
      q(db.from('expenses').select('amount, date, category').gte('date', from).lte('date', to)),
      q(db.from('bookings').select('id, room_id, check_in, check_out, total_amount, source, status, rooms(name)').neq('status', 'cancelled').lt('check_in', toExcl).gt('check_out', from)),
      q(db.from('rooms').select('id, name')),
    ]);

    const days = diffDays(from, toExcl);
    const income = sum(sales, 'amount');
    const expense = sum(expenses, 'amount');
    const profit = income - expense;
    // Room-night figures counted only for nights inside the range, revenue pro-rated per night
    const stays = bookings.map((b) => {
      const n = diffDays(b.check_in, b.check_out);
      const s = b.check_in > from ? b.check_in : from;
      const e = b.check_out < toExcl ? b.check_out : toExcl;
      const nightsIn = Math.max(0, diffDays(s, e));
      return { ...b, nightsIn, revIn: n ? num(b.total_amount) * nightsIn / n : 0 };
    });
    const nightsSold = sum(stays, 'nightsIn');
    const roomRevenue = sum(stays, 'revIn');
    const availableNights = rooms.length * days;
    const occ = availableNights ? (nightsSold / availableNights) * 100 : 0;
    const adr = nightsSold ? roomRevenue / nightsSold : 0;
    const revpar = availableNights ? roomRevenue / availableNights : 0;

    // Time series: by day, or by month when the range is long
    const monthly = days > 62;
    const buckets = [];
    if (monthly) {
      for (let m = monthStart(from); m <= to; m = addDays(monthEnd(m), 1)) buckets.push({ key: m.slice(0, 7), label: fmonth(m.slice(0, 7)) });
    } else {
      for (let d = from; d <= to; d = addDays(d, 1)) buckets.push({ key: d, label: fdate(d, { day: 'numeric' }), full: fdate(d, { day: 'numeric', month: 'short', year: 'numeric' }) });
    }
    const keyOf = (d) => (monthly ? d.slice(0, 7) : d);
    buckets.forEach((b) => {
      b.income = sum(sales.filter((s) => keyOf(s.date) === b.key), 'amount');
      b.expense = sum(expenses.filter((s) => keyOf(s.date) === b.key), 'amount');
    });
    const maxV = Math.max(1, ...buckets.map((b) => Math.max(b.income, b.expense)));

    const byMethod = groupSum(sales, (s) => LABELS.pay[s.payment_method] || s.payment_method || 'ไม่ระบุ');
    const byCategory = groupSum(expenses, (e) => e.category || 'ไม่ระบุ');
    const bySource = groupSum(stays, (b) => b.source || 'ไม่ระบุ', 'revIn');
    const byRoom = groupSum(stays, (b) => b.rooms?.name || '-', 'revIn');
    const roomNights = Object.fromEntries(groupSum(stays, (b) => b.rooms?.name || '-', 'nightsIn'));

    setActions(html`<button class="btn" id="csv">${icon('download')} ส่งออก CSV</button><button class="btn" id="print">${icon('print')} พิมพ์</button>`);

    render(el, html`
      <div class="toolbar">
        <div class="toolbar-left">
          ${presets().map((p) => html`<button class="btn btn-sm ${range.id === p.id ? 'active' : ''}" data-preset="${p.id}">${p.label}</button>`)}
        </div>
        <div class="toolbar-right">
          <label class="inline-field">จาก <input type="date" id="from" value="${from}"></label>
          <label class="inline-field">ถึง <input type="date" id="to" value="${to}"></label>
        </div>
      </div>
      <div class="report-period muted">ช่วงเวลา ${fdate(from, { day: 'numeric', month: 'long', year: 'numeric' })} – ${fdate(to, { day: 'numeric', month: 'long', year: 'numeric' })} (${days} วัน)</div>

      <div class="stats stats-4">
        <div class="stat"><div class="stat-label">รายรับ</div><div class="stat-value text-green">${money(income)}</div></div>
        <div class="stat"><div class="stat-label">รายจ่าย</div><div class="stat-value text-red">${money(expense)}</div></div>
        <div class="stat"><div class="stat-label">กำไรสุทธิ</div><div class="stat-value ${profit >= 0 ? 'text-green' : 'text-red'}">${money(profit)}</div><div class="stat-foot">${income ? 'อัตรากำไร ' + Math.round((profit / income) * 100) + '%' : ''}</div></div>
        <div class="stat"><div class="stat-label">อัตราเข้าพัก</div><div class="stat-value text-blue">${occ.toFixed(1)}%</div><div class="stat-foot">${nightsSold} / ${availableNights} ห้อง-คืน</div></div>
      </div>
      <div class="stats stats-3">
        <div class="stat"><div class="stat-label">รายได้ค่าห้อง (ตามการจอง)</div><div class="stat-value">${money(roomRevenue)}</div></div>
        <div class="stat"><div class="stat-label">ADR ราคาเฉลี่ยต่อคืน</div><div class="stat-value">${money(adr)}</div></div>
        <div class="stat"><div class="stat-label">RevPAR รายได้ต่อห้องที่มี</div><div class="stat-value">${money(revpar)}</div></div>
      </div>

      <section class="card card-pad">
        <div class="card-h"><h3>รายรับ–รายจ่าย ${monthly ? 'รายเดือน' : 'รายวัน'}</h3>
          <div class="legend"><span><i class="lg lg-income"></i>รายรับ</span><span><i class="lg lg-expense"></i>รายจ่าย</span></div></div>
        <div class="chart" role="img" aria-label="กราฟรายรับรายจ่าย">
          ${buckets.map((b) => html`<div class="chart-col" title="${b.full || b.label}\nรายรับ ${money(b.income)}\nรายจ่าย ${money(b.expense)}">
            <div class="chart-bars">
              <div class="cb cb-income" style="height:${(b.income / maxV) * 100}%"></div>
              <div class="cb cb-expense" style="height:${(b.expense / maxV) * 100}%"></div>
            </div>
            <div class="chart-x">${b.label}</div>
          </div>`)}
        </div>
      </section>

      <div class="grid-2">
        <section class="card card-pad"><div class="card-h"><h3>รายรับตามช่องทางชำระ</h3></div>${barList(byMethod, income, 'green')}</section>
        <section class="card card-pad"><div class="card-h"><h3>รายจ่ายตามหมวดหมู่</h3></div>${barList(byCategory, expense, 'red')}</section>
        <section class="card card-pad"><div class="card-h"><h3>รายได้ค่าห้องตามช่องทางการจอง</h3></div>${barList(bySource, roomRevenue, 'blue')}</section>
        <section class="card card-pad"><div class="card-h"><h3>ผลงานแต่ละห้อง</h3></div>
          <div class="table-wrap"><table class="table table-sm">
            <thead><tr><th>ห้อง</th><th class="num">คืนที่ขาย</th><th class="num">อัตราเข้าพัก</th><th class="num">รายได้</th></tr></thead>
            <tbody>${rooms.length ? rooms.map((r) => {
              const rev = (byRoom.find(([k]) => k === r.name) || [0, 0])[1];
              const n = roomNights[r.name] || 0;
              return html`<tr><td>${r.name}</td><td class="num">${n}</td><td class="num">${days ? Math.round((n / days) * 100) : 0}%</td><td class="num">${money(rev)}</td></tr>`;
            }) : ''}</tbody>
          </table></div>
        </section>
      </div>`);

    $$('[data-preset]', el).forEach((b) => b.addEventListener('click', () => { range = { ...presets().find((p) => p.id === b.dataset.preset) }; state.refresh(); }));
    const custom = () => {
      const f = $('#from', el).value; const tt = $('#to', el).value;
      if (f && tt && f <= tt) { range = { id: 'custom', from: f, to: tt }; state.refresh(); }
    };
    $('#from', el).addEventListener('change', custom);
    $('#to', el).addEventListener('change', custom);
    const actions = document.getElementById('page-actions');
    actions.querySelector('#print').addEventListener('click', () => window.print());
    actions.querySelector('#csv').addEventListener('click', () => downloadCSV(`report-${from}-${to}.csv`, [
      ['รายงาน', state.settings?.name || ''], ['ช่วงเวลา', from, to], [],
      ['รายรับ', round2(income)], ['รายจ่าย', round2(expense)], ['กำไรสุทธิ', round2(profit)],
      ['อัตราเข้าพัก %', occ.toFixed(1)], ['ห้อง-คืนที่ขาย', nightsSold], ['ADR', round2(adr)], ['RevPAR', round2(revpar)], [],
      [monthly ? 'เดือน' : 'วันที่', 'รายรับ', 'รายจ่าย', 'คงเหลือ'], ...buckets.map((b) => [b.key, round2(b.income), round2(b.expense), round2(b.income - b.expense)]), [],
      ['ช่องทางชำระ', 'รายรับ'], ...byMethod.map(([k, v]) => [k, round2(v)]), [],
      ['หมวดรายจ่าย', 'รายจ่าย'], ...byCategory.map(([k, v]) => [k, round2(v)]),
    ]));
  },
};
