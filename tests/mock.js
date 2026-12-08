// In-memory stand-in for Supabase (PostgREST + GoTrue subset) used by the UI tests.
const crypto = require('crypto');
const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' });

const FK = {
  bookings: { customer_id: 'customers', room_id: 'rooms' },
  sales: { booking_id: 'bookings', invoice_id: 'invoices' },
  invoices: { customer_id: 'customers', booking_id: 'bookings' },
  invoice_items: { invoice_id: 'invoices' },
  housekeeping: { room_id: 'rooms', assigned_to: 'users' },
  inventory_transactions: { item_id: 'inventory_items', room_id: 'rooms', created_by: 'users' },
};
const ON_DELETE = { // child table.col -> behaviour when parent deleted
  'invoice_items.invoice_id': 'cascade', 'invoices.booking_id': 'set null', 'sales.booking_id': 'set null',
  'sales.invoice_id': 'set null', 'housekeeping.assigned_to': 'set null', 'inventory_transactions.created_by': 'set null',
};
const DEFAULTS = {
  rooms: () => ({ capacity: 2, status: 'available', created_at: now() }),
  customers: () => ({ created_at: now(), updated_at: now() }),
  bookings: () => ({ status: 'confirmed', guests: 1, created_at: now() }),
  sales: () => ({ date: today(), created_at: now() }),
  expenses: () => ({ date: today(), created_at: now() }),
  housekeeping: () => ({ status: 'dirty', created_at: now(), updated_at: now() }),
  inventory_items: () => ({ current_stock: 0, min_stock: 0, created_at: now(), updated_at: now() }),
  inventory_transactions: () => ({ created_at: now() }),
  invoices: () => ({ status: 'draft', issue_date: today(), subtotal: 0, tax_amount: 0, created_at: now() }),
  invoice_items: () => ({ quantity: 1, position: 0 }),
  users: () => ({ role: 'staff', created_at: now() }),
  hotel_settings: () => ({}),
};

function createMock({ users = [] } = {}) {
  const db = Object.fromEntries(Object.keys(DEFAULTS).map((t) => [t, []]));
  db.hotel_settings.push({ id: 1, name: 'Life Hotel ร่องขุ่น', vat_rate: 7, address: '', phone: '', email: '', tax_id: '', invoice_note: '' });
  let invSeq = 0;
  const accounts = users.map((u) => ({ id: uuid(), ...u }));
  accounts.forEach((a, i) => db.users.push({ id: a.id, email: a.email, name: a.name || a.email.split('@')[0], role: i === 0 ? 'admin' : 'staff', created_at: now() }));
  let currentUser = null;
  const log = [];

  const err = (status, code, message) => ({ status, body: { code, message, details: null, hint: null } });

  function splitTop(s) {
    const out = []; let depth = 0; let cur = '';
    for (const ch of s) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
    }
    if (cur) out.push(cur);
    return out.map((x) => x.trim()).filter(Boolean);
  }

  function project(table, row, select) {
    const parts = splitTop(select || '*');
    const out = {};
    for (const p of parts) {
      const m = p.match(/^(\w+)(?:!\w+)?\((.*)\)$/s);
      if (!m) {
        if (p === '*') Object.assign(out, row);
        else out[p] = row[p] ?? null;
        continue;
      }
      const [, rel, inner] = m;
      const fkCol = Object.entries(FK[table] || {}).find(([, t]) => t === rel)?.[0];
      if (fkCol) {
        const parent = db[rel].find((r) => r.id === row[fkCol]);
        out[rel] = parent ? project(rel, parent, inner) : null;
      } else {
        const childCol = Object.entries(FK[rel] || {}).find(([, t]) => t === table)?.[0];
        if (!childCol) throw new Error(`no relation ${table} -> ${rel}`);
        out[rel] = db[rel].filter((r) => r[childCol] === row.id).map((r) => project(rel, r, inner));
      }
    }
    return out;
  }

  const cmp = (a, b) => {
    if (a == null && b == null) return 0;
    if (a == null) return 1; if (b == null) return -1;
    const na = Number(a); const nb = Number(b);
    if (!isNaN(na) && !isNaN(nb) && String(a).trim() !== '' && String(b).trim() !== '' && !/^\d{4}-/.test(String(a))) return na - nb;
    return String(a).localeCompare(String(b));
  };

  function applyFilters(rows, params) {
    for (const [key, val] of params) {
      if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(key)) continue;
      const i = val.indexOf('.');
      const op = val.slice(0, i); const v = decodeURIComponent(val.slice(i + 1));
      rows = rows.filter((r) => {
        const x = r[key];
        switch (op) {
          case 'eq': return String(x) === v;
          case 'neq': return String(x) !== v;
          case 'lt': return x != null && cmp(x, v) < 0;
          case 'lte': return x != null && cmp(x, v) <= 0;
          case 'gt': return x != null && cmp(x, v) > 0;
          case 'gte': return x != null && cmp(x, v) >= 0;
          case 'is': return v === 'null' ? x == null : String(x) === v;
          case 'in': return v.replace(/^\(|\)$/g, '').split(',').map((s) => s.replace(/^"|"$/g, '')).includes(String(x));
          default: throw new Error('op ' + op);
        }
      });
    }
    return rows;
  }

  function order(rows, spec) {
    if (!spec) return rows;
    const keys = spec.split(',').map((s) => { const [c, dir, nulls] = s.split('.'); return { c, desc: dir === 'desc' }; });
    return [...rows].sort((a, b) => {
      for (const k of keys) { const d = cmp(a[k.c], b[k.c]); if (d) return k.desc ? -d : d; }
      return 0;
    });
  }

  // ---- constraints and triggers ----
  function checkRow(table, r, oldRow) {
    if (table === 'bookings') {
      if (!r.customer_id || !r.room_id) return err(400, '23502', 'null value violates not-null constraint');
      if (r.check_out <= r.check_in) return err(400, '23514', 'new row for relation "bookings" violates check constraint "bookings_dates_check"');
      if (['confirmed', 'checked_in'].includes(r.status)) {
        const clash = db.bookings.find((b) => b.id !== r.id && b.room_id === r.room_id && ['confirmed', 'checked_in'].includes(b.status) && b.check_in < r.check_out && b.check_out > r.check_in);
        if (clash) return err(409, '23P01', 'conflicting key value violates exclusion constraint "bookings_no_overlap"');
      }
    }
    if (table === 'inventory_transactions' && Number(r.quantity) < 0) return err(400, '23514', 'violates check constraint "inventory_transactions_quantity_check"');
    for (const [col, parent] of Object.entries(FK[table] || {})) {
      if (r[col] && !db[parent].some((p) => p.id === r[col])) return err(409, '23503', `insert or update on table "${table}" violates foreign key constraint`);
    }
    return null;
  }
  function afterWrite(table, r, oldRow, op) {
    if (table === 'bookings' && (op === 'INSERT' || r.status !== oldRow.status)) {
      const room = db.rooms.find((x) => x.id === r.room_id);
      if (r.status === 'checked_in') room.status = 'occupied';
      else if (r.status === 'checked_out') {
        if (room.status === 'occupied') room.status = 'available';
        db.housekeeping.push({ id: uuid(), room_id: r.room_id, status: 'dirty', notes: 'เช็คเอาท์แล้ว รอทำความสะอาด', ...{ created_at: now(), updated_at: now() } });
      } else if (r.status === 'cancelled' && op === 'UPDATE' && oldRow.status === 'checked_in' && room.status === 'occupied') room.status = 'available';
    }
    if (table === 'inventory_transactions' && op === 'INSERT') {
      const it = db.inventory_items.find((x) => x.id === r.item_id);
      const qn = Number(r.quantity);
      it.current_stock = r.type === 'in' ? Number(it.current_stock) + qn : r.type === 'out' ? Number(it.current_stock) - qn : qn;
    }
  }
  function beforeInsert(table, r) {
    if (table === 'invoices' && !r.invoice_number) r.invoice_number = 'INV-2612-' + String(++invSeq).padStart(4, '0');
    if (table === 'inventory_transactions' && r.created_by === undefined) r.created_by = currentUser?.id || null;
    if (table === 'bookings') r.nights = null;
  }

  function handleRest(method, table, params, body, headers) {
    if (!currentUser) return { status: 200, body: [] }; // RLS: anon sees nothing
    if (!db[table]) return err(404, '42P01', 'relation does not exist');
    // RLS: the housekeeping role cannot reach customer/booking/money tables, and only reads rooms/items
    const role = db.users.find((u) => u.id === currentUser.id)?.role;
    if (role === 'housekeeping') {
      const hidden = ['bookings', 'customers', 'expenses', 'invoice_items', 'invoices', 'sales'].includes(table);
      const readOnly = ['rooms', 'inventory_items'].includes(table);
      if (hidden && method === 'GET') return { status: 200, body: [] };
      if (hidden || (readOnly && method !== 'GET' && method !== 'HEAD')) return err(403, '42501', 'new row violates row-level security policy');
    }
    const select = params.get('select');
    const single = (headers.accept || '').includes('vnd.pgrst.object');
    const prefer = headers.prefer || '';
    const wantCount = prefer.includes('count=exact');
    const ret = (rows) => {
      let out = rows.map((r) => project(table, r, select || '*'));
      if (single) {
        if (out.length !== 1) return out.length === 0 && (headers.accept || '').includes('nulls=stripped') ? { status: 200, body: null } : err(406, 'PGRST116', 'JSON object requested, multiple (or no) rows returned');
        return { status: 200, body: out[0] };
      }
      return { status: 200, body: out, headers: wantCount ? { 'content-range': `0-${Math.max(out.length - 1, 0)}/${out.length}` } : {} };
    };

    if (method === 'GET' || method === 'HEAD') {
      let rows = applyFilters(db[table], params);
      rows = order(rows, params.get('order'));
      if (params.get('limit')) rows = rows.slice(0, Number(params.get('limit')));
      if (method === 'HEAD') return { status: 200, body: null, headers: { 'content-range': `*/${rows.length}` } };
      if (single && rows.length === 0 && params.has('id') && (headers.accept || '').includes('object')) {
        // maybeSingle(): supabase-js sends object accept for single(), but maybeSingle() handles 406 itself
      }
      return ret(rows);
    }
    if (method === 'POST') {
      const items = Array.isArray(body) ? body : [body];
      if (table === 'hotel_settings' || table === 'users') return err(403, '42501', 'permission denied');
      const created = [];
      for (const it of items) {
        const r = { id: uuid(), ...DEFAULTS[table](), ...Object.fromEntries(Object.entries(it).filter(([, v]) => v !== undefined)) };
        beforeInsert(table, r);
        const e = checkRow(table, r, null);
        if (e) return e;
        created.push(r);
      }
      created.forEach((r) => { db[table].push(r); afterWrite(table, r, null, 'INSERT'); });
      log.push(['INSERT', table, created.length]);
      return prefer.includes('return=representation') ? ret(created) : { status: 201, body: null };
    }
    if (method === 'PATCH') {
      if (table === 'inventory_transactions') return { status: 200, body: [] };
      const me = db.users.find((u) => u.id === currentUser.id);
      if (table === 'hotel_settings' && me?.role !== 'admin') return ret([]);
      const rows = applyFilters(db[table], params);
      for (const r of rows) {
        const old = { ...r };
        const next = { ...r, ...body };
        if (table === 'users' && me?.role !== 'admin' && (r.id !== me.id || next.role !== r.role)) continue;
        const e = checkRow(table, next, old);
        if (e) return e;
        Object.assign(r, body);
        if ('updated_at' in r) r.updated_at = now();
        afterWrite(table, r, old, 'UPDATE');
      }
      log.push(['UPDATE', table, rows.length]);
      return prefer.includes('return=representation') ? ret(rows) : { status: 204, body: null };
    }
    if (method === 'DELETE') {
      if (table === 'inventory_transactions' || table === 'users' || table === 'hotel_settings') return { status: 204, body: null };
      const rows = applyFilters(db[table], params);
      for (const r of rows) {
        for (const [child, fks] of Object.entries(FK)) {
          for (const [col, parent] of Object.entries(fks)) {
            if (parent !== table) continue;
            const refs = db[child].filter((c) => c[col] === r.id);
            if (!refs.length) continue;
            const mode = ON_DELETE[`${child}.${col}`];
            if (mode === 'cascade') db[child] = db[child].filter((c) => c[col] !== r.id);
            else if (mode === 'set null') refs.forEach((c) => { c[col] = null; });
            else return err(409, '23503', `update or delete on table "${table}" violates foreign key constraint on table "${child}"`);
          }
        }
      }
      const ids = new Set(rows.map((r) => r.id));
      db[table] = db[table].filter((r) => !ids.has(r.id));
      log.push(['DELETE', table, rows.length]);
      return { status: 204, body: null };
    }
    return err(405, 'X', 'method');
  }

  function b64url(o) { return Buffer.from(JSON.stringify(o)).toString('base64url'); }
  function session(acc) {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const user = { id: acc.id, aud: 'authenticated', role: 'authenticated', email: acc.email, app_metadata: {}, user_metadata: {}, created_at: now() };
    return { access_token: `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: acc.id, role: 'authenticated', exp, email: acc.email, aud: 'authenticated' })}.sig`,
      token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r-' + acc.id, user };
  }

  function handleAuth(method, path, params, body, headers) {
    if (path.endsWith('/token')) {
      const gt = params.get('grant_type');
      let acc;
      if (gt === 'password') acc = accounts.find((a) => a.email === body.email && a.password === body.password);
      else if (gt === 'refresh_token') acc = accounts.find((a) => 'r-' + a.id === body.refresh_token);
      if (!acc) return { status: 400, body: { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' } };
      currentUser = acc;
      return { status: 200, body: session(acc) };
    }
    if (path.endsWith('/logout')) { currentUser = null; return { status: 204, body: null }; }
    if (path.endsWith('/user')) {
      const tok = (headers.authorization || '').replace('Bearer ', '');
      let sub;
      try { sub = JSON.parse(Buffer.from(tok.split('.')[1], 'base64url').toString()).sub; } catch {}
      const acc = accounts.find((a) => a.id === sub);
      if (!acc) return { status: 401, body: { msg: 'invalid' } };
      currentUser = acc;
      if (method === 'PUT' && body?.password) acc.password = body.password;
      return { status: 200, body: session(acc).user };
    }
    return { status: 404, body: { msg: 'nope' } };
  }

  async function route(r) {
    const req = r.request();
    const url = new URL(req.url());
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'content-range' };
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    let body = null;
    try { body = req.postData() ? JSON.parse(req.postData()) : null; } catch {}
    const headers = req.headers();
    let res;
    try {
      if (url.pathname.startsWith('/auth/v1')) res = handleAuth(req.method(), url.pathname, url.searchParams, body, headers);
      else if (url.pathname.startsWith('/rest/v1/')) {
        const tok = (headers.authorization || '').replace('Bearer ', '');
        let sub; try { sub = JSON.parse(Buffer.from(tok.split('.')[1], 'base64url').toString()).sub; } catch {}
        currentUser = accounts.find((a) => a.id === sub) || null;
        res = handleRest(req.method(), url.pathname.split('/').pop(), url.searchParams, body, headers);
      } else res = { status: 404, body: {} };
    } catch (e) {
      console.error('MOCK ERROR', req.method(), url.href, e);
      res = { status: 500, body: { message: String(e) } };
    }
    return r.fulfill({ status: res.status, headers: { ...cors, 'content-type': 'application/json', ...(res.headers || {}) }, body: res.body == null ? '' : JSON.stringify(res.body) });
  }

  return { db, route, log, accounts };
}

module.exports = { createMock };
