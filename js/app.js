import { db, html, render, icon, toast, friendlyError, LABELS, q, $ } from './lib.js';
import { state } from './state.js';

import dashboard from './pages/dashboard.js';
import calendar from './pages/calendar.js';
import bookings from './pages/bookings.js';
import rooms from './pages/rooms.js';
import customers from './pages/customers.js';
import housekeeping from './pages/housekeeping.js';
import inventory from './pages/inventory.js';
import invoices from './pages/invoices.js';
import { incomePage, expensePage } from './pages/finance.js';
import reports from './pages/reports.js';
import settings from './pages/settings.js';

// Which roles see which menu. The database enforces the same split for the
// housekeeping role (see is_staff() in the migration).
const ALL = ['admin', 'staff', 'accountant', 'housekeeping'];
const ROUTES = [
  { id: 'dashboard', label: 'ภาพรวม', icon: 'dashboard', page: dashboard, roles: ['admin', 'staff', 'accountant'] },
  { id: 'calendar', label: 'ปฏิทินห้องพัก', icon: 'calendar', page: calendar, roles: ['admin', 'staff'] },
  { id: 'bookings', label: 'การจอง', icon: 'booking', page: bookings, roles: ['admin', 'staff', 'accountant'] },
  { id: 'rooms', label: 'ห้องพัก', icon: 'bed', page: rooms, roles: ['admin', 'staff'] },
  { id: 'customers', label: 'ลูกค้า', icon: 'users', page: customers, roles: ['admin', 'staff', 'accountant'] },
  { id: 'housekeeping', label: 'แม่บ้าน', icon: 'sparkle', page: housekeeping, roles: ['admin', 'staff', 'housekeeping'] },
  { section: 'การเงินและคลัง' },
  { id: 'invoices', label: 'ใบแจ้งหนี้', icon: 'invoice', page: invoices, roles: ['admin', 'staff', 'accountant'] },
  { id: 'income', label: 'รายรับ', icon: 'income', page: incomePage, roles: ['admin', 'staff', 'accountant'] },
  { id: 'expenses', label: 'รายจ่าย', icon: 'expense', page: expensePage, roles: ['admin', 'staff', 'accountant'] },
  { id: 'inventory', label: 'สต็อกสินค้า', icon: 'box', page: inventory, roles: ALL },
  { id: 'reports', label: 'รายงาน', icon: 'chart', page: reports, roles: ['admin', 'accountant'] },
  { section: 'ระบบ' },
  { id: 'settings', label: 'ตั้งค่า', icon: 'settings', page: settings, roles: ALL },
];

function allowedRoutes() {
  const role = state.profile?.role || 'staff';
  const out = [];
  ROUTES.forEach((r) => {
    if (r.section) out.push(r);
    else if (r.roles.includes(role)) out.push(r);
  });
  // drop section headings with nothing under them
  return out.filter((r, i) => !r.section || (out[i + 1] && !out[i + 1].section));
}

const content = $('#content');
const pageTitle = $('#page-title');
const pageActions = $('#page-actions');

function currentRoute() {
  const routes = allowedRoutes().filter((r) => !r.section);
  const id = location.hash.replace(/^#\/?/, '').split('?')[0];
  return routes.find((r) => r.id === id) || routes[0];
}

function renderNav() {
  const active = currentRoute().id;
  render($('#nav'), allowedRoutes().map((r) => r.section
    ? html`<div class="nav-section">${r.section}</div>`
    : html`<a href="#/${r.id}" class="nav-item ${r.id === active ? 'active' : ''}">${icon(r.icon)}<span>${r.label}</span></a>`));
}

let renderSeq = 0;
async function renderRoute() {
  if (!state.session) return;
  const route = currentRoute();
  const wanted = location.hash.replace(/^#\/?/, '').split('?')[0];
  if (wanted !== route.id) { history.replaceState(null, '', '#/' + route.id); }
  const seq = ++renderSeq;
  renderNav();
  closeSidebar();
  pageTitle.textContent = route.label;
  document.title = route.label + ' · SmallBiz ERP';
  pageActions.innerHTML = '';
  const el = document.createElement('div');
  el.className = 'page';
  el.innerHTML = '<div class="loading">กำลังโหลด...</div>';
  content.replaceChildren(el);
  const setActions = (tpl) => { if (seq === renderSeq) render(pageActions, tpl); return pageActions; };
  try {
    await route.page.render(el, { setActions });
  } catch (err) {
    console.error(err);
    if (seq === renderSeq) {
      render(el, html`<div class="alert alert-error">${icon('alert')}<div><b>โหลดข้อมูลไม่สำเร็จ</b><br>${err.message || friendlyError(err)}</div></div>
        <button class="btn" id="retry">ลองใหม่</button>`);
      el.querySelector('#retry').addEventListener('click', renderRoute);
    }
  }
}
state.refresh = renderRoute;

// ---------------------------------------------------------------------------
// Mobile sidebar
// ---------------------------------------------------------------------------
function closeSidebar() { document.body.classList.remove('sidebar-open'); }
$('#menu-btn').addEventListener('click', () => document.body.classList.toggle('sidebar-open'));
$('#sidebar-overlay').addEventListener('click', closeSidebar);

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
async function loadContext() {
  const uid = state.session.user.id;
  const [profile, settings] = await Promise.all([
    q(db.from('users').select('*').eq('id', uid).maybeSingle()),
    q(db.from('hotel_settings').select('*').eq('id', 1).maybeSingle()),
  ]);
  state.profile = profile || { id: uid, email: state.session.user.email, name: state.session.user.email, role: 'staff' };
  state.settings = settings || { name: 'โรงแรม', vat_rate: 7 };
  $('#hotel-name').textContent = state.settings.name || '';
  $('#me-name').textContent = state.profile.name || state.profile.email;
  $('#me-role').textContent = (LABELS.role[state.profile.role] || state.profile.role) + ' · ' + (state.profile.email || '');
}

function showLogin() {
  $('#boot').hidden = true;
  $('#app').hidden = true;
  $('#login-screen').hidden = false;
  $('#modals').innerHTML = '';
  document.body.classList.remove('modal-open');
  content.innerHTML = '';
  setTimeout(() => $('#login-email').focus(), 50);
}

async function showApp() {
  $('#boot').hidden = true;
  $('#login-screen').hidden = true;
  $('#app').hidden = false;
  try {
    await loadContext();
  } catch (err) {
    toast(err.message, 'error');
  }
  renderRoute();
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#login-btn');
  const errEl = $('#login-error');
  const email = $('#login-email').value.trim();
  const password = $('#login-password').value;
  errEl.hidden = true;
  if (!email || !password) {
    errEl.textContent = 'กรุณากรอกอีเมลและรหัสผ่าน';
    errEl.hidden = false;
    return;
  }
  btn.disabled = true;
  btn.textContent = 'กำลังเข้าสู่ระบบ...';
  const { error } = await db.auth.signInWithPassword({ email, password });
  btn.disabled = false;
  btn.textContent = 'เข้าสู่ระบบ';
  if (error) {
    errEl.textContent = /invalid login credentials/i.test(error.message)
      ? 'อีเมลหรือรหัสผ่านไม่ถูกต้อง'
      : 'เข้าสู่ระบบไม่สำเร็จ: ' + friendlyError(error);
    errEl.hidden = false;
  } else {
    $('#login-password').value = '';
  }
});

$('#logout-btn').addEventListener('click', async () => {
  await db.auth.signOut();
});

let currentUserId;
db.auth.onAuthStateChange((_event, session) => {
  const uid = session?.user?.id || null;
  state.session = session;
  if (uid === currentUserId) return;
  currentUserId = uid;
  // Defer: supabase-js warns against awaiting other calls inside this callback.
  setTimeout(() => (session ? showApp() : showLogin()), 0);
});

window.addEventListener('hashchange', renderRoute);
