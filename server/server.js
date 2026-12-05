require('./env');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const { db, seed, fmtDateTime } = require('./db');
const auth = require('./auth');
const { authenticate, requirePerm, audit } = auth;

const seeded = seed();
if (seeded) {
  console.log('\n================  FIRST RUN: ACCOUNTS CREATED  ================');
  console.log(`  Admin    ->  username: admin     password: ${seeded.creds.admin}`);
  console.log(`  Manager  ->  username: manager   password: ${seeded.creds.manager}`);
  if (seeded.forceChange) console.log('  Both users must choose a new password at first sign-in.');
  console.log('  Save these now. They are not stored in plain text anywhere.');
  console.log('================================================================\n');
}

const HOTEL_NAME = process.env.HOTEL_NAME || 'Grand Residency Hotel';
const TAX_PERCENT = Number(process.env.TAX_PERCENT || 0);
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : false);

app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'style-src': ["'self'", "'unsafe-inline'"],
      'img-src': ["'self'", 'data:'],
      'connect-src': ["'self'"],
      'frame-ancestors': ["'none'"],
      'upgrade-insecure-requests': process.env.NODE_ENV === 'production' ? [] : null,
    },
  },
  crossOriginEmbedderPolicy: false,
}));
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

// Never cache API responses (keeps guest data out of browser/proxy caches).
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

// CSRF defence (on top of SameSite=strict cookies): state-changing requests must come from our own JS.
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'fetch') return res.status(403).json({ error: 'Blocked request.' });
  const origin = req.get('origin');
  if (origin) {
    try { if (new URL(origin).host !== req.get('host')) return res.status(403).json({ error: 'Blocked cross-site request.' }); } catch { return res.status(403).json({ error: 'Blocked request.' }); }
  }
  next();
});

// ---------- validation helpers ----------
class Bad extends Error { constructor(m) { super(m); this.status = 400; } }
const str = (v, name, { max = 120, required = false } = {}) => {
  const s = v == null ? '' : String(v).trim();
  if (required && !s) throw new Bad(`${name} is required.`);
  if (s.length > max) throw new Bad(`${name} is too long.`);
  return s;
};
const num = (v, name, { min = 0, max = 1e9, required = false } = {}) => {
  if ((v === '' || v == null) && !required) return 0;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new Bad(`${name} is not a valid number.`);
  return Math.round(n * 100) / 100;
};
const dateStr = (v, name) => {
  const s = String(v || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new Bad(`${name} must be a valid date.`);
  return s;
};
const wrap = (fn) => (req, res, next) => { try { const r = fn(req, res, next); if (r && r.catch) r.catch(next); } catch (e) { next(e); } };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const maskCnic = (c) => (c ? c.replace(/\d(?=[\d-]{4})/g, '•') : c);
const maskEmail = (e) => (e ? e.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + '•'.repeat(Math.min(b.length, 6)) + c) : e);
const bookingTotal = (b) => b.room_rent + b.service_charge + b.restaurant_bill - b.discount + b.tax;

// ---------- auth routes ----------
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many sign-in attempts. Please wait 15 minutes.' } });
app.post('/api/auth/login', loginLimiter, wrap(auth.login));
app.get('/api/config', (req, res) => res.json({ hotel_name: HOTEL_NAME }));

const api = express.Router();
api.use(authenticate);
app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: 600, standardHeaders: 'draft-7', legacyHeaders: false }), api);

api.get('/auth/me', (req, res) => res.json({ user: auth.publicUser(req.user), hotel_name: HOTEL_NAME }));
api.post('/auth/logout', auth.logout);
api.post('/auth/change-password', wrap(auth.changePassword));

// ---------- dashboard ----------
api.get('/dashboard', requirePerm('dashboard.view'), (req, res) => {
  const t = today();
  const one = (sql, ...p) => db.prepare(sql).get(...p);
  const data = {
    current_guests: one("SELECT COUNT(*) c FROM bookings WHERE status='checked_in'").c,
    upcoming: one("SELECT COUNT(*) c FROM bookings WHERE status='reserved'").c,
    total_checkouts: one("SELECT COUNT(*) c FROM bookings WHERE status='checked_out'").c,
    arrivals_today: one("SELECT COUNT(*) c FROM bookings WHERE status='reserved' AND check_in = ?", t).c,
    departures_today: one("SELECT COUNT(*) c FROM bookings WHERE status='checked_in' AND check_out <= ?", t).c,
    rooms: db.prepare('SELECT status, COUNT(*) c FROM rooms GROUP BY status').all(),
    total_rooms: one('SELECT COUNT(*) c FROM rooms').c,
    recent: db.prepare(`SELECT b.id, b.code, b.created_at, b.check_in, b.check_out, b.status, g.name guest, r.number room,
        (b.room_rent+b.service_charge+b.restaurant_bill-b.discount+b.tax) total
      FROM bookings b JOIN guests g ON g.id=b.guest_id JOIN rooms r ON r.id=b.room_id ORDER BY b.created_at DESC LIMIT 12`).all(),
    weekly_checkins: db.prepare(`SELECT check_in d, COUNT(*) c FROM bookings WHERE check_in >= date('now','localtime','-13 day') AND check_in <= date('now','localtime') GROUP BY check_in`).all(),
  };
  if (!req.can('dashboard.finance')) data.recent.forEach((r) => { delete r.total; });
  if (req.can('dashboard.finance')) {
    data.finance = {
      month_booked: one(`SELECT COALESCE(SUM(room_rent+service_charge+restaurant_bill-discount+tax),0) v FROM bookings WHERE status!='cancelled' AND strftime('%Y-%m', check_in)=strftime('%Y-%m','now','localtime')`).v,
      month_income: one(`SELECT COALESCE(SUM(amount),0) v FROM transactions WHERE kind='in' AND strftime('%Y-%m',created_at)=strftime('%Y-%m','now','localtime')`).v,
      month_expense: one(`SELECT COALESCE(SUM(amount),0) v FROM transactions WHERE kind='out' AND strftime('%Y-%m',created_at)=strftime('%Y-%m','now','localtime')`).v,
      outstanding: one(`SELECT COALESCE(SUM(room_rent+service_charge+restaurant_bill-discount+tax-paid),0) v FROM bookings WHERE status IN ('checked_in','reserved')`).v,
      daily: db.prepare(`SELECT date(created_at) d, SUM(CASE WHEN kind='in' THEN amount ELSE 0 END) income, SUM(CASE WHEN kind='out' THEN amount ELSE 0 END) expense
        FROM transactions WHERE created_at >= date('now','localtime','-29 day') GROUP BY date(created_at) ORDER BY d`).all(),
    };
  }
  res.json(data);
});

// ---------- rooms / front desk ----------
const ROOM_STATUSES = ['available', 'occupied', 'reserved', 'dirty', 'unprepared', 'prepared', 'checkout', 'closing'];
api.get('/rooms', requirePerm('frontdesk.view'), (req, res) => {
  const rooms = db.prepare(`SELECT r.id, r.number, r.floor, r.status, t.name type, t.rate, t.id type_id,
      (SELECT json_object('id',b.id,'code',b.code,'guest',g.name,'phone',g.phone,'check_in',b.check_in,'check_out',b.check_out,
         'total',(b.room_rent+b.service_charge+b.restaurant_bill-b.discount+b.tax),'paid',b.paid)
       FROM bookings b JOIN guests g ON g.id=b.guest_id WHERE b.room_id=r.id AND b.status='checked_in' ORDER BY b.id DESC LIMIT 1) booking
    FROM rooms r JOIN room_types t ON t.id=r.type_id ORDER BY r.number`).all();
  rooms.forEach((r) => { r.booking = r.booking ? JSON.parse(r.booking) : null; });
  res.json({ rooms, types: db.prepare('SELECT * FROM room_types ORDER BY rate').all(), statuses: ROOM_STATUSES });
});
api.patch('/rooms/:id/status', requirePerm('frontdesk.edit'), wrap((req, res) => {
  const status = str(req.body.status, 'Status');
  if (!ROOM_STATUSES.includes(status)) throw new Bad('Unknown room status.');
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(Number(req.params.id));
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  const active = db.prepare("SELECT id FROM bookings WHERE room_id=? AND status='checked_in'").get(room.id);
  if (active && status !== 'occupied') throw new Bad('This room has a guest checked in. Check them out first.');
  if (!active && status === 'occupied') throw new Bad('Check a guest in to mark a room occupied.');
  db.prepare('UPDATE rooms SET status=? WHERE id=?').run(status, room.id);
  audit(req, 'room.status', 'room', room.number, { from: room.status, to: status });
  res.json({ ok: true });
}));
api.put('/room-types/:id', requirePerm('rooms.rates'), wrap((req, res) => {
  const rate = num(req.body.rate, 'Rate', { min: 1, max: 1e7, required: true });
  const t = db.prepare('SELECT * FROM room_types WHERE id=?').get(Number(req.params.id));
  if (!t) return res.status(404).json({ error: 'Not found.' });
  db.prepare('UPDATE room_types SET rate=? WHERE id=?').run(rate, t.id);
  audit(req, 'room_type.rate', 'room_type', t.name, { from: t.rate, to: rate });
  res.json({ ok: true });
}));

// ---------- guests ----------
function shapeGuest(req, g) {
  if (!req.can('guests.sensitive')) { g.cnic = maskCnic(g.cnic); g.email = maskEmail(g.email); }
  return g;
}
api.get('/guests', requirePerm('guests.view'), (req, res) => {
  const q = `%${str(req.query.q, 'Search', { max: 60 })}%`;
  const rows = db.prepare(`SELECT g.*, (SELECT COUNT(*) FROM bookings b WHERE b.guest_id=g.id) stays,
      (SELECT MAX(check_in) FROM bookings b WHERE b.guest_id=g.id) last_stay
    FROM guests g WHERE g.name LIKE ? OR g.phone LIKE ? OR g.address LIKE ? ORDER BY g.id DESC LIMIT 300`).all(q, q, q);
  res.json({ guests: rows.map((g) => shapeGuest(req, g)), masked: !req.can('guests.sensitive') });
});
api.post('/guests', requirePerm('guests.create'), wrap((req, res) => {
  const g = guestFromBody(req.body);
  const r = db.prepare('INSERT INTO guests (name, phone, cnic, email, address) VALUES (?,?,?,?,?)').run(g.name, g.phone, g.cnic, g.email, g.address);
  audit(req, 'guest.create', 'guest', r.lastInsertRowid, { name: g.name });
  res.json({ id: Number(r.lastInsertRowid) });
}));
api.get('/guests/export.csv', requirePerm('guests.export'), (req, res) => {
  const rows = db.prepare('SELECT id, name, phone, cnic, email, address, created_at FROM guests ORDER BY id').all();
  const esc = (v) => { const s = v == null ? '' : String(v); return /^[=+\-@]/.test(s) ? `"'${s.replace(/"/g, '""')}"` : `"${s.replace(/"/g, '""')}"`; };
  const csv = ['ID,Name,Phone,CNIC,Email,Address,Created'].concat(rows.map((r) => Object.values(r).map(esc).join(','))).join('\n');
  audit(req, 'guest.export', 'guest', null, { rows: rows.length });
  res.set('Content-Type', 'text/csv').set('Content-Disposition', 'attachment; filename="guests.csv"').send(csv);
});
function guestFromBody(b) {
  const g = {
    name: str(b.name, 'Guest name', { required: true, max: 80 }),
    phone: str(b.phone, 'Phone', { max: 20 }),
    cnic: str(b.cnic, 'CNIC', { max: 20 }),
    email: str(b.email, 'Email', { max: 100 }),
    address: str(b.address, 'Address', { max: 200 }),
  };
  if (g.phone && !/^[+\d][\d\s-]{6,18}$/.test(g.phone)) throw new Bad('Phone number looks invalid.');
  if (g.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(g.email)) throw new Bad('Email looks invalid.');
  return g;
}

// ---------- bookings ----------
const BOOKING_SELECT = `SELECT b.*, g.name guest, g.phone, r.number room, t.name room_type,
  (b.room_rent+b.service_charge+b.restaurant_bill-b.discount+b.tax) total
  FROM bookings b JOIN guests g ON g.id=b.guest_id JOIN rooms r ON r.id=b.room_id JOIN room_types t ON t.id=r.type_id`;
api.get('/bookings', requirePerm('bookings.view'), wrap((req, res) => {
  const where = []; const p = [];
  const status = str(req.query.status, 'Status', { max: 20 });
  if (status) { where.push('b.status = ?'); p.push(status); }
  if (req.query.from) { where.push('b.check_in >= ?'); p.push(dateStr(req.query.from, 'From')); }
  if (req.query.to) { where.push('b.check_in <= ?'); p.push(dateStr(req.query.to, 'To')); }
  const q = str(req.query.q, 'Search', { max: 60 });
  if (q) { where.push('(g.name LIKE ? OR b.code LIKE ? OR g.phone LIKE ? OR r.number = ?)'); p.push(`%${q}%`, `%${q}%`, `%${q}%`, q); }
  const rows = db.prepare(`${BOOKING_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY b.created_at DESC LIMIT 500`).all(...p);
  const totals = rows.reduce((a, b) => ({ rent: a.rent + b.room_rent, restaurant: a.restaurant + b.restaurant_bill, total: a.total + b.total, paid: a.paid + b.paid }), { rent: 0, restaurant: 0, total: 0, paid: 0 });
  res.json({ bookings: rows, totals, tax_percent: TAX_PERCENT });
}));
api.get('/bookings/:id', requirePerm('bookings.view'), (req, res) => {
  const b = db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(Number(req.params.id));
  if (!b) return res.status(404).json({ error: 'Not found.' });
  const g = shapeGuest(req, db.prepare('SELECT * FROM guests WHERE id=?').get(b.guest_id));
  res.json({ booking: b, guest: g, orders: db.prepare('SELECT * FROM orders WHERE booking_id=? ORDER BY id').all(b.id).map((o) => ({ ...o, items: JSON.parse(o.items) })), payments: db.prepare("SELECT * FROM transactions WHERE booking_id=? AND kind='in' ORDER BY id").all(b.id) });
});
api.post('/bookings', requirePerm('bookings.create'), wrap((req, res) => {
  const b = req.body || {};
  const roomId = Number(b.room_id);
  const room = db.prepare('SELECT r.*, t.rate FROM rooms r JOIN room_types t ON t.id=r.type_id WHERE r.id=?').get(roomId);
  if (!room) throw new Bad('Please choose a room.');
  const ci = dateStr(b.check_in, 'Check-in'); const co = dateStr(b.check_out, 'Check-out');
  const nights = Math.round((Date.parse(co) - Date.parse(ci)) / 864e5);
  if (nights < 1 || nights > 90) throw new Bad('Check-out must be 1 to 90 nights after check-in.');
  const clash = db.prepare("SELECT code FROM bookings WHERE room_id=? AND status IN ('reserved','checked_in') AND check_in < ? AND check_out > ?").get(roomId, co, ci);
  if (clash) throw new Bad(`Room ${room.number} is already booked for these dates (${clash.code}).`);
  const checkInNow = !!b.check_in_now;
  if (checkInNow && ci > today()) throw new Bad('Cannot check in before the arrival date.');
  if (checkInNow && room.status === 'occupied') throw new Bad('Room is currently occupied.');
  const rent = room.rate * nights;
  const discount = num(b.discount, 'Discount', { max: rent });
  const service = num(b.service_charge, 'Service charge', { max: 1e6 });
  const tax = Math.round((rent + service - discount) * TAX_PERCENT) / 100;
  const paid = num(b.paid, 'Advance', { max: rent + service - discount + tax });
  const method = ['cash', 'card', 'cheque', 'transfer'].includes(b.method) ? b.method : 'cash';

  db.exec('BEGIN');
  try {
    let guestId = Number(b.guest_id) || 0;
    if (!guestId) {
      const g = guestFromBody(b.guest || {});
      guestId = Number(db.prepare('INSERT INTO guests (name, phone, cnic, email, address) VALUES (?,?,?,?,?)').run(g.name, g.phone, g.cnic, g.email, g.address).lastInsertRowid);
    } else if (!db.prepare('SELECT id FROM guests WHERE id=?').get(guestId)) throw new Bad('Guest not found.');
    const seq = db.prepare('SELECT COALESCE(MAX(id),0)+1 n FROM bookings').get().n;
    const code = `${ci.replace(/-/g, '')}-${3000 + seq}`;
    const now = fmtDateTime(new Date());
    const r = db.prepare(`INSERT INTO bookings (code, guest_id, room_id, check_in, check_out, room_rent, service_charge, discount, tax, paid, status, created_by, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(code, guestId, roomId, ci, co, rent, service, discount, tax, paid, checkInNow ? 'checked_in' : 'reserved', req.user.id, now, now);
    const id = Number(r.lastInsertRowid);
    if (paid > 0) db.prepare("INSERT INTO transactions (kind, category, amount, method, note, booking_id, created_by) VALUES ('in','Room Revenue',?,?,?,?,?)").run(paid, method, `Advance ${code}`, id, req.user.id);
    if (checkInNow) db.prepare("UPDATE rooms SET status='occupied' WHERE id=?").run(roomId);
    else if (ci === today() && room.status === 'available') db.prepare("UPDATE rooms SET status='reserved' WHERE id=?").run(roomId);
    db.exec('COMMIT');
    audit(req, 'booking.create', 'booking', code, { room: room.number, nights, rent, paid });
    res.json({ id, code });
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}));
api.patch('/bookings/:id', requirePerm('bookings.edit'), wrap((req, res) => {
  const b = db.prepare('SELECT * FROM bookings WHERE id=?').get(Number(req.params.id));
  if (!b) return res.status(404).json({ error: 'Not found.' });
  const action = str(req.body.action, 'Action', { max: 20 });
  const method = ['cash', 'card', 'cheque', 'transfer'].includes(req.body.method) ? req.body.method : 'cash';
  const due = bookingTotal(b) - b.paid;
  const now = fmtDateTime(new Date());
  db.exec('BEGIN');
  try {
    if (action === 'checkin') {
      if (b.status !== 'reserved') throw new Bad('Only reserved bookings can be checked in.');
      if (b.check_in > today()) throw new Bad('Arrival date is in the future.');
      const occ = db.prepare("SELECT id FROM bookings WHERE room_id=? AND status='checked_in'").get(b.room_id);
      if (occ) throw new Bad('Room is occupied by another guest.');
      db.prepare("UPDATE bookings SET status='checked_in', updated_at=? WHERE id=?").run(now, b.id);
      db.prepare("UPDATE rooms SET status='occupied' WHERE id=?").run(b.room_id);
    } else if (action === 'payment') {
      const amt = num(req.body.amount, 'Amount', { min: 1, max: Math.max(due, 0), required: true });
      db.prepare('UPDATE bookings SET paid=paid+?, updated_at=? WHERE id=?').run(amt, now, b.id);
      db.prepare("INSERT INTO transactions (kind, category, amount, method, note, booking_id, created_by) VALUES ('in','Room Revenue',?,?,?,?,?)").run(amt, method, `Payment ${b.code}`, b.id, req.user.id);
    } else if (action === 'checkout') {
      if (!req.can('bookings.checkout')) throw Object.assign(new Error('You do not have permission to do this.'), { status: 403 });
      if (b.status !== 'checked_in') throw new Bad('Guest is not checked in.');
      if (due > 0) {
        db.prepare("INSERT INTO transactions (kind, category, amount, method, note, booking_id, created_by) VALUES ('in','Room Revenue',?,?,?,?,?)").run(due, method, `Settlement ${b.code}`, b.id, req.user.id);
      }
      db.prepare("UPDATE bookings SET status='checked_out', paid=?, updated_at=? WHERE id=?").run(bookingTotal(b), now, b.id);
      db.prepare("UPDATE rooms SET status='dirty' WHERE id=?").run(b.room_id);
    } else if (action === 'cancel') {
      if (b.status !== 'reserved') throw new Bad('Only reservations can be cancelled.');
      db.prepare("UPDATE bookings SET status='cancelled', updated_at=? WHERE id=?").run(now, b.id);
      db.prepare("UPDATE rooms SET status='available' WHERE id=? AND status='reserved'").run(b.room_id);
    } else throw new Bad('Unknown action.');
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  audit(req, `booking.${action}`, 'booking', b.code, action === 'payment' ? { amount: req.body.amount } : (action === 'checkout' ? { settled: Math.max(due, 0) } : null));
  res.json({ ok: true });
}));
api.delete('/bookings/:id', requirePerm('bookings.delete'), wrap((req, res) => {
  const b = db.prepare('SELECT * FROM bookings WHERE id=?').get(Number(req.params.id));
  if (!b) return res.status(404).json({ error: 'Not found.' });
  if (b.status === 'checked_in') throw new Bad('Check the guest out before deleting.');
  db.exec('BEGIN');
  db.prepare('UPDATE transactions SET booking_id=NULL WHERE booking_id=?').run(b.id);
  db.prepare('UPDATE orders SET booking_id=NULL WHERE booking_id=?').run(b.id);
  db.prepare('DELETE FROM bookings WHERE id=?').run(b.id);
  db.exec('COMMIT');
  audit(req, 'booking.delete', 'booking', b.code, { guest_id: b.guest_id, total: bookingTotal(b) });
  res.json({ ok: true });
}));

// ---------- restaurant ----------
api.get('/menu', requirePerm('restaurant.view'), (req, res) => {
  res.json({ items: db.prepare('SELECT * FROM menu_items ORDER BY category, name').all() });
});
api.post('/menu', requirePerm('restaurant.menu'), wrap((req, res) => {
  const m = { name: str(req.body.name, 'Name', { required: true, max: 80 }), barcode: str(req.body.barcode, 'Barcode', { max: 30 }), category: str(req.body.category, 'Category', { required: true, max: 40 }), price: num(req.body.price, 'Price', { min: 1, max: 1e6, required: true }) };
  const r = db.prepare('INSERT INTO menu_items (name, barcode, category, price) VALUES (?,?,?,?)').run(m.name, m.barcode, m.category, m.price);
  audit(req, 'menu.create', 'menu', r.lastInsertRowid, m);
  res.json({ id: Number(r.lastInsertRowid) });
}));
api.put('/menu/:id', requirePerm('restaurant.menu'), wrap((req, res) => {
  const old = db.prepare('SELECT * FROM menu_items WHERE id=?').get(Number(req.params.id));
  if (!old) return res.status(404).json({ error: 'Not found.' });
  const m = { name: str(req.body.name, 'Name', { required: true, max: 80 }), barcode: str(req.body.barcode, 'Barcode', { max: 30 }), category: str(req.body.category, 'Category', { required: true, max: 40 }), price: num(req.body.price, 'Price', { min: 1, max: 1e6, required: true }), active: req.body.active === false ? 0 : 1 };
  db.prepare('UPDATE menu_items SET name=?, barcode=?, category=?, price=?, active=? WHERE id=?').run(m.name, m.barcode, m.category, m.price, m.active, old.id);
  audit(req, 'menu.update', 'menu', old.id, { from: { name: old.name, price: old.price }, to: { name: m.name, price: m.price } });
  res.json({ ok: true });
}));
api.delete('/menu/:id', requirePerm('restaurant.delete'), wrap((req, res) => {
  const old = db.prepare('SELECT * FROM menu_items WHERE id=?').get(Number(req.params.id));
  if (!old) return res.status(404).json({ error: 'Not found.' });
  db.prepare('DELETE FROM menu_items WHERE id=?').run(old.id);
  audit(req, 'menu.delete', 'menu', old.id, { name: old.name });
  res.json({ ok: true });
}));
api.get('/orders', requirePerm('restaurant.view'), (req, res) => {
  const rows = db.prepare(`SELECT o.*, b.code booking_code, r.number room, u.username by_user FROM orders o
    LEFT JOIN bookings b ON b.id=o.booking_id LEFT JOIN rooms r ON r.id=b.room_id LEFT JOIN users u ON u.id=o.created_by ORDER BY o.id DESC LIMIT 100`).all();
  res.json({ orders: rows.map((o) => ({ ...o, items: JSON.parse(o.items) })) });
});
api.post('/orders', requirePerm('restaurant.order'), wrap((req, res) => {
  const items = Array.isArray(req.body.items) ? req.body.items.slice(0, 50) : [];
  if (!items.length) throw new Bad('Add at least one item.');
  const getItem = db.prepare('SELECT * FROM menu_items WHERE id=? AND active=1');
  const lines = items.map((it) => {
    const m = getItem.get(Number(it.id)); if (!m) throw new Bad('A menu item is no longer available.');
    const qty = num(it.qty, 'Quantity', { min: 1, max: 100, required: true });
    return { id: m.id, name: m.name, price: m.price, qty };
  });
  const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const bookingId = Number(req.body.booking_id) || null;
  db.exec('BEGIN');
  try {
    if (bookingId) {
      const b = db.prepare("SELECT * FROM bookings WHERE id=? AND status='checked_in'").get(bookingId);
      if (!b) throw new Bad('Room bills can only be charged to checked-in guests.');
      db.prepare("UPDATE bookings SET restaurant_bill=restaurant_bill+?, updated_at=datetime('now','localtime') WHERE id=?").run(total, b.id);
    } else {
      db.prepare("INSERT INTO transactions (kind, category, amount, method, note, created_by) VALUES ('in','Restaurant',?,?,?,?)").run(total, 'cash', 'Walk-in restaurant sale', req.user.id);
    }
    const r = db.prepare('INSERT INTO orders (booking_id, items, total, created_by) VALUES (?,?,?,?)').run(bookingId, JSON.stringify(lines), total, req.user.id);
    db.exec('COMMIT');
    audit(req, 'order.create', 'order', r.lastInsertRowid, { total, booking_id: bookingId });
    res.json({ id: Number(r.lastInsertRowid), total });
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}));

// ---------- assets ----------
api.get('/assets', requirePerm('assets.view'), (req, res) => res.json({ assets: db.prepare('SELECT *, quantity*unit_cost total_cost FROM assets ORDER BY id DESC').all() }));
api.post('/assets', requirePerm('assets.edit'), wrap((req, res) => {
  const a = { name: str(req.body.name, 'Name', { required: true, max: 80 }), type: str(req.body.type, 'Type', { required: true, max: 40 }), quantity: num(req.body.quantity, 'Quantity', { max: 1e6 }), unit_cost: num(req.body.unit_cost, 'Unit cost', { max: 1e8 }), purchase_date: req.body.purchase_date ? dateStr(req.body.purchase_date, 'Purchase date') : null };
  const r = db.prepare('INSERT INTO assets (name, type, quantity, unit_cost, purchase_date) VALUES (?,?,?,?,?)').run(a.name, a.type, a.quantity, a.unit_cost, a.purchase_date);
  audit(req, 'asset.create', 'asset', r.lastInsertRowid, a);
  res.json({ id: Number(r.lastInsertRowid) });
}));
api.delete('/assets/:id', requirePerm('assets.delete'), wrap((req, res) => {
  const a = db.prepare('SELECT * FROM assets WHERE id=?').get(Number(req.params.id));
  if (!a) return res.status(404).json({ error: 'Not found.' });
  db.prepare('DELETE FROM assets WHERE id=?').run(a.id);
  audit(req, 'asset.delete', 'asset', a.id, { name: a.name });
  res.json({ ok: true });
}));

// ---------- finance (admin) ----------
api.get('/transactions', requirePerm('finance.view'), wrap((req, res) => {
  const where = []; const p = [];
  if (req.query.kind === 'in' || req.query.kind === 'out') { where.push('t.kind=?'); p.push(req.query.kind); }
  if (req.query.from) { where.push('date(t.created_at) >= ?'); p.push(dateStr(req.query.from, 'From')); }
  if (req.query.to) { where.push('date(t.created_at) <= ?'); p.push(dateStr(req.query.to, 'To')); }
  const rows = db.prepare(`SELECT t.*, u.username by_user FROM transactions t LEFT JOIN users u ON u.id=t.created_by ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.created_at DESC, t.id DESC LIMIT 500`).all(...p);
  res.json({ transactions: rows });
}));
api.post('/transactions', requirePerm('finance.edit'), wrap((req, res) => {
  const kind = req.body.kind === 'in' ? 'in' : req.body.kind === 'out' ? 'out' : null;
  if (!kind) throw new Bad('Choose receive or pay.');
  const t = { category: str(req.body.category, 'Category', { required: true, max: 40 }), amount: num(req.body.amount, 'Amount', { min: 1, max: 1e9, required: true }), method: ['cash', 'card', 'cheque', 'transfer'].includes(req.body.method) ? req.body.method : 'cash', note: str(req.body.note, 'Note', { max: 200 }) };
  const r = db.prepare('INSERT INTO transactions (kind, category, amount, method, note, created_by) VALUES (?,?,?,?,?,?)').run(kind, t.category, t.amount, t.method, t.note, req.user.id);
  audit(req, 'transaction.create', 'transaction', r.lastInsertRowid, { kind, ...t });
  res.json({ id: Number(r.lastInsertRowid) });
}));
api.get('/reports/summary', requirePerm('reports.view'), wrap((req, res) => {
  const from = req.query.from ? dateStr(req.query.from, 'From') : db.prepare("SELECT date('now','localtime','-89 day') d").get().d;
  const to = req.query.to ? dateStr(req.query.to, 'To') : today();
  const byCat = db.prepare('SELECT kind, category, SUM(amount) total FROM transactions WHERE date(created_at) BETWEEN ? AND ? GROUP BY kind, category ORDER BY total DESC').all(from, to);
  const monthly = db.prepare(`SELECT strftime('%Y-%m', created_at) m, SUM(CASE WHEN kind='in' THEN amount ELSE 0 END) income, SUM(CASE WHEN kind='out' THEN amount ELSE 0 END) expense
    FROM transactions WHERE date(created_at) BETWEEN ? AND ? GROUP BY m ORDER BY m`).all(from, to);
  const roomTypes = db.prepare(`SELECT t.name, COUNT(*) bookings, SUM(b.room_rent) revenue FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN room_types t ON t.id=r.type_id
    WHERE b.status!='cancelled' AND b.check_in BETWEEN ? AND ? GROUP BY t.name ORDER BY revenue DESC`).all(from, to);
  const topItems = {};
  db.prepare('SELECT items FROM orders WHERE date(created_at) BETWEEN ? AND ?').all(from, to).forEach((o) => JSON.parse(o.items).forEach((i) => { topItems[i.name] = (topItems[i.name] || 0) + i.qty * i.price; }));
  const income = byCat.filter((c) => c.kind === 'in').reduce((s, c) => s + c.total, 0);
  const expense = byCat.filter((c) => c.kind === 'out').reduce((s, c) => s + c.total, 0);
  res.json({ from, to, income, expense, profit: income - expense, byCat, monthly, roomTypes, topItems: Object.entries(topItems).sort((a, b) => b[1] - a[1]).slice(0, 6) });
}));

// ---------- users (admin) ----------
api.get('/users', requirePerm('users.manage'), (req, res) => {
  res.json({ users: db.prepare(`SELECT id, username, full_name, email, role, active, last_login, created_at, must_change_password,
    (locked_until IS NOT NULL AND locked_until > ?) locked FROM users ORDER BY role, username`).all(Date.now()) });
});
api.post('/users', requirePerm('users.manage'), wrap(async (req, res) => {
  const u = { username: str(req.body.username, 'Username', { required: true, max: 32 }).toLowerCase(), full_name: str(req.body.full_name, 'Full name', { required: true, max: 80 }), email: str(req.body.email, 'Email', { max: 100 }), role: req.body.role };
  if (!/^[a-z0-9._-]{3,32}$/.test(u.username)) throw new Bad('Username: 3–32 letters, numbers, dot, dash or underscore.');
  if (!['admin', 'manager'].includes(u.role)) throw new Bad('Role must be admin or manager.');
  if (db.prepare('SELECT id FROM users WHERE username=?').get(u.username)) throw new Bad('That username is taken.');
  const temp = crypto.randomBytes(9).toString('base64url');
  const r = db.prepare('INSERT INTO users (username, full_name, email, role, password_hash, must_change_password) VALUES (?,?,?,?,?,1)').run(u.username, u.full_name, u.email, u.role, await bcrypt.hash(temp, 12));
  audit(req, 'user.create', 'user', r.lastInsertRowid, { username: u.username, role: u.role });
  res.json({ id: Number(r.lastInsertRowid), temp_password: temp });
}));
api.patch('/users/:id', requirePerm('users.manage'), wrap(async (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(Number(req.params.id));
  if (!u) return res.status(404).json({ error: 'Not found.' });
  const self = u.id === req.user.id;
  const out = { ok: true };
  if (req.body.reset_password) {
    const temp = crypto.randomBytes(9).toString('base64url');
    db.prepare('UPDATE users SET password_hash=?, must_change_password=1, failed_attempts=0, locked_until=NULL WHERE id=?').run(await bcrypt.hash(temp, 12), u.id);
    db.prepare('UPDATE sessions SET revoked=1 WHERE user_id=?').run(u.id);
    out.temp_password = temp;
    audit(req, 'user.reset_password', 'user', u.id, { username: u.username });
  }
  if ('active' in req.body) {
    if (self) throw new Bad('You cannot disable your own account.');
    db.prepare('UPDATE users SET active=? WHERE id=?').run(req.body.active ? 1 : 0, u.id);
    if (!req.body.active) db.prepare('UPDATE sessions SET revoked=1 WHERE user_id=?').run(u.id);
    audit(req, req.body.active ? 'user.enable' : 'user.disable', 'user', u.id, { username: u.username });
  }
  if ('role' in req.body && req.body.role !== u.role) {
    if (self) throw new Bad('You cannot change your own role.');
    if (!['admin', 'manager'].includes(req.body.role)) throw new Bad('Invalid role.');
    db.prepare('UPDATE users SET role=? WHERE id=?').run(req.body.role, u.id);
    db.prepare('UPDATE sessions SET revoked=1 WHERE user_id=?').run(u.id);
    audit(req, 'user.role', 'user', u.id, { username: u.username, from: u.role, to: req.body.role });
  }
  if (req.body.unlock) { db.prepare('UPDATE users SET failed_attempts=0, locked_until=NULL WHERE id=?').run(u.id); audit(req, 'user.unlock', 'user', u.id); }
  if ('full_name' in req.body || 'email' in req.body) {
    db.prepare('UPDATE users SET full_name=?, email=? WHERE id=?').run(str(req.body.full_name ?? u.full_name, 'Full name', { required: true, max: 80 }), str(req.body.email ?? u.email, 'Email', { max: 100 }), u.id);
  }
  res.json(out);
}));
api.get('/sessions', requirePerm('users.manage'), (req, res) => {
  res.json({ sessions: db.prepare(`SELECT s.id, s.ip, s.user_agent, s.created_at, s.last_seen, u.username, u.role FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.revoked=0 AND s.last_seen > ? ORDER BY s.last_seen DESC`).all(Date.now() - Number(process.env.IDLE_MINUTES || 30) * 60000).map((s) => ({ ...s, id: s.id.slice(0, 8), current: s.id === req.sessionId })) });
});

// ---------- audit (admin) ----------
api.get('/audit', requirePerm('audit.view'), (req, res) => {
  const q = `%${String(req.query.q || '').slice(0, 60)}%`;
  res.json({ entries: db.prepare('SELECT * FROM audit_log WHERE action LIKE ? OR username LIKE ? OR entity_id LIKE ? ORDER BY id DESC LIMIT 300').all(q, q, q) });
});

// ---------- errors ----------
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server.' : err.message });
});

// ---------- static frontend ----------
app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html', maxAge: '1h' }));
app.get(/^\/(?!api).*/, (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
if (require.main === module) {
  app.listen(PORT, HOST, () => console.log(`${HOTEL_NAME} dashboard running on http://localhost:${PORT}`));
}
module.exports = app;
