/* DEMO ONLY: an in-browser stand-in for the Node server so the app can be tried in a preview.
   It mirrors the real server's endpoints and role rules. Data lives in memory and resets on reload.
   The installed version keeps data on the server and enforces these rules there. */
(() => {
  'use strict';
  let seedN = 20261205;
  const rnd = () => { seedN = (seedN * 1664525 + 1013904223) % 4294967296; return seedN / 4294967296; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const p2 = (n) => String(n).padStart(2, '0');
  const D = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const DT = (d) => `${D(d)} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
  const now = () => DT(new Date());
  const today = () => D(new Date());
  const dayMs = 864e5;

  const PERMS = {
    admin: ['dashboard.view', 'dashboard.finance', 'frontdesk.view', 'frontdesk.edit', 'bookings.view', 'bookings.create', 'bookings.edit', 'bookings.checkout', 'bookings.delete', 'guests.view', 'guests.create', 'guests.sensitive', 'guests.export', 'restaurant.view', 'restaurant.order', 'restaurant.menu', 'restaurant.delete', 'assets.view', 'assets.edit', 'assets.delete', 'rooms.rates', 'finance.view', 'finance.edit', 'reports.view', 'users.manage', 'audit.view'],
    manager: ['dashboard.view', 'frontdesk.view', 'frontdesk.edit', 'bookings.view', 'bookings.create', 'bookings.edit', 'bookings.checkout', 'guests.view', 'guests.create', 'restaurant.view', 'restaurant.order', 'restaurant.menu', 'assets.view', 'assets.edit'],
  };
  const IDLE = 30;

  // ---------- data ----------
  const db = { users: [], types: [], rooms: [], guests: [], bookings: [], menu: [], orders: [], tx: [], assets: [], audit: [], sessions: [] };
  const id = (arr) => (arr.length ? Math.max(...arr.map((x) => x.id)) : 0) + 1;
  db.users.push({ id: 1, username: 'admin', full_name: 'Administrator', email: 'admin@hotel.local', role: 'admin', pw: 'Admin@2026', active: 1, must_change_password: 0, failed: 0, locked_until: null, last_login: null, created_at: now() });
  db.users.push({ id: 2, username: 'manager', full_name: 'Manager', email: 'manager@hotel.local', role: 'manager', pw: 'Manager@2026', active: 1, must_change_password: 0, failed: 0, locked_until: null, last_login: null, created_at: now() });
  [['Standard', 5000], ['Deluxe', 7000], ['Executive', 9500], ['Suite', 15000]].forEach(([name, rate], i) => db.types.push({ id: i + 1, name, rate }));
  ['301', '302', '303', '304', '305', '306', '307', '308', '309', '310', '311', '312', '313', '314', '401', '402', '403', '404'].forEach((n, i) => db.rooms.push({ id: i + 1, number: n, type_id: db.types[i % 4 === 3 ? 3 : i % 3].id, floor: +n[0], status: 'available' }));
  const rate = (r) => db.types.find((t) => t.id === r.type_id).rate;
  const first = ['Ahmed', 'Bilal', 'Sara', 'Ayesha', 'Usman', 'Hamza', 'Fatima', 'Zainab', 'Omar', 'Hira', 'Imran', 'Nadia', 'Kashif', 'Mariam', 'Faisal', 'Sana', 'Tariq', 'Rabia', 'Danish', 'Iqra', 'Junaid', 'Mehwish', 'Salman', 'Amna'];
  const last = ['Khan', 'Malik', 'Qureshi', 'Siddiqui', 'Butt', 'Chaudhry', 'Raza', 'Sheikh', 'Iqbal', 'Hussain', 'Mirza', 'Farooq', 'Javed', 'Aslam', 'Nawaz'];
  const cities = ['Islamabad', 'Lahore', 'Karachi', 'Multan', 'Peshawar', 'Faisalabad', 'Rawalpindi', 'Quetta', 'Sialkot', 'Hyderabad'];
  for (let i = 1; i <= 90; i++) {
    const n = `${pick(first)} ${pick(last)}`;
    db.guests.push({ id: i, name: n, phone: `03${ri(0, 4)}${ri(0, 9)}${ri(1000000, 9999999)}`, cnic: `${ri(10000, 99999)}-${ri(1000000, 9999999)}-${ri(1, 9)}`, email: rnd() < 0.5 ? `${n.toLowerCase().replace(' ', '.')}${ri(1, 99)}@example.com` : '', address: pick(cities), created_at: DT(new Date(Date.now() - ri(0, 200) * dayMs)) });
  }
  const T = new Date(); T.setHours(12, 0, 0, 0);
  let seq = 3000;
  const addB = (o) => { const b = { id: id(db.bookings), service_charge: 0, restaurant_bill: 0, discount: 0, tax: 0, created_by: 2, ...o }; db.bookings.push(b); return b; };
  const addTx = (kind, category, amount, method, note, booking_id, by, at) => db.tx.push({ id: id(db.tx), kind, category, amount, method, note, booking_id, created_by: by, created_at: at || now() });
  for (let d = 150; d >= 1; d--) {
    for (let k = 0, c = ri(1, 4); k < c; k++) {
      const ci = new Date(T.getTime() - d * dayMs); const nights = ri(1, 4); const co = new Date(ci.getTime() + nights * dayMs);
      if (co > T) continue;
      const room = pick(db.rooms); const rent = rate(room) * nights;
      const svc = rnd() < 0.2 ? ri(5, 30) * 100 : 0; const rest = rnd() < 0.55 ? ri(2, 60) * 50 : 0; const disc = rnd() < 0.15 ? Math.round(rent * 0.1) : 0;
      const code = `${D(ci).replace(/-/g, '')}-${++seq}`;
      const b = addB({ code, guest_id: ri(1, 90), room_id: room.id, check_in: D(ci), check_out: D(co), room_rent: rent, service_charge: svc, restaurant_bill: rest, discount: disc, paid: rent + svc + rest - disc, status: 'checked_out', created_at: DT(new Date(ci.getTime() - ri(0, 3) * dayMs + ri(0, 10) * 36e5)), updated_at: DT(co) });
      addTx('in', 'Room Revenue', rent + svc - disc, pick(['cash', 'cash', 'card', 'cheque']), `Booking ${code}`, b.id, 2, DT(co));
      if (rest) addTx('in', 'Restaurant', rest, 'cash', `Restaurant bill ${code}`, b.id, 2, DT(co));
    }
    const at = DT(new Date(T.getTime() - d * dayMs));
    if (d % 7 === 0) addTx('out', 'Salaries', ri(80, 120) * 1000, 'cheque', 'Weekly payroll', null, 1, at);
    if (d % 3 === 0) addTx('out', 'Kitchen Supplies', ri(8, 30) * 500, 'cash', 'Groceries & supplies', null, 2, at);
    if (d % 30 === 0) addTx('out', 'Utilities', ri(60, 110) * 1000, 'cheque', 'Electricity, gas & water', null, 1, at);
    if (d % 10 === 0) addTx('out', 'Maintenance', ri(5, 40) * 500, 'cash', 'Repairs', null, 2, at);
  }
  const sh = db.rooms.slice().sort(() => rnd() - 0.5);
  sh.slice(0, 7).forEach((room) => {
    const ci = new Date(T.getTime() - ri(0, 2) * dayMs); const nights = ri(1, 4); const co = new Date(ci.getTime() + nights * dayMs + dayMs);
    const rent = rate(room) * nights;
    addB({ code: `${D(ci).replace(/-/g, '')}-${++seq}`, guest_id: ri(1, 90), room_id: room.id, check_in: D(ci), check_out: D(co), room_rent: rent, restaurant_bill: ri(0, 20) * 50, paid: rnd() < 0.5 ? rent : Math.round(rent / 2), status: 'checked_in', created_at: DT(ci), updated_at: DT(ci) });
    room.status = 'occupied';
  });
  sh.slice(7, 11).forEach((room) => {
    const ci = new Date(T.getTime() + ri(1, 6) * dayMs); const nights = ri(1, 3);
    addB({ code: `${D(ci).replace(/-/g, '')}-${++seq}`, guest_id: ri(1, 90), room_id: room.id, check_in: D(ci), check_out: D(new Date(ci.getTime() + nights * dayMs)), room_rent: rate(room) * nights, paid: 0, status: 'reserved', created_at: now(), updated_at: now() });
  });
  sh[11].status = 'dirty'; sh[12].status = 'dirty'; sh[13].status = 'unprepared'; sh[14].status = 'reserved'; sh[15].status = 'closing';
  [['Mineral Water 1.5L', 'BV-01', 'Beverages', 120], ['Green Tea', 'BV-02', 'Beverages', 150], ['Doodh Patti Chai', 'BV-03', 'Beverages', 180], ['Black Coffee', 'BV-04', 'Beverages', 350], ['Fresh Lime Soda', 'BV-05', 'Beverages', 300], ['Cappuccino', 'BV-06', 'Beverages', 550],
    ['Omelette with Toast', 'BF-01', 'Breakfast', 650], ['Halwa Puri Platter', 'BF-02', 'Breakfast', 900], ['Paratha & Chanay', 'BF-03', 'Breakfast', 700], ['Chicken Karahi (Half)', 'MN-01', 'Main Course', 1800], ['Mutton Biryani', 'MN-02', 'Main Course', 1500], ['Daal Makhni', 'MN-03', 'Main Course', 900],
    ['Chicken Handi', 'MN-04', 'Main Course', 1700], ['Grilled Fish', 'MN-05', 'Main Course', 2200], ['Club Sandwich', 'SN-01', 'Snacks', 850], ['Fries', 'SN-02', 'Snacks', 400], ['Samosa (2 pcs)', 'SN-03', 'Snacks', 250], ['Gulab Jamun', 'DS-01', 'Desserts', 400], ['Kheer', 'DS-02', 'Desserts', 450], ['Garlic Naan', 'BR-01', 'Breads', 150], ['Roghni Naan', 'BR-02', 'Breads', 120]]
    .forEach(([name, barcode, category, price], i) => db.menu.push({ id: i + 1, name, barcode, category, price, active: 1 }));
  for (let i = 0; i < 40; i++) {
    const items = []; for (let j = 0, c = ri(1, 4); j < c; j++) { const m = pick(db.menu); items.push({ id: m.id, name: m.name, price: m.price, qty: ri(1, 3) }); }
    db.orders.push({ id: i + 1, booking_id: null, items, total: items.reduce((s, x) => s + x.price * x.qty, 0), created_by: 2, created_at: DT(new Date(Date.now() - ri(0, 30) * dayMs - ri(0, 12) * 36e5)) });
  }
  [['Washroom Kit', 'Room Supplies', 120, 350, '2026-06-10'], ['Bed Sheets (King)', 'Linen', 60, 2200, '2026-03-02'], ['Towels', 'Linen', 140, 650, '2026-03-02'], ['Split AC 1.5 Ton', 'Equipment', 18, 145000, '2025-05-15'], ['LED TV 43"', 'Equipment', 18, 82000, '2025-05-15'], ['Electric Kettle', 'Equipment', 20, 4500, '2026-01-20'], ['Vacuum Cleaner', 'Housekeeping', 3, 38000, '2025-11-11']]
    .forEach(([name, type, quantity, unit_cost, purchase_date], i) => db.assets.push({ id: i + 1, name, type, quantity, unit_cost, purchase_date, status: 'active' }));

  // ---------- helpers ----------
  class E extends Error { constructor(s, m, extra) { super(m); this.status = s; this.extra = extra; } }
  const bad = (m) => { throw new E(400, m); };
  const str = (v, name, { max = 120, required = false } = {}) => { const s = v == null ? '' : String(v).trim(); if (required && !s) bad(`${name} is required.`); if (s.length > max) bad(`${name} is too long.`); return s; };
  const num = (v, name, { min = 0, max = 1e9, required = false } = {}) => { if ((v === '' || v == null) && !required) return 0; const n = Number(v); if (!Number.isFinite(n) || n < min || n > max) bad(`${name} is not a valid number.`); return Math.round(n * 100) / 100; };
  const dateStr = (v, name) => { const s = String(v || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) bad(`${name} must be a valid date.`); return s; };
  const total = (b) => b.room_rent + b.service_charge + b.restaurant_bill - b.discount + b.tax;
  const maskCnic = (c) => (c ? c.replace(/\d(?=[\d-]{4})/g, '•') : c);
  const maskEmail = (e) => (e ? e.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + '•'.repeat(Math.min(b.length, 6)) + c) : e);
  const G = (gid) => db.guests.find((g) => g.id === gid);
  const R = (rid) => db.rooms.find((r) => r.id === rid);
  const U = (uid) => db.users.find((u) => u.id === uid);
  let current = null; // the "cookie"
  const IP = '192.168.1.24';
  const audit = (user, action, entity, entity_id, details) => db.audit.unshift({ id: db.audit.length + 1, user_id: user?.id ?? null, username: user?.username ?? details?.username ?? null, action, entity: entity ?? null, entity_id: entity_id != null ? String(entity_id) : null, details: details ? JSON.stringify(details) : null, ip: IP, created_at: now() });
  const pub = (u) => ({ id: u.id, username: u.username, full_name: u.full_name, email: u.email, role: u.role, must_change_password: !!u.must_change_password, permissions: PERMS[u.role], idle_minutes: IDLE });
  const bookingView = (b) => { const g = G(b.guest_id); const r = R(b.room_id); return { ...b, guest: g.name, phone: g.phone, room: r.number, room_type: db.types.find((t) => t.id === r.type_id).name, total: total(b) }; };

  // ---------- router ----------
  const routes = [];
  const on = (method, pattern, perm, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), perm, fn });

  on('GET', '/config', null, () => ({ hotel_name: 'Grand Residency Hotel' }));
  on('POST', '/auth/login', null, ({ body }) => {
    const u = db.users.find((x) => x.username.toLowerCase() === String(body.username || '').trim().toLowerCase());
    if (u && u.locked_until && u.locked_until > Date.now()) { audit(u, 'login.blocked', 'user', u.id, { username: u.username }); throw new E(423, `Account locked after too many failed attempts. Try again in ${Math.ceil((u.locked_until - Date.now()) / 60000)} min.`); }
    if (!u || u.pw !== body.password || !u.active) {
      if (u) { u.failed++; if (u.failed >= 5) { u.locked_until = Date.now() + 15 * 60000; u.failed = 0; } }
      audit(u, 'login.failed', 'user', u?.id, { username: body.username });
      if (u && u.pw === body.password && !u.active) throw new E(403, 'This account has been disabled. Contact the administrator.');
      throw new E(401, 'Invalid username or password.');
    }
    u.failed = 0; u.locked_until = null; u.last_login = now();
    current = { sid: Math.random().toString(36).slice(2), uid: u.id, created_at: Date.now(), last_seen: Date.now(), ua: navigator.userAgent, revoked: 0 };
    db.sessions.push(current);
    audit(u, 'login.success', 'user', u.id);
    return { user: pub(u) };
  });
  on('GET', '/auth/me', 'auth', ({ user }) => ({ user: pub(user), hotel_name: 'Grand Residency Hotel' }));
  on('POST', '/auth/logout', 'auth', ({ user }) => { current.revoked = 1; audit(user, 'logout', 'user', user.id); current = null; return { ok: true }; });
  on('POST', '/auth/change-password', 'auth', ({ user, body }) => {
    if (body.current !== user.pw) bad('Current password is incorrect.');
    const pw = body.next; if (typeof pw !== 'string' || pw.length < 10) bad('Password must be at least 10 characters.'); if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) bad('Password must contain letters and numbers.');
    if (pw === body.current) bad('New password must be different.');
    user.pw = pw; user.must_change_password = 0; audit(user, 'password.changed', 'user', user.id); return { ok: true };
  });

  on('GET', '/dashboard', 'dashboard.view', ({ can }) => {
    const t = today(); const B = db.bookings;
    const counts = {}; db.rooms.forEach((r) => { counts[r.status] = (counts[r.status] || 0) + 1; });
    const from14 = D(new Date(Date.now() - 13 * dayMs));
    const wk = {}; B.filter((b) => b.check_in >= from14 && b.check_in <= t).forEach((b) => { wk[b.check_in] = (wk[b.check_in] || 0) + 1; });
    const d = {
      current_guests: B.filter((b) => b.status === 'checked_in').length, upcoming: B.filter((b) => b.status === 'reserved').length, total_checkouts: B.filter((b) => b.status === 'checked_out').length,
      arrivals_today: B.filter((b) => b.status === 'reserved' && b.check_in === t).length, departures_today: B.filter((b) => b.status === 'checked_in' && b.check_out <= t).length,
      rooms: Object.entries(counts).map(([status, c]) => ({ status, c })), total_rooms: db.rooms.length,
      recent: B.slice().sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, 12).map((b) => { const v = bookingView(b); const o = { id: v.id, code: v.code, created_at: v.created_at, check_in: v.check_in, check_out: v.check_out, status: v.status, guest: v.guest, room: v.room }; if (can('dashboard.finance')) o.total = v.total; return o; }),
      weekly_checkins: Object.entries(wk).map(([d, c]) => ({ d, c })),
    };
    if (can('dashboard.finance')) {
      const ym = t.slice(0, 7); const from30 = D(new Date(Date.now() - 29 * dayMs));
      const daily = {}; db.tx.filter((x) => x.created_at.slice(0, 10) >= from30).forEach((x) => { const k = x.created_at.slice(0, 10); daily[k] = daily[k] || { d: k, income: 0, expense: 0 }; daily[k][x.kind === 'in' ? 'income' : 'expense'] += x.amount; });
      d.finance = {
        month_booked: B.filter((b) => b.status !== 'cancelled' && b.check_in.slice(0, 7) === ym).reduce((s, b) => s + total(b), 0),
        month_income: db.tx.filter((x) => x.kind === 'in' && x.created_at.slice(0, 7) === ym).reduce((s, x) => s + x.amount, 0),
        month_expense: db.tx.filter((x) => x.kind === 'out' && x.created_at.slice(0, 7) === ym).reduce((s, x) => s + x.amount, 0),
        outstanding: B.filter((b) => ['checked_in', 'reserved'].includes(b.status)).reduce((s, b) => s + total(b) - b.paid, 0),
        daily: Object.values(daily).sort((a, b) => (a.d > b.d ? 1 : -1)),
      };
    }
    return d;
  });

  const STATUSES = ['available', 'occupied', 'reserved', 'dirty', 'unprepared', 'prepared', 'checkout', 'closing'];
  on('GET', '/rooms', 'frontdesk.view', () => ({
    rooms: db.rooms.slice().sort((a, b) => (a.number > b.number ? 1 : -1)).map((r) => {
      const t = db.types.find((x) => x.id === r.type_id); const b = db.bookings.filter((x) => x.room_id === r.id && x.status === 'checked_in').pop();
      return { id: r.id, number: r.number, floor: r.floor, status: r.status, type: t.name, rate: t.rate, type_id: t.id, booking: b ? { id: b.id, code: b.code, guest: G(b.guest_id).name, phone: G(b.guest_id).phone, check_in: b.check_in, check_out: b.check_out, total: total(b), paid: b.paid } : null };
    }),
    types: db.types.slice().sort((a, b) => a.rate - b.rate), statuses: STATUSES,
  }));
  on('PATCH', '/rooms/:id/status', 'frontdesk.edit', ({ p, body, user }) => {
    const status = str(body.status, 'Status'); if (!STATUSES.includes(status)) bad('Unknown room status.');
    const room = R(+p.id); if (!room) throw new E(404, 'Room not found.');
    const active = db.bookings.find((b) => b.room_id === room.id && b.status === 'checked_in');
    if (active && status !== 'occupied') bad('This room has a guest checked in. Check them out first.');
    if (!active && status === 'occupied') bad('Check a guest in to mark a room occupied.');
    audit(user, 'room.status', 'room', room.number, { from: room.status, to: status }); room.status = status; return { ok: true };
  });
  on('PUT', '/room-types/:id', 'rooms.rates', ({ p, body, user }) => { const t = db.types.find((x) => x.id === +p.id); const r = num(body.rate, 'Rate', { min: 1, max: 1e7, required: true }); audit(user, 'room_type.rate', 'room_type', t.name, { from: t.rate, to: r }); t.rate = r; return { ok: true }; });

  const shapeG = (can, g) => (can('guests.sensitive') ? { ...g } : { ...g, cnic: maskCnic(g.cnic), email: maskEmail(g.email) });
  const guestBody = (b) => {
    const g = { name: str(b.name, 'Guest name', { required: true, max: 80 }), phone: str(b.phone, 'Phone', { max: 20 }), cnic: str(b.cnic, 'CNIC', { max: 20 }), email: str(b.email, 'Email', { max: 100 }), address: str(b.address, 'Address', { max: 200 }) };
    if (g.phone && !/^[+\d][\d\s-]{6,18}$/.test(g.phone)) bad('Phone number looks invalid.');
    if (g.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(g.email)) bad('Email looks invalid.');
    return g;
  };
  on('GET', '/guests', 'guests.view', ({ q, can }) => {
    const s = (q.q || '').toLowerCase();
    const list = db.guests.filter((g) => !s || g.name.toLowerCase().includes(s) || g.phone.includes(s) || g.address.toLowerCase().includes(s)).sort((a, b) => b.id - a.id).slice(0, 300)
      .map((g) => { const bs = db.bookings.filter((b) => b.guest_id === g.id); return shapeG(can, { ...g, stays: bs.length, last_stay: bs.map((b) => b.check_in).sort().pop() || null }); });
    return { guests: list, masked: !can('guests.sensitive') };
  });
  on('POST', '/guests', 'guests.create', ({ body, user }) => { const g = guestBody(body); const n = { id: id(db.guests), ...g, created_at: now() }; db.guests.push(n); audit(user, 'guest.create', 'guest', n.id, { name: g.name }); return { id: n.id }; });
  on('GET', '/guests/export.csv', 'guests.export', ({ user }) => { audit(user, 'guest.export', 'guest', null, { rows: db.guests.length }); return { ok: true }; });

  on('GET', '/bookings', 'bookings.view', ({ q }) => {
    let list = db.bookings.map(bookingView);
    if (q.status) list = list.filter((b) => b.status === q.status);
    if (q.from) list = list.filter((b) => b.check_in >= q.from);
    if (q.to) list = list.filter((b) => b.check_in <= q.to);
    if (q.q) { const s = q.q.toLowerCase(); list = list.filter((b) => b.guest.toLowerCase().includes(s) || b.code.includes(s) || b.phone.includes(s) || b.room === s); }
    list.sort((a, b) => (a.created_at < b.created_at ? 1 : -1)); list = list.slice(0, 500);
    return { bookings: list, totals: list.reduce((a, b) => ({ rent: a.rent + b.room_rent, restaurant: a.restaurant + b.restaurant_bill, total: a.total + b.total, paid: a.paid + b.paid }), { rent: 0, restaurant: 0, total: 0, paid: 0 }), tax_percent: 0 };
  });
  on('GET', '/bookings/:id', 'bookings.view', ({ p, can }) => {
    const b = db.bookings.find((x) => x.id === +p.id); if (!b) throw new E(404, 'Not found.');
    return { booking: bookingView(b), guest: shapeG(can, G(b.guest_id)), orders: db.orders.filter((o) => o.booking_id === b.id), payments: db.tx.filter((t) => t.booking_id === b.id && t.kind === 'in') };
  });
  on('POST', '/bookings', 'bookings.create', ({ body: b, user }) => {
    const room = R(+b.room_id); if (!room) bad('Please choose a room.');
    const ci = dateStr(b.check_in, 'Check-in'); const co = dateStr(b.check_out, 'Check-out');
    const nights = Math.round((Date.parse(co) - Date.parse(ci)) / dayMs); if (nights < 1 || nights > 90) bad('Check-out must be 1 to 90 nights after check-in.');
    const clash = db.bookings.find((x) => x.room_id === room.id && ['reserved', 'checked_in'].includes(x.status) && x.check_in < co && x.check_out > ci);
    if (clash) bad(`Room ${room.number} is already booked for these dates (${clash.code}).`);
    if (b.check_in_now && ci > today()) bad('Cannot check in before the arrival date.');
    if (b.check_in_now && room.status === 'occupied') bad('Room is currently occupied.');
    const rent = rate(room) * nights; const discount = num(b.discount, 'Discount', { max: rent }); const service = num(b.service_charge, 'Service charge', { max: 1e6 });
    const paid = num(b.paid, 'Advance', { max: rent + service - discount });
    let gid = +b.guest_id || 0;
    if (!gid) { const g = guestBody(b.guest || {}); gid = id(db.guests); db.guests.push({ id: gid, ...g, created_at: now() }); }
    const code = `${ci.replace(/-/g, '')}-${++seq}`;
    const nb = addB({ code, guest_id: gid, room_id: room.id, check_in: ci, check_out: co, room_rent: rent, service_charge: service, discount, paid, status: b.check_in_now ? 'checked_in' : 'reserved', created_by: user.id, created_at: now(), updated_at: now() });
    if (paid > 0) addTx('in', 'Room Revenue', paid, b.method || 'cash', `Advance ${code}`, nb.id, user.id);
    if (b.check_in_now) room.status = 'occupied'; else if (ci === today() && room.status === 'available') room.status = 'reserved';
    audit(user, 'booking.create', 'booking', code, { room: room.number, nights, rent, paid });
    return { id: nb.id, code };
  });
  on('PATCH', '/bookings/:id', 'bookings.edit', ({ p, body, user, can }) => {
    const b = db.bookings.find((x) => x.id === +p.id); if (!b) throw new E(404, 'Not found.');
    const due = total(b) - b.paid; const room = R(b.room_id); const a = body.action;
    if (a === 'checkin') { if (b.status !== 'reserved') bad('Only reserved bookings can be checked in.'); if (b.check_in > today()) bad('Arrival date is in the future.'); if (db.bookings.some((x) => x.room_id === b.room_id && x.status === 'checked_in')) bad('Room is occupied by another guest.'); b.status = 'checked_in'; room.status = 'occupied'; }
    else if (a === 'payment') { const amt = num(body.amount, 'Amount', { min: 1, max: Math.max(due, 0), required: true }); b.paid += amt; addTx('in', 'Room Revenue', amt, body.method || 'cash', `Payment ${b.code}`, b.id, user.id); }
    else if (a === 'checkout') { if (!can('bookings.checkout')) throw new E(403, 'You do not have permission to do this.'); if (b.status !== 'checked_in') bad('Guest is not checked in.'); if (due > 0) addTx('in', 'Room Revenue', due, body.method || 'cash', `Settlement ${b.code}`, b.id, user.id); b.paid = total(b); b.status = 'checked_out'; room.status = 'dirty'; }
    else if (a === 'cancel') { if (b.status !== 'reserved') bad('Only reservations can be cancelled.'); b.status = 'cancelled'; if (room.status === 'reserved') room.status = 'available'; }
    else bad('Unknown action.');
    b.updated_at = now(); audit(user, `booking.${a}`, 'booking', b.code, a === 'payment' ? { amount: body.amount } : a === 'checkout' ? { settled: Math.max(due, 0) } : null);
    return { ok: true };
  });
  on('DELETE', '/bookings/:id', 'bookings.delete', ({ p, user }) => {
    const i = db.bookings.findIndex((x) => x.id === +p.id); if (i < 0) throw new E(404, 'Not found.'); const b = db.bookings[i];
    if (b.status === 'checked_in') bad('Check the guest out before deleting.');
    db.tx.forEach((t) => { if (t.booking_id === b.id) t.booking_id = null; }); db.orders.forEach((o) => { if (o.booking_id === b.id) o.booking_id = null; });
    db.bookings.splice(i, 1); audit(user, 'booking.delete', 'booking', b.code, { total: total(b) }); return { ok: true };
  });

  const menuBody = (b) => ({ name: str(b.name, 'Name', { required: true, max: 80 }), barcode: str(b.barcode, 'Barcode', { max: 30 }), category: str(b.category, 'Category', { required: true, max: 40 }), price: num(b.price, 'Price', { min: 1, max: 1e6, required: true }) });
  on('GET', '/menu', 'restaurant.view', () => ({ items: db.menu.slice().sort((a, b) => (a.category + a.name > b.category + b.name ? 1 : -1)) }));
  on('POST', '/menu', 'restaurant.menu', ({ body, user }) => { const m = { id: id(db.menu), ...menuBody(body), active: 1 }; db.menu.push(m); audit(user, 'menu.create', 'menu', m.id, { name: m.name }); return { id: m.id }; });
  on('PUT', '/menu/:id', 'restaurant.menu', ({ p, body, user }) => { const m = db.menu.find((x) => x.id === +p.id); if (!m) throw new E(404, 'Not found.'); Object.assign(m, menuBody(body), { active: body.active === false ? 0 : 1 }); audit(user, 'menu.update', 'menu', m.id, { name: m.name, price: m.price }); return { ok: true }; });
  on('DELETE', '/menu/:id', 'restaurant.delete', ({ p, user }) => { const i = db.menu.findIndex((x) => x.id === +p.id); if (i < 0) throw new E(404, 'Not found.'); audit(user, 'menu.delete', 'menu', p.id, { name: db.menu[i].name }); db.menu.splice(i, 1); return { ok: true }; });
  on('GET', '/orders', 'restaurant.view', () => ({ orders: db.orders.slice().sort((a, b) => b.id - a.id).slice(0, 100).map((o) => { const b = db.bookings.find((x) => x.id === o.booking_id); return { ...o, booking_code: b?.code, room: b ? R(b.room_id).number : null, by_user: U(o.created_by)?.username }; }) }));
  on('POST', '/orders', 'restaurant.order', ({ body, user }) => {
    const items = Array.isArray(body.items) ? body.items : []; if (!items.length) bad('Add at least one item.');
    const lines = items.map((it) => { const m = db.menu.find((x) => x.id === +it.id && x.active); if (!m) bad('A menu item is no longer available.'); return { id: m.id, name: m.name, price: m.price, qty: num(it.qty, 'Quantity', { min: 1, max: 100, required: true }) }; });
    const tot = lines.reduce((s, l) => s + l.price * l.qty, 0); const bid = +body.booking_id || null;
    if (bid) { const b = db.bookings.find((x) => x.id === bid && x.status === 'checked_in'); if (!b) bad('Room bills can only be charged to checked-in guests.'); b.restaurant_bill += tot; }
    else addTx('in', 'Restaurant', tot, 'cash', 'Walk-in restaurant sale', null, user.id);
    const o = { id: id(db.orders), booking_id: bid, items: lines, total: tot, created_by: user.id, created_at: now() }; db.orders.push(o);
    audit(user, 'order.create', 'order', o.id, { total: tot, booking_id: bid }); return { id: o.id, total: tot };
  });

  on('GET', '/assets', 'assets.view', () => ({ assets: db.assets.slice().sort((a, b) => b.id - a.id).map((a) => ({ ...a, total_cost: a.quantity * a.unit_cost })) }));
  on('POST', '/assets', 'assets.edit', ({ body, user }) => { const a = { id: id(db.assets), name: str(body.name, 'Name', { required: true }), type: str(body.type, 'Type', { required: true }), quantity: num(body.quantity, 'Quantity'), unit_cost: num(body.unit_cost, 'Unit cost'), purchase_date: body.purchase_date || null, status: 'active' }; db.assets.push(a); audit(user, 'asset.create', 'asset', a.id, { name: a.name }); return { id: a.id }; });
  on('DELETE', '/assets/:id', 'assets.delete', ({ p, user }) => { const i = db.assets.findIndex((x) => x.id === +p.id); if (i < 0) throw new E(404, 'Not found.'); audit(user, 'asset.delete', 'asset', p.id, { name: db.assets[i].name }); db.assets.splice(i, 1); return { ok: true }; });

  on('GET', '/transactions', 'finance.view', ({ q }) => {
    let l = db.tx.slice(); if (q.kind) l = l.filter((t) => t.kind === q.kind); if (q.from) l = l.filter((t) => t.created_at.slice(0, 10) >= q.from); if (q.to) l = l.filter((t) => t.created_at.slice(0, 10) <= q.to);
    return { transactions: l.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id)).slice(0, 500).map((t) => ({ ...t, by_user: U(t.created_by)?.username })) };
  });
  on('POST', '/transactions', 'finance.edit', ({ body, user }) => {
    if (!['in', 'out'].includes(body.kind)) bad('Choose receive or pay.');
    addTx(body.kind, str(body.category, 'Category', { required: true }), num(body.amount, 'Amount', { min: 1, required: true }), body.method || 'cash', str(body.note, 'Note', { max: 200 }), null, user.id);
    audit(user, 'transaction.create', 'transaction', db.tx.length, { kind: body.kind, amount: body.amount }); return { ok: true };
  });
  on('GET', '/reports/summary', 'reports.view', ({ q }) => {
    const from = q.from || D(new Date(Date.now() - 89 * dayMs)); const to = q.to || today();
    const tx = db.tx.filter((t) => t.created_at.slice(0, 10) >= from && t.created_at.slice(0, 10) <= to);
    const cat = {}; tx.forEach((t) => { const k = t.kind + '|' + t.category; cat[k] = (cat[k] || 0) + t.amount; });
    const byCat = Object.entries(cat).map(([k, v]) => ({ kind: k.split('|')[0], category: k.split('|')[1], total: v })).sort((a, b) => b.total - a.total);
    const mon = {}; tx.forEach((t) => { const m = t.created_at.slice(0, 7); mon[m] = mon[m] || { m, income: 0, expense: 0 }; mon[m][t.kind === 'in' ? 'income' : 'expense'] += t.amount; });
    const rt = {}; db.bookings.filter((b) => b.status !== 'cancelled' && b.check_in >= from && b.check_in <= to).forEach((b) => { const n = db.types.find((t) => t.id === R(b.room_id).type_id).name; rt[n] = rt[n] || { name: n, bookings: 0, revenue: 0 }; rt[n].bookings++; rt[n].revenue += b.room_rent; });
    const top = {}; db.orders.filter((o) => o.created_at.slice(0, 10) >= from && o.created_at.slice(0, 10) <= to).forEach((o) => o.items.forEach((i) => { top[i.name] = (top[i.name] || 0) + i.qty * i.price; }));
    const income = byCat.filter((c) => c.kind === 'in').reduce((s, c) => s + c.total, 0); const expense = byCat.filter((c) => c.kind === 'out').reduce((s, c) => s + c.total, 0);
    return { from, to, income, expense, profit: income - expense, byCat, monthly: Object.values(mon).sort((a, b) => (a.m > b.m ? 1 : -1)), roomTypes: Object.values(rt).sort((a, b) => b.revenue - a.revenue), topItems: Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 6) };
  });

  const temp = () => Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 8).toUpperCase();
  on('GET', '/users', 'users.manage', () => ({ users: db.users.map((u) => ({ id: u.id, username: u.username, full_name: u.full_name, email: u.email, role: u.role, active: u.active, last_login: u.last_login, created_at: u.created_at, must_change_password: u.must_change_password, locked: u.locked_until && u.locked_until > Date.now() ? 1 : 0 })) }));
  on('POST', '/users', 'users.manage', ({ body, user }) => {
    const username = str(body.username, 'Username', { required: true, max: 32 }).toLowerCase(); if (!/^[a-z0-9._-]{3,32}$/.test(username)) bad('Username: 3–32 letters, numbers, dot, dash or underscore.');
    if (!['admin', 'manager'].includes(body.role)) bad('Role must be admin or manager.'); if (db.users.some((u) => u.username === username)) bad('That username is taken.');
    const pw = temp(); const u = { id: id(db.users), username, full_name: str(body.full_name, 'Full name', { required: true }), email: body.email || '', role: body.role, pw, active: 1, must_change_password: 1, failed: 0, locked_until: null, last_login: null, created_at: now() };
    db.users.push(u); audit(user, 'user.create', 'user', u.id, { username, role: u.role }); return { id: u.id, temp_password: pw };
  });
  on('PATCH', '/users/:id', 'users.manage', ({ p, body, user }) => {
    const u = U(+p.id); if (!u) throw new E(404, 'Not found.'); const self = u.id === user.id; const out = { ok: true };
    const kill = () => db.sessions.forEach((s) => { if (s.uid === u.id) s.revoked = 1; });
    if (body.reset_password) { u.pw = temp(); u.must_change_password = 1; u.failed = 0; u.locked_until = null; kill(); out.temp_password = u.pw; audit(user, 'user.reset_password', 'user', u.id, { username: u.username }); }
    if ('active' in body) { if (self) bad('You cannot disable your own account.'); u.active = body.active ? 1 : 0; if (!u.active) kill(); audit(user, body.active ? 'user.enable' : 'user.disable', 'user', u.id, { username: u.username }); }
    if ('role' in body && body.role !== u.role) { if (self) bad('You cannot change your own role.'); audit(user, 'user.role', 'user', u.id, { from: u.role, to: body.role }); u.role = body.role; kill(); }
    if (body.unlock) { u.failed = 0; u.locked_until = null; audit(user, 'user.unlock', 'user', u.id); }
    return out;
  });
  on('GET', '/sessions', 'users.manage', () => ({ sessions: db.sessions.filter((s) => !s.revoked && Date.now() - s.last_seen < IDLE * 60000).map((s) => ({ id: s.sid.slice(0, 8), ip: IP, user_agent: s.ua, created_at: s.created_at, last_seen: s.last_seen, username: U(s.uid).username, role: U(s.uid).role, current: s === current })) }));
  on('GET', '/audit', 'audit.view', ({ q }) => { const s = (q.q || '').toLowerCase(); return { entries: db.audit.filter((e) => !s || e.action.includes(s) || (e.username || '').includes(s) || (e.entity_id || '').includes(s)).slice(0, 300) }; });

  // ---------- fetch interception ----------
  const realFetch = window.fetch.bind(window);
  const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (!url.pathname.startsWith('/api/')) return realFetch(input, init);
    await new Promise((r) => setTimeout(r, 120 + Math.random() * 180)); // feel like a network
    const method = (init.method || 'GET').toUpperCase();
    const path = url.pathname.slice(4);
    let body = {}; try { body = init.body ? JSON.parse(init.body) : {}; } catch { return reply(400, { error: 'Bad request.' }); }
    for (const r of routes) {
      if (r.method !== method) continue; const m = path.match(r.re); if (!m) continue;
      try {
        let user = null;
        if (r.perm) {
          if (!current || current.revoked) return reply(401, { error: 'Not signed in.' });
          if (Date.now() - current.last_seen > IDLE * 60000) { current.revoked = 1; current = null; return reply(401, { error: 'Session expired due to inactivity.' }); }
          user = U(current.uid); if (!user || !user.active) { current = null; return reply(401, { error: 'Session ended. Please sign in again.' }); }
          current.last_seen = Date.now();
          if (r.perm !== 'auth' && !PERMS[user.role].includes(r.perm)) { audit(user, 'access.denied', 'route', null, { path: url.pathname, method, needs: [r.perm] }); return reply(403, { error: 'You do not have permission to do this.' }); }
        }
        const can = (x) => !!user && PERMS[user.role].includes(x);
        const data = r.fn({ p: m.groups || {}, q: Object.fromEntries(url.searchParams), body, user, can });
        return reply(200, data);
      } catch (e) { return reply(e.status || 500, { error: e.status ? e.message : 'Something went wrong.' }); }
    }
    return reply(404, { error: 'Not found.' });
  };
  window.HM_DEMO = { creds: { admin: 'Admin@2026', manager: 'Manager@2026' } };
})();
